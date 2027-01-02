"""Run US-15 triage evaluation and emit a machine-readable report."""

import argparse
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
from math import isfinite
import os
from pathlib import Path
import platform
import re
import subprocess
from time import perf_counter
import unicodedata
from uuid import NAMESPACE_URL, uuid5

from evaluation.metrics import classification_metrics, critical_metrics, latency, provider_metrics
from triage.gemini import configured_provider
from triage.model import TriageRequest
from triage.provider import (
    ATTEMPT_TIMEOUT_SECONDS, CATEGORIES, MAX_ATTEMPTS, OUTPUT_SCHEMA_VERSION, PROMPT_VERSION,
    URGENCIES, AiProvider, FailureCode, ProviderAttempt, classify_with_provider,
)
from triage.rules import RULES_VERSION, classify_with_rules


ROOT = Path(__file__).resolve().parent
DEVELOPMENT_SPLITS = {
    ROOT / "v1/development.jsonl": "v1-development",
    ROOT / "archived-v2.jsonl": "v2-archive",
}
PUBLIC_SPLITS = (*DEVELOPMENT_SPLITS, ROOT / "v1/held-out.jsonl")
CASE_ID = re.compile(r"[A-Za-z0-9_.:-]{1,64}")
ATTEMPT_RESULTS = {"ok", *(code.value for code in FailureCode)}


@dataclass(frozen=True)
class Prediction:
    category: str
    urgency: str


@dataclass(frozen=True)
class Observation:
    prediction: Prediction | None
    elapsed_ms: float
    outcome: str
    needs_review: bool | None = None


def read_jsonl(path: Path) -> dict:
    records = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        record = json.loads(line)
        case_id = record["id"]
        if not CASE_ID.fullmatch(case_id) or case_id in records:
            raise ValueError("Invalid or duplicate case ID")
        records[case_id] = record
    if not records:
        raise ValueError("Empty JSONL file")
    return records


def labels(data: dict | None) -> Prediction | None:
    if data is None:
        return None
    category, urgency = data["category"], data["urgency"]
    if category not in CATEGORIES or urgency not in URGENCIES:
        raise ValueError("Unknown category or urgency")
    return Prediction(category, urgency)


def request_for(case: dict) -> TriageRequest:
    source = case["input"]
    if "\ufffd" in source["text"]:
        raise ValueError(f"Invalid text encoding in {case['id']}")
    issue = uuid5(NAMESPACE_URL, f"bmc-us15-evaluation:{case['id']}")
    return TriageRequest(issue, issue, 1, case["id"], source["areaKind"], source["text"])


def normalised_report(case: dict) -> str:
    text = unicodedata.normalize("NFKD", case["input"]["text"].casefold())
    return " ".join(re.findall(r"\w+", "".join(c for c in text if not unicodedata.combining(c))))


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def git(*args: str) -> str:
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()


def validate_final(cases: dict, dataset: Path, protocol: dict, revision: str) -> None:
    if len(cases) != 60 or protocol["dataset_sha256"] != digest(dataset):
        raise ValueError("The final dataset must match the pinned private split of 60 cases")
    public = {key: case for path in PUBLIC_SPLITS for key, case in read_jsonl(path).items()}
    public_reports = {normalised_report(case) for case in public.values()}
    if cases.keys() & public.keys() or any(normalised_report(case) in public_reports for case in cases.values()):
        raise ValueError("The final split overlaps with repository fixtures")
    if protocol["code_commit"] != revision or git("status", "--porcelain", "--untracked-files=no"):
        raise ValueError("Use the pinned code commit with no tracked changes for the final run")
    reviewers = protocol["critical_label_reviewers"]
    if len(reviewers) < 2 or len(set(reviewers)) != len(reviewers) or not all(reviewers):
        raise ValueError("Record two independent critical-label reviewers in the protocol")
    for key in ("dataset_version", "dataset_author", "label_review_ref", "approval_ref", "pricing_date", "environment"):
        if not protocol[key].strip():
            raise ValueError(f"The final protocol requires {key}")


def number(value: object) -> float:
    if type(value) not in (int, float) or not isfinite(value) or value < 0:
        raise ValueError("Expected a finite nonnegative measurement")
    return value


def token_count(value: object) -> int | None:
    if value is not None and (type(value) is not int or value < 0):
        raise ValueError("Expected a nonnegative token count or null")
    return value


def recorded_attempt(data: dict) -> ProviderAttempt:
    value = data["cost_eur"]
    cost = Decimal(str(value)) if value is not None else None
    if cost is not None and (not cost.is_finite() or cost < 0):
        raise ValueError("Invalid provider cost")
    if data["result"] not in ATTEMPT_RESULTS:
        raise ValueError("Unknown provider attempt result")
    return ProviderAttempt(
        number(data["latency_ms"]), data["result"], token_count(data["input_tokens"]),
        token_count(data["output_tokens"]), cost,
    )


