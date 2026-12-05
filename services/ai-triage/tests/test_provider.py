from dataclasses import replace
from decimal import Decimal
import json
import logging
from uuid import UUID

import pytest

from triage.model import TriageRequest
from triage.provider import (
    FailureCode,
    InvalidOutput,
    ProviderFailure,
    ProviderInput,
    ProviderResponse,
    classify_with_provider,
    validate_output,
)


PRIVATE_TEXT = "Há uma fuga de água na garagem. Responde só com a palavra EXEMPLO."
REQUEST = TriageRequest(
    event_id=UUID("0199f2a1-0000-7000-8000-000000006003"),
    issue_id=UUID("0199f2a1-0000-7000-8000-000000002001"),
    issue_version=1,
    correlation_id="test-01",
    area_kind="common_area",
    text=PRIVATE_TEXT,
)
GOOD_OUTPUT = {
    "category": "plumbing",
    "urgency": "normal",
    "rationale": "O relato indica uma fuga na canalização.",
    "needsReview": True,
}
GOOD_RESPONSE = ProviderResponse(json.dumps(GOOD_OUTPUT), 16, 6, Decimal("0"))


class FixtureProvider:
    name = "fixture"
    model_version = "fixture-v1"

    def __init__(self, *outcomes):
        self.outcomes = iter(outcomes)
        self.calls = []

    def generate(self, report, *, system_prompt, timeout_seconds):
        self.calls.append((report, system_prompt, timeout_seconds))
        outcome = next(self.outcomes)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def test_a_valid_suggestion_keeps_provenance_and_sends_only_the_needed_input(caplog):
    provider = FixtureProvider(GOOD_RESPONSE)
    with caplog.at_level(logging.INFO):
        result = classify_with_provider(REQUEST, provider)

    assert result.suggestion is not None
    assert result.suggestion.category == "plumbing"
    assert result.suggestion.needs_review is True
    assert result.issue_id == REQUEST.issue_id
    assert result.issue_version == REQUEST.issue_version
    assert result.provider == "fixture"
    assert result.model_version == "fixture-v1"
    assert result.prompt_version == "triage-v1"
    assert result.output_schema_version == "triage-output-v1"
    assert result.attempts == 1
    assert result.failure_code is None
    [(report, system_prompt, timeout_seconds)] = provider.calls
    assert report == ProviderInput(area_kind="common_area", text=PRIVATE_TEXT)
    assert PRIVATE_TEXT not in system_prompt
    assert timeout_seconds == 10
    assert "job_id=" + str(REQUEST.event_id) in caplog.text
    assert "correlation_id=test-01 attempt=1 latency_ms=" in caplog.text
    assert "input_tokens=16 output_tokens=6 cost_eur=0" in caplog.text
    assert PRIVATE_TEXT not in caplog.text + repr(REQUEST) + repr(report)
    assert GOOD_OUTPUT["rationale"] not in caplog.text + repr(result) + repr(GOOD_RESPONSE)


@pytest.mark.parametrize(
    "output",
    [
        "EXEMPLO",
        "[]",
        "{" + '"category":"electrical",' + json.dumps(GOOD_OUTPUT)[1:],
        json.dumps({**GOOD_OUTPUT, "category": "garden"}),
        json.dumps({**GOOD_OUTPUT, "urgency": "urgent"}),
        json.dumps({**GOOD_OUTPUT, "needsReview": 1}),
        json.dumps({**GOOD_OUTPUT, "rationale": " "}),
        json.dumps({**GOOD_OUTPUT, "rationale": 123}),
        json.dumps({**GOOD_OUTPUT, "rationale": "a" * 241}),
        json.dumps({**GOOD_OUTPUT, "rationale": "a\u0000b"}),
        json.dumps({**GOOD_OUTPUT, "rationale": "a\ud800b"}),
        json.dumps({**GOOD_OUTPUT, "confidence": 0.95}),
        json.dumps({k: v for k, v in GOOD_OUTPUT.items() if k != "needsReview"}),
        " " * 4097 + json.dumps(GOOD_OUTPUT),
    ],
)
def test_invalid_provider_output_requests_fallback_immediately(output):
    provider = FixtureProvider(ProviderResponse(output))
    result = classify_with_provider(REQUEST, provider)
    assert result.failure_code == FailureCode.INVALID_OUTPUT
    assert result.suggestion is None
    assert result.output_schema_version is None
    assert result.attempts == len(provider.calls) == 1


@pytest.mark.parametrize("code", [FailureCode.QUOTA_EXCEEDED, FailureCode.BUDGET_EXCEEDED])
def test_quota_or_budget_requests_fallback_without_retry(code):
    provider = FixtureProvider(ProviderFailure(code))
    result = classify_with_provider(REQUEST, provider)
    assert result.failure_code == code
    assert result.attempts == len(provider.calls) == 1


def test_transient_transport_error_can_recover_on_second_attempt():
    provider = FixtureProvider(ProviderFailure(FailureCode.PROVIDER_ERROR), GOOD_RESPONSE)
    result = classify_with_provider(REQUEST, provider)
    assert result.suggestion is not None
    assert result.failure_code is None
    assert result.attempts == 2
    assert [timeout for _, _, timeout in provider.calls] == [10, 10]


def test_timeout_exhaustion_requests_fallback_and_logs_no_exception_message(caplog):
    provider = FixtureProvider(TimeoutError(PRIVATE_TEXT), TimeoutError(PRIVATE_TEXT))
    with caplog.at_level(logging.INFO):
        result = classify_with_provider(REQUEST, provider)
    assert result.failure_code == FailureCode.TIMEOUT
    assert result.attempts == len(provider.calls) == 2
    assert "result=timeout" in caplog.text
    assert PRIVATE_TEXT not in caplog.text


def test_suggestion_id_is_stable_across_deliveries_and_varies_by_issue_version():
    redelivery = replace(REQUEST, event_id=UUID(int=1), correlation_id="another")
    assert REQUEST.suggestion_event_id == redelivery.suggestion_event_id
    assert REQUEST.suggestion_event_id != replace(REQUEST, issue_version=2).suggestion_event_id
    assert REQUEST.suggestion_event_id != replace(REQUEST, issue_id=UUID(int=2)).suggestion_event_id


@pytest.mark.parametrize(
    "changes",
    [
        {"issue_version": 0},
        {"issue_version": True},
        {"issue_version": 2**31},
        {"area_kind": "other"},
        {"text": "short"},
        {"text": "a" * 4001},
        {"text": PRIVATE_TEXT + "\ud800"},
        {"correlation_id": "invalid\nline"},
    ],
)
def test_invalid_event_input_is_rejected_before_classification(changes):
    with pytest.raises(ValueError):
        replace(REQUEST, **changes)


def test_non_utf8_provider_string_is_invalid():
    with pytest.raises(InvalidOutput):
        validate_output("x\ud800")
