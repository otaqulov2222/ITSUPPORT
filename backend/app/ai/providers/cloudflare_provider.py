from __future__ import annotations

import logging
import time
from typing import Any

import httpx

from app.ai.providers.base import TextGenerator, TextResult
from app.ai.providers.image_prep import collapse_repeats
from app.core.config import get_settings

logger = logging.getLogger(__name__)


class CloudflareError(RuntimeError):
    pass


# Cloudflare Workers AI rasmiy narxi (developers.cloudflare.com, model sahifasi):
# model -> (USD / 1M input token, USD / 1M output token). 1 000 neyron = $0.011.
_CF_USD_PER_1K_NEURONS = 0.011
_CF_PRICES_USD_PER_M: dict[str, tuple[float, float]] = {
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast": (0.293, 2.253),
}


def estimate_neurons(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """Token sonidan neyron miqdorini taxminiy hisoblaydi (narxi ma'lum bo'lmagan model uchun None)."""
    prices = _CF_PRICES_USD_PER_M.get(model)
    if not prices:
        return None
    usd = input_tokens / 1_000_000 * prices[0] + output_tokens / 1_000_000 * prices[1]
    return usd / _CF_USD_PER_1K_NEURONS * 1000


class CloudflareTextGenerator(TextGenerator):
    """Cloudflare Workers AI (OpenAI-mos /ai/v1/chat/completions) matn provayderi."""

    def __init__(
        self,
        api_token: str | None = None,
        account_id: str | None = None,
        model: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        settings = get_settings()
        self.api_token = settings.cloudflare_api_token if api_token is None else api_token
        self.account_id = settings.cloudflare_account_id if account_id is None else account_id
        self.model = model or settings.cloudflare_text_model
        self._transport = transport

    async def generate(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 800,
    ) -> TextResult:
        if not self.api_token or not self.account_id:
            raise CloudflareError("CLOUDFLARE_API_TOKEN yoki CLOUDFLARE_ACCOUNT_ID yo'q")

        url = (
            f"https://api.cloudflare.com/client/v4/accounts/{self.account_id}"
            "/ai/v1/chat/completions"
        )
        payload: dict[str, Any] = {
            "model": self.model,
            "temperature": temperature,
            "max_tokens": max(max_tokens, 900),
            "messages": [{"role": "system", "content": system}, *messages],
        }
        headers = {
            "Authorization": f"Bearer {self.api_token}",
            "Content-Type": "application/json",
        }
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=60.0, transport=self._transport) as client:
            response = await client.post(url, headers=headers, json=payload)
        latency_ms = int((time.perf_counter() - started) * 1000)

        if response.status_code >= 400:
            raise CloudflareError(
                f"Cloudflare AI error {response.status_code}: {response.text[:350]}"
            )

        data = response.json()
        choices = data.get("choices") or []
        text = ""
        if choices:
            text = (choices[0].get("message") or {}).get("content") or ""
        text = collapse_repeats(text.strip())
        if not text:
            raise CloudflareError("Cloudflare AI bo'sh javob qaytardi")

        usage = data.get("usage") or {}
        return TextResult(
            text=text,
            model=self.model,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
            latency_ms=latency_ms,
            raw=data,
            provider="cloudflare",
        )
