# US-15-02 triage evaluation

Status as of 2026-12-29. Development runs, a local workflow rehearsal and a live Gemini run are recorded. Final acceptance awaits an independently prepared and reviewed test set, approved targets and an AI-enabled workflow run with observations from a human administrator. [US-15-02](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/111)

## Development run results

Run locally on Windows 11 with Python 3.12.10, `rules-v1` at Git blob `aa1d55f36e59e99ef15b1189f2bc5c7b86eab9fc`, and `v1/development.jsonl` with SHA-256 `1f61e0d436a3a8111b823867a8243f7d73fe8965f5ecc82023153bb1373f310e` in the checkout used for the run. The provider was disabled.

| Measure | Observed on the 60 development cases |
| --- | ---: |
| Category accuracy and macro F1 | 32/60 (53.3%) and 0.678 |
| Urgency accuracy and macro F1 | 20/60 (33.3%) and 0.216 |
| Cases with no rules suggestion | 28/60 |
| Missed critical urgencies and critical urgency false positives | 6/7 and 0/53 |
| Local rules latency (p50 / p95) | 0.043 / 0.062 ms |
| Provider calls and cost | 0 calls · EUR 0 |

For `DEV-STR-05`, the rules match the structural category and propose normal urgency where the reference is critical. `DEV-CLN-05` receives no suggestion and remains in the denominator for both labels. The six misses above refer to the urgency proposal in the Python rules. The independent Java critical check awaits measurement in the full workflow. The short processing times cover rules execution only. The development result supports retaining manual review when examining whether Gemini improves classification in the formal run.

## Reproduce the development run

From `services/ai-triage`, install `requirements-dev.txt` in a virtual environment and run:

```shell
python -m evaluation.run --output development-run.json
python -m pytest -q
```

The evaluator uses the production rules, provider adapter and output validator. The default run uses only local rules. It writes outcomes, matrices, per-class scores, critical misses and anonymised error examples indexed by synthetic case ID. Reports omit original text, model responses, human explanations and credentials. Use a new output path on each run and store formal artifacts in the team's private evaluation location.

## Archived v2 development test