def mode_metrics(cases: dict, observations: Sequence[Observation]) -> dict:
    predictions = [row.prediction for row in observations]
    expected = [labels(row["expected"]) for row in cases.values()]
    return {
        "category": classification_metrics(CATEGORIES, [row.category for row in expected], [p.category if p else None for p in predictions]),
        "urgency": classification_metrics(URGENCIES, [row.urgency for row in expected], [p.urgency if p else None for p in predictions]),
        "critical_urgency": critical_metrics([row.urgency == "critical" for row in expected], [bool(p and p.urgency == "critical") for p in predictions]),
        "outcomes": dict(Counter(row.outcome for row in observations)),
        "needs_review": sum(row.needs_review is True for row in observations),
        "reference_needs_review": sum(case["expected"]["needsReview"] for case in cases.values()),
        "latency": latency([row.elapsed_ms for row in observations]),
        "errors": [
            {"id": case_id, "expected": vars(reference), "predicted": vars(prediction) if prediction else None, "outcome": row.outcome}
            for case_id, reference, prediction, row in zip(cases, expected, predictions, observations, strict=True)
            if reference != prediction
        ],
    }


def automatic_modes(cases: dict, provider: AiProvider | None) -> tuple[dict, list[str]]:
    rules, ai, deliveries = [], [], []
    versions = set()
    for case in cases.values():
        request = request_for(case)
        started = perf_counter()
        rule = classify_with_rules(request.text)
        rules.append(Observation(
            labels(vars(rule)) if rule else None, (perf_counter() - started) * 1000,
            "rules" if rule else "abstained", rule.needs_review if rule else None,
        ))
        if provider is not None:
            attempts = []
            started = perf_counter()
            result = classify_with_provider(request, provider, observe_attempt=attempts.append)
            elapsed = (perf_counter() - started) * 1000
            suggestion = result.suggestion
            ai.append(Observation(
                labels(vars(suggestion)) if suggestion else None, elapsed, result.failure_code or "ai",
                suggestion.needs_review if suggestion else None,
            ))
            versions.add(result.model_version)
            deliveries.append(attempts)
    modes = {"rules": mode_metrics(cases, rules)}
    if provider is not None:
        modes["ai"] = mode_metrics(cases, ai) | {"provider": provider_metrics(deliveries, len(cases))}
    return modes, sorted(versions)


def workflow_metrics(cases: dict, evidence: dict) -> dict:
    initial, final, alerts, deliveries = [], [], [], []
    for case_id in cases:
        record = evidence[case_id]
        alert = record["critical_alert"]
        if type(alert) is not bool:
            raise ValueError("A full-workflow record needs the observed critical alert")
        alerts.append(alert)
        before, decision = labels(record["suggestion"]), labels(record["decision"])
        origin = record["suggestion_origin"]
        if (before is None and origin is not None) or (before is not None and origin not in {"rules", "fallback", "ai"}):
            raise ValueError("The recorded suggestion and origin must agree")
        needs_review = record["suggestion"]["needsReview"] if before is not None else None
        if before is not None and type(needs_review) is not bool:
            raise ValueError("The recorded suggestion needs a boolean review flag")
        suggestion_ms, decision_ms = number(record["suggestion_ms"]), number(record["decision_ms"])
        decision_outcome = "no_decision"
        if decision is not None:
            decision_outcome = "manual" if before is None else "confirmed" if before == decision else "corrected"
        initial.append(Observation(before, suggestion_ms, origin or "no_suggestion", needs_review))
        final.append(Observation(decision, decision_ms, decision_outcome))
        deliveries.extend([recorded_attempt(a) for a in delivery] for delivery in record["provider_deliveries"])
    return {
        "initial": mode_metrics(cases, initial),
        "final": mode_metrics(cases, final),
        "issue_critical_alert": critical_metrics([case["expected"]["criticalSignal"] for case in cases.values()], alerts),
        "provider": provider_metrics(deliveries, len(cases)),
    }


