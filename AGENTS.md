# LABDSOF_G9A — agent instructions

**BMC — Building Maintenance Coordinator** (ISEP LABDSOF 26/27): platform to coordinate condominium faults. Repo `LABSOFT-G9/LABDSOF_G9A` (moved from `Phenriquerafael/LABDSOF_G9A`), default branch `main`. Current stage: **Sprint B — implementation**: the services in `services/`, the web client, PR checks behind the required `ci-required` check, and a deployment to dev on every merge to `main`; production is not provisioned yet. These rules apply to every agent (opencode, Codex, Claude Code, T3 Code) working in this repository.

This file holds only the always-on rules. Details (where to find what, commits, branches, PRs, reviews, issues, labels, milestones, DoR/DoD, commands, pitfalls) live in the `labdsof-workflow` skill — load it before any commit, PR, review or issue work, and edit details there, not here.

## Skills

Canonical copies live in `.agents/skills/` (open standard), mirrored byte-for-byte in `.claude/skills/` and `.opencode/skills/`. Edit the canonical copy, copy it over both mirrors, then run `scripts/check-skill-mirrors.sh`.

- `labdsof-workflow` — full team workflow and repository map.
- `grilling` — relentless design-tree interview in rounds, to stress-test a plan or decision; triggers on "grill me" phrasing.
- `grill-me` — user-invoked entry point that starts a `grilling` session.
- `council` — on "council", get read-only review or feedback from three strong models from different providers, then iterate until they are satisfied.
- `sol-loop` — on "sol loop", review the current change with GPT Sol in a bounded loop before or after a PR.
- `sweep` — on "sweep", check your PRs, reviews, review requests, mentions, merges and CI across LABSOFT-G9, act on what is addressed to you, report who each PR is waiting on, and suggest work when nothing needs you. Its read-only helper is `node .agents/skills/sweep/sweep.mjs`.

`grilling` and `grill-me` are vendored from `mattpocock/skills`, `council` and `sol-loop` from `t3dotgg/tstack` (all MIT); keep their `LICENSE` files and pinned `source`.

Optional third-party design skills (`design-taste-frontend`, `design-dna`, `motion-design`, `gsap-*`, `threejs-*`) are pinned in `skills-lock.json` and git-ignored, not committed. Restore them with `npx skills install -a claude-code opencode -y`; add or update one with `npx skills add <repo> -a claude-code opencode -y`, then add it to `.gitignore` and commit only the lockfile.

When applying them to `services/client`, the client is an app (forms, lists, dashboards), not a marketing site:

- Animate with `tw-animate-css` and CSS. Add GSAP, three.js or another animation library only after a recorded team decision (DEC-XX).
- Self-host every font, image and icon: the CSP allows only `'self'`, so CDN fonts and hotlinked photos break in `vite preview` and the image.
- Every animation respects `prefers-reduced-motion` (the client's `styles.css` already has the block).

## Non-negotiables

- Never invent sources, results or evidence; cite exact URLs with access dates and separate supplier claims / observed behaviour / unknown.
- Never commit secrets, tokens, recordings or identifiable participant data.
- Do not mark remote configuration (protections, board, labels) as active without evidence; documentation status is not execution.
- Do not force-push shared branches or rewrite published history; recover with a revert PR.
- Use `Closes #N` only when the PR completes a real GitHub issue; otherwise reference with `Refs #N`.
- Authors never approve their own changes.
- Before creating an issue, query GitHub for the `[ID]` — never assume which drafts are published.

## Quick reference

- Branch from `main` (`docs/DISC-02-competitors`); commit as `<ID>: <imperative summary>`; follow `.github/pull_request_template.md`; squash-merge.
- Documentation-only changes are verified by content, source, consistency and link review; do not claim code tests ran.
- Code changes run the changed service's own checks before the PR (commands in the skill), and need `ci-required` green to merge.
- Commits named `update metrics` are automation; do not hand-edit `workflow-scripts/data/history-sprint-{a,b,c}.json`.
- In T3 Code sessions, register any PR you open for the thread with the `link_pull_request` tool.