Use the archived draft for a reproducible development run. The working targets for this test are category and urgency accuracy ≥85%, macro-F1 ≥0.80, schema validity ≥95%, zero critical misses and a €0 provider budget. The working threshold for provider-attempt p95 is 10,000 ms. It is an assumption for this test based on the NFR-03 timeout per attempt. Record provider-attempt timing separately from the time to finish a report, which can include a second attempt, queueing and human review. Formal team approval and the independent final set are pending. [NFR-03](../../../documents/requirements.md#non-functional-requirements--constraints)

```shell
python -m evaluation.run --dataset evaluation/archived-v2.jsonl --output archived-v2-run.json
```

Local run on Windows 11 with Python 3.12.10, on all 60 archived cases:

| Measure | Observed |
| --- | ---: |
| Rules category accuracy and macro F1 | 19/60 (31.7%) and 0.447 |
| Rules urgency accuracy and macro F1 | 11/60 (18.3%) and 0.161 |
| Cases with no rules suggestion | 40/60 |
| Missed critical urgencies in the rules suggestions | 6/7 |
| Local rules latency (p50 / p95) | 0.028 / 0.046 ms |

The provider-attempt gate test passes at 10,000 ms and fails at 10,001 ms. It includes timeouts in the percentile calculation. A separate local experiment with a simulated HTTP transport and a shortened 50 ms deadline produced a p50 of 15.4 ms and a p95 of 56.2 ms across 64 attempts, including four timeouts and four retries. See the later live run on private v3 for Gemini latency.

## Local workflow rehearsal on private v3

Run on 2026-12-29 with 60 new synthetic cases (10 per category) and the existing local Issue image `8401e7f59150`. The local worker was built from `7a54029` and ran with Gemini disabled. The baseline uses the same checkout. The dataset, review notes and case-level recordings remain private. The labels were checked by Codex in separate category and risk passes. The provisional targets above were used as working assumptions for this run. Independent team review and approval remain pending.

The recorded workflow used real local report submissions, RabbitMQ, Issue alerts and persisted decisions made through synthetic administrator accounts. A script chose each decision from the report and the visible suggestion, without receiving the reference labels. There were 38 manual triages, 14 confirmations and 8 corrections. Access to the other building's report returned HTTP 404 in both directions. The Issue alert state was checked before and after each decision.

| Measure | Observed |
| --- | ---: |
| Category accuracy of the rules suggestions | 22/60 (36.7%) |
| Urgency accuracy of the rules suggestions | 12/60 (20.0%) |
| Category accuracy after the scripted decisions | 55/60 (91.7%) |
| Urgency accuracy after the scripted decisions | 49/60 (81.7%) |
| Critical cases flagged by Issue | 4/7, with 0 false positives among 53 negatives |
| Time from local submission to stored scripted decision (p50 / p95) | 0.531 / 1.029 s |

The latency includes local HTTP calls and polling. It measures the scripted run with rules and carries no evidence of human effort or live Gemini performance. The offline provider fixture exercised timeout, retry, provider error and invalid output on the same inputs. Its canned responses are used for failure-path checks. The case-level output includes the confusion matrices, F1 scores and error examples.

Keep the administrator decision in the workflow. Review the three alert misses with independent labels. The following live run adds Gemini measurements on the same inputs.

## Live Gemini rehearsal on private v3

Run on 2026-12-29 with all 60 private v3 cases and the production Gemini adapter at `fb49e31`. The configured and reported model was `gemini-3.1-flash-lite`, with prompt `triage-v1` and schema `triage-output-v1`. The cases and preliminary reference labels match the workflow rehearsal above. The runner submitted only synthetic report text and area type. Spacing between calls was excluded from latency. [Google pricing, accessed 2026-12-29](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite)

| Measure | Observed | Working target |
| --- | ---: | ---: |
| Category accuracy and macro F1 | 56/60 (93.3%) and 0.934 | ≥85% and ≥0.80 |
| Urgency accuracy and macro F1 | 43/60 (71.7%) and 0.765 | ≥85% and ≥0.80 |
| Valid suggestions | 60/60 (100%) | ≥95% |
| Missed critical urgencies and critical urgency false positives | 0/7 and 1/53 | 0 misses |
| Provider latency per attempt (p50 / p95) | 0.986 / 3.359 s | p95 ≤10 s |

There were 62 calls. Two first attempts timed out and both retries returned valid suggestions. Both timeouts are included in the latency percentiles. Successful responses reported 10,556 input tokens and 3,826 output tokens through the adapter. Usage and cost metadata were absent for the two timed-out calls, so the evaluator recorded a known cost of EUR 0 under the Free-tier configuration and an unknown total. Project billing was not independently audited.

Gemini met the working targets for category, valid responses, critical misses and p95 on these cases. Urgency accuracy and macro F1 fell short of both working targets. Keep administrator confirmation and review urgency errors before final acceptance. The live test measured the AI-only mode. The local workflow above used the rules and scripted administrator decisions. The case-level output and confusion matrices are retained alongside the private dataset.

## Record the final run

Follow the [evaluation protocol](README.md#final-run-protocol-for-us-15-02). Freeze the code, rules, model and prompt. Record the team's approval of the targets, review of the critical labels and the verified Free-tier model, quota and pricing date before submitting the private cases. Review for closely reworded public examples as part of the freeze. The evaluator checks IDs and normalised exact text for overlap.

Record an external protocol JSON file with `dataset_version`, `dataset_sha256`, `dataset_author`, `code_commit`, `critical_label_reviewers` (at least two distinct names), `label_review_ref`, `approval_ref`, `pricing_date`, `environment`, `model`, and `targets`. The `targets` object contains numeric `accuracy`, `macro_f1`, `validated_response_rate`, `critical_misses` and `provider_p95_ms`. The cost cap is 0 EUR. Use the existing JSONL dataset shape and record the agreement and split provenance in the referenced evidence. An approved and unchanged checkout supplies the pinned `code_commit`.

Collect the full workflow on the **same 60 cases** using the deployed or local stack with synthetic accounts. The operator provides the resident with the input text and area, and the administrator with the report and any visible suggestion. Keep reference labels out of both views. Submit the report in the UI or with `POST /reports`. As the administrator, record the initial applied suggestion, origin and `criticalCheck` from the occurrence detail view or `GET /issues/{id}`. Have the administrator confirm or correct the triage, or classify it manually, and capture the resulting `triage` decision. Correlate provider attempt logs with each occurrence through the `X-Correlation-Id` header on the submission response. Capture submission-to-suggestion and submission-to-decision elapsed wall times separately, including queue and manual wait. Keep a row for failed or unclassified cases. For an absent suggestion or decision record the elapsed observation window and a null classification. [Issue API](../../issue/README.md#api)

The private workflow file is JSONL, one row per case. The following illustrates the shape using invented values:

```json
{"id":"PRIVATE-01","suggestion":{"category":"electrical","urgency":"normal","needsReview":true},"suggestion_origin":"fallback","suggestion_ms":10040,"decision":{"category":"electrical","urgency":"high"},"decision_ms":27100,"critical_alert":false,"provider_deliveries":[[{"latency_ms":10000,"result":"timeout","input_tokens":null,"output_tokens":null,"cost_eur":null},{"latency_ms":31,"result":"invalid_output","input_tokens":120,"output_tokens":11,"cost_eur":"0"}]]}
```

Keep attempts in order, grouped per delivery, and leave unknown measurements null. The worker logs contain provider attempt time, result, input/output token counts and the provider adapter's declared cost. Record the actual runtime model, environment and provider configuration for the workflow in the evidence. Save the verified Free-tier pricing evidence alongside the run. The adapter reports configured Free-tier cost and the evaluator preserves missing cost data.

Run the comparison from `services/ai-triage` using the pinned checkout and model. Configure the Gemini key through the local environment or an authorised secret store. The evaluator uses `BMC_GEMINI_MODEL`, `BMC_GEMINI_API_KEY` and `BMC_GEMINI_FREE_TIER_VERIFIED`.

```shell
python -m evaluation.run --gemini --dataset private.jsonl --protocol approved.json --workflow workflow.jsonl --output final-run.json
```

The report keeps model-only validation failures and abstentions in the denominator. The full workflow records initial and final results separately, including confirmations, corrections and manual decisions. Critical-urgency misses and the independent Issue alert have separate scores. Percentiles use nearest rank. Per-class metrics with undefined denominators are null. Unknown cost remains visible even if known cost is zero. Model-only timing measures the local provider path. Workflow timing includes the recorded wait.

### Controlled checks and final recommendation

Record observed pass/fail, environment and sanitised evidence references for disabled or unavailable AI, invalid provider output, preservation of a critical alert and a newer manual decision, and the agreed synthetic prompt-injection and building-isolation cases. Use the existing provider fixture tests to reproduce errors safely and record separately any end-to-end checks performed on the stack. For a missed case or an incorrect classification, record the case ID, expected/observed labels and observed consequence. Compare the final report with the targets, include any run failures or limitations and record whether to keep or revise the AI. Have Afonso review the run with the pinned inputs and original observations. Link the reviewed report from the AI assessment and EN-04.

The public v1 held-out cases informed revisions to the rules, so the development evidence describes local behaviour on familiar synthetic cases. The final recommendation is pending independent evidence. [Overlap audit](v1/rules-overlap-audit.md)
