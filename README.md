# Building Maintenance Coordinator · LABDSOF 26/27

[![Validate chart data](https://github.com/LABSOFT-G9/LABDSOF_G9A/actions/workflows/check-sprints.yml/badge.svg)](https://github.com/LABSOFT-G9/LABDSOF_G9A/actions/workflows/check-sprints.yml)
[![Metrics Snapshot](https://github.com/LABSOFT-G9/LABDSOF_G9A/actions/workflows/metrics.yml/badge.svg)](https://github.com/LABSOFT-G9/LABDSOF_G9A/actions/workflows/metrics.yml)

**BMC** is a proposed platform to help condominium administrators and residents coordinate faults: from the first report through intervention and closure, with traceable information and AI-assisted triage.

**Current stage: Sprint B — implementation.** The repository contains the services (`services/`), the web client, the event contracts and the local stack. Every pull request runs the CI checks, and every merge to `main` deploys to dev ([CI pipeline](#ci-pipeline-and-local-checks)). Production is not provisioned yet (US-17-02, #84).

**Sprint 1 scope (closed):** the evaluator clarified that the walking skeleton is optional, and the team decided not to develop it this sprint. This is recorded in [DEC-11](documents/planning/decisions-and-feedback.md#confirmed-sprint-1-scope-decision--dec-11); later implementation requirements remain applicable.

## Start here

1. Read the [assignment](LABDSOF-26-27-Assignment.md).
2. Learn about the [strategy](documents/building-maintenance-coordinator-strategy.md) and [vision/scope](documents/04-product-vision.md).
3. Consult the [Sprint 1 plan](documents/planning/sprint-1-plan.md), [backlog](documents/05-product-backlog.md) and [pending decisions](documents/planning/decisions-and-feedback.md).
4. To contribute, use the [team working agreement](documents/governance/team-working-agreement.md), [DoR](documents/governance/definition-of-ready.md), [DoD](documents/governance/definition-of-done.md) and [Git workflow](documents/governance/git-workflow.md).

## Test GitHub notifications

The [Test GitHub notifications workflow](.github/workflows/test-notifications.yml) can be started manually to verify failure notifications without changing the production workflows:

1. Open **Actions → Test GitHub notifications → Run workflow**.
2. Set **simulate_failure** to `true`, choose **failure_type** (`generic`, or `missing-type-label` to reproduce the "Issue type" error raised when an issue lacks exactly one of the Epic, Story, Task or Sub-Task labels, using synthetic issues only) and start the workflow.
3. Confirm that the run fails and that the expected GitHub notification is received.
4. Run it again with **simulate_failure** set to `false` to confirm the successful path.

GitHub notification delivery also depends on the account's repository watch and notification settings.

## CI pipeline and local checks

Pull requests run `.github/workflows/pr.yml`; merges to `main` run `dev.yml` (publish images, deploy to dev); a `v*` tag runs `prod.yml` (promote to production); `deploy.yml` is the shared deploy. Details and status: [CI/CD strategy](documents/devops/CICD.md#implementation-status) and the [settings the owner must apply](documents/devops/pipeline-settings-checklist.md).

**Adding a service:** put it in its own folder with a `Dockerfile` (for example `services/notification/`) and add one line to `.github/services.json` with its name, folder and language (`maven`, `python` or `node`; `image` for a stock image with configuration baked in, such as Keycloak in `infra/keycloak`). The image is `ghcr.io/<owner>/labdsof-<name>`, lowercase. Protobuf contracts live in `contracts/proto`; see the [contracts README](contracts/README.md).

**Secrets scan before commit** (once per clone):

```bash
pip install pre-commit   # or: pipx install pre-commit
pre-commit install
```

## Proposed product

**Report → review triage → select contractor → approve request → obtain acceptance → confirm booking → execute → close.**

- Community: residential condominiums in Portugal.
- Proposed primary user: professional administrator; residents and contractors participate in the workflow.
- Outcome to investigate: reduce the administrator's active coordination time.
- AI: correctable suggestions, with a non-AI baseline and fallback; actions approved by the authorised user.
- Proposed MVP: text, small catalogue, one notification channel (email as a second channel proposed in ADR-007), calendar/simulator, states and history.
- Post-MVP: photos, cost analytics and narrative summaries (report photos without visual analysis are a post-MVP candidate in the [decision register](documents/planning/decisions-and-feedback.md#stack-revision--en-01-01-2026-10-27) pending a DEC entry).
- **IoT is proposed as excluded from the MVP** (DEC-01, BA/PO proposal of 2026-10-19, team agreement pending).

<!-- ## How to interpret statuses

**Draft/proposal** = written but not validated. **Plan/template** = a way to perform/record work, not proof of execution. **Completed/verified** requires evidence (PR, result, configuration or session). Checked boxes below refer only to what they explicitly describe.

**Latest team update recorded:** 2026-10-10 — member assignments, P1/P3 cross-cutting role swap and optional Sprint 1 skeleton decision. Other proposals and working practices still require review/ratification. Documentation prepared with AI assistance; claims, choices and results require human review and evidence. -->

## Product documents and Sprint 1 deliverables

File numbering matches the assignment deliverables; document 08 links to the ADR folder and index.

| Document | §7.1.2 | Documentation status | What remains for completion/validation |
|---|---|---|---|
| [Strategy](documents/building-maintenance-coordinator-strategy.md) | Overview | Harmonised proposal | Scope and segment decisions |
| [01 — Problem and opportunity](documents/01-problem-and-opportunity-report.md) | 1 | Evidence register and qualified problem framing from DISC-01-03 | Independent review and empirical validation |
| [02 — Market and competitors](documents/02-market-and-competitor-analysis.md) | 2 | Preliminary survey | Verified sources and comparison |
| [03 — Research](documents/03-user-research.md) | 3 | Method, findings and limitations; public-source review and [eight simulated records inventoried](documents/research/answers/README.md); no real participants | DISC-01-03 synthesis documented; independent synthesis review and empirical validation pending |
| [04 — Vision](documents/04-product-vision.md) | 4 | Proposal | Validation of personas, scope and metrics |
| [05 — Product Backlog](documents/05-product-backlog.md) | 5 | Proposed epics, criteria and MoSCoW | Prioritise with stakeholders, estimate and assign |
| [Functional requirements and NFRs](documents/requirements.md) | Supports 4/5/7 | Initial list | Validate needs and targets |
| [06 — Responsible AI Assessment](documents/06-responsible-ai-assessment.md) | 6 | Workflow and evaluation proposal | Validated need, provider, dataset and criteria |
| [07 — Technical Design](documents/07-technical-design.md) | 7 | Domain model, state rules and contract outlines (EN-01-02 proposal) with [contract examples](documents/07a-contract-examples.md) and [physical views](documents/07b-physical-views.md) (EN-01-01, 2026-10-29); units, messaging, identity, deployment, health and status page revised to the EN-01-01 proposal on 2026-10-27; review fixes on 2026-11-01 (Google Calendar adapter with the simulator kept, public status page deferred) | Team review of ADR-001–012 and the spike (EN-01-01), rule validation (DEC-10) and executable contracts |
| [08 — Architecture Decision Records](documents/08-architecture-decision-records.md) / [ADR index](documents/adr/README.md) | 8 | Twelve proposed ADRs (ADR-001–006 revised and ADR-007–012 added on 2026-10-27) with an evidence register; none accepted | Team review, spike and acceptance with evidence |
| [09 — Security and privacy](documents/09-security-privacy.md) | 9 | Initial assessment | Policies/review; controls in implementation |
| [10 — Walking Skeleton](documents/10-walking-skeleton.md) | 10, optional per evaluator | Not selected for Sprint 1 (DEC-11) | Plan retained for later implementation; not a Sprint 1 blocker |
| [BMC workflows](documents/workflows/bmc-workflows.md) | Supports 4, 5 and 6 | Proposal with decision diagrams; validation pending | Validation with administrators and contractors; decisions recorded in the DEC register |
| [Original notes](NOTAS.md) | Exploration | Ideas preserved and contextualised | Validate suggestions and provider information |

## Organisation, planning and templates

| Document | Status |
|---|---|
| [Team working agreement and roles](documents/governance/team-working-agreement.md) | Named assignments agreed; remaining working practices await ratification |
| [Definition of Ready](documents/governance/definition-of-ready.md) | Proposed checklist |
| [Definition of Done](documents/governance/definition-of-done.md) | Proposal by delivery type |
| [Git workflow](documents/governance/git-workflow.md) | Proposal; remote protections not verified |
| [Issues, labels and milestones](documents/governance/issue-management.md) | Local conventions; remote configuration pending |
| [CI/CD strategy](documents/devops/CICD.md) | Proposal; nothing configured |
| [Sprint 1 plan](documents/planning/sprint-1-plan.md) | Phases, dependencies and exit criteria |
| [Epic and Sprint 1 task issue drafts](documents/backlog/README.md) | 5 epics, 4 parent tasks and 15 delivery tasks; proposed allocations; all 24 drafts published as GitHub issues (checked 2026-10-29; see the [mapping](documents/backlog/README.md#published-issue-mapping)); Sprint B work breakdown (48 issues, #68–#115) published on 2026-11-15, see the [allocation](documents/backlog/README.md#sprint-b-sub-issues-and-allocation) |
| [Sprint B backlog](documents/planning/sprint-b-backlog.md) | Board publication of 2026-11-15 and accepted risks recorded; capacity and confirmed selection still not recorded (DEC-03) |
| [Decisions and feedback](documents/planning/decisions-and-feedback.md) | Evaluator clarification and team decisions recorded; other questions remain open |
| [Story](.github/ISSUE_TEMPLATE/user-story.md), [epic](.github/ISSUE_TEMPLATE/epic.md), [task/spike](.github/ISSUE_TEMPLATE/task.md), [bug](.github/ISSUE_TEMPLATE/bug.md) | Local GitHub templates; labels/milestones to select after setup |
| [Pull request](.github/pull_request_template.md) | Local template |
| [ADR](documents/templates/adr.md), [research collection procedure](documents/templates/research-collection.md), [usability test plan](documents/research/usability-test-plan.md), [research record](documents/templates/research-record.md), [review](documents/templates/investor-review.md) | Templates to complete with explicitly identified real, simulated or public-source material |

## Sprint 1 phase progress

### Phase 1 — organisation · partial

- [x] Local Git repository available.
- [x] Documented proposals for methodology, DoR/DoD, Git and tracking.
- [x] Local collaboration templates prepared.
- [ ] Verify remote, access, main branch and protections.
- [ ] Choose/configure board, labels, milestones and issues.
- [x] Record agreed member assignments and responsibilities (Pedro/PM; Afonso/BA-PO).
- [ ] Ratify methodology/DoR/DoD.
- [ ] Confirm dates, capacity and the meaning of Sprint B.

### Phase 2 — discovery · documentation preparation

- [x] Problem, hypotheses and research guides written.
- [x] Proposed initial list of features and NFRs.
- [ ] Complete domain research and competitor sources.
- [ ] Perform elicitation and record evidence/limitations.
- [ ] Update requirements and decisions based on findings.

### Phase 3 — scope and backlog · proposal

- [x] Vision, provisional personas, journeys, epics and conceptual model.
- [x] Backlog with criteria and proposed MoSCoW priorities.
- [x] Candidates and DoR gate for Sprint B.
- [ ] Discuss priorities with the customer/lecturers and record changes.
- [ ] Estimate, assign owners and select only Ready items.
- [ ] Consolidate architecture, AI, security and ADRs.
- [x] Record the decision not to develop the optional walking skeleton in Sprint 1 (DEC-11).
- [ ] Record investor review and the product/technical decision revision required by §5.7; evaluator scope clarification is recorded separately.

## Priority decisions

DEC-01: scope and IoT; DEC-03: team/schedule/Sprint B; DEC-04: stack and architecture; DEC-07: access and data; DEC-09: process/board; DEC-10: intervention rules. Other questions and participants are in the [register](documents/planning/decisions-and-feedback.md).

**Next team session:** ratify organisation, assign owners and prepare research/decisions for planning. Phases can run in parallel without declaring research complete before it has taken place.

## Run the project

### Locally with Docker

Needs Docker with Compose v2 and port 80 free (or set `BMC_LOCAL_PORT` and `BMC_LOCAL_URL`, see `.env.example`). The first start downloads Traefik's sign-in plugin, so it needs internet access.

```bash
cp .env.example .env          # then change every password and secret in .env
docker compose -f compose.yaml -f compose.local.yaml up --build
```

Open <http://localhost>. The APIs are at `/api/issue`, `/api/dispatch` and `/api/notifications`; they answer `401` until you sign in.

**Sign in** at <http://localhost/oidc/login> with a synthetic account and the `BMC_SYNTHETIC_USER_PASSWORD` from your `.env`. Sign out at <http://localhost/logout>.

**Client against the stack.** With the stack up, `cd services/client && npm run dev:stack` runs the client against its real API, with one-click sign-in as a seeded persona. Details: [client README](services/client/README.md#sign-in-as-a-seeded-persona-over-the-local-stack).

| Synthetic account | Who |
|---|---|
| `synthetic.resident.a1@bmc.example`, `synthetic.resident.a2@bmc.example` | Residents of Synthetic Building A |
| `synthetic.resident.b1@bmc.example` | Resident of Synthetic Building B |
| `synthetic.administrator.a@bmc.example`, `synthetic.administrator.b@bmc.example` | Administrator of building A, of building B |
| `synthetic.contractor@bmc.example` | Contractor account, no building |
| `synthetic.platform.staff@bmc.example` | Platform staff (realm role `platform_staff`), no building |

They are synthetic: no real person, address or building. Keycloak holds the accounts (`infra/keycloak/realm`); the Issue service holds their buildings and roles (`services/issue`, `db/seed`). The user IDs in the two files must stay equal.

`scripts/e2e-signin.sh` checks the whole sign-in path against the running stack (it also runs on every pull request):

```bash
set -a; . ./.env; set +a; scripts/e2e-signin.sh
```

`compose.local.yaml` adds what a laptop needs on top of `compose.yaml`: it builds each image locally (Issue, Dispatch and Notification from the repository root, for the messaging starter in `platform/`), serves plain HTTP, and adds MySQL 8.4 with the `issue`, `dispatch`, `notification` and `keycloak` databases and users. RabbitMQ (`infra/rabbitmq`) declares its exchanges, queues and per-service users at start. Only Traefik publishes a port. `.env` is ignored by Git; `.env.example` lists every variable.

- **Automatic triage.** Compose starts `ai-triage-worker` and applies rules by default. For local Gemini tests, set the three optional `BMC_GEMINI_*` settings in `.env` and run the same Compose command again. Stop any manually started triage consumer before starting the Compose worker. The [provider setup](services/ai-triage/triage/provider-v1.md#provider-configuration) describes local and shared dev credentials.
- **Mail.** Keycloak's emails (address verification on sign-up, password reset) are captured by Mailpit, which is never routed. Read them with `docker compose -f compose.yaml -f compose.local.yaml exec mailpit wget -qO- http://localhost:8025/api/v1/messages`, or publish port 8025 in a Compose override of your own.
- **Keycloak admin console.** Not routed either. User `bmc-admin`, password `KEYCLOAK_ADMIN_PASSWORD`; reach it by publishing the `keycloak` container's port 8080 in an override of your own (`http://localhost:<port>/auth/admin/`).
- **Start again from empty:** `docker compose -f compose.yaml -f compose.local.yaml down -v` deletes the local data. Keycloak imports the realm and the synthetic accounts only into an empty database, so this is also how a change to `infra/keycloak/realm` or to the secrets in `.env` takes effect.

On dev and prod the same `compose.yaml` runs on the application host and its values come from Parameter Store ([labdsof-infra](https://github.com/LABSOFT-G9/labdsof-infra)).

### Walking skeleton

The services are still skeletons. The [walking skeleton plan](documents/10-walking-skeleton.md) is retained for later implementation planning, with fields for actual commands, environment and evidence. The team has excluded its development from Sprint 1 following the evaluator's clarification.
