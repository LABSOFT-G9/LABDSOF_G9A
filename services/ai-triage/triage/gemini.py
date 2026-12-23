"""Gemini API adapter for a verified Free-tier team account."""

import asyncio
from collections.abc import Mapping
from copy import deepcopy
from decimal import Decimal
import json
import re

import httpx

from triage.provider import FailureCode, OUTPUT_SCHEMA, ProviderFailure, ProviderInput, ProviderResponse


_MODEL_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}")
_MAX_RESPONSE_BYTES = 64 * 1024
_GEMINI_SCHEMA = deepcopy(OUTPUT_SCHEMA)
# The API supports only a subset of JSON Schema. The local validator enforces
# the complete contract, including explanation length and non-blank text.
_GEMINI_SCHEMA["properties"]["rationale"] = {"type": "string"}


class GeminiProvider:
    name = "gemini"

    def __init__(
        self, model: str, api_key: str, *, transport: httpx.AsyncBaseTransport | None = None,
    ):
        if not _MODEL_ID.fullmatch(model):
            raise ValueError("Invalid Gemini model identifier")
        if not api_key or not api_key.isascii() or any(not 33 <= ord(char) <= 126 for char in api_key):
            raise ValueError("Invalid Gemini API key configuration")
        self.model_version = model
        self._api_key = api_key
        self._transport = transport

    def generate(
        self, report: ProviderInput, *, system_prompt: str, timeout_seconds: int,
    ) -> ProviderResponse:
        try:
            return asyncio.run(self._generate(report, system_prompt, timeout_seconds))
        except (TimeoutError, httpx.TimeoutException):
            raise TimeoutError("Gemini request timed out") from None
        except httpx.HTTPError:
            raise ProviderFailure(FailureCode.PROVIDER_ERROR) from None

    async def _generate(
        self, report: ProviderInput, system_prompt: str, timeout_seconds: int,
    ) -> ProviderResponse:
        endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model_version}:generateContent"
        data = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": json.dumps(
                {"areaKind": report.area_kind, "text": report.text}, ensure_ascii=False,
            )}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseJsonSchema": _GEMINI_SCHEMA,
            },
        }
        async with asyncio.timeout(timeout_seconds):
            async with httpx.AsyncClient(
                transport=self._transport, trust_env=False, follow_redirects=False,
                timeout=timeout_seconds,
            ) as client:
                async with client.stream(
                    "POST", endpoint, json=data,
                    headers={"x-goog-api-key": self._api_key, "Accept-Encoding": "identity"},
                ) as response:
                    if response.status_code == 429:
                        raise ProviderFailure(FailureCode.QUOTA_EXCEEDED)
                    if response.status_code != 200:
                        raise ProviderFailure(FailureCode.PROVIDER_ERROR)
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        if len(body) + len(chunk) > _MAX_RESPONSE_BYTES:
                            raise ProviderFailure(FailureCode.INVALID_OUTPUT)
                        body.extend(chunk)
        return self._read_response(body)

    def _read_response(self, body: bytearray) -> ProviderResponse:
        try:
            payload = json.loads(body)
        except (ValueError, RecursionError):
            raise ProviderFailure(FailureCode.INVALID_OUTPUT) from None
        if not isinstance(payload, dict):
            raise ProviderFailure(FailureCode.INVALID_OUTPUT)

        output = ""
        candidates = payload.get("candidates")
        if isinstance(candidates, list) and len(candidates) == 1 and isinstance(candidates[0], dict):
            candidate = candidates[0]
            content = candidate.get("content")
            if candidate.get("finishReason") == "STOP" and isinstance(content, dict):
                parts = content.get("parts")
                if isinstance(parts, list):
                    output = "".join(
                        part["text"] for part in parts
                        if isinstance(part, dict) and not part.get("thought") and isinstance(part.get("text"), str)
                    )

        usage = payload.get("usageMetadata")
        version = payload.get("modelVersion")
        return ProviderResponse(
            output=output,
            input_tokens=_token_count(usage, "promptTokenCount"),
            output_tokens=_token_count(usage, "candidatesTokenCount"),
            cost_eur=Decimal(0),
            model_version=version if isinstance(version, str) and _MODEL_ID.fullmatch(version) else None,
        )


def _token_count(usage: object, key: str) -> int | None:
    value = usage.get(key) if isinstance(usage, dict) else None
    return value if type(value) is int and value >= 0 else None


def configured_provider(environment: Mapping[str, str]) -> GeminiProvider | None:
    """Keep AI off until the team has verified the configured model and budget."""
    verified = environment.get("BMC_GEMINI_FREE_TIER_VERIFIED", "false").lower()
    if verified == "false":
        return None
    if verified != "true":
        raise ValueError("BMC_GEMINI_FREE_TIER_VERIFIED must be true or false")
    return GeminiProvider(
        environment.get("BMC_GEMINI_MODEL", ""), environment.get("BMC_GEMINI_API_KEY", ""),
    )
