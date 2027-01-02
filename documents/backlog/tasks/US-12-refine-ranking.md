# [US-12] Refine ranking

## Planning

- Epic: [EP-03 — Intervention and closure](../epics/EP-03-intervention-and-closure.md).
- Priority: Should; include only with useful, available data and sprint capacity.
- Estimate: 5 story points — scoring rules, explained ordering, missing/stale data, fallback and comparison tests.
- Sprint: S3, if selected.
- Dependencies: [US-06](US-06-select-a-contractor.md), evidence that additional criteria help selection, and documented data sources.

## Story

As an **administrator**, I want to **compare eligible contractors using additional criteria**, so that **I can make a better-informed selection**.

## Scope

Extend US-06's simple ordering with justified criteria such as price, distance or indicative availability. Explain the ranking and keep the administrator's choice.

This story does not cover automatic assignment, AI ranking, collecting real personal addresses, a marketplace or guaranteed contractor availability. It remains a conditional extension.

Development details:

- Use synthetic EUR-per-visit price, distance in km and indicative availability updated within seven days. Rank only when at least two eligible contractors have complete comparable data. Proposed weights are price 50%, distance 30%, availability 20%; ties use name then ID. Define normalisation, ranges, missing/stale-data handling and expected scores for comparison examples before Ready; weights alone are not a scoring formula.
- Show incomplete/stale candidates as unranked but selectable; use US-06 ordering when comparison is unsupported. Create comparison cases during implementation, including ties, conflicting criteria and unknown price; unknown values remain unranked. Availability is an indication, never acceptance or a booking.

## Acceptance criteria

- [ ] Select criteria based on evidence of usefulness and available data. Document each source, unit, update time and limitation; identify synthetic fixtures clearly.
- [ ] Apply US-06's eligibility filters before ranking. An ineligible contractor must not become selectable because of a high score.
- [ ] Document the scoring method, weights and tie-breaker. The same inputs and configuration produce the same order, and the administrator can see the main reasons for it.
- [ ] Show missing or stale data explicitly. Do not treat unknown price as zero, unknown distance as nearby or an availability indication as contractor acceptance or booking confirmation.
- [ ] Reject invalid values or configuration without silently replacing the existing ranking. Use US-06's simple ordering when the extra data cannot support a useful comparison and explain the fallback.
- [ ] Keep selection and approval with the administrator. Ranking alone must not send requests, reserve a slot or bypass US-07/08.
- [ ] Enforce administrator/building permissions in the backend. Use only authorised catalogue and issue context; do not expose resident identities or private addresses to explain a score.
- [ ] Compare the refined order with US-06 on documented synthetic examples, including ties, missing/stale data and conflicting criteria. Record limitations and whether to keep, revise or defer the refinement; deferral does not block the core cycle.

## Verification and risks

Test filtering, scoring, tie-breaking and invalid or unavailable data with fixed examples. Review the explanation and compare the results with US-06's simple order. Check that repeated requests do not change ordering or create intervention effects.

The main risks are misleading scores, invented data quality and assumptions about availability. A better-looking ranking does not by itself demonstrate a better business outcome.

References: RF-06, P6, J2 and NFR-01/02. Assignment: 6.2–6.3; [optional-feature conditions](../../04-product-vision.md#44-conditions-for-optional-features).

## Deferral record (2027-01-02)

**Status:** Proposed by Pedro (assignee of [#63](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/63)), AI-assisted, on 2027-01-02. The team has not agreed it yet; it confirms or changes it when reviewing this record.

**Decision proposed.** Defer US-12 beyond Sprint C. Contractor selection keeps US-06's order: eligible contractors by display name, then ID. Price, distance and availability stay listed as unknown. **BMC does not rank contractors by price, distance or availability, and must not be presented as doing so.**

**What is not the reason.** US-06 ([#58](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/58)) is done, and nothing technical blocks the work. No US-12 code was written.

**Reasons:**
- **The story is not Ready.** The weights are proposed, but the normalisation, ranges, stale-data rules and expected scores that this story requires first are not defined.
- **The benefit is not shown.** No real administrator has been asked. On how administrators choose, the project has four simulated interviews (question 7 in each):

  | Simulated answer | What guides the choice |
  |---|---|
  | [SIM-ADM-P-01](../../research/answers/SIM-ADM-P-01.md) | Specialisation and coverage first, then response history and quote |
  | [SIM-ADM-P-02](../../research/answers/SIM-ADM-P-02.md) | A small group of known suppliers, by service and area |
  | [SIM-ADM-V-01](../../research/answers/SIM-ADM-V-01.md) | Contacts from acquaintances; compares quotes when it makes sense |
  | [SIM-ADM-V-02](../../research/answers/SIM-ADM-V-02.md) | The usual contractor, or another if that one is unavailable |

  They give some support to price and availability. None mentions distance beyond the area served, and one uses response history, which this story does not include. Fixflo and Zaask advertise several quotes per request ([market analysis](../../02-market-and-competitor-analysis.md), S11 and S15), but those are supplier claims, not evidence of benefit.
- **The data does not exist.** The catalogue holds no price, distance or availability, so none has the documented source and freshness that the [optional-feature conditions](../../04-product-vision.md#44-conditions-for-optional-features) require.
- **Little time is left.** Sprint C ends on 2027-01-03. Optional stories must not displace its required outcomes ([release plan](../../planning/release-plan.md)), and the usability and accessibility work ([#220](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/220), [#221](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/221)) is still open.

**Cost of waiting.** Low: the core cycle does not need this story ([EP-03](../epics/EP-03-intervention-and-closure.md)). Until then, administrators compare price, distance and availability outside BMC.

**Acceptance criteria on 2027-01-02:** none is met for a refined ranking. US-06 already provides the eligibility filter, a repeatable order, missing data shown as unknown, the administrator's own choice and the building permission check; a later implementation must keep them.

**To resume it:**
1. Ask administrators which criteria they use, and keep only those that help. Consider response history.
2. Agree one price unit. This story uses EUR per visit, while [workflow 9](../../workflows/bmc-workflows.md) also allows a price per hour, with no conversion.
3. Define the formula and review the expected scores. Check the case of two candidates: if each criterion is scaled from the lowest to the highest value, one that is best on price only (50) ties with one that is best on distance and availability (30 + 20), and the name decides.
4. Extend the synthetic data. For plumbing, the [seed](../../../services/dispatch/src/main/resources/db/seed/R__synthetic_fixtures.sql) has only two eligible contractors per building, and only Synthetic Plumbing Co. has an account, so approving a request for any other is refused.
5. Record the DoR check, with an owner and an independent reviewer.

**Revisit:** when there is evidence from real administrators and a documented source for the data.

## Ready / Done

The scoring formula and reviewed comparison cases remain open under this story. Before Ready, define them and confirm evidence that the extra criteria help users before selecting this optional extension. Synthetic examples alone do not establish that benefit. Deferral is proposed (record above).

- [ ] Ready: estimate recorded, blocking decisions resolved and [DoR](../../governance/definition-of-ready.md) reviewed by the team.
- [ ] Done: acceptance criteria met, changes reviewed, PR, tests and comparison results.
