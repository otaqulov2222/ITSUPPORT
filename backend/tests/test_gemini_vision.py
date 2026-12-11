from __future__ import annotations

import asyncio
import base64
import io
import json
from types import SimpleNamespace

import httpx
import pytest
from PIL import Image

from app.ai.providers import factory
from app.ai.providers.base import TextGenerator, TextResult, VisionAnalyzer, VisionResult
from app.ai.providers.gemini_provider import GeminiError, GeminiTextGenerator, GeminiVisionAnalyzer
from app.ai.providers.groq_provider import GroqTextGenerator, GroqVisionAnalyzer

PROMPT = "TEST PROMPT"


def _png_bytes(size: tuple[int, int] = (120, 200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, "white").save(buf, format="PNG")
    return buf.getvalue()


def _ok_body(text: str, *, prompt: int = 1000, out: int = 200) -> dict:
    return {
        "candidates": [{"content": {"role": "model", "parts": [{"text": text}]}, "finishReason": "STOP"}],
        "usageMetadata": {"promptTokenCount": prompt, "candidatesTokenCount": out},
    }


def _analyzer(handler, *, model: str = "gemini-2.5-flash") -> GeminiVisionAnalyzer:
    return GeminiVisionAnalyzer(
        api_key="test-key",
        model=model,
        transport=httpx.MockTransport(handler),
    )


def _run(analyzer: GeminiVisionAnalyzer, image: bytes | None = None) -> VisionResult:
    return asyncio.run(
        analyzer.analyze_image(
            image_bytes=image or _png_bytes(),
            mime_type="image/png",
            prompt=PROMPT,
        )
    )


def test_request_shape_matches_gemini_rest_api() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-goog-api-key")
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json=_ok_body("KOD: EMPTY_GRID"))

    _run(_analyzer(handler))

    assert seen["url"].endswith("/models/gemini-2.5-flash:generateContent")
    assert seen["key"] == "test-key"
    body = seen["body"]
    parts = body["contents"][0]["parts"]
    assert parts[0] == {"text": PROMPT}
    assert parts[1]["inline_data"]["mime_type"] == "image/jpeg"
    decoded = base64.b64decode(parts[1]["inline_data"]["data"])
    assert decoded[:2] == b"\xff\xd8"  # JPEG SOI
    assert body["generationConfig"]["temperature"] == 0.15
    assert body["generationConfig"]["thinkingConfig"] == {"thinkingBudget": 0}


def test_thinking_not_disabled_for_non_flash_models() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json=_ok_body("ok"))

    _run(_analyzer(handler, model="gemini-2.5-pro"))
    assert "thinkingConfig" not in seen["body"]["generationConfig"]


def test_parses_text_usage_and_provider() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_ok_body("KOD: ROUTER\n📋 «Router»", prompt=1234, out=56))

    result = _run(_analyzer(handler))
    assert result.description == "KOD: ROUTER\n📋 «Router»"
    assert result.provider == "gemini"
    assert result.model == "gemini-2.5-flash"
    assert result.input_tokens == 1234
    assert result.output_tokens == 56
    assert result.unclear is False


def test_thought_parts_are_skipped() -> None:
    body = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {"text": "internal reasoning", "thought": True},
                        {"text": "final answer"},
                    ]
                }
            }
        ]
    }

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=body)

    assert _run(_analyzer(handler)).description == "final answer"


def test_unclear_marker_sets_flag() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_ok_body("Matn aniq emas"))

    assert _run(_analyzer(handler)).unclear is True


def test_repeated_characters_are_collapsed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_ok_body("7" * 60))

    text = _run(_analyzer(handler)).description
    assert text == "777…"


def test_retries_once_on_429_with_short_delay(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = {"n": 0}
    sleeps: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    monkeypatch.setattr(asyncio, "sleep", fake_sleep)

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(
                429,
                json={"error": {"code": 429, "message": "Please retry in 1s.",
                                "details": [{"retryDelay": "1s"}]}},
            )
        return httpx.Response(200, json=_ok_body("KOD: BSOD"))

    result = _run(_analyzer(handler))
    assert calls["n"] == 2
    assert sleeps == [1.5]  # 1s + 0.5s zaxira
    assert result.description == "KOD: BSOD"


def test_long_quota_wait_is_not_retried() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(
            429,
            text='{"error": {"message": "Please retry in 3600s.", "details": [{"retryDelay": "3600s"}]}}',
        )

    with pytest.raises(GeminiError, match="429"):
        _run(_analyzer(handler))
    assert calls["n"] == 1


def test_http_error_raises() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": {"message": "bad image"}})

    with pytest.raises(GeminiError, match="400"):
        _run(_analyzer(handler))


def test_blocked_response_raises_with_reason() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"promptFeedback": {"blockReason": "SAFETY"}})

    with pytest.raises(GeminiError, match="SAFETY"):
        _run(_analyzer(handler))


def test_missing_key_raises_without_request() -> None:
    def handler(request: httpx.Request) -> httpx.Response:  # pragma: no cover - must not be called
        raise AssertionError("request should not be sent without a key")

    analyzer = GeminiVisionAnalyzer(api_key="", model="gemini-2.5-flash", transport=httpx.MockTransport(handler))
    with pytest.raises(GeminiError, match="GEMINI_API_KEY"):
        _run(analyzer)


class _Fixed(VisionAnalyzer):
    def __init__(self, result: VisionResult | Exception) -> None:
        self.result = result
        self.calls = 0

    async def analyze_image(self, *, image_bytes: bytes, mime_type: str, prompt: str) -> VisionResult:
        self.calls += 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


