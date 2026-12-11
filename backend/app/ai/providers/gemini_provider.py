from __future__ import annotations

import asyncio
import base64
import logging
import re
import time
from typing import Any

import httpx

from app.ai.providers.base import TextGenerator, TextResult, VisionAnalyzer, VisionResult
from app.ai.providers.image_prep import collapse_repeats, error_lines, is_unclear, prepare_image
from app.core.config import get_settings

logger = logging.getLogger(__name__)

_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
_RETRY_STATUSES = (429, 503)
# Qisqa kutish (daqiqalar emas, sekundlar) bo'lsa qayta uriniladi; aks holda darhol xato qaytariladi
_MAX_RETRY_WAIT = 25.0
_RETRY_RE = re.compile(r'(?:retryDelay"\s*:\s*"|retry in\s*)([\d.]+)s', re.IGNORECASE)


class GeminiError(RuntimeError):
    pass


def _retry_delay(response: httpx.Response) -> float:
    """Gemini 429/503 javobidagi kutish vaqtini (sekund) qaytaradi. Topilmasa 5 soniya."""
    match = _RETRY_RE.search(response.text or "")
    if not match:
        return 5.0
    try:
        return float(match.group(1)) + 0.5
    except ValueError:
        return 5.0


def _extract_text(data: dict[str, Any]) -> str:
    candidates = data.get("candidates") or []
    if not candidates:
        return ""
    parts = (candidates[0].get("content") or {}).get("parts") or []
    chunks = [
        str(part.get("text", ""))
        for part in parts
        if isinstance(part, dict) and not part.get("thought")
    ]
    return "".join(chunks).strip()


def _block_reason(data: dict[str, Any]) -> str:
    feedback = data.get("promptFeedback") or {}
    if feedback.get("blockReason"):
        return f"blockReason={feedback['blockReason']}"
    candidates = data.get("candidates") or []
    if candidates and candidates[0].get("finishReason"):
        return f"finishReason={candidates[0]['finishReason']}"
    return "javob matni yo'q"


class GeminiVisionAnalyzer(VisionAnalyzer):
    """Google Gemini (generativelanguage REST API) orqali rasm tahlili."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        settings = get_settings()
        self.api_key = settings.gemini_api_key if api_key is None else api_key
        self.model = model or settings.gemini_vision_model
        self.base_url = _GEMINI_BASE_URL
        self._transport = transport

    def _generation_config(self) -> dict[str, Any]:
        config: dict[str, Any] = {"temperature": 0.15, "maxOutputTokens": 1200}
        # gemini-2.5-flash "thinking" tokenlarni maxOutputTokens ichidan yeydi;
        # o'qish vazifasi uchun thinking o'chiriladi (javob bo'sh qolmasligi uchun)
        if "2.5-flash" in self.model:
            config["thinkingConfig"] = {"thinkingBudget": 0}
        return config

    async def analyze_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
    ) -> VisionResult:
        if not self.api_key:
            raise GeminiError("GEMINI_API_KEY yo'q")

        image_bytes, mime_type = prepare_image(image_bytes, mime_type)
        payload: dict[str, Any] = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {
                            "inline_data": {
                                "mime_type": mime_type,
                                "data": base64.b64encode(image_bytes).decode("ascii"),
                            }
                        },
                    ],
                }
            ],
            "generationConfig": self._generation_config(),
        }
        url = f"{self.base_url}/models/{self.model}:generateContent"
        headers = {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

        started = time.perf_counter()
        response: httpx.Response | None = None
        async with httpx.AsyncClient(timeout=90.0, transport=self._transport) as client:
            for attempt in range(3):
                response = await client.post(url, headers=headers, json=payload)
                if response.status_code in _RETRY_STATUSES and attempt < 2:
                    delay = _retry_delay(response)
                    if delay <= _MAX_RETRY_WAIT:
                        logger.warning("Gemini %s, %.1fs dan keyin qayta uriniladi", response.status_code, delay)
                        await asyncio.sleep(delay)
                        continue
                break
        latency_ms = int((time.perf_counter() - started) * 1000)

        if response is None or response.status_code >= 400:
            code = response.status_code if response else 0
            body = response.text[:400] if response else ""
            raise GeminiError(f"Gemini vision error {code}: {body}")

        data = response.json()
        text = _extract_text(data)
        if not text:
            raise GeminiError(f"Gemini bo'sh javob ({_block_reason(data)})")

        text = collapse_repeats(text)
        usage = data.get("usageMetadata") or {}
        return VisionResult(
            description=text,
            error_texts=error_lines(text),
            unclear=is_unclear(text),
            model=self.model,
            input_tokens=int(usage.get("promptTokenCount") or 0),
            output_tokens=int(usage.get("candidatesTokenCount") or 0),
            latency_ms=latency_ms,
            provider="gemini",
        )


class GeminiTextGenerator(TextGenerator):
    """Google Gemini (generativelanguage REST API) orqali matnli javob generatsiyasi."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        settings = get_settings()
        self.api_key = settings.gemini_api_key if api_key is None else api_key
        self.model = model or settings.gemini_text_model
        self.base_url = _GEMINI_BASE_URL
        self._transport = transport

    async def generate(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 800,
    ) -> TextResult:
        if not self.api_key:
            raise GeminiError("GEMINI_API_KEY yo'q")

        contents: list[dict[str, Any]] = []
        for msg in messages:
            role = "model" if msg.get("role") == "assistant" else "user"
            text_part = (msg.get("content") or "").strip()
            if text_part:
                contents.append({"role": role, "parts": [{"text": text_part}]})
        if not contents:
            contents.append({"role": "user", "parts": [{"text": "Salom"}]})

        gen_config: dict[str, Any] = {
            "temperature": temperature,
            "maxOutputTokens": max(max_tokens, 900),
        }
        if "2.5-flash" in self.model:
            gen_config["thinkingConfig"] = {"thinkingBudget": 0}

        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": gen_config,
        }
        if system.strip():
            payload["systemInstruction"] = {"parts": [{"text": system}]}

        url = f"{self.base_url}/models/{self.model}:generateContent"
        headers = {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

        started = time.perf_counter()
        response: httpx.Response | None = None
        async with httpx.AsyncClient(timeout=60.0, transport=self._transport) as client:
            for attempt in range(3):
                response = await client.post(url, headers=headers, json=payload)
                if response.status_code in _RETRY_STATUSES and attempt < 2:
                    delay = _retry_delay(response)
                    if delay <= _MAX_RETRY_WAIT:
                        logger.warning(
                            "Gemini text %s, %.1fs dan keyin qayta uriniladi",
                            response.status_code,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                break
        latency_ms = int((time.perf_counter() - started) * 1000)

        if response is None or response.status_code >= 400:
            code = response.status_code if response else 0
            body = response.text[:400] if response else ""
            raise GeminiError(f"Gemini text error {code}: {body}")

        data = response.json()
        text = _extract_text(data)
        if not text:
            raise GeminiError(f"Gemini bo'sh matn javobi ({_block_reason(data)})")

        text = collapse_repeats(text)
        usage = data.get("usageMetadata") or {}
        return TextResult(
            text=text,
            model=self.model,
            input_tokens=int(usage.get("promptTokenCount") or 0),
            output_tokens=int(usage.get("candidatesTokenCount") or 0),
            latency_ms=latency_ms,
            raw=data,
            provider="gemini",
        )
