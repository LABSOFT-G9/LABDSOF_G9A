# Rules overlap audit for public v1

Audit date 2026-12-05. Rules from [`main` at `c0714a5`](https://github.com/LABSOFT-G9/LABDSOF_G9A/blob/c0714a536047de4e5d84181bb231700d7653216f/services/ai-triage/triage/rules.py) have the same `rules.py` blob as `1e141ca` in #193. Input files are pinned at [dataset commit `447bcfd`](https://github.com/LABSOFT-G9/LABDSOF_G9A/commit/447bcfd9985a20c343bc10ce94cb987dbdea0198). This audit covers 81 category, urgency, negation-suffix and uncertainty alternatives plus 16 clause and literal controls.

## Method

Read `input.text` from both 60-case JSONL files. Apply `casefold`, Unicode NFKD and removal of combining marks, as in `classify_with_rules`. Extract every top-level alternative from the `_signals` arguments in `_CATEGORIES`, `_CRITICAL`, `_HIGH`, `_LOW`, `_NEGATED_AFTER` and `_UNCERTAIN`. Preserve nested groups and wrap each alternative in `\b(?:...)\b` as `_signals` does. Count distinct case IDs with a match in any clause and compare the sets of matched strings. Count the `_CLAUSE` branches and the literal `_NEGATION` and `_CATEGORY_NEGATION_FILLERS` entries separately in the full normalised text.

These are lexical matches. Counts include matching words in negated text and count both records in a cross-building pair when both match. They measure overlap rather than classifications or accuracy. An overlap alone establishes no authorship or causal provenance.

## Results and decision

- 10 signal alternatives matched one or more v1 held-out cases and no development case. Their case IDs are listed in the last column. The `rebou?co` pattern matched `reboco` in `DEV-STR-07` and `rebouco` in `EVAL-STR-03`. Only the latter spelling occurs in the held-out split.
- The six cues removed in `1e141ca` were the first findings. That rule change used the public held-out cases, and the remaining overlap is recorded below. This dataset PR leaves the merged rules intact. The formal #111 evaluation requires a fresh, private split authored independently after freezing the rules, prompt and thresholds.

| Group | Pattern or literal | Development cases | v1 held-out cases | Forms found only in v1 held-out | Case IDs when there are no development hits |
|---|---|---:|---:|---|---|
| `plumbing` | `torneiras?` | 1 | 1 | - |  |
| `plumbing` | `canos?` | 1 | 0 | - |  |
| `plumbing` | `tubos? de agua` | 0 | 0 | - |  |
| `plumbing` | `fugas? de agua` | 0 | 0 | - |  |
| `plumbing` | `canalizacao` | 0 | 0 | - |  |
| `plumbing` | `autoclismos?` | 0 | 1 | `autoclismo` | EVAL-PLU-06 |
| `plumbing` | `esgotos?` | 1 | 1 | - |  |
| `plumbing` | `ralos?` | 0 | 1 | `ralo` | EVAL-PLU-10 |
| `plumbing` | `rallus?` | 1 | 0 | - |  |
| `plumbing` | `caleiras?` | 0 | 1 | `caleira` | EVAL-PLU-03 |
| `plumbing` | `condutas? de agua` | 0 | 0 | - |  |
| `plumbing` | `sem agua` | 0 | 0 | - |  |
| `electrical` | `tomadas?` | 2 | 0 | - |  |
| `electrical` | `disjuntores?` | 0 | 0 | - |  |
| `electrical` | `disjuntor` | 1 | 0 | - |  |
| `electrical` | `interruptor(?:es)?` | 1 | 0 | - |  |
| `electrical` | `intorruptor` | 1 | 0 | - |  |
| `electrical` | `(?:sem\|nao ha) (?:luz\|eletricidade\|corrente)` | 1 | 0 | - |  |
| `electrical` | `iluminacao` | 1 | 1 | - |  |
| `electrical` | `luz(?:es)?` | 3 | 2 | - |  |
| `electrical` | `lampadas?` | 0 | 0 | - |  |
| `electrical` | `cabos? eletricos?` | 0 | 1 | `cabo eletrico` | EVAL-ELE-05 |
| `electrical` | `quadro eletrico` | 0 | 0 | - |  |
| `electrical` | `curto[ -]circuito` | 0 | 0 | - |  |
| `electrical` | `contador(?:es)? de eletricidade` | 0 | 0 | - |  |
| `electrical` | `choque eletrico` | 0 | 0 | - |  |
| `lift` | `elevador(?:es)?` | 7 | 4 | - |  |
| `lift` | `elevdor` | 1 | 0 | - |  |
| `lift` | `ascensor(?:es)?` | 0 | 2 | `ascensor` | EVAL-LIF-05, EVAL-LIF-08 |
| `lift` | `plataformas? elevatorias?` | 0 | 1 | `plataforma elevatoria` | EVAL-LIF-02 |
| `cleaning` | `lixo` | 1 | 1 | - |  |
| `cleaning` | `sujidade` | 1 | 1 | - |  |
| `cleaning` | `limpeza do chao` | 0 | 0 | - |  |
| `cleaning` | `piso sujo` | 0 | 0 | - |  |
| `cleaning` | `lama` | 0 | 1 | `lama` | EVAL-CLN-04 |
| `cleaning` | `restos de comida` | 1 | 0 | - |  |
| `cleaning` | `cacos de vidro` | 0 | 0 | - |  |
| `cleaning` | `chao escorregadio` | 0 | 0 | - |  |
| `cleaning` | `piso escorregadio` | 0 | 0 | - |  |
| `structural` | `fiss+[eu]ras?` | 2 | 0 | - |  |
| `structural` | `rachaduras?` | 1 | 0 | - |  |
| `structural` | `fendas?` | 1 | 0 | - |  |
| `structural` | `rebou?co` | 1 | 1 | `rebouco` |  |
| `structural` | `betao` | 1 | 0 | - |  |
| `structural` | `vigas?` | 0 | 1 | `viga` | EVAL-STR-04 |
| `other` | `chei(?:ro\|ra) a gas` | 0 | 0 | - |  |
| `other` | `botijas? de gas` | 0 | 0 | - |  |
| `other` | `fechaduras?` | 1 | 0 | - |  |
| `other` | `trincos?` | 1 | 0 | - |  |
| `other` | `cancela` | 1 | 0 | - |  |
| `other` | `estores?` | 1 | 0 | - |  |
| `other` | `portas? motorizadas?` | 0 | 1 | `porta motorizada` | EVAL-OTH-05 |
| `_CRITICAL` | `choque eletrico` | 0 | 0 | - |  |
| `_CRITICAL` | `chamas?` | 1 | 0 | - |  |
| `_CRITICAL` | `incendio` | 0 | 0 | - |  |
| `_CRITICAL` | `fumo` | 1 | 2 | - |  |
| `_CRITICAL` | `chei(?:ro\|ra) a gas` | 0 | 0 | - |  |
| `_CRITICAL` | `pessoas? (?:esta \|ficou \|continua )?pres[ao]s?` | 1 | 0 | - |  |
| `_CRITICAL` | `alguem pres[ao]` | 0 | 0 | - |  |
| `_CRITICAL` | `continua a cair` | 0 | 0 | - |  |
| `_CRITICAL` | `caiu para a rua` | 0 | 0 | - |  |
| `_HIGH` | `inundacao` | 1 | 0 | - |  |
| `_HIGH` | `sem agua` | 0 | 0 | - |  |
| `_HIGH` | `a alastrar` | 0 | 0 | - |  |
| `_HIGH` | `avaria geral` | 0 | 0 | - |  |
| `_HIGH` | `risco de queda` | 0 | 0 | - |  |
| `_HIGH` | `bloqueou a (?:entrada\|saida)` | 0 | 0 | - |  |
| `_HIGH` | `a fumegar` | 0 | 0 | - |  |
| `_HIGH` | `disjuntor desarma repetidamente` | 0 | 0 | - |  |
| `_LOW` | `pode esperar` | 1 | 2 | - |  |
| `_LOW` | `na proxima ronda` | 0 | 1 | `na proxima ronda` | EVAL-CLN-07 |
| `_LOW` | `manutencao preventiva` | 0 | 0 | - |  |
| `_LOW` | `reparacao estetica` | 0 | 0 | - |  |
| `_LOW` | `problema estetico` | 0 | 0 | - |  |
| `_NEGATED_AFTER` | `nao (?:se (?:ve\|sente)\|foi observado\|existe)` | 0 | 0 | - |  |
| `_NEGATED_AFTER` | `ausentes?` | 0 | 0 | - |  |
| `_NEGATED_AFTER` | `inexistentes?` | 0 | 0 | - |  |
| `_UNCERTAIN` | `talvez` | 0 | 0 | - |  |
| `_UNCERTAIN` | `nao sei` | 3 | 2 | - |  |
| `_UNCERTAIN` | `nao consegui perceber` | 0 | 0 | - |  |
| `_UNCERTAIN` | `possivelmente` | 0 | 0 | - |  |
| `_CLAUSE` | `[.!?;,:\n]+` | 60 | 60 | `:` |  |
| `_CLAUSE` | `\b(?:mas\|porem\|contudo\|entretanto)\b` | 2 | 3 | `entretanto` |  |
| `_NEGATION` | `nao` | 15 | 14 | - |  |
| `_NEGATION` | `nem` | 1 | 3 | - |  |
| `_NEGATION` | `nenhum` | 0 | 0 | - |  |
| `_NEGATION` | `nenhuma` | 0 | 1 | `nenhuma` | EVAL-PLU-02 |
| `_NEGATION` | `sem` | 2 | 2 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `a` | 44 | 46 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `as` | 6 | 2 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `ha` | 10 | 5 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `o` | 35 | 29 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `os` | 1 | 6 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `um` | 7 | 9 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `uma` | 11 | 13 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `umas` | 0 | 0 | - |  |
| `_CATEGORY_NEGATION_FILLERS` | `uns` | 0 | 0 | - |  |
