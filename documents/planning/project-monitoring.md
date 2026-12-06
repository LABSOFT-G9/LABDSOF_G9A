# Project monitoring

**Status:** collector and chart paths configured; live project access, workflow execution and real measurements remain to be verified.

## 1. Assignment requirements and chosen evidence

The [assignment](../../LABDSOF-26-27-Assignment.md) requires the evidence below. The recording formats are our choices; it does **not** mandate a burndown, burnup or cumulative-flow chart. Optional capacity analysis, blocker-age indicators and retrospective actions are not part of this required evidence list.

| Assignment requirement | Reference | Chosen evidence and location |
|---|---|---|
| Prioritised backlog and acceptance criteria | §7.1.2, §8.2 | [Product backlog](../05-product-backlog.md), linked to board items with priority and acceptance criteria |
| Sprint planning, goals and initial release plan | §7.1.2, §8.2 | Sprint dates, selected items and goal in the [sprint plan](sprint-1-plan.md) / sprint backlog; release milestones remain to be confirmed |
| Assign and track work; monitor progress | §8.2 | Owners and current statuses on the board; sprint goal outcome and a dated progress chart in the sprint review. Section 4 explains the chart choices |
| Record decisions and stakeholder feedback | §8.2 | [Decisions and feedback](decisions-and-feedback.md), with source, date, rationale and affected items |
| Revise at least one product or technical decision following lecturer/investor feedback | §5.7 | Actual previous → revised decision and rationale, using the [review template](../templates/investor-review.md); a scheduled meeting is not evidence |
| Define product risks and measurable success criteria | §5.4 | [Product vision](../04-product-vision.md), supported by research and evaluation evidence |
| Demonstrate collaborative engineering and quality | §8.1, §8.3, §8.5 | Linked PRs, reviews, tests and CI results; acceptance evidence organised using the [DoD](../governance/definition-of-done.md) |
| Demonstrate individual contributions | §7.3.2, §10, §12 | Individual contribution statements linked to implementation, reviews, research, decisions and documentation. Explain impact; raw commit counts are insufficient |

The operational dashboard required by §6.7 and §7.3.2 monitors the running application. It is separate from these project-management charts.

## 2. Common measurement rules

- Use the board for operational status, following [issue conventions](../governance/issue-management.md). Update the documentation at reviews.
- Record the sprint dates, selected issue IDs and starting scope before measuring progress. Record dated scope additions/removals and reopenings.
- Count delivery items once: do not count both an epic and its children. Use item counts initially; the snapshot script does not capture estimates.
- Done means the acceptance criteria and DoD are met. Missing data does not mean Done. Counts indicate progress, not equal effort or individual productivity.
- Use one reporting timezone, retain UTC source timestamps and show missing snapshots as gaps.
- Save the selected chart, source data, sprint goal outcome and evidence links in `documents/planning/sprint-N-review.md` for each official sprint. These review records are to be created when evidence exists.

## 3. Data collection and configuration

Files: [snapshot.js](../../workflow-scripts/snapshot.js), [metrics.yml](../../.github/workflows/metrics.yml), [chart.html](../../workflow-scripts/chart.html) and [burndown.html](../../workflow-scripts/burndown.html).

### Implemented configuration

