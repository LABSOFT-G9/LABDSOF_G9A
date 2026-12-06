# rules-v1 category and urgency baseline

Local classification for [US-14-01 #95](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/95).

`triage.rules.classify_with_rules(text)` suggests a category and urgency from European Portuguese text. It folds case and accents, recognises a small vocabulary with some common misspellings and ignores matched phrases within simple negations. A single supported category is required. An unclear or conflicting category returns `None` so the issue can remain available for manual triage. For a recognised category, the strongest positive urgency cue wins. Without a specific urgency cue, propose normal priority. Critical indications and recognised uncertainty request additional review. Explanations use fixed text.

Category negation permits intervening articles and `há`. A report such as `não funciona o elevador` still names a lift fault. Phrases such as `sem luz` and `não há eletricidade` describe electrical outages. Urgency checks retain a four-word negation window for phrases such as `não vimos fumo`.

Omit `provider_failure` for a rules-only run with `origin = rules`. Once provider attempts end with an error, call the same function with the failure code to get `origin = fallback`. The returned suggestion includes `rules_version`, rationale and the original failure code when present. `None` means there is no rules-based suggestion to record. Every suggestion still needs administrator confirmation.

These rules use simple text cues. Language variation, implied negation or multiple problems may require manual triage. They provide a category and urgency suggestion. The independent `critical-alerts-v1` check is owned by Issue under [#96](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/96).

## RabbitMQ worker

Run `python generate_contracts.py`, then `python -m triage.consumer`, from `services/ai-triage`, or use that command with the same image that runs Gunicorn. Set `BMC_AMQP_URL` in the worker environment with the service's broker credentials. The broker deployment declares `ai-triage.requests` and its dead-letter queue, the exchange `bmc.events` and the bindings in the [shared contracts](../../../contracts/README.md). The worker uses those bindings without declaring them.

With rules only, a recognised report publishes a persistent `TriageSuggested` and a message left for manual review is acknowledged without publishing a suggestion. The request is acknowledged after a positive publisher confirm with no return. The worker rejects malformed requests without requeue and returns failed publications to the broker for retry. A repeated delivery uses the same suggestion ID for the same issue and request version. RabbitMQ delivery is at least once and Issue deduplicates by event ID.

Run `python -m pytest` from `services/ai-triage` with `requirements-dev.txt` installed. The checked-in tests use synthetic development examples. The rules-only worker, routing and dead-letter path can be verified against the [standalone broker from the stack spike](../../../documents/adr/en-02-01-spike/README.md). Start the consumer explicitly for this change. [#93](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/93) adds automatic Compose startup and invokes the fallback after provider errors. Issue-side storage belongs to [#108](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/108).
