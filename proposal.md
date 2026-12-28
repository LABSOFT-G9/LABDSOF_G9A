# Proposal: a landing-only production site, with the full platform run locally

## The idea

Production would serve only BMC's public front page. That covers what BMC does, the six steps, the 3D building, the roles, privacy and "About us". Nothing behind it would run: no Issue, Dispatch, Notification, AI or Keycloak.

Anyone who wants the full platform runs it on their own computer with the existing local stack. The production site keeps its "Sign in" buttons, but the sign-in page shows a clear message instead of trying to sign in. The message points to the steps for running BMC locally.

The site would run on a DEI virtual server (VS). Those are free to DEI users and can stay up indefinitely (see [Hosting](#hosting-a-dei-virtual-server)). It must be up at least for the evaluation week, and it can stay up afterwards while someone looks after it.

## Why

- **Cost:** running the full stack in production costs a lot of time, and some money if it isn't on DEI (see [Cost](#cost)). That means provisioning, secrets, Keycloak, databases and RabbitMQ.
- **Little to build:** the landing page needs no backend. All its content is fixed demo data built into the client.
- **Real product kept:** the local stack already runs the whole platform with synthetic accounts, using `compose.yaml` and `compose.local.yaml`. Dev keeps deploying the full stack on every merge to `main`, so this doesn't change.

## Cost

| | Full stack in production | Landing-only (this proposal) |
| --- | --- | --- |
| Machines | Three in the design (application, database and backup hosts; H1/H2 in `decisions-and-feedback.md`). The application host needs several GB, which has not been measured (ADR-004) | One small machine running the client's nginx image |
| Money on a DEI VS | €0 | €0 |
| Money on a paid VPS, for one week | Roughly €5–10 plus VAT (Hetzner hourly billing, secondary sources after the June 2026 price rise; not checked on Hetzner's live page) | Roughly €1–2 |
| Team time | Several days of DevOps work: three hosts and the private link between them, secrets, Keycloak, MySQL, RabbitMQ, backups, the DAST gate, then watching it during the week | About a day of client work, a few hours to deploy and check, almost nothing to watch |

On a DEI VS the money is €0 either way. The difference is team time and risk.

Price sources (accessed 2026-12-23, secondary): [Better Stack](https://betterstack.com/community/guides/web-servers/hetzner-cloud-review/), [Northflank](https://northflank.com/blog/hetzner-cloud-server-price-increases), [Bitdoze](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/), [Findstack](https://findstack.com/resources/hetzner-price-increase-2026).

## Hosting: a DEI virtual server

What the DEI Virtual Servers documentation says (accessed 2026-12-23), separated from what it doesn't:

**Stated in the documentation**
- **Who:** *"All DEI users are allowed access to this infrastructure."* Default quota 15 per user, which can be raised for projects or classes ([credit](https://vs-gate.dei.isep.ipp.pt:10124/credit.html)).
- **Staying up:** a started VS has a 30-day timer (DTR) and stops when it reaches zero. *"If you press this button once a month, your VS will never be stopped"* ("Reset DTR" on the VS dashboard). A VS stopped for more than a year may be deleted ([Q&A](https://vs-gate.dei.isep.ipp.pt:10124/questions-answers.html)).
- **Docker:** to run several containers, *"You need a Virtual Machine"*; container templates are not suitable ([Q&A](https://vs-gate.dei.isep.ipp.pt:10124/questions-answers.html)).
- **Public access:** a VS has a private address. The gateway `vs-gate.dei.isep.ipp.pt` forwards fixed ports by VS number. For the web, `https://vs-gate.dei.isep.ipp.pt:<30000+ID>/` reaches plain HTTP on port **2228** of the VS, and the gateway provides a valid certificate. SSH is at `vsgate-ssh.dei.isep.ipp.pt:<10000+ID>` ([static addresses](https://vs-gate.dei.isep.ipp.pt:10124/static-addr.html), [networking](https://vs-gate.dei.isep.ipp.pt:10124/networking.html)).

**Observed on vs624 (2026-12-23)**
- The Debian 13 VM template (quota cost 15) has 4 vCPUs, 833 MB of RAM and 9.6 GB of disk: enough for the landing site, far too little for the full stack.
- Its browser terminals (GoTTY, TTYd) take port 2228, so the site uses port **2226**, public as `https://vs-gate.dei.isep.ipp.pt:10624/` (HTTPS at the gateway, HTTP on the VS).

**Not stated, to ask DEI support**
- What happens to an account and its servers when the owner finishes their degree. Access depends on a DEI login, so if the owner's account is switched off, nobody can press Reset DTR, the VS stops within 30 days and may be deleted a year later.
- Whether a VS can be handed over to another user, such as a lecturer.

**What follows for the site**
- The public address includes a port: `https://vs-gate.dei.isep.ipp.pt:10624/` for vs624. There is no port 80 or 443 and no domain of our own.
- The client's container is published on port 2226 of the VS. Its CSP and security headers still reach the browser, and the browser sees HTTPS.
- **Ownership:** if the site should outlive the team's degrees, a lecturer should own the VS, or the team accepts that it ends when the owner's account does. Decide this in the DEC.
- **Portability:** the site is one image, so it can move to another VM (for example Oracle Always Free) in about an hour. The deploy record says how.

## What a visitor sees

1. **Front page:** exactly as today.
2. **"Sign in":** opens `/login` as usual.
3. **Sign-in page in this mode:**
   - A message above the form, announced to screen readers:
     > **This site shows BMC's front page only.** To use the full platform, run it on your computer. It takes a few minutes with Docker. **See how to run BMC locally →**
   - The link goes to the README's local stack section in the repository.
   - The button that signs in through the identity provider is disabled or hidden.
   - No demo personas are shown.
4. **Other app pages,** such as `/dashboard` or `/issues`, send the visitor to `/login`, which shows the same message.

On wording: say what the site is. Don't say "the services are down", which reads as an outage and invites bug reports.

## How to build it

**1. A site-mode setting for the client.** Add something like `VITE_SITE_MODE=landing`. Dev and local builds leave it unset and behave exactly as now. Where it's set:
- `/login` shows the message and disables the sign-in;
- routes that need a session send the visitor to `/login`, not to `/oidc/login`;
- nothing calls `/api`, `/oidc` or `/auth`.

Prefer an explicit setting to checking at runtime whether the backend answers. That check would flash the wrong state, and it would treat a real outage on dev as "landing only".

A build-time setting means a separate image: `prod.yml` never rebuilds, it retags the images `dev.yml` built. That is fine for a hand deploy to the DEI VS (see below). If the team wants to keep "one image everywhere", the alternative is a setting the nginx container reads at start-up and serves to the client, such as a small config file; decide when building it.

**2. Text.** Add the message, the link label and the local steps URL to `shared/i18n/en.ts`, next to the other landing strings.

**3. README.** Make sure the local stack section can be followed by someone new:
- Docker installed;
- copy `.env.example` to `.env`;
- `docker compose -f compose.yaml -f compose.local.yaml up --build`;
- open `http://localhost`;
- sign in with the seeded synthetic accounts.

The message links straight to that section.

**4. Install button.** Decide whether the production site should offer it. An app installed from that site would only contain the landing page, so hiding the button in this mode is simplest.

**5. Tests.** Add Vitest cases for the mode:
- the message shows on `/login`;
- there's no sign-in link to `/oidc/login`;
- protected routes send the visitor to `/login`;
- the axe check on `/login` passes in this mode.

## How to deploy it

- **Don't use the existing workflows as they are.** `deploy.yml` deploys to AWS: it finds the hosts by EC2 tags and runs the deploy over SSM, with no SSH. `prod.yml` retags and deploys every service in `.github/services.json`, not one image. Neither reaches a DEI VS.
- **Deploy by hand to the DEI VS.** Create a VM, install Docker, run the client image built with `VITE_SITE_MODE=landing`, published on port 2226 (`docker run -d --name bmc-landing --restart unless-stopped -p 2226:80 …`). Write down in #84 what was deployed (image and commit), on which VS, its public address, who owns it, and until when.
- **Optional later:** because SSH is public through vs-gate, a small workflow could deploy over SSH. Only worth it if the site changes often.
- **Serve the client through its nginx image.** It sends the CSP and the other security headers, which a plain static host such as GitHub Pages can't.
- **Need nothing else from the backend.** No Keycloak, databases, broker or secrets.

## Keeping it up, and taking it down

- **While it runs:** the VS owner presses Reset DTR at least once a month. Put a recurring reminder on the owner's calendar.
- **Taking it down:** stop and delete the VS, and record in #84 that it was removed, and when.
- Nothing in the code needs to change: the mode stays off unless the setting is passed.

## Checks before going live

- `npm run verify` in `services/client` passes, with the new tests.
- Open the built image with the setting on and check:
  - the front page loads with no console or CSP errors;
  - "Sign in" leads to the message;
  - no requests go to `/api`, `/oidc` or `/auth`;
  - the page works at phone width and in dark mode.
- On the DEI VS, check the same through the public `vs-gate` address from outside ISEP's network.
- Someone who hasn't run BMC before follows the README steps on a clean machine and reaches the dashboard with a synthetic account.

## Risks

- **The evaluators may expect a working deployed product.** The assignment treats the teaching staff as investors judging a credible MVP. Check this against the assignment's delivery requirements before committing to it. Dev still has the full stack and can be shown live.
- **Running locally suits developers and evaluators, not residents or administrators.** Say so in the DEC.
- **The local stack has no RabbitMQ yet,** so flows between Issue and Dispatch need manual steps. The README should say so.
- **The site depends on one person's DEI account.** If they forget Reset DTR, it stops within 30 days; when their account ends, it may go for good.
- **The address has a port in it,** which looks less finished than a plain domain.

## Open questions

In the code:
1. Does the session check at `/` cope with no backend, or would it show an error instead of the front page?
2. Where does `/login` get its sign-in address, and how do protected routes redirect today?
3. Build-time setting with a separate image, or a start-up setting with one image?
4. Does the PWA manifest's start page need changing in this mode?

For DEI support:
5. What happens to an account and its virtual servers when the owner finishes their degree?
6. Can a VS be handed over to another user, such as a lecturer?

## Tracking

- **Decision:** record it as a DEC in `documents/planning/decisions-and-feedback.md`, with author, date, evidence and the documents it affects. Decided by the team, with Martim (DevOps) agreeing. Include who owns the VS.
- **EN01-U3:** add the DEI VS findings (public address format, DTR rule, the open questions above) to that item.
- **#84 (US-17-02):** reference it with `Refs #84`. Only use `Closes #84` if the team changes #84's acceptance criteria to match.
- **Implementation:** its own small PR, not #232. Commit as `US-17-02: …` if it's tracked under #84, or under a new task ID if the team creates one.
