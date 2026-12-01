import json
from types import SimpleNamespace
from unittest.mock import Mock

import pika
import pytest

from triage.consumer import ConfirmedPublisher, broker_parameters, process_delivery, rules_only
from triage.events import CONTENT_TYPE, EXCHANGE, REQUEST_ROUTING_KEY, SUGGESTION_ROUTING_KEY
from triage.rules import classify_with_rules


ISSUE_ID = "0199f2a1-0000-7000-8000-000000002001"
BUILDING_ID = "0199f2a0-0000-7000-8000-00000000b001"
ENVELOPE = {
    "specversion": "1.0",
    "id": "0199f2a1-0000-7000-8000-000000006003",
    "type": "TriageRequested",
    "source": "issue",
    "subject": ISSUE_ID,
    "buildingid": BUILDING_ID,
    "schemaversion": 1,
    "aggregateversion": 1,
    "correlationid": "test-rules",
    "data": {
        "issueId": ISSUE_ID,
        "buildingId": BUILDING_ID,
        "issueVersion": 1,
        "areaKind": "common_area",
        "text": "O elevador parou entre dois pisos.",
    },
}
METHOD = SimpleNamespace(routing_key=REQUEST_ROUTING_KEY, delivery_tag=1)
PROPERTIES = pika.BasicProperties(content_type=CONTENT_TYPE)


def test_compose_broker_password_preserves_reserved_uri_characters():
    parameters = broker_parameters({"BMC_AMQP_PASSWORD": "fixture/with+base64="})

    assert parameters.host == "rabbitmq"
    assert parameters.virtual_host == "/"
    assert parameters.credentials.username == "ai-triage"
    assert parameters.credentials.password == "fixture/with+base64="


def test_rules_are_published_before_the_input_is_acknowledged():
    channel = Mock()
    events = []

    def publish(event):
        channel.basic_ack.assert_not_called()
        events.append(event)
        return True

    for _ in range(2):
        channel.reset_mock()
        process_delivery(channel, METHOD, PROPERTIES, json.dumps(ENVELOPE).encode(),
                         classify=rules_only, publish=publish)
        channel.basic_ack.assert_called_once_with(1)
    assert events[0]["id"] == events[1]["id"]
    assert events[0]["data"] == {
        "issueId": ISSUE_ID, "issueVersion": 1, "category": "lift",
        "urgency": "normal", "needsReview": False,
        "rationale": events[0]["data"]["rationale"], "origin": "rules", "rulesVersion": "rules-v1",
    }
    assert events[0]["data"]["rationale"]


def test_fallback_event_preserves_failure_and_rule_version():
    channel = Mock()
    publish = Mock(return_value=True)
    process_delivery(channel, METHOD, PROPERTIES, json.dumps(ENVELOPE).encode(),
                     classify=lambda request: classify_with_rules(request.text, provider_failure="timeout"),
                     publish=publish)
    data = publish.call_args.args[0]["data"]
    assert data["origin"] == "fallback"
    assert data["failureCode"] == "timeout"
    assert data["rulesVersion"] == "rules-v1"


def test_manual_review_acknowledges_without_publishing():
    channel = Mock()
    publish = Mock()
    event = {**ENVELOPE, "data": {**ENVELOPE["data"], "text": "Há um problema qualquer na garagem."}}
    process_delivery(channel, METHOD, PROPERTIES, json.dumps(event).encode(),
                     classify=rules_only, publish=publish)
    channel.basic_ack.assert_called_once_with(1)
    publish.assert_not_called()


def test_malformed_event_is_rejected_without_requeue():
    channel = Mock()
    publish = Mock()
    process_delivery(channel, METHOD, PROPERTIES, b"not json", classify=rules_only, publish=publish)
    channel.basic_reject.assert_called_once_with(1, requeue=False)
    channel.basic_ack.assert_not_called()
    publish.assert_not_called()


def test_unroutable_suggestion_requeues_the_request(monkeypatch):
    monkeypatch.setattr("triage.consumer._REQUEUE_DELAY", 0)
    channel = Mock()
    process_delivery(channel, METHOD, PROPERTIES, json.dumps(ENVELOPE).encode(),
                     classify=rules_only, publish=lambda _event: False)
    channel.basic_reject.assert_called_once_with(1, requeue=True)
    channel.basic_ack.assert_not_called()


@pytest.mark.parametrize(
    ("confirmation", "returned", "published"),
    [(pika.spec.Basic.Ack(), False, True), (pika.spec.Basic.Nack(), False, False),
     (pika.spec.Basic.Ack(), True, False)],
)
def test_publish_requires_a_positive_confirm_and_no_return(confirmation, returned, published):
    channel = Mock()
    publisher = ConfirmedPublisher(channel)

    def publish(*args, **kwargs):
        if returned:
            channel.add_on_return_callback.call_args.args[0](None, None, None, None)
        channel.confirm_delivery.call_args.args[0](SimpleNamespace(method=confirmation))

    channel.basic_publish.side_effect = publish
    assert publisher.publish({"id": "test"}) is published
    exchange, routing_key, body, properties = channel.basic_publish.call_args.args
    assert (exchange, routing_key) == (EXCHANGE, SUGGESTION_ROUTING_KEY)
    assert json.loads(body) == {"id": "test"}
    assert properties.delivery_mode == 2
    assert properties.content_type == CONTENT_TYPE
    assert channel.basic_publish.call_args.kwargs["mandatory"] is True


def test_missing_confirm_leaves_the_request_unacknowledged(monkeypatch):
    monkeypatch.setattr("triage.consumer._CONFIRM_TIMEOUT", 0)
    channel = Mock()
    with pytest.raises(TimeoutError):
        process_delivery(channel, METHOD, PROPERTIES, json.dumps(ENVELOPE).encode(),
                         classify=rules_only, publish=ConfirmedPublisher(Mock()).publish)
    channel.basic_ack.assert_not_called()
    channel.basic_reject.assert_not_called()
