from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.knowledge import KnowledgeArticle


_STOP_WORDS = {
    "kompyuter", "kompyuterda", "dastur", "dasturda", "ishlamayapti", "ishlamayabdi",
    "qolayabdi", "qolayapti", "kerak", "bilan", "uchun", "qilib", "nima", "qanday",
    "bolsa", "ozidan", "ochib", "yordam", "bering", "iltimos", "menga", "bizda",
    "xato", "muammo", "chiqayapti", "chiqayabdi", "chiqdi", "bo'ldi", "boldi",
}


def _tokens(text: str) -> set[str]:
    raw = "".join(ch.lower() if ch.isalnum() or ch.isspace() else " " for ch in text)
    return {t for t in raw.split() if len(t) >= 3 and t not in _STOP_WORDS}


async def retrieve_articles(db: AsyncSession, query: str, limit: int = 3) -> list[KnowledgeArticle]:
    q = query.strip()
    if not q:
        return []

    tokens = list(_tokens(q))[:8]
    stmt = select(KnowledgeArticle).where(
        KnowledgeArticle.deleted_at.is_(None),
        KnowledgeArticle.status == "APPROVED",
    )
    result = await db.execute(stmt)
    articles = list(result.scalars().all())
    if not articles:
        return []

    scored: list[tuple[int, KnowledgeArticle]] = []
    q_tokens = _tokens(q)
    for article in articles:
        blob = " ".join(
            filter(
                None,
                [
                    article.title,
                    article.category,
                    article.problem,
                    article.symptoms,
                    " ".join(article.related_software or []),
                ],
            )
        ).lower()
        score = sum(1 for t in q_tokens if t in blob)
        qlow = q.lower()
        # Strong boost for FOM — primary pharmacy software
        if "fom" in qlow and (
            article.category.upper() == "FOM"
            or "fom" in (article.title or "").lower()
            or any("fom" in str(s).lower() for s in (article.related_software or []))
        ):
            score += 8
        for soft in ("f-apteka", "printer", "chek", "internet", "kassa", "fiscal", "smena", "fiskal", "mcr3500", "f-kassa"):
            if soft in qlow and soft in blob:
                score += 2
        if any(x in qlow for x in ("фискализ", "fiskallas", "fiskaliz", "фискального")):
            if "fiscal" in blob or "fiskal" in blob or "mcr3500" in blob:
                score += 12
        if score >= 2:
            scored.append((score, article))

    scored.sort(key=lambda x: x[0], reverse=True)
    if scored:
        return [a for _, a in scored[:limit]]
    return []


def format_kb_context(articles: list[KnowledgeArticle]) -> str:
    if not articles:
        return "Tasdiqlangan KB maqola topilmadi."
    parts = []
    for i, a in enumerate(articles, 1):
        steps = a.steps or []
        step_text = "\n".join(f"  - {s}" for s in steps) if steps else ""
        parts.append(
            f"[{i}] {a.title} ({a.category})\n"
            f"Muammo: {a.problem or '-'}\n"
            f"Yechim: {a.solution}\n"
            f"Qadamlar:\n{step_text}"
        )
    return "\n\n".join(parts)
