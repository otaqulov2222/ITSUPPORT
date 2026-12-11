from __future__ import annotations

import logging

from app.ai.providers.base import (
    SpeechToText,
    TextGenerator,
    TextResult,
    VisionAnalyzer,
    VisionResult,
)
from app.ai.providers.cloudflare_provider import CloudflareTextGenerator
from app.ai.providers.gemini_provider import GeminiTextGenerator, GeminiVisionAnalyzer
from app.ai.providers.groq_provider import GroqSpeechToText, GroqTextGenerator, GroqVisionAnalyzer
from app.core.config import get_settings

logger = logging.getLogger(__name__)


class FallbackTextGenerator(TextGenerator):
    """Asosiy matn provayderi xato bersa (masalan 429), zaxira provayderga o'tadi."""

    def __init__(self, primary: TextGenerator, secondary: TextGenerator) -> None:
        self.primary = primary
        self.secondary = secondary

    async def generate(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 800,
    ) -> TextResult:
        try:
            return await self.primary.generate(
                system=system,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
            )
        except Exception as exc:
            logger.warning(
                "Asosiy matn (%s) xato: %s — zaxira (%s) ishlatilmoqda",
                type(self.primary).__name__,
                str(exc)[:300],
                type(self.secondary).__name__,
            )
            return await self.secondary.generate(
                system=system,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
            )


class FallbackVisionAnalyzer(VisionAnalyzer):
    """Asosiy provayder xato bersa, zaxira provayderga o'tadi."""

    def __init__(self, primary: VisionAnalyzer, secondary: VisionAnalyzer) -> None:
        self.primary = primary
        self.secondary = secondary

    async def analyze_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
    ) -> VisionResult:
        try:
            return await self.primary.analyze_image(
                image_bytes=image_bytes, mime_type=mime_type, prompt=prompt
            )
        except Exception as exc:
            logger.warning(
                "Asosiy vision (%s) xato: %s — zaxira (%s) ishlatilmoqda",
                type(self.primary).__name__,
                str(exc)[:300],
                type(self.secondary).__name__,
            )
            return await self.secondary.analyze_image(
                image_bytes=image_bytes, mime_type=mime_type, prompt=prompt
            )


def get_text_generator() -> TextGenerator:
    settings = get_settings()
    groq = GroqTextGenerator()
    chain: list[TextGenerator] = []

    if settings.ai_provider.lower() == "gemini" and settings.gemini_api_key:
        chain.append(
            GeminiTextGenerator(
                api_key=settings.gemini_api_key,
                model=settings.gemini_text_model,
            )
        )
        chain.append(groq)
    else:
        chain.append(groq)
        if settings.gemini_api_key:
            chain.append(
                GeminiTextGenerator(
                    api_key=settings.gemini_api_key,
                    model=settings.gemini_text_model,
                )
            )

    if getattr(settings, "cloudflare_api_token", "") and getattr(settings, "cloudflare_account_id", ""):
        chain.append(
            CloudflareTextGenerator(
                api_token=settings.cloudflare_api_token,
                account_id=settings.cloudflare_account_id,
                model=settings.cloudflare_text_model,
            )
        )

    # Zanjirni oxiridan boshiga o'raymiz: primary -> secondary -> tertiary
    gen: TextGenerator = chain[-1]
    for prev in reversed(chain[:-1]):
        gen = FallbackTextGenerator(prev, gen)
    return gen


def get_vision_analyzer() -> VisionAnalyzer:
    settings = get_settings()
    groq = GroqVisionAnalyzer()
    if settings.vision_provider.lower() == "gemini" and settings.gemini_api_key:
        gemini = GeminiVisionAnalyzer(
            api_key=settings.gemini_api_key,
            model=settings.gemini_vision_model,
        )
        return FallbackVisionAnalyzer(gemini, groq)
    return groq


def get_stt() -> SpeechToText:
    return GroqSpeechToText()
