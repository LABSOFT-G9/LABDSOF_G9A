"""Select a provider suggestion or the existing rules fallback."""

from collections.abc import Callable
from dataclasses import replace

from triage.model import TriageRequest, TriageSuggestion
from triage.provider import AiProvider, FailureCode, classify_with_provider
from triage.rules import RULES_VERSION, classify_with_rules


def with_provider(provider: AiProvider) -> Callable[[TriageRequest], TriageSuggestion | None]:
    def classify(request: TriageRequest) -> TriageSuggestion | None:
        baseline = classify_with_rules(request.text)
        result = classify_with_provider(request, provider)
        suggestion = result.suggestion
        if suggestion is not None:
            return TriageSuggestion(
                category=suggestion.category,
                urgency=suggestion.urgency,
                rationale=suggestion.rationale,
                needs_review=suggestion.needs_review,
                origin="ai",
                model_version=result.model_version,
                prompt_version=result.prompt_version,
                output_schema_version=result.output_schema_version,
                rules_version=RULES_VERSION,
            )
        if baseline is None:
            return None
        attempted = result.failure_code != FailureCode.BUDGET_EXCEEDED or result.attempts > 1
        return replace(
            baseline,
            origin="fallback",
            failure_code=result.failure_code,
            model_version=result.model_version if attempted else None,
            prompt_version=result.prompt_version if attempted else None,
        )

    return classify
