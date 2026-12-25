"""Nicknames were retired in 2026-12: accounts never receive generated
nicknames, `/auth/me` omits `nickname`, and `POST /auth/me/nickname/reroll`
returns 404."""

import uuid

import pytest
from fastapi import status as http_status

from app.core.security import create_access_token
from app.models.instructors.invitation_code import InvitationCode
from app.models.user import User


async def _user(db, *, roles=None, nickname=None) -> User:
    user = User(
        id=uuid.uuid4(), full_name="Real Name User", email=f"nickr-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x", roles=list(roles) if roles else ["student"], status="active", nickname=nickname,
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


@pytest.mark.asyncio
async def test_student_signup_does_not_assign_a_nickname(db, client):
    db.add(InvitationCode(
        id=uuid.uuid4(), code="NICKBATCH", kind="student", is_active=True, max_uses=100, used_count=0,
    ))
    await db.commit()
    resp = await client.post("/auth/signup", json={
        "phone": "+971501234567",
        "invite_code": "NICKBATCH",
        "full_name": "New Explorer", "email": f"explorer-{uuid.uuid4().hex[:8]}@example.com", "password": "verypass123",
    })
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert "nickname" not in body["user"]


@pytest.mark.asyncio
async def test_me_omits_legacy_nickname(db, client):
    student = await _user(db, nickname="LegacyNick99")
    await db.commit()

    resp = await client.get("/auth/me", headers=_headers(student))
    assert resp.status_code == 200
    assert "nickname" not in resp.json()


@pytest.mark.asyncio
async def test_reroll_endpoint_is_retired(db, client):
    student = await _user(db)
    ops = await _user(db, roles=["operations"])
    await db.commit()

    for caller in (student, ops):
        resp = await client.post("/auth/me/nickname/reroll", headers=_headers(caller))
        assert resp.status_code == http_status.HTTP_404_NOT_FOUND
