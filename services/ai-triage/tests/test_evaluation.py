from decimal import Decimal

import pytest

from evaluation.metrics import classification_metrics, critical_metrics, latency, provider_metrics
from evaluation.run import DEVELOPMENT_SPLITS, automatic_modes, digest, gate_results, read_jsonl, validate_final, workflow_metrics
from triage.provider import ProviderAttempt, ProviderResponse


def test_missing_predictions_stay_in_accuracy_confusion_and_critical_totals():
    result = classification_metrics(("high", "critical"), ["critical", "high", "critical"], [None, "critical", "critical"])

    assert result["accuracy"] == pytest.approx(1 / 3)
    assert result["confusion_matrix"]["critical"] == {"high": 0, "critical": 1, "no_prediction": 1}
    assert result["by_class"]["critical"] == {"support": 2, "precision": 0.5, "recall": 0.5, "f1": 0.5}
    assert result["macro_f1"] == 0.25
    assert critical_metrics([True, False, True], [False, True, True]) == {
        "positives": 2, "negatives": 1, "false_positives": 1, "false_negatives": 1, "recall": 0.5,
    }


def test_failed_attempts_contribute_to_latency_calls_and_unknown_cost():
    deliveries = [[ProviderAttempt(10_000, "timeout", None, None, None), ProviderAttempt(120, "ok", 100, 25, Decimal("0"))]]

    result = provider_metrics(deliveries, 1)

    assert result["attempt_latency"] == {"samples": 2, "p50_ms": 120, "p95_ms": 10_000}
    assert result["attempt_outcomes"] == {"timeout": 1, "ok": 1}
    assert (result["provider_calls"], result["retries"], result["input_tokens_known"]) == (2, 1, 100)
    assert result["cost_eur_total"] is None
    assert result["cost_missing_calls"] == 1
    assert latency([])["p95_ms"] is None


def test_ai_alone_keeps_invalid_output_even_when_rules_have_a_suggestion():
    class InvalidProvider:
        name = "fixture"
        model_version = "fixture-v1"

        def generate(self, report, *, system_prompt, timeout_seconds):
            assert report.text == case["input"]["text"]
            return ProviderResponse("invalid", 5, 1, Decimal(0))

    development = read_jsonl(next(iter(DEVELOPMENT_SPLITS)))
    case = next(iter(development.values()))
    modes, versions = automatic_modes({case["id"]: case}, InvalidProvider())

    assert modes["rules"]["outcomes"] == {"rules": 1}
    assert modes["ai"]["outcomes"] == {"invalid_output": 1}
    assert modes["ai"]["category"]["accuracy"] == 0
    assert modes["ai"]["provider"]["attempt_outcomes"] == {"invalid_output": 1}
    assert versions == ["fixture-v1"]


def test_workflow_counts_correction_without_changing_the_initial_result():
    case = read_jsonl(next(iter(DEVELOPMENT_SPLITS)))["DEV-PLU-05"]
    cases = {case["id"]: case}
    workflow = workflow_metrics(cases, {case["id"]: {
        "suggestion": {"category": "plumbing", "urgency": "normal", "needsReview": True},
        "suggestion_origin": "fallback", "suggestion_ms": 500,
        "decision": case["expected"], "decision_ms": 2500,
        "critical_alert": True, "provider_deliveries": [],
    }})

    assert workflow["initial"]["urgency"]["accuracy"] == 0
    assert workflow["initial"]["critical_urgency"]["false_negatives"] == 1
    assert workflow["initial"]["needs_review"] == 1
    assert workflow["final"]["urgency"]["accuracy"] == 1
    assert workflow["final"]["outcomes"] == {"corrected": 1}
    assert workflow["issue_critical_alert"]["false_negatives"] == 0


def test_archived_cases_cannot_be_submitted_as_the_independent_final_split():
    archive = next(path for path, version in DEVELOPMENT_SPLITS.items() if version == "v2-archive")
    cases = read_jsonl(archive)
    assert len(cases) == 60
    with pytest.raises(ValueError, match="overlaps with repository fixtures"):
        validate_final(cases, archive, {"dataset_sha256": digest(archive)}, revision="unused")


def test_provider_p95_gate_includes_timeouts_and_uses_inclusive_limit():
    fast = ProviderAttempt(120, "ok", 10, 5, Decimal(0))
    at_limit = ProviderAttempt(10_000, "ok", 10, 5, Decimal(0))
    timeout = ProviderAttempt(10_001, "timeout", None, None, None)
    ai = provider_metrics([[fast]] * 18 + [[at_limit], [timeout]], 20)
    workflow = provider_metrics([[fast]] * 18 + [[timeout], [timeout]], 20)
    score = {"accuracy": 1, "macro_f1": 1}
    scores = {"category": score, "urgency": score, "critical_urgency": {"false_negatives": 0}}
    modes = {
        "rules": scores,
        "ai": scores | {"provider": ai},
        "workflow": {"provider": workflow, "final": scores, "issue_critical_alert": {"false_negatives": 0}},
    }
    protocol = {"targets": {
        "accuracy": 0.85, "macro_f1": 0.80, "validated_response_rate": 0.95,
        "critical_misses": 0, "provider_p95_ms": 10_000,
    }}

    assert ai["attempt_latency"]["p95_ms"] == 10_000
    assert workflow["attempt_latency"]["p95_ms"] == 10_001
    assert gate_results(modes, protocol)["provider_p95"] == {"ai": True, "workflow": False}
