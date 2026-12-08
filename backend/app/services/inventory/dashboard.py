"""8-question Inventory Analytics Dashboard service (bulk queries, zero N+1)."""

import uuid
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.item import Item
from app.models.inventory.kit import Kit
from app.models.inventory.kit_template import KitTemplate
from app.models.inventory.location import Location
from app.models.inventory.movement import Movement
from app.models.inventory.procurement import ProcurementRequest, ProcurementRequestItem
from app.models.inventory.stock import StockLevel
from app.models.inventory.vendor import Vendor, VendorItem, VendorItemPriceLog
from app.models.inventory.warehouse import Warehouse
from app.models.inventory.warehouse_cabin import ItemCabinAssignment, WarehouseBox, WarehouseCabin
from app.models.user import User
from app.services.inventory.completeness import shortages_for_kits
from app.services.inventory.fulfilment import fulfilment_queue
from app.services.inventory.movements import overdue


async def build_inventory_dashboard(
    db: AsyncSession,
    *,
    location_id: uuid.UUID | None = None,
    warehouse_id: uuid.UUID | None = None,
) -> dict:
    today = date.today()

    # 1. Load active warehouses (in scope) & locations
    wh_stmt = (
        select(Warehouse, Location)
        .join(Location, Location.id == Warehouse.location_id)
        .order_by(Location.name, Warehouse.name)
    )
    if location_id is not None:
        wh_stmt = wh_stmt.where(Warehouse.location_id == location_id)
    if warehouse_id is not None:
        wh_stmt = wh_stmt.where(Warehouse.id == warehouse_id)
    wh_pairs = (await db.execute(wh_stmt)).all()
    scoped_wh_ids = [wh.id for wh, _ in wh_pairs]
    wh_map = {wh.id: (wh, loc) for wh, loc in wh_pairs}

    total_catalog_items = int((await db.execute(select(func.count(Item.id)))).scalar() or 0)

    # 2. Load preferred / latest vendor pricing per item
    vi_rows = (
        await db.execute(
            select(VendorItem, Vendor)
            .join(Vendor, Vendor.id == VendorItem.vendor_id)
            .order_by(
                VendorItem.is_preferred.desc(),
                VendorItem.last_price_at.desc(),
                VendorItem.unit_price_aed.asc(),
            )
        )
    ).all()
    ref_price_by_item: dict[uuid.UUID, tuple[VendorItem, Vendor]] = {}
    for vi, v in vi_rows:
        if vi.item_id not in ref_price_by_item:
            ref_price_by_item[vi.item_id] = (vi, v)

    # 3. Load stock levels in scope
    stock_rows = []
    if scoped_wh_ids:
        stock_rows = (
            await db.execute(
                select(StockLevel, Item)
                .join(Item, Item.id == StockLevel.item_id)
                .where(StockLevel.warehouse_id.in_(scoped_wh_ids))
                .order_by(Item.name)
            )
        ).all()

    # Cabins per (warehouse, item)
    cabins_by_stock: dict[tuple[uuid.UUID, uuid.UUID], list[dict]] = {}
    if scoped_wh_ids:
        cabin_rows = (
            await db.execute(
                select(
                    ItemCabinAssignment.warehouse_id,
                    ItemCabinAssignment.item_id,
                    ItemCabinAssignment.cabin_id,
                    WarehouseCabin.name.label("cabin_name"),
                    ItemCabinAssignment.box_id,
                    WarehouseBox.name.label("box_name"),
                    ItemCabinAssignment.notes,
                )
                .join(WarehouseCabin, WarehouseCabin.id == ItemCabinAssignment.cabin_id)
                .outerjoin(WarehouseBox, WarehouseBox.id == ItemCabinAssignment.box_id)
                .where(ItemCabinAssignment.warehouse_id.in_(scoped_wh_ids))
                .order_by(WarehouseCabin.sort_order, WarehouseCabin.name, WarehouseBox.sort_order.nullslast())
            )
        ).all()
        for c_wh_id, c_item_id, cab_id, cab_name, b_id, b_name, c_notes in cabin_rows:
            cabins_by_stock.setdefault((c_wh_id, c_item_id), []).append(
                {
                    "cabin_id": cab_id,
                    "cabin_name": cab_name,
                    "box_id": b_id,
                    "box_name": b_name,
                    "notes": c_notes,
                }
            )

    # 4. Load kits in scope & shortages in bulk
    kits = []
    if scoped_wh_ids:
        kits = (
            await db.execute(
                select(Kit).where(Kit.current_warehouse_id.in_(scoped_wh_ids)).order_by(Kit.label)
            )
        ).scalars().all()
    templates_map = {
        t.id: t for t in (await db.execute(select(KitTemplate).order_by(KitTemplate.name))).scalars().all()
    }
    kit_shortage_counts = await shortages_for_kits(db, [k.id for k in kits])

    holder_ids = {k.current_holder_user_id for k in kits if k.current_holder_user_id}
    kit_holders = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(holder_ids)))).all())
        if holder_ids
        else {}
    )

    # ── Compute sections ──
    total_usable_units = 0
    total_damaged_units = 0
    estimated_inventory_value = 0.0
    estimated_shortfall_cost = 0.0

    wh_acc: dict[uuid.UUID, dict] = {
        wh.id: {
            "warehouse_id": wh.id,
            "warehouse_name": wh.name,
            "location_id": loc.id,
            "location_name": loc.name,
            "item_ids": set(),
            "usable_units": 0,
            "damaged_units": 0,
            "kits_total": 0,
            "kits_ready": 0,
            "kits_out": 0,
            "estimated_value_aed": 0.0,
        }
        for wh, loc in wh_pairs
    }

    below_expected: list[dict] = []
    damaged_stock: list[dict] = []
    item_location_rows: list[dict] = []
    qty_by_item: dict[uuid.UUID, tuple[Item, int]] = {}

    for sl, item in stock_rows:
        wh, loc = wh_map[sl.warehouse_id]
        usable = int(sl.qty or 0)
        damaged = int(sl.damaged_qty or 0)
        shortfall = (
            max(0, sl.expected_amount - usable) if sl.expected_amount is not None else 0
        )

        total_usable_units += usable
        total_damaged_units += damaged

        ref = ref_price_by_item.get(item.id)
        unit_price = float(ref[0].unit_price_aed) if ref else None
        if unit_price is not None:
            row_val = usable * unit_price
            estimated_inventory_value += row_val
            wh_acc[wh.id]["estimated_value_aed"] += row_val

        wh_acc[wh.id]["item_ids"].add(item.id)
        wh_acc[wh.id]["usable_units"] += usable
        wh_acc[wh.id]["damaged_units"] += damaged

        prev_item, prev_qty = qty_by_item.get(item.id, (item, 0))
        qty_by_item[item.id] = (prev_item, prev_qty + usable)

        if shortfall > 0 and sl.expected_amount is not None:
            restock_cost = round(shortfall * unit_price, 2) if unit_price is not None else None
            if restock_cost is not None:
                estimated_shortfall_cost += restock_cost
            below_expected.append(
                {
                    "item_id": item.id,
                    "item_name": item.name,
                    "category": item.category,
                    "warehouse_id": wh.id,
                    "warehouse_name": wh.name,
                    "location_name": loc.name,
                    "qty": usable,
                    "expected_amount": sl.expected_amount,
                    "shortfall": shortfall,
                    "preferred_vendor_id": ref[1].id if ref else None,
                    "preferred_vendor_name": ref[1].name if ref else None,
                    "unit_price_aed": unit_price,
                    "estimated_restock_cost_aed": restock_cost,
                }
            )

        if damaged > 0:
            damaged_stock.append(
                {
                    "item_id": item.id,
                    "item_name": item.name,
                    "category": item.category,
                    "warehouse_id": wh.id,
                    "warehouse_name": wh.name,
                    "location_name": loc.name,
                    "qty": usable,
                    "damaged_qty": damaged,
                }
            )

        item_location_rows.append(
            {
                "item_id": item.id,
                "item_name": item.name,
                "category": item.category,
                "subcategory": item.subcategory,
                "warehouse_id": wh.id,
                "warehouse_name": wh.name,
                "location_name": loc.name,
                "qty": usable,
                "expected_amount": sl.expected_amount,
                "damaged_qty": damaged,
                "shortfall": shortfall,
                "cabins": cabins_by_stock.get((wh.id, item.id), []),
            }
        )

    below_expected.sort(key=lambda r: (-r["shortfall"], r["item_name"]))
    damaged_stock.sort(key=lambda r: (-r["damaged_qty"], r["item_name"]))

    # Kits stats
    ready_kits = 0
    incomplete_kits = 0
    kits_out_count = 0
    damaged_kits: list[dict] = []
    wh_kit_acc: dict[uuid.UUID, dict] = {
        wh.id: {
            "warehouse_id": wh.id,
            "warehouse_name": wh.name,
            "location_name": loc.name,
            "total": 0,
            "on_shelf_working": 0,
            "out_with_person": 0,
            "damaged": 0,
            "retired_or_lost": 0,
            "sold": 0,
        }
        for wh, loc in wh_pairs
    }
    tpl_acc: dict[uuid.UUID, dict] = {}
    people_acc: dict[uuid.UUID, dict] = {}

    for k in kits:
        wh, loc = wh_map[k.current_warehouse_id]
        tpl = templates_map.get(k.template_id)
        tpl_name = tpl.name if tpl else ""
        tpl_code = tpl.code if tpl else ""
        sc = kit_shortage_counts.get(k.id, 0)
        is_out = k.current_holder_user_id is not None
        is_ready = k.status == "working" and not is_out and sc == 0

        if is_ready:
            ready_kits += 1
        if k.status == "working" and sc > 0:
            incomplete_kits += 1
        if is_out:
            kits_out_count += 1

        w_entry = wh_acc[wh.id]
        w_entry["kits_total"] += 1
        if is_ready:
            w_entry["kits_ready"] += 1
        if is_out:
            w_entry["kits_out"] += 1

        wk = wh_kit_acc[wh.id]
        wk["total"] += 1
        if k.status == "working" and not is_out:
            wk["on_shelf_working"] += 1
        if is_out:
            wk["out_with_person"] += 1
        if k.status == "damaged":
            wk["damaged"] += 1
            damaged_kits.append(
                {
                    "kit_id": k.id,
                    "label": k.label,
                    "template_name": tpl_name,
                    "warehouse_id": wh.id,
                    "warehouse_name": wh.name,
                    "location_name": loc.name,
                    "holder_name": kit_holders.get(k.current_holder_user_id)
                    if k.current_holder_user_id
                    else None,
                    "notes": k.notes,
                }
            )
        elif k.status in ("retired", "lost"):
            wk["retired_or_lost"] += 1
        elif k.status == "sold":
            wk["sold"] += 1

        ta = tpl_acc.setdefault(
            k.template_id,
            {
                "template_id": k.template_id,
                "template_name": tpl_name,
                "template_code": tpl_code,
                "total": 0,
                "ready": 0,
                "incomplete": 0,
                "out_with_person": 0,
                "damaged": 0,
                "retired_or_lost": 0,
                "sold": 0,
            },
        )
        ta["total"] += 1
        if is_ready:
            ta["ready"] += 1
        if k.status == "working" and sc > 0:
            ta["incomplete"] += 1
        if is_out:
            ta["out_with_person"] += 1
        if k.status == "damaged":
            ta["damaged"] += 1
        elif k.status in ("retired", "lost"):
            ta["retired_or_lost"] += 1
        elif k.status == "sold":
            ta["sold"] += 1

        if is_out and k.current_holder_user_id is not None:
            pa = people_acc.setdefault(
                k.current_holder_user_id,
                {
                    "holder_user_id": k.current_holder_user_id,
                    "holder_name": kit_holders.get(k.current_holder_user_id, "Unknown"),
                    "kits_count": 0,
                    "kits": [],
                },
            )
            pa["kits_count"] += 1
            pa["kits"].append(
                {
                    "kit_id": k.id,
                    "label": k.label,
                    "template_name": tpl_name,
                    "status": k.status,
                    "warehouse_name": wh.name,
                }
            )

    # 5. Overdue loans in scope
    overdue_moves = await overdue(db, as_of=today)
    if location_id is not None:
        overdue_moves = [
            m
            for m in overdue_moves
            if m.from_location_id == location_id or m.from_location_id is None
        ]
    if warehouse_id is not None:
        overdue_moves = [
            m
            for m in overdue_moves
            if m.from_warehouse_id == warehouse_id or m.from_warehouse_id is None
        ]

    od_user_ids = {m.to_user_id for m in overdue_moves if m.to_user_id}
    od_item_ids = {m.item_id for m in overdue_moves if m.item_id}
    od_kit_ids = {m.kit_id for m in overdue_moves if m.kit_id}
    od_wh_ids = {m.from_warehouse_id for m in overdue_moves if m.from_warehouse_id}

    od_users = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(od_user_ids)))).all())
        if od_user_ids
        else {}
    )
    od_items = (
        dict((await db.execute(select(Item.id, Item.name).where(Item.id.in_(od_item_ids)))).all())
        if od_item_ids
        else {}
    )
    od_kits = (
        dict((await db.execute(select(Kit.id, Kit.label).where(Kit.id.in_(od_kit_ids)))).all())
        if od_kit_ids
        else {}
    )
    od_whs = (
        dict((await db.execute(select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(od_wh_ids)))).all())
        if od_wh_ids
        else {}
    )

    overdue_loans = [
        {
            "movement_id": m.id,
            "subject_type": "kit" if m.kit_id else "item",
            "kit_id": m.kit_id,
            "kit_label": od_kits.get(m.kit_id) if m.kit_id else None,
            "item_id": m.item_id,
            "item_name": od_items.get(m.item_id) if m.item_id else None,
            "qty": m.qty,
            "holder_user_id": m.to_user_id,
            "holder_name": od_users.get(m.to_user_id) if m.to_user_id else None,
            "from_warehouse_id": m.from_warehouse_id,
            "from_warehouse_name": od_whs.get(m.from_warehouse_id) if m.from_warehouse_id else None,
            "due_back_on": m.due_back_on,
            "days_overdue": max(1, (today - m.due_back_on).days),
        }
        for m in overdue_moves
    ]

    # 6. Recent writeoffs in scope
    wo_stmt = (
        select(Movement)
        .where(Movement.reason == "writeoff")
        .order_by(Movement.created_at.desc())
        .limit(20)
    )
    if warehouse_id is not None:
        wo_stmt = wo_stmt.where(
            (Movement.from_warehouse_id == warehouse_id) | (Movement.from_warehouse_id.is_(None))
        )
    elif location_id is not None:
        wo_stmt = wo_stmt.where(
            (Movement.from_location_id == location_id) | (Movement.from_location_id.is_(None))
        )
    wo_rows = (await db.execute(wo_stmt)).scalars().all()
    wo_user_ids = {m.created_by for m in wo_rows if m.created_by}
    wo_item_ids = {m.item_id for m in wo_rows if m.item_id}
    wo_kit_ids = {m.kit_id for m in wo_rows if m.kit_id}
    wo_wh_ids = {m.from_warehouse_id for m in wo_rows if m.from_warehouse_id}
    wo_users = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(wo_user_ids)))).all())
        if wo_user_ids
        else {}
    )
    wo_items = (
        dict((await db.execute(select(Item.id, Item.name).where(Item.id.in_(wo_item_ids)))).all())
        if wo_item_ids
        else {}
    )
    wo_kits = (
        dict((await db.execute(select(Kit.id, Kit.label).where(Kit.id.in_(wo_kit_ids)))).all())
        if wo_kit_ids
        else {}
    )
    wo_whs = (
        dict((await db.execute(select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(wo_wh_ids)))).all())
        if wo_wh_ids
        else {}
    )
    recent_writeoffs = [
        {
            "movement_id": m.id,
            "subject_type": "kit" if m.kit_id else "item",
            "kit_id": m.kit_id,
            "kit_label": wo_kits.get(m.kit_id) if m.kit_id else None,
            "item_id": m.item_id,
            "item_name": wo_items.get(m.item_id) if m.item_id else None,
            "qty": m.qty,
            "warehouse_name": wo_whs.get(m.from_warehouse_id) if m.from_warehouse_id else None,
            "note": m.note,
            "created_at": m.created_at,
            "created_by_name": wo_users.get(m.created_by) if m.created_by else None,
        }
        for m in wo_rows
    ]

    # 7. Kits missing items (from fulfilment queue)
    f_queue = await fulfilment_queue(db, location_id=location_id)
    if warehouse_id is not None:
        f_queue = [q for q in f_queue if q["warehouse_id"] == warehouse_id]
    awaiting_parts_count = sum(1 for q in f_queue if q["awaiting_parts_since"] is not None)

    # 8. Spend Analytics (valuation + recent price changes)
    valued_items_count = 0
    unpriced_items_count = 0
    top_valued_items: list[dict] = []
    for it_id, (it, tot_qty) in qty_by_item.items():
        ref = ref_price_by_item.get(it_id)
        if ref is None:
            unpriced_items_count += 1
        else:
            valued_items_count += 1
            up = float(ref[0].unit_price_aed)
            top_valued_items.append(
                {
                    "item_id": it_id,
                    "item_name": it.name,
                    "category": it.category,
                    "total_qty": tot_qty,
                    "unit_price_aed": round(up, 2),
                    "total_value_aed": round(tot_qty * up, 2),
                    "vendor_name": ref[1].name,
                }
            )
    top_valued_items.sort(key=lambda r: (-r["total_value_aed"], r["item_name"]))
    top_valued_items = top_valued_items[:10]

    pl_rows = (
        await db.execute(
            select(VendorItemPriceLog, VendorItem, Vendor, Item)
            .join(VendorItem, VendorItem.id == VendorItemPriceLog.vendor_item_id)
            .join(Vendor, Vendor.id == VendorItem.vendor_id)
            .join(Item, Item.id == VendorItem.item_id)
            .order_by(VendorItemPriceLog.changed_at.desc())
            .limit(15)
        )
    ).all()
    pl_user_ids = {log.changed_by for log, _, _, _ in pl_rows if log.changed_by}
    pl_users = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(pl_user_ids)))).all())
        if pl_user_ids
        else {}
    )
    recent_price_changes = []
    for log, vi, vend, it in pl_rows:
        old_p = float(log.old_price_aed) if log.old_price_aed is not None else None
        new_p = float(log.new_price_aed)
        delta_pct = (
            round(((new_p - old_p) / old_p) * 100.0, 2)
            if old_p is not None and old_p > 0
            else None
        )
        recent_price_changes.append(
            {
                "id": log.id,
                "vendor_item_id": vi.id,
                "vendor_id": vend.id,
                "vendor_name": vend.name,
                "item_id": it.id,
                "item_name": it.name,
                "old_price_aed": old_p,
                "new_price_aed": new_p,
                "delta_pct": delta_pct,
                "source": log.source,
                "note": log.note,
                "changed_by_name": pl_users.get(log.changed_by) if log.changed_by else None,
                "changed_at": log.changed_at,
            }
        )

    # 8b. Procurement spend analytics (M2)
    proc_filtered = location_id is not None or warehouse_id is not None
    if proc_filtered and not scoped_wh_ids:
        proc_reqs = []
    else:
        proc_stmt = select(ProcurementRequest).order_by(ProcurementRequest.created_at.asc())
        if proc_filtered:
            proc_stmt = proc_stmt.where(ProcurementRequest.target_warehouse_id.in_(scoped_wh_ids))
        proc_reqs = (await db.execute(proc_stmt)).scalars().all()

    proc_pending_count = 0
    proc_in_progress_count = 0
    spend_req_ids: list[uuid.UUID] = []
    spend_reqs: list[ProcurementRequest] = []
    for pr in proc_reqs:
        if pr.status in ("pending_approval", "clarification_needed"):
            proc_pending_count += 1
        if pr.status in ("under_processing", "partially_received"):
            proc_in_progress_count += 1
        is_spend = pr.status in ("resolved", "partially_received") or (
            pr.status == "under_processing"
            and (pr.purchased_at is not None or pr.receipt_form_confirmed_at is not None)
        )
        if is_spend:
            spend_req_ids.append(pr.id)
            spend_reqs.append(pr)

    spend_lines_by_req: dict[uuid.UUID, list[ProcurementRequestItem]] = {}
    vendor_spend_acc: dict[uuid.UUID | None, dict] = {}
    if spend_req_ids:
        sp_lines = (
            await db.execute(
                select(ProcurementRequestItem).where(
                    ProcurementRequestItem.request_id.in_(spend_req_ids)
                )
            )
        ).scalars().all()
        sp_vids = {ln.vendor_id for ln in sp_lines if ln.vendor_id}
        sp_vendors = (
            dict((await db.execute(select(Vendor.id, Vendor.name).where(Vendor.id.in_(sp_vids)))).all())
            if sp_vids
            else {}
        )
        for ln in sp_lines:
            spend_lines_by_req.setdefault(ln.request_id, []).append(ln)
            unit_p = (
                float(ln.actual_unit_price_aed)
                if ln.actual_unit_price_aed is not None
                else (
                    float(ln.estimated_unit_price_aed)
                    if ln.estimated_unit_price_aed is not None
                    else 0.0
                )
            )
            basis_qty = ln.received_qty if ln.received_qty > 0 else ln.quantity
            line_spend = unit_p * basis_qty
            if line_spend <= 0 and ln.vendor_id is None:
                continue
            v_entry = vendor_spend_acc.setdefault(
                ln.vendor_id,
                {
                    "vendor_id": ln.vendor_id,
                    "vendor_name": sp_vendors.get(ln.vendor_id, "Unassigned Vendor")
                    if ln.vendor_id
                    else "Unassigned Vendor",
                    "spend_aed": 0.0,
                    "line_count": 0,
                },
            )
            v_entry["spend_aed"] += line_spend
            v_entry["line_count"] += 1

    monthly_spend_acc: dict[str, dict] = {}
    procurement_total_spend = 0.0
    for pr in spend_reqs:
        req_lines = spend_lines_by_req.get(pr.id, [])
        if req_lines:
            req_spend = sum(
                (
                    float(ln.actual_unit_price_aed)
                    if ln.actual_unit_price_aed is not None
                    else (
                        float(ln.estimated_unit_price_aed)
                        if ln.estimated_unit_price_aed is not None
                        else 0.0
                    )
                )
                * (ln.received_qty if ln.received_qty > 0 else ln.quantity)
                for ln in req_lines
            )
        else:
            req_spend = float(pr.actual_total_aed or pr.estimated_total_aed or 0)
        if req_spend == 0.0 and pr.actual_total_aed is not None:
            req_spend = float(pr.actual_total_aed)
        procurement_total_spend += req_spend
        dt_ref = pr.resolved_at or pr.purchased_at or pr.receipt_form_confirmed_at or pr.created_at
        month_key = dt_ref.strftime("%Y-%m") if dt_ref else "Unknown"
        m_entry = monthly_spend_acc.setdefault(
            month_key, {"month": month_key, "spend_aed": 0.0, "request_count": 0}
        )
        m_entry["spend_aed"] += req_spend
        m_entry["request_count"] += 1

    procurement_spend_monthly = [
        {
            "month": entry["month"],
            "spend_aed": round(entry["spend_aed"], 2),
            "request_count": entry["request_count"],
        }
        for entry in sorted(monthly_spend_acc.values(), key=lambda x: x["month"])
    ]
    procurement_spend_by_vendor = [
        {
            "vendor_id": entry["vendor_id"],
            "vendor_name": entry["vendor_name"],
            "spend_aed": round(entry["spend_aed"], 2),
            "line_count": entry["line_count"],
        }
        for entry in sorted(
            vendor_spend_acc.values(), key=lambda x: (-x["spend_aed"], x["vendor_name"])
        )
    ]

    warehouse_summaries = [
        {
            "warehouse_id": entry["warehouse_id"],
            "warehouse_name": entry["warehouse_name"],
            "location_id": entry["location_id"],
            "location_name": entry["location_name"],
            "distinct_items": len(entry["item_ids"]),
            "usable_units": entry["usable_units"],
            "damaged_units": entry["damaged_units"],
            "kits_total": entry["kits_total"],
            "kits_ready": entry["kits_ready"],
            "kits_out": entry["kits_out"],
            "estimated_value_aed": round(entry["estimated_value_aed"], 2),
        }
        for entry in wh_acc.values()
    ]

    return {
        "summary": {
            "total_catalog_items": total_catalog_items,
            "total_usable_units": total_usable_units,
            "total_damaged_units": total_damaged_units,
            "below_expected_count": len(below_expected),
            "overdue_loans_count": len(overdue_loans),
            "total_kits": len(kits),
            "ready_kits": ready_kits,
            "incomplete_kits": incomplete_kits,
            "kits_out_count": kits_out_count,
            "damaged_kits_count": len(damaged_kits),
            "kits_missing_items_count": len(f_queue),
            "estimated_inventory_value_aed": round(estimated_inventory_value, 2),
            "estimated_shortfall_cost_aed": round(estimated_shortfall_cost, 2),
        },
        "warehouses": warehouse_summaries,
        "missing": {
            "below_expected": below_expected,
            "overdue_loans": overdue_loans,
        },
        "damaged": {
            "damaged_kits": damaged_kits,
            "damaged_stock": damaged_stock,
            "recent_writeoffs": recent_writeoffs,
        },
        "kits_missing_items": {
            "total_kits_missing": len(f_queue),
            "awaiting_parts_count": awaiting_parts_count,
            "kits": [
                {
                    "kit_id": q["kit_id"],
                    "label": q["label"],
                    "template_name": q["template_name"],
                    "status": q["status"],
                    "warehouse_id": q["warehouse_id"],
                    "warehouse_name": q["warehouse_name"],
                    "location_name": q["location_name"],
                    "out_with_someone": q["out_with_someone"],
                    "awaiting_parts_since": q["awaiting_parts_since"],
                    "awaiting_parts_note": q["awaiting_parts_note"],
                    "fixable_now": q["fixable_now"],
                    "shortages": q["shortages"],
                }
                for q in f_queue
            ],
        },
        "item_locations": {"rows": item_location_rows},
        "kit_locations": {
            "by_warehouse": list(wh_kit_acc.values()),
            "held_by_people": sorted(
                people_acc.values(), key=lambda p: (-p["kits_count"], p["holder_name"])
            ),
        },
        "kits_availability": {
            "templates": sorted(tpl_acc.values(), key=lambda t: t["template_name"]),
        },
        "spend_analytics": {
            "estimated_inventory_value_aed": round(estimated_inventory_value, 2),
            "estimated_shortfall_cost_aed": round(estimated_shortfall_cost, 2),
            "valued_items_count": valued_items_count,
            "unpriced_items_count": unpriced_items_count,
            "top_valued_items": top_valued_items,
            "recent_price_changes": recent_price_changes,
            "procurement_total_spend_aed": round(procurement_total_spend, 2),
            "procurement_pending_approval_count": proc_pending_count,
            "procurement_in_progress_count": proc_in_progress_count,
            "procurement_spend_monthly": procurement_spend_monthly,
            "procurement_spend_by_vendor": procurement_spend_by_vendor,
        },
    }
