"""CloudEvents boundary for the AI triage worker."""

from dataclasses import dataclass
from datetime import UTC, datetime
import json
from uuid import UUID

from google.protobuf import json_format

from bmc.aitriage.v1.triage_suggested_pb2 import TriageSuggested
from bmc.issue.v1.triage_requested_pb2 import TriageRequested
from triage.model import TriageRequest, TriageSuggestion


EXCHANGE = "bmc.events"
REQUEST_QUEUE = "ai-triage.requests"
REQUEST_ROUTING_KEY = "issue.TriageRequested"
SUGGESTION_ROUTING_KEY = "ai-triage.TriageSuggested"
CONTENT_TYPE = "application/cloudevents+json"
_MAX_REQUEST_BYTES = 64 * 1024


class InvalidEvent(ValueError):
    """A delivery fails the triage event contract."""


@dataclass(frozen=True)
class TriageDelivery:
    request: TriageRequest
    building_id: UUID


def read_request(routing_key: str, body: bytes) -> TriageDelivery:
    """Read the v1 envelope, and its data with the type generated from the contract.

    The data is proto3 JSON, so an integer may also arrive as `"1"` or `1.0`.
    Fields this version does not know are ignored. A missing field takes its
    proto3 default, which `TriageRequest` refuses.
    """
    if routing_key != REQUEST_ROUTING_KEY or len(body) > _MAX_REQUEST_BYTES:
        raise InvalidEvent("Unexpected triage routing key or message size")
    try:
        envelope = json.loads(body)
        if (
            envelope["specversion"] != "1.0"
            or envelope["source"] != "issue"
            or envelope["type"] != "TriageRequested"
            or type(envelope["schemaversion"]) is not int
            or envelope["schemaversion"] != 1
        ):
            raise InvalidEvent("Unsupported triage event envelope")
        data = json_format.ParseDict(envelope["data"], TriageRequested(), ignore_unknown_fields=True)
        request = TriageRequest(
            event_id=UUID(envelope["id"]),
            issue_id=UUID(data.issue_id),
            issue_version=data.issue_version,
            correlation_id=envelope["correlationid"],
            area_kind=data.area_kind,
            text=data.text,
        )
        building_id = UUID(data.building_id)
        if (
            UUID(envelope["subject"]) != request.issue_id
            or UUID(envelope["buildingid"]) != building_id
            or type(envelope["aggregateversion"]) is not int
            or envelope["aggregateversion"] != request.issue_version
        ):
            raise InvalidEvent("Triage event metadata disagrees with its data")
    except InvalidEvent:
        raise
    except (AttributeError, KeyError, TypeError, ValueError, RecursionError, json_format.ParseError):
        raise InvalidEvent("Malformed triage request") from None
    return TriageDelivery(request, building_id)


def suggestion_event(
    delivery: TriageDelivery, suggestion: TriageSuggestion, *, occurred_at: datetime,
) -> dict[str, object]:
    """Build the v1 suggestion with the generated type, omitting absent optional fields."""
    if occurred_at.utcoffset() is None:
        raise ValueError("Expected a timestamp with a time zone")
    request = delivery.request
    optional = {
        "rules_version": suggestion.rules_version,
        "failure_code": suggestion.failure_code,
        "model_version": suggestion.model_version,
        "prompt_version": suggestion.prompt_version,
        "output_schema_version": suggestion.output_schema_version,
    }
    data = TriageSuggested(
        issue_id=str(request.issue_id),
        issue_version=request.issue_version,
        category=suggestion.category,
        urgency=suggestion.urgency,
        rationale=suggestion.rationale,
        needs_review=suggestion.needs_review,
        origin=suggestion.origin,
        **{name: value for name, value in optional.items() if value is not None},
    )
    return {
        "specversion": "1.0",
        "id": str(request.suggestion_event_id),
        "source": "ai-triage",
        "type": "TriageSuggested",
        "subject": str(request.issue_id),
        "time": occurred_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
        "datacontenttype": "application/json",
        "schemaversion": 1,
        "aggregateversion": request.issue_version,
        "buildingid": str(delivery.building_id),
        "correlationid": request.correlation_id,
        # Prints `needsReview: false`; an unset `optional` field stays out.
        "data": json_format.MessageToDict(data, always_print_fields_with_no_presence=True),
    }
