"""Evaluation metrics with abstentions and failed cases in the denominator."""

from collections import Counter
from decimal import Decimal
from math import ceil

from triage.provider import ProviderAttempt


def ratio(numerator: int | float, denominator: int | float) -> float | None:
    return numerator / denominator if denominator else None


def classification_metrics(
    labels: tuple[str, ...], expected: list[str], predicted: list[str | None],
) -> dict:
    if len(expected) != len(predicted):
        raise ValueError("Every case requires an outcome, even an abstention")
    columns = (*labels, "no_prediction")
    matrix = {label: dict.fromkeys(columns, 0) for label in labels}
    for actual, prediction in zip(expected, predicted, strict=True):
        matrix[actual][prediction if prediction is not None else "no_prediction"] += 1
    by_class = {}
    for label in labels:
        correct = matrix[label][label]
        support = sum(matrix[label].values())
        predicted_count = sum(row[label] for row in matrix.values())
        by_class[label] = {
            "support": support,
            "precision": ratio(correct, predicted_count),
            "recall": ratio(correct, support),
            "f1": ratio(2 * correct, support + predicted_count),
        }
    f1_scores = [row["f1"] for row in by_class.values() if row["f1"] is not None]
    return {
        "cases": len(expected),
        "accuracy": ratio(sum(matrix[label][label] for label in labels), len(expected)),
        "macro_f1": ratio(sum(f1_scores), len(f1_scores)),
        "by_class": by_class,
        "confusion_matrix": matrix,
    }


def critical_metrics(expected: list[bool], predicted: list[bool]) -> dict:
    pairs = Counter(zip(expected, predicted, strict=True))
    true_positives = pairs[True, True]
    false_negatives = pairs[True, False]
    return {
        "positives": sum(expected),
        "negatives": len(expected) - sum(expected),
        "false_positives": pairs[False, True],
        "false_negatives": false_negatives,
        "recall": ratio(true_positives, true_positives + false_negatives),
    }


def latency(samples: list[float]) -> dict:
    ordered = sorted(samples)
    return {
        "samples": len(ordered),
        "p50_ms": ordered[ceil(len(ordered) * 0.50) - 1] if ordered else None,
        "p95_ms": ordered[ceil(len(ordered) * 0.95) - 1] if ordered else None,
    }


def provider_metrics(deliveries: list[list[ProviderAttempt]], case_count: int) -> dict:
    attempts = [attempt for delivery in deliveries for attempt in delivery]
    outcomes = Counter(attempt.result for attempt in attempts)
    known_cost = sum((a.cost_eur for a in attempts if a.cost_eur is not None), Decimal(0))
    missing_cost = sum(a.cost_eur is None for a in attempts)
    return {
        "provider_calls": len(attempts),
        "retries": sum(max(0, len(delivery) - 1) for delivery in deliveries),
        "attempt_outcomes": dict(outcomes),
        "attempt_latency": latency([attempt.latency_ms for attempt in attempts]),
        "validated_response_rate": ratio(outcomes["ok"], outcomes["ok"] + outcomes["invalid_output"]),
        "input_tokens_known": sum(a.input_tokens or 0 for a in attempts),
        "input_tokens_missing_calls": sum(a.input_tokens is None for a in attempts),
        "output_tokens_known": sum(a.output_tokens or 0 for a in attempts),
        "output_tokens_missing_calls": sum(a.output_tokens is None for a in attempts),
        "cost_eur_known": str(known_cost),
        "cost_missing_calls": missing_cost,
        "cost_eur_total": None if missing_cost else str(known_cost),
        "cost_eur_per_case": str(known_cost / case_count) if case_count and not missing_cost else None,
    }
