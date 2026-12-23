from datetime import UTC, datetime
import json

import pytest

from triage.events import InvalidEvent, read_request, suggestion_event
from triage.classification import with_provider
from triage.model import TriageSuggestion
from triage.provider import FailureCode
from test_provider import FixtureProvider, GOOD_RESPONSE, REQUEST


ROUTING_KEY = "issue.TriageRequested"
BUILDING_ID = "0199f2a0-0000-7000-8000-00000000b001"
ENVELOPE = {
    "specversion": "1.0",
    "id": str(REQUEST.event_id),
    "source": "issue",
    "type": "TriageRequested",
    "subject": str(REQUEST.issue_id),
    "time": "2026-11-25T09:00:00Z",
    "datacontenttype": "application/json",
    "schemaversion": 1,
    "aggregateversion": REQUEST.issue_version,
    "buildingid": BUILDING_ID,
    "correlationid": REQUEST.correlation_id,
    "data": {
        "issueId": str(REQUEST.issue_id),
        "issueVersion": REQUEST.issue_version,
        "buildingId": BUILDING_ID,
        "areaKind": REQUEST.area_kind,
        "text": REQUEST.text,
        "futureField": "Ignored by older consumers",
    },
}


def test_issue_event_to_provider_suggestion_envelope():
    delivery = read_request(ROUTING_KEY, json.dumps(ENVELOPE).encode())
    assert delivery.request == REQUEST
    result = with_provider(FixtureProvider(GOOD_RESPONSE))(delivery.request)
    assert result is not None
    wire = suggestion_event(delivery, result, occurred_at=datetime(2026, 11, 25, 9, 1, tzinfo=UTC))

    assert wire["type"] == "TriageSuggested"
    assert wire["source"] == "ai-triage"
    assert wire["id"] == str(REQUEST.suggestion_event_id)
    assert wire["subject"] == str(REQUEST.issue_id)
    assert wire["time"] == "2026-11-25T09:01:00Z"
    assert wire["schemaversion"] == wire["aggregateversion"] == 1
    assert wire["buildingid"] == BUILDING_ID
    assert wire["correlationid"] == REQUEST.correlation_id
    assert wire["data"] == {
        "issueId": str(REQUEST.issue_id),
        "issueVersion": 1,
        "category": "plumbing",
        "urgency": "normal",
        "rationale": "O relato indica uma fuga na canalização.",
        "needsReview": True,
        "origin": "ai",
        "modelVersion": "fixture-v1",
        "promptVersion": "triage-v1",
        "rulesVersion": "rules-v1",
        "outputSchemaVersion": "triage-output-v1",
    }
    assert REQUEST.text not in str(wire)


@pytest.mark.parametrize(
    "change", [
        {"type": "ReportSubmitted"},
        {"schemaversion": 2},
        {"schemaversion": True},
        {"aggregateversion": 2},
        {"subject": BUILDING_ID},
        {"buildingid": str(REQUEST.issue_id)},
        {"data": {}},
    ],
)
def test_invalid_or_inconsistent_envelopes_are_refused(change):
    body = json.dumps({**ENVELOPE, **change}).encode()
    with pytest.raises(InvalidEvent):
        read_request(ROUTING_KEY, body)


def test_event_from_wrong_routing_key_is_refused():
    with pytest.raises(InvalidEvent):
        read_request("dispatch.BookingConfirmed", json.dumps(ENVELOPE).encode())


@pytest.mark.parametrize("body", [b"not json", b" " * (64 * 1024 + 1), b"\xff"])
def test_invalid_or_oversized_delivery_body_is_refused(body):
    with pytest.raises(InvalidEvent):
        read_request(ROUTING_KEY, body)


@pytest.mark.parametrize("version", ["1", 1.0, 1e0])
def test_issue_version_accepts_every_proto3_json_integer_form(version):
    body = json.dumps({**ENVELOPE, "data": {**ENVELOPE["data"], "issueVersion": version}}).encode()
    assert read_request(ROUTING_KEY, body).request.issue_version == 1


@pytest.mark.parametrize(
    "data", [
        {**ENVELOPE["data"], "issueVersion": 1.5},
        {**ENVELOPE["data"], "issueVersion": True},
        {**ENVELOPE["data"], "issueVersion": "one"},
        {**ENVELOPE["data"], "issueVersion": 2**31},
        {**ENVELOPE["data"], "text": 12345678901},
        {**ENVELOPE["data"], "areaKind": None, "text": None},
        ["not", "an", "object"],
        "not an object",
    ],
)
def test_data_that_does_not_parse_as_triage_requested_is_refused(data):
    with pytest.raises(InvalidEvent):
        read_request(ROUTING_KEY, json.dumps({**ENVELOPE, "data": data}).encode())


@pytest.mark.parametrize("missing", ["issueId", "issueVersion", "buildingId", "areaKind", "text"])
def test_a_missing_field_takes_its_default_and_is_refused(missing):
    data = {key: value for key, value in ENVELOPE["data"].items() if key != missing}
    with pytest.raises(InvalidEvent):
        read_request(ROUTING_KEY, json.dumps({**ENVELOPE, "data": data}).encode())


def test_rules_suggestion_prints_false_and_leaves_out_absent_optional_fields():
    delivery = read_request(ROUTING_KEY, json.dumps(ENVELOPE).encode())
    suggestion = TriageSuggestion(
        category="lift",
        urgency="normal",
        rationale="O relato descreve um problema com um elevador.",
        needs_review=False,
        origin="fallback",
        rules_version="rules-v1",
        failure_code=FailureCode.TIMEOUT,
    )
    wire = suggestion_event(delivery, suggestion, occurred_at=datetime(2026, 11, 25, 9, 1, tzinfo=UTC))

    assert wire["data"] == {
        "issueId": str(REQUEST.issue_id),
        "issueVersion": 1,
        "category": "lift",
        "urgency": "normal",
        "rationale": "O relato descreve um problema com um elevador.",
        "needsReview": False,
        "origin": "fallback",
        "rulesVersion": "rules-v1",
        "failureCode": "timeout",
    }
