"""Tests for the 3-Phase BD Lead Library & CRM Upgrade."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.enums import UserRole
from app.models.inventory.commercial_document import CommercialDocument
from app.models.notification import Notification
from app.models.sales.assignment import SalesAssignment
from app.models.sales.lead import SalesLead
from app.models.sales.partner import SalesPartnerProfile
from app.models.spine.organization import Organization
from app.models.user import User
from app.workers.tasks.sales_sla import run_check_sales_slas


def _hdrs(user: User) -> dict[str, str]:
    roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    return {"Authorization": f"Bearer {create_access_token(str(user.id), roles)}"}


async def _seed_users(db: AsyncSession):
    suf = uuid.uuid4().hex[:6]
    admin = User(
        id=uuid.uuid4(),
        email=f"crm_admin_{suf}@spacepoint.test",
        full_name="CRM Admin",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.admin],
        status="active",
    )
    ops = User(
        id=uuid.uuid4(),
        email=f"crm_ops_{suf}@spacepoint.test",
        full_name="CRM Ops",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.operations],
        status="active",
    )
    p1 = User(
        id=uuid.uuid4(),
        email=f"crm_p1_{suf}@spacepoint.test",
        full_name="BD One",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.bd_partner],
        status="active",
    )
    p2 = User(
        id=uuid.uuid4(),
        email=f"crm_p2_{suf}@spacepoint.test",
        full_name="BD Two",
        password_hash=get_password_hash("Test1234!"),
        roles=[UserRole.bd_partner],
        status="active",
    )
    db.add_all([admin, ops, p1, p2])
    await db.flush()
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            SalesPartnerProfile(
                user_id=p1.id,
                onboarding_status="approved",
                partner_status="active",
                agreement_signed_at=now,
                country="UAE",
            ),
            SalesPartnerProfile(
                user_id=p2.id,
                onboarding_status="approved",
                partner_status="active",
                agreement_signed_at=now,
                country="Egypt",
            ),
        ]
    )
    await db.flush()
    return admin, ops, p1, p2, suf


@pytest.mark.asyncio
async def test_internal_vs_pool_visibility_activities_parking_and_close(
    client: AsyncClient, db: AsyncSession
):
    admin, ops, p1, _p2, suf = await _seed_users(db)

    # Creating an internal lead sends in-app notification to ops, NO email
    with patch("app.services.sales.assignments.try_send_email", new_callable=AsyncMock) as mock_mail:
        create_res = await client.post(
            "/sales/admin/leads",
            headers=_hdrs(admin),
            json={
                "org_name": f"Secret Internal School {suf}",
                "org_type": "School / School Group",
                "country": "UAE",
                "visibility": "internal",
                "internal_owner_user_id": str(ops.id),
                "labels": ["Priority", "priority", f"Camp-{suf}"],
                "estimated_value_aed": 50000,
                "priority": "A",
                "is_anonymized_in_pool": True,
                "pool_label": f"Private STEM School ({suf})",
                "next_action_at": (datetime.now(timezone.utc) - timedelta(days=2)).isoformat(),
                "next_action_note": "Call principal",
            },
        )
        assert create_res.status_code == 201
        mock_mail.assert_not_called()

    lead_data = create_res.json()
    lead_id = lead_data["id"]
    assert lead_data["visibility"] == "internal"
    assert lead_data["pool_status"] == "internal"
    assert lead_data["labels"] == ["Priority", f"Camp-{suf}"]
    assert lead_data["internal_owner_user_id"] == str(ops.id)

    # Admin notification created (in-app only)
    notif = (
        await db.execute(
            select(Notification).where(
                Notification.user_id == ops.id,
                Notification.type == "sales_lead_created",
            )
        )
    ).scalars().first()
    assert notif is not None

    # Hidden from BD Partner pool
    pool_res = await client.get("/sales/pool/paged", headers=_hdrs(p1))
    assert pool_res.status_code == 200
    assert all(item["id"] != lead_id for item in pool_res.json()["items"])

    # Visible in admin internal, overdue, owner, and label filters
    for params in (
        {"view": "internal"},
        {"view": "overdue"},
        {"owner_user_id": str(ops.id)},
        {"label": f"Camp-{suf}"},
    ):
        r = await client.get("/sales/admin/leads/paged", headers=_hdrs(admin), params=params)
        assert r.status_code == 200
        assert any(i["id"] == lead_id for i in r.json()["items"])

    # Direct admin activity logging (internal call note)
    act_res = await client.post(
        f"/sales/admin/leads/{lead_id}/activities",
        headers=_hdrs(admin),
        json={
            "event_type": "call",
            "body": "Internal prep call before posting to pool.",
            "is_internal": True,
        },
    )
    assert act_res.status_code == 200
    assert any(a["event_type"] == "call" and a["is_internal"] for a in act_res.json()["activities"])

    # Push to Pool -> visible in partner pool
    push_res = await client.post(
        f"/sales/admin/leads/{lead_id}/pool-visibility",
        headers=_hdrs(admin),
        json={"visibility": "pool", "pool_fit_summary": "Great fit for ToT"},
    )
    assert push_res.status_code == 200
    assert push_res.json()["visibility"] == "pool"

    pool_res2 = await client.get("/sales/pool/paged", headers=_hdrs(p1))
    assert any(item["id"] == lead_id for item in pool_res2.json()["items"])

    # Park lead -> excluded from pool and overdue, included in parked
    park_until = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    park_res = await client.post(
        f"/sales/admin/leads/{lead_id}/park",
        headers=_hdrs(admin),
        json={"parked_until": park_until, "park_reason": "Budget next term"},
    )
    assert park_res.status_code == 200
    pool_res3 = await client.get("/sales/pool/paged", headers=_hdrs(p1))
    assert all(item["id"] != lead_id for item in pool_res3.json()["items"])
    parked_list = await client.get(
        "/sales/admin/leads/paged", headers=_hdrs(admin), params={"view": "parked"}
    )
    assert any(i["id"] == lead_id for i in parked_list.json()["items"])
    overdue_list = await client.get(
        "/sales/admin/leads/paged", headers=_hdrs(admin), params={"view": "overdue"}
    )
    assert all(i["id"] != lead_id for i in overdue_list.json()["items"])

    # Unpark -> back in pool
    unpark_res = await client.post(f"/sales/admin/leads/{lead_id}/unpark", headers=_hdrs(admin))
    assert unpark_res.status_code == 200
    assert unpark_res.json()["parked_until"] is None

    # Partner requests -> EMAIL + notification sent!
    with patch("app.services.sales.assignments.try_send_email", new_callable=AsyncMock) as mock_mail:
        req_res = await client.post(
            f"/sales/pool/{lead_id}/request",
            headers=_hdrs(p1),
            json={"track_key": "active_bd", "request_note": "Strong contact"},
        )
        assert req_res.status_code == 200
        assert mock_mail.await_count >= 1
        asg_id = req_res.json()["id"]

    # Pull from Pool voids open request and hides lead from pool
    pull_res = await client.post(
        f"/sales/admin/leads/{lead_id}/pool-visibility",
        headers=_hdrs(admin),
        json={"visibility": "internal"},
    )
    assert pull_res.status_code == 200
    assert pull_res.json()["visibility"] == "internal"
    asg_row = await db.get(SalesAssignment, uuid.UUID(asg_id))
    assert asg_row is not None and asg_row.status == "closed" and asg_row.close_outcome == "voided"

    # Internal Close Won works without any assignment
    win_res = await client.post(
        f"/sales/admin/leads/{lead_id}/close-won",
        headers=_hdrs(admin),
        json={"notes": "Closed directly by internal team"},
    )
    assert win_res.status_code == 200
    assert win_res.json()["pool_status"] == "closed_won"


@pytest.mark.asyncio
async def test_competing_requests_email_privacy_and_account_history(
    client: AsyncClient, db: AsyncSession
):
    admin, _ops, p1, p2, suf = await _seed_users(db)

    lead_res = await client.post(
        "/sales/admin/leads",
        headers=_hdrs(admin),
        json={
            "org_name": f"Hidden Royal College {suf}",
            "org_type": "University",
            "country": "UAE",
            "website_url": f"https://royal-{suf}.edu.ae",
            "visibility": "pool",
            "is_anonymized_in_pool": True,
            "pool_label": f"Tier-1 Engineering College ({suf})",
            "estimated_value_aed": 60000,
            "priority": "A",
        },
    )
    assert lead_res.status_code == 201
    lead_id = lead_res.json()["id"]

    with patch("app.services.sales.assignments.try_send_email", new_callable=AsyncMock):
        r1 = await client.post(
            f"/sales/pool/{lead_id}/request",
            headers=_hdrs(p1),
            json={"track_key": "active_bd", "request_note": "Note A"},
        )
        r2 = await client.post(
            f"/sales/pool/{lead_id}/request",
            headers=_hdrs(p2),
            json={"track_key": "referral", "request_note": "Note B"},
        )
    a1_id = r1.json()["id"]
    a2_id = r2.json()["id"]

    # Side-by-side competing requests endpoint
    comp_res = await client.get(f"/sales/admin/leads/{lead_id}/requests", headers=_hdrs(admin))
    assert comp_res.status_code == 200
    comp = comp_res.json()
    assert len(comp) == 2
    assert {c["partner_name"] for c in comp} == {"BD One", "BD Two"}

    # Reject p2 -> email MUST NOT leak real org name
    with patch("app.services.sales.assignments.try_send_email", new_callable=AsyncMock) as mock_mail:
        rej_res = await client.post(
            f"/sales/admin/assignments/{a2_id}/decision",
            headers=_hdrs(admin),
            json={"approve": False, "reason": "Not a fit"},
        )
        assert rej_res.status_code == 200
        assert mock_mail.await_count == 1
        sent_args = mock_mail.call_args.args
        assert f"Hidden Royal College {suf}" not in sent_args[1]
        assert f"Hidden Royal College {suf}" not in sent_args[2]

    # Approve p1 -> email sent to p1 with real org name
    with patch("app.services.sales.assignments.try_send_email", new_callable=AsyncMock) as mock_mail:
        app_res = await client.post(
            f"/sales/admin/assignments/{a1_id}/decision",
            headers=_hdrs(admin),
            json={"approve": True},
        )
        assert app_res.status_code == 200
        assert mock_mail.await_count == 1
        assert f"Hidden Royal College {suf}" in mock_mail.call_args.args[1]

    # Link a receipt & inspect account history
    lead_row = await db.get(SalesLead, uuid.UUID(lead_id))
    doc = CommercialDocument(
        id=uuid.uuid4(),
        doc_type="receipt",
        doc_number=f"REC-{suf}",
        status="issued",
        sales_lead_id=lead_row.id,
        organization_id=lead_row.organization_id,
        client_name="Dean",
        client_organization_name=lead_row.org_name,
        issue_date=datetime.now(timezone.utc).date(),
        subtotal_aed=10000,
        vat_amount_aed=500,
        total_aed=10500,
    )
    db.add(doc)
    await db.flush()

    hist_res = await client.get(
        f"/sales/admin/leads/{lead_id}/account-history", headers=_hdrs(admin)
    )
    assert hist_res.status_code == 200
    hist = hist_res.json()
    assert hist["organization"]["name"] == f"Hidden Royal College {suf}"
    assert any(d["doc_number"] == f"REC-{suf}" for d in hist["commercial_documents"])


@pytest.mark.asyncio
async def test_excel_import_preview_commit_export_and_bulk(
    client: AsyncClient, db: AsyncSession
):
    admin, ops, _p1, _p2, suf = await _seed_users(db)

    # Seed an existing org to verify duplicate detection
    db.add(
        Organization(
            id=uuid.uuid4(),
            name_latin=f"Existing Dup School {suf}",
            org_type="school",
            country="UAE",
            website_domain=f"dup-{suf}.ae",
            source="Team",
        )
    )
    await db.flush()

    # Build an .xlsx workbook in memory
    wb = Workbook()
    ws = wb.active
    ws.title = "UAE Schools"
    ws.append(["Organization", "Segment", "Country", "Website", "Contact", "Email", "Value", "Labels"])
    ws.append([f"Fresh School {suf}", "School / School Group", "UAE", f"https://fresh-{suf}.ae", "Mona", f"m@{suf}.ae", 25000, "Warm Intro, Q1"])
    ws.append([f"Dup Candidate {suf}", "School / School Group", "UAE", f"https://www.dup-{suf}.ae", "Ali", f"a@{suf}.ae", 15000, ""])
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)

    prev_res = await client.post(
        "/sales/admin/leads/import-excel/preview",
        headers=_hdrs(admin),
        files={
            "file": (
                "schools.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert prev_res.status_code == 200
    prev = prev_res.json()
    assert prev["total_rows"] == 2
    assert prev["duplicate_count"] == 1
    assert prev["selected_sheet"] == "UAE Schools"

    # Commit the fresh row (internal only, no email)
    fresh_row = next(r for r in prev["rows"] if "Fresh School" in r["org_name"])
    with patch("app.services.email.try_send_email", new_callable=AsyncMock) as mock_mail:
        com_res = await client.post(
            "/sales/admin/leads/import-excel/commit",
            headers=_hdrs(admin),
            json={
                "rows": [
                    {
                        "org_name": fresh_row["org_name"],
                        "org_type": fresh_row["org_type"],
                        "country": fresh_row["country"],
                        "website_url": fresh_row["website_url"],
                        "contact_name": fresh_row["contact_name"],
                        "contact_email": fresh_row["contact_email"],
                        "estimated_value_aed": fresh_row["estimated_value_aed"],
                        "labels": fresh_row["labels"],
                    }
                ],
                "default_owner_user_id": str(ops.id),
                "default_labels": ["Excel Import"],
            },
        )
        assert com_res.status_code == 200
        assert com_res.json()["created_count"] == 1
        mock_mail.assert_not_called()
        new_id = com_res.json()["lead_ids"][0]

    # Bulk add label + push to pool
    bulk_res = await client.post(
        "/sales/admin/leads/bulk",
        headers=_hdrs(admin),
        json={"lead_ids": [new_id], "action": "add_label", "label": "BulkTag"},
    )
    assert bulk_res.status_code == 200
    assert bulk_res.json()["updated_count"] == 1

    # Export Excel and verify readable with openpyxl
    exp_res = await client.get(
        "/sales/admin/leads/export-excel",
        headers=_hdrs(admin),
        params={"label": "BulkTag"},
    )
    assert exp_res.status_code == 200
    ewb = load_workbook(BytesIO(exp_res.content))
    ews = ewb.active
    rows = list(ews.iter_rows(values_only=True))
    assert any(f"Fresh School {suf}" in str(r[0]) for r in rows[1:])


@pytest.mark.asyncio
async def test_sla_auto_reclaim_expired(client: AsyncClient, db: AsyncSession):
    admin, _ops, p1, _p2, suf = await _seed_users(db)

    cfg = (await client.get("/sales/admin/config", headers=_hdrs(admin))).json()
    tl = cfg["time_limits"]
    tl["auto_reclaim_expired"] = True
    put_res = await client.put("/sales/admin/config/time-limits", headers=_hdrs(admin), json=tl)
    assert put_res.status_code == 200
    assert put_res.json()["auto_reclaim_expired"] is True

    lead_res = await client.post(
        "/sales/admin/leads",
        headers=_hdrs(admin),
        json={
            "org_name": f"Expiring School {suf}",
            "org_type": "School / School Group",
            "country": "UAE",
            "visibility": "pool",
            "estimated_value_aed": 20000,
            "priority": "B",
        },
    )
    lead_id = lead_res.json()["id"]
    with patch("app.services.sales.assignments.try_send_email", new_callable=AsyncMock):
        asg_id = (
            await client.post(
                f"/sales/pool/{lead_id}/request",
                headers=_hdrs(p1),
                json={"track_key": "active_bd"},
            )
        ).json()["id"]
        await client.post(
            f"/sales/admin/assignments/{asg_id}/decision",
            headers=_hdrs(admin),
            json={"approve": True},
        )

    asg_row = await db.get(SalesAssignment, uuid.UUID(asg_id))
    asg_row.expires_at = datetime.now(timezone.utc) - timedelta(days=2)
    await db.flush()

    res = await run_check_sales_slas(db)
    assert res["reclaimed"] >= 1
    await db.refresh(asg_row)
    assert asg_row.status == "closed"
    assert asg_row.close_outcome == "expired"
    lead_row = await db.get(SalesLead, uuid.UUID(lead_id))
    assert lead_row.visibility == "pool"
    assert lead_row.pool_status == "pool"
