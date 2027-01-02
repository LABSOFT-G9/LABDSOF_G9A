# BMC client

The installable PWA every BMC screen is built on: React 19, Vite 8, TypeScript (strict), Tailwind 4, shadcn/ui,
TanStack Router (file routes) and TanStack Query, zod contracts, vite-plugin-pwa. Built to static files and served by
nginx behind Traefik ([ADR-002](../../documents/adr/ADR-002-technology-stack.md),
[ADR-011](../../documents/adr/ADR-011-installable-pwa-client.md)).

Every port has a **mock** adapter, so the whole app runs today, with no backend and no Keycloak. Switching a port to
the real API is one line (see [Switch mock → HTTP](#switch-mock--http)).

> ADR-009 sketches this app at `apps/client`; it lives here, in `services/client`, where CI builds it
> (`.github/services.json`).

## Commands

Needs Node 20.19+ or 22.12+ (Vite 8). On an older Node, `npm ci` silently skips the bundler's native binary and the
build and tests fail with "Cannot find native binding".

```bash
npm ci               # install (exact versions from package-lock.json)
npm run dev          # http://localhost:5173, mock adapters, ?mockFail=<status> enabled
npm run dev:stack    # the local stack's real API, with one-click sign-in as a seeded persona (see below)
npm run verify       # typecheck → lint → format check → tests → build (run before every PR)
npm test             # tests only (Vitest); npm run test:watch while working
npm run lint         # ESLint, including the architecture rules
npm run format       # Prettier
npm run build        # tsc -b && vite build → dist/ (what CI and the Docker image run)
npm run preview      # serve dist/ with the same proxy as dev
npm run icons        # regenerate public/ icons from public/favicon.svg
```

CI (`.github/actions/build-test`) runs `npm ci`, `npm run build` and `npm test`, so type errors and tests block a
merge. Lint and the format check run in `npm run verify` only, until they are added to CI.

## The map

```text
src/
  app/          composition root: config.ts (env), container.ts (ports → adapters), router.tsx, query-client.ts,
                context.tsx (ServicesProvider, useServices, useAppContext), loaders.ts (routeData)
  contracts/    zod schemas + inferred types, one file per backend service; problem.ts (RFC 9457 errors)
  ports/        interfaces (and the models they return) the UI depends on: AuthSession, IssueApi, DispatchApi, NotificationApi, Clock; services.ts bundles them
  adapters/
    http/       client.ts (the one fetch wrapper) + one adapter per port, over /api/<service>/…
    mock/       in-memory adapters, synthetic personas and data, simulated latency and failures
  features/     <feature>/ api.ts (query keys, queryOptions, mutations), components, index.ts (public API)
  routes/       TanStack file routes, thin: guards, loaders, which page to render. `_app` = signed-in layout
  shared/       ui/ (shadcn), components/, hooks/, lib/ (errors, ids, redirect, format), i18n/, theme.tsx
  test/         test setup and renderApp()
test/           checks on static files (index.html has no inline script, nginx serves the CSP)
```

### Dependency rules

Enforced by `npm run lint` (eslint-plugin-boundaries, `eslint.config.js`). If one fails, fix the import; do not add an
exception.

| Layer       | May import                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `app`       | everything (it is the composition root)                                                              |
| `routes`    | `app/context.tsx`, `app/loaders.ts`, features **through their `index.ts`**, ports, contracts, shared |
| `features`  | the same as routes; another feature only through its `index.ts`                                      |
| `adapters`  | ports, contracts, shared                                                                             |
| `ports`     | contracts, shared                                                                                    |
| `contracts` | nothing local (zod only)                                                                             |
| `shared`    | shared only                                                                                          |

- **Features never import adapters.** They get ports from `useServices()` (components) or the router context
  (loaders, guards). That is what makes mock ↔ HTTP a one-line switch.
- **Imports inside `src/` use `@/` only**: `@/shared/ui/button`, never `./button` or `../ui/button`. Lint enforces it.
  The generated `src/routeTree.gen.ts` is the only exception.
- **The network and the environment have one door each.** Lint rejects `fetch`, `XMLHttpRequest`, `WebSocket` and
  `EventSource` outside `src/adapters/http/`, and `import.meta.env` outside `src/app/config.ts`.

## How the pieces fit

**Dependency injection.** `createContainer(config)` builds every adapter once and returns `Services`, an object of
ports. `createAppRouter()` puts it on the router context (for loaders and guards) and in `<ServicesProvider>` (for
`useServices()` in components). No DI library: ADR-009 rejected InversifyJS because esbuild cannot emit decorator
metadata.

**Contracts.** Each payload is a zod schema in `src/contracts/`; its TypeScript type is `z.infer` of it, never written
twice. The HTTP client parses every 2xx body with its schema, so client/server drift fails loudly as a
`ContractError` instead of rendering `undefined`. Fields marked `ASSUMPTION` are guesses to align with the service
when it exists.

**Errors.** Adapters, HTTP or mock, throw only `ApiError` (status, problem `code`, `correlationId`), `NetworkError`
(no answer) or `ContractError` (`src/shared/lib/errors.ts`). `<ErrorState>` explains any of them in place, with the
reference and a retry. A 404 in a loader becomes the not-found page (`routeData`), and any 401 anywhere ends the
session (`createQueryClient` → `expireSession`).

A report refused with `401` is not lost on the way through sign-in: the form keeps it in `sessionStorage`
(`src/shared/lib/unsent-report.ts`) under the author's `sub` and takes it back, once, when the same person returns
within 15 minutes. It is removed on sign-out, unread as soon as anyone else is signed in, and once it expires
(threat T-20). Nothing else the user typed is stored in the browser.

**HTTP client** (`src/adapters/http/client.ts`). Same origin (`credentials: "same-origin"`, no CORS), `cache:
"no-store"`. On every request it sets `X-Correlation-Id`. On every write it sets the CSRF header `X-BMC-CSRF: 1`, a
**placeholder** whose name is open in EN01-U6 (`CSRF_HEADER`, one constant). On every POST it sets an
`Idempotency-Key`, which you can pass in to make a retry of the same action safe. `If-Match` is opt-in via `ifMatch`.

**Authentication** (ADR-005: BFF at the edge). The browser never sees a token. `AuthSession.me()` is
`GET /api/issue/me`, where a 401 means "no session". `login()` and `logout()` navigate to the edge OIDC plugin's paths;
their HTTP promises never settle, because the page is leaving.

The root route resolves the session before any guard runs:

- it reuses the session for 5 minutes, then asks again on the next navigation;
- a network blip keeps the known session;
- an unusable `/me` shows on the login page, with a sign-out button.

`/me` is the Issue service's `ProfileResponse` (`ProfileSchema`, US-01-01). The HTTP auth adapter maps it to the
client's `Session` model (`src/ports/auth-session.ts`), so the UI never depends on wire names. `/me` carries the
email and the platform roles (EN-02-04, #139). It does not carry a contractor link, which belongs to Dispatch (#80), so
over HTTP the contractor area does not appear.

**Mock personas** are the Issue service's synthetic seed users (`R__synthetic_fixtures.sql`), with the same IDs, names
and buildings: Residents A1, A2 and B1, Administrators A and B, and the contractor account. Platform staff is mock only,
because the seed has no such account. Switching a port to HTTP against the seeded local stack shows the same people.

`watchSession` reacts when a background refetch finds the session ended, or a different account: it wipes the previous
person's cached data and re-runs the guards.

Guards are UX, never the security control:

- `requireSession` (`_app` layout) sends you to `/login?redirect=…`;
- `requirePlatformRole` answers **not found**, never "forbidden";
- `hasBuildingRole(session, buildingId, role)` checks roles per building, because roles are never global.

`safeRedirect` blocks open redirects through `?redirect=`. The edge sign-in ignores `?redirect=` and always lands on
`/`, so the HTTP adapter keeps the return path in `sessionStorage` (`rememberReturnTo`) and the `/` route takes it once,
through `safeRedirect`, when `/me` names someone.

**Server state** lives in TanStack Query only. Each feature has a key factory and one `queryOptions` per resource,
shared by its loader and its component. Writes are never retried automatically.

**PWA** (ADR-011). The service worker precaches the shell and static assets and never caches API responses. A new
version waits for the user ("A new version of BMC is available — Reload"). Install is one click on Chromium; Safari
gets guided steps (iOS: Share → Add to Home Screen; macOS: File › Add to Dock). The app is online only: a banner says
so while offline, and `<SubmitButton>` disables itself with the reason next to it. The service worker needs HTTPS or
localhost, so it does not register on the plain-HTTP deployment until a domain and TLS exist.

**Theme.** Black on white and white on black, Inter (self-hosted through `@fontsource-variable`, no Google Fonts).
The theme follows the system with a toggle, and `public/theme-init.js` applies it before the first paint. Semantic
colours appear only with an icon and text (NFR-07).

**Strings.** Every user-facing string is in `src/shared/i18n/en.ts`, so adding pt-PT touches no component.

**Page titles and focus** (WCAG 2.4.2, 2.4.3). `<PageHeader>` sets the tab title to "<page> · BMC" and renders the
page's `<h1>`. After each navigation (sign-in and sign-out included), the root route moves focus to that heading without scrolling, so screen readers announce the new
page. A page without `<PageHeader>` renders `<DocumentTitle>` and an `<h1 tabIndex={-1}>` itself.

## Recipes

### Add a port and its adapters

1. Schema(s) in `src/contracts/<service>.ts`.
2. Interface in `src/ports/<name>.ts`; add it to `Services` in `src/ports/services.ts`.
3. HTTP adapter `src/adapters/http/<name>.ts` (`http.get(path, Schema)`, `http.request("POST", path, { schema, body })`).
4. Mock adapter `src/adapters/mock/<name>.ts`, with every call through `runtime.call(...)` (latency, `?mockFail`).
5. Wire both in `src/app/container.ts`, and add the port name to `SwitchablePort`.
6. Tests: the HTTP adapter with a fake `fetch` (see `client.test.ts`); the mock if it has rules.

### Add a feature and a route

1. `src/features/<feature>/api.ts`: key factory + `queryOptions` / `mutationOptions` taking the port.
2. Page component(s) using `useServices()` + `useQuery(...)`, with loading, error (`<ErrorState>`) and empty states.
3. `src/features/<feature>/index.ts` exports what routes need.
4. Route file `src/routes/_app/<path>.tsx` (signed-in) or `src/routes/<path>.tsx` (public). Prefetch in `loader`
   (page shows its own states), or `await routeData(queryClient.ensureQueryData(...))` (page paints complete, 404 →
   not found). `npm run dev` regenerates `src/routeTree.gen.ts`; commit it.
5. Navigation entry in `src/features/shell/nav.ts` (with `visible` for role-specific items).
6. Strings in `src/shared/i18n/en.ts`.

### Sign in as a seeded persona over the local stack

`npm run dev:stack` runs the real API of the local stack (`docker compose -f compose.yaml -f compose.local.yaml up`)
with the seeded personas on the login page, as with the mocks: one click, no Keycloak form. The account menu switches
persona.

The dev server signs in for you (`dev/dev-sign-in.ts`): it goes through the edge's `/oidc/login`, fills Keycloak's
form with the synthetic account (`synthetic.<persona>@bmc.example`) and the shared password, and hands the browser the
edge's session cookie. Every API call is then a real session with a real token, checked by the services as usual;
nothing in the backend is switched off.

- The password is `BMC_SYNTHETIC_USER_PASSWORD` from the repository's `.env`, read by the dev server only.
- Only `synthetic.*@bmc.example` accounts, and only on the dev server (`apply: "serve"`); a build refuses the flag.
- Sign-out drops the edge cookie through the dev server; the Keycloak session just expires.
- Over HTTP the contractor area does not show: `/me` carries no contractor link (#80).

### Switch mock → HTTP

- Everything: `VITE_ADAPTERS=http` in `.env.local` (dev). The Docker image already builds with `http`; pass
  `--build-arg VITE_ADAPTERS=mock` for an image without a backend.
- One port: uncomment its line in `PORT_ADAPTERS` (`src/app/container.ts`), e.g. `issues: "http"` while sign-in
  stays mocked. `dispatch: "http"` and `notifications: "http"` do the same for
  the Dispatch and Notification services.

In dev, `/api`, `/oidc`, `/logout` and `/auth` are proxied to `API_PROXY_TARGET` (default `http://localhost:80`, the
local stack's Traefik), so cookies stay first-party.

### See error and degraded states without a backend

In `npm run dev`, add `?mockFail=503` (or 500, 404, 409…) to the address: every mock data call fails with that
status while the parameter is there. Remove it to recover. Sign-in is not affected.

## Environment

Copy `.env.example` to `.env.local`. `VITE_*` values are compiled into the bundle, so they must never hold secrets.

| Variable               | Default               | Meaning                                                            |
| ---------------------- | --------------------- | ------------------------------------------------------------------ |
| `VITE_ADAPTERS`        | `mock`                | `mock` or `http`: the adapters the container wires (image: `http`) |
| `VITE_MOCK_LATENCY_MS` | `300`                 | simulated latency of mock adapters                                 |
| `VITE_LOGIN_URI`       | `/oidc/login`         | edge OIDC plugin login path (`LoginUri` in `compose.yaml`)         |
| `VITE_LOGOUT_URI`      | `/logout`             | edge OIDC plugin logout path                                       |
| `VITE_DEV_SIGN_IN`     | `false`               | `true`: one-click sign-in as a seeded persona; `npm run dev` only  |
| `API_PROXY_TARGET`     | `http://localhost:80` | dev/preview server only: where the edge paths are proxied          |

A bad value fails at start-up (`src/app/config.ts`).

## Delivery

`Dockerfile` builds with Node and serves `dist/` with nginx (`nginx.conf`):

- SPA fallback, and a 404 (not `index.html`) for missing hashed assets;
- a 404 (not `index.html`) on the edge's paths (`/api`, `/oidc`, `/logout`, `/auth`). They reach this container only
  while Traefik does not route their backend (starting or down), and a `200` there would read as "ready" or "exposed";
- `immutable` caching for `/assets/*` and `no-cache` for the rest;
- a restrictive Content-Security-Policy with `script-src 'self'`, `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy: no-referrer` and a `Permissions-Policy`.

`npm run preview` sends the same CSP, so a violation shows up locally too. `npm run dev` does not, because Vite's dev
server needs inline scripts. `test/static.test.ts` checks that:

- `index.html` has no inline script;
- the CSP is present;
- nginx and `vite preview` send the same CSP string;
- nginx's 404 block names exactly the paths in `EDGE_PATHS` (`vite.config.ts`).

## Accessibility

`src/app/a11y.test.tsx` renders every shell page and runs axe-core (`vitest-axe`) over it. Every new page adds a case
there. Two rules are off because the test DOM applies no CSS: `color-contrast`, and `landmark-unique`, since the
sidebar and the bottom bar are both "Main" navigation and CSS shows one at a time. axe does not replace the manual
keyboard pass each UI story records in its PR.

## Design

- **Palettes** (Settings → Colour palette): Graphite (the default, black and white), Ocean, Forest and Sunset, on top
  of light/dark/system. A palette recolours only the accent: `--primary`, `--ring`, the active navigation item and
  the `--chart-1..5` ramp. Surfaces stay neutral and status hues never change. `[data-palette]` on `<html>`
  (`src/shared/theme.tsx`, applied before first paint by `public/theme-init.js`); any element may set it to preview
  a palette in place (the Settings swatches do). `test/palettes.test.ts` holds every primary to 4.5:1 against its text.
- **Motion tokens** (`--ease-out`, `--duration-fast|base|slow` in `src/styles.css`), used as `ease-(--ease-out)`,
  `duration-(--duration-fast)`. Pages enter once with a short fade; under `prefers-reduced-motion` nothing moves.
- **Building view** (`src/shared/components/building/`, DEC-12, accepted): a building as stacked storeys with a floor
  highlighted or tinted by open issues. The 3D model (three.js + React Three Fiber) is a lazy chunk (~240 kB
  gzipped), loaded only where a building is drawn and left out of the service worker's precache. It is
  `aria-hidden`: the floor list beside it carries the same information, and replaces it without WebGL (jsdom, old or
  locked-down browsers). Its colours are read from the page's tokens, so it follows the theme and palette.
- **Floors** (`src/shared/lib/building.ts`): ASSUMPTION. Areas have no floor in the Issue service, so `floorOf()` reads
  it from the area's name ("Garage level -1" → -1, "Unit 2B" → 2, "Roof terrace" → roof), in English or
  Portuguese ("2.º andar" → 2, "Garagem" → -1); a name it cannot place highlights nothing, and the dashboard counts
  its open issues under "Floor not known". A `floor` field on areas would replace it.
- **Landing page** (`/` without a session, `src/features/landing/`): what BMC does, the six steps with a live issue
  frame, the roles and the privacy points. Signed-in visitors are still sent to the dashboard or their return path.
  An "Install app" button (header, and the "On any phone" card) appears only where the browser can install BMC.
- **Sign-in page** (`/login`, `src/features/auth/components/login-page.tsx`): the landing page's look. On a wide
  screen a panel beside the form shows what BMC is and its six steps; the theme toggle and the install button sit
  in its top bar.
- **Dashboard** (`src/features/dashboard/`): role-aware. Administrators get the building's KPIs from
  `GET /buildings/{id}/kpis` (US-25, DEC-13), over every issue of the building: open, awaiting triage and overdue,
  urgent, under way, resolved, typical age, time to triage, time to close, what needs attention, issues by state and category,
  and open issues per floor (the service counts per area; the client groups areas into floors). Choosing a floor
  lists its open issues from up to five pages of `GET /issues`, and says so when that was not all of them.
  Residents get their building with their floor and their latest issues, worked out from the issues they can see
  (`computeKpis()` in `kpis.ts`); contractors their requests. Over HTTP `/me` does not say who is a contractor (#80),
  so someone with no building gets the contractor's view only if Dispatch has requests for them, and otherwise the
  "not a member of any building" message. The resident's own floor is marked with the mock adapters only: `/me`
  carries no unit.

## Known limits

- `/me`, the report endpoints and `/buildings/{id}/areas` match the Issue service (US-01-01). The issue, history and
  triage shapes (`GET /issues`, `GET /issues/{id}`, `GET /issues/{id}/history`, `POST /issues/{id}/triage`) match
  the service's pull request #140 (US-02-01), which is not merged yet. History types for later stories stay marked
  `ASSUMPTION` in `src/contracts/issue.ts`. The US-03-02 additions are agreed with the Issue service owner but not
  built yet: the suggestion's `rationale` (`null` in lists), `needsReview`, `failureCode` and `suggestedAt` (US-03-03,
  #108), and the issue's `criticalCheck` (`status`, `rulesVersion`, `signals`; US-14-02, #96). They are optional, so
  the service as it is today still parses. Still `ASSUMPTION`: the `failureCode` values (#93, #95). The signal codes
  are those of the service's rule set `critical-alerts-v1` (US-14-02, #96). "Triage pending — classify manually" is worked out in the client from
  `createdAt` (2 minutes, technical design §5); an issue still waiting on a suggestion or on the critical check is
  asked again every 10 seconds. US-14-03 adds `rulesVersion` and `modelVersion` on the suggestion (agreed on #108),
  `origin` and `applied` on `triage_suggested` history entries (#108), and one `critical_alert_raised` entry per
  signal, with its `code` (#96).
- US-04-02 (shared issue) uses the shapes US-04-01 (#147) defines: `summary`, `impact`
  (`{count, mine}`) and `subscribed` on the issue; `POST /issues/{id}/publication` (`If-Match`, answers the new
  version and summary); `PUT`/`DELETE /issues/{id}/impact` (answers the count) and `/subscription` (answers
  `{subscribed}`); the `summary_published` history type; and residents of the building seeing shared issues in
  `GET /issues`. All are optional in the schema. Publishing moves the issue version, so
  an open triage form then offers to reload. An administrator also gets their own choices under the publication card:
  notifications, and "this affects me too" when they are a resident of the building as well.
- US-08-02 (booking status) reads `GET /interventions?issueId=` and sends `POST /interventions/{id}/manual-confirmation`
  as merged in Dispatch (#161, US-08-01); `src/contracts/dispatch.ts` parses only the fields the booking panel reads.
  Dispatch answers `404` for an issue its projection does not know yet, which the panel shows as no intervention. The
  issue moves to `scheduled` only once Issue applies `BookingConfirmed` (US-07-03, #109), so after a manual
  confirmation the issue state may lag behind the booking. The mock Dispatch service keeps its own data, so a manual
  confirmation there does not move the mock issue. The contractor's view of the booking belongs to US-07-02 (#102).
- US-06-02 (contractor selection) reads `GET /contractors?issueId=` and sends `POST /interventions` and
  `PATCH /interventions/{id}` as merged in Dispatch (#152, US-06-01). The panel shows on the issue page to the
  building's administrators while the issue is `triaged` or `in_coordination` (Issue's `isDispatchable`), and only
  while there is no active intervention or the active one is still `awaiting_approval`; after that the approval
  (US-07-02, #102) and booking panels take over. Every rule, order field and unknown is shown by its code if the client
  has no wording for it, so a new one is never hidden. A `404` from `GET /contractors` is shown as "not available
  yet", because Dispatch's projection of the issue lags behind Issue. Dispatch requires an `Idempotency-Key` on
  `PATCH` too, so the HTTP client now sends a given key on any method (it still generates one only for `POST`). The
  mock Dispatch service has the seed's catalogue (`R__synthetic_fixtures.sql`, same names, trades and coverage;
  Synthetic Plumbing Co. keeps the mock contractor persona's ID) and learns issues from the Issue port, so in
  `npm run dev` triaging "Entrance hall" as plumbing as Administrator A lists Synthetic Aqua Plumbers then Synthetic
  Plumbing Co., and triaging "Garage" (Building B) as electrical shows the empty-list explanation. Saving a draft does
  not move the mock issue to `in_coordination`: that is Issue applying Dispatch's events (US-07-03, #109).
- US-07-02 (approval and contractor response) sends `POST /interventions/{id}/approval`, `/proposals` and
  `/response`, and reads `GET /interventions?assigned=me` and `GET /interventions/{id}` (the contractor's view), as
  merged in Dispatch (#158, US-07-01). On the issue page the "Intervention request" card now covers the request until
  its terms are agreed: approval, the contractor's response and the booking are three separate rows, a sent request
  shows that it awaits an answer, a counterproposal is shown beside the version it answers, and new terms make a new
  version that needs approval again. From `scheduling_pending` on, the booking card (US-08) takes over. The contractor
  has a "Requests" area (`/requests`, `/requests/$interventionId`) with the work only (area, category, urgency) and
  the versions sent to them, never the issue or its report. ASSUMPTION: `/me` does not say who is a contractor (#80),
  so the menu entry shows for a contractor link (mock personas) and for anyone with no building membership; Dispatch
  decides what each one sees. In the mock only Synthetic Plumbing Co. has an account, as in the seed, so approving a
  request to anyone else answers `422 CONTRACTOR_HAS_NO_ACCOUNT`; agreed terms create a `requested` booking that
  stays requested (no calendar), which the administrator can confirm by hand. To try the whole loop in `npm run dev`:
  as Administrator A, triage "Entrance hall" as plumbing, save a draft for Synthetic Plumbing Co. and approve it; then
  sign out, sign in as the Contractor persona and answer it under Requests (the mock keeps its data until a reload).
- US-09-03 (work and completion) sends `POST /interventions/{id}/start`, `/completion` and `/rework` and
  reads `completions` on both views, as merged in Dispatch (#162, US-09-01). On the issue page a "Work" card shows the
  building's administrators where the work stands from `booked` on, every completion report (who reported it, when the
  work was done, what was done, and why one was sent back), lets them report completion for the contractor with a
  reason, and, once reported, send it back for rework. On the contractor's request page the same card lets them mark
  the work started (optional) and report it done; they never see an administrator's reason. Validating the
  work closes the issue, which is Issue's (next item). The mock Dispatch applies the same checks (fields, then state and version, then a resolved or
  cancelled issue); it learns the issue through the Issue port, which a contractor may not read, so for them that last
  check is skipped. To try it in `npm run dev`: as the Contractor persona open "Unit 2B" under Requests, start the work
  and report it; then as Administrator A open the issue and send it back.
- US-11 (cost) sends `PUT /interventions/{id}/cost` and reads `costs` on both views. The "Work" card, on the issue page
  and on the contractor's request page, shows the current cost or "Not provided", and every value saved with its source.
  The contractor proposes; an administrator confirms or corrects with a reason the contractor does not see, also once the
  work is closed. `85` and `85,50` are sent as `85.00` and `85.50`. To try it in `npm run dev`: as the Contractor persona
  open "Unit 2B" under Requests and propose a cost; then as Administrator A open the issue and confirm it.
- US-09-03 (closure) sends `POST /issues/{id}/closure`, `/cancellation` and `/reopening` as built in Issue (US-09-02,
  #182). On the issue page a "Closure" card lets the building's
  administrators validate the reported work, close the issue manually, cancel it for good, or reopen a resolved one.
  - Issue and Dispatch learn of each other's changes a little later, so the card compares both views. While they
    disagree on whether the work is reported as done, it cannot be validated: the card says so, shows the time of the
    issue's last history entry (technical design §3.3) and asks again every 10 seconds (`PROCESSING_POLL_MS`).
    A validation form already open closes when that happens. Until Dispatch's view has loaded, or when it cannot be
    loaded, the work cannot be validated either, so work sent back in the meantime is never closed by mistake.
  - After a closure, it shows the intervention Dispatch has not ended yet, and asks again until it has. Reopening before
    that is refused (`409 INTERVENTION_ENDING`), and the form says to wait.
  - Residents see in history that the issue was resolved, cancelled or reopened, without the reason, kind or code.
  - The mock Issue and Dispatch exchange the start, completion, rework, closure and cancellation events
    (`adapters/mock/events.ts`), at once. The steps before a booking are not linked. A booking made by the mock calendar
    takes 15 seconds to cancel (`MOCK_CANCELLATION_MS`), and one confirmed by hand is cancelled at once. To try it in
    `npm run dev`: as Administrator A, report completion on "Unit 2B", then validate it and reopen it; as Administrator
    B, close "Roof terrace" manually and watch the pending cancellation.
- US-05 (possible duplicates) reads `GET /issues/{id}/duplicate-candidates` and sends `POST /issues/{id}/associations`.
  On the issue page a "Possible duplicates" card shows the building's administrators the other issues that may be the
  same fault, with both reports side by side and why each one is suggested. They link the two, mark them as different
  or undo that, always with a reason.
  - A decision is sent with both issues' versions as shown. After a conflict the form offers a reload and starts again,
    because the pair may have been decided meanwhile.
  - The card loads on its own: when it fails or finds nothing, triage and closure work as before. Residents never see
    it, and the client does not ask for it on their behalf.
  - The mock Issue suggests one fixed pair and does not compare text. To try it in `npm run dev`: as Administrator A,
    open "Stairwell".
- US-10-02 (in-app notifications) reads the Notification service's inbox as merged in #163 (US-10-01):
  `GET /notifications`, `/unread-count`, `POST /notifications/{id}/read` and `/read-all`, under `/api/notifications`.
  - The client writes each notification's text from its `templateKey` and `params`, and shows the service's `title` for
    a template it does not know yet.
  - A `link` opens only `/issues/<id>` or `/reports/<id>` of this app; anything else is shown without a link. The page
    authorises the reader itself, so a link never grants access.
  - The bell asks for the unread count every 30 seconds (`UNREAD_POLL_MS`), because there is no push to the browser.
    If the service cannot be reached, the bell has no count and the rest of the app works as before.
  - Nothing reaches the inbox yet: RabbitMQ (EN-02-02, #78) is not on `main`, so Issue's requests (US-10-03, #110) stay
    in its outbox and Dispatch does not send the contractor ones yet. Until then it is empty over HTTP; the mock inbox
    has notifications for Residents A1, Administrators A and B and the contractor.
  - The `response` of `intervention.contractor_responded` is read as Dispatch's `accept`, `decline` or
    `counterpropose`, as Issue sends it (US-10-03). Contractor notifications have no link until the
    contractor's request page (US-07-02, #102) is on `main`. Preferences (`GET`/`PUT /preferences`) are not built.
- `/me` never carries the contractor link, which belongs to Dispatch (#80), so over HTTP `contractor` is `null`.
- The edge ignores a return path on sign-in and always lands on `/`; the client keeps it in `sessionStorage` instead
  (#80). The CSRF header and the edge paths match EN-02-04 (#139) but are untested against the real edge until it
  reaches dev.
- `package.json`'s `overrides` gives `workbox-build` (a build-time dependency of vite-plugin-pwa 2.0.0) `glob` 14.0.6
  instead of the `^11` it asks for, because glob 11 and its `minimatch` 10 have moderate advisories. The service
  worker precaches the same 81 files as with glob 11. Remove the override once a `workbox-build` release accepts a fixed
  `glob`. `npm audit` reports no advisories.
