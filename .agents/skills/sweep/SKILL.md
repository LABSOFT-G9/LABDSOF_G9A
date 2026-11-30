---
name: sweep
description: "Use when the user says \"sweep\" (or a typo of it, such as \"seep\" or \"swep\") in the LABDSOF_G9A repository: check the LABSOFT-G9 PRs, reviews, comments, review requests, mentions, merges and CI that concern the user, act on what is addressed to them, and report who each of their PRs is waiting on."
---

# Sweep

A sweep finds what is new for **the person running it** across the `LABSOFT-G9` org, acts on what is addressed to them, and ends with a short report. It works the same in Claude Code, Codex, opencode and T3 Code, on Windows, macOS and Linux.

Load the `labdsof-workflow` skill first: every commit, PR, review and issue a sweep touches follows it.

## 1. Gather

Run the read-only helper from the repository root:

```sh
node .agents/skills/sweep/sweep.mjs            # Markdown digest
node .agents/skills/sweep/sweep.mjs --json     # the same data, for parsing
```

Options: `--user LOGIN` (whose sweep it is), `--since 2026-11-28` or `--since 2d` (merges and mentions; default 3 days), `--repo OWNER/NAME`, `--offline` (git only). It needs Node 18+ and git, and uses the best source that works: `gh` signed in; then the REST API with a token (`GH_TOKEN`, `GITHUB_TOKEN`, `gh auth token`, git's stored GitHub credential); then the REST API without a token (public repos only, 60 requests/hour, no notifications or review threads); then git only. It never prints a token and never writes to GitHub.

**Read the "Could not see" list.** Whatever a fallback missed, say so in the report; never present a partial sweep as complete. If identity is unknown, ask the user for their login or tell them `gh auth login` fixes it.

Without Node, gather the same facts by hand:

```sh
gh api user --jq .login
gh search prs --owner LABSOFT-G9 --author @me --state open
gh search prs --owner LABSOFT-G9 --review-requested @me --state open
gh search issues --owner LABSOFT-G9 --mentions @me --state open
gh pr view <n> --json reviews,comments,reviewRequests,statusCheckRollup,mergeable,headRefOid
gh api "notifications?since=<ISO date>"
git fetch origin && git log origin/main --first-parent --since=3.days --oneline
```

## 2. Decide what is new

Nothing is stored between sweeps. **A thread needs the user when its latest entry is from someone else and the user has not answered after it.** Threads are a PR's conversation (comments and review bodies), each inline review thread, and each issue that mentions or is assigned to the user. A change request the user answered afterwards waits on the reviewer. An approval is news, not a question. Bots (`github-actions`, `dependabot`, `copilot`, any `*[bot]`) never count, and neither do the user's own comments. Look only at the `LABSOFT-G9` org.

## 3. Act on what is addressed to the user

Work in this order, and re-gather after each push.

1. **Your PRs: review points.** Fix every Required point. Fix Optional points that are small and inside the PR; record the others under "Still open" in the PR body. When a reviewer offers options ("pick one", "(a) or (b)"), choose and explain the choice in the reply, as long as it stays inside the PR's scope. **Stop and ask the user** when the choice would change product behaviour beyond what the reviewer described, widen the PR, or touch another person's service.
2. **Your PRs: conflicts and merges.** When something landed on the base branch, merge it into each of the user's PRs that now conflicts (never rebase a shared branch), resolve the conflicts, and run the checks. Fix collisions with what merged (for example a duplicate migration number, or an event type that now has no queue), and do any work a PR promised to do "after X merges".
3. **Your PRs: failing CI.** Read the failing job's log first.
   - Infrastructure (a registry rate limit such as Maven Central's 429, a network timeout, a runner fault): rerun the failed jobs **once**, after that run has finished. If it fails again, report it.
   - A real failure (test, lint, build, scan): treat it as a Required review point.
   - A failure in something the user does not own (`main` red, a teammate's service): report it; do not touch it.
4. **Reviews requested from the user**, oldest request first, one at a time:
   - Check out the PR and read it against the base branch and the services it touches. Run the changed service's own checks (Definition of Done).
   - Check every claim in the PR body against the code. Every finding is reproduced or cited at `file:line`.
   - Verdict: **request changes** if anything is Required; otherwise **approve**. On a PR the user authored, only comment: authors never approve their own changes.
   - Say what was run and what was not.
5. **Mentions and assigned issues.** Answer what is asked, with evidence; if the answer needs a decision only the user can make, ask the user.
6. **After a merge of the user's PR.** For an issue it closes, post a completion record: each acceptance criterion, then the evidence (tests, commits). For an issue it only referenced (`Refs #N`) when the PR delivering its last part merges, post the same record; close the issue only if the user owns it and every criterion has evidence, otherwise ask its reviewer to close it.

### Before every push

- Run the changed service's checks locally (commands in `labdsof-workflow`), and say which ran.
- After a push, untick "Applicable tests/build/checks pass" in the PR body until CI is green **on that commit**, then tick it and name the commit.
- Never write a test count, or claim a result, that did not come from a run of that exact code.
- A push dismisses approvals: re-request review from everyone whose approval it dismissed.
- Keep the PR description true: update the Change, Verification and "Still open" sections when the PR changes.

### Replies and reviews

Short. A table, with one row per point and links to commits (`[abc1234](…/commit/…)`) and lines:

| # | Problem | Fix |
|---|---|---|
| 1 | What is wrong, with a link | What to do. **Required** or **Optional** |

Replies to a review use `# | Point | Done`. No "Generated with" footer in comments; PR descriptions and commits keep the attribution lines the harness adds. Write a bare `@name` only for a real login you mean to notify.

### Never

- Merge a PR, force-push, or rewrite published history.
- Push to another person's branch.
- Approve the user's own PR.
- Change infrastructure, deployments or remote settings (rulesets, project fields, secrets).
- Create a backlog issue without the user's OK. Record the follow-up under "Still open" in the PR instead.

## 4. Wait for CI without polling

If the harness can watch a PR (T3 Code's `watch_pull_request`, for example), watch each PR you pushed to, end the turn, act on the wake, and unwatch before handing back. Otherwise report "CI pending on `<sha>`" and stop. Never use `sleep`, polling loops or `gh run watch`.

## 5. Report

One line per thing that happened and what the sweep did about it, then the user's open PRs:

| PR | Waiting on |
|---|---|
| #181 (RabbitMQ) | Martim to review again |

Add what the sweep could not see, what it left for the user to decide, and follow-ups that wait for a merge. When nothing changed, say so in one sentence and show the table.
