from __future__ import annotations

import asyncio
import base64
import io
import logging
import time
from typing import Any

import httpx
from PIL import Image

from app.ai.providers.base import (
    SpeechToText,
    STTResult,
    TextGenerator,
    TextResult,
    VisionAnalyzer,
    VisionResult,
)
from app.core.config import get_settings

logger = logging.getLogger(__name__)

# Fallback text models on Groq (each model has an independent TPM bucket)
_TEXT_FALLBACK_MODELS: tuple[str, ...] = (
    "llama-3.3-70b-versatile",
    "qwen/qwen3-32b",
    "llama-3.1-8b-instant",
)

# Whisper domain prompt so Uzbek & Russian pharmacy IT terms transcribe accurately
_STT_DOMAIN_PROMPT = (
    "Assalomu alaykum. VaksinaMed IT yordam. FOM, F-Kassa, printer, chek, internet, Wi-Fi, "
    "router, kompyuter, skaner, terminal, Z-hisobot, smena, fiskal modul, nimalar qila olasan, "
    "ma'lumot ber, yordam kerak. Здравствуйте, ФОМ, Ф-Касса, чек, принтер, интернет."
)

# Languages Whisper frequently confuses with Uzbek on short voice clips
_UZBEK_CONFUSED_LANGS = {
    "kazakh", "kk", "kyrgyz", "ky", "turkmen", "tk", "tatar", "tt",
    "azerbaijani", "az", "turkish", "tr", "tajik", "tg", "bashkir", "ba",
    "persian", "fa", "urdu", "ur", "arabic", "ar", "pashto", "ps",
}
_KAZAKH_ONLY_CHARS = set("әғқңөұүһіӘҒҚҢӨҰҮҺІ")


class GroqError(RuntimeError):
    pass


class GroqTextGenerator(TextGenerator):
    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.groq_api_key
        self.model = model or settings.groq_model
        self.base_url = "https://api.groq.com/openai/v1"

    def _candidate_models(self) -> list[str]:
        models: list[str] = [self.model]
        for m in _TEXT_FALLBACK_MODELS:
            if m not in models:
                models.append(m)
        return models

    async def generate(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 800,
    ) -> TextResult:
        if not self.api_key:
            raise GroqError("GROQ_API_KEY yo'q")

        candidates = self._candidate_models()
        last_error = ""

        async with httpx.AsyncClient(timeout=60.0) as client:
            for round_idx in range(2):
                for model_name in candidates:
                    payload: dict[str, Any] = {
                        "model": model_name,
                        "temperature": temperature,
                        "max_tokens": max(max_tokens, 900),
                        "messages": [{"role": "system", "content": system}, *messages],
                    }
                    if "gpt-oss" in model_name:
                        payload["reasoning_effort"] = "low"
                    if "qwen3" in model_name:
                        payload["reasoning_effort"] = "none"

                    started = time.perf_counter()
                    try:
                        response = await client.post(
                            f"{self.base_url}/chat/completions",
                            headers={
                                "Authorization": f"Bearer {self.api_key}",
                                "Content-Type": "application/json",
                            },
                            json=payload,
                        )
                    except httpx.HTTPError as exc:
                        last_error = f"Groq network error ({model_name}): {exc}"
                        logger.warning(last_error)
                        continue

                    latency_ms = int((time.perf_counter() - started) * 1000)
                    if response.status_code in (429, 500, 502, 503, 504):
                        last_error = (
                            f"Groq text error {response.status_code} ({model_name}): "
                            f"{response.text[:300]}"
                        )
                        logger.warning("Groq %s on %s, trying fallback", response.status_code, model_name)
                        continue
                    if response.status_code == 400 and "reasoning_effort" in response.text:
                        # Retry without reasoning_effort if model doesn't support it
                        payload.pop("reasoning_effort", None)
                        response = await client.post(
                            f"{self.base_url}/chat/completions",
                            headers={
                                "Authorization": f"Bearer {self.api_key}",
                                "Content-Type": "application/json",
                            },
                            json=payload,
                        )
                        latency_ms = int((time.perf_counter() - started) * 1000)
                    if response.status_code >= 400:
                        last_error = (
                            f"Groq text error {response.status_code} ({model_name}): "
                            f"{response.text[:300]}"
                        )
                        logger.warning(last_error)
                        continue

                    data = response.json()
                    message = data["choices"][0]["message"]
                    choice = (message.get("content") or "").strip()
                    if not choice:
                        last_error = f"Empty response from {model_name}"
                        continue
                    usage = data.get("usage") or {}
                    return TextResult(
                        text=choice,
                        model=model_name,
                        input_tokens=int(usage.get("prompt_tokens") or 0),
                        output_tokens=int(usage.get("completion_tokens") or 0),
                        latency_ms=latency_ms,
                        raw=data,
                    )

                if round_idx == 0:
                    await asyncio.sleep(2.5)

        raise GroqError(last_error or "Barcha Groq modellari vaqtincha band")


# Vision uchun rasm eng uzun tomoni. 768 da F-Kassa dialog matni o'qilmay qolardi
# (720x1280 foto 432x768 ga tushib ketardi). Kichik skrinshotlar shu o'lchamgacha kattalashtiriladi.
VISION_MAX_SIDE = 1280


