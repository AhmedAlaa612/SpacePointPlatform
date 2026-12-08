"""M2 Procurement & COO Approvals end-to-end tests:
par-level auto-approval + in-flight cap guard, COO RBAC + clarification loop +
proposed new item materialization, self-purchase Google Form & receipt upload,
vendor price auto-sync, partial/full warehouse receiving, dashboard spend analytics,
and shopping-list Excel template/parse/dry-run/commit import.
"""

import io
import uuid

import openpyxl
import pytest
from sqlalchemy import select

from app.core.security import create_access_token, get_password_hash
from app.models.inventory import (
    Item,
    Location,
    Movement,
    ProcurementRequest,
    StockLevel,
    Vendor,
    VendorItem,
    VendorItemPriceLog,
    Warehouse,
)
from app.models.notification import Notification
from app.models.user import User
from app.services import storage


async def _make_user(db, *roles: str) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=f"{roles[0].title()} User",
        email=f"{roles[0]}-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("test-password"),
        roles=list(roles),
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _seed_place(db, name="Dubai"):
    loc = Location(id=uuid.uuid4(), name=f"{name} {uuid.uuid4().hex[:4]}", country="AE")
    db.add(loc)
    await db.flush()
    wh = Warehouse(
        id=uuid.uuid4(),
        location_id=loc.id,
        name=f"{name} Main {uuid.uuid4().hex[:4]}",
        code=f"WH-{uuid.uuid4().hex[:4].upper()}",
    )
    db.add(wh)
    await db.flush()
    return loc, wh


async def _seed_item(db, name=None, category="sensor"):
    it = Item(
        id=uuid.uuid4(),
        name=name or f"Part-{uuid.uuid4().hex[:6]}",
        category=category,
    )
    db.add(it)
    await db.flush()
    return it


