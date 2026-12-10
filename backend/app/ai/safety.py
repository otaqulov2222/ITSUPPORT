"""Xodimga zarar yetkazishi mumkin bo'lgan tavsiyalarni xavfsiz qadam bilan almashtirish.

Dorixona xodimlari kompyuterni kam biladi. Ular Ctrl+Shift+Esc orqali dasturlarni
o'chirib yuborishi, drayver yoki fayllarni o'chirishi, kompyuterni majburan o'chirishi
mumkin. Shuning uchun bunday qadamlar AI javobidan ham, KB'dan ham chiqarib tashlanadi.
"""

from __future__ import annotations

import re

_RISKY = re.compile(
    r"ctrl\s*\+?\s*(?:shift|alt)"
    r"|alt\s*\+\s*f4"
    r"|dispetcher|диспетчер|task\s*manager"
    r"|vazifalar\s+oyna|vazifani?\s+(?:to['’`]?xtat|tugat|yop)|vazifa\w*\s+(?:to['’`]?xtat|tugat)"
    r"|jarayon|процесс"
    r"|завершит\w*\s+(?:программ|процесс|задач)"
    r"|\bcpu\b|\bram\b|xotira|memory"
    r"|uninstall|o['’`]?chirib\s+tashla|удалит\w*\s+(?:драйвер|программ)"
    r"|переустан|qayta\s+o['’`]?rnat|formatla|\bformat\b"
    r"|drayver|driver|device\s*manager|реестр|registry|reestr|\bbios\b"
    r"|ushlab\s+turing|uzoq\s+bosing|majburiy\s+o['’`]?chir|majburan|принудительн"
    r"|fayl\w*\s+(?:ni\s+)?o['’`]?chir|papka\w*\s+(?:ni\s+)?o['’`]?chir",
    re.IGNORECASE,
)

_PREFIX = re.compile(r"^\s*(?:\d+[.)]\s+|[-•*]\s+)?")

SAFE_RESTART_UZ = (
    "Yana qotsa yoki sekinlashsa: kompyuterni qayta yoqing (Boshlash → Quvvat → Qayta yuklash). "
    "Avval saqlanmagan ish yoki chek bo'lsa, uni tugating."
)
SAFE_RESTART_RU = (
    "Если снова зависнет или тормозит: перезагрузите компьютер (Пуск → Выключение → Перезагрузка). "
    "Сначала сохраните работу и дождитесь окончания чека, если они есть."
)


def is_risky(text: str) -> bool:
    return bool(text and _RISKY.search(text))


def apply_safety_filter(text: str, lang: str = "uz") -> str:
    """Xavfli qatorlarni xavfsiz qayta yoqish qadami bilan almashtiradi.

    Qadam raqami (1. / 2. / - ) saqlanadi. Bir nechta xavfli qator bo'lsa,
    xavfsiz qadam faqat bir marta qo'yiladi.
    """
    if not is_risky(text):
        return text
    safe = SAFE_RESTART_RU if lang == "ru" else SAFE_RESTART_UZ
    out: list[str] = []
    replaced = False
    for line in text.splitlines():
        if _RISKY.search(line):
            if replaced:
                continue
            prefix = _PREFIX.match(line).group(0)
            out.append(f"{prefix}{safe}")
            replaced = True
        else:
            out.append(line)
    return "\n".join(out).strip()