def test_fallback_uses_secondary_when_primary_fails() -> None:
    primary = _Fixed(GeminiError("quota"))
    secondary_result = VisionResult(description="KOD: OTHER", provider="groq")
    secondary = _Fixed(secondary_result)
    chain = factory.FallbackVisionAnalyzer(primary, secondary)

    result = _run_chain(chain)
    assert result is secondary_result
    assert primary.calls == 1 and secondary.calls == 1


def test_fallback_skips_secondary_when_primary_succeeds() -> None:
    primary_result = VisionResult(description="KOD: ROUTER", provider="gemini")
    primary = _Fixed(primary_result)
    secondary = _Fixed(VisionResult(description="unused", provider="groq"))
    chain = factory.FallbackVisionAnalyzer(primary, secondary)

    assert _run_chain(chain) is primary_result
    assert secondary.calls == 0


def _run_chain(chain: VisionAnalyzer) -> VisionResult:
    return asyncio.run(chain.analyze_image(image_bytes=_png_bytes(), mime_type="image/png", prompt=PROMPT))


def _patch_settings(monkeypatch: pytest.MonkeyPatch, **values) -> None:
    base = dict(vision_provider="groq", gemini_api_key="", gemini_vision_model="gemini-2.5-flash")
    base.update(values)
    monkeypatch.setattr(factory, "get_settings", lambda: SimpleNamespace(**base))


def test_factory_default_is_groq(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch, vision_provider="groq", gemini_api_key="k")
    assert isinstance(factory.get_vision_analyzer(), GroqVisionAnalyzer)


def test_factory_gemini_without_key_stays_on_groq(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch, vision_provider="gemini", gemini_api_key="")
    assert isinstance(factory.get_vision_analyzer(), GroqVisionAnalyzer)


def test_factory_gemini_with_key_builds_fallback_chain(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch, vision_provider="gemini", gemini_api_key="real-key")
    analyzer = factory.get_vision_analyzer()
    assert isinstance(analyzer, factory.FallbackVisionAnalyzer)
    assert isinstance(analyzer.primary, GeminiVisionAnalyzer)
    assert analyzer.primary.api_key == "real-key"
    assert analyzer.primary.model == "gemini-2.5-flash"
    assert isinstance(analyzer.secondary, GroqVisionAnalyzer)


def test_groq_vision_still_parses_and_tags_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    """Groq vision yo'li umumiy rasm yordamchilariga o'tkazilgandan keyin ham ishlashi kerak."""
    from app.ai.providers import groq_provider

    real_async_client = httpx.AsyncClient

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert body["model"] == "qwen/qwen3.8-27b"
        assert body["messages"][0]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "KOD: ROUTER\n📋 «Router»"}}],
                "usage": {"prompt_tokens": 321, "completion_tokens": 45},
            },
        )

    def client_factory(**kwargs):
        return real_async_client(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(groq_provider.httpx, "AsyncClient", client_factory)

    analyzer = GroqVisionAnalyzer(api_key="k", model="qwen/qwen3.8-27b")
    result = _run(analyzer)  # type: ignore[arg-type]
    assert result.provider == "groq"
    assert result.description == "KOD: ROUTER\n📋 «Router»"
    assert result.input_tokens == 321
    assert result.output_tokens == 45
    assert result.unclear is False


def test_gemini_text_generator_sends_system_and_parses_reply() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json=_ok_body("Printer kabelini tekshiring.", prompt=50, out=12))

    gen = GeminiTextGenerator(
        api_key="test-key",
        model="gemini-3.5-flash-lite",
        transport=httpx.MockTransport(handler),
    )
    res = asyncio.run(
        gen.generate(
            system="Siz IT yordamchisiz.",
            messages=[
                {"role": "user", "content": "Printer ishlamayapti"},
                {"role": "assistant", "content": "Qaysi printer?"},
                {"role": "user", "content": "XP-58"},
            ],
        )
    )
    assert seen["url"].endswith("/models/gemini-3.5-flash-lite:generateContent")
    assert seen["body"]["systemInstruction"] == {"parts": [{"text": "Siz IT yordamchisiz."}]}
    assert [c["role"] for c in seen["body"]["contents"]] == ["user", "model", "user"]
    assert res.text == "Printer kabelini tekshiring."
    assert res.provider == "gemini"
    assert res.input_tokens == 50
    assert res.output_tokens == 12


class _FixedText(TextGenerator):
    def __init__(self, result: TextResult | Exception) -> None:
        self.result = result
        self.calls = 0

    async def generate(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 800,
    ) -> TextResult:
        self.calls += 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


def test_fallback_text_generator_switches_on_error() -> None:
    primary = _FixedText(RuntimeError("429"))
    sec_res = TextResult(text="Zaxira javob", model="gemini-3.5-flash-lite", provider="gemini")
    secondary = _FixedText(sec_res)
    chain = factory.FallbackTextGenerator(primary, secondary)

    res = asyncio.run(chain.generate(system="sys", messages=[{"role": "user", "content": "hi"}]))
    assert res is sec_res
    assert primary.calls == 1 and secondary.calls == 1


def test_factory_text_adds_gemini_fallback_when_key_present(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        factory,
        "get_settings",
        lambda: SimpleNamespace(
            ai_provider="groq",
            gemini_api_key="real-key",
            gemini_text_model="gemini-3.5-flash-lite",
        ),
    )
    gen = factory.get_text_generator()
    assert isinstance(gen, factory.FallbackTextGenerator)
    assert isinstance(gen.primary, GroqTextGenerator)
    assert isinstance(gen.secondary, GeminiTextGenerator)