class GroqVisionAnalyzer(VisionAnalyzer):
    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.groq_api_key
        self.model = model or settings.groq_vision_model
        self.base_url = "https://api.groq.com/openai/v1"

    async def analyze_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
    ) -> VisionResult:
        if not self.api_key:
            raise GroqError("GROQ_API_KEY yo'q")

        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                img = img.convert("RGB")
                scale = VISION_MAX_SIDE / max(img.size)
                if abs(scale - 1.0) > 0.02:
                    img = img.resize(
                        (round(img.width * scale), round(img.height * scale)),
                        Image.Resampling.LANCZOS,
                    )
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=90, optimize=True)
                image_bytes = buf.getvalue()
                mime_type = "image/jpeg"
        except Exception:
            pass

        b64 = base64.b64encode(image_bytes).decode("ascii")
        data_url = f"data:{mime_type};base64,{b64}"
        payload: dict[str, Any] = {
            "model": self.model,
            "temperature": 0.15,
            "max_tokens": 800,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": data_url}},
                    ],
                }
            ],
        }
        started = time.perf_counter()
        response = None
        async with httpx.AsyncClient(timeout=90.0) as client:
            for attempt in range(3):
                response = await client.post(
                    f"{self.base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {self.api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
                if response.status_code == 429 and attempt < 2:
                    await asyncio.sleep(4)
                    continue
                break
        latency_ms = int((time.perf_counter() - started) * 1000)
        if response is None or response.status_code >= 400:
            code = response.status_code if response else 0
            body = response.text[:400] if response else ""
            raise GroqError(f"Groq vision error {code}: {body}")

        data = response.json()
        msg = data["choices"][0]["message"]
        text = (msg.get("content") or "").strip()
        if not text:
            text = (msg.get("reasoning") or "").strip()
        unclear = any(
            marker in text.lower()
            for marker in ("aniq emas", "ko'rinmayapti", "unclear", "cannot read", "o'qib bo'lmadi")
        )
        usage = data.get("usage") or {}
        error_lines = [
            line.strip("-• ").strip()
            for line in text.splitlines()
            if "error" in line.lower() or "xato" in line.lower() or "ошиб" in line.lower()
        ]
        return VisionResult(
            description=text,
            error_texts=error_lines[:10],
            unclear=unclear,
            model=self.model,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
            latency_ms=latency_ms,
        )


class GroqSpeechToText(SpeechToText):
    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.groq_api_key
        self.model = model or settings.groq_stt_model
        self.base_url = "https://api.groq.com/openai/v1"

    async def _call_whisper(
        self,
        client: httpx.AsyncClient,
        *,
        audio_bytes: bytes,
        filename: str,
        model: str,
        language: str | None,
    ) -> tuple[dict[str, Any], int]:
        files = {"file": (filename, audio_bytes)}
        data: dict[str, str] = {
            "model": model,
            "response_format": "verbose_json",
            "temperature": "0",
            "prompt": _STT_DOMAIN_PROMPT,
        }
        if language:
            data["language"] = language

        started = time.perf_counter()
        response = await client.post(
            f"{self.base_url}/audio/transcriptions",
            headers={"Authorization": f"Bearer {self.api_key}"},
            data=data,
            files=files,
        )
        latency_ms = int((time.perf_counter() - started) * 1000)
        if response.status_code >= 400:
            raise GroqError(f"Groq STT error {response.status_code}: {response.text[:400]}")
        return response.json(), latency_ms

    async def transcribe(
        self,
        *,
        audio_bytes: bytes,
        filename: str = "audio.ogg",
        language: str | None = None,
    ) -> STTResult:
        if not self.api_key:
            raise GroqError("GROQ_API_KEY yo'q")

        # Always prefer whisper-large-v3 first (far better on Uzbek than turbo)
        models = [self.model]
        if "whisper-large-v3" not in models:
            models.insert(0, "whisper-large-v3")
        if "whisper-large-v3-turbo" not in models:
            models.append("whisper-large-v3-turbo")

        async with httpx.AsyncClient(timeout=90.0) as client:
            payload: dict[str, Any] | None = None
            latency_ms = 0
            used_model = models[0]

            for m in models:
                try:
                    payload, latency_ms = await self._call_whisper(
                        client,
                        audio_bytes=audio_bytes,
                        filename=filename,
                        model=m,
                        language=language,
                    )
                    used_model = m
                    break
                except GroqError as exc:
                    logger.warning("STT %s failed: %s", m, exc)
                    continue

            if payload is None:
                raise GroqError("Groq STT vaqtincha ishlamayapti")

            text = (payload.get("text") or "").strip()
            detected_lang = (payload.get("language") or language or "").lower().strip()

            # Whisper frequently misclassifies short Uzbek audio as Kazakh/Kyrgyz/Tatar/etc.
            # If auto-detect picked a confused language OR output has Kazakh-only letters,
            # re-transcribe explicitly with language="uz"!
            has_kazakh_chars = any(ch in _KAZAKH_ONLY_CHARS for ch in text)
            if not language and (detected_lang in _UZBEK_CONFUSED_LANGS or has_kazakh_chars):
                logger.info(
                    "STT detected '%s' (kazakh_chars=%s); retrying with language='uz'",
                    detected_lang,
                    has_kazakh_chars,
                )
                try:
                    uz_payload, uz_latency = await self._call_whisper(
                        client,
                        audio_bytes=audio_bytes,
                        filename=filename,
                        model=used_model,
                        language="uz",
                    )
                    uz_text = (uz_payload.get("text") or "").strip()
                    if uz_text:
                        text = uz_text
                        detected_lang = "uz"
                        latency_ms += uz_latency
                except GroqError:
                    pass

            return STTResult(
                text=text,
                language=detected_lang or language,
                model=used_model,
                latency_ms=latency_ms,
            )
