import asyncio
from decimal import Decimal
import json

import httpx
import pytest

from triage.gemini import GeminiProvider, configured_provider
from triage.provider import FailureCode, ProviderFailure, ProviderInput


INPUT = ProviderInput("common_area", "Uma torneira ficou a pingar na garagem.")


def test_gemini_request_sends_minimal_data_and_reads_usage_and_model_version():
    model_output = '{"category":"plumbing","urgency":"normal","rationale":"Fuga reportada.","needsReview":false}'

    def serve(request):
        assert request.url.host == "generativelanguage.googleapis.com"
        assert request.url.path == "/v1beta/models/gemini-fixture:generateContent"
        assert not request.url.query
        assert request.headers["x-goog-api-key"] == "fixture-only"
        body = json.loads(request.content)
        assert body["systemInstruction"] == {"parts": [{"text": "system instruction"}]}
        assert json.loads(body["contents"][0]["parts"][0]["text"]) == {
            "areaKind": INPUT.area_kind, "text": INPUT.text,
        }
        assert body["generationConfig"]["responseMimeType"] == "application/json"
        assert body["generationConfig"]["responseJsonSchema"]["additionalProperties"] is False
        return httpx.Response(200, json={
            "candidates": [{
                "finishReason": "STOP",
                "content": {"parts": [{"thought": True, "text": "internal"}, {"text": model_output}]},
            }],
            "usageMetadata": {"promptTokenCount": 20, "candidatesTokenCount": 12},
            "modelVersion": "actual-fixture-version",
        })

    provider = GeminiProvider("gemini-fixture", "fixture-only", transport=httpx.MockTransport(serve))
    result = provider.generate(INPUT, system_prompt="system instruction", timeout_seconds=10)
    assert result.output == model_output
    assert (result.input_tokens, result.output_tokens, result.cost_eur) == (20, 12, Decimal(0))
    assert result.model_version == "actual-fixture-version"


@pytest.mark.parametrize(
    ("status", "content", "code"),
    [(429, b"", FailureCode.QUOTA_EXCEEDED), (503, b"", FailureCode.PROVIDER_ERROR),
     (200, b"bad json", FailureCode.INVALID_OUTPUT), (200, b" " * 65537, FailureCode.INVALID_OUTPUT)],
)
def test_gemini_failure_mapping(status, content, code):
    transport = httpx.MockTransport(lambda _request: httpx.Response(status, content=content))
    provider = GeminiProvider("gemini-fixture", "fixture-only", transport=transport)
    with pytest.raises(ProviderFailure) as error:
        provider.generate(INPUT, system_prompt="system instruction", timeout_seconds=10)
    assert error.value.code == code


def test_gemini_has_an_overall_deadline():
    async def slow_response(_request):
        await asyncio.sleep(1)
        return httpx.Response(200, json={})

    provider = GeminiProvider("gemini-fixture", "fixture-only", transport=httpx.MockTransport(slow_response))
    with pytest.raises(TimeoutError):
        provider.generate(INPUT, system_prompt="system instruction", timeout_seconds=0.05)


def test_model_is_disabled_until_free_tier_is_verified():
    assert configured_provider({}) is None
    with pytest.raises(ValueError):
        configured_provider({"BMC_GEMINI_FREE_TIER_VERIFIED": "true"})
    provider = configured_provider({
        "BMC_GEMINI_FREE_TIER_VERIFIED": "true",
        "BMC_GEMINI_MODEL": "gemini-fixture",
        "BMC_GEMINI_API_KEY": "fixture-only",
    })
    assert provider is not None
    assert provider.model_version == "gemini-fixture"
