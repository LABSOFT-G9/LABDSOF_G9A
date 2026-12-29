# Duplicate pairs, v1

Synthetic pairs of reports for the rule set `duplicate-candidates-v1` (US-05), used by `DuplicateRulesTest`. Two reports per line, from the same building and area, and whether they describe the same fault. No real reports, people or addresses.

Written by one agent for Ricardo, who also wrote the rules: **not independent evidence**. US-15 needs pairs from someone else, labelled by two people.

| File | Use |
|---|---|
| `development.jsonl` | The rules were tuned on these |
| `check.jsonl` | Not looked at while tuning; run once the rules were frozen |

## Results

| Run | Pairs | Right | Wrong | Missed | Precision | Recall |
|---|---|---|---|---|---|---|
| First rules, development | 20 | 9 | 0 | 1 | 1.00 | 0.90 |
| First rules, first run on check | 20 | 8 | 3 | 2 | 0.73 | 0.80 |

The first run on the check pairs **missed the 80% precision target**. All three wrong suggestions counted one thing written in two words as two matches ("caixa do correio", "casa de banho", "storage room").