def _xlsx_bytes(headers: list[str], rows: list[list]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(headers)
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_par_level_auto_approval_vs_coo_gate_and_inflight_guard(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    coo = await _make_user(db, "coo")
    _, wh = await _seed_place(db, "Sharjah")
    item = await _seed_item(db, name=f"Magnetometer-{uuid.uuid4().hex[:4]}")
    db.add(StockLevel(id=uuid.uuid4(), item_id=item.id, warehouse_id=wh.id, qty=2, expected_amount=10))
    vendor = Vendor(id=uuid.uuid4(), name=f"EduSupply-{uuid.uuid4().hex[:4]}")
    db.add(vendor)
    await db.flush()
    db.add(
        VendorItem(
            id=uuid.uuid4(),
            vendor_id=vendor.id,
            item_id=item.id,
            unit_price_aed=50,
            is_preferred=True,
        )
    )
    await db.flush()

    # Settings: storekeeper/ops forbidden; COO allowed
    assert (
        await client.put(
            "/inventory/procurement/settings",
            json={"auto_approve_cap_aed": 500, "receipt_form_url": "https://forms.example/rec"},
            headers=_headers(keeper),
        )
    ).status_code == 403
    assert (
        await client.put(
            "/inventory/procurement/settings",
            json={"auto_approve_cap_aed": 500, "receipt_form_url": "https://forms.example/rec"},
            headers=_headers(ops),
        )
    ).status_code == 403
    s_res = await client.put(
        "/inventory/procurement/settings",
        json={"auto_approve_cap_aed": 500, "receipt_form_url": "https://forms.example/rec"},
        headers=_headers(coo),
    )
    assert s_res.status_code == 200, s_res.text
    assert s_res.json()["auto_approve_cap_aed"] == 500.0

    # 1. Within par shortfall (shortfall=8, qty=5) & within cap (250 <= 500) -> Auto-Approved
    r1 = await client.post(
        "/inventory/procurement",
        json={
            "title": "Routine Par Restock",
            "request_type": "inventory",
            "target_warehouse_id": str(wh.id),
            "fulfillment_mode": "self",
            "lines": [{"item_id": str(item.id), "item_name": item.name, "quantity": 5}],
        },
        headers=_headers(keeper),
    )
    assert r1.status_code == 201, r1.text
    pr1 = r1.json()
    assert pr1["auto_approved"] is True
    assert pr1["requires_approval"] is False
    assert pr1["status"] == "under_processing"
    assert pr1["estimated_total_aed"] == 250.0
    assert pr1["items"][0]["par_eligible"] is True

    # 2. Duplicate order for qty=5 (5 in flight + 5 = 10 > 8 shortfall) -> COO Review
    r2 = await client.post(
        "/inventory/procurement",
        json={
            "title": "Excess Duplicate Restock",
            "request_type": "inventory",
            "target_warehouse_id": str(wh.id),
            "fulfillment_mode": "team",
            "lines": [{"item_id": str(item.id), "item_name": item.name, "quantity": 5}],
        },
        headers=_headers(keeper),
    )
    assert r2.status_code == 201, r2.text
    pr2 = r2.json()
    assert pr2["auto_approved"] is False
    assert pr2["status"] == "pending_approval"

    # Verify COO received an in-app notification for pr2
    coo_notifs = (
        await db.execute(select(Notification).where(Notification.user_id == coo.id))
    ).scalars().all()
    assert any(pr2["request_number"] in n.title for n in coo_notifs)

    # 3. Over AED cap (3 * 200 = 600 > 500) -> COO Review even though 3 <= remaining shortfall 3
    r3 = await client.post(
        "/inventory/procurement",
        json={
            "title": "Pricey Override",
            "request_type": "inventory",
            "target_warehouse_id": str(wh.id),
            "lines": [
                {
                    "item_id": str(item.id),
                    "item_name": item.name,
                    "quantity": 2,
                    "estimated_unit_price_aed": 300,
                }
            ],
        },
        headers=_headers(keeper),
    )
    assert r3.status_code == 201
    assert r3.json()["status"] == "pending_approval"

    # 4. General non-inventory request -> COO Review
    r4 = await client.post(
        "/inventory/procurement",
        json={
            "title": "Office Soldering Station Mat",
            "request_type": "general",
            "lines": [{"item_name": "ESD Work Mat", "is_new_item": True, "quantity": 1, "estimated_unit_price_aed": 90}],
        },
        headers=_headers(ops),
    )
    assert r4.status_code == 201
    assert r4.json()["status"] == "pending_approval"


@pytest.mark.asyncio
async def test_coo_approval_rbac_clarification_loop_and_new_item_materialization(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    coo = await _make_user(db, "coo")
    _, wh = await _seed_place(db, "Al Ain")

    proposed_name = f"Custom S-Band Antenna {uuid.uuid4().hex[:5]}"
    create_res = await client.post(
        "/inventory/procurement",
        json={
            "title": "New Payload Antenna",
            "request_type": "inventory",
            "target_warehouse_id": str(wh.id),
            "priority": "high",
            "fulfillment_mode": "team",
            "lines": [
                {
                    "is_new_item": True,
                    "item_name": proposed_name,
                    "proposed_category": "sensor",
                    "specification": "2.4GHz SMA",
                    "quantity": 3,
                    "estimated_unit_price_aed": 120,
                }
            ],
        },
        headers=_headers(keeper),
    )
    assert create_res.status_code == 201, create_res.text
    pr = create_res.json()
    assert pr["status"] == "pending_approval"
    assert pr["items"][0]["item_id"] is None

    # Storekeeper & Ops forbidden from approving, rejecting, or clarifying
    for hdrs in (_headers(keeper), _headers(ops)):
        assert (
            await client.post(f"/inventory/procurement/{pr['id']}/approve", headers=hdrs)
        ).status_code == 403
        assert (
            await client.post(
                f"/inventory/procurement/{pr['id']}/request-clarification",
                json={"note": "Why?"},
                headers=hdrs,
            )
        ).status_code == 403
        assert (
            await client.post(
                f"/inventory/procurement/{pr['id']}/reject",
                json={"note": "No"},
                headers=hdrs,
            )
        ).status_code == 403

    # COO requests clarification
    clar_res = await client.post(
        f"/inventory/procurement/{pr['id']}/request-clarification",
        json={"note": "Please confirm 4 units fit the whole workshop cohort."},
        headers=_headers(coo),
    )
    assert clar_res.status_code == 200, clar_res.text
    assert clar_res.json()["status"] == "clarification_needed"

    # Storekeeper edits & resubmits with qty=4
    resub = await client.post(
        f"/inventory/procurement/{pr['id']}/resubmit",
        json={
            "note": "Increased to 4 units for 4 kits.",
            "lines": [
                {
                    "is_new_item": True,
                    "item_name": proposed_name,
                    "proposed_category": "sensor",
                    "specification": "2.4GHz SMA",
                    "quantity": 4,
                    "estimated_unit_price_aed": 120,
                }
            ],
        },
        headers=_headers(keeper),
    )
    assert resub.status_code == 200, resub.text
    assert resub.json()["status"] == "pending_approval"
    assert resub.json()["estimated_total_aed"] == 480.0

    # COO approves -> auto-materializes Item in catalogue!
    app_res = await client.post(
        f"/inventory/procurement/{pr['id']}/approve",
        json={"note": "Approved for batch 3"},
        headers=_headers(coo),
    )
    assert app_res.status_code == 200, app_res.text
    approved = app_res.json()
    assert approved["status"] == "under_processing"
    new_item_id = approved["items"][0]["item_id"]
    assert new_item_id is not None

    cat_row = await db.get(Item, uuid.UUID(new_item_id))
    assert cat_row is not None
    assert cat_row.name == proposed_name
    assert cat_row.category == "sensor"

    # Reject requires non-empty reason; Cancel works before any goods are received
    r2 = (
        await client.post(
            "/inventory/procurement",
            json={
                "title": "To Be Cancelled",
                "request_type": "general",
                "lines": [{"item_name": "Misc Cable", "is_new_item": True, "quantity": 1}],
            },
            headers=_headers(keeper),
        )
    ).json()
    assert (
        await client.post(
            f"/inventory/procurement/{r2['id']}/reject",
            json={"note": "   "},
            headers=_headers(coo),
        )
    ).status_code == 400
    c_res = await client.post(
        f"/inventory/procurement/{r2['id']}/cancel",
        json={"note": "No longer needed"},
        headers=_headers(keeper),
    )
    assert c_res.status_code == 200
    assert c_res.json()["status"] == "cancelled"


@pytest.mark.asyncio
async def test_self_purchase_receipt_vendor_sync_partial_receive_and_dashboard_spend(
    db, client, monkeypatch
):
    async def fake_upload(bucket: str, path: str, data: bytes, content_type: str, *, backend=None):
        return path

    async def fake_resolve(bucket: str | None, path: str | None, fallback_url=None, **kwargs):
        return f"https://files.test/{bucket}/{path}" if bucket and path else None

    monkeypatch.setattr(storage, "upload_to_path", fake_upload)
    monkeypatch.setattr(storage, "resolve_url", fake_resolve)

    keeper = await _make_user(db, "storekeeper")
    _, wh = await _seed_place(db, "Abu Dhabi")
    item = await _seed_item(db, name=f"EPS Board {uuid.uuid4().hex[:4]}")
    db.add(StockLevel(id=uuid.uuid4(), item_id=item.id, warehouse_id=wh.id, qty=0, expected_amount=20))
    vendor = Vendor(id=uuid.uuid4(), name=f"SparkCo-{uuid.uuid4().hex[:4]}")
    db.add(vendor)
    await db.flush()
    vi = VendorItem(
        id=uuid.uuid4(),
        vendor_id=vendor.id,
        item_id=item.id,
        unit_price_aed=30,
        is_preferred=True,
    )
    db.add(vi)
    await db.flush()

    # Auto-approved self-purchase for 10 units
    pr = (
        await client.post(
            "/inventory/procurement",
            json={
                "title": "EPS Restock Self-Buy",
                "request_type": "inventory",
                "target_warehouse_id": str(wh.id),
                "fulfillment_mode": "self",
                "lines": [
                    {
                        "item_id": str(item.id),
                        "item_name": item.name,
                        "quantity": 10,
                        "vendor_id": str(vendor.id),
                    }
                ],
            },
            headers=_headers(keeper),
        )
    ).json()
    assert pr["status"] == "under_processing"
    line_id = pr["items"][0]["id"]

    # Confirm Google Form receipt + Upload PDF receipt
    f_res = await client.post(
        f"/inventory/procurement/{pr['id']}/confirm-receipt-form",
        json={"note": "Uploaded invoice #881"},
        headers=_headers(keeper),
    )
    assert f_res.status_code == 200
    assert f_res.json()["receipt_form_confirmed_at"] is not None

    u_res = await client.post(
        f"/inventory/procurement/{pr['id']}/receipt",
        files={"file": ("invoice.pdf", b"%PDF-1.4 test", "application/pdf")},
        headers=_headers(keeper),
    )
    assert u_res.status_code == 200, u_res.text
    assert u_res.json()["receipt_filename"] == "invoice.pdf"
    assert u_res.json()["receipt_url"].startswith("https://files.test/procurement-receipts/")

    # Price turned out higher (42.50 vs 30.00) -> syncs VendorItem & creates PriceLog linked to request
    p_res = await client.patch(
        f"/inventory/procurement/{pr['id']}/processing",
        json={
            "mark_purchased": True,
            "note": "Supplier raised unit cost",
            "lines": [
                {
                    "line_id": line_id,
                    "vendor_id": str(vendor.id),
                    "actual_unit_price_aed": 42.50,
                    "product_url": "https://sparkco.example/eps",
                    "sync_vendor_price": True,
                }
            ],
        },
        headers=_headers(keeper),
    )
    assert p_res.status_code == 200, p_res.text
    assert p_res.json()["actual_total_aed"] == 425.0

    logs = (
        await client.get(f"/inventory/vendor-items/{vi.id}/price-logs", headers=_headers(keeper))
    ).json()
    assert any(
        lg["old_price_aed"] == 30.0
        and lg["new_price_aed"] == 42.5
        and lg["source"] == "procurement"
        and lg["procurement_request_id"] == pr["id"]
        for lg in logs
    )

    # Partial receive 4 units
    rec1 = await client.post(
        f"/inventory/procurement/{pr['id']}/receive",
        json={
            "note": "Box 1 arrived",
            "lines": [{"line_id": line_id, "receive_qty": 4}],
        },
        headers=_headers(keeper),
    )
    assert rec1.status_code == 200, rec1.text
    assert rec1.json()["status"] == "partially_received"
    assert rec1.json()["items"][0]["received_qty"] == 4
    assert rec1.json()["items"][0]["remaining_qty"] == 6

    sl = (
        await db.execute(
            select(StockLevel).where(StockLevel.item_id == item.id, StockLevel.warehouse_id == wh.id)
        )
    ).scalars().one()
    await db.refresh(sl)
    assert sl.qty == 4

    # Cannot over-receive 7 (only 6 remaining)
    bad = await client.post(
        f"/inventory/procurement/{pr['id']}/receive",
        json={"lines": [{"line_id": line_id, "receive_qty": 7}]},
        headers=_headers(keeper),
    )
    assert bad.status_code == 409

    # Final receive 6 units -> resolved
    rec2 = await client.post(
        f"/inventory/procurement/{pr['id']}/receive",
        json={
            "note": "Box 2 arrived complete",
            "lines": [{"line_id": line_id, "receive_qty": 6}],
        },
        headers=_headers(keeper),
    )
    assert rec2.status_code == 200
    assert rec2.json()["status"] == "resolved"
    await db.refresh(sl)
    assert sl.qty == 10

    # Verify two confirmed receive movements in ledger
    mvs = (
        await db.execute(
            select(Movement).where(
                Movement.item_id == item.id,
                Movement.to_warehouse_id == wh.id,
                Movement.reason == "receive",
            )
        )
    ).scalars().all()
    assert len(mvs) == 2
    assert sum(m.qty for m in mvs) == 10

    # Dashboard spend analytics picks up the real procurement spend
    dash = (
        await client.get(f"/inventory/dashboard?warehouse_id={wh.id}", headers=_headers(keeper))
    ).json()
    spend = dash["spend_analytics"]
    assert spend["procurement_total_spend_aed"] == 425.0
    assert len(spend["procurement_spend_monthly"]) == 1
    assert spend["procurement_spend_monthly"][0]["spend_aed"] == 425.0
    assert spend["procurement_spend_by_vendor"][0]["vendor_name"] == vendor.name
    assert spend["procurement_spend_by_vendor"][0]["spend_aed"] == 425.0


@pytest.mark.asyncio
async def test_procurement_excel_template_parse_and_dry_run_commit_import(db, client):
    keeper = await _make_user(db, "storekeeper")
    _, wh = await _seed_place(db, "Dubai")
    existing = await _seed_item(db, name=f"Barometer-{uuid.uuid4().hex[:5]}")
    vendor = Vendor(id=uuid.uuid4(), name=f"GulfParts-{uuid.uuid4().hex[:4]}")
    db.add(vendor)
    await db.flush()
    db.add(
        VendorItem(
            id=uuid.uuid4(),
            vendor_id=vendor.id,
            item_id=existing.id,
            unit_price_aed=85,
            is_preferred=True,
        )
    )
    await db.flush()

    tpl = await client.get("/inventory/procurement/import/template", headers=_headers(keeper))
    assert tpl.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(tpl.content))
    assert wb.active.title == "Shopping List"

    new_name = f"Thermal Pad {uuid.uuid4().hex[:4]}"
    xlsx = _xlsx_bytes(
        ["item_name", "quantity", "estimated_unit_price_aed", "vendor_name"],
        [
            [existing.name, 4, None, ""],      # matches existing + auto-fills AED 85 preferred vendor price
            [new_name, 10, 12.50, ""],         # proposed new item
        ],
    )

    parsed = await client.post(
        "/inventory/procurement/parse-xlsx",
        files={"file": ("list.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(keeper),
    )
    assert parsed.status_code == 200, parsed.text
    pj = parsed.json()
    assert pj["matched_count"] == 1
    assert pj["new_item_count"] == 1
    assert pj["errors"] == 0
    assert pj["rows"][0]["estimated_unit_price_aed"] == 85.0
    assert pj["rows"][0]["vendor_name"] == vendor.name

    before_count = len(
        (await db.execute(select(ProcurementRequest))).scalars().all()
    )

    dry = await client.post(
        "/inventory/procurement/import?dry_run=true",
        data={"title": "BOM Batch", "target_warehouse_id": str(wh.id), "fulfillment_mode": "team"},
        files={"file": ("list.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(keeper),
    )
    assert dry.status_code == 200, dry.text
    assert dry.json()["dry_run"] is True
    assert dry.json()["created_request"] is None
    assert len((await db.execute(select(ProcurementRequest))).scalars().all()) == before_count

    commit = await client.post(
        "/inventory/procurement/import?dry_run=false",
        data={"title": "BOM Batch", "target_warehouse_id": str(wh.id), "fulfillment_mode": "team"},
        files={"file": ("list.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(keeper),
    )
    assert commit.status_code == 200, commit.text
    cj = commit.json()
    assert cj["dry_run"] is False
    assert cj["created_request"] is not None
    assert cj["created_request"]["estimated_total_aed"] == 465.0
    assert cj["created_request"]["status"] == "pending_approval"
