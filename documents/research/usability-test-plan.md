# Usability test plan (UX-01)

**Status:** plan written 2027-01-01, awaiting review by Ricardo. **No session has been run and there are no results.**
**Issue:** [#220](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/220) · **Owner:** Pedro · **Supports:** [NFR-07](../requirements.md#non-functional-requirements--constraints) and the EN-04 evaluation

## 1. What we want to learn

1. Can a resident report a fault in 2 minutes or less? NFR-07 sets this as "a target to validate".
2. Can residents, administrators and contractors each complete their part of journeys [J1, J2 and J3](../04-product-vision.md#3-journeys-and-responsibilities) without help?
3. Where do they make mistakes, and which mistakes would matter in real use?

Out of scope:

- **Administrative time saved (DEC-08).** It compares BMC with the current process under its own [protocol](../04-product-vision.md#51-primary-success-criterion-dec-08). Times from this plan must not be used as its evidence.
- **AI quality (US-15).** The suggestions in these tasks are fixed demo data.
- **The accessibility review (UX-02, [#221](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/221)).** Barriers seen in a session are recorded and passed on to it.
- **System speed.** The demo data adds an artificial delay and no server is involved.

## 2. Participants

| Group | Target | Minimum | Who |
|---|---|---|---|
| Residents | 5 | 3 | Adults who live in a building with condominium administration |
| Administrators | 3 | 2 | Professional or volunteer; report the two separately |
| Contractors | 2 | 1 | Adults who receive or schedule maintenance work |

These numbers are a proposal: enough to find obvious problems, not to represent a population. Below the minimum, report that group's observations but draw no conclusion about its journey.

- **Everyone** is an adult volunteer, is comfortable reading English (the screens are in English only), and has not worked on BMC.
- **Recruitment** follows the [collection procedure](../templates/research-collection.md#2-future-sample-and-access): personal introductions, one reminder after five working days, closed after ten. Keep no contact list in the repository.
- **Team members** may only take part in a pilot. Label it as a pilot and leave it out of the results.
- **Timing:** the invitation window alone can last ten working days, so sessions with newly invited people will not fit before Sprint C ends on 3 January 2027. The team decides when they run.

## 3. Consent and data

The [security policy §4.1](../09-security-privacy.md#41-research-data-handling-disc-01-01) and [DEC-07](../planning/decisions-and-feedback.md#dec-07-research-preparation-disc-01-01) apply unchanged.

Before the first task, read the [consent text](../templates/research-collection.md#consent-text-template) aloud, then add:

> We are testing the application, not you. We will ask you to do a few tasks with invented data. We write down whether each task was completed, how long it took, what went wrong and what you choose to tell us. We do not record the screen, sound or video. Please do not type real names, addresses or contacts. You can skip a task or stop at any time.

Continue only after a spoken "yes". If the person declines, stop and keep nothing.

| We keep | We never collect or commit |
|---|---|
| Group (administrators: professional or volunteer) | Name, contact, age, address, building or company |
| Task outcome, duration, errors, help given, ease rating | Audio, video, screenshots or screen recordings of a session |
| Paraphrased comments; a quotation only with separate permission | What the participant typed, if it contains anything personal |
| Month of the session | Exact date or time of the session |

- Use one file per participant in `documents/research/answers/`, based on the [record template](../templates/research-record.md). Name it `UT-<group>-<number>.md` (`RES`, `ADM` or `CON`). Keep no list linking numbers to people.
- Read the notes back at the end, so the participant can correct or remove anything.
- The facilitator and note-taker check anonymity before the first commit, and Martim checks again before merge. The repository is public, and Git keeps old versions.

## 4. Roles and setup

| Role | Person | Replacement |
|---|---|---|
| Facilitator: reads the script and the cards | Pedro | Afonso |
| Note-taker: times, counts errors, fills in the record | Ricardo | Sandro |
| Owner of the records | Sandro | — |
| Anonymity review | Martim | — |

No session runs with only one team member. Pedro is responsible for the interface, so the facilitator must take care not to explain or defend it during a task.

**Application.** Use the client with demo data, on a team laptop: in `services/client`, run `npm ci` and `npm run dev`, then open `http://localhost:5173`. Nothing is sent to a server. Write down the commit, and use the same one for all sessions.

**Screen.** Administrators use the laptop. Residents and contractors use a team phone, connected to the laptop on a private network (`npm run dev -- --host`); try this before the first session. If it does not work, use a browser window 360 px wide and note it in the record. Report those times separately, because typing on a laptop is not typing on a phone.

**Before each participant:**

1. Reload the page. This resets all demo data. **Do not reload again until the session ends**, or the prepared state is lost.
2. Do the preparation below, where the group has one. To change persona, use Account menu → Sign out.
3. Sign in as the participant's persona and leave the dashboard open.
4. Fill in the dates on the cards. They must be in the future.

| Group | Persona | Preparation |
|---|---|---|
| Resident | Resident A1 | None |
| Administrator | Administrator A | As **Contractor**: Requests → Unit 2B → report completion, with the text "Replaced the seal under the kitchen sink." |
| Contractor | Contractor | As **Administrator A**: Issues → either Stairwell issue → save a draft for Synthetic Plumbing Co. ("Repair the leak in the stairwell ceiling", "Fixed price, materials included", any future window) → Approve and send |

## 5. Tasks

Give one card at a time, in this order. The participant sees only the card text. The expected result and the time limit are for the team. **Do not change them after the first session.**

### Resident (J1)

| ID | Card | Completed when | Limit |
|---|---|---|---|
| R1 | You live in Synthetic Building A. Since this morning, the front door in the entrance hall no longer closes by itself. Tell the building's administrator, using BMC. | "Report received" is shown, for the Entrance hall, and the text describes the door | 5 min |
| R2 | Later, you want to know what happened to the fault you just reported. Tell us its status, and whether the administrator has decided anything. | Says "Received" and that nothing is decided. "In triage" is wrong: it belongs to an older Entrance hall issue | 3 min |
| R3 | A neighbour says the garage door does not close properly. Find out if the administrator already knows. Let them know it affects you too, and ask to be told when something changes. | On the shared Garage level -1 issue, "You said this affects you" is shown and notifications are on. No second report was sent | 4 min |
| R4 | The garage door no longer bothers you. Take back what you said about being affected, but keep receiving news. | The confirmation is withdrawn and notifications are still on | 2 min |

After R4, ask: "Who do you think can see that you said it affected you?" Expected: nobody sees who, only the number.

### Administrator (J2)

| ID | Card | Completed when | Limit |
|---|---|---|---|
| A1 | A resident wrote: "There are bare wires next to the light switch by the main door, in the entrance hall." Decide what type of fault it is and how urgent it is, and record your decision. | Entrance hall is saved as Electrical, with High or Critical urgency and a reason | 5 min |
| A2 | There are two reports about the stairwell. Find out whether they are about the same fault, and record your conclusion. | The two Stairwell issues are linked as the same fault, and neither is cancelled | 5 min |
| A3 | Ask Synthetic Plumbing Co. to repair the stairwell leak on ____, from 10:00 to 12:00, at a fixed price with materials included. Make sure the request reaches them. | The request to that contractor, with that window, shows "Version 1 approved" and "Awaiting the contractor's response". A saved draft is not enough | 8 min |
| A4 | The lift contractor phoned. You agreed on a visit on ____, from 14:00 to 16:00. Record it. | The Lift lobby booking is "Confirmed", with that window and "Manual, agreed by phone" | 5 min |
| A5 | The contractor says the leak in Unit 2B is repaired, and the resident confirmed it to you. Finish this case. | The issue is "Resolved" through "Validate and close". "Close manually" also resolves it, but counts as an error | 4 min |

After A1, ask: "Who decided the type and the urgency?" Expected: the administrator, not the AI.

### Contractor (J3)

| ID | Card | Completed when | Limit |
|---|---|---|---|
| C1 | You received a request about a leak in a stairwell. You want the job, but can only go on ____, from 14:00 to 16:00, and you charge 120 euros. Answer the request. | "Your terms were sent" is shown, with that window and 120.00 EUR. "Accept" is wrong | 6 min |
| C2 | You finished the job in Unit 2B an hour ago: you replaced the seal under the kitchen sink. Let the administrator know. | The completion report is sent, with what was done and a time in the past | 5 min |

After C2, ask: "What happens next, and who does it?" Expected: the administrator checks the work and closes the case.

## 6. Running a session (30 to 45 minutes)

1. Welcome, consent and the added text from §3.
2. Explain: "Please say what you are thinking. If you get stuck, try what you would normally do. I may not answer until the end."
3. For each card, the participant reads it aloud. Timing **starts** when they finish reading. It **stops** when the expected result appears, when they say they are done or give up, or at the limit.
4. After each card, ask: "How easy was that, from 1 (very hard) to 7 (very easy)?" Then ask the follow-up question, if there is one.
5. Do not point, hint or name a button. If someone is stuck for a minute, ask only: "What would you try next?" Anything more is help, and is recorded.
6. At the end, ask what was hardest and what was missing. Read the notes back.

If a task leaves the data in the wrong state for the next one, write it down. The facilitator corrects it between cards, without reloading.

**R1 is the timed task, so the participant does not think aloud during it.** Ask for comments afterwards.

## 7. Metrics

| Metric | How it is recorded |
|---|---|
| **Task success** | *Completed*: expected result, within the limit, without help. *Completed with help*: expected result after help. *Not completed*: anything else, including when the participant wrongly believes they finished |
| **Time** | Minutes and seconds between the start and stop in §6. Tasks not completed are recorded at the limit, never dropped |
| **Errors** | One count per event: *form error* (a message refused the input), *wrong path* (an action that does not lead to the result, even if undone), *wrong result* (something incorrect was saved or sent) |
| **Help** | Number of times the facilitator helped |
| **Ease** | Rating from 1 to 7 |

**Serious errors** are wrong results that would hurt in real use. Always report them one by one:

- an urgency lower than High in A1;
- a request sent to the wrong contractor, or believed sent while still a draft, in A3;
- an issue closed or cancelled by mistake;
- terms accepted by mistake in C1.

### Targets

| Question | Target | Basis |
|---|---|---|
| Reporting time (R1) | Median of all residents is 2:00 or less, with tasks not completed counted at 5:00 | The 2 minutes come from NFR-07; using the median is a proposal of this plan |
| Each task | At most one participant in the group does not complete it without help | Proposal of this plan |
| Serious errors | None | Proposal of this plan |

## 8. Reporting

- Write results as counts ("3 of 5"), not percentages. Show every time, plus the median and the range, for each task.
- Keep the groups separate, as well as phone and 360 px window, professional and volunteer, and pilot and real sessions.
- Write down what was observed before what we think it means. Include what went well and what contradicts our expectations.
- Open a GitHub issue for every serious error and every missed target. For the rest, the team decides.
- If R1 misses its target, either the form or the NFR-07 target must change. Record that decision with its evidence.

Table for each participant's record, in "Answers and evidence":

| Task | Outcome | Time | Form errors | Wrong paths | Wrong results | Help | Ease (1–7) | Notes |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

## 9. Known limits

- The sample is small, and participants may know the students and want to be kind.
- The screens are in English. People used to Portuguese may be slower, which affects R1 directly. One Stairwell report is in Portuguese, so A2 needs both languages.
- Demo data is not real work: no real urgency, no interruptions, and replies are prepared.
- The issue page does not show administrators the resident's text, and the demo issues have no report to open. That is why card A1 quotes it.
- Requests to other contractors cannot be sent in the demo, because only Synthetic Plumbing Co. has an account. Card A3 therefore names it, and choosing a contractor is not tested.
- The tasks do not cover recording a cost (US-11) or the screens in PR [#232](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/232), which were not in `main` when this plan was written.

## 10. Before the first session

- [ ] Plan reviewed by another member, and the proposed targets and numbers agreed.
- [ ] Every task tried by hand on the commit that will be used. Update the cards if a screen changed.
- [ ] Phone setup tried, or the 360 px window chosen.
- [ ] One pilot with a team member, labelled as a pilot. Correct the cards and limits, then freeze them.
- [ ] Repository visibility checked, so the consent text is accurate.

On 2027-01-01 an automated browser run on `main` (`bee2083`) checked that these task paths work with the demo data, in some cases with different example text. That shows the tasks are possible. It says nothing about how easy they are.
