# Proposal: keep a front-page-only fallback site on an ISEP server

**Status:** proposed, for the team to decide. Rewritten on 2027-01-01. The first version (2026-12-23) proposed a front-page-only site as production; that no longer applies, because production has run in AWS since 2026-12-26 ([#84](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/84)).

## The idea

AWS stays the only production site. The ISEP (DEI) virtual server keeps a small second site that shows BMC's public front page and nothing else. It has no sign-in, no data and no backend.

It matters most after the evaluation. `labdsof-infra` sets production up so that it *"can be removed after the showcase"* ([README](https://github.com/LABSOFT-G9/labdsof-infra#readme)). Once AWS is paused or destroyed, the fallback still shows what BMC is, at no cost.

| | Production (AWS) | Fallback (ISEP server, vs624) |
| --- | --- | --- |
| Address | https://bmc-g9.duckdns.org | https://vs-gate.dei.isep.ipp.pt:10624 |
| Shows | The full platform | The front page; "Sign in" points to the live site and to the local steps |
| Data and accounts | Yes, with nightly backups | None |
| Expected life | Until the team removes it after the showcase | As long as someone looks after the server |

**What it is not:** a failover. Visitors aren't redirected to it when AWS is down, and nobody can report or manage an issue there.

## Where it stands (2027-01-01)

- Both sites answer. The fallback was built by hand on 2026-12-23, judging by its file dates, from code that isn't on `main`.
- Its front page is newer than production's: `v1.0.0` doesn't include the landing page of [#232](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/232).
- The code is on `feature/US-17-02-landing-only-site`, which builds on #232. The client has a build setting, `VITE_SITE_MODE=landing`, that removes the sign-in, sends protected pages to `/login`, hides the install button and calls no backend.
- The site that is up still has the old sign-in message, which mentions only the local steps. The branch has the new one:
  > **This site shows BMC's front page only.** The full platform runs on BMC's live site. If that is offline, you can run it on your computer with Docker. **Open the live site →** **See how to run BMC locally →**

## Can the pipeline deploy it?

**Yes. We recommend that the server fetches each release itself, rather than GitHub connecting to the server.**

| | Server pulls the release (recommended) | GitHub pushes over SSH |
| --- | --- | --- |
| Access from the internet | None needed | SSH must be opened on port 2222. Today the public SSH port refuses connections (checked 2027-01-01) |
| Secrets | None: our release images and releases can be read without signing in (checked for `client:1.0.0`) | An SSH key for the server, stored in GitHub |
| When it updates | Within an hour of a release | As part of the release run |
| If it fails | The old version keeps running; the release isn't affected | The release run shows the failure |

How it would work:

1. **Build.** Add `client-landing` to `.github/services.json`: the client's folder, plus the build setting `VITE_SITE_MODE=landing`. `pr.yml` and `dev.yml` need a small change to pass that setting to the image build. The image then gets the same tests, scan and signature as the others.
2. **Release.** Nothing new: a `v*` tag already gives every image in that file its version.
3. **Deploy.** A timer on the server runs a short script every hour:
   - read the latest GitHub release;
   - if it's newer than the running version, pull `labdsof-client-landing:<version>` and verify its signature, as `deploy.yml` does;
   - start it on port 2226, check that the page answers, and go back to the previous version if it doesn't.
4. **Keep it in Git.** The script and timer live in `labdsof-infra`, next to the other hosts' setup.

AWS would also get a `client-landing` version tag in the registry, but it wouldn't run it: its `compose.yaml` doesn't list that image.

**To confirm when building it:** that the new image is public in the registry, that the server can reach GitHub and the registry, and that the signature check runs in its 833 MB of memory.

## Can the "days to run" be renewed automatically?

**Not in a way we'd recommend. We can automate the reminder, but a person should press the button.**

The server has a 30-day counter, "days to run" (DTR). It drops by one each day, and the server stops at zero. *"If you press this button once a month, your VS will never be stopped"* ([DEI Q&A](https://vs-gate.dei.isep.ipp.pt:10124/questions-answers.html)).

- **No documented way to automate it.** DEI's public documentation describes only the "RESET DTR" button on the dashboard, behind a DEI login. It mentions no API. We haven't looked for one inside the dashboard.
- **A script would need someone's DEI password.** That password also opens their other DEI services, so it must not be stored in GitHub or on the server.
- **It would defeat the purpose.** The counter *"prevents user-abandoned Virtual Servers (VS) from running indefinitely"* ([DEI credit page](https://vs-gate.dei.isep.ipp.pt:10124/credit.html)). If we want a server without it, we should ask DEI.

What we'd do instead:

1. **Calendar reminder:** the owner sets one for every three weeks. This is the one that counts.
2. **GitHub reminder:** a scheduled workflow, on the 1st and 15th, checks that the site answers and comments on the tracking issue, mentioning the owner. It comments on one issue instead of opening new ones, because `check-sprints.yml` expects labels and a sprint on every issue. GitHub disables scheduled workflows in a public repository after 60 days without activity ([GitHub docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)), so this stops some time after the project ends.
3. **Ask DEI support** whether a project server can be exempt from the counter, or renewed through an API.

**First deadline:** the server was already running on 2026-12-23, so unless someone has pressed the button since, it stops by about **22 January 2027**.

## The server

From DEI's documentation (accessed 2027-01-01):

- Any DEI user can have servers, within a quota of 15 by default ([credit page](https://vs-gate.dei.isep.ipp.pt:10124/credit.html)).
- A server that stays stopped for more than a year may be deleted ([credit page](https://vs-gate.dei.isep.ipp.pt:10124/credit.html)).
- The gateway publishes a fixed set of ports, with HTTPS and a valid certificate on the web ones. Port 2226 of vs624 is public as `vs-gate.dei.isep.ipp.pt:10624` ([static addresses](https://vs-gate.dei.isep.ipp.pt:10124/static-addr.html)).

Seen on vs624 (2026-12-23): Debian 13, 4 vCPUs, 833 MB of memory, 9.6 GB of disk. That's enough for the front page and far too little for the full platform, so this server can't replace AWS.

## Risks

- **It depends on one person's DEI account.** If they forget the button, the site stops within 30 days. If their account closes when they graduate, nobody can restart it.
- **Two public addresses can confuse people.** Share the AWS address as the product. Share this one only when AWS is gone.
- **The live-site link will stop working once AWS is removed.** The message already offers the local steps, but the link should be removed in a final release.
- **No more releases means no more security updates.** The site is static, with no data or accounts, so the risk is low, but the server itself still needs system updates.

## Decisions needed

1. Keep the fallback, in this role? Record it as a DEC in `documents/planning/decisions-and-feedback.md`, agreed with Martim (DevOps).
2. Who owns vs624 and renews it, and until when? If it should outlive the team's degrees, can a lecturer take it over?
3. Pull-based deploy as described, or keep deploying by hand? By hand is reasonable if only one or two more releases are expected.

Questions for DEI support: what happens to a server when its owner's account closes, whether it can be handed over, and the DTR question above.

## Plan

| Step | Depends on | Done when |
| --- | --- | --- |
| 1. Renew vs624 and set the calendar reminder | Nothing; before 22 January | The dashboard shows 30 days |
| 2. Record the decision and open a task under EP-04 ([#27](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/27)), since #84 is closed | Team agreement | The DEC and the task exist, with owner and end date |
| 3. Merge #232, then release it to AWS | Martim's approval | Production shows the new landing page |
| 4. Merge the front-page-only mode in its own PR | Steps 2 and 3 | The PR is merged with its tests passing |
| 5. Add `client-landing` to the pipeline | Step 4 | A release publishes the signed image |
| 6. Set up the hourly update on vs624 | Step 5 | A release reaches the site without anyone signing in to the server |
| 7. Add the reminder workflow | Step 2 | The first comment appears on the task |
| 8. Correct the design documents | Step 2 | `07-technical-design.md`, `07b-physical-views.md` and ADR-004 no longer say college servers are expected to run the full application |

**Before sharing the fallback address, check:** the front page loads with no console or security-policy errors, "Sign in" shows the message, both links work, nothing calls `/api`, `/oidc` or `/auth`, and it works on a phone and from outside ISEP's network.

**To take it down:** stop and delete the server in the dashboard, disable the reminder workflow, and record the date in the task.
