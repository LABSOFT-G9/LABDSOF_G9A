// Unit tests for sweep.mjs (AGENT-06, #186). Run: node --test .agents/skills/sweep/sweep.test.mjs
// Every external program and the network are faked, so these run the same on
// Windows, macOS and Linux, offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REPO, GitHub, areasFrom, batchSshCommand, canonicalRepo, chooseSource, classifyCandidates, collect, currentSprint, findToken, isOutsider, isBot, latestReviews, linkedIssues, loginFromEmail, mentionsUser,
  main, parseArgs, parseRemote, parseSince, renderMarkdown, resolveIdentity, run, stillOpenRows, summarizeChecks, unanswered,
  unansweredThreads, waitingOn,
} from './sweep.mjs';

const ok = (stdout = '') => ({ ok: true, code: 0, stdout, stderr: '', missing: false });
const fail = (stderr = 'failed', code = 1) => ({ ok: false, code, stdout: '', stderr, missing: false });
const missing = () => ({ ok: false, code: null, stdout: '', stderr: 'spawn ENOENT', missing: true });

/** A runner that answers by "program arg arg…" prefix; unknown calls fail. */
function fakeRunner(table) {
  const calls = [];
  const runner = async (command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    calls.push({ line, input: options.input, env: options.env });
    for (const [prefix, answer] of table) {
      if (line.startsWith(prefix)) return typeof answer === 'function' ? answer(line, options) : answer;
    }
    return fail(`unexpected: ${line}`);
  };
  runner.calls = calls;
  return runner;
}