def gate_results(modes: dict, protocol: dict) -> dict:
    targets = protocol["targets"]
    scored = {"rules": modes["rules"], "ai": modes["ai"], "workflow_final": modes["workflow"]["final"]}
    quality = {
        mode: {
            label: {
                metric: result[label][metric] is not None and result[label][metric] >= targets[metric]
                for metric in ("accuracy", "macro_f1")
            }
            for label in ("category", "urgency")
        }
        for mode, result in scored.items()
    }
    ai, workflow = modes["ai"]["provider"], modes["workflow"]["provider"]
    rates = [provider["validated_response_rate"] for provider in (ai, workflow)]
    known_cost = sum(Decimal(provider["cost_eur_known"]) for provider in (ai, workflow))
    within_budget = known_cost == 0
    if within_budget and (ai["cost_missing_calls"] or workflow["cost_missing_calls"]):
        within_budget = None
    return {
        "quality": quality,
        "validated_response_rate": all(rate is not None and rate >= targets["validated_response_rate"] for rate in rates),
        "critical_misses": {
            mode: result["critical_urgency"]["false_negatives"] <= targets["critical_misses"]
            for mode, result in scored.items()
        } | {"issue_alert": modes["workflow"]["issue_critical_alert"]["false_negatives"] <= targets["critical_misses"]},
        "provider_p95": {
            mode: provider["attempt_latency"]["p95_ms"] is not None and provider["attempt_latency"]["p95_ms"] <= targets["provider_p95_ms"]
            for mode, provider in (("ai", ai), ("workflow", workflow))
        },
        "cost_eur": {
            "known_total": str(known_cost),
            "within_budget": within_budget,
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=PUBLIC_SPLITS[0])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--protocol", type=Path, help="Approved final protocol JSON")
    parser.add_argument("--workflow", type=Path, help="One observed workflow record per case (JSONL)")
    parser.add_argument("--gemini", action="store_true", help="Call the verified Free-tier model")
    args = parser.parse_args()
    try:
        if args.output.exists():
            raise ValueError("Choose a new report path")
        cases = read_jsonl(args.dataset)
        for case in cases.values():
            request_for(case)
            expected = case["expected"]
            if labels(expected) is None or any(type(expected[key]) is not bool for key in ("criticalSignal", "needsReview")):
                raise ValueError("Each case needs reference labels and boolean review and alert flags")
        revision = git("rev-parse", "HEAD")
        protocol = json.loads(args.protocol.read_text(encoding="utf-8")) if args.protocol else None
        development_version = DEVELOPMENT_SPLITS.get(args.dataset.resolve())
        evidence = read_jsonl(args.workflow) if args.workflow else None
        if evidence is not None and cases.keys() != evidence.keys():
            raise ValueError("Workflow evidence must contain exactly the same case IDs")
        workflow = workflow_metrics(cases, evidence) if evidence is not None else None
        provider = configured_provider(os.environ) if args.gemini else None
        if args.gemini and provider is None:
            raise ValueError("Gemini requires a verified Free-tier account and model")
        if protocol is not None:
            validate_final(cases, args.dataset, protocol, revision)
            if workflow is None or not workflow["provider"]["provider_calls"] or provider is None or provider.model_version != protocol["model"]:
                raise ValueError("The final run requires observed workflow calls and the pinned Gemini model")
            for metric in ("accuracy", "macro_f1", "validated_response_rate"):
                if number(protocol["targets"][metric]) > 1:
                    raise ValueError("Rate targets must be fractions between 0 and 1")
            number(protocol["targets"]["critical_misses"])
            number(protocol["targets"]["provider_p95_ms"])
        elif development_version is None:
            raise ValueError("Use a development split for dry runs and a pinned protocol for the final split")
        modes, model_versions = automatic_modes(cases, provider)
        if workflow is not None:
            modes["workflow"] = workflow
        report = {
            "scope": "final" if protocol else "development",
            "cases": len(cases),
            "dataset_version": protocol["dataset_version"] if protocol else development_version,
            "dataset_sha256": digest(args.dataset),
            "code_commit": revision,
            "platform": platform.platform(),
            "python": platform.python_version(),
            "workflow_environment": protocol["environment"] if protocol else None,
            "pricing_date": protocol["pricing_date"] if protocol else None,
            "rules_version": RULES_VERSION,
            "prompt_version": PROMPT_VERSION,
            "schema_version": OUTPUT_SCHEMA_VERSION,
            "configured_model": provider.model_version if provider else None,
            "observed_model_versions": model_versions,
            "max_attempts": MAX_ATTEMPTS,
            "timeout_seconds_per_attempt": ATTEMPT_TIMEOUT_SECONDS,
            "protocol_sha256": digest(args.protocol) if args.protocol else None,
            "workflow_sha256": digest(args.workflow) if args.workflow else None,
            "modes": modes,
            "targets": protocol["targets"] if protocol else None,
            "gates": gate_results(modes, protocol) if protocol else None,
        }
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            json.dump(report, output, ensure_ascii=False, indent=2, allow_nan=False)
            output.write("\n")
    except (OSError, ValueError, TypeError, KeyError, InvalidOperation, subprocess.CalledProcessError) as error:
        parser.exit(2, f"Evaluation stopped: {error}\n")


if __name__ == "__main__":
    main()
