from __future__ import annotations

import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai import playbook
from app.ai.gemini_limits import PACIFIC, WINDOW_DAYS, build_gemini_limits_report, limit_for
from app.ai.providers.cloudflare_provider import estimate_neurons
from app.api.deps import get_access_context, require_permission
from app.core.config import get_settings
from app.db.models.knowledge import AiUsageLog
from app.db.models.support import Message
from app.db.session import get_db
from app.domain.enums import PermissionCode
from app.schemas.support import StatsOverviewOut
from app.services import stats as stats_service
from app.services.rbac import AccessContext

router = APIRouter(prefix="/stats", tags=["stats"])

# Groq 429 xabari: "Rate limit reached for model `qwen/qwen3.8-27b` ... on tokens per day (TPD): Limit 200000, ..."
_GROQ_TPD_RE = re.compile(
    r"for model `([^`]+)`[\s\S]*?tokens per day \(TPD\):\s*Limit\s+(\d+)", re.IGNORECASE
)
# Gemini 429 xabari: "quotaId": "...PerDay...", ... "quotaValue": "20"
_GEMINI_QUOTA_RE = re.compile(r'"quotaId":\s*"([^"]+)"[\s\S]*?"quotaValue":\s*"?(\d+)"?', re.IGNORECASE)

_GROQ_DEFAULT_TPD = 200_000  # Groq 429 xabaridan tasdiqlangan (qwen3.8-27b, TPD)


def _human_error_reason(raw: str | None) -> str:
    low = (raw or "").lower()
    if "429" in low or "rate_limit" in low or "tpd" in low or "quota" in low:
        return "Kunlik yoki daqiqalik token limiti tugagan (429)"
    if "402" in low or "payment_method" in low:
        return "Hisobda balans yo'q / to'lov usuli ulanmagan (402)"
    if "404" in low or "no longer available" in low:
        return "Model topilmadi yoki eskirgan (404)"
    if "503" in low or "unavailable" in low or "high demand" in low:
        return "AI serveri vaqtincha band (503)"
    if "timeout" in low or "timed out" in low:
        return "Javob vaqti tugadi (timeout)"
    return (raw or "Noma'lum xatolik")[:140]


def _fmt_int(n: int | float) -> str:
    return f"{int(n):,}".replace(",", " ")


def _limit_from_errors(errors: list[AiUsageLog], provider: str) -> dict[str, Any] | None:
    """Eng so'nggi 429 xabaridan rasmiy limit qiymatini ajratib oladi (yangi → eski tartibda)."""
    for row in errors:
        if row.provider != provider or not row.error:
            continue
        if provider == "groq":
            m = _GROQ_TPD_RE.search(row.error)
            if m:
                return {
                    "model": m.group(1),
                    "limit": int(m.group(2)),
                    "source": f"Groq 429 xabari ({row.created_at:%d.%m %H:%M})",
                }
        if provider == "gemini":
            m = _GEMINI_QUOTA_RE.search(row.error)
            if m and "PerDay" in m.group(1):
                return {
                    "model": None,
                    "limit": int(m.group(2)),
                    "source": f"Gemini 429 xabari ({row.created_at:%d.%m %H:%M})",
                }
    return None


