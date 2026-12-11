"""Tasdiqlangan muammo → javob bazasi.

Barcha aniq yechimlar `playbook.json` faylida turadi. Bot shu fayldan
muammoni topadi va xodim tasdiqlagan matnni LLM ga tayanmasdan aynan
shu holda beradi. Yangi holat qo'shish — JSON ga bitta yozuv qo'shish.

Yozuv tuzilishi:
  id            — noyob nom (majburiy)
  match         — moslik qoidalari ro'yxati (majburiy). Har bir element:
                    "matn"                      — kichik harflarga o'tkazilgan matn ichida bor bo'lishi
                    {"re": "..."}               — regex (kichik harfli matn ustida)
                    {"all": [...]}              — ro'yxatdagi barchasi birga bo'lishi kerak
                    {"fn": "print_queue_issue"} — maxsus funksiya
                 Yozuvlardan biri mos kelsa, shu yozuv tanlanadi (fayldagi tartib bo'yicha).
  answer_uz     — o'zbekcha javob (majburiy)
  answer_ru     — ruscha javob (ixtiyoriy; bo'lmasa answer_uz ishlatiladi)
  code          — vision modeli uchun xato kodi (ixtiyoriy, noyob)
  cue           — kod bo'yicha javobda ko'rsatiladigan xato matni (code bo'lsa majburiy)
  vision_hint   — vision modeliga ko'rsatma: ekranda nimani qidirish kerak (code bo'lsa majburiy)
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable

from app.ai.visual_guides import is_print_queue_issue

PLAYBOOK_PATH = Path(__file__).with_name("playbook.json")

_FUNCTIONS: dict[str, Callable[[str], bool]] = {
    "print_queue_issue": is_print_queue_issue,
}


class PlaybookError(ValueError):
    """playbook.json noto'g'ri bo'lsa."""


Clause = tuple[str, Any]


@dataclass(frozen=True)
class Entry:
    id: str
    clauses: tuple[Clause, ...]
    answer_uz: str
    answer_ru: str | None
    code: str | None
    cue: str | None
    vision_hint: str | None

    def answer(self, lang: str) -> str:
        if lang == "ru" and self.answer_ru:
            return self.answer_ru
        return self.answer_uz


def _compile_clause(raw: Any, entry_id: str) -> Clause:
    if isinstance(raw, str):
        if not raw.strip():
            raise PlaybookError(f"{entry_id}: bo'sh matn moslik qoidasi")
        return ("sub", raw.lower())
    if isinstance(raw, dict):
        if "re" in raw:
            try:
                return ("re", re.compile(str(raw["re"])))
            except re.error as exc:
                raise PlaybookError(f"{entry_id}: noto'g'ri regex: {exc}") from exc
        if "all" in raw:
            items = raw["all"]
            if not isinstance(items, list) or not items:
                raise PlaybookError(f"{entry_id}: 'all' bo'sh bo'lmasligi kerak")
            return ("all", tuple(_compile_clause(x, entry_id) for x in items))
        if "fn" in raw:
            name = raw["fn"]
            if name not in _FUNCTIONS:
                raise PlaybookError(f"{entry_id}: noma'lum funksiya '{name}'")
            return ("fn", _FUNCTIONS[name])
    raise PlaybookError(f"{entry_id}: noto'g'ri moslik qoidasi: {raw!r}")


def _clause_matches(clause: Clause, text: str, low: str) -> bool:
    kind, value = clause
    if kind == "sub":
        return value in low
    if kind == "re":
        return bool(value.search(low))
    if kind == "all":
        return all(_clause_matches(c, text, low) for c in value)
    if kind == "fn":
        return bool(value(text))
    return False


def parse_playbook(data: dict[str, Any]) -> tuple[Entry, ...]:
    raw_entries = data.get("entries")
    if not isinstance(raw_entries, list) or not raw_entries:
        raise PlaybookError("playbook: 'entries' ro'yxati bo'sh bo'lmasligi kerak")

    entries: list[Entry] = []
    seen_ids: set[str] = set()
    seen_codes: set[str] = set()
    for item in raw_entries:
        entry_id = str(item.get("id") or "").strip()
        if not entry_id:
            raise PlaybookError("playbook: yozuvda 'id' yo'q")
        if entry_id in seen_ids:
            raise PlaybookError(f"playbook: takroriy id '{entry_id}'")
        seen_ids.add(entry_id)

        match = item.get("match")
        if not isinstance(match, list) or not match:
            raise PlaybookError(f"{entry_id}: 'match' bo'sh bo'lmasligi kerak")
        clauses = tuple(_compile_clause(m, entry_id) for m in match)

        answer_uz = str(item.get("answer_uz") or "").strip()
        if not answer_uz:
            raise PlaybookError(f"{entry_id}: 'answer_uz' bo'sh")
        answer_ru = str(item.get("answer_ru") or "").strip() or None

        code = str(item.get("code") or "").strip().upper() or None
        cue = str(item.get("cue") or "").strip() or None
        vision_hint = str(item.get("vision_hint") or "").strip() or None
        if code:
            if code in seen_codes:
                raise PlaybookError(f"playbook: takroriy code '{code}'")
            seen_codes.add(code)
            if not cue or not vision_hint:
                raise PlaybookError(f"{entry_id}: 'code' bo'lsa 'cue' va 'vision_hint' majburiy")

        entries.append(
            Entry(
                id=entry_id,
                clauses=clauses,
                answer_uz=answer_uz,
                answer_ru=answer_ru,
                code=code,
                cue=cue,
                vision_hint=vision_hint,
            )
        )
    return tuple(entries)


def load_playbook(path: Path = PLAYBOOK_PATH) -> tuple[Entry, ...]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PlaybookError(f"playbook faylini o'qib bo'lmadi: {exc}") from exc
    return parse_playbook(data)


@lru_cache(maxsize=1)
def _entries() -> tuple[Entry, ...]:
    return load_playbook()


def all_entries() -> tuple[Entry, ...]:
    return _entries()


def find_entry(text: str) -> Entry | None:
    """Matn bo'yicha birinchi mos yozuvni qaytaradi."""
    raw = text or ""
    low = raw.lower()
    if not low.strip():
        return None
    for entry in _entries():
        if any(_clause_matches(c, raw, low) for c in entry.clauses):
            return entry
    return None


def find_by_code(code: str | None) -> Entry | None:
    if not code:
        return None
    key = code.strip().upper()
    for entry in _entries():
        if entry.code == key:
            return entry
    return None


def entry_by_id(entry_id: str) -> Entry:
    for entry in _entries():
        if entry.id == entry_id:
            return entry
    raise PlaybookError(f"playbook: id '{entry_id}' topilmadi")


def code_cues() -> dict[str, str]:
    return {e.code: e.cue for e in _entries() if e.code and e.cue}


def vision_code_lines() -> list[str]:
    """Vision promptiga kiradigan kod ro'yxati (faqat code bor yozuvlar)."""
    return [f"- {e.code} — {e.vision_hint}" for e in _entries() if e.code and e.vision_hint]
