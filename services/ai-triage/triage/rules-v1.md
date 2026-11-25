# rules-v1 category and urgency baseline

Local classification for [US-14-01 #95](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/95).

`triage.rules.classify_with_rules(text)` suggests a category and urgency from European Portuguese text. It folds case and accents, recognises a small vocabulary with some common misspellings and ignores matched phrases within simple negations. A single supported category is required. An unclear or conflicting category returns `None` so the issue can remain available for manual triage. For a recognised category, the strongest positive urgency cue wins. Without a specific urgency cue, propose normal priority. Critical indications and recognised uncertainty request additional review. Explanations use fixed text.

Omit `provider_failure` for a rules-only run with `origin = rules`. Once provider attempts end with an error, call the same function with the failure code to get `origin = fallback`. The returned suggestion includes `rules_version`, rationale and the original failure code when present. `None` means there is no rules-based suggestion to record. Every suggestion still needs administrator confirmation.

These rules use simple text cues. Language variation, implied negation or multiple problems may require manual triage. They provide a category and urgency suggestion. The independent `critical-alerts-v1` check is owned by Issue under [#96](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/96).

The classifier is deterministic and has no storage or publication side effects. Worker integration, event delivery, retry/ack handling and persistence of rule results depend on [messaging #78](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/78), the [provider worker #93](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/93) and the [Issue consumer #108](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/108). Run `python -m pytest` from `services/ai-triage` with `requirements-dev.txt` installed. The checked-in test cases are synthetic development examples.
