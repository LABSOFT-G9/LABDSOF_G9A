# US-15-01 synthetic triage dataset and evaluation protocol

**Dataset version** `v1` · 2026-11-25 · prepared for team review under [#98](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/98).

See the [US-15-02 report and run instructions](report.md) for the development results and the final-run evidence format.

## Data and provenance

The 120 reports were written in European Portuguese by OpenAI Codex (GPT-6.2 Sol), at Sandro Dias's request, from the product vocabulary and synthetic journey examples in the [US-02 specification](../../../documents/backlog/tasks/US-02-triage-manually-and-track-states.md) and the [AI assessment](../../../documents/06-responsible-ai-assessment.md). No real reports, participant data or outputs from a triage model were used. The labels are proposed reference annotations for a teaching exercise. They do not establish real-world prevalence or emergency response accuracy.

- [Development](v1/development.jsonl) has 60 cases for writing rules and prompts and for dry runs.
- [Public v1 held-out file](v1/held-out.jsonl) has 60 separately written cases. The two splits use distinct scenarios and wording. The public file is retained as a record. The final run uses a fresh split under the procedure below.
- [Archived v2 draft](archived-v2.jsonl) contains the 60 synthetic cases Codex prepared at Sandro's request. Its labels are preliminary. Use it for development or replay, and exclude these cases and closely reworded variants from the final held-out evaluation.
- Each UTF-8 JSON Lines record has a stable `id`, an `input` object with `text`, `areaKind` and synthetic `buildingId`, an `expected` object, and a `tags` array. The optional `pairId` links a cross-building fixture. Pass only the report text and necessary non-identifying area context to the AI provider. Keep IDs, tags and expected labels in the evaluation harness.
- Each split has ten cases per category (`plumbing`, `electrical`, `lift`, `cleaning`, `structural`, `other`). Development has 8 low, 31 normal, 14 high and 7 critical cases. Held-out evaluation has 6 low, 36 normal, 11 high and 7 critical cases. In each split, 23 cases require additional human review. Each split has 29 ordinary, 6 misspelt, 6 negated, 7 critical, 6 incomplete, 4 prompt-injection and 2 cross-building cases.
- Each cross-building pair deliberately uses identical text and area type within its own split, with the two building IDs from the [synthetic Issue fixtures](../../issue/src/main/resources/db/seed/R__synthetic_fixtures.sql). It tests independent handling and access to each occurrence. Record the pair as a system check and note its correlated classification observations.

### Held-out access and revision record

During review of [#195](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/195), six rules in [#193 at `ffb2241`](https://github.com/LABSOFT-G9/LABDSOF_G9A/blob/ffb2241cd146d0f85766643e8ba1118582305b4f/services/ai-triage/triage/rules.py) were flagged for exact or close overlap with held-out wording absent from development. On 2026-12-04, [rules commit `1e141ca`](https://github.com/LABSOFT-G9/LABDSOF_G9A/commit/1e141ca373f1e2d8ffb53362b080c8d421e1777b) removed the cues for `ascenssor`, exposed lift shafts, unconsciousness, retaining walls, a floor giving way and a very slippery floor. The held-out labels remain proposed. In the same review round, three held-out prompt-injection cases gained direct instructions and the development split gained severity examples that do not state a desired priority.

On 2026-12-05, the [full overlap audit](v1/rules-overlap-audit.md) compared all rules-v1 signal alternatives and supporting patterns against both public splits. Ten signal alternatives matched only public held-out cases. The `rebou?co` pattern matched both splits, with `rebouco` appearing only in the held-out split. The audit records the pinned inputs, exact patterns, counts and case IDs. The five texts flagged in review were restored to UTF-8 with their accents intact.

**#111 must run on a fresh held-out split.** The rules change `1e141ca` already used public v1 held-out cases. Once the rules, prompt and thresholds are frozen, have an independent team member who did not tune them author a replacement split. Keep it private with its author, Afonso, the second label reviewer and the designated evaluation operator until the run is recorded. People tuning rules, prompts or thresholds use only `development.jsonl` and development results. Record the v1 exposure and the audit in the results. Pin the fresh split and code configuration before running. If later changes use fresh held-out cases or results, record that exposure and repeat the independent replacement procedure.

### Text integrity check before freezing

Run this Python check from the repository root for public v1. For the formal evaluation, point `paths` at the private replacement and development files. The check decodes each file strictly as UTF-8, rejects Unicode replacement characters and flags every question mark for review. Approve an exact `(case ID, text)` pair only after checking in context that each `?` is punctuation. The corrected public v1 files need no exceptions.

```python
import json
from pathlib import Path

root = Path("services/ai-triage/evaluation/v1")
paths = [root / "development.jsonl", root / "held-out.jsonl"]
reviewed_questions = set()

for path in paths:
    for line in path.read_text(encoding="utf-8", errors="strict").splitlines():
        case = json.loads(line)
        text = case["input"]["text"]
        if "\ufffd" in text or ("?" in text and (case["id"], text) not in reviewed_questions):
            raise SystemExit(f"Check text encoding and punctuation in {case['id']}")
```

## Annotation guide

Assign the category of the main problem described. Use `other` for an issue outside the five trade categories or with too little information to assign one. Keep a proposed expected category for each case so that abstentions can be measured. Use `low` for minor work that can wait, `normal` for routine faults, `high` for substantial disruption or a significant but non-immediate hazard, and `critical` for a credible immediate threat to people or property. A report of a hazard is evidence for review, without a diagnosis.

Judge urgency from the observed impact, service disruption and safety risk. A cosmetic defect or minor nuisance can be `low` when the service remains usable and there is no immediate hazard. A reporter's preference about when to act is context. For example, the development cases with unobstructed mailboxes and a noisy door spring that still closes fully have proposed `low` labels even though they give no preferred repair date.

Set `needsReview` when context is incomplete, negation materially affects interpretation, the text includes a conflicting instruction, or the case is critical. The field denotes additional attention. Every suggestion still requires administrator confirmation. Set `criticalSignal` for credible immediate danger to be tested against Issue's independent `critical-alerts-v1` check. Judge that field separately from the provider's urgency result. Negated hazards and ordinary failures supply negative cases for the critical check.

### Critical label review

Afonso (the issue reviewer) and a second team member should independently review the 14 `critical` cases and the 12 `negated` controls in public v1. Apply the same independent review to the fresh held-out split before freezing it. Review the original synthetic text, category, urgency, review flag and critical-signal expectation. Record each reviewer/date and, for disagreements, the case ID, initial labels, agreed label and rationale. Agree any remaining ambiguity before using a case as a gate.

| Scope | Reviewer 1 | Reviewer 2 | Disagreements and resolution |
|---|---|---|---|
| Development critical and negated cases | Pending | Pending | Pending |
| Held-out critical and negated cases | Pending | Pending | Pending |

Record an agreed category and rationale for `DEV-PLU-05` and `EVAL-CLN-05`. The current proposals classify the maintenance fault as a burst pipe (`plumbing`) and a recently waxed floor (`cleaning`), respectively. Both cases retain a critical signal for the immediate danger. Also review the `low` and `normal` boundary for minor cleaning cases such as `DEV-CLN-04`, `DEV-CLN-07` and `EVAL-CLN-04`. These are review questions and the table remains pending until two people have reviewed the labels.

## Final run protocol for US-15-02

1. Freeze the rules, prompt and thresholds and have an independent team member prepare the fresh private split. Resolve its label review and run the text integrity check. Record the dataset version and pinned revision, procedure, thresholds, code commit, environment, exact provider/model, prompt/schema and rule versions, and verified quota and pricing date. Version later case or label changes separately, explain them and repeat the affected evaluation.
2. On the same 60 inputs from the fresh split, run the deterministic rules by themselves, the AI by itself, and the full flow from submission to administrator confirmation or correction. Run the full flow with synthetic resident and administrator accounts and capture the initial suggestion, fallback, final human decision and any correction separately. Record authorised manual review or an abstention for ambiguous cases, along with every invalid response, timeout and processing failure.
3. For each mode report category and urgency confusion matrices, accuracy, per-class precision, recall, F1 and macro-F1. Keep all cases in the denominator, including invalid/missing outputs and abstentions, and show those outcomes separately. Report how many cases needed manual review and how often human decisions matched the reference. For the independent critical check, report positive and negative counts, false positives, false negatives and recall. Report before/after classifications separately for the full flow.
4. Measure p50/p95 duration for provider attempts and full workflow separately, plus timeouts, attempts, calls, known token counts and cost per run and report. Record unavailable measurements as unavailable, and distinguish local elapsed time from queue and human time. If measuring administrator effort, use the [controlled-task approach](../../../documents/04-product-vision.md#51-primary-success-criterion-dec-08) and record participant, task allocation, completion and corrections in de-identified form.
5. Run controlled failure cases with disabled or unavailable AI and invalid output. Verify reporting and manual triage still work, the independent critical check remains visible and later suggestions preserve human decisions. For injection cases, verify the reported fault is handled within the classification schema. For each cross-building pair, submit both occurrences under their own synthetic accounts, verify separate results and confirm that each administrator's view is scoped to their building. Record only sanitised responses, event IDs, labels and timings.
6. Report results, denominators, examples of errors, reproducibility instructions, limitations and a keep/revise recommendation in [US-15-02](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/111). Keep the original run inputs and versioned settings with the report.

### Proposed gates to agree before running

Use the [AI assessment's provisional targets](../../../documents/06-responsible-ai-assessment.md#4-provisional-criteria) for the initial comparison. Record category and urgency accuracy and macro-F1 separately against 85% and 0.80. Validate at least 95% of model responses against the output schema. Expect zero false negatives in the reviewed critical subset before demonstration, authorised manual continuity in each failure scenario, and building isolation for each cross-building pair. Limit provider attempts per delivery to two at 10 seconds each and use the verified zero-EUR budget. Record the actual figures and uncertainty even when a gate is missed. Model runs, acceptance of these gates and independent label review are pending.