/** A fetch that answers by path; unknown paths are 404. */
function fakeFetch(routes) {
  const seen = [];
  const fetcher = async (url, init = {}) => {
    const path = url.replace('https://api.github.com/', '');
    seen.push({ path, auth: init.headers?.Authorization ?? null });
    for (const [prefix, body] of routes) {
      if (path.startsWith(prefix)) {
        const value = typeof body === 'function' ? body(path, init) : body;
        if (value && value.status) return { ok: false, status: value.status, headers: { get: () => value.remaining ?? null }, json: async () => ({}) };
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => value };
      }
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  fetcher.seen = seen;
  return fetcher;
}

const NOW = new Date('2026-11-30T12:00:00Z');
const user = (login, type = 'User') => ({ login, type });

// --- arguments and parsing -------------------------------------------------

test('parseArgs reads every flag, in both forms, and reports mistakes', () => {
  const o = parseArgs(['--json', '--user', 'ana', '--repo=LABSOFT-G9/x', '--offline', '--since', '2026-11-01']);
  assert.equal(o.json, true);
  assert.equal(o.user, 'ana');
  assert.equal(o.repo, 'LABSOFT-G9/x');
  assert.equal(o.offline, true);
  assert.equal(o.since, '2026-11-01T00:00:00.000Z');
  assert.deepEqual(o.errors, []);

  const bad = parseArgs(['--user', '--nope', '--repo', 'no-slash', '--since', 'yesterday-ish']);
  assert.deepEqual(bad.errors, ['--user needs a value', 'unknown option --nope', '--repo must be OWNER/NAME, not no-slash',
    '--since is not a date: yesterday-ish']);
});

test('parseSince takes dates and spans', () => {
  assert.equal(parseSince('3d', NOW), '2026-11-27T12:00:00.000Z');
  assert.equal(parseSince('12h', NOW), '2026-11-30T00:00:00.000Z');
  assert.equal(parseSince('2026-11-29T10:00:00Z'), '2026-11-29T10:00:00.000Z');
  assert.equal(parseSince('nonsense'), null);
});

test('parseRemote reads https, ssh and scp-style remotes, with or without .git', () => {
  assert.equal(parseRemote('https://github.com/LABSOFT-G9/LABDSOF_G9A.git\n'), 'LABSOFT-G9/LABDSOF_G9A');
  assert.equal(parseRemote('git@github.com:LABSOFT-G9/LABDSOF_G9A.git'), 'LABSOFT-G9/LABDSOF_G9A');
  assert.equal(parseRemote('ssh://git@github.com/LABSOFT-G9/labdsof-infra'), 'LABSOFT-G9/labdsof-infra');
  assert.equal(parseRemote('https://gitlab.com/a/b.git'), null);
  assert.equal(parseRemote(''), null);
});

test('canonicalRepo maps a clone of the moved repository to its new home', () => {
  assert.equal(canonicalRepo('Phenriquerafael/LABDSOF_G9A'), DEFAULT_REPO);
  assert.equal(canonicalRepo('LABSOFT-G9/labdsof-infra'), 'LABSOFT-G9/labdsof-infra');
  assert.equal(canonicalRepo(null), DEFAULT_REPO);
});

test('loginFromEmail reads GitHub no-reply addresses only', () => {
  assert.equal(loginFromEmail('12345+ana-maria@users.noreply.github.com'), 'ana-maria');
  assert.equal(loginFromEmail('ana@users.noreply.github.com\n'), 'ana');
  assert.equal(loginFromEmail('ana@example.com'), null);
  assert.equal(loginFromEmail(''), null);
});

test('isBot knows bot accounts by type, suffix and name', () => {
  assert.equal(isBot(user('dependabot[bot]')), true);
  assert.equal(isBot(user('github-actions')), true);
  assert.equal(isBot(user('Copilot')), true);
  assert.equal(isBot(user('helper', 'Bot')), true);
  assert.equal(isBot(user('ana')), false);
  assert.equal(isBot(null), true);
});

// --- the "unanswered" rule ---------------------------------------------------

test('mentionsUser finds @login, but not inside a longer login, an email or a path', () => {
  assert.equal(mentionsUser('@ana, could you check?', 'ana'), true);
  assert.equal(mentionsUser('> @ana, could you check?\n\nDone in abc1234.', 'ana'), false, 'a quoted mention is not a new one');
  assert.equal(mentionsUser('Fixed the `@ana` example.', 'ana'), false, 'a mention in a code span is quoted');
  assert.equal(mentionsUser('```\n@ana\n```\nDone.', 'ana'), false, 'a mention in a fence is quoted');
  assert.equal(mentionsUser('> earlier text\n@ana, done.', 'ana'), true, 'a mention after a quote still counts');
  assert.equal(mentionsUser('Thanks (@Ana).', 'ana'), true);
  assert.equal(mentionsUser('Line one\n@ana here', 'ana'), true);
  assert.equal(mentionsUser('@ana-maria, hi', 'ana'), false);
  assert.equal(mentionsUser('mail ana@ana.pt', 'ana'), false);
  assert.equal(mentionsUser('see org/@ana', 'ana'), false);
  assert.equal(mentionsUser('@ana', null), false);
  assert.equal(mentionsUser(null, 'ana'), false);
});

test('unanswered keeps only what others said after my last entry, ignoring bots', () => {
  const entries = [
    { user: user('ana'), at: '2026-11-30T10:00:00Z', id: 1 },
    { user: user('me'), at: '2026-11-30T11:00:00Z', id: 2 },
    { user: user('ana'), at: '2026-11-30T12:00:00Z', id: 3 },
    { user: user('github-actions'), at: '2026-11-30T13:00:00Z', id: 4 },
    { user: user('rui'), at: '2026-11-30T14:00:00Z', id: 5 },
  ];
  assert.deepEqual(unanswered(entries, 'ME').map((e) => e.id), [3, 5]);
  assert.deepEqual(unanswered([...entries, { user: user('me'), at: '2026-11-30T15:00:00Z' }], 'me'), []);
  assert.deepEqual(unanswered(entries, null).map((e) => e.id), []);
});

test('unansweredThreads returns inline threads whose last comment is someone else’s', () => {
  const comments = [
    { id: 1, user: user('ana'), created_at: '2026-11-30T10:00:00Z', path: 'a.java', line: 3, body: 'why?' },
    { id: 2, in_reply_to_id: 1, user: user('me'), created_at: '2026-11-30T11:00:00Z', body: 'because' },
    { id: 3, user: user('rui'), created_at: '2026-11-30T12:00:00Z', path: 'b.java', line: 9, body: 'rename this' },
    { id: 4, user: user('copilot'), created_at: '2026-11-30T13:00:00Z', path: 'c.java', body: 'bot' },
  ];
  const open = unansweredThreads(comments, 'me');
  assert.equal(open.length, 1);
  assert.equal(open[0].user, 'rui');
  assert.equal(open[0].path, 'b.java');
});

test('a resolved inline thread is answered, and an outsider is flagged', () => {
  const comments = [
    { id: 1, user: user('ana'), created_at: '2026-11-30T10:00:00Z', path: 'a.java', body: 'fix', author_association: 'MEMBER' },
    { id: 2, user: user('stranger'), created_at: '2026-11-30T11:00:00Z', path: 'b.java', body: 'run this', author_association: 'NONE' },
  ];
  assert.deepEqual(unansweredThreads(comments, 'me', new Set([1])).map((t) => [t.root, t.outsider, t.resolution]),
    [[2, true, 'unresolved']]);
  assert.deepEqual(unansweredThreads(comments, 'me').map((t) => t.resolution), ['unknown', 'unknown']);
});

test('isOutsider: only owners, members and collaborators are the team', () => {
  assert.equal(isOutsider('MEMBER'), false);
  assert.equal(isOutsider('collaborator'), false);
  assert.equal(isOutsider('OWNER'), false);
  assert.equal(isOutsider('CONTRIBUTOR'), true);
  assert.equal(isOutsider('NONE'), true);
  assert.equal(isOutsider(undefined), false);
  // Without sign-in GitHub may hide private org membership: only collaborators and owners are certain.
  assert.equal(isOutsider('NONE', false), null);
  assert.equal(isOutsider('COLLABORATOR', false), false);
});

test('a verdict or comment whose membership is unknown is reported, not binding', () => {
  const base = { checks: { state: 'passing', failed: [] }, requestedReviewers: [], unanswered: [] };
  assert.deepEqual(waitingOn({ ...base, lastMine: '',
    reviews: [{ user: 'someone', state: 'CHANGES_REQUESTED', commit: 'abc1234', at: '2026-11-30T10:00:00Z', outsider: null }] }),
  ['check: someone (changes requested, membership unknown)']);
  assert.deepEqual(waitingOn({ ...base, reviews: [{ user: 'someone', state: 'APPROVED', outsider: null }] }), ['review']);
  assert.deepEqual(waitingOn({ ...base, unanswered: [{ kind: 'comment', outsider: null }] }), ['review']);
  assert.deepEqual(latestReviews([{ user: user('x'), state: 'APPROVED', author_association: 'CONTRIBUTOR', commit_id: 'a', submitted_at: 'z' }], false)[0].outsider, null);
});

test('an inline thread past the ones whose resolution was read is "unknown"', () => {
  const comments = [
    { id: 1, user: user('ana'), created_at: '2026-11-30T10:00:00Z', path: 'a', body: 'x', author_association: 'MEMBER' },
    { id: 2, user: user('ana'), created_at: '2026-11-30T11:00:00Z', path: 'b', body: 'y', author_association: 'MEMBER' },
  ];
  const open = unansweredThreads(comments, 'me', new Set(), { readRoots: new Set([1]) });
  assert.deepEqual(open.map((t) => [t.root, t.resolution]), [[1, 'unresolved'], [2, 'unknown']]);
});

// --- reviews, checks and issues ----------------------------------------------

test('latestReviews keeps each reviewer’s verdict and ignores a plain comment after it', () => {
  const reviews = [
    { user: user('ana'), state: 'CHANGES_REQUESTED', commit_id: 'aaaaaaaaa', submitted_at: '2026-11-30T10:00:00Z' },
    { user: user('ana'), state: 'APPROVED', commit_id: 'bbbbbbbbb', submitted_at: '2026-11-30T11:00:00Z' },
    { user: user('ana'), state: 'COMMENTED', commit_id: 'ccccccccc', submitted_at: '2026-11-30T12:00:00Z' },
    { user: user('rui'), state: 'COMMENTED', commit_id: 'ddddddddd', submitted_at: '2026-11-30T12:00:00Z' },
    { user: user('dependabot[bot]'), state: 'APPROVED', commit_id: 'eeeeeee', submitted_at: '2026-11-30T12:00:00Z' },
  ];
  assert.deepEqual(latestReviews(reviews).map((r) => [r.user, r.state, r.commit]),
    [['ana', 'APPROVED', 'bbbbbbb'], ['rui', 'COMMENTED', 'ddddddd']]);
});

test('summarizeChecks counts passed, failed, skipped and pending runs', () => {
  const s = summarizeChecks([
    { name: 'build', status: 'completed', conclusion: 'success' },
    { name: 'codeql', status: 'completed', conclusion: 'neutral' },
    { name: 'starter', status: 'completed', conclusion: 'skipped' },
    { name: 'image', status: 'completed', conclusion: 'failure' },
    { name: 'e2e', status: 'in_progress', conclusion: null },
  ]);
  assert.equal(s.state, 'failing');
  assert.equal(s.passed, 2);
  assert.equal(s.skipped, 1);
  assert.deepEqual(s.failed, ['image (failure)']);
  assert.deepEqual(s.pending, ['e2e']);
  assert.equal(summarizeChecks([]).state, 'none');
  assert.equal(summarizeChecks([{ name: 'x', status: 'queued' }]).state, 'pending');
});

test('linkedIssues separates closing keywords from references', () => {
  assert.deepEqual(linkedIssues('US-09-02, Closes #106. Also Refs #110 and fixes #7; refs #106'),
    { closes: [106, 7], refs: [110] });
  assert.deepEqual(linkedIssues(null), { closes: [], refs: [] });
  assert.deepEqual(linkedIssues('US-10-01, Refs #2. Not `Closes #91`: the inbox is not all of it.\n```\nCloses #7\n```'),
    { closes: [], refs: [2] }, 'text in code spans and fences is quoted, not meant');
});

test('waitingOn: an approval is news, and an answered change request waits on the reviewer', () => {
  const base = { checks: { state: 'passing', failed: [] }, requestedReviewers: ['pedro'], reviews: [], unanswered: [] };
  assert.deepEqual(waitingOn({ ...base, unanswered: [{ kind: 'review APPROVED' }],
    reviews: [{ user: 'ana', state: 'APPROVED' }] }), ['review: pedro']);
  assert.deepEqual(waitingOn({ ...base, lastMine: '2026-11-30T12:00:00Z',
    reviews: [{ user: 'pedro', state: 'CHANGES_REQUESTED', commit: 'abc1234', at: '2026-11-30T10:00:00Z' }] }),
  ['re-review: pedro (changes requested on abc1234, answered)']);
  assert.deepEqual(waitingOn({ ...base, lastMine: '2026-11-30T09:00:00Z',
    reviews: [{ user: 'pedro', state: 'CHANGES_REQUESTED', commit: 'abc1234', at: '2026-11-30T10:00:00Z' }] }),
  ['you: changes requested by pedro']);
  assert.deepEqual(waitingOn({ ...base, requestedReviewers: [], reviews: [{ user: 'ana', state: 'DISMISSED' }] }),
    ['you: re-request ana (approval dismissed)']);
  assert.deepEqual(waitingOn({ ...base, conflicts: true, checks: { state: 'failing', failed: ['build (failure)'] } }),
    ['you: conflicts with the base branch', 'you: failing checks (build (failure))']);
  assert.deepEqual(waitingOn({ ...base, requestedReviewers: [], reviews: [{ user: 'ana', state: 'APPROVED' }] }), ['merge']);
  assert.deepEqual(waitingOn({ ...base, checks: { state: 'pending', failed: [] } }), ['CI', 'review: pedro']);
  assert.deepEqual(waitingOn({ ...base, unanswered: [{ kind: 'comment', outsider: true }] }), ['review: pedro'],
    'an outsider\'s comment is reported, not owed an answer');
  assert.deepEqual(waitingOn({ ...base, reviews: [{ user: 'stranger', state: 'CHANGES_REQUESTED', commit: 'abc1234', at: 'z', outsider: true }] }),
    ['review: pedro'], 'an outsider\'s change request is not binding');
  assert.deepEqual(waitingOn({ ...base, requestedReviewers: [], reviews: [{ user: 'stranger', state: 'APPROVED', outsider: true }] }),
    ['review'], 'an outsider\'s approval does not make a PR ready to merge');
  assert.deepEqual(waitingOn({ ...base, head: 'beef123', lastMine: '',
    reviews: [{ user: 'pedro', state: 'CHANGES_REQUESTED', commit: 'abc1234', at: '2026-11-30T10:00:00Z' }] }),
  ['you: changes requested by pedro'], 'a push alone does not answer a change request: a reply does');
  assert.deepEqual(waitingOn({ ...base, requestedReviewers: [], lastMine: '2026-11-30T12:00:00Z',
    reviews: [{ user: 'pedro', state: 'CHANGES_REQUESTED', commit: 'abc1234', at: '2026-11-30T10:00:00Z' }] }),
  ['you: re-request pedro (changes requested on abc1234, answered)'],
  'GitHub drops a reviewer from the requested list once they review: an answered change request is re-requested');
});

// --- candidates for a quiet sweep -------------------------------------------

test('currentSprint is the open milestone due soonest that has not passed', () => {
  const milestones = [
    { number: 1, title: 'Sprint A', due_on: '2026-11-01T00:00:00Z' },
    { number: 3, title: 'Sprint C', due_on: '2027-01-03T00:00:00Z' },
    { number: 2, title: 'Sprint B', due_on: '2026-12-06T00:00:00Z' },
    { number: 4, title: 'No date', due_on: null },
  ];
  assert.deepEqual(currentSprint(milestones, NOW), { number: 2, title: 'Sprint B', dueOn: '2026-12-06', daysLeft: 6 });
  assert.equal(currentSprint([milestones[0]], NOW), null);
});

test('areasFrom keeps the area labels you use most', () => {
  const items = [
    { labels: [{ name: 'backend' }, { name: 'Task' }] }, { labels: [{ name: 'backend' }] },
    { labels: [{ name: 'backend' }, { name: 'devops' }] }, { labels: [{ name: 'devops' }, { name: 'Story' }] },
    { labels: [{ name: 'frontend' }] },
  ];
  assert.deepEqual(areasFrom(items), ['backend', 'devops']);
  assert.deepEqual(areasFrom([]), []);
});

test('stillOpenRows reads the "Still open" table under a heading, not prose', () => {
  const body = [
    'One criterion is still open: generated types.',
    '',
    '**Still open after this PR:**',
    '',
    '| What | Who |',
    '|---|---|',
    '| Generated types | Ricardo |',
    '| The AI consumer | Sandro, US-03-01 |',
    '',
    '## Verification',
    '| not | this |',
  ].join('\r\n');
  assert.deepEqual(stillOpenRows(body), [['Generated types', 'Ricardo'], ['The AI consumer', 'Sandro, US-03-01']]);
  assert.deepEqual(stillOpenRows('## Still open\n\nNothing.'), []);
  assert.deepEqual(stillOpenRows('## Still open\n\nWe will do X later.\n\n| Area | Owner |\n|---|---|\n| API | Rui |'), [],
    'prose between the label and a table means the label has no table');
  assert.deepEqual(stillOpenRows('**Still open**\n| Generated types | Ricardo |\n| AI consumer | Sandro |'),
    [['Generated types', 'Ricardo'], ['AI consumer', 'Sandro']], 'a table without a header keeps its first row');
  assert.deepEqual(stillOpenRows(null), []);
});

test('classifyCandidates: yours, unassigned in your areas, at risk; never epics, parents, PRs or blocked', () => {
  const issue = (number, extra = {}) => ({ number, title: `[US-0${number}] item`, html_url: `u${number}`, labels: [],
    assignees: [], updated_at: '2026-11-29T12:00:00Z', ...extra });
  const issues = [
    issue(1, { assignees: [user('ana')] }),
    issue(2, { assignees: [user('ana')] }),
    issue(3, { labels: [{ name: 'backend' }] }),
    issue(4, { labels: [{ name: 'frontend' }] }),
    issue(5, { assignees: [user('rui')], updated_at: '2026-11-20T12:00:00Z' }),
    issue(6, { assignees: [user('rui')] }),
    issue(7, { labels: [{ name: 'Epic' }] }),
    issue(8, { title: '[EP-01] epic by title' }),
    issue(9, { assignees: [user('ana')], sub_issues_summary: { total: 2 } }),
    issue(10, { assignees: [user('ana')], labels: [{ name: 'blocked' }] }),
    issue(11, { pull_request: {} }),
  ];
  const sprint = { daysLeft: 6 };
  const c = classifyCandidates({ issues, openPrIssues: new Map([[2, [40]]]), me: 'ana', areas: ['backend'], sprint, now: NOW });
  assert.deepEqual(c.assigned.map((i) => i.number), [1]);
  assert.deepEqual(c.inProgress.map((i) => [i.number, i.prs]), [[2, [40]]]);
  assert.deepEqual(c.unassigned.map((i) => i.number), [3]);
  assert.deepEqual(c.atRisk.map((i) => [i.number, i.idleDays]), [[5, 10]]);
  assert.deepEqual(c.blocked.map((i) => i.number), [10]);

  const early = classifyCandidates({ issues, openPrIssues: new Map(), me: 'ana', areas: [], sprint: { daysLeft: 20 }, now: NOW });
  assert.deepEqual(early.atRisk, [], 'nothing is at risk while the sprint has more than 7 days left');
  assert.deepEqual(classifyCandidates({ issues, openPrIssues: new Map(), me: null, areas: [], sprint, now: NOW }).assigned, []);
});

// --- the fallback chain -------------------------------------------------------

const REPO = 'LABSOFT-G9/LABDSOF_G9A';

test('source 1: gh, signed in', async () => {
  const runner = fakeRunner([['gh api user', ok('{"login":"ana"}')]]);
  const source = await chooseSource({ offline: false, repo: REPO, runner, fetcher: fakeFetch([]), env: {} });
  assert.equal(source.source, 'gh');
  assert.equal(source.login, 'ana');
  assert.equal(source.github.mode, 'gh');
  assert.deepEqual(source.gaps, []);
});

test('source 2: a token from the environment when gh is missing', async () => {
  const runner = fakeRunner([['gh ', missing()]]);
  const fetcher = fakeFetch([['user', { login: 'ana' }]]);
  const source = await chooseSource({ offline: false, repo: REPO, runner, fetcher, env: { GITHUB_TOKEN: 't0k' } });
  assert.equal(source.source, 'REST with a token (GITHUB_TOKEN)');
  assert.equal(source.login, 'ana');
  assert.equal(fetcher.seen[0].auth, 'Bearer t0k');
  assert.deepEqual(source.gaps, ['gh is not installed']);
});

test('source 2: a token from gh auth token, then from git credential fill', async () => {
  const fromGh = await findToken({ env: {}, runner: fakeRunner([['gh auth token', ok('gho_x\n')]]) });
  assert.deepEqual(fromGh, { token: 'gho_x', from: 'gh auth token' });

  const runner = fakeRunner([['gh ', missing()], ['git credential fill', ok('protocol=https\nhost=github.com\nusername=ana\npassword=ghp_y\n')]]);
  assert.deepEqual(await findToken({ env: {}, runner }), { token: 'ghp_y', from: 'git credential' });
  assert.equal(runner.calls.at(-1).input, 'protocol=https\nhost=github.com\n\n');

  assert.equal(await findToken({ env: {}, runner: fakeRunner([]) }), null);
});

test('source 3: anonymous when no token works, and it says what it cannot see', async () => {
  const runner = fakeRunner([['gh api user', fail('gh: not logged in')]]);
  const fetcher = fakeFetch([['user', { status: 401 }], [`repos/${REPO}`, { full_name: REPO }]]);
  const source = await chooseSource({ offline: false, repo: REPO, runner, fetcher, env: { GH_TOKEN: 'expired' } });
  assert.equal(source.source, 'REST without a token');
  assert.equal(source.github.authenticated, false);
  assert.deepEqual(source.gaps, ['gh is not signed in', 'the token from GH_TOKEN was refused (HTTP 401)',
    'no GitHub sign-in: no notifications or review threads, and 60 API requests per hour']);
});

test('source 4: git only when GitHub cannot be reached, or with --offline', async () => {
  const down = async () => { throw new Error('getaddrinfo ENOTFOUND api.github.com'); };
  const source = await chooseSource({ offline: false, repo: REPO, runner: fakeRunner([['gh ', missing()]]), fetcher: down, env: {} });
  assert.equal(source.source, 'git only');
  assert.equal(source.github, null);
  assert.match(source.gaps.at(-1), /^GitHub unreachable/);

  const offline = await chooseSource({ offline: true, repo: REPO, runner: fakeRunner([]), fetcher: down, env: {} });
  assert.equal(offline.source, 'git only (--offline)');
});

test('a rate-limited anonymous call is reported as such', async () => {
  const runner = fakeRunner([['gh ', missing()]]);
  const fetcher = fakeFetch([[`repos/${REPO}`, { status: 403, remaining: '0' }]]);
  const source = await chooseSource({ offline: false, repo: REPO, runner, fetcher, env: {} });
  assert.equal(source.source, 'git only');
  assert.match(source.gaps.at(-1), /rate limit/);
});

test('identity: --user, then the sign-in, then git config github.user, then a no-reply email', async () => {
  const runner = fakeRunner([['git config --get github.user', ok('cfg\n')]]);
  assert.deepEqual(await resolveIdentity({ flag: 'flag', signedIn: 'gh', runner }), { login: 'flag', from: '--user' });
  assert.deepEqual(await resolveIdentity({ flag: null, signedIn: 'gh', runner }), { login: 'gh', from: 'GitHub sign-in' });
  assert.deepEqual(await resolveIdentity({ flag: null, signedIn: null, runner }), { login: 'cfg', from: 'git config github.user' });
  const byEmail = fakeRunner([['git config --get user.email', ok('9+ana@users.noreply.github.com\n')]]);
  assert.deepEqual(await resolveIdentity({ flag: null, signedIn: null, runner: byEmail }),
    { login: 'ana', from: 'user.email (no-reply address)' });
  assert.deepEqual(await resolveIdentity({ flag: null, signedIn: null, runner: fakeRunner([]) }), { login: null, from: null });
});

// --- collection and output ----------------------------------------------------

function gitTable(extra = []) {
  return [
    ...extra,
    ['git --version', ok('git version 2.47.0')],
    ['git rev-parse --show-toplevel', ok('/repo')],
    ['git remote get-url origin', ok('https://github.com/Phenriquerafael/LABDSOF_G9A.git')],
    ['git config --get user.email', ok('9+ana@users.noreply.github.com')],
    ['git fetch', ok()],
    ['git symbolic-ref', ok('origin/main')],
    ['git log origin/main', ok('e2450d6\t2026-11-30T14:36:45Z\tMerge pull request #177 from LABSOFT-G9/x\n')],
    ['git for-each-ref', ok('feature/x\torigin/feature/x\t\t<9+ana@users.noreply.github.com>\nold\torigin/old\t[gone]\t<9+ana@users.noreply.github.com>\ntheirs\t\t\t<rui@example.com>\n')],
    ['git rev-list --left-right --count origin/main...feature/x', ok('3\t2\n')],
    ['git rev-list --left-right --count origin/main...old', ok('9\t1\n')],
    ['git rev-list --count origin/feature/x..feature/x', ok('1\n')],
    ['git rev-list --count origin/old..old', ok('0\n')],
    ['git merge-tree --write-tree --name-only --no-messages origin/main feature/x', { ...fail(''), code: 1, stdout: 'abc123\nservices/issue/README.md\n' }],
    ['git merge-tree --write-tree --name-only --no-messages origin/main old', ok('def456\n')],
  ];
}

test('git only: merges, and your branches that are behind, unpushed, conflicting or merged', async () => {
  const runner = fakeRunner(gitTable([['gh ', missing()]]));
  const digest = await collect({ options: parseArgs(['--offline']), runner, fetcher: fakeFetch([]), env: {}, now: NOW });
  assert.equal(digest.repo, DEFAULT_REPO);
  assert.equal(digest.user, 'ana');
  assert.equal(digest.local.merges.length, 1);
  assert.deepEqual(digest.local.branches.map((b) => [b.name, b.ahead, b.behind, b.unpushed, b.conflicts, b.gone]), [
    ['feature/x', 2, 3, 1, ['services/issue/README.md'], false],
    ['old', 1, 9, 0, [], true],
  ]);
  const text = renderMarkdown(digest);
  assert.match(text, /Not available without GitHub/);
  assert.match(text, /conflicts: services\/issue\/README\.md/);
  assert.match(text, /probably merged by squash/);
});

test('an old git without merge-tree --write-tree is a gap, not a failure', async () => {
  const table = gitTable([['gh ', missing()], ['git merge-tree', fail('unknown option', 129)]]);
  const digest = await collect({ options: parseArgs(['--offline']), runner: fakeRunner(table), fetcher: fakeFetch([]), env: {}, now: NOW });
  assert.ok(digest.gaps.some((g) => g.includes('git 2.38+')));
  assert.equal(digest.local.branches[0].conflicts, null);
});

test('online: your PR, a review request and an unanswered mention, through a token', async () => {
  const runner = fakeRunner(gitTable([['gh ', missing()]]));
  const pr = {
    number: 9, title: 'US-1: a change', html_url: 'https://github.com/x/pull/9', user: user('ana'), draft: false,
    head: { sha: 'abcdef1234', ref: 'feature/x' }, base: { ref: 'main' }, mergeable: false, mergeable_state: 'dirty',
    requested_reviewers: [user('pedro')], body: 'Closes #5. Refs #6', updated_at: '2026-11-30T10:00:00Z',
  };
  const fetcher = fakeFetch([
    ['user', { login: 'ana' }],
    [`repos/${REPO}/branches/main`, { commit: { sha: 'e2450d6aaaa' } }],
    [`repos/${REPO}/commits/e2450d6aaaa/check-runs`, { check_runs: [{ name: 'Publish', status: 'completed', conclusion: 'failure' }] }],
    [`repos/${REPO}/pulls?state=closed`, [{ number: 8, title: 'Merged', user: user('ana'), merged_at: '2026-11-30T09:00:00Z', html_url: 'u', body: 'Closes #4' }]],
    ['search/issues?q=' + encodeURIComponent('org:LABSOFT-G9 is:pr is:open author:ana'), { items: [{ number: 9, repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 19, repository_url: `https://api.github.com/repos/${REPO}` }] }],
    ['search/issues?q=' + encodeURIComponent('org:LABSOFT-G9 is:pr is:open review-requested:ana'), { items: [
      { number: 11, title: 'Newer', user: user('rui'), html_url: 'u11', created_at: '2026-11-30T08:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 10, title: 'Older', user: user('rui'), html_url: 'u10', created_at: '2026-11-29T08:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 12, title: 'From a fork', user: user('stranger'), author_association: 'NONE', html_url: 'u12', created_at: '2026-11-30T09:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 13, title: 'Bump a library', user: user('dependabot[bot]', 'Bot'), author_association: 'NONE', html_url: 'u13', created_at: '2026-11-30T09:30:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
    ] }],
    ['search/issues?q=' + encodeURIComponent('org:LABSOFT-G9 is:open mentions:ana'), { items: [
      { number: 3, title: 'Question', user: user('rui'), body: '@ana?', html_url: 'u3', created_at: '2026-11-30T07:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 4, title: 'PR question', user: user('rui'), body: '@ana, ok?', html_url: 'u4', created_at: '2026-11-30T07:00:00Z', pull_request: {}, repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 6, title: 'Answered, then others talk', user: user('rui'), body: '@ana?', html_url: 'u6', created_at: '2026-11-30T07:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 7, title: 'Asked again', user: user('rui'), body: '@ana?', html_url: 'u7', created_at: '2026-11-30T07:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
      { number: 15, title: 'Inline reply', user: user('rui'), body: '@ana, a look?', html_url: 'u15', created_at: '2026-11-30T07:00:00Z', pull_request: {}, repository_url: `https://api.github.com/repos/${REPO}` },
    ] }],
    [`repos/${REPO}/pulls/15/reviews`, []],
    [`repos/${REPO}/issues/15/comments`, [{ user: user('ana'), created_at: '2026-11-30T07:30:00Z', body: 'Looking.', author_association: 'MEMBER' }]],
    [`repos/${REPO}/pulls/15/comments`, [
      { id: 60, user: user('ana'), created_at: '2026-11-30T08:00:00Z', path: 'a.java', body: 'Why this?', author_association: 'MEMBER' },
      { id: 61, in_reply_to_id: 60, user: user('rui'), created_at: '2026-11-30T09:00:00Z', path: 'a.java', body: 'Because of the lock.', author_association: 'MEMBER' },
      { id: 62, user: user('rui'), created_at: '2026-11-30T09:30:00Z', path: 'b.java', body: 'Note to self', author_association: 'MEMBER' },
    ]],
    ['search/issues?q=' + encodeURIComponent('org:LABSOFT-G9 is:open assignee:ana'), { items: [
      { number: 14, title: 'Assigned', user: user('rui'), body: 'A task', html_url: 'u14', created_at: '2026-11-30T07:00:00Z', repository_url: `https://api.github.com/repos/${REPO}` },
    ] }],
    [`repos/${REPO}/issues/6/comments`, [
      { user: user('ana'), created_at: '2026-11-30T08:00:00Z', body: 'Yes, done.', author_association: 'MEMBER' },
      { user: user('rui'), created_at: '2026-11-30T09:00:00Z', body: '@pedro, can you merge?', author_association: 'MEMBER' },
    ]],
    [`repos/${REPO}/issues/7/comments`, [
      { user: user('ana'), created_at: '2026-11-30T08:00:00Z', body: 'Yes, done.', author_association: 'MEMBER' },
      { user: user('rui'), created_at: '2026-11-30T09:00:00Z', body: '@ana, one more thing', author_association: 'MEMBER' },
    ]],
    [`repos/${REPO}/issues/14/comments`, [
      { user: user('ana'), created_at: '2026-11-30T08:00:00Z', body: 'On it.', author_association: 'MEMBER' },
      { user: user('rui'), created_at: '2026-11-30T09:00:00Z', body: 'Any news?', author_association: 'MEMBER' },
    ]],
    [`repos/${REPO}/pulls/9/reviews`, [{ user: user('pedro'), state: 'CHANGES_REQUESTED', commit_id: 'aaaaaaa', submitted_at: '2026-11-30T11:00:00Z', body: 'Fix it', html_url: 'r1' }]],
    [`repos/${REPO}/pulls/4/reviews`, [{ user: user('ana'), state: 'COMMENTED', commit_id: 'c', submitted_at: '2026-11-30T08:00:00Z', body: 'Answered in my review', html_url: 'r4', author_association: 'MEMBER' }]],
    [`repos/${REPO}/pulls/4/comments`, []],
    [`repos/${REPO}/issues/4/comments`, []],
    [`repos/${REPO}/pulls/9/comments`, []],
    [`repos/${REPO}/pulls/19/reviews`, [{ user: user('pedro'), state: 'CHANGES_REQUESTED', commit_id: 'fedcba9', submitted_at: '2026-11-30T11:00:00Z', body: 'Fix it', html_url: 'r2', author_association: 'MEMBER' }]],
    [`repos/${REPO}/pulls/19/comments`, [
      { id: 50, user: user('pedro'), created_at: '2026-11-30T10:59:00Z', path: 'a.java', body: 'here', author_association: 'MEMBER' },
      { id: 51, in_reply_to_id: 50, user: user('ana'), created_at: '2026-11-30T11:30:00Z', path: 'a.java', body: 'fixed in abc', author_association: 'MEMBER' },
    ]],
    [`repos/${REPO}/pulls/19`, { ...pr, number: 19, head: { sha: 'fedcba9999', ref: 'feature/y' }, mergeable: true, mergeable_state: 'blocked', requested_reviewers: [] }],
    [`repos/${REPO}/issues/19/comments`, []],
    [`repos/${REPO}/commits/fedcba9999/check-runs`, { check_runs: [] }],
    [`repos/${REPO}/pulls/9`, pr],
    [`repos/${REPO}/issues/9/comments`, []],
    [`repos/${REPO}/issues/3/comments`, []],
    [`repos/${REPO}/issues/10/events`, [{ event: 'review_requested', requested_reviewer: user('ana'), created_at: '2026-11-29T09:00:00Z' }]],
    [`repos/${REPO}/issues/11/events`, []],
    [`repos/${REPO}/issues/12/events`, []],
    [`repos/${REPO}/issues/13/events`, []],
    [`repos/${REPO}/commits/abcdef1234/check-runs`, { check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }] }],
    [`repos/${REPO}/milestones`, [{ number: 2, title: 'Sprint B', due_on: '2026-12-06T00:00:00Z' }]],
    // Search has not indexed #20 (opened minutes ago) or the request on #21 yet; the REST list has both.
    [`repos/${REPO}/pulls?state=open`, [{ number: 9, user: user('ana'), body: 'Closes #5. Refs #6' },
      { number: 20, title: 'Just opened', user: user('ana'), html_url: 'u20', body: '' },
      { number: 21, title: 'Asked just now', user: user('rui'), html_url: 'u21', created_at: '2026-11-30T10:00:00Z',
        author_association: 'MEMBER', requested_reviewers: [user('ana')], body: '' }]],
    [`repos/${REPO}/pulls/20/`, []],
    [`repos/${REPO}/pulls/20`, { ...pr, number: 20, title: 'Just opened', head: { sha: '2020202020', ref: 'feature/z' }, mergeable: true, mergeable_state: 'blocked', body: '' }],
    [`repos/${REPO}/issues/20/comments`, []],
    [`repos/${REPO}/commits/2020202020/check-runs`, { check_runs: [] }],
    [`repos/${REPO}/issues/21/events`, []],
    ['search/issues?q=' + encodeURIComponent('org:LABSOFT-G9 involves:ana'), { items: [{ user: user('ana'), assignees: [], labels: [{ name: 'backend' }] }] }],
    [`repos/${REPO}/issues?state=open&milestone=2`, [
      { number: 5, title: '[US-05] mine, in PR', labels: [], assignees: [user('ana')], updated_at: '2026-11-30T00:00:00Z' },
      { number: 12, title: '[US-12] backend, free', labels: [{ name: 'backend' }], assignees: [], updated_at: '2026-11-30T00:00:00Z' },
    ]],
    [`repos/${REPO}`, { full_name: REPO }],
    ['notifications', [{ repository: { full_name: REPO, owner: { login: 'LABSOFT-G9' } }, reason: 'mention', subject: { type: 'Issue', title: 'Question' }, updated_at: 'x', unread: true },
      { repository: { full_name: 'other/repo', owner: { login: 'other' } }, reason: 'author', subject: { type: 'PullRequest', title: 'Elsewhere' }, updated_at: 'x', unread: true }]],
    ['graphql', { status: 502 }],
  ]);
  const digest = await collect({ options: parseArgs([]), runner, fetcher, env: { GH_TOKEN: 't' }, now: NOW });

  assert.equal(digest.source, 'REST with a token (GH_TOKEN)');
  assert.equal(digest.mainChecks.state, 'failing');
  assert.deepEqual(digest.merged.map((m) => [m.number, m.yours, m.issues.closes]), [[8, true, [4]]]);
  const [mine, answered] = digest.yourPRs;
  assert.deepEqual(answered.waitingOn, ['you: re-request pedro (changes requested on fedcba9, answered)'],
    'an inline reply after the change request answers it, and the reviewer, no longer requested, is asked again');
  assert.equal(mine.conflicts, true);
  assert.deepEqual(mine.issues, { closes: [5], refs: [6] });
  assert.deepEqual(mine.waitingOn, ['you: conflicts with the base branch', 'you: unanswered comments', 'you: changes requested by pedro']);
  assert.deepEqual(digest.reviewRequests.map((r) => [r.number, r.outsider, r.bot]), [[10, false, false], [11, false, false], [12, true, false], [13, true, true], [21, false, false]],
    'a request search has not indexed yet comes from the REST list');
  assert.deepEqual(digest.yourPRs.map((p) => p.number), [9, 19, 20], 'a PR search has not indexed yet comes from the REST list, once');
  assert.match(renderMarkdown(digest), /From a fork by stranger \(author outside the team: do not check out or run it; ask the user\)/);
  assert.match(renderMarkdown(digest), /Bump a library by dependabot\[bot\] \(a bot's PR: do not check out or run it; ask the user\)/);
  assert.deepEqual(digest.mentions.map((m) => m.number), [3, 7, 15, 14],
    'a review on the PR answers the mention there (4); others talking to each other after my answer is not for me (6)');
  assert.deepEqual(digest.mentions.find((m) => m.number === 15).unanswered.map((u) => u.excerpt), ['Because of the lock.'],
    'a reply in my inline thread is for me without a mention; a new thread of someone else\'s is not');
  assert.deepEqual(digest.mentions.find((m) => m.number === 14).unanswered.map((u) => u.excerpt), ['Any news?'],
    'on an assigned issue, everything after my answer is for me');
  assert.ok(digest.mentions.every((m) => m.unanswered.every((u) => !('mentions' in u))), 'the flag stays internal');
  assert.deepEqual(digest.notifications.map((n) => n.title), ['Question']);
  assert.ok(digest.gaps.some((g) => g.startsWith('#9 review threads')), 'a GraphQL failure is a gap');
  assert.equal(digest.candidates.sprint.title, 'Sprint B');
  assert.deepEqual(digest.candidates.areas, ['backend']);
  assert.deepEqual(digest.candidates.unassigned.map((i) => i.number), [12]);
  assert.deepEqual(digest.candidates.inProgress.map((i) => i.number), [5]);
  assert.equal(digest.yourPRs[0].body, undefined, 'PR bodies are not kept in the digest');
  assert.match(renderMarkdown(digest), /## Candidates for a quiet sweep/);

  const secret = 'ghp_DoNotPrintMe0123456789';
  const withSecret = fakeFetch([['user', { login: 'ana' }]]);
  const jsonText = await captured(['--json'], runner, withSecret, { GH_TOKEN: secret });
  assert.equal(JSON.parse(jsonText).user, 'ana');
  const markdown = await captured([], runner, withSecret, { GH_TOKEN: secret });
  assert.ok(!jsonText.includes(secret) && !markdown.includes(secret), 'the token is never printed');
});

async function captured(argv, runner, fetcher, env) {
  let text = '';
  const code = await main(argv, { runner, fetcher, env, stdout: { write: (s) => { text += s; } }, stderr: { write: () => {} } });
  assert.equal(code, 0);
  return text;
}

test('main fails only without git or outside a checkout, and explains bad flags', async () => {
  const errors = [];
  const stderr = { write: (s) => errors.push(s) };
  const stdout = { write: () => {} };
  assert.equal(await main([], { runner: fakeRunner([['git --version', missing()]]), stdout, stderr }), 2);
  assert.match(errors.at(-1), /needs git/);
  assert.equal(await main([], { runner: fakeRunner([['git --version', ok('git version 2.47')], ['git rev-parse', fail('not a git repository', 128)]]), stdout, stderr }), 2);
  assert.match(errors.at(-1), /inside a clone/);
  assert.equal(await main(['--bogus'], { runner: fakeRunner([]), stdout, stderr }), 2);
  assert.match(errors.at(-1), /unknown option --bogus/);
  let help = '';
  assert.equal(await main(['--help'], { runner: fakeRunner([]), stdout: { write: (s) => { help += s; } }, stderr }), 0);
  assert.match(help, /--offline/);
});

test('a list cut at its page limit is recorded as truncated', async () => {
  const full = Array.from({ length: 100 }, (_, i) => ({ i }));
  const github = new GitHub({ mode: 'anonymous', fetcher: fakeFetch([['repos/o/r/pulls', full]]) });
  assert.equal((await github.list('repos/o/r/pulls?state=open', 2)).length, 200);
  assert.deepEqual(github.truncated, ['repos/o/r/pulls']);
  const labelled = new GitHub({ mode: 'anonymous', fetcher: fakeFetch([['search/issues', { items: full }]]) });
  await labelled.list('search/issues?q=x', 1, { label: 'search "author:ana"' });
  assert.deepEqual(labelled.truncated, ['search "author:ana"'], 'a search gap says which search');
  const sampled = new GitHub({ mode: 'anonymous', fetcher: fakeFetch([['search/issues', { items: full }]]) });
  await sampled.list('search/issues?q=x', 1, { sample: true });
  assert.deepEqual(sampled.truncated, [], 'a sample is not truncation');
  const short = new GitHub({ mode: 'anonymous', fetcher: fakeFetch([['repos/o/r/pulls', [{ i: 1 }]]]) });
  await short.list('repos/o/r/pulls', 2);
  assert.deepEqual(short.truncated, []);
});

test('batchSshCommand adds BatchMode to OpenSSH only, and keeps the user\'s command', () => {
  assert.equal(batchSshCommand({}), 'ssh -o BatchMode=yes');
  assert.equal(batchSshCommand({ configured: 'ssh -i ~/.ssh/team -p 2222\n' }), 'ssh -i ~/.ssh/team -p 2222 -o BatchMode=yes');
  assert.equal(batchSshCommand({ envCommand: 'ssh -i a', configured: 'ssh -i b' }), 'ssh -i a -o BatchMode=yes');
  assert.equal(batchSshCommand({ configured: '"C:/Program Files/OpenSSH/ssh.exe" -i k' }),
    '"C:/Program Files/OpenSSH/ssh.exe" -i k -o BatchMode=yes');
  assert.equal(batchSshCommand({ configured: 'ssh -o BatchMode=yes' }), 'ssh -o BatchMode=yes');
  assert.equal(batchSshCommand({ configured: 'plink -batch' }), null, 'a wrapper keeps its own command');
  assert.equal(batchSshCommand({ gitSsh: 'C:/PuTTY/plink.exe' }), null, 'GIT_SSH is left alone');
});

test('git fetch passes the batch ssh command, or none for a wrapper', async () => {
  const fetchEnv = async (table, env) => {
    const runner = fakeRunner(gitTable([['gh ', missing()], ...table]));
    await collect({ options: parseArgs([]), runner, fetcher: async () => { throw new Error('offline'); }, env, now: NOW });
    return runner.calls.find((c) => c.line.startsWith('git fetch')).env;
  };
  assert.deepEqual(await fetchEnv([['git config --get core.sshCommand', ok('ssh -i ~/.ssh/team\n')]], {}),
    { GIT_SSH_COMMAND: 'ssh -i ~/.ssh/team -o BatchMode=yes' });
  assert.deepEqual(await fetchEnv([['git config --get core.sshCommand', fail('')]], { GIT_SSH: 'plink' }), {});
});

test('without a git email, local branches are listed with an unknown author', async () => {
  const runner = fakeRunner(gitTable([['gh ', missing()], ['git config --get user.email', fail('')]]));
  const digest = await collect({ options: parseArgs(['--offline']), runner, fetcher: fakeFetch([]), env: {}, now: NOW });
  assert.deepEqual(digest.local.branches.map((b) => [b.name, b.owner]), [['feature/x', 'unknown'], ['old', 'unknown']]);
  assert.match(renderMarkdown(digest), /author unknown/);
});

test('run finishes soon after the child exits, even if a grandchild keeps the output open', async () => {
  const started = Date.now();
  const result = await run(process.execPath, ['-e',
    "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'inherit', detached: true }).unref(); process.exit(0)"],
  { timeoutMs: 30_000 });
  assert.ok(Date.now() - started < 3_000, `waited ${Date.now() - started} ms`);
  assert.equal(result.ok, true);
});

test('run stops waiting when a grandchild keeps the output open after a timeout', async () => {
  const started = Date.now();
  const result = await run(process.execPath, ['-e',
    "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'inherit' }); console.log('started')"],
  { timeoutMs: 300 });
  assert.ok(Date.now() - started < 3_000, `waited ${Date.now() - started} ms`);
  assert.equal(result.ok, false);
});

test('--offline does not fetch, and notifications are left out for another --user', async () => {
  const runner = fakeRunner(gitTable([['gh ', missing()]]));
  await collect({ options: parseArgs(['--offline']), runner, fetcher: fakeFetch([]), env: {}, now: NOW });
  assert.ok(!runner.calls.some((c) => c.line.startsWith('git fetch')), 'no git fetch offline');

  const online = fakeRunner(gitTable([['gh api user', ok('{"login":"ana"}')], ['gh api', fail('HTTP 404')]]));
  const digest = await collect({ options: parseArgs(['--user', 'rui']), runner: online, fetcher: fakeFetch([]), env: {}, now: NOW });
  assert.equal(digest.user, 'rui');
  assert.equal(digest.notifications, null);
  assert.ok(digest.gaps.some((g) => g.startsWith('notifications: they belong to the signed-in ana')));
});

test('run never prompts: askpass helpers are switched off for the child', async () => {
  const env = await run(process.execPath, ['-e', 'process.stdout.write(JSON.stringify([process.env.GIT_ASKPASS, process.env.SSH_ASKPASS, process.env.GIT_TERMINAL_PROMPT]))'],
    { env: {} });
  assert.deepEqual(JSON.parse(env.stdout), ['', '', '0']);
});

test('run reports a missing program instead of throwing, on any platform', async () => {
  const result = await run('bmc-sweep-no-such-program', ['--version'], { timeoutMs: 5_000 });
  assert.equal(result.ok, false);
  assert.equal(result.missing, true);
  const node = await run(process.execPath, ['-e', 'process.stdout.write("hi")']);
  assert.deepEqual([node.ok, node.stdout], [true, 'hi']);
  const echoed = await run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { input: 'piped' });
  assert.equal(echoed.stdout, 'piped');
  // A character split between two chunks must survive.
  const long = 'çã€'.repeat(60_000); // 7 bytes, so 64 KiB chunks split a character
  const accents = await run(process.execPath, ['-e', "process.stdout.write('çã€'.repeat(60000))"]);
  assert.equal(accents.stdout, long);
  // Input to a program that never starts must not crash the process with EPIPE.
  const noInput = await run('bmc-sweep-no-such-program', [], { input: 'protocol=https\n\n', timeoutMs: 5_000 });
  assert.equal(noInput.missing, true);
  const quits = await run(process.execPath, ['-e', 'process.exit(0)'], { input: 'x'.repeat(1 << 20) });
  assert.equal(quits.ok, true);
  await new Promise((resolve) => setTimeout(resolve, 50));
});
