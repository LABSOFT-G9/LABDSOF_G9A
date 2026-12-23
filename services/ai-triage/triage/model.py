"""Inputs and suggestions shared by the AI triage components."""

from dataclasses import dataclass, field
import re
import unicodedata
from uuid import NAMESPACE_URL, UUID, uuid5


_CORRELATION_ID = re.compile(r"[A-Za-z0-9_.:-]{1,64}")


@dataclass(frozen=True)
class TriageRequest:
    event_id: UUID
    issue_id: UUID
    issue_version: int
    correlation_id: str
    area_kind: str
    text: str = field(repr=False)

    def __post_init__(self) -> None:
        if not isinstance(self.event_id, UUID) or not isinstance(self.issue_id, UUID):
            raise ValueError("Expected UUID event and issue IDs")
        if type(self.issue_version) is not int or not 1 <= self.issue_version <= 2**31 - 1:
            raise ValueError("Expected a positive int32 issue version")
        if not isinstance(self.correlation_id, str) or not _CORRELATION_ID.fullmatch(self.correlation_id):
            raise ValueError("Invalid correlation ID")
        if self.area_kind not in ("common_area", "unit"):
            raise ValueError("Invalid report area kind")
        if not isinstance(self.text, str) or not 10 <= len(self.text) <= 4000 or not self.text.strip():
            raise ValueError("Invalid report text length")
        if any(unicodedata.category(char) in {"Cc", "Cs"} and char not in "\r\n\t" for char in self.text):
            raise ValueError("Invalid report text character")

    @property
    def suggestion_event_id(self) -> UUID:
        return uuid5(NAMESPACE_URL, f"urn:bmc:TriageSuggested:{self.issue_id}:{self.issue_version}")


@dataclass(frozen=True)
class TriageSuggestion:
    category: str
    urgency: str
    rationale: str = field(repr=False)
    needs_review: bool
    origin: str
    rules_version: str | None = None
    failure_code: str | None = None
    model_version: str | None = None
    prompt_version: str | None = None
    output_schema_version: str | None = None
