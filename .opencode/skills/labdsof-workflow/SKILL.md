---
name: labdsof-workflow
description: "Use when working in the LABDSOF_G9A repository (Building Maintenance Coordinator, ISEP LABDSOF 26/27): making commits, branches, pull requests, code reviews, GitHub issues, epics, tasks, sub-issues, labels, milestones, DoR/DoD checks, or consulting the team's backlog, governance and workflow conventions."
---

# LABDSOF_G9A — team workflow

Mirrored for every agent harness: canonical `.agents/skills/labdsof-workflow/SKILL.md` (open standard, read by Codex and opencode), copies in `.claude/skills/` (Claude Code) and `.opencode/skills/` (opencode). T3 Code runs these harnesses, so it uses the same files. Edit the canonical copy, copy it over both mirrors, then run `scripts/check-skill-mirrors.sh` (fails on any drift; skips git-ignored skills). Third-party skills pinned in `skills-lock.json` are not committed: `npx skills install -a claude-code opencode -y` restores their files into `.agents/skills/` with symlinks in `.claude/skills/`, and they stay listed in `.gitignore`. The repository root `AGENTS.md` is loaded every session and holds only the always-on rules plus a pointer here; this skill is the single source for the details.

## Project snapshot

- **BMC — Building Maintenance Coordinator**: platform to coordinate condominium faults (report → triage → intervention → closure), with AI-assisted triage.
- Repo: `github.com/LABSOFT-G9/LABDSOF_G9A` (moved from `Phenriquerafael/LABDSOF_G9A`, which redirects), default branch `main`. The board stays Pedro's personal project 9.
- Stage: **Sprint B — implementation** (milestone, 1 Nov–5 Dec 2026). Sprint 1 was discovery and design, with no code (DEC-11).
  - Code: the services in `services/` (`issue`, `dispatch`, `notification` and `calendar-sim` in Java/Spring Boot; `ai-triage` in Python; `client` in React), listed in `.github/services.json`; the shared messaging starter in `platform/`; event contracts in `contracts/` (Protobuf and AsyncAPI); Keycloak's realm in `infra/keycloak/`; RabbitMQ's exchanges, queues and users in `infra/rabbitmq/`.
  - Local stack: `compose.yaml` + `compose.local.yaml`, with `.env` from `.env.example`. RabbitMQ carries the events between Issue, Dispatch and Notification; the AI service does not consume yet. Issue, Dispatch and Notification build from the repository root (`docker build -f services/<name>/Dockerfile .`).
  - CI/CD: every PR runs `.github/workflows/pr.yml`, and `ci-required` must pass to merge. Each merge to `main` runs `dev.yml`, which builds, signs and deploys the images to dev. `prod.yml` (release by `v*` tag) exists, but production is not provisioned yet (US-17-02, #84).
- Team (P1–P5): Pedro (PM, frontend/UX), Ricardo (Tech Lead, issue backend), Afonso (BA/PO, intervention backend), Sandro (AI), Martim (DevOps/QA/security).
- Authors **never approve their own changes**. At least one other member reviews.

## Where to find what

| Topic | File |
|---|---|
| Overview, status table, "start here" | `README.md`; assignment: `LABDSOF-26-27-Assignment.md` |
| Branch, commit, PR, review rules | `documents/governance/git-workflow.md` |
| Backlog workflow, proposed labels/milestones | `documents/governance/issue-management.md` |
| Ready/Done gates | `documents/governance/definition-of-ready.md`, `definition-of-done.md` |
| Roles, working agreement | `documents/governance/team-working-agreement.md` |
| Decisions DEC-XX, feedback FB-XX, limitations LIM-XX | `documents/planning/decisions-and-feedback.md` |
| Sprint phases/deliverables | `documents/planning/sprint-1-plan.md`, `documents/planning/sprint-b-backlog.md` |
| A service's API, rules and local run | `services/<name>/README.md`; event contracts: `contracts/README.md` |
| CI/CD, environments, pipeline settings | `documents/devops/CICD.md`, `documents/devops/pipeline-settings-checklist.md` |
| Board, metrics collector, charts | `documents/planning/project-monitoring.md` |
| Product backlog (epics, stories, MoSCoW) | `documents/05-product-backlog.md` |
| Issue drafts + ownership + publishing steps | `documents/backlog/README.md` (+ `epics/`, `tasks/`) |
| Issue/PR templates | `.github/ISSUE_TEMPLATE/{user-story,epic,task,bug}.md`, `.github/pull_request_template.md` |
| Product docs 01–10, requirements, ADRs | `documents/*.md`, `documents/adr/` |

## Commits and branches

- Short-lived branch from `main`: `feature/US-01-reporting`, `fix/BUG-12-state`, `docs/DISC-02-competitors`.
- Commits: `<ID>: <imperative summary>` — e.g. `US-01: validate building membership`; real example: `DISC-02-01: verify competitor and alternative sources`. Small, purposeful commits.
- No secrets, tokens, env files, recordings or identifiable participant data in commits.
- Do not force-push shared branches or rewrite published history. Docs accompany scope/contract changes in the same PR.

## Pull requests and reviews

- Follow the PR template: Problem and outcome / Traceability / Change / Verification / Preview (frontend only) / Checklist / Deployment and recovery.
- `Closes #N` **only** when a real GitHub issue exists and the PR completes it; otherwise reference with `Refs #N`. Also cite the local backlog ID.
- Request review from another member; resolve comments before merge. Squash merges preferred, preserving item reference and authorship. Delete merged branches when safe.
- **Keeping up with reviews:** the `sweep` skill checks your PRs, review requests, mentions, merges and CI, acts on what is addressed to you under these rules, and reports who each PR is waiting on.
- **Merging to `main`** (branch ruleset): `ci-required` passes, at least one approval by someone other than the last pusher, and every review thread resolved. A new push dismisses earlier approvals. A branch that carries someone else's commits (a merge of another PR, say) needs an approval from someone outside them too (#148). No force-push or deletion of `main`.
- **Frontend work shows media.** Any issue or PR with frontend work (`frontend` label, or changes to UI screens or components) shows screenshots, GIFs or short videos of the work in its "Preview (frontend only)" section. An issue shows the mockup or current state; a PR shows the result.
  - **A caption per screen or flow.** One opening line says where the media was taken: the commit, and mock adapters or the local stack. Then each screen or flow gets a bold caption with its media under it, full width (`![alt text](url)`); a table squeezes tall screens until they cannot be read. A flow's GIF goes first. Several images of one step share a caption. A changed screen gets two captions, "before" and "after".
  - **Worth adding when it helps:** a GIF of the main flow, one screen at phone width (390 px), and one in the dark theme.
  - **Upload, never commit.** Attach the media in the GitHub issue or PR body: never committed or hosted elsewhere, gists included. The repository is public, and an uploaded file stays reachable from its URL even after it is removed from the body.
  - **Demo data and a demo account only.** No real participant data, and no real person's name or email in the signed-in header, which is the easiest leak in a screenshot.
  - **A video's URL alone on its own line.** GitHub shows the player for an `.mp4` only then, so put it under its caption with a blank line between them, never in `![]()`.
  - **Taking the media.** A screenshot taller than the browser window gets the app's sticky top bar stamped over it: use a window tall enough that nothing scrolls. Mock adapters (`npm run dev` in `services/client`, demo personas) are the easiest way. With the local stack up, `npm run dev:stack` gives screenshots of real backend flows without typing Keycloak credentials; the same rules apply: synthetic accounts only, and no real names or emails in the signed-in header. The local stack has no RabbitMQ yet, so Dispatch does not hear of issues from Issue: a flow across the two needs Dispatch's projection filled by hand on a local database, and the opening line says so.
  - **Agents upload only through the person's own browser.** GitHub has no API for these uploads. With a browser tool connected (for example Claude in Chrome) and the person signed in to GitHub, an agent may attach the files in the body's own editor:
    - It first opens every file and checks for real names, emails, addresses or secrets.
    - It uploads only once the person has agreed which file goes under which caption: an upload is public at its URL as soon as it finishes, even if the edit is never saved.
    - It shows the final section and saves only after the person's OK, then reloads and confirms that every image renders.
    - It stops when GitHub asks for sign-in or 2FA, or the editor or the tab behaves unexpectedly.

    Without a browser, the agent writes `TODO: media` under each caption, saves its screenshots outside the repository and says where, and says that a person must add the media before review. It never invents an attachment link.

  Example:

  ```markdown
  Screenshots of this PR's screens, for the record. Taken on `56eb958` with mock adapters. Synthetic data only.

  **Flow: open an issue with a suggestion, fill it in, add a reason**
  ![Triage from the suggestion](https://github.com/user-attachments/assets/...)

  **Report form, before**
  ![Report form before the change](https://github.com/user-attachments/assets/...)

  **Report form, after**
  ![Report form after the change](https://github.com/user-attachments/assets/...)

  **Issue list, phone width (390 px)**
  ![Issue list on a phone](https://github.com/user-attachments/assets/...)

  **Triage flow (video)**

  https://github.com/user-attachments/assets/...
  ```
- Documentation-only PRs: review content, sources and links; **do not claim code tests were run**. Never mark external configuration as active without evidence.
- Recover merged mistakes by a revert PR (not by rewriting history).

## Issues, epics and sub-issues

- Hierarchy: **epic (`EP-XX`) → parent task (`DISC-0x`, `EN-01`, `AI-01`) → delivery task (`DISC-02-01`)**. AI-01 is a direct task under EP-02. Use native GitHub sub-issues in both directions. IDs are stable local identifiers kept in titles: `[DISC-02-01] Verify competitor and alternative sources`.
- Status flow: Backlog → Refinement → Ready → In progress → In review → Done. `Blocked` is a flag with reason/dependency/next action. DoR gates Ready; DoD gates Done. Do not select items that fail the DoR as commitments.
- Drafts live in `documents/backlog/{epics,tasks}/` with a publication field. Publishing steps (README §"Publishing to GitHub"): confirm scope/owner/reviewer/estimate with the team → create epic issues first, then parent tasks, then delivery tasks → convert relative links to repo/commit permalinks → add two-way parent/child links → record the issue URL and mark Published. After publication, GitHub Issues/Projects own live status.
- Never assume which drafts are already published: query GitHub (`gh issue list --repo LABSOFT-G9/LABDSOF_G9A --state all --limit 200`) and match the `[ID]` in titles before creating an issue, to avoid duplicates. Board: personal project 9, `https://github.com/users/Phenriquerafael/projects/9`.
- Labels on GitHub: `Epic`, `Story`, `Task`, `Sub-Task`, `product`, `backend`, `ai`, `devops`, `security`, `frontend`, `documentation`, `bug`, `blocked`, `needs:decision`. Milestones: `Sprint A` (due 2026-11-01), `Sprint B` (2026-12-06), `Sprint C` (2027-01-03); windows: A = 10–31 Oct 2026, B = 1 Nov–5 Dec 2026, C = 6 Dec–3 Jan 2027. The `type:*`/`area:*`/`priority:*` scheme in `issue-management.md` is proposed, not fully applied remotely — check actual labels before creating issues.
- Issue reality rules: docs status ≠ execution; leave acceptance boxes unchecked until evidence is reviewed; attach existing commits/PRs as evidence instead of fabricating prior planning.

## DoR / DoD essentials

- **DoR**: stable ID and epic link, explicit scope with observable acceptance criteria, dependencies resolved, verification strategy, team estimate, agreed owner + reviewer, DoR check recorded with date/author. Extra criteria by type (story/integration/AI/research/spike/documentation) in the file.
- **DoD common**: acceptance criteria met with evidence linked; independent review done and comments resolved; merged via PR referencing the issue ID; docs/decisions/board consistent; no secrets or invented results; limitations explicit.
- Documentation/research work requires content, source, consistency and link review — **not** code tests or container images. Code work adds build/tests/static analysis/CI per the DoD.

## Useful commands

```bash
gh issue list --repo LABSOFT-G9/LABDSOF_G9A --state all --limit 200   # live list of published issues
gh issue create --repo LABSOFT-G9/LABDSOF_G9A --title "[DISC-02-03] ..." --body-file draft.md --label Task --milestone "Sprint A"
gh pr create --repo LABSOFT-G9/LABDSOF_G9A --title "DISC-02-01: ..."   # PR template auto-fills body
gh pr review <n> --comment|--approve|--request-changes   # never on your own PR
# Link a sub-issue (child's numeric database id):
gh api repos/LABSOFT-G9/LABDSOF_G9A/issues/<child> --jq .id
gh api repos/LABSOFT-G9/LABDSOF_G9A/issues/<parent>/sub_issues -f sub_issue_id=<id>
gh pr checks <n>                              # ci-required and the per-service jobs of a PR
```

Reading the board (project 9) needs a token with the `read:project` scope: `gh auth refresh -s read:project`.

Code checks, the same ones CI runs (`.github/actions/build-test/action.yml`), from the service's folder:

```bash
npm ci && npm run verify          # services/client: types, lint, format, Vitest, build
mvn -f ../../platform/bmc-messaging-spring-boot-starter/pom.xml install -DskipTests   # once, before Issue, Dispatch or Notification
mvn --batch-mode verify           # Java services: unit, ArchUnit and integration tests (Testcontainers needs Docker; MessagingIT builds infra/rabbitmq)
pip install -r requirements.txt -r requirements-dev.txt pytest && python -m pytest   # services/ai-triage
scripts/check-contracts.sh        # from the repo root: proto and AsyncAPI agree
docker compose -f compose.yaml -f compose.local.yaml up --build   # local stack, after copying .env.example to .env
npm run dev:stack   # services/client, with the local stack up: real API, one-click sign-in as a seeded persona
```

If `gh issue view`, `gh pr view` or `gh pr edit` fails with `GraphQL: Projects (classic) is being deprecated … (repository.issue.projectCards)` (seen with some `gh` versions), update `gh` or fall back to REST: `gh api repos/LABSOFT-G9/LABDSOF_G9A/issues/<n>`, `gh api -X PATCH repos/LABSOFT-G9/LABDSOF_G9A/pulls/<n> -F body=@body.md`.

## Automation and pitfalls

- Commits named `update metrics` are automation (`.github/workflows/metrics.yml`, daily 06:00 Lisbon time) appending `workflow-scripts/data/`. Do not hand-edit the per-sprint history files (`history-sprint-a.json`, `-b.json`, `-c.json`). `.github/workflows/check-sprints.yml` validates the live issues (Sprint, Status and exactly one type label: Epic, Story, Task or Sub-Task) and chart history, including a snapshot for every UTC day (today, yesterday and older gaps), daily at 18:00 Lisbon time. Fill a missed day only with `reconstruction` metadata (`kind: "missed-collection"`); never as an observed snapshot. When changing the collector, validator or charts, run `node --test workflow-scripts/tests/*.cjs`.
- `grilling` and `grill-me` are vendored from `mattpocock/skills`, and `council` and `sol-loop` from `t3dotgg/tstack` (all MIT). Keep the `LICENSE` file in each skill folder. When updating from upstream, re-pin `metadata.source` to the new commit SHA and re-check the body against upstream. Only `grill-me` differs from upstream: its one line is reworded so it works in every harness.
- Skill frontmatter must parse as strict YAML (Codex and opencode are stricter than Claude Code): quote any value that contains `: `, and keep `name` equal to the folder name.
- `P1–P5` = team members; `P1–P7` = research hypotheses — different namespaces. `Sprint A/B/C` (milestones) vs `Sprint 1/2/3` (narrative) vs `Sprint B` (planning concept, DEC-03 open): do not assume B = Sprint 2.
- Never invent sources, results or evidence. Cite exact URLs with access dates (S01–Sxx) and separate supplier claims / observed behaviour / unknown capabilities. Record unavailable sources as limitations, not current facts.
- DEC register: record decisions with evidence, author, date and affected documents. At least one product/technical decision must actually be revised from lecturer feedback (§5.7) — a scheduled meeting or minutes without a change is not enough.
- In T3 Code sessions, register any PR you open for this thread with `link_pull_request`.
