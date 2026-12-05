"""CloudEvents boundary for the AI triage worker."""

from dataclasses import dataclass
from datetime import UTC, datetime
import json
from uuid import UUID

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
    """Read the v1 envelope and proto3 JSON fields used by Issue's outbox."""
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
        data = envelope["data"]
        request = TriageRequest(
            event_id=UUID(envelope["id"]),
            issue_id=UUID(data["issueId"]),
            issue_version=data["issueVersion"],
            correlation_id=envelope["correlationid"],
            area_kind=data["areaKind"],
            text=data["text"],
        )
        building_id = UUID(data["buildingId"])
        if (
            UUID(envelope["subject"]) != request.issue_id
            or UUID(envelope["buildingid"]) != building_id
            or type(envelope["aggregateversion"]) is not int
            or envelope["aggregateversion"] != request.issue_version
        ):
            raise InvalidEvent("Triage event metadata disagrees with its data")
    except InvalidEvent:
        raise
    except (AttributeError, KeyError, TypeError, ValueError, RecursionError):
        raise InvalidEvent("Malformed triage request") from None
    return TriageDelivery(request, building_id)


def suggestion_event(
    delivery: TriageDelivery, suggestion: TriageSuggestion, *, occurred_at: datetime,
) -> dict[str, object]:
    """Build the v1 suggestion, omitting absent optional fields."""
    if occurred_at.utcoffset() is None:
        raise ValueError("Expected a timestamp with a time zone")
    request = delivery.request
    data = {
        "issueId": str(request.issue_id),
        "issueVersion": request.issue_version,
        "category": suggestion.category,
        "urgency": suggestion.urgency,
        "rationale": suggestion.rationale,
        "needsReview": suggestion.needs_review,
        "origin": suggestion.origin,
    }
    optional = {
        "rulesVersion": suggestion.rules_version,
        "failureCode": suggestion.failure_code,
        "modelVersion": suggestion.model_version,
        "promptVersion": suggestion.prompt_version,
        "outputSchemaVersion": suggestion.output_schema_version,
    }
    data.update({key: value for key, value in optional.items() if value is not None})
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
        "data": data,
    }
