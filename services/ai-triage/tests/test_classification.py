from dataclasses import replace

import pytest

from triage.classification import with_provider
from triage.provider import FailureCode, ProviderFailure, ProviderResponse
from test_provider import FixtureProvider, REQUEST


@pytest.mark.parametrize(
    ("responses", "code"),
    [
        ((TimeoutError(), TimeoutError()), "timeout"),
        ((ProviderFailure(FailureCode.PROVIDER_ERROR),) * 2, "provider_error"),
        ((ProviderResponse("invalid"),), "invalid_output"),
        ((ProviderFailure(FailureCode.QUOTA_EXCEEDED),), "quota_exceeded"),
        ((ProviderFailure(FailureCode.BUDGET_EXCEEDED),), "budget_exceeded"),
    ],
)
def test_provider_failure_uses_rules_with_the_failure_code(responses, code):
    provider = FixtureProvider(*responses)
    suggestion = with_provider(provider)(REQUEST)
    assert suggestion is not None
    assert suggestion.origin == "fallback"
    assert suggestion.category == "plumbing"
    assert suggestion.rules_version == "rules-v1"
    assert suggestion.failure_code == code
    assert suggestion.model_version == (None if code == "budget_exceeded" else "fixture-v1")
    assert suggestion.output_schema_version is None
    assert len(provider.calls) == len(responses)


def test_fallback_without_a_clear_category_leaves_manual_triage():
    provider = FixtureProvider(ProviderResponse("invalid"))
    request = replace(REQUEST, text="Qualquer coisa se partiu na garagem.")
    assert with_provider(provider)(request) is None
