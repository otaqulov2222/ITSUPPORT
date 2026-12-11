"""Barcha qadamlarni 1 ta chiroyli rasm-kartochkaga yig'ib chizuvchi modul."""

from __future__ import annotations

import hashlib
import re
import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

_CARD_VERSION = "v2"
_PREFIX_RE = re.compile(r"^(?:\d+\s*[-–.]?\s*qadam\s*:\s*|шаг\s*\d+\s*:\s*|\d+\s*[.)]\s*)", re.IGNORECASE)
_FONTS_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"

# VaksinaMed rang palitrasi
_BG = (244, 248, 248)
_HEADER_BG = (15, 118, 110)       # teal-700
_HEADER_ACCENT = (20, 184, 166)   # teal-500
_CARD_BG = (255, 255, 255)
_CARD_BORDER = (218, 232, 230)
_BADGE_BG = (15, 118, 110)
_TEXT_DARK = (15, 23, 42)
_TEXT_MUTED = (71, 85, 105)
_WHITE = (255, 255, 255)


def _font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    bundled = _FONTS_DIR / ("arialbd.ttf" if bold else "arial.ttf")
    for candidate in (
        bundled,
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
    ):
        if candidate.is_file():
            try:
                return ImageFont.truetype(str(candidate), size=size)
            except OSError:
                pass
    return ImageFont.load_default(size=size)


def _clean_step_text(text: str) -> str:
    return _PREFIX_RE.sub("", (text or "").strip()).strip()


def _wrap_lines(text: str, width: int = 44) -> list[str]:
    lines: list[str] = []
    for para in text.splitlines():
        para = para.strip()
        if not para:
            continue
        lines.extend(textwrap.wrap(para, width=width) or [para])
    return lines or [""]


def render_guide_card(
    *,
    guide_id: str,
    title: str,
    steps: list[str],
    lang: str,
    out_dir: Path,
) -> Path:
    """1, 2, 3... qadamlarni bitta tartibli PNG kartochkaga chizadi va keshlaydi."""
    clean_steps = [_clean_step_text(s) for s in steps if (s or "").strip()]
    sig = hashlib.sha1(
        f"{_CARD_VERSION}|{guide_id}|{lang}|{title}|{'|'.join(clean_steps)}".encode("utf-8")
    ).hexdigest()[:10]
    cards_dir = out_dir / "_cards"
    cards_dir.mkdir(parents=True, exist_ok=True)
    out_path = cards_dir / f"{guide_id}_{lang}_{sig}.png"
    if out_path.is_file():
        return out_path

    w = 1080
    pad_x = 48
    header_h = 168
    footer_h = 74
    step_gap = 18
    badge_d = 54
    line_h = 34

    font_brand = _font(22, bold=True)
    font_title = _font(36, bold=True)
    font_num = _font(28, bold=True)
    font_step = _font(26)
    font_footer = _font(21)

    wrapped_steps = [_wrap_lines(s, width=42) for s in clean_steps]
    card_heights = [max(88, 28 * 2 + len(lines) * line_h) for lines in wrapped_steps]
    body_h = sum(card_heights) + step_gap * max(0, len(card_heights) - 1)
    total_h = header_h + 34 + body_h + 34 + footer_h

    img = Image.new("RGB", (w, total_h), _BG)
    draw = ImageDraw.Draw(img)

    # Yuqori brend paneli
    draw.rectangle([0, 0, w, header_h], fill=_HEADER_BG)
    draw.rectangle([0, header_h - 6, w, header_h], fill=_HEADER_ACCENT)
    draw.text((pad_x, 28), "VAKSINAMED IT SUPPORT", fill=(204, 251, 241), font=font_brand)

    title_lines = _wrap_lines(title, width=34)[:2]
    ty = 66 if len(title_lines) == 1 else 58
    for line in title_lines:
        draw.text((pad_x, ty), line, fill=_WHITE, font=font_title)
        ty += 44

    # Qadamlar (1, 2, 3, ...)
    y = header_h + 34
    for idx, (lines, ch) in enumerate(zip(wrapped_steps, card_heights), start=1):
        box = [pad_x, y, w - pad_x, y + ch]
        draw.rounded_rectangle(box, radius=18, fill=_CARD_BG, outline=_CARD_BORDER, width=2)

        # Raqamli doira
        bx = pad_x + 24
        by = y + (ch - badge_d) // 2
        draw.ellipse([bx, by, bx + badge_d, by + badge_d], fill=_BADGE_BG)
        num_str = str(idx)
        nb = draw.textbbox((0, 0), num_str, font=font_num)
        nw, nh = nb[2] - nb[0], nb[3] - nb[1]
        draw.text(
            (bx + (badge_d - nw) // 2, by + (badge_d - nh) // 2 - nb[1]),
            num_str,
            fill=_WHITE,
            font=font_num,
        )

        # Qadam matni
        tx = bx + badge_d + 24
        text_block_h = len(lines) * line_h
        ly = y + (ch - text_block_h) // 2
        for line in lines:
            draw.text((tx, ly), line, fill=_TEXT_DARK, font=font_step)
            ly += line_h

        y += ch + step_gap

    # Pastki kontakt qatori
    fy = total_h - footer_h
    draw.line([(pad_x, fy), (w - pad_x, fy)], fill=_CARD_BORDER, width=2)
    footer_text = (
        "Yordam: @Abduraximovkozim   •   +998 94 645 49 53"
        if lang != "ru"
        else "Поддержка: @Abduraximovkozim   •   +998 94 645 49 53"
    )
    draw.text((pad_x, fy + 24), footer_text, fill=_TEXT_MUTED, font=font_footer)

    img.save(out_path, format="PNG", optimize=True)
    return out_path
