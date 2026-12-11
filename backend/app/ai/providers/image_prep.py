"""Vision providerlari uchun umumiy rasm va javob yordamchilari."""

from __future__ import annotations

import io
import re

from PIL import Image

# Vision uchun rasm eng uzun tomoni. 768 da F-Kassa dialog matni o'qilmay qolardi
# (720x1280 foto 432x768 ga tushib ketardi). Kichik skrinshotlar shu o'lchamgacha kattalashtiriladi.
VISION_MAX_SIDE = 1280

_UNCLEAR_MARKERS = ("aniq emas", "ko'rinmayapti", "unclear", "cannot read", "o'qib bo'lmadi")


def prepare_image(image_bytes: bytes, mime_type: str) -> tuple[bytes, str]:
    """Rasmni RGB JPEG ga aylantirib, eng uzun tomonini VISION_MAX_SIDE ga keltiradi.

    Rasmni ochib bo'lmasa, asl bayt va mime o'zgarishsiz qaytariladi.
    """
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
            return buf.getvalue(), "image/jpeg"
    except Exception:
        return image_bytes, mime_type


def collapse_repeats(text: str) -> str:
    """Model bir belgini (masalan raqamni) cheksiz takrorlasa, uni qisqartiradi."""
    return re.sub(r"(.)\1{11,}", lambda m: m.group(1) * 3 + "…", text)


def is_unclear(text: str) -> bool:
    lowered = text.lower()
    return any(marker in lowered for marker in _UNCLEAR_MARKERS)


def error_lines(text: str) -> list[str]:
    lines = [
        line.strip("-• ").strip()
        for line in text.splitlines()
        if "error" in line.lower() or "xato" in line.lower() or "ошиб" in line.lower()
    ]
    return lines[:10]
