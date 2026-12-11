"""Audit bo'yicha xavfsizlik va ma'lumot yaxlitligi regressiya testlari."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.security import hash_password, verify_password
from app.db.models import User
from app.db.seed import seed_reference_data
from app.services import conversation as conv_svc


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_ai_status_requires_audit_permission(client, limited_user_token, admin_token):
    r_limited = await client.get("/api/v1/stats/ai-status", headers=_auth(limited_user_token))
    assert r_limited.status_code == 403

    r_admin = await client.get("/api/v1/stats/ai-status", headers=_auth(admin_token))
    assert r_admin.status_code == 200


@pytest.mark.asyncio
async def test_gemini_limits_requires_audit_permission(client, limited_user_token, admin_token):
    r_limited = await client.get("/api/v1/stats/gemini-limits", headers=_auth(limited_user_token))
    assert r_limited.status_code == 403

    r_admin = await client.get("/api/v1/stats/gemini-limits", headers=_auth(admin_token))
    assert r_admin.status_code == 200


@pytest.mark.asyncio
async def test_attachment_route_requires_auth_and_valid_user(client):
    r_no_auth = await client.get(f"/api/v1/conversations/attachments/{uuid4()}")
    assert r_no_auth.status_code == 401

    r_bad = await client.get(
        f"/api/v1/conversations/attachments/{uuid4()}",
        params={"token": "not-a-valid-jwt"},
    )
    assert r_bad.status_code == 401


@pytest.mark.asyncio
async def test_seed_does_not_overwrite_existing_admin_password(db_engine):
    settings = get_settings()
    login = settings.bootstrap_admin_email.strip().lower()
    sf = async_sessionmaker(db_engine, class_=AsyncSession, expire_on_commit=False)

    async with sf() as db:
        await seed_reference_data(db)
        await db.commit()

    async with sf() as db:
        admin = (await db.execute(select(User).where(User.email == login))).scalar_one()
        admin.password_hash = hash_password("ChangedInUi!2026")
        await db.commit()

    async with sf() as db:
        await seed_reference_data(db)
        await db.commit()

    async with sf() as db:
        admin = (await db.execute(select(User).where(User.email == login))).scalar_one()
        assert verify_password("ChangedInUi!2026", admin.password_hash)


@pytest.mark.asyncio
async def test_typed_phone_does_not_auto_verify_as_employee(client, admin_token, db_engine):
    headers = _auth(admin_token)
    branches = (await client.get("/api/v1/branches", headers=headers)).json()
    assert branches
    r = await client.post(
        "/api/v1/employees",
        headers=headers,
        json={
            "branch_id": branches[0]["id"],
            "employee_code": "E-AUDIT-SEC",
            "full_name": "Audit Sec",
            "phone": "+998907770022",
            "position": "Farmatsevt",
            "role_code": "PHARMACIST",
        },
    )
    assert r.status_code == 200, r.text

    sf = async_sessionmaker(db_engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as db:
        account = await conv_svc.get_or_create_telegram_account(
            db,
            telegram_user_id=998877002,
            chat_id=998877002,
            username="typed_user",
            language_code="uz",
        )
        # Qo'lda yozilgan raqam (via_contact=False) — avtomatik ulanmasligi kerak
        state, employee = await conv_svc.start_phone_registration(db, account, "907770022")
        assert state == "AWAITING_NAME"
        assert employee is None
        assert account.phone_verified_at is None

        # Telegram kontakt tugmasi (via_contact=True) — tasdiqlanib ulanadi
        state2, employee2 = await conv_svc.start_phone_registration(
            db, account, "907770022", via_contact=True
        )
        assert state2 == "VERIFIED"
        assert employee2 is not None
        assert employee2.full_name == "Audit Sec"
        assert account.phone_verified_at is not None


@pytest.mark.asyncio
async def test_two_admin_replies_with_same_prefix_both_saved(db_engine):
    sf = async_sessionmaker(db_engine, class_=AsyncSession, expire_on_commit=False)
    conv_id = uuid4()
    conv = SimpleNamespace(id=conv_id, last_message_at=None)
    first = "Iltimos, quyidagi qadamlarni bajaring: 1) F-Kassa ni yoping"
    second = "Iltimos, quyidagi qadamlarni bajaring: 2) printerni tekshiring"

    async with sf() as db:
        m1 = await conv_svc.add_message(
            db,
            conversation=conv,
            sender_type="ADMIN",
            content_text=first,
            content_type="TEXT",
            idempotency_key=f"admin:{conv_id}:{uuid4()}",
        )
        m2 = await conv_svc.add_message(
            db,
            conversation=conv,
            sender_type="ADMIN",
            content_text=second,
            content_type="TEXT",
            idempotency_key=f"admin:{conv_id}:{uuid4()}",
        )
        await db.commit()
    assert m1.id != m2.id
    assert m2.content_text == second
