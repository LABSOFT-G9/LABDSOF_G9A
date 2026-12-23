# BMC workflow recordings, 6 December 2026

> This folder holds video and image files. The team rule is that media is attached to issues and pull requests, not committed. These files are here as a stated exception: they are the Sprint B demonstration deliverable, and they show synthetic accounts and data only.

Recordings of the workflows the Building Maintenance Coordinator supports at the end of Sprint B (LABDSOF 26/27, Group 9). One fault is followed from a resident’s report to closure, through every role.

## Where it was recorded

- Environment: the AWS dev environment, `https://bmc-g9.duckdns.org`. The task first asked for the local Docker stack; it was changed to dev during the session.
- Version: `main` at `85563c9` (merge of PR #207). This is the commit of the last successful `dev.yml` deployment run, created 2026-12-06T16:44:19Z. The recording ran between about 17:34 and 17:50 (Europe/Lisbon) the same day.
- Accounts: the seven synthetic accounts of the realm (`synthetic.*@bmc.example`). Six appear on screen: Resident A1, Resident A2, Resident B1, Administrator A, Contractor and Platform Staff. Administrator B was not used.
- Tooling: Playwright 1.65.2 driving headless Chromium, one browser context per persona, desktop at 1440 × 900 and phone at 390 × 844. Pointer and typing are scripted; every page and every response is the real application.
- Editing: ffmpeg. The film is 1920 × 1080, 30 fps, H.264, with a silent audio track. There is no voice-over: the English captions carry the narration. They are burned into the picture and also provided as `.srt` files.

## Files

| File | Length | What it is |
| --- | --- | --- |
| [`00-bmc-sprint-b-demo.mp4`](00-bmc-sprint-b-demo.mp4) | 10:39 | The whole journey, edited, with title, chapter and recap cards. This is the file to submit. |
| `00-bmc-sprint-b-demo.srt` | | The same captions as a subtitle file. |
| `01-sign-in-and-roles.mp4` (+ `.srt`) | 0:46 | Chapter 1 on its own, without the chapter card. Starts at 0:16 in the film. |
| `02-report-a-fault.mp4` (+ `.srt`) | 0:59 | Chapter 2 on its own, without the chapter card. Starts at 1:06 in the film. |
| `03-ai-triage-and-decision.mp4` (+ `.srt`) | 0:51 | Chapter 3 on its own, without the chapter card. Starts at 2:09 in the film. |
| `04-shared-issue-and-isolation.mp4` (+ `.srt`) | 0:50 | Chapter 4 on its own, without the chapter card. Starts at 3:04 in the film. |
| `05-choose-a-contractor.mp4` (+ `.srt`) | 0:51 | Chapter 5 on its own, without the chapter card. Starts at 3:58 in the film. |
| `06-agreement-and-booking.mp4` (+ `.srt`) | 2:02 | Chapter 6 on its own, without the chapter card. Starts at 4:54 in the film. |
| `07-work-completion-and-rework.mp4` (+ `.srt`) | 1:20 | Chapter 7 on its own, without the chapter card. Starts at 6:59 in the film. |
| `08-closure-and-residents.mp4` (+ `.srt`) | 1:16 | Chapter 8 on its own, without the chapter card. Starts at 8:23 in the film. |
| `09-platform-staff-and-shell.mp4` (+ `.srt`) | 0:34 | Chapter 9 on its own, without the chapter card. Starts at 9:43 in the film. |

## Workflow inventory

| # | Workflow | Stories | Personas and view | What is shown |
| --- | --- | --- | --- | --- |
| 1 | `01-sign-in-and-roles` | EN-02 | Resident A1 (desktop), then a card comparing the four role dashboards | Sign-in page, redirect to Keycloak, dashboard with building and role, role-based menu, account menu, sign-out. Menus of resident, administrator, contractor and platform staff side by side. |
| 2 | `02-report-a-fault` | US-01 | Resident A1 (phone) | Report list, empty-form validation, area list of the building, description in Portuguese, offline banner that blocks sending, sending once back online, receipt with report ID, report page, “Follow the issue”, first notification. |
| 3 | `03-ai-triage-and-decision` | US-03, US-14, US-02 | Administrator A (desktop) | Notification of the new report, critical alert from the rules `critical-alerts-v1` (water near electrics), unconfirmed AI suggestion from `gemini-3.1-flash-lite` with its explanation, “Fill in the suggestion”, reason, saved human decision, status “Triaged”, history with internal entries. |
| 4 | `04-shared-issue-and-isolation` | US-04 | Administrator A (desktop), Resident A2 (phone), Resident B1 (phone) | Administrator shares a summary with the building. A neighbour sees the shared issue without the report text or its author, says “this affects me too”, asks to be notified. A resident of Building B does not see the issue in the list and gets “Page not found” on the direct link. |
| 5 | `05-choose-a-contractor` | US-06, US-07 | Administrator A (desktop) | Eligible contractors and the stated selection criteria, what is not estimated, draft request (work, window, terms), approval refused because the first contractor has no BMC account, change of contractor, approval of version 1. |
| 6 | `06-agreement-and-booking` | US-07, US-08 | Contractor (desktop), Administrator A (desktop) | Contractor’s notification and request list, request detail without resident data, counterproposal (version 2, later window, 120.00 EUR). Administrator approves version 2. Calendar booking goes “Pending”, then “Rejected” because the contractor’s calendar is busy. Administrator confirms a booking by hand (other time, agreed by phone, with a reason): booking “Confirmed”, issue “Scheduled”. |
| 7 | `07-work-completion-and-rework` | US-09 | Contractor (desktop), Administrator A (desktop) | Contractor starts work and reports completion. Administrator sees “Awaiting validation” and sends the work back with a reason. Contractor sees the reason and reports completion a second time. |
| 8 | `08-closure-and-residents` | US-09, US-10 | Administrator A (desktop), Resident A1 (phone), Resident A2 (phone) | “Validate and close”: issue “Resolved”, intervention closed, full history. The reporter’s notifications and resident-side history, “Mark all as read”. The neighbour’s notifications. Administrator reopens the resolved issue with a reason. |
| 9 | `09-platform-staff-and-shell` | EN-02 | Platform staff (desktop), Administrator A (desktop) | Platform staff menu and the Admin placeholder page. Settings: theme (system, light, dark), the issue list in dark theme, collapsed sidebar. |

## Screenshots

Taken after the recording, from the pages the run left on dev, in a window as tall as the content so nothing scrolls. They show the final state: the issue is “In triage” again because the last step of the recording reopens it.

- `01-sign-in-and-roles-dashboard-administrator.png`
- `01-sign-in-and-roles-dashboard-contractor.png`
- `01-sign-in-and-roles-dashboard-platform-staff.png`
- `01-sign-in-and-roles-dashboard-resident.png`
- `02-report-a-fault-report-page-phone.png`
- `03-ai-triage-and-decision-issue-as-administrator.png`
- `04-shared-issue-and-isolation-issue-as-neighbour-phone.png`
- `04-shared-issue-and-isolation-other-building-phone.png`
- `06-agreement-and-booking-request-as-contractor.png`
- `08-closure-and-residents-issue-as-reporter-phone.png`
- `09-platform-staff-and-shell-admin-as-resident.png`
- `09-platform-staff-and-shell-admin-as-staff.png`

## What the run created on dev

- Report `01a24c6d-487d-728b-9968-d085cd5f3c19` and issue `01a24c6d-487d-707c-b22f-39440151a7ee` in Synthetic Building A (Garage level -1), with request `01a24c70-fddc-71cc-a9c0-8f7083432c75`. The issue ends “In triage” after the reopen.
- A rehearsal run made earlier the same day left a second issue, `01a24c58-d557-76c7-92fa-a9a711ff442a`, now “Resolved”, and a confirmed booking in the calendar simulator for 8 December 14:00–16:00.
- Before recording, the notifications of Resident A1, Resident A2, Administrator A and the Contractor were marked as read and the rehearsal issue was closed. Closing it produced one more “An issue you follow was resolved” notification, so Resident A1’s bell already shows 1 when chapter 2 starts, and the notification lists also show older, read entries from the rehearsal.
- Dev already held four older issues in Building A. They appear in the issue lists and were left as they were.

## What is not in the recording, and why

- The fallback to `rules-v1` when the AI is unavailable (US-14). It needs the AI provider to fail, which cannot be caused from the browser on dev. The independent critical alert, which does not depend on the AI, is shown.
- Scripted calendar failures such as timeouts or lost bookings (US-08). The simulator’s control API is enabled only on the local stack.
- An automatic calendar confirmation. It happened in the rehearsal run (reference `SIM-BK-38f7b5f9-10001`). In the recorded take the same contractor and window were asked for again, so the calendar answered “Rejected” and the film shows that refusal and the manual confirmation instead. The refusal is real, not staged.
- “Close manually” and “Cancel the issue”, declining a request, withdrawing an “affects me too”, and Administrator B’s view of Building B. The buttons are visible in the film but were not exercised.
- The Admin page is a placeholder in Sprint B.

## Honesty notes on the edit

- Each clip is a continuous screen capture. Between clips the script waited, unrecorded, for events to arrive (for example the AI suggestion and notifications), so the film does not show how long those took.
- In chapter 6, one 10-second wait for the calendar answer was shortened to 5 seconds.
- The role comparison in chapter 1 is a card made from four screenshots of the real dashboards, taken after the run.

## Behaviour noticed while recording (nothing was changed)

1. An older shared issue on dev (`01a22459-…`, Building A) has a joke text as its shared summary, visible to every resident of the building who opens it. It was kept out of the recording; someone should replace it before a live demo.
2. After sharing a summary, the triage form on the same page shows “This issue has changed since you opened it”.
3. After changing the contractor on a draft, the alert “This contractor has no BMC account” stays visible until the next approval.
4. Contractor notifications are plain text, not links, and the contractor receives “You have a new work request” twice (after the approval of version 1 and again after the approval of the counterproposal).
5. The contractor’s dashboard says “You are not a member of any building yet. An administrator invites residents by email.”, which is resident wording.
6. Platform staff also get “Requests” in the menu.
7. Right after an action, short-lived messages such as “Dispatch sees it as In triage” or “The intervention has not ended yet” can appear until the event arrives.
8. On the report form, validation messages stay on screen after the field is filled, until the form is sent again.
9. After the manual booking, the contractor’s request shows the agreed terms with the original window (8 December 14:00–16:00) next to a confirmed booking for 9 December 10:00–12:00.

## Privacy check

Checked on 6 December 2026, after the final export:

- The film was reviewed from start to end on contact sheets (one frame every 6 seconds, 107 frames), plus the sign-in frames at full size. The nine chapter clips are cut from the same rendered parts without re-encoding; each was checked to decode without errors.
- All twelve screenshots were opened.
- Result: only synthetic accounts (`synthetic.*@bmc.example`), synthetic buildings and contractors, and text typed for this recording appear. The password is typed into Keycloak’s masked field and is never shown. There are no tokens, no `.env` contents, no terminal windows and no other browser tabs: the capture is the page area of a headless browser.
- The names on the title card (Pedro, Ricardo, Afonso, Sandro, Martim) are the team’s first names, as on the Sprint B deck. They are the only real names in the files.
- The UUIDs on screen (report ID, an error reference) identify synthetic records on dev.
- The files were first kept outside the repository. They were committed here on 6 December 2026 at Ricardo’s request, as an exception to the team rule that recordings are not committed. The exception is stated in the pull request that added this folder, for the reviewer to accept or refuse.

## Technical details of the film

`codec_name=h264, width=1920, height=1080, r_frame_rate=30/1, duration=639.733000, size=26247571`
