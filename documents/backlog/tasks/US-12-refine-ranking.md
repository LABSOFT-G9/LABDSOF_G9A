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

## Implementation record (2027-01-02)

**Status:** Selected by Pedro (assignee of [#63](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/63)) on 2027-01-02, to be built with synthetic data only; AI-assisted. The team has not reviewed the selection yet, and confirms or changes it when reviewing the implementation.

**What this does not show.** Every price, distance and availability is invented, and no real administrator was asked. The cases below show that the rules behave as written, not that the ranking helps anyone choose better. The screen says the data is invented and that any contractor listed may be chosen.

**Why these criteria.** They are the ones this story names. Four simulated interviews give some support to price and availability ([P-01](../../research/answers/SIM-ADM-P-01.md), [P-02](../../research/answers/SIM-ADM-P-02.md), [V-01](../../research/answers/SIM-ADM-V-01.md), [V-02](../../research/answers/SIM-ADM-V-02.md), question 7). None mentions distance beyond the area served. One mentions response history, which this story does not include.

| Criterion | Unit | Source | Updated | Limitation |
|---|---|---|---|---|
| Price | EUR per visit | Synthetic seed | Fixed date, shown; does not expire | One price per contractor, not per type of work or per hour |
| Distance | km to the building, one decimal | Synthetic seed | Fixed date, shown; does not expire | Not calculated from a map or an address |
| Availability | `available`, `limited`, `unavailable` | Synthetic seed | At every start of Dispatch; stale after seven days | An indication, never an acceptance or a booking |

**Method.** Price up to 50 points, distance up to 30, availability up to 20; ties go by name, then ID. The formula, the fallback and the checks are in the [Dispatch README](../../../services/dispatch/README.md#api). The scales are fixed (150 EUR, 30 km) instead of running from the lowest to the highest value listed. With two contractors, that alternative gives the best on price 50 points and the best on distance and availability 30 + 20, so the name would decide. The weights and scales are choices of this story, without evidence behind them: 1 km weighs as much as 3 EUR.

**Comparison with US-06's order** (`ContractorRankingTest`, same case numbers):

| Case | US-06's order | Refined order |
|---|---|---|
| C1 Conflicting criteria: Aqua 40 EUR, 18 km, limited; Plumbing 55 EUR, 4 km, available | Aqua, Plumbing | Plumbing 77.7, Aqua 58.7 |
| C2 Best on price only (50 EUR, 10 km, limited) against best on the other two (60 EUR, 5 km, available) | Cheap, Near | Near 75.0, Cheap 63.3 |
| C3 Three totals of 74.0 | Name, then ID | The same |
| C4 Unknown price, distance or availability | By name | The two complete ones first; the three others unranked, by name |
| C5 Availability older than seven days, or dated in the future | By name | Unranked, after the ranked ones |
| C6 Only one complete contractor | By name | The same, with the reason shown |
| C7 Inactive, wrong trade or other building, with the best values | Not listed | Not listed |
| C8 At or beyond 150 EUR and 30 km | By name | 0 points for that part, never less |
| C9 The same data again, in another input order, or with one more contractor | The same | The same scores and order |

**Known limitations:**
- From 150 EUR or 30 km on, two contractors earn the same for that part, however different they are.
- An `unavailable` contractor is still ranked, with 0 points for availability.
- Only Synthetic Plumbing Co. has an account, so approving a request for any other contractor is refused, whatever its score (US-07).
- [Workflow 9](../../workflows/bmc-workflows.md) also lets a contractor charge per hour. The ranking does not support it.

**Proposal: keep it, as a guide on synthetic data.** Revise the weights and scales, or remove the ranking, once real administrators have tried it. Real prices, distances and availability need a documented source first ([optional-feature conditions](../../04-product-vision.md#44-conditions-for-optional-features)).

**Acceptance criteria.** The first is met only in part: the sources, units, dates and limitations are documented, but there is no evidence of usefulness from real users. The others are implemented and tested; the reviewer confirms them.

## Ready / Done

The scoring formula and the comparison cases are in the record above and wait for review. Evidence that the extra criteria help users is still missing. The original condition was: before Ready, define them and confirm evidence that the extra criteria help users before selecting this optional extension. Synthetic examples alone do not establish that benefit.

- [ ] Ready: estimate recorded, blocking decisions resolved and [DoR](../../governance/definition-of-ready.md) reviewed by the team.
- [ ] Done: acceptance criteria met, changes reviewed, PR, tests and comparison results.