- Repository: `LABSOFT-G9/LABDSOF_G9A` (transferred from `Phenriquerafael/LABDSOF_G9A` on 2026-11-16); project number: `9`. These values are constants at the top of `snapshot.js` (`repoOwner`, `projectOwner`) and `check-sprints.js`, not placeholders. The collector queries personal project `9` directly under user `Phenriquerafael`, which still owns the board; a repository link is not required. The token must have access to the project. Confirm the owner and number in the project URL (`https://github.com/users/Phenriquerafael/projects/9`). In the supplied URL ending `/projects/9/views/3`, `9` is the project number and `3` is a view ID; the collector reads the project without applying view-specific filters.
- The collector runs as CommonJS on Node 20 without requiring a root `package.json`. Run it from the repository root with `node workflow-scripts/snapshot.js`, with `GITHUB_TOKEN` supplied through the environment.
- All output paths are resolved relative to the script: history is split into one file per sprint, `workflow-scripts/data/history-sprint-a.json`, `history-sprint-b.json` and `history-sprint-c.json` (shared logic in [history-files.js](../../workflow-scripts/history-files.js)). Each snapshot is appended to the file of the sprint whose calendar contains its UTC collection day (A: 10–31 Oct 2026, B: 1 Nov–5 Dec 2026, C: 6 Dec 2026–3 Jan 2027; earlier days go to A and later days to C). Membership of an issue in a sprint is still taken from its `sprint` attribute, not from the file it is stored in. The former `history.json` was split into these files on 7 November 2026 without changing any snapshot; readers reject a snapshot stored in the wrong sprint file; `workflow-scripts/data/raw/` holds one consolidated export per successful collection, matching `example.json`: `data.repository.projectsV2.nodes[]` contains project metadata and `items.nodes[]`, with issue `content.number`, `content.title`, `sprint` and `fieldValues.nodes[]` containing the Status and assigned Sprint values with their field names. Each issue in the history files has `{ id, status, sprint, labels }`; `sprint` preserves the board label or is `null` when unassigned, and `labels` lists the issue's GitHub label names (sorted; empty array when it has none). Raw exports carry the same `labels` array on each item. Snapshots collected before 7 November 2026 were backfilled on that date and carry a `labelsBackfill` object (source, rule, date); they are not observed label values. Sprint B snapshots received the issues' current GitHub labels, applied retroactively to every day. Sprint A snapshots received only an issue type derived from the title code in the same-timestamp raw export (`EP-NN` = Epic; `US-NN` = Story; other `X-NN` = Task; `X-NN-NN` = Sub-Task); other labels were not recorded then and are not inferred. The 10 October snapshot has no raw export, so its titles were taken from the 11 October export. All item pages are combined; only issues from the configured repository are included. These are normalized exports, not verbatim API responses; unrelated fields and empty field objects are omitted. Each new raw export includes a top-level `date` in ISO 8601 UTC, identical to its history entry. Its filename uses the same timestamp with colons replaced by hyphens, followed by the process ID: `2026-10-10T14-30-00.123Z-2358.json`. Older raw files retain their original format. Existing history is appended, not reset.
- The project is resolved directly by owner and number; its items are paginated. Status and Sprint are retrieved directly by field name rather than from a limited field list, using [GitHub's project field API](https://docs.github.com/en/graphql/reference/projects).
- Only issues from the configured repository are counted; PRs, draft items and issues from other repositories are excluded. The collector queries active project items: preserve review evidence before archiving/removing items. It collects the whole project, including each issue?s Sprint assignment, so the page can filter without recollecting data. The `sprintFieldName` constant defaults to `Sprint`; single-select, iteration and text fields are supported. A missing field or unassigned value is saved as `null` and logged. Configure the board field and assign values before collecting sprint measurements. Old snapshots are not backfilled from current assignments.
- HTTP/GraphQL errors, inaccessible items, missing Status values, invalid pagination and empty collections stop the run without appending to history. Invalid existing history is not overwritten. History is replaced only after the complete snapshot has been written to a temporary file.
- Both HTML pages load and merge the three per-sprint history files (or several locally selected files) and offer an issue-type filter: All types, Epic, Story, Story & Task, or Sub-Task, based on each snapshot's recorded labels. Stored snapshots are all labelled; any future snapshot without labels would show as a gap under a type filter; issues without exactly one type label appear only under All types. `chart.html` renders stacked status counts with an All/A/B/C filter based on each issue?s `sprint` attribute; `burndown.html` defaults to all issues and filters by predefined sprint, plots remaining/ideal/scope lines, shows an issue list and daily table, supports local JSON selection and exports daily CSV data. Filters refresh automatically; no manual issue-number list is required.
- The workflow runs daily at `06:00 Europe/Lisbon` (with automatic daylight-saving adjustment) or manually, runs the collector and pushes `workflow-scripts/data/` to `main` as a commit titled `update metrics`. `main` requires a reviewed PR (ruleset `main-review`; tags are covered by `tags-maintainers-only`), so the push uses a token from a dedicated GitHub App that is the only bypass actor on `main-review`; human changes still need review. The collector itself reads the board with `MY_PAT`, because the App cannot read a personal project. The Dev workflow ignores pushes that only touch `workflow-scripts/data/`, so snapshot commits do not rebuild or redeploy dev. Concurrent workflow runs are serialised; commit/push failures remain visible.

### Checks still required before automated collection

1. Configure the Actions secret `MY_PAT` with read access to the repository and `read:project` on the board. It is passed to the collector as `GITHUB_TOKEN`; do not add tokens to tracked files. An organisation admin creates the metrics GitHub App (repository permission Contents: read and write, installed on this repository only), stores its client ID and private key as the secrets `METRICS_APP_CLIENT_ID` and `METRICS_APP_PRIVATE_KEY` in the `metrics` environment (deployment branches: `main` only; the job declares `environment: metrics`), and adds the App, and nobody else, as a bypass actor on the `main-review` ruleset. Until this is done, the push step fails.
2. Confirm the project URL identifies personal project `9` under `Phenriquerafael`, the token has `read:project` access, its single-select field is named `Status`, and each tracked issue has a value. If the URL uses `/orgs/` instead of `/users/`, the lookup must use an organisation owner rather than the current user query. Also configure the `Sprint` field with `A`/`Sprint A`, `B`/`Sprint B` and `C`/`Sprint C` assignments. The completed-status dropdown defaults to `Done`, includes predefined options and adds statuses found in the loaded history.
3. Confirm that each run's `update metrics` commit reaches `main` and that no Dev workflow run starts for it. Ensure the workflow is available on the repository's default branch for scheduled execution.
4. If earlier history exists at an old path, preserve and migrate it into the per-sprint `workflow-scripts/data/history-sprint-*.json` files before the first run; do not silently start a new series or concatenate overlapping histories.
5. Run the workflow manually and inspect the saved history, consolidated raw export and resulting commit. Then verify scheduled collection. Live token permissions and project visibility have not been verified locally. The collector logs active item counts, item types and issue repositories. If no issues match, use that summary to distinguish an empty board, draft-only cards or issues belonging to another repository. Draft cards must be converted to repository issues (or existing issues added to the project) for the current issue-number-based charts; transferring a project does not transfer its issues.
6. Serve `workflow-scripts/` through HTTP and open either chart. Alternatively, open `burndown.html` directly and select a local history file. Select a sprint and completed status; review the issue list and missing-data messages.

The collector, workflow paths and chart defaults are aligned. Configuration is implemented; successful local checks do not constitute evidence of live collection or completed project work.

### Scheduled-run investigation (22 October 2026)

Observed through the GitHub API: the repository is not a fork or archived, its default branch is main, and Metrics Snapshot is active. The workflow was registered in LABDSOF_G9A on 21 October 2026 at 17:22:21 UTC. At inspection, its two recorded runs were manual; the latest [manual run](https://github.com/Phenriquerafael/LABDSOF_G9A/actions/runs/39652644707) succeeded, including collection and pushing data. No scheduled run was recorded. This confirms that manual execution works but does not identify why the scheduler missed a trigger.

The workflow then scheduled collection at midnight Lisbon time using cron `0 0 * * *` with `timezone: Europe/Lisbon` (superseded on 25 November 2026 by `0 6 * * *`; see [Daily coverage and filled gaps](#daily-coverage-and-filled-gaps-25-november-2026)). It follows daylight-saving changes. Manual dispatch and scheduled runs both execute the snapshot job directly; no diagnostic input, probe job or cron-string job conditions remain. Publish this cleanup to `main` before relying on it.

The earlier [manual diagnostic](https://github.com/Phenriquerafael/LABDSOF_G9A/actions/runs/39807294532), created at 15:42:07 UTC on 22 October, succeeded with the collector skipped. This established manual execution only. The temporary UTC/Lisbon probes have now been removed; that cleanup does not establish that automatic scheduling has recovered.

After publication, check Actions for a run with event `schedule` after the next midnight in Lisbon, then verify that its snapshot job collected and committed data. GitHub documents that start-of-hour triggers can be delayed or dropped under load; the cause of the earlier missing triggers remains unconfirmed. Sources: [timezone-aware schedule syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule) and [trigger troubleshooting](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows), accessed 22 October 2026.

### Unified chart-data alerts at 18:00

[Validate chart data](../../.github/workflows/check-sprints.yml) replaces the standalone missing-sprint workflow in the same file. It runs daily at **18:00 Europe/Lisbon**, following daylight-saving changes, and supports manual dispatch. Collection runs at 06:00 Lisbon time, so the check sees today's snapshot (or its absence) before the UTC day ends. Live assignments corrected after the check are collected by the next morning's run. The validation workflow does not depend on Metrics Snapshot completing and does not block its execution.

The workflow runs [validate-chart-data.js](../../workflow-scripts/validate-chart-data.js), reusing the live GitHub queries in [check-sprints.js](../../workflow-scripts/check-sprints.js) and the existing `MY_PAT` secret. It reads project 9, open issues in `Phenriquerafael/LABDSOF_G9A`, and the existing per-sprint history files `workflow-scripts/data/history-sprint-{a,b,c}.json`, merged chronologically. No issues, metrics files or repository data are modified. Publish the workflow and scripts to the default branch before expecting scheduled alerts.

| Check | Behaviour |
|---|---|
| Missing or unrecognised Sprint | Error for any issue in the live collection candidate (including closed issues still active in project 9) without A/Sprint A, B/Sprint B or C/Sprint C, case-insensitive. Open issues outside the active project also fail. |
| Missing or invalid Status | Error for live candidate issues or open issues outside the active project with missing/unusable values or statuses outside the current Status options. Stored statuses outside current options generate a historical warning; structurally unusable status data still fails integrity validation. |
| Missing or ambiguous issue type | Error for any live candidate or open issue without exactly one of the labels `Epic`, `Story`, `Task` or `Sub-Task` (case-insensitive; other labels such as `frontend` are ignored). The same rule applies to every issue in every stored snapshot, which must be fully labelled (see backfill above); a stored issue without labels or without exactly one type label is an error. |
| History integrity | Error for unreadable/invalid JSON in any sprint file, a snapshot stored in the wrong sprint file, labels that are not an array of text, empty history, invalid UTC dates, dates more than five minutes into the future, duplicate timestamps, out-of-order snapshots, missing issue arrays, invalid/duplicate issue IDs, unusable statuses or invalid sprint types. |
| Historical sprint coverage | Missing/unrecognised assignments across stored snapshots, including the latest, produce one consolidated historical warning with expandable per-snapshot details. They do not fail current preflight validation; missing assignments in the live candidate still fail. Historical values are never inferred or backfilled. |
| Stale collection | Error when the newest structurally valid snapshot is older than 26 hours, or no valid snapshot exists. |
| Daily coverage | Charts plot one value per UTC day. From the first valid snapshot to today (within the A/B/C calendar): error when today has no snapshot after 12:00 UTC (warning before then; run Metrics Snapshot manually before 00:00 UTC), error when yesterday has none, and one warning listing older days without a snapshot. Filled days with `reconstruction` metadata count as covered. |
| Scope reduction | Warning listing issues missing between the latest two valid snapshots, and issues from the latest snapshot no longer active in the live repository/project. Removals, archiving and transfers may be legitimate. |
| Current sprint empty | Warning when open issues exist but none belongs to the sprint current in Lisbon's calendar. Also warns outside configured A/B/C dates; no open issues may legitimately mean all work is complete. |

The validator uses the same A/B/C periods as the burndown; a regression test checks those dates remain aligned. Live Sprint is read from the project field, not issue milestones. Closed issues still active in the project are included in the collection candidate and validated alongside open issues. Open issues outside the project are additionally flagged. The candidate is built in memory from current project data; no snapshot is written. Single-select, iteration and text Sprint fields are supported.

All results are combined in one job summary with issue links and Actions error/warning annotations. Errors fail the run; warnings alone do not. Missing token/access/API failures are reported as incomplete checks and do not prevent local history validation. The checker attempts live validation even if history cannot be read. Exit codes: 0 = no errors (warnings may exist), 1 = validation errors, 2 = unexpected execution failure. Warnings alone do not generate a failed-workflow notification.

Enable [Actions notifications](https://docs.github.com/en/subscriptions-and-notifications/how-tos/managing-github-actions-notifications), optionally for failed workflows only. Notification delivery follows your settings and [GitHub recipient rules](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs), not an automatic team-wide broadcast (sources accessed 25 October 2026).

After corrections, run **Validate chart data** manually. Project-field edits do not trigger it immediately. The 18:00 check validates current live data and existing history, not the next scheduled snapshot. The collector retains its own write-time validations. Neither the validation schedule nor the collection schedule can guarantee execution if GitHub's scheduler is unavailable; independent monitoring would be required for that case.

Verification: `node --test workflow-scripts/tests/check-sprints.test.cjs workflow-scripts/tests/validate-chart-data.test.cjs workflow-scripts/tests/metrics.test.cjs`. Mocked tests cover API pagination/access failures, sprint/status validation, stale/future/invalid history, scope changes, current-sprint checks and chart regressions. Live workflow execution remains to be verified after publication.

### Historical identity across the repository transfer

The validator derives a comparison view of historical IDs using [issue-migration.json](../../workflow-scripts/config/issue-migration.json) and [history-identity.js](../../workflow-scripts/history-identity.js). It does not modify the history files, raw files, or recorded Sprint/Status values. The mapping applies only inside validation; HTML charts still read the original history.

Evidence: all 33 issues in `2026-10-21T03-25-51.250Z-2346.json` have unique, exact title matches in `2026-10-25T22-48-45.110Z-2656.json`; 32 numbers changed, and old/new #17 is the same issue. All 33 mapped numbers/titles were also verified in `2026-10-21T18-26-07.504Z-2149.json`, the first observed new-repository snapshot. The manifest records source files and both boundary timestamps.

Snapshots at/before the old boundary are interpreted in the old repository's namespace and mapped to current IDs. At/after the first new snapshot, IDs remain unchanged. A snapshot inside the unresolved interval, or an old ID without a verified mapping, fails validation rather than producing a potentially incorrect link or scope comparison. Old/new numbering is never matched by numeric equality alone.

Missing historical sprints remain visible in one warning, with details retained in the summary. Current assignments cannot establish earlier sprint membership. The regression replay through the supplied 25 October 22:48 snapshot yields zero errors and one historical sprint warning when the latest raw assignments are used as the candidate; this is a local replay, not evidence of live GitHub state.

## 4. Charts and flow measures

These are ways to satisfy progress monitoring, not additional assignment requirements. Use burndown as the main sprint chart; use the others only where they help explain progress.

### 4.1 Burndown — remaining sprint work

**Calculation and interpretation**

For each UTC reporting day, use the latest snapshot and count issues assigned to the selected sprint. Remaining work is that scope minus issues in the selected completed status (case-insensitive). **All sprints** counts all repository issues, including unassigned issues. Assignments are taken from each historical snapshot, so additions, removals and sprint transfers change the recorded scope. The separate scope line helps distinguish these changes from completion; a drop in remaining work alone is not evidence of completion.

The ideal line uses the first non-empty, complete observed scope within the selected period: `reference scope ? (1 ? elapsed weekdays / remaining weekdays)`. It begins on that observation date and reaches zero at the period end, decreasing on Monday?Friday only (public holidays are not excluded). If collection began late, this is a late reference, not the original sprint commitment. There is no ideal line before that observation or if no working days remain after it. Later scope changes do not rebase the ideal line.

Missing daily snapshots, duplicate IDs or unknown selected statuses produce gaps. For a sprint filter, snapshots missing the `sprint` attribute on any issue also produce gaps because membership is unknown. Explicit `sprint: null` means unassigned and is excluded from a specific sprint; it is included under **All sprints**. Historical assignments are never inferred from collection dates. A complete snapshot with zero matching issues records zero scope. Archived/removed issues disappear from scope; this is not recorded as completion.

**Data source and implementation ? custom API snapshots and chart**

Open [burndown.html](../../workflow-scripts/burndown.html):

1. Serve the page through HTTP to load the three default history files automatically, or select one or more local `history-sprint-*.json` files. Local files are read in the browser without uploading. The expandable data-source section allows different comma-separated URLs; use **Reload history** to refresh it. Optionally choose an **Issue type filter** (All types, Epic, Story, Story & Task, Sub-Task); the issue list shows each issue's recorded type.
2. Choose **All sprints** (default) or a predefined sprint. Dates are inclusive and in UTC:

   | Sprint | Start | End |
   |---|---|---|
   | A | 10 October 2026 | 31 October 2026 |
   | B | 15 November 2026 | 5 December 2026 |
   | C | 6 December 2026 | 3 January 2027 |

3. Choose the **Completed status**, default `Done`. Sprint and status changes update automatically. The issue list shows assignments from the latest snapshot on or before the selected period end, including planned work if the sprint has not started; its source timestamp is displayed. The chart only uses snapshots within the selected dates.
4. Review the issue list, daily values and gaps. **Download daily CSV** preserves `sprint,issue_type,completed_status,date_utc,total_scope,done,remaining,ideal,data_quality` with the review.

Sprint labels `A` and `Sprint A` (likewise B/C) match case-insensitively. Other labels remain visible in **All sprints** but do not match the predefined filters. All-sprints dates span 10 October 2026?3 January 2027. The date presets are in `SPRINTS` in the HTML. The years are based on the current 2026/27 assignment period.

The page includes labelled controls, visible keyboard focus, a live status message, scrollable tables and distinct line styles. If Chart.js cannot load, the issue list, daily table and CSV remain available. Older history without sprint attributes works in **All sprints**, but cannot establish historical sprint membership. Run the updated collector to start recording it; no earlier progress is inferred.

Run the local regression checks with `node --test workflow-scripts/tests/metrics.test.cjs`. These use mocked API responses and the page?s calculation code; they do not verify live GitHub access.

### 4.2 Current status distribution — where work stands

**Calculation and interpretation**

Count selected items in each workflow status. The distribution shows how much work is waiting, active, under review or Done. It is a current snapshot, not evidence of how long items have spent there.

**Data source and implementation — GitHub Projects native Insights**

Create a current chart, filter to the sprint and group item counts by Status. Save its configuration and a dated capture for the review. Native Insights provides current charts and filtering; no custom API collector is needed for this view. [GitHub documentation](https://docs.github.com/en/issues/planning-and-tracking-with-projects/viewing-insights-from-your-project/about-insights-for-projects)

### 4.3 Cumulative flow — status distribution over time

**Calculation and interpretation**

For each daily snapshot, count sprint items by Status and plot stacked areas in workflow order. A widening In review band indicates an increasing review queue; it does not establish the cause. Scope changes and reopened work can change the bands. Daily snapshots do not provide exact transition times or cycle times.

**Data source and implementation — custom API snapshots and existing HTML**

Use `snapshot.js` history with `chart.html`, which already renders stacked status counts. Use the Sprint selector to filter each snapshot by its issue-level `sprint` attribute (A or Sprint A, likewise B/C, case-insensitive). The CFD keeps the full historical date range; dates do not determine membership. All sprints includes unassigned issues. For a selected sprint, missing sprint attributes or legacy aggregate snapshots produce gaps, while known assignments with no matches produce zero counts. Label it as status history with scope changes, rather than assuming all movement is forward.

### 4.4 Burnup — completed work and scope

**Calculation and interpretation**

Plot completed items and total scope over time. This helps distinguish delivery progress from growth in scope. State whether completion means board Status = Done or issue closure; these definitions are not automatically equivalent.

**Data source and implementation — native Insights or custom snapshots**

GitHub Projects offers a native historical Burn up chart based on issue/PR states. Use it if those states match the team's completion policy. For the exact sprint-scope and board-Status definition above, calculate Done and total scope from the snapshot table and add a custom chart. Native Insights excludes archived/deleted items, so preserve review evidence before removing them. [GitHub documentation](https://docs.github.com/en/issues/planning-and-tracking-with-projects/viewing-insights-from-your-project/about-insights-for-projects)


### Retrospective Sprint B planning baseline (5 November 2026)

At the user?s explicit request, the four 1 November snapshots and a new synthetic 2 November entry in the history (now stored in `history-sprint-b.json`) represent 13 Sprint B issues as Backlog: #2, #3, #4, #5, #9, #10, #56, #58, #59, #60, #61, #65 and #66. The scope list comes from `data/raw/2026-11-03T22-58-16.925Z-2181.json`. The seven added issues were created in GitHub on 3 November; their presence on earlier dates represents retrospective planned scope, not observed issue existence.

Each affected snapshot has `reconstruction` metadata listing assumptions, issue IDs and source information. The 2 November timestamp `00:00:00.000Z` is a daily placeholder, not a collection time. Its non-Sprint-B values are carried forward from 1 November at 21:47:09.987 UTC. Original raw files are unchanged. Other dates are unchanged, including the real 3 November 00:39 snapshot that still contains six Sprint B issues; resulting scope changes must not be interpreted as completed work.

Both charts flag reconstructed data. The burndown daily table and CSV distinguish reconstructed values through `data_quality`. These values may be used to discuss the planned baseline, but must not be presented as measurements recovered from 1?2 November.

### Sprint B carry-over of #12 and #19 (7 November 2026)

The 7 November 2026 collection (`data/raw/2026-11-07T02-10-14.551Z-2303.json`) moved #12 and #19 from Sprint A to Sprint B. At the user's request, every Sprint B snapshot before 7 November (1 to 6 November) now records them as `Sprint B`, so those days count 15 issues instead of 13 (6 instead of 8 on the real 3 November 00:39 snapshot). Their recorded status is unchanged, and the original Sprint A assignment is documented in a `sprintBackfill` object on each changed snapshot. Sprint A snapshots are unchanged. These are retroactive assignments, not observed ones; the burndown `data_quality` column says so.

### Daily coverage and filled gaps (25 November 2026)

The charts group snapshots by UTC day, and a UTC day without a snapshot is a gap. Sprint B had five: 9, 11, 16, 19 and 23 November. Observed in the Actions run list: the collection was scheduled at 18:00 Lisbon (`0 18 * * *`, changed from `0 0 * * *` on 28 October while its comment still said midnight), but scheduled runs started between about 21:30 and 03:50 UTC. When one run started just before 00:00 UTC and the next just after, one UTC day got two snapshots and the day between got none (9, 11, 19 and 23 November). On 16 November no scheduled run started, two manual runs failed, and the late scheduled run at 01:40 UTC on 17 November also failed.

Changes:

- Collection now runs at **06:00 Europe/Lisbon** (`0 6 * * *`). That is 05:00 or 06:00 UTC, so even a run that starts ten hours late lands on the same UTC day.
- [Validate chart data](../../.github/workflows/check-sprints.yml) now runs at **18:00 Europe/Lisbon** (`0 18 * * *`), after the collection and before the UTC day ends. A new **Daily coverage** check reports UTC days without a snapshot, from the first valid snapshot to today, within the sprint calendar. No snapshot for today fails the check after 12:00 UTC (a warning before then), while a manual Metrics Snapshot run can still fill the day. No snapshot for yesterday fails as a new gap. Older gaps are a warning that lists the dates.
- At the user's request, the five gap days were filled with the issue list of a neighbouring real collection. Each filled snapshot has a placeholder timestamp `00:00:00.000Z` and `reconstruction` metadata with `kind: "missed-collection"`, `syntheticSnapshot: true`, `copiedFrom` (the source collection) and assumptions. For 9, 11, 16 and 19 November the collections before and after record identical issues, statuses, sprints and labels. For 23 November the issue list equals the next collection (24 November 02:25 UTC) and differs from the previous one (22 November 23:19 UTC); the change happened between them at an unknown time. These values are inferred, not observed: the burndown `data_quality` column shows "Filled missed collection (not observed)", and `chart.html` marks them `[reconstructed]`.

GitHub's scheduler can still delay or drop a run. The daily check makes that visible on the same day; it does not guarantee collection.
