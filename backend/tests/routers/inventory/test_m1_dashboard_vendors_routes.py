"""M1 end-to-end tests: shop RBAC fix, par levels, damage quarantine,
overdue enrichment, Vendors DB + price logs + Excel imports, and the
8-question Inventory Analytics Dashboard.
"""

import io
import uuid
from datetime import date, timedelta

import openpyxl
import pytest
from sqlalchemy import select

from app.core.security import create_access_token, get_password_hash
from app.models.inventory import (
    Item,
    Kit,
    KitItem,
    KitTemplate,
    KitTemplateItem,
    Location,
    Movement,
    ShopItem,
    ShopOrder,
    StockLevel,
    Warehouse,
    WarehouseCabin,
)
from app.models.inventory.shop_order import ShopOrderItem
from app.models.inventory.warehouse_cabin import ItemCabinAssignment
from app.models.user import User


async def _make_user(db, *roles: str) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=f"{roles[0].title()} Tester",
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


async def _seed_place(db, name="Sharjah"):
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
        name=name or f"Sensor-{uuid.uuid4().hex[:6]}",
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
async def test_storekeeper_can_read_and_fulfill_shop_orders_but_cannot_edit_catalog(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    _, wh = await _seed_place(db)
    cat_item = await _seed_item(db, category="merch")
    db.add(StockLevel(id=uuid.uuid4(), item_id=cat_item.id, warehouse_id=wh.id, qty=10))

    shop_item = ShopItem(
        id=uuid.uuid4(),
        item_id=cat_item.id,
        slug=f"patch-{uuid.uuid4().hex[:6]}",
        display_name="Mission Patch",
        price_aed=35,
        is_published=True,
    )
    db.add(shop_item)
    await db.flush()

    order = ShopOrder(
        id=uuid.uuid4(),
        order_number=f"SP-2026-{uuid.uuid4().hex[:6].upper()}",
        customer_name="Ali",
        customer_email="ali@example.com",
        status="paid",
        total_amount_aed=70,
        currency="AED",
    )
    db.add(order)
    await db.flush()
    db.add(
        ShopOrderItem(
            id=uuid.uuid4(),
            order_id=order.id,
            shop_item_id=shop_item.id,
            item_name="Mission Patch",
            unit_price_aed=35,
            quantity=2,
            is_preorder=False,
        )
    )
    await db.flush()

    # Storekeeper reads succeed
    assert (await client.get("/admin/shop/items", headers=_headers(keeper))).status_code == 200
    assert (await client.get("/admin/shop/orders", headers=_headers(keeper))).status_code == 200
    assert (
        await client.get(f"/admin/shop/orders/{order.id}", headers=_headers(keeper))
    ).status_code == 200

    # Storekeeper can add/edit/publish shop products, but deleting remains forbidden
    created_shop = await client.post(
        "/admin/shop/items",
        json={"slug": f"new-{uuid.uuid4().hex[:5]}", "display_name": "New", "price_aed": 10},
        headers=_headers(keeper),
    )
    assert created_shop.status_code == 201, created_shop.text
    assert (
        await client.put(
            f"/admin/shop/items/{shop_item.id}",
            json={"price_aed": 99, "is_published": True},
            headers=_headers(keeper),
        )
    ).status_code == 200
    assert (
        await client.delete(f"/admin/shop/items/{shop_item.id}", headers=_headers(keeper))
    ).status_code == 403

    # Storekeeper can fulfill paid order
    res = await client.post(
        f"/admin/shop/orders/{order.id}/fulfill",
        json={"warehouse_id": str(wh.id), "notes": "Dispatched by storekeeper"},
        headers=_headers(keeper),
    )
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "fulfilled"

    # Ops retains catalog write permission
    upd = await client.put(
        f"/admin/shop/items/{shop_item.id}",
        json={"price_aed": 40},
        headers=_headers(ops),
    )
    assert upd.status_code == 200


@pytest.mark.asyncio
async def test_expected_par_levels_and_excel_import_dry_run_and_commit(db, client):
    ops = await _make_user(db, "operations")
    coo = await _make_user(db, "coo")
    keeper = await _make_user(db, "storekeeper")
    _, wh = await _seed_place(db, "Dubai")
    item_a = await _seed_item(db, name=f"IMU-{uuid.uuid4().hex[:5]}")
    item_b = await _seed_item(db, name=f"EPS-{uuid.uuid4().hex[:5]}")
    db.add(StockLevel(id=uuid.uuid4(), item_id=item_a.id, warehouse_id=wh.id, qty=3))
    await db.flush()

    # Storekeeper cannot mutate expected par levels
    denied = await client.put(
        "/inventory/stock/expected",
        json={"item_id": str(item_a.id), "warehouse_id": str(wh.id), "expected_amount": 10},
        headers=_headers(keeper),
    )
    assert denied.status_code == 403

    # COO / Ops can set expected par level
    res = await client.put(
        "/inventory/stock/expected",
        json={"item_id": str(item_a.id), "warehouse_id": str(wh.id), "expected_amount": 10},
        headers=_headers(coo),
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["expected_amount"] == 10
    assert body["qty"] == 3
    assert body["shortfall"] == 7

    # Template downloads cleanly
    tpl_res = await client.get("/inventory/stock/expected/template", headers=_headers(ops))
    assert tpl_res.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(tpl_res.content))
    assert wb.active.title == "Par Levels"

    # Excel import: dry_run rolls back; commit applies
    xlsx = _xlsx_bytes(
        ["item_name", "warehouse_name", "expected_amount"],
        [
            [item_a.name, wh.name, 12],        # update (was 10)
            [item_b.name, wh.code, 25],        # create via warehouse code
            ["NonExistent", wh.name, 5],       # error
            [item_a.name, wh.name, None],      # skip
        ],
    )
    dry = await client.post(
        "/inventory/stock/expected/import?dry_run=true",
        files={"file": ("par.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(ops),
    )
    assert dry.status_code == 200, dry.text
    dry_json = dry.json()
    assert dry_json["dry_run"] is True
    assert dry_json["created"] == 1
    assert dry_json["updated"] == 1
    assert dry_json["skipped"] == 1
    assert dry_json["errors"] == 1

    # Confirm nothing persisted after dry-run
    sl_a = (
        await db.execute(
            select(StockLevel).where(StockLevel.item_id == item_a.id, StockLevel.warehouse_id == wh.id)
        )
    ).scalars().one()
    await db.refresh(sl_a)
    assert sl_a.expected_amount == 10

    # Now commit
    commit_res = await client.post(
        "/inventory/stock/expected/import?dry_run=false",
        files={"file": ("par.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(ops),
    )
    assert commit_res.status_code == 200, commit_res.text
    commit_json = commit_res.json()
    assert commit_json["dry_run"] is False
    assert commit_json["created"] == 1
    assert commit_json["updated"] == 1

    stock_list = (
        await client.get(f"/inventory/stock?warehouse_id={wh.id}", headers=_headers(keeper))
    ).json()
    by_item = {row["item_id"]: row for row in stock_list}
    assert by_item[str(item_a.id)]["expected_amount"] == 12
    assert by_item[str(item_a.id)]["shortfall"] == 9
    assert by_item[str(item_b.id)]["expected_amount"] == 25
    assert by_item[str(item_b.id)]["shortfall"] == 25


@pytest.mark.asyncio
async def test_stock_damage_quarantine_repair_and_writeoff(db, client):
    keeper = await _make_user(db, "storekeeper")
    _, wh = await _seed_place(db)
    item = await _seed_item(db)
    db.add(StockLevel(id=uuid.uuid4(), item_id=item.id, warehouse_id=wh.id, qty=10, damaged_qty=0))
    await db.flush()

    # Mark 4 damaged
    r1 = await client.post(
        "/inventory/stock/damage",
        json={
            "item_id": str(item.id),
            "warehouse_id": str(wh.id),
            "action": "mark_damaged",
            "qty": 4,
            "reason": "Bent header pins",
        },
        headers=_headers(keeper),
    )
    assert r1.status_code == 201, r1.text
    assert r1.json()["stock_level"]["qty"] == 6
    assert r1.json()["stock_level"]["damaged_qty"] == 4

    # Cannot mark more than usable
    bad = await client.post(
        "/inventory/stock/damage",
        json={
            "item_id": str(item.id),
            "warehouse_id": str(wh.id),
            "action": "mark_damaged",
            "qty": 7,
            "reason": "Too many",
        },
        headers=_headers(keeper),
    )
    assert bad.status_code == 409

    # Repair 1 back to usable
    r2 = await client.post(
        "/inventory/stock/damage",
        json={
            "item_id": str(item.id),
            "warehouse_id": str(wh.id),
            "action": "repair",
            "qty": 1,
            "reason": "Replaced header",
        },
        headers=_headers(keeper),
    )
    assert r2.status_code == 201, r2.text
    assert r2.json()["stock_level"]["qty"] == 7
    assert r2.json()["stock_level"]["damaged_qty"] == 3

    # Write off 2 from damaged quarantine + 1 from usable
    r3 = await client.post(
        "/inventory/stock/damage",
        json={
            "item_id": str(item.id),
            "warehouse_id": str(wh.id),
            "action": "writeoff_damaged",
            "qty": 2,
            "reason": "Shorted regulator",
        },
        headers=_headers(keeper),
    )
    assert r3.status_code == 201, r3.text
    assert r3.json()["stock_level"]["damaged_qty"] == 1
    assert r3.json()["movement"]["reason"] == "writeoff"

    r4 = await client.post(
        "/inventory/stock/damage",
        json={
            "item_id": str(item.id),
            "warehouse_id": str(wh.id),
            "action": "writeoff_usable",
            "qty": 1,
            "reason": "Lost during workshop",
        },
        headers=_headers(keeper),
    )
    assert r4.status_code == 201, r4.text
    assert r4.json()["stock_level"]["qty"] == 6
    assert r4.json()["movement"]["reason"] == "writeoff"


@pytest.mark.asyncio
async def test_vendors_crud_price_logs_and_excel_import(db, client):
    keeper = await _make_user(db, "storekeeper")
    ops = await _make_user(db, "operations")
    item_a = await _seed_item(db, name=f"Solar-{uuid.uuid4().hex[:5]}")
    item_b = await _seed_item(db, name=f"Battery-{uuid.uuid4().hex[:5]}")

    # Create vendor (with logo_url)
    v1_res = await client.post(
        "/inventory/vendors",
        json={
            "name": "Besomi Electronics",
            "city": "Dubai",
            "country": "AE",
            "contact_phone": "+971500000001",
            "logo_url": "https://cdn.example.com/besomi.png",
        },
        headers=_headers(keeper),
    )
    assert v1_res.status_code == 201, v1_res.text
    v1 = v1_res.json()
    assert v1["logo_url"] == "https://cdn.example.com/besomi.png"

    # Update vendor logo_url
    v1_upd = await client.patch(
        f"/inventory/vendors/{v1['id']}",
        json={"logo_url": "https://cdn.example.com/besomi-v2.png"},
        headers=_headers(keeper),
    )
    assert v1_upd.status_code == 200, v1_upd.text
    assert v1_upd.json()["logo_url"] == "https://cdn.example.com/besomi-v2.png"

    # Duplicate name (case-insensitive) -> 409
    dup = await client.post(
        "/inventory/vendors",
        json={"name": "besomi electronics"},
        headers=_headers(ops),
    )
    assert dup.status_code == 409

    # Create second vendor
    v2 = (
        await client.post("/inventory/vendors", json={"name": "DigiKey"}, headers=_headers(ops))
    ).json()

    # Attach item_a to v1 as preferred
    vi1_res = await client.post(
        f"/inventory/vendors/{v1['id']}/items",
        json={
            "item_id": str(item_a.id),
            "unit_price_aed": 45.50,
            "product_url": "https://example.com/solar",
            "is_preferred": True,
        },
        headers=_headers(keeper),
    )
    assert vi1_res.status_code == 201, vi1_res.text
    vi1 = vi1_res.json()
    assert vi1["is_preferred"] is True

    # Attach same item to v2 as preferred -> clears preferred on v1
    vi2 = (
        await client.post(
            f"/inventory/vendors/{v2['id']}/items",
            json={"item_id": str(item_a.id), "unit_price_aed": 40.00, "is_preferred": True},
            headers=_headers(ops),
        )
    ).json()
    assert vi2["is_preferred"] is True

    item_vendors = (
        await client.get(f"/inventory/items/{item_a.id}/vendors", headers=_headers(keeper))
    ).json()
    pref_map = {row["vendor_id"]: row["is_preferred"] for row in item_vendors}
    logo_map = {row["vendor_id"]: row["vendor_logo_url"] for row in item_vendors}
    assert pref_map[v2["id"]] is True
    assert pref_map[v1["id"]] is False
    assert logo_map[v1["id"]] == "https://cdn.example.com/besomi-v2.png"

    # Update price on vi1 -> creates second price log entry
    upd = await client.patch(
        f"/inventory/vendor-items/{vi1['id']}",
        json={"unit_price_aed": 52.00, "price_change_note": "Supplier tariff increase"},
        headers=_headers(keeper),
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["price_change_count"] == 2

    logs = (
        await client.get(f"/inventory/vendor-items/{vi1['id']}/price-logs", headers=_headers(keeper))
    ).json()
    assert len(logs) == 2
    assert logs[0]["old_price_aed"] == 45.5
    assert logs[0]["new_price_aed"] == 52.0
    assert logs[0]["note"] == "Supplier tariff increase"

    # Excel import (dry run + commit)
    tpl = await client.get("/inventory/vendors/import/template", headers=_headers(keeper))
    assert tpl.status_code == 200

    xlsx = _xlsx_bytes(
        ["vendor_name", "item_name", "unit_price_aed", "product_url", "is_preferred"],
        [
            ["New Spark Supplier", item_b.name, 120.00, "https://spark.example/bat", "TRUE"],
            ["Besomi Electronics", item_a.name, 55.00, "https://example.com/solar-v2", "FALSE"],
        ],
    )
    dry = await client.post(
        "/inventory/vendors/import?dry_run=true",
        files={"file": ("vendors.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(keeper),
    )
    assert dry.status_code == 200, dry.text
    assert dry.json()["dry_run"] is True
    assert dry.json()["vendors_created"] == 1
    assert dry.json()["created"] == 1
    assert dry.json()["updated"] == 1

    # Commit
    real = await client.post(
        "/inventory/vendors/import?dry_run=false",
        files={"file": ("vendors.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=_headers(keeper),
    )
    assert real.status_code == 200, real.text
    assert real.json()["price_logs_created"] == 2

    # Storekeeper cannot delete vendor or vendor item; ops can
    assert (
        await client.delete(f"/inventory/vendors/{v2['id']}", headers=_headers(keeper))
    ).status_code == 403
    assert (
        await client.delete(f"/inventory/vendor-items/{vi2['id']}", headers=_headers(keeper))
    ).status_code == 403
    assert (
        await client.delete(f"/inventory/vendors/{v2['id']}", headers=_headers(ops))
    ).status_code == 204


@pytest.mark.asyncio
async def test_inventory_dashboard_8_questions_and_overdue_enrichment(db, client):
    keeper = await _make_user(db, "storekeeper")
    coo = await _make_user(db, "coo")
    ops = await _make_user(db, "operations")
    admin = await _make_user(db, "admin")
    student = await _make_user(db, "student")
    instructor = await _make_user(db, "instructor")

    loc, wh = await _seed_place(db, "Al Ain")
    cabin = WarehouseCabin(id=uuid.uuid4(), warehouse_id=wh.id, name="Shelf A1")
    db.add(cabin)
    item = await _seed_item(db, name=f"OBC-{uuid.uuid4().hex[:5]}", category="board")
    db.add(StockLevel(id=uuid.uuid4(), item_id=item.id, warehouse_id=wh.id, qty=4, expected_amount=10, damaged_qty=2))
    db.add(ItemCabinAssignment(id=uuid.uuid4(), warehouse_id=wh.id, cabin_id=cabin.id, item_id=item.id))

    tpl = KitTemplate(id=uuid.uuid4(), name="SatKit Pro", code=f"SKP{uuid.uuid4().hex[:4].upper()}")
    db.add(tpl)
    await db.flush()
    db.add(KitTemplateItem(id=uuid.uuid4(), template_id=tpl.id, item_id=item.id, required_qty=2))

    # Kit 1: working, complete, on shelf
    k1 = Kit(
        id=uuid.uuid4(),
        template_id=tpl.id,
        label=f"SP-SKP-{uuid.uuid4().hex[:4]}",
        public_token=uuid.uuid4().hex * 2,
        status="working",
        current_location_id=loc.id,
        current_warehouse_id=wh.id,
    )
    # Kit 2: working, missing 1 OBC, out with instructor & overdue
    k2 = Kit(
        id=uuid.uuid4(),
        template_id=tpl.id,
        label=f"SP-SKP-{uuid.uuid4().hex[:4]}",
        public_token=uuid.uuid4().hex * 2,
        status="working",
        current_location_id=loc.id,
        current_warehouse_id=wh.id,
        current_holder_user_id=instructor.id,
    )
    # Kit 3: damaged
    k3 = Kit(
        id=uuid.uuid4(),
        template_id=tpl.id,
        label=f"SP-SKP-{uuid.uuid4().hex[:4]}",
        public_token=uuid.uuid4().hex * 2,
        status="damaged",
        current_location_id=loc.id,
        current_warehouse_id=wh.id,
    )
    db.add_all([k1, k2, k3])
    await db.flush()

    db.add_all([
        KitItem(id=uuid.uuid4(), kit_id=k1.id, item_id=item.id, qty=2),
        KitItem(id=uuid.uuid4(), kit_id=k2.id, item_id=item.id, qty=1),
        KitItem(id=uuid.uuid4(), kit_id=k3.id, item_id=item.id, qty=2),
        Movement(
            id=uuid.uuid4(),
            kit_id=k2.id,
            from_location_id=loc.id,
            from_warehouse_id=wh.id,
            to_user_id=instructor.id,
            reason="issue",
            due_back_on=date.today() - timedelta(days=3),
            created_by=ops.id,
        ),
    ])
    await db.flush()

    # Attach vendor pricing + update to generate a price log
    v = (await client.post("/inventory/vendors", json={"name": f"Vendor-{uuid.uuid4().hex[:4]}"}, headers=_headers(ops))).json()
    vi = (
        await client.post(
            f"/inventory/vendors/{v['id']}/items",
            json={"item_id": str(item.id), "unit_price_aed": 100, "is_preferred": True},
            headers=_headers(ops),
        )
    ).json()
    await client.patch(
        f"/inventory/vendor-items/{vi['id']}",
        json={"unit_price_aed": 150},
        headers=_headers(ops),
    )

    # RBAC check
    assert (await client.get("/inventory/dashboard", headers=_headers(student))).status_code == 403
    for hdrs in (_headers(keeper), _headers(coo), _headers(ops), _headers(admin)):
        r = await client.get(f"/inventory/dashboard?warehouse_id={wh.id}", headers=hdrs)
        assert r.status_code == 200, r.text

    dash = (await client.get(f"/inventory/dashboard?warehouse_id={wh.id}", headers=_headers(keeper))).json()
    assert dash["summary"]["total_usable_units"] == 4
    assert dash["summary"]["total_damaged_units"] == 2
    assert dash["summary"]["below_expected_count"] == 1
    assert dash["summary"]["overdue_loans_count"] == 1
    assert dash["summary"]["ready_kits"] == 1
    assert dash["summary"]["damaged_kits_count"] == 1
    assert dash["summary"]["kits_missing_items_count"] == 1
    assert dash["summary"]["estimated_inventory_value_aed"] == 600.0
    assert dash["summary"]["estimated_shortfall_cost_aed"] == 900.0

    assert dash["missing"]["below_expected"][0]["shortfall"] == 6
    assert dash["missing"]["overdue_loans"][0]["kit_label"] == k2.label
    assert dash["missing"]["overdue_loans"][0]["days_overdue"] == 3
    assert dash["damaged"]["damaged_stock"][0]["damaged_qty"] == 2
    assert dash["damaged"]["damaged_kits"][0]["label"] == k3.label
    assert dash["kits_missing_items"]["kits"][0]["label"] == k2.label
    assert dash["item_locations"]["rows"][0]["cabins"][0]["cabin_name"] == "Shelf A1"
    assert dash["kit_locations"]["held_by_people"][0]["holder_name"] == instructor.full_name
    assert dash["kits_availability"]["templates"][0]["ready"] == 1
    assert dash["spend_analytics"]["recent_price_changes"][0]["delta_pct"] == 50.0

    # Enriched overdue route check
    od_rows = (await client.get("/inventory/overdue", headers=_headers(keeper))).json()
    match = next(o for o in od_rows if o["kit_id"] == str(k2.id))
    assert match["kit_label"] == k2.label
    assert match["to_user_name"] == instructor.full_name