@router.get("/overview", response_model=StatsOverviewOut)
async def overview(
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    return await stats_service.build_overview(db, access)


@router.get("/gemini-limits")
async def gemini_limits(
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(require_permission(PermissionCode.AUDIT_READ)),
) -> dict[str, Any]:
    """AI Studio «Rate Limit» jadvalining bizning trafik bo'yicha 28 kunlik analogi."""
    now = datetime.now(timezone.utc)
    # Pacific kun chegarasi uchun bir kun zaxira bilan olamiz
    since = now - timedelta(days=WINDOW_DAYS + 1)
    rows = (
        await db.execute(
            select(
                AiUsageLog.model,
                AiUsageLog.created_at,
                AiUsageLog.input_tokens,
                AiUsageLog.output_tokens,
            ).where(
                AiUsageLog.provider == "gemini",
                AiUsageLog.status == "ok",
                AiUsageLog.created_at >= since,
            )
        )
    ).all()
    report = build_gemini_limits_report(
        ((r.model, r.created_at, r.input_tokens or 0, r.output_tokens or 0) for r in rows),
        now=now,
    )
    report["now_pt"] = now.astimezone(PACIFIC).isoformat()
    return report


@router.get("/ai-status")
async def ai_status(
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(require_permission(PermissionCode.AUDIT_READ)),
) -> dict[str, Any]:
    """Bot holati, AI provayderlar token/so'rov sarfi, real limitlar va to'xtalishlar tarixi."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    recent_window = now - timedelta(minutes=30)

    # Bugun: provayder + model bo'yicha muvaffaqiyatli so'rovlar
    today_rows = (
        await db.execute(
            select(
                AiUsageLog.provider,
                AiUsageLog.model,
                func.count(AiUsageLog.id).label("reqs"),
                func.sum(AiUsageLog.input_tokens).label("in_tok"),
                func.sum(AiUsageLog.output_tokens).label("out_tok"),
                func.avg(AiUsageLog.latency_ms).label("avg_lat"),
            )
            .where(AiUsageLog.created_at >= today_start, AiUsageLog.status == "ok")
            .group_by(AiUsageLog.provider, AiUsageLog.model)
        )
    ).all()
    per_model: dict[tuple[str, str], dict[str, int]] = {
        (r.provider, r.model): {
            "reqs": int(r.reqs or 0),
            "in": int(r.in_tok or 0),
            "out": int(r.out_tok or 0),
            "avg_lat": int(r.avg_lat or 0),
        }
        for r in today_rows
    }

    def _sum_provider(pid: str) -> dict[str, int]:
        items = [v for (p, _), v in per_model.items() if p == pid]
        reqs = sum(v["reqs"] for v in items)
        lat_total = sum(v["avg_lat"] * v["reqs"] for v in items)
        return {
            "reqs": reqs,
            "in": sum(v["in"] for v in items),
            "out": sum(v["out"] for v in items),
            "avg_lat": int(lat_total / reqs) if reqs else 0,
        }

    today_err_rows = (
        await db.execute(
            select(AiUsageLog.provider, func.count(AiUsageLog.id).label("errs"))
            .where(AiUsageLog.created_at >= today_start, AiUsageLog.status != "ok")
            .group_by(AiUsageLog.provider)
        )
    ).all()
    errs_by_prov = {r.provider: int(r.errs or 0) for r in today_err_rows}

    total_rows = (
        await db.execute(
            select(
                AiUsageLog.provider,
                func.sum(AiUsageLog.input_tokens + AiUsageLog.output_tokens).label("tot_tok"),
                func.max(AiUsageLog.created_at).label("last_ok"),
            )
            .where(AiUsageLog.status == "ok")
            .group_by(AiUsageLog.provider)
        )
    ).all()
    total_by_prov = {
        r.provider: {"tot_tok": int(r.tot_tok or 0), "last_ok": r.last_ok} for r in total_rows
    }

    # So'nggi 50 ta xato: 15 tasi tarix jadvaliga, hammasi limit qiymatini aniqlashga
    error_rows = (
        await db.execute(
            select(AiUsageLog)
            .where(AiUsageLog.status != "ok")
            .order_by(desc(AiUsageLog.created_at))
            .limit(50)
        )
    ).scalars().all()
    incident_rows = error_rows[:15]

    last_err_by_prov: dict[str, AiUsageLog] = {}
    for inc in error_rows:
        if inc.provider not in last_err_by_prov:
            last_err_by_prov[inc.provider] = inc

    def _status(pid: str, configured: bool, standby: str | None) -> str:
        if not configured or standby:
            return "standby"
        last_err = last_err_by_prov.get(pid)
        last_ok = total_by_prov.get(pid, {}).get("last_ok")
        if last_err and last_err.created_at >= recent_window and (
            not last_ok or last_err.created_at > last_ok
        ):
            low = (last_err.error or "").lower()
            return "rate_limited" if ("429" in low or "rate_limit" in low) else "error"
        return "active"

    def _base(pid: str, name: str, role: str, configured: bool, models: list[str],
              standby: str | None = None) -> dict[str, Any]:
        t = _sum_provider(pid)
        tot = total_by_prov.get(pid, {"tot_tok": 0, "last_ok": None})
        last_err = last_err_by_prov.get(pid)
        return {
            "id": pid,
            "name": name,
            "role": role,
            "configured": configured,
            "status": _status(pid, configured, standby),
            "standby_note": standby,
            "models": models,
            "today_requests": t["reqs"],
            "today_errors": errs_by_prov.get(pid, 0),
            "today_tokens": t["in"] + t["out"],
            "today_input_tokens": t["in"],
            "today_output_tokens": t["out"],
            "total_tokens": tot["tot_tok"],
            "avg_latency_ms": t["avg_lat"],
            "last_ok_at": tot["last_ok"].isoformat() if tot["last_ok"] else None,
            "last_error_at": last_err.created_at.isoformat() if last_err else None,
            "last_error": _human_error_reason(last_err.error) if last_err else None,
        }

    def _limit_block(
        *,
        kind: str,
        scope: str,
        limit: int,
        source: str,
        note: str | None,
        used: float,
        unit: str,
        reqs: int,
    ) -> dict[str, Any]:
        remaining: int | None = None
        est_requests: int | None = None
        if kind == "requests":
            if limit > 0:
                remaining = max(0, limit - reqs)
                est_requests = remaining
        elif limit > 0:
            remaining = max(0, int(limit - used))
            avg = (used / reqs) if reqs else 0
            est_requests = int(remaining // avg) if avg > 0 else None
        return {
            "limit_kind": kind,
            "limit_scope": scope,
            "daily_limit": limit,
            "limit_source": source,
            "limit_note": note,
            "usage_today": int(used),
            "usage_unit": unit,
            "remaining_est": remaining,
            "est_remaining_requests": est_requests,
        }

    # 1) Groq: limit qwen3.8-27b (TPD) modeliga tegishli — 429 xabaridan aniqlanadi
    g_parsed = _limit_from_errors(error_rows, "groq")
    g_model = (g_parsed or {}).get("model") or settings.groq_vision_model
    g_m = per_model.get(("groq", g_model), {"reqs": 0, "in": 0, "out": 0, "avg_lat": 0})
    g_used = g_m["in"] + g_m["out"]
    g_other = [(m, v) for (p, m), v in per_model.items() if p == "groq" and m != g_model]
    g_other_tokens = sum(v["in"] + v["out"] for _, v in g_other)
    g_note = None
    if g_other_tokens:
        g_models = ", ".join(m for m, _ in g_other)
        g_note = (
            f"Matn modeli ({g_models}): {_fmt_int(g_other_tokens)} token bugun. "
            "Uning limiti alohida — bu yerda hisobga olinmagan."
        )
    groq_block = _limit_block(
        kind="tokens",
        scope=g_model,
        limit=int((g_parsed or {}).get("limit") or _GROQ_DEFAULT_TPD),
        source=(g_parsed or {}).get("source") or "Groq 429 xabari (kunlik 200 000 TPD)",
        note=g_note,
        used=g_used,
        unit="token",
        reqs=g_m["reqs"],
    )

    # 2) Gemini: Google token limitini e'lon qilmaydi — so'rov (RPD) limiti sozlamada yoki 429 dan
    gem_parsed = _limit_from_errors(error_rows, "gemini")
    gem_lim = limit_for(settings.gemini_vision_model)
    if settings.gemini_daily_request_limit > 0:
        gem_limit, gem_source = settings.gemini_daily_request_limit, "Sozlama (.env: GEMINI_DAILY_REQUEST_LIMIT, AI Studio)"
    elif gem_parsed:
        gem_limit, gem_source = int(gem_parsed["limit"]), gem_parsed["source"]
    elif gem_lim:
        gem_limit, gem_source = gem_lim.rpd, "AI Studio ekrani (2026-12-11, Free tier)"
    else:
        gem_limit, gem_source = 0, "Noma'lum"
    gem_note = None
    if gem_limit == 0:
        gem_note = (
            "Google kunlik token limitini e'lon qilmaydi. So'rov limitini Google AI Studio → "
            "Rate limit sahifasidan oling va .env ga GEMINI_DAILY_REQUEST_LIMIT deb yozing."
        )
    # Gemini kvotasi Pacific yarim tunida yangilanadi — bugungi sarf ham shu bo'yicha hisoblanadi
    pt_midnight = now.astimezone(PACIFIC).replace(hour=0, minute=0, second=0, microsecond=0)
    gem_pt_reqs = int(
        (
            await db.execute(
                select(func.count(AiUsageLog.id)).where(
                    AiUsageLog.provider == "gemini",
                    AiUsageLog.model == settings.gemini_vision_model,
                    AiUsageLog.status == "ok",
                    AiUsageLog.created_at >= pt_midnight.astimezone(timezone.utc),
                )
            )
        ).scalar_one()
        or 0
    )
    if gem_limit > 0 and gem_source.startswith("AI Studio"):
        gem_note = "Kvota Pacific yarim tunda (00:00 PT) yangilanadi; hisob faqat bot so'rovlari."
    gemini_block = _limit_block(
        kind="requests",
        scope=settings.gemini_vision_model,
        limit=gem_limit,
        source=gem_source,
        note=gem_note,
        used=gem_pt_reqs,
        unit="so'rov",
        reqs=gem_pt_reqs,
    )

    # 3) Cloudflare: bepul reja neyron bilan cheklangan — tokenlar neyronga taxminan aylantiriladi
    cf_neurons = 0.0
    cf_known_reqs = 0
    cf_unknown_models: set[str] = set()
    for (p, m), v in per_model.items():
        if p != "cloudflare":
            continue
        n = estimate_neurons(m, v["in"], v["out"])
        if n is None:
            cf_unknown_models.add(m)
        else:
            cf_neurons += n
            cf_known_reqs += v["reqs"]
    cf_note = "Tokenlar Cloudflare narxi bo'yicha taxminiy neyronga aylantirilgan."
    if cf_unknown_models:
        cf_note += f" Narxi noma'lum modellar hisobga olinmagan: {', '.join(sorted(cf_unknown_models))}."
    cf_block = _limit_block(
        kind="neurons",
        scope="hammasi (bepul reja)",
        limit=settings.cloudflare_daily_neuron_limit,
        source="Cloudflare rasmiy: bepul 10 000 neyron/kun (00:00 UTC da yangilanadi)",
        note=cf_note,
        used=cf_neurons,
        unit="neyron (taxminiy)",
        reqs=cf_known_reqs,
    )

    gemini_cfg = bool(settings.gemini_api_key)
    groq_cfg = bool(settings.groq_api_key)
    cf_cfg = bool(settings.cloudflare_api_token and settings.cloudflare_account_id)
    sn_cfg = bool(os.environ.get("SAMBANOVA_API_KEY"))

    providers: list[dict[str, Any]] = [
        {
            **_base("gemini", "Gemini AI", "Rasm tahlili (asosiy) + Matn (2-zaxira)", gemini_cfg,
                    [settings.gemini_vision_model]),
            **gemini_block,
        },
        {
            **_base("groq", "Groq AI", "Matn (asosiy) + Rasm (zaxira)", groq_cfg,
                    [settings.groq_model, settings.groq_vision_model]),
            **groq_block,
        },
        {
            **_base("cloudflare", "Cloudflare AI", "Matn (3-zaxira • Workers AI)", cf_cfg,
                    [settings.cloudflare_text_model]),
            **cf_block,
        },
        {
            **_base("sambanova", "SambaNova AI", "Zaxira provayder (balans kutilmoqda)", sn_cfg,
                    ["gemma-4-31B-it", "gpt-oss-120b"], standby="Kalit ulangan, lekin balans 0 (402)"),
            **_limit_block(kind="none", scope="—", limit=0, source="Noma'lum", note=None,
                           used=0, unit="token", reqs=0),
        },
    ]

    active_ai_count = sum(1 for p in providers if p["status"] == "active")
    total_reqs_today = sum(p["today_requests"] for p in providers)
    total_errs_today = sum(p["today_errors"] for p in providers)
    last_any_ok = max(
        (tot["last_ok"] for tot in total_by_prov.values() if tot["last_ok"]),
        default=None,
    )

    # Oxirgi real AI va Telegram faoliyat hodisalari (3D ofis sinxronizatsiyasi uchun)
    recent_logs = (
        await db.execute(
            select(AiUsageLog).order_by(desc(AiUsageLog.created_at)).limit(8)
        )
    ).scalars().all()
    recent_direct = (
        await db.execute(
            select(Message)
            .where(
                Message.sender_type == "AI",
                Message.ai_model.in_(["verified-rule-direct", "smalltalk-direct", "meta-direct"]),
            )
            .order_by(desc(Message.created_at))
            .limit(4)
        )
    ).scalars().all()
    recent_activity = [
        {
            "id": f"log:{row.id}",
            "created_at": row.created_at.isoformat(),
            "provider": row.provider,
            "model": row.model,
            "capability": row.capability,
            "status": row.status,
            "latency_ms": row.latency_ms,
        }
        for row in recent_logs
    ] + [
        {
            "id": f"msg:{msg.id}",
            "created_at": msg.created_at.isoformat(),
            "provider": "katalog",
            "model": msg.ai_model or "verified-rule-direct",
            "capability": "text",
            "status": "ok",
            "latency_ms": 0,
        }
        for msg in recent_direct
    ]
    recent_activity.sort(key=lambda x: x["created_at"], reverse=True)
    recent_activity = recent_activity[:10]

    if active_ai_count >= 1:
        bot_status = "active"
    elif total_errs_today > 0:
        bot_status = "degraded"
    else:
        bot_status = "idle"

    return {
        "bot": {
            "status": bot_status,
            "last_activity_at": last_any_ok.isoformat() if last_any_ok else None,
            "total_requests_today": total_reqs_today,
            "error_count_today": total_errs_today,
            "active_ai_count": active_ai_count,
            "configured_ai_count": sum(1 for p in providers if p["configured"]),
            "playbook_rules_count": len(playbook._entries()),
        },
        "providers": providers,
        "recent_activity": recent_activity,
        "incidents": [
            {
                "id": str(inc.id),
                "created_at": inc.created_at.isoformat(),
                "provider": inc.provider,
                "model": inc.model,
                "capability": inc.capability,
                "reason": _human_error_reason(inc.error),
                "raw_error": (inc.error or "")[:240],
            }
            for inc in incident_rows
        ],
    }
