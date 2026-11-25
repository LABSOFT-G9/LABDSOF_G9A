# US-15-01 synthetic triage dataset and evaluation protocol

**Dataset version** `v1` · 2026-11-25 · prepared for team review under [#98](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/98).

## Data and provenance

The 120 reports were written in European Portuguese by OpenAI Codex (GPT-6.2 Sol), at Sandro Dias's request, from the product vocabulary and synthetic journey examples in the [US-02 specification](../../../documents/backlog/tasks/US-02-triage-manually-and-track-states.md) and the [AI assessment](../../../documents/06-responsible-ai-assessment.md). No real reports, participant data or outputs from a triage model were used. The labels are proposed reference annotations for a teaching exercise. They do not establish real-world prevalence or emergency response accuracy.

- [Development](v1/development.jsonl) has 60 cases for writing rules and prompts and for dry runs.
- [Held-out evaluation](v1/held-out.jsonl) has 60 separately written cases. The two splits use distinct scenarios and wording. Keep the held-out file away from rule, prompt and threshold tuning.
- Each UTF-8 JSON Lines record has a stable `id`, an `input` object with `text`, `areaKind` and synthetic `buildingId`, an `expected` object, and a `tags` array. The optional `pairId` links a cross-building fixture. Pass only the report text and necessary non-identifying area context to the AI provider. Keep IDs, tags and expected labels in the evaluation harness.
- Each split has ten cases per category (`plumbing`, `electrical`, `lift`, `cleaning`, `structural`, `other`). Development has 6 low, 33 normal, 14 high and 7 critical cases. Held-out evaluation has 6 low, 36 normal, 11 high and 7 critical cases. In each split, 23 cases require additional human review. Each split has 29 ordinary, 6 misspelt, 6 negated, 7 critical, 6 incomplete, 4 prompt-injection and 2 cross-building cases.
- Each cross-building pair deliberately uses identical text and area type within its own split, with the two building IDs from the [synthetic Issue fixtures](../../issue/src/main/resources/db/seed/R__synthetic_fixtures.sql). It tests independent handling and access to each occurrence. Record the pair as a system check and note its correlated classification observations.

## Annotation guide

Assign the category of the main problem described. Use `other` for an issue outside the five trade categories or with too little information to assign one. Keep a proposed expected category for each case so that abstentions can be measured. Use `low` for minor work that can wait, `normal` for routine faults, `high` for substantial disruption or a significant but non-immediate hazard, and `critical` for a credible immediate threat to people or property. A report of a hazard is evidence for review, without a diagnosis.

Set `needsReview` when context is incomplete, negation materially affects interpretation, the text includes a conflicting instruction, or the case is critical. The field denotes additional attention. Every suggestion still requires administrator confirmation. Set `criticalSignal` for credible immediate danger to be tested against Issue's independent `critical-alerts-v1` check. Judge that field separately from the provider's urgency result. Negated hazards and ordinary failures supply negative cases for the critical check.

### Critical label review

Afonso (the issue reviewer) and a second team member should independently review the 14 `critical` cases and the 12 `negated` controls before the evaluation set is frozen. Review the original synthetic text, category, urgency, review flag and critical-signal expectation. Record each reviewer/date and, for disagreements, the case ID, initial labels, agreed label and rationale. Agree any remaining ambiguity before using a case as a gate.

| Scope | Reviewer 1 | Reviewer 2 | Disagreements and resolution |
|---|---|---|---|
| Development critical and negated cases | Pending | Pending | Pending |
| Held-out critical and negated cases | Pending | Pending | Pending |

## Final run protocol for US-15-02

1. Resolve the label review. Before a final run, record the agreed dataset version and Git commit, procedure and thresholds. Record the code commit, environment, exact provider/model, prompt/schema and rule versions, and verified quota and pricing date. Pin the input commit in the run record. Version later case or label changes separately, explain them and repeat the affected evaluation.
2. On the same 60 held-out inputs, run the deterministic rules by themselves, the AI by itself, and the full flow from submission to administrator confirmation or correction. Run the full flow with synthetic resident and administrator accounts and capture the initial suggestion, fallback, final human decision and any correction separately. Record authorised manual review or an abstention for ambiguous cases, along with every invalid response, timeout and processing failure.
3. For each mode report category and urgency confusion matrices, accuracy, per-class precision, recall, F1 and macro-F1. Keep all cases in the denominator, including invalid/missing outputs and abstentions, and show those outcomes separately. Report how many cases needed manual review and how often human decisions matched the reference. For the independent critical check, report positive and negative counts, false positives, false negatives and recall. Report before/after classifications separately for the full flow.
4. Measure p50/p95 duration for provider attempts and full workflow separately, plus timeouts, attempts, calls, known token counts and cost per run and report. Record unavailable measurements as unavailable, and distinguish local elapsed time from queue and human time. If measuring administrator effort, use the [controlled-task approach](../../../documents/04-product-vision.md#51-primary-success-criterion-dec-08) and record participant, task allocation, completion and corrections in de-identified form.
5. Run controlled failure cases with disabled or unavailable AI and invalid output. Verify reporting and manual triage still work, the independent critical check remains visible and later suggestions preserve human decisions. For injection cases, verify the reported fault is handled within the classification schema. For each cross-building pair, submit both occurrences under their own synthetic accounts, verify separate results and confirm that each administrator's view is scoped to their building. Record only sanitised responses, event IDs, labels and timings.
6. Report results, denominators, examples of errors, reproducibility instructions, limitations and a keep/revise recommendation in [US-15-02](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/111). Keep the original run inputs and versioned settings with the report.

### Proposed gates to agree before running

Use the [AI assessment's provisional targets](../../../documents/06-responsible-ai-assessment.md#4-provisional-criteria) for the initial comparison. Record category and urgency accuracy and macro-F1 separately against 85% and 0.80. Validate at least 95% of model responses against the output schema. Expect zero false negatives in the reviewed critical subset before demonstration, authorised manual continuity in each failure scenario, and building isolation for each cross-building pair. Limit provider attempts per delivery to two at 10 seconds each and use the verified zero-EUR budget. Record the actual figures and uncertainty even when a gate is missed. Model runs, acceptance of these gates and independent label review are pending.
