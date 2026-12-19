"""Tests for BD Partner onboarding pipeline and role guards."""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.enums import UserRole
from app.models.user import User


def _hdrs(user: User) -> dict[str, str]:
    roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    return {"Authorization": f"Bearer {create_access_token(str(user.id), roles)}"}


async def _mk_user(db: AsyncSession, roles: list[UserRole], prefix: str = "u") -> User:
    u = User(
        id=uuid.uuid4(),
        email=f"{prefix}_{uuid.uuid4().hex[:8]}@spacepoint.test",
        full_name=f"User {prefix}",
        password_hash=get_password_hash("Test1234!"),
        roles=roles,
        status="active",
    )
    db.add(u)
    await db.flush()
    return u


@pytest.mark.asyncio
async def test_onboarding_apply_complete_and_approve(client: AsyncClient, db: AsyncSession):
    admin = await _mk_user(db, [UserRole.admin, UserRole.operations], "adm")
    storekeeper = await _mk_user(db, [UserRole.storekeeper], "sk")
    admin_h = _hdrs(admin)
    sk_h = _hdrs(storekeeper)

    email = f"bd_app_{uuid.uuid4().hex[:8]}@spacepoint-partner.ae"
    res = await client.post(
        "/sales/onboarding/apply",
        json={
            "full_name": "Salma BD",
            "email": email,
            "password": "Password123!",
            "country": "UAE",
            "bio_notes": "School network partnerships",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["tokens"] is not None
    app_hdrs = {"Authorization": f"Bearer {data['tokens']['access_token']}"}
    ob = data["onboarding"]
    assert ob["onboarding_status"] == "in_progress"
    assert ob["total_required"] == 4

    # Student / applicant cannot access partner or sales admin endpoints yet
    assert (await client.get("/sales/overview", headers=app_hdrs)).status_code == 403
    assert (await client.get("/sales/admin/config", headers=app_hdrs)).status_code == 403
    assert (await client.get("/sales/admin/config", headers=sk_h)).status_code == 403

    # Quiz fails on wrong answers, passes on correct answers; answers stripped from payload
    items = ob["items"]
    for it in items:
        if it["item_type"] == "quiz":
            assert "correct" not in it["config"]["questions"][0]
            fail_res = await client.post(
                f"/sales/onboarding/items/{it['id']}/complete",
                headers=app_hdrs,
                json={"answers": {"q1": 0, "q2": 0, "q3": 0}},
            )
            assert fail_res.status_code == 200
            assert fail_res.json()["status"] == "failed"

            pass_res = await client.post(
                f"/sales/onboarding/items/{it['id']}/complete",
                headers=app_hdrs,
                json={"answers": {"q1": 1, "q2": 1, "q3": 1}},
            )
            assert pass_res.status_code == 200
            assert pass_res.json()["status"] == "passed"
            assert pass_res.json()["score_pct"] == 100
        elif it["item_type"] == "upload":
            up_res = await client.post(
                f"/sales/onboarding/items/{it['id']}/complete",
                headers=app_hdrs,
                json={"url": "https://loom.com/share/salma-pitch", "notes": "2-min pitch"},
            )
            assert up_res.status_code == 200
            assert up_res.json()["status"] == "submitted"
        else:
            ok_res = await client.post(
                f"/sales/onboarding/items/{it['id']}/complete",
                headers=app_hdrs,
                json={},
            )
            assert ok_res.status_code == 200
            assert ok_res.json()["status"] == "completed"

    sub_res = await client.post("/sales/onboarding/submit", headers=app_hdrs)
    assert sub_res.status_code == 200
    assert sub_res.json()["onboarding_status"] == "under_review"

    # Admin approves -> grants bd_partner role
    user_id = ob["user_id"]
    rev_res = await client.post(
        f"/sales/admin/applicants/{user_id}/review",
        headers=admin_h,
        json={"decision": "approved"},
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["onboarding_status"] == "approved"

    user_row = (await db.execute(select(User).where(User.id == uuid.UUID(user_id)))).scalars().first()
    assert user_row is not None
    assert UserRole.bd_partner in user_row.roles

    # Now user can access partner routes with a fresh token containing bd_partner, but still 403 on admin routes
    partner_hdrs = _hdrs(user_row)
    assert (await client.get("/sales/overview", headers=partner_hdrs)).status_code == 200
    assert (await client.get("/sales/admin/config", headers=partner_hdrs)).status_code == 403


@pytest.mark.asyncio
async def test_onboarding_reject_retains_student_role(client: AsyncClient, db: AsyncSession):
    admin = await _mk_user(db, [UserRole.operations], "ops")
    student = await _mk_user(db, [UserRole.student], "stu")
    admin_h = _hdrs(admin)
    stu_h = _hdrs(student)
    student_id = student.id

    apply_res = await client.post(
        "/sales/onboarding/apply",
        headers=stu_h,
        json={"country": "Oman"},
    )
    assert apply_res.status_code == 200
    items = apply_res.json()["onboarding"]["items"]
    for it in items:
        payload = (
            {"answers": {"q1": 1, "q2": 1, "q3": 1}}
            if it["item_type"] == "quiz"
            else {"url": "https://example.com/pitch"}
            if it["item_type"] == "upload"
            else {}
        )
        await client.post(
            f"/sales/onboarding/items/{it['id']}/complete",
            headers=stu_h,
            json=payload,
        )
    await client.post("/sales/onboarding/submit", headers=stu_h)

    rej_res = await client.post(
        f"/sales/admin/applicants/{student_id}/review",
        headers=admin_h,
        json={"decision": "rejected", "admin_notes": "Needs more B2B experience"},
    )
    assert rej_res.status_code == 200
    assert rej_res.json()["onboarding_status"] == "rejected"

    await db.refresh(student)
    assert UserRole.student in student.roles
    assert UserRole.bd_partner not in student.roles


@pytest.mark.asyncio
async def test_onboarding_staged_approval_gates_deadlines_and_cms_asset(
    client: AsyncClient, db: AsyncSession
):
    from datetime import datetime, timedelta, timezone
    from app.models.sales.partner import SalesPartnerProfile

    admin = await _mk_user(db, [UserRole.admin, UserRole.operations], "adm2")
    stu = await _mk_user(db, [UserRole.student], "seq")
    admin_h = _hdrs(admin)
    stu_h = _hdrs(stu)

    # Admin adds Stage 3 with a PDF item + uploads a PDF asset
    s3_res = await client.post(
        "/sales/admin/config/onboarding-stages",
        headers=admin_h,
        json={
            "sort_order": 3,
            "title": "Stage 3: Commission Agreement",
            "requires_approval": False,
            "deadline_days": 2,
        },
    )
    assert s3_res.status_code == 201
    stage3_id = s3_res.json()["id"]

    create_res = await client.post(
        "/sales/admin/config/onboarding-items",
        headers=admin_h,
        json={
            "stage_id": stage3_id,
            "sort_order": 1,
            "item_type": "pdf",
            "title": "BD Commission Playbook PDF",
            "is_required": True,
        },
    )
    assert create_res.status_code == 201
    pdf_item_id = create_res.json()["id"]

    asset_res = await client.post(
        f"/sales/admin/config/onboarding-items/{pdf_item_id}/asset",
        headers=admin_h,
        files={"file": ("playbook.pdf", b"%PDF-1.4\n%test\n", "application/pdf")},
    )
    assert asset_res.status_code == 200
    assert asset_res.json()["asset_url"] is not None

    # Apply initializes stages, deadlines, and locks Stage 2 & Stage 3
    app_res = await client.post("/sales/onboarding/apply", headers=stu_h, json={"country": "UAE"})
    assert app_res.status_code == 200
    ob = app_res.json()["onboarding"]
    assert ob["onboarding_started_at"] is not None
    assert ob["onboarding_deadline"] is not None
    stages = ob["stages"]
    assert len(stages) == 3
    assert stages[0]["status"] == "in_progress"
    assert stages[1]["status"] == "locked"
    assert stages[2]["status"] == "locked"

    # Attempting to complete an item in locked Stage 2 or Stage 3 fails with 400
    assert (
        await client.post(
            f"/sales/onboarding/items/{stages[1]['items'][0]['id']}/complete",
            headers=stu_h,
            json={"url": "https://loom.com/share/early"},
        )
    ).status_code == 400
    assert (
        await client.post(
            f"/sales/onboarding/items/{pdf_item_id}/complete",
            headers=stu_h,
            json={},
        )
    ).status_code == 400

    # Complete Stage 1 items in any order -> unlocks Stage 2
    for it in reversed(stages[0]["items"]):
        payload = {"answers": {"q1": 1, "q2": 1, "q3": 1}} if it["item_type"] == "quiz" else {}
        r = await client.post(
            f"/sales/onboarding/items/{it['id']}/complete",
            headers=stu_h,
            json=payload,
        )
        assert r.status_code == 200

    me_after_s1 = (await client.get("/sales/onboarding/me", headers=stu_h)).json()
    assert me_after_s1["stages"][0]["status"] == "completed"
    assert me_after_s1["stages"][1]["status"] == "in_progress"
    assert me_after_s1["stages"][2]["status"] == "locked"

    # Complete Stage 2 upload and submit Stage 2 for approval -> Stage 3 remains locked until approved
    s2_id = stages[1]["stage_id"]
    assert (
        await client.post(
            f"/sales/onboarding/items/{stages[1]['items'][0]['id']}/complete",
            headers=stu_h,
            json={"url": "https://loom.com/share/pitch-v1"},
        )
    ).status_code == 200
    sub_s2 = await client.post(f"/sales/onboarding/stages/{s2_id}/submit", headers=stu_h)
    assert sub_s2.status_code == 200
    assert sub_s2.json()["stages"][1]["status"] == "pending_approval"
    assert sub_s2.json()["stages"][2]["status"] == "locked"

    # Admin requests revision on Stage 2, applicant resubmits, then Admin approves -> Stage 3 unlocks!
    rev_req = await client.post(
        f"/sales/admin/applicants/{stu.id}/stages/{s2_id}/review",
        headers=admin_h,
        json={"decision": "revision_requested", "reviewer_notes": "Add clearer CTA", "reset_deadline_days": 4},
    )
    assert rev_req.status_code == 200
    assert rev_req.json()["stage_statuses"][1]["status"] == "revision_requested"

    assert (
        await client.post(
            f"/sales/onboarding/items/{stages[1]['items'][0]['id']}/complete",
            headers=stu_h,
            json={"url": "https://loom.com/share/pitch-v2"},
        )
    ).status_code == 200
    assert (await client.post(f"/sales/onboarding/stages/{s2_id}/submit", headers=stu_h)).status_code == 200

    apr_s2 = await client.post(
        f"/sales/admin/applicants/{stu.id}/stages/{s2_id}/review",
        headers=admin_h,
        json={"decision": "approved", "reviewer_notes": "Great pitch"},
    )
    assert apr_s2.status_code == 200
    assert apr_s2.json()["stage_statuses"][1]["status"] == "approved"

    me_after_s2 = (await client.get("/sales/onboarding/me", headers=stu_h)).json()
    assert me_after_s2["stages"][2]["status"] == "in_progress"

    # Admin can inspect detail and adjust applicant deadline while still in_progress
    det_res = await client.get(f"/sales/admin/applicants/{stu.id}", headers=admin_h)
    assert det_res.status_code == 200
    assert len(det_res.json()["stage_statuses"]) == 3

    soon_deadline = (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat()
    dl_res = await client.patch(
        f"/sales/admin/applicants/{stu.id}/deadline",
        headers=admin_h,
        json={"onboarding_deadline": soon_deadline},
    )
    assert dl_res.status_code == 200
    assert dl_res.json()["onboarding_extension_used"] is False

    # Student self-extension works within 24h window and can only be used once
    ext_res = await client.post("/sales/onboarding/request-extension", headers=stu_h)
    assert ext_res.status_code == 200
    assert ext_res.json()["onboarding_extension_used"] is True
    ext_again = await client.post("/sales/onboarding/request-extension", headers=stu_h)
    assert ext_again.status_code == 400

    # Completing the final item in non-approval Stage 3 auto-approves onboarding
    done_s3 = await client.post(f"/sales/onboarding/items/{pdf_item_id}/complete", headers=stu_h, json={})
    assert done_s3.status_code == 200
    me_final = (await client.get("/sales/onboarding/me", headers=stu_h)).json()
    assert me_final["onboarding_status"] == "approved"

    # Admin can reopen / request updates with notes and reset deadline days
    prof = await db.get(SalesPartnerProfile, stu.id)
    assert prof is not None
    prof.onboarding_status = "under_review"
    await db.flush()
    reopen_res = await client.post(
        f"/sales/admin/applicants/{stu.id}/review",
        headers=admin_h,
        json={"decision": "in_progress", "admin_notes": "Please upload clearer pitch", "reset_deadline_days": 5},
    )
    assert reopen_res.status_code == 200
    assert reopen_res.json()["onboarding_status"] == "in_progress"
    assert reopen_res.json()["admin_notes"] == "Please upload clearer pitch"

