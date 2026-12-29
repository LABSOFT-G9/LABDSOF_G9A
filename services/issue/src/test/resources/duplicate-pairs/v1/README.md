# Duplicate pairs, v1

Synthetic pairs of reports for the rule set `duplicate-candidates-v1` (US-05), used by `DuplicateRulesTest`. Each line has two reports from the same building and area, and whether they describe the same fault. No real reports, people or addresses.

**Not independent evidence.** An AI agent (Claude) working for Ricardo wrote both the pairs and the rules. US-15 needs pairs from someone else, with labels checked by two people.

| File | Pairs | Use |
|---|---|---|
| `development.jsonl` | 40 (20 same, 20 different) | The rules were tuned on these. The last 20 (`first-check`) were the first check set |
| `check.jsonl` | 30 (15 same, 15 different) | Written before the last change to the rules, run once after it |

## Runs, in order

| Rules | Pairs | Right | Wrong | Missed | Precision | Recall |
|---|---|---|---|---|---|---|
| First version | development, 20 | 9 | 0 | 1 | 1.00 | 0.90 |
| First version | first check, 20 | 8 | 3 | 2 | 0.73 | 0.80 |
| Current | development, 40 | 18 | 0 | 2 | 1.00 | 0.90 |
| **Current** | **check, 30** | **10** | **4** | **5** | **0.71** | **0.67** |

US-05 asks for at least 0.80 on both. **The rules miss it.** They were not tuned again: more rounds against pairs from the same author would raise the number, not the evidence.

- **First check.** The three wrong suggestions counted one thing written in two words as two matches ("caixa do correio", "casa de banho", "storage room"). Those now count once, and `fan` and `ventilation` are one meaning.
- **Current check, wrong.** Two faults of one thing or place: `CHK2-17` (rain water by the ramp and a water tap by the ramp), `CHK2-21` (front door handle and glass), `CHK2-28` (bicycle on the stairs and stair light), `CHK2-29` (aerial and tile, both blown down).
- **Current check, missed.** Too few words in common: `CHK2-03` (oil on the floor), `CHK2-07` (no hot water, boiler), `CHK2-10` (loose handrail, English and Portuguese), `CHK2-12` (broken step), `CHK2-15` (lift noise, English and Portuguese).

`check.jsonl` has now been read, so it cannot judge the next version of the rules. A new version needs new pairs.
