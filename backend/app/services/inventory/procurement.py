"""Inventory Procurement & COO Approvals service (M2)."""

from __future__ import annotations

import io
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import openpyxl
from fastapi import HTTPException
from openpyxl.styles import Font, PatternFill
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import UserRole
from app.models.inventory.item import Item
from app.models.inventory.location import Location
from app.models.inventory.procurement import (
    ProcurementRequest,
    ProcurementRequestItem,
    ProcurementRequestNote,
)
from app.models.inventory.stock import StockLevel
from app.models.inventory.vendor import Vendor, VendorItem, VendorItemPriceLog
from app.models.inventory.warehouse import Warehouse
from app.models.user import User
from app.services import storage
from app.services.inventory.movements import confirm as confirm_movement
from app.services.inventory.movements import move
from app.services.notification import create_notification
from app.services.settings import get_portal_setting, set_portal_setting

SETTING_AUTO_APPROVE_CAP = "procurement_auto_approve_cap_aed"
SETTING_RECEIPT_FORM_URL = "procurement_receipt_form_url"
PROCUREMENT_RECEIPTS_BUCKET = "procurement-receipts"
MAX_RECEIPT_BYTES = 15 * 1024 * 1024
ALLOWED_RECEIPT_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
}

ACTIVE_INFLIGHT_STATUSES = ("under_processing", "partially_received")
COO_DECISION_ROLES = {"coo", "admin"}


def _q2(val: Decimal | float | int | str) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    s = val.strip()
    return s or None


# ── Settings ───────────────────────────────────────────────────────────────────


async def get_procurement_settings(db: AsyncSession) -> dict:
    cap_raw = await get_portal_setting(db, SETTING_AUTO_APPROVE_CAP, "")
    form_url = await get_portal_setting(db, SETTING_RECEIPT_FORM_URL, "")
    cap_val: float | None = None
    if cap_raw.strip():
        try:
            cap_val = round(float(cap_raw), 2)
        except ValueError:
            cap_val = None
    return {
        "auto_approve_cap_aed": cap_val,
        "receipt_form_url": form_url.strip() or None,
    }


async def update_procurement_settings(
    db: AsyncSession,
    *,
    auto_approve_cap_aed: Decimal | None,
    receipt_form_url: str | None,
) -> dict:
    cap_str = f"{_q2(auto_approve_cap_aed):.2f}" if auto_approve_cap_aed is not None else ""
    url_str = (receipt_form_url or "").strip()
    await set_portal_setting(db, SETTING_AUTO_APPROVE_CAP, cap_str)
    await set_portal_setting(db, SETTING_RECEIPT_FORM_URL, url_str)
    await db.commit()
    return await get_procurement_settings(db)


# ── Helpers: numbering, notifications, serialization ──────────────────────────


async def _next_request_number(db: AsyncSession) -> str:
    prefix = "PR-"
    existing = (
        await db.execute(
            select(ProcurementRequest.request_number).where(
                ProcurementRequest.request_number.like(f"{prefix}%")
            )
        )
    ).scalars().all()
    max_seq = 0
    for code in existing:
        tail = code.rsplit("-", 1)[-1]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1:04d}"


async def _notify_users(
    db: AsyncSession,
    *,
    user_ids: list[uuid.UUID],
    title: str,
    body: str,
    req_id: uuid.UUID,
    notif_type: str = "procurement",
) -> None:
    link = f"/operations/inventory/procurement?id={req_id}"
    for uid in dict.fromkeys(user_ids):
        await create_notification(db, uid, title=title, body=body, type=notif_type, link=link)


async def _notify_roles(
    db: AsyncSession,
    *,
    roles: list[UserRole],
    exclude_user_id: uuid.UUID | None,
    title: str,
    body: str,
    req_id: uuid.UUID,
) -> None:
    if not roles:
        return
    cond = or_(*[User.roles.any(r) for r in roles])
    stmt = select(User.id).where(User.status == "active", cond)
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    uids = list((await db.execute(stmt)).scalars().all())
    await _notify_users(db, user_ids=uids, title=title, body=body, req_id=req_id)


async def _notify_user(
    db: AsyncSession,
    *,
    user_id: uuid.UUID | None,
    exclude_user_id: uuid.UUID | None,
    title: str,
    body: str,
    req_id: uuid.UUID,
) -> None:
    if user_id is None or user_id == exclude_user_id:
        return
    await _notify_users(db, user_ids=[user_id], title=title, body=body, req_id=req_id)


async def _serialize_requests(
    db: AsyncSession,
    requests: list[ProcurementRequest],
    *,
    include_children: bool = False,
) -> list[dict]:
    if not requests:
        return []

    req_ids = [r.id for r in requests]
    wh_ids = {r.target_warehouse_id for r in requests if r.target_warehouse_id}
    user_ids: set[uuid.UUID] = set()
    for r in requests:
        for uid in (r.requested_by, r.reviewed_by, r.assigned_buyer_id, r.resolved_by):
            if uid:
                user_ids.add(uid)

    all_lines = (
        await db.execute(
            select(ProcurementRequestItem)
            .where(ProcurementRequestItem.request_id.in_(req_ids))
            .order_by(ProcurementRequestItem.sort_order, ProcurementRequestItem.created_at)
        )
    ).scalars().all()
    lines_by_req: dict[uuid.UUID, list[ProcurementRequestItem]] = {}
    vendor_ids: set[uuid.UUID] = set()
    item_ids: set[uuid.UUID] = set()
    for ln in all_lines:
        lines_by_req.setdefault(ln.request_id, []).append(ln)
        if ln.vendor_id:
            vendor_ids.add(ln.vendor_id)
        if ln.item_id:
            item_ids.add(ln.item_id)

    notes_by_req: dict[uuid.UUID, list[ProcurementRequestNote]] = {}
    if include_children:
        all_notes = (
            await db.execute(
                select(ProcurementRequestNote)
                .where(ProcurementRequestNote.request_id.in_(req_ids))
                .order_by(ProcurementRequestNote.created_at.asc())
            )
        ).scalars().all()
        for n in all_notes:
            notes_by_req.setdefault(n.request_id, []).append(n)
            if n.author_id:
                user_ids.add(n.author_id)

    wh_rows = (
        (
            await db.execute(
                select(Warehouse.id, Warehouse.name, Location.name)
                .join(Location, Location.id == Warehouse.location_id)
                .where(Warehouse.id.in_(wh_ids))
            )
        ).all()
        if wh_ids
        else []
    )
    wh_map = {row[0]: (row[1], row[2]) for row in wh_rows}

    users_map = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))).all())
        if user_ids
        else {}
    )
    vendors_map = (
        dict((await db.execute(select(Vendor.id, Vendor.name).where(Vendor.id.in_(vendor_ids)))).all())
        if vendor_ids
        else {}
    )
    items_map = (
        dict((await db.execute(select(Item.id, Item.name).where(Item.id.in_(item_ids)))).all())
        if item_ids
        else {}
    )

    receipt_form_url: str | None = None
    if include_children:
        settings_dict = await get_procurement_settings(db)
        receipt_form_url = settings_dict["receipt_form_url"]

    out: list[dict] = []
    for r in requests:
        wh_name, loc_name = wh_map.get(r.target_warehouse_id, (None, None)) if r.target_warehouse_id else (None, None)
        req_lines = lines_by_req.get(r.id, [])
        total_qty = sum(ln.quantity for ln in req_lines)
        total_received_qty = sum(ln.received_qty for ln in req_lines)
        receipt_url = (
            await storage.resolve_url(r.receipt_bucket, r.receipt_path)
            if r.receipt_bucket and r.receipt_path
            else None
        )
        has_receipt = bool(receipt_url or r.receipt_form_confirmed_at or r.payment_proof_url)

        base = {
            "id": r.id,
            "request_number": r.request_number,
            "title": r.title,
            "request_type": r.request_type,
            "category": r.category,
            "department": r.department,
            "priority": r.priority,
            "target_warehouse_id": r.target_warehouse_id,
            "target_warehouse_name": wh_name,
            "target_location_name": loc_name,
            "delivery_location": r.delivery_location,
            "needed_by": r.needed_by,
            "justification": r.justification,
            "options_considered": r.options_considered,
            "fulfillment_mode": r.fulfillment_mode,
            "payment_proof_url": r.payment_proof_url,
            "receipt_filename": r.receipt_filename,
            "receipt_url": receipt_url,
            "has_receipt": has_receipt,
            "receipt_form_confirmed_at": r.receipt_form_confirmed_at,
            "status": r.status,
            "labels": [str(l) for l in (r.labels or []) if str(l).strip()],
            "requires_approval": r.requires_approval,
            "auto_approved": r.auto_approved,
            "auto_approval_reason": r.auto_approval_reason,
            "estimated_total_aed": float(r.estimated_total_aed or 0),
            "actual_total_aed": float(r.actual_total_aed) if r.actual_total_aed is not None else None,
            "requested_by": r.requested_by,
            "requested_by_name": users_map.get(r.requested_by),
            "reviewed_by": r.reviewed_by,
            "reviewed_by_name": users_map.get(r.reviewed_by) if r.reviewed_by else None,
            "reviewed_at": r.reviewed_at,
            "assigned_buyer_id": r.assigned_buyer_id,
            "assigned_buyer_name": users_map.get(r.assigned_buyer_id) if r.assigned_buyer_id else None,
            "purchased_at": r.purchased_at,
            "resolved_by": r.resolved_by,
            "resolved_by_name": users_map.get(r.resolved_by) if r.resolved_by else None,
            "resolved_at": r.resolved_at,
            "item_count": len(req_lines),
            "total_qty": total_qty,
            "total_received_qty": total_received_qty,
            "created_at": r.created_at,
            "updated_at": r.updated_at,
        }

        if include_children:
            base["receipt_form_url"] = receipt_form_url
            base["items"] = [
                {
                    "id": ln.id,
                    "sort_order": ln.sort_order,
                    "item_id": ln.item_id,
                    "catalog_item_name": items_map.get(ln.item_id) if ln.item_id else None,
                    "is_new_item": ln.is_new_item,
                    "item_name": ln.item_name,
                    "proposed_category": ln.proposed_category,
                    "proposed_subcategory": ln.proposed_subcategory,
                    "specification": ln.specification,
                    "quantity": ln.quantity,
                    "received_qty": ln.received_qty,
                    "remaining_qty": max(0, ln.quantity - ln.received_qty),
                    "estimated_unit_price_aed": (
                        float(ln.estimated_unit_price_aed)
                        if ln.estimated_unit_price_aed is not None
                        else None
                    ),
                    "actual_unit_price_aed": (
                        float(ln.actual_unit_price_aed)
                        if ln.actual_unit_price_aed is not None
                        else None
                    ),
                    "vendor_id": ln.vendor_id,
                    "vendor_name": vendors_map.get(ln.vendor_id) if ln.vendor_id else None,
                    "vendor_item_id": ln.vendor_item_id,
                    "product_url": ln.product_url,
                    "shortfall_snapshot": ln.shortfall_snapshot,
                    "par_eligible": ln.par_eligible,
                    "line_estimated_total_aed": (
                        round(float(ln.estimated_unit_price_aed) * ln.quantity, 2)
                        if ln.estimated_unit_price_aed is not None
                        else None
                    ),
                    "line_actual_total_aed": (
                        round(float(ln.actual_unit_price_aed) * ln.quantity, 2)
                        if ln.actual_unit_price_aed is not None
                        else None
                    ),
                    "notes": ln.notes,
                }
                for ln in req_lines
            ]
            base["notes"] = [
                {
                    "id": n.id,
                    "author_id": n.author_id,
                    "author_name": users_map.get(n.author_id) if n.author_id else "System",
                    "note_type": n.note_type,
                    "body": n.body,
                    "created_at": n.created_at,
                }
                for n in notes_by_req.get(r.id, [])
            ]

        out.append(base)
    return out


# ── Par-Level Auto-Approval Evaluator ─────────────────────────────────────────


async def _load_ref_prices(db: AsyncSession, item_ids: set[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
    if not item_ids:
        return {}
    rows = (
        await db.execute(
            select(VendorItem.item_id, VendorItem.unit_price_aed)
            .where(VendorItem.item_id.in_(item_ids))
            .order_by(
                VendorItem.is_preferred.desc(),
                VendorItem.last_price_at.desc(),
                VendorItem.unit_price_aed.asc(),
            )
        )
    ).all()
    prices: dict[uuid.UUID, Decimal] = {}
    for item_id, unit_price in rows:
        if item_id not in prices and unit_price is not None:
            prices[item_id] = _q2(unit_price)
    return prices


async def evaluate_par_eligibility(
    db: AsyncSession,
    *,
    request_type: str,
    target_warehouse_id: uuid.UUID | None,
    lines: list[dict],
    exclude_request_id: uuid.UUID | None = None,
) -> dict:
    """Determine if a request qualifies for automatic par-level approval."""
    settings_dict = await get_procurement_settings(db)
    cap_aed = settings_dict["auto_approve_cap_aed"]

    item_ids = {ln["item_id"] for ln in lines if ln.get("item_id") and not ln.get("is_new_item")}
    ref_prices = await _load_ref_prices(db, item_ids)

    stock_map: dict[uuid.UUID, StockLevel] = {}
    inflight_map: dict[uuid.UUID, int] = {}
    if target_warehouse_id is not None and item_ids:
        sl_rows = (
            await db.execute(
                select(StockLevel).where(
                    StockLevel.warehouse_id == target_warehouse_id,
                    StockLevel.item_id.in_(item_ids),
                )
            )
        ).scalars().all()
        stock_map = {sl.item_id: sl for sl in sl_rows}

        inf_stmt = (
            select(
                ProcurementRequestItem.item_id,
                func.sum(ProcurementRequestItem.quantity - ProcurementRequestItem.received_qty),
            )
            .join(ProcurementRequest, ProcurementRequest.id == ProcurementRequestItem.request_id)
            .where(
                ProcurementRequest.target_warehouse_id == target_warehouse_id,
                ProcurementRequest.status.in_(ACTIVE_INFLIGHT_STATUSES),
                ProcurementRequestItem.item_id.in_(item_ids),
            )
            .group_by(ProcurementRequestItem.item_id)
        )
        if exclude_request_id is not None:
            inf_stmt = inf_stmt.where(ProcurementRequest.id != exclude_request_id)
        for iid, pending_qty in (await db.execute(inf_stmt)).all():
            if iid and pending_qty:
                inflight_map[iid] = max(0, int(pending_qty))

    agg_requested: dict[uuid.UUID, int] = {}
    for ln in lines:
        if ln.get("item_id") and not ln.get("is_new_item"):
            agg_requested[ln["item_id"]] = agg_requested.get(ln["item_id"], 0) + int(ln["quantity"])

    estimated_total = Decimal("0.00")
    missing_price_for_cap = False
    line_checks: list[dict] = []
    blockers: list[str] = []

    if request_type != "inventory":
        blockers.append("General non-inventory requests require approval")
    if request_type == "inventory" and target_warehouse_id is None:
        blockers.append("Target warehouse is required for par-level auto-approval")
    if not lines:
        blockers.append("At least one line item is required")

    for ln in lines:
        iid = ln.get("item_id")
        is_new = bool(ln.get("is_new_item"))
        qty = int(ln["quantity"])
        est_price = (
            _q2(ln["estimated_unit_price_aed"])
            if ln.get("estimated_unit_price_aed") is not None
            else ref_prices.get(iid) if iid else None
        )
        if est_price is not None:
            estimated_total += est_price * qty
        else:
            missing_price_for_cap = True

        shortfall_snap: int | None = None
        in_flight = 0
        rem_shortfall: int | None = None
        par_ok = False
        line_reason: str | None = None

        if request_type != "inventory":
            line_reason = "Non-inventory item requires approval"
        elif is_new or iid is None:
            line_reason = "Proposed new item requires approval"
        elif target_warehouse_id is None:
            line_reason = "No target warehouse selected"
        else:
            sl = stock_map.get(iid)
            if sl is None or sl.expected_amount is None:
                line_reason = "No expected par level configured at this warehouse"
            else:
                usable = int(sl.qty or 0)
                shortfall_snap = max(0, int(sl.expected_amount) - usable)
                in_flight = inflight_map.get(iid, 0)
                rem_shortfall = max(0, shortfall_snap - in_flight)
                total_for_item = agg_requested.get(iid, qty)
                if shortfall_snap <= 0:
                    line_reason = "Warehouse stock is already at or above expected par level"
                elif total_for_item > rem_shortfall:
                    line_reason = (
                        f"Requested total ({total_for_item}) exceeds remaining shortfall "
                        f"({rem_shortfall}; in-flight {in_flight})"
                    )
                else:
                    par_ok = True

        if not par_ok and line_reason and line_reason not in blockers:
            blockers.append(f"{ln['item_name']}: {line_reason}")

        line_checks.append(
            {
                "item_id": iid,
                "item_name": ln["item_name"],
                "quantity": qty,
                "shortfall_snapshot": shortfall_snap,
                "in_flight_qty": in_flight,
                "remaining_shortfall": rem_shortfall,
                "par_eligible": par_ok,
                "resolved_unit_price_aed": float(est_price) if est_price is not None else None,
                "reason": line_reason,
            }
        )

    est_total_float = round(float(estimated_total), 2)
    if cap_aed is not None and cap_aed > 0:
        if missing_price_for_cap:
            blockers.append(
                f"Estimated unit prices are required to verify the AED {cap_aed:.2f} auto-approval cap"
            )
        elif est_total_float > cap_aed:
            blockers.append(
                f"Estimated total AED {est_total_float:.2f} exceeds auto-approval cap AED {cap_aed:.2f}"
            )

    eligible = len(blockers) == 0 and all(c["par_eligible"] for c in line_checks)
    if eligible:
        reason = "All items are within warehouse expected par-level shortfalls and approval cap"
    else:
        reason = blockers[0] if blockers else "Requires approval"

    return {
        "eligible": eligible,
        "reason": reason,
        "estimated_total_aed": est_total_float,
        "auto_approve_cap_aed": cap_aed,
        "line_checks": line_checks,
    }


# ── Internal mutations (new item creation, vendor price sync) ─────────────────


async def _materialize_new_items(db: AsyncSession, request: ProcurementRequest) -> int:
    """Create Catalogue Item rows for proposed new items on approval or warehouse receipt."""
    created_count = 0
    lines = (
        await db.execute(
            select(ProcurementRequestItem)
            .where(ProcurementRequestItem.request_id == request.id)
            .order_by(ProcurementRequestItem.sort_order)
        )
    ).scalars().all()

    for ln in lines:
        if not ln.is_new_item or ln.item_id is not None:
            continue
        clean_name = ln.item_name.strip()
        existing = (
            await db.execute(select(Item).where(func.lower(Item.name) == clean_name.lower()))
        ).scalars().first()
        if existing is not None:
            ln.item_id = existing.id
            ln.is_new_item = False
            continue
        new_item = Item(
            id=uuid.uuid4(),
            name=clean_name,
            category=(ln.proposed_category or "other").strip().lower()[:32] or "other",
            subcategory=_clean_opt(ln.proposed_subcategory),
            notes=_clean_opt(ln.specification),
            returnable_default=False,
        )
        db.add(new_item)
        await db.flush()
        ln.item_id = new_item.id
        ln.is_new_item = False
        created_count += 1
    return created_count


async def _sync_vendor_price_from_procurement(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    request: ProcurementRequest,
    line: ProcurementRequestItem,
) -> None:
    if line.item_id is None or line.vendor_id is None or line.actual_unit_price_aed is None:
        return
    new_price = _q2(line.actual_unit_price_aed)
    now = datetime.now(timezone.utc)
    note_text = f"Procurement {request.request_number}"

    vi = (
        await db.execute(
            select(VendorItem).where(
                VendorItem.vendor_id == line.vendor_id,
                VendorItem.item_id == line.item_id,
            )
        )
    ).scalars().first()

    if vi is None:
        vi = VendorItem(
            id=uuid.uuid4(),
            vendor_id=line.vendor_id,
            item_id=line.item_id,
            product_url=_clean_opt(line.product_url),
            unit_price_aed=new_price,
            currency="AED",
            is_preferred=False,
            last_price_at=now,
            created_at=now,
            updated_at=now,
        )
        db.add(vi)
        await db.flush()
        db.add(
            VendorItemPriceLog(
                id=uuid.uuid4(),
                vendor_item_id=vi.id,
                old_price_aed=None,
                new_price_aed=new_price,
                source="procurement",
                note=note_text,
                procurement_request_id=request.id,
                changed_by=actor_user_id,
                changed_at=now,
            )
        )
    else:
        if line.product_url and _clean_opt(line.product_url) != vi.product_url:
            vi.product_url = _clean_opt(line.product_url)
        old_price = _q2(vi.unit_price_aed)
        if new_price != old_price:
            vi.unit_price_aed = new_price
            vi.last_price_at = now
            db.add(
                VendorItemPriceLog(
                    id=uuid.uuid4(),
                    vendor_item_id=vi.id,
                    old_price_aed=old_price,
                    new_price_aed=new_price,
                    source="procurement",
                    note=note_text,
                    procurement_request_id=request.id,
                    changed_by=actor_user_id,
                    changed_at=now,
                )
            )
        vi.updated_at = now

    line.vendor_item_id = vi.id
    await db.flush()


async def _validate_request_lines(
    db: AsyncSession,
    *,
    request_type: str,
    target_warehouse_id: uuid.UUID | None,
    raw_lines: list[dict],
) -> tuple[list[dict], Decimal]:
    if request_type == "inventory" and target_warehouse_id is None:
        raise HTTPException(400, detail="Target warehouse is required for inventory procurement")
    if target_warehouse_id is not None and await db.get(Warehouse, target_warehouse_id) is None:
        raise HTTPException(404, detail="Target warehouse not found")
    if not raw_lines:
        raise HTTPException(400, detail="At least one line item is required")

    item_ids = {ln["item_id"] for ln in raw_lines if ln.get("item_id")}
    vendor_ids = {ln["vendor_id"] for ln in raw_lines if ln.get("vendor_id")}

    valid_items = (
        dict((await db.execute(select(Item.id, Item).where(Item.id.in_(item_ids)))).all())
        if item_ids
        else {}
    )
    valid_vendors = (
        set((await db.execute(select(Vendor.id).where(Vendor.id.in_(vendor_ids)))).scalars().all())
        if vendor_ids
        else set()
    )
    ref_prices = await _load_ref_prices(db, set(valid_items.keys()))

    normalized: list[dict] = []
    est_total = Decimal("0.00")
    for idx, ln in enumerate(raw_lines):
        is_new = bool(ln.get("is_new_item"))
        iid = ln.get("item_id")
        vid = ln.get("vendor_id")
        if vid is not None and vid not in valid_vendors:
            raise HTTPException(404, detail=f"Vendor not found on line {idx + 1}")
        if iid is not None:
            cat_item = valid_items.get(iid)
            if cat_item is None:
                raise HTTPException(404, detail=f"Catalogue item not found on line {idx + 1}")
            item_name = cat_item.name
            is_new = False
        else:
            item_name = (ln.get("item_name") or "").strip()
            if not item_name:
                raise HTTPException(400, detail=f"Item name is required on line {idx + 1}")

        est_price = (
            _q2(ln["estimated_unit_price_aed"])
            if ln.get("estimated_unit_price_aed") is not None
            else (ref_prices.get(iid) if iid else None)
        )
        qty = int(ln["quantity"])
        if est_price is not None:
            est_total += est_price * qty

        normalized.append(
            {
                "sort_order": idx,
                "item_id": iid,
                "is_new_item": is_new,
                "item_name": item_name,
                "proposed_category": _clean_opt(ln.get("proposed_category")),
                "proposed_subcategory": _clean_opt(ln.get("proposed_subcategory")),
                "specification": _clean_opt(ln.get("specification")),
                "quantity": qty,
                "estimated_unit_price_aed": est_price,
                "vendor_id": vid,
                "product_url": _clean_opt(ln.get("product_url")),
                "notes": _clean_opt(ln.get("notes")),
            }
        )

    return normalized, est_total


# ── Public Service Operations ─────────────────────────────────────────────────


async def create_request(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    data: dict,
) -> dict:
    raw_lines = [dict(ln) for ln in data["lines"]]
    normalized, est_total = await _validate_request_lines(
        db,
        request_type=data["request_type"],
        target_warehouse_id=data.get("target_warehouse_id"),
        raw_lines=raw_lines,
    )

    elig = await evaluate_par_eligibility(
        db,
        request_type=data["request_type"],
        target_warehouse_id=data.get("target_warehouse_id"),
        lines=normalized,
    )
    auto_approved = bool(elig["eligible"])
    status = "under_processing" if auto_approved else "pending_approval"

    now = datetime.now(timezone.utc)
    req_num = await _next_request_number(db)
    req = ProcurementRequest(
        id=uuid.uuid4(),
        request_number=req_num,
        title=data["title"].strip(),
        request_type=data["request_type"],
        category=_clean_opt(data.get("category")),
        department=_clean_opt(data.get("department")),
        priority=data.get("priority", "medium"),
        target_warehouse_id=data.get("target_warehouse_id"),
        delivery_location=_clean_opt(data.get("delivery_location")),
        needed_by=data.get("needed_by"),
        justification=_clean_opt(data.get("justification")),
        options_considered=_clean_opt(data.get("options_considered")),
        fulfillment_mode=data.get("fulfillment_mode", "team"),
        payment_proof_url=_clean_opt(data.get("payment_proof_url")),
        status=status,
        requires_approval=not auto_approved,
        auto_approved=auto_approved,
        auto_approval_reason=elig["reason"],
        estimated_total_aed=_q2(elig["estimated_total_aed"]),
        requested_by=actor_user_id,
        reviewed_at=now if auto_approved else None,
        created_at=now,
        updated_at=now,
    )
    db.add(req)
    await db.flush()

    for ln, check in zip(normalized, elig["line_checks"]):
        db.add(
            ProcurementRequestItem(
                id=uuid.uuid4(),
                request_id=req.id,
                sort_order=ln["sort_order"],
                item_id=ln["item_id"],
                is_new_item=ln["is_new_item"],
                item_name=ln["item_name"],
                proposed_category=ln["proposed_category"],
                proposed_subcategory=ln["proposed_subcategory"],
                specification=ln["specification"],
                quantity=ln["quantity"],
                received_qty=0,
                estimated_unit_price_aed=ln["estimated_unit_price_aed"],
                vendor_id=ln["vendor_id"],
                product_url=ln["product_url"],
                shortfall_snapshot=check["shortfall_snapshot"],
                par_eligible=check["par_eligible"],
                notes=ln["notes"],
            )
        )

    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor_user_id,
            note_type="approval" if auto_approved else "status_change",
            body=(
                f"Submitted and auto-approved: {elig['reason']}"
                if auto_approved
                else f"Submitted for approval ({elig['reason']})"
            ),
            created_at=now,
        )
    )
    await db.flush()

    if auto_approved:
        if req.fulfillment_mode == "team":
            await _notify_roles(
                db,
                roles=[UserRole.operations],
                exclude_user_id=actor_user_id,
                title=f"Procurement ready for Team purchase: {req.request_number}",
                body=f"{req.title} (auto-approved par restock)",
                req_id=req.id,
            )
    else:
        await _notify_roles(
            db,
            roles=[UserRole.coo, UserRole.admin],
            exclude_user_id=actor_user_id,
            title=f"Procurement approval needed: {req.request_number}",
            body=f"{req.title} — AED {float(req.estimated_total_aed):,.2f}",
            req_id=req.id,
        )

    await db.commit()
    return await get_request_detail(db, req.id)


async def list_requests(
    db: AsyncSession,
    *,
    status: str | None = None,
    warehouse_id: uuid.UUID | None = None,
    fulfillment_mode: str | None = None,
    request_type: str | None = None,
    mine_user_id: uuid.UUID | None = None,
    q: str | None = None,
) -> list[dict]:
    stmt = select(ProcurementRequest).order_by(ProcurementRequest.created_at.desc())
    if status:
        statuses = [s.strip() for s in status.split(",") if s.strip()]
        if len(statuses) == 1:
            stmt = stmt.where(ProcurementRequest.status == statuses[0])
        elif statuses:
            stmt = stmt.where(ProcurementRequest.status.in_(statuses))
    if warehouse_id is not None:
        stmt = stmt.where(ProcurementRequest.target_warehouse_id == warehouse_id)
    if fulfillment_mode:
        stmt = stmt.where(ProcurementRequest.fulfillment_mode == fulfillment_mode)
    if request_type:
        stmt = stmt.where(ProcurementRequest.request_type == request_type)
    if mine_user_id is not None:
        stmt = stmt.where(ProcurementRequest.requested_by == mine_user_id)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        stmt = stmt.where(
            ProcurementRequest.request_number.ilike(needle)
            | ProcurementRequest.title.ilike(needle)
            | ProcurementRequest.category.ilike(needle)
            | ProcurementRequest.department.ilike(needle)
        )
    rows = (await db.execute(stmt)).scalars().all()
    return await _serialize_requests(db, list(rows), include_children=False)


async def get_request_detail(db: AsyncSession, request_id: uuid.UUID) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    return (await _serialize_requests(db, [req], include_children=True))[0]


async def get_procurement_summary(db: AsyncSession, *, user_id: uuid.UUID) -> dict:
    rows = (
        await db.execute(
            select(ProcurementRequest.status, ProcurementRequest.requested_by)
        )
    ).all()
    counts = {
        "pending_approval": 0,
        "clarification_needed": 0,
        "under_processing": 0,
        "partially_received": 0,
        "resolved": 0,
        "rejected": 0,
        "cancelled": 0,
    }
    my_open = 0
    for st, req_by in rows:
        if st in counts:
            counts[st] += 1
        if req_by == user_id and st in (
            "pending_approval",
            "clarification_needed",
            "under_processing",
            "partially_received",
        ):
            my_open += 1
    return {
        "total": len(rows),
        **counts,
        "actionable_receive_count": counts["under_processing"] + counts["partially_received"],
        "my_open_count": my_open,
    }


def _assert_can_edit_request(req: ProcurementRequest, actor: User) -> None:
    if req.status not in ("pending_approval", "clarification_needed"):
        raise HTTPException(409, detail=f"Cannot edit request in status '{req.status}'")
    roles = set(actor.role_values)
    if req.requested_by != actor.id and not (roles & {"coo", "admin", "operations"}):
        raise HTTPException(403, detail="Only the requester or operations/COO can edit this request")


async def _apply_request_edit(
    db: AsyncSession,
    req: ProcurementRequest,
    *,
    data: dict,
) -> None:
    req_type = data.get("request_type") or req.request_type
    wh_id = data["target_warehouse_id"] if "target_warehouse_id" in data else req.target_warehouse_id

    for field in ("title", "request_type", "priority", "fulfillment_mode"):
        if field in data and data[field] is not None:
            setattr(req, field, data[field].strip() if isinstance(data[field], str) else data[field])
    for opt_field in (
        "category",
        "department",
        "delivery_location",
        "justification",
        "options_considered",
        "payment_proof_url",
    ):
        if opt_field in data:
            setattr(req, opt_field, _clean_opt(data[opt_field]))
    if "needed_by" in data:
        req.needed_by = data["needed_by"]
    if "target_warehouse_id" in data:
        req.target_warehouse_id = wh_id

    if data.get("lines") is not None:
        raw_lines = [dict(ln) for ln in data["lines"]]
        normalized, _ = await _validate_request_lines(
            db,
            request_type=req_type,
            target_warehouse_id=wh_id,
            raw_lines=raw_lines,
        )
        old_lines = (
            await db.execute(
                select(ProcurementRequestItem).where(ProcurementRequestItem.request_id == req.id)
            )
        ).scalars().all()
        for old_ln in old_lines:
            await db.delete(old_ln)
        await db.flush()

        elig = await evaluate_par_eligibility(
            db,
            request_type=req_type,
            target_warehouse_id=wh_id,
            lines=normalized,
            exclude_request_id=req.id,
        )
        req.estimated_total_aed = _q2(elig["estimated_total_aed"])
        req.auto_approval_reason = elig["reason"]
        for ln, check in zip(normalized, elig["line_checks"]):
            db.add(
                ProcurementRequestItem(
                    id=uuid.uuid4(),
                    request_id=req.id,
                    sort_order=ln["sort_order"],
                    item_id=ln["item_id"],
                    is_new_item=ln["is_new_item"],
                    item_name=ln["item_name"],
                    proposed_category=ln["proposed_category"],
                    proposed_subcategory=ln["proposed_subcategory"],
                    specification=ln["specification"],
                    quantity=ln["quantity"],
                    received_qty=0,
                    estimated_unit_price_aed=ln["estimated_unit_price_aed"],
                    vendor_id=ln["vendor_id"],
                    product_url=ln["product_url"],
                    shortfall_snapshot=check["shortfall_snapshot"],
                    par_eligible=check["par_eligible"],
                    notes=ln["notes"],
                )
            )


async def update_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    data: dict,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    _assert_can_edit_request(req, actor)
    await _apply_request_edit(db, req, data=data)
    req.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_request_detail(db, req.id)


async def approve_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    note: str | None = None,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status not in ("pending_approval", "clarification_needed"):
        raise HTTPException(409, detail=f"Cannot approve request in status '{req.status}'")

    created_items = await _materialize_new_items(db, req)
    now = datetime.now(timezone.utc)
    req.status = "under_processing"
    req.reviewed_by = actor.id
    req.reviewed_at = now
    req.updated_at = now

    body_text = (note or "").strip() or "Approved for procurement"
    if created_items:
        body_text = f"{body_text} ({created_items} new catalogue item(s) added)"
    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="approval",
            body=body_text,
            created_at=now,
        )
    )
    await db.flush()

    await _notify_user(
        db,
        user_id=req.requested_by,
        exclude_user_id=actor.id,
        title=f"Procurement approved: {req.request_number}",
        body=f"{req.title} — approved by {actor.full_name}",
        req_id=req.id,
    )
    if req.fulfillment_mode == "team":
        await _notify_roles(
            db,
            roles=[UserRole.operations],
            exclude_user_id=actor.id,
            title=f"Procurement ready for Team purchase: {req.request_number}",
            body=f"{req.title} — AED {float(req.estimated_total_aed):,.2f}",
            req_id=req.id,
        )

    await db.commit()
    return await get_request_detail(db, req.id)


async def reject_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    note: str | None,
) -> dict:
    reason = (note or "").strip()
    if not reason:
        raise HTTPException(400, detail="A rejection reason is required")
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status not in ("pending_approval", "clarification_needed"):
        raise HTTPException(409, detail=f"Cannot reject request in status '{req.status}'")

    now = datetime.now(timezone.utc)
    req.status = "rejected"
    req.reviewed_by = actor.id
    req.reviewed_at = now
    req.updated_at = now

    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="rejection",
            body=reason,
            created_at=now,
        )
    )
    await db.flush()

    await _notify_user(
        db,
        user_id=req.requested_by,
        exclude_user_id=actor.id,
        title=f"Procurement rejected: {req.request_number}",
        body=reason,
        req_id=req.id,
    )
    await db.commit()
    return await get_request_detail(db, req.id)


async def request_clarification(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    note: str | None,
) -> dict:
    question = (note or "").strip()
    if not question:
        raise HTTPException(400, detail="A clarification note is required")
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status != "pending_approval":
        raise HTTPException(409, detail="Clarification can only be requested during pending_approval")

    now = datetime.now(timezone.utc)
    req.status = "clarification_needed"
    req.reviewed_by = actor.id
    req.reviewed_at = now
    req.updated_at = now

    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="clarification",
            body=question,
            created_at=now,
        )
    )
    await db.flush()

    await _notify_user(
        db,
        user_id=req.requested_by,
        exclude_user_id=actor.id,
        title=f"Clarification requested: {req.request_number}",
        body=question,
        req_id=req.id,
    )
    await db.commit()
    return await get_request_detail(db, req.id)


async def resubmit_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    data: dict,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status != "clarification_needed":
        raise HTTPException(409, detail="Only requests awaiting clarification can be resubmitted")
    roles = set(actor.role_values)
    if req.requested_by != actor.id and not (roles & {"coo", "admin", "operations"}):
        raise HTTPException(403, detail="Only the requester or operations/COO can resubmit")

    update_payload = {k: v for k, v in data.items() if k != "note"}
    if update_payload:
        await _apply_request_edit(db, req, data=update_payload)
        await db.flush()

    req_lines = (
        await db.execute(
            select(ProcurementRequestItem)
            .where(ProcurementRequestItem.request_id == req.id)
            .order_by(ProcurementRequestItem.sort_order)
        )
    ).scalars().all()
    elig = await evaluate_par_eligibility(
        db,
        request_type=req.request_type,
        target_warehouse_id=req.target_warehouse_id,
        lines=[
            {
                "item_id": ln.item_id,
                "is_new_item": ln.is_new_item,
                "item_name": ln.item_name,
                "quantity": ln.quantity,
                "estimated_unit_price_aed": ln.estimated_unit_price_aed,
            }
            for ln in req_lines
        ],
        exclude_request_id=req.id,
    )

    now = datetime.now(timezone.utc)
    auto_approved = bool(elig["eligible"])
    req.status = "under_processing" if auto_approved else "pending_approval"
    req.requires_approval = not auto_approved
    req.auto_approved = auto_approved
    req.auto_approval_reason = elig["reason"]
    req.updated_at = now

    note_body = _clean_opt(data.get("note")) or "Updated details and resubmitted for review"
    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="clarification",
            body=f"Resubmitted: {note_body}",
            created_at=now,
        )
    )
    await db.flush()

    if not auto_approved:
        await _notify_roles(
            db,
            roles=[UserRole.coo, UserRole.admin],
            exclude_user_id=actor.id,
            title=f"Clarification response submitted: {req.request_number}",
            body=note_body,
            req_id=req.id,
        )

    await db.commit()
    return await get_request_detail(db, req.id)


async def update_processing(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    data: dict,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status not in ACTIVE_INFLIGHT_STATUSES:
        raise HTTPException(409, detail=f"Cannot update processing details in status '{req.status}'")

    now = datetime.now(timezone.utc)
    if data.get("fulfillment_mode") is not None:
        req.fulfillment_mode = data["fulfillment_mode"]
    if "assigned_buyer_id" in data:
        buyer_id = data["assigned_buyer_id"]
        if buyer_id is not None and await db.get(User, buyer_id) is None:
            raise HTTPException(404, detail="Assigned buyer user not found")
        req.assigned_buyer_id = buyer_id
    if "payment_proof_url" in data:
        req.payment_proof_url = _clean_opt(data["payment_proof_url"])
    if data.get("mark_purchased") is True and req.purchased_at is None:
        req.purchased_at = now
    elif data.get("mark_purchased") is False:
        req.purchased_at = None

    req_lines = (
        await db.execute(
            select(ProcurementRequestItem).where(ProcurementRequestItem.request_id == req.id)
        )
    ).scalars().all()
    lines_by_id = {ln.id: ln for ln in req_lines}

    for lp in data.get("lines") or []:
        ln = lines_by_id.get(lp["line_id"])
        if ln is None:
            raise HTTPException(404, detail=f"Procurement line {lp['line_id']} not found")
        if "vendor_id" in lp:
            if lp["vendor_id"] is not None and await db.get(Vendor, lp["vendor_id"]) is None:
                raise HTTPException(404, detail="Vendor not found")
            ln.vendor_id = lp["vendor_id"]
        if "actual_unit_price_aed" in lp:
            ln.actual_unit_price_aed = (
                _q2(lp["actual_unit_price_aed"])
                if lp["actual_unit_price_aed"] is not None
                else None
            )
        if "product_url" in lp:
            ln.product_url = _clean_opt(lp["product_url"])
        if "notes" in lp:
            ln.notes = _clean_opt(lp["notes"])
        if lp.get("sync_vendor_price", True):
            await _sync_vendor_price_from_procurement(
                db, actor_user_id=actor.id, request=req, line=ln
            )

    # Recompute actual_total_aed across lines that have an actual unit price
    actual_sum = Decimal("0.00")
    any_actual = False
    for ln in req_lines:
        if ln.actual_unit_price_aed is not None:
            any_actual = True
            actual_sum += _q2(ln.actual_unit_price_aed) * ln.quantity
        elif ln.estimated_unit_price_aed is not None:
            actual_sum += _q2(ln.estimated_unit_price_aed) * ln.quantity
    if any_actual:
        req.actual_total_aed = actual_sum

    if _clean_opt(data.get("note")):
        db.add(
            ProcurementRequestNote(
                id=uuid.uuid4(),
                request_id=req.id,
                author_id=actor.id,
                note_type="status_change",
                body=data["note"].strip(),
                created_at=now,
            )
        )

    req.updated_at = now
    await db.commit()
    return await get_request_detail(db, req.id)


async def upload_receipt(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    file_bytes: bytes,
    filename: str,
    content_type: str,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status not in ACTIVE_INFLIGHT_STATUSES and req.status != "resolved":
        raise HTTPException(409, detail=f"Cannot attach receipt in status '{req.status}'")
    if not file_bytes:
        raise HTTPException(400, detail="Uploaded receipt file is empty")
    if len(file_bytes) > MAX_RECEIPT_BYTES:
        raise HTTPException(413, detail="Receipt file exceeds 15 MB limit")

    ct = (content_type or "").split(";")[0].strip().lower()
    if ct not in ALLOWED_RECEIPT_TYPES:
        raise HTTPException(
            415, detail="Receipt must be a PDF or image (JPEG, PNG, WebP)"
        )

    safe_name = (filename or "receipt.pdf").replace("/", "_").replace("\\", "_")[:120]
    path = f"pr_{req.id}_{uuid.uuid4().hex[:8]}_{safe_name}"
    await storage.upload_to_path(PROCUREMENT_RECEIPTS_BUCKET, path, file_bytes, ct)

    now = datetime.now(timezone.utc)
    req.receipt_bucket = PROCUREMENT_RECEIPTS_BUCKET
    req.receipt_path = path
    req.receipt_filename = safe_name
    if req.purchased_at is None:
        req.purchased_at = now
    req.updated_at = now

    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="receipt",
            body=f"Uploaded receipt file: {safe_name}",
            created_at=now,
        )
    )
    await db.commit()
    return await get_request_detail(db, req.id)


async def confirm_receipt_form(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    note: str | None = None,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status not in ACTIVE_INFLIGHT_STATUSES:
        raise HTTPException(409, detail=f"Cannot confirm receipt submission in status '{req.status}'")

    now = datetime.now(timezone.utc)
    req.receipt_form_confirmed_at = now
    req.receipt_form_confirmed_by = actor.id
    if req.purchased_at is None:
        req.purchased_at = now
    req.updated_at = now

    extra = _clean_opt(note)
    body_text = f"Confirmed external receipt form submitted — {extra}" if extra else "Confirmed external receipt form submitted"
    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="receipt",
            body=body_text,
            created_at=now,
        )
    )
    await db.commit()
    return await get_request_detail(db, req.id)


async def receive_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    data: dict,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status not in ACTIVE_INFLIGHT_STATUSES:
        raise HTTPException(409, detail=f"Cannot receive goods in status '{req.status}'")

    target_wh_id = data.get("target_warehouse_id") or req.target_warehouse_id
    if req.request_type == "inventory":
        if target_wh_id is None:
            raise HTTPException(400, detail="Target warehouse is required to receive inventory")
        if await db.get(Warehouse, target_wh_id) is None:
            raise HTTPException(404, detail="Target warehouse not found")
        if req.target_warehouse_id is None:
            req.target_warehouse_id = target_wh_id

    receive_lines = data.get("lines") or []
    mark_closed_short = bool(data.get("mark_closed_short", False))
    if not receive_lines and not mark_closed_short:
        raise HTTPException(400, detail="Specify at least one line quantity to receive or close short")

    await _materialize_new_items(db, req)
    req_lines = (
        await db.execute(
            select(ProcurementRequestItem)
            .where(ProcurementRequestItem.request_id == req.id)
            .order_by(ProcurementRequestItem.sort_order)
        )
    ).scalars().all()
    lines_by_id = {ln.id: ln for ln in req_lines}

    note_clean = _clean_opt(data.get("note"))
    now = datetime.now(timezone.utc)
    received_summary: list[str] = []

    for rline in receive_lines:
        ln = lines_by_id.get(rline["line_id"])
        if ln is None:
            raise HTTPException(404, detail=f"Procurement line {rline['line_id']} not found")
        qty = int(rline["receive_qty"])
        remaining = max(0, ln.quantity - ln.received_qty)
        if qty > remaining:
            raise HTTPException(
                409,
                detail=f"Cannot receive {qty} for '{ln.item_name}'; only {remaining} remaining",
            )

        if rline.get("vendor_id") is not None:
            if await db.get(Vendor, rline["vendor_id"]) is None:
                raise HTTPException(404, detail="Vendor not found")
            ln.vendor_id = rline["vendor_id"]
        if rline.get("actual_unit_price_aed") is not None:
            ln.actual_unit_price_aed = _q2(rline["actual_unit_price_aed"])
        if rline.get("product_url") is not None:
            ln.product_url = _clean_opt(rline["product_url"])

        if rline.get("actual_unit_price_aed") is not None or rline.get("vendor_id") is not None:
            await _sync_vendor_price_from_procurement(
                db, actor_user_id=actor.id, request=req, line=ln
            )

        if req.request_type == "inventory" and ln.item_id is not None and target_wh_id is not None:
            move_note = f"{req.request_number}: {ln.item_name}"
            if note_clean:
                move_note = f"{move_note} — {note_clean}"
            mv = await move(
                db,
                actor_user_id=actor.id,
                reason="receive",
                item_id=ln.item_id,
                qty=qty,
                to_warehouse_id=target_wh_id,
                note=move_note,
            )
            await confirm_movement(db, mv, actor_user_id=actor.id)

        ln.received_qty += qty
        received_summary.append(f"{qty} × {ln.item_name}")

    # Recompute actual_total_aed across received/priced quantities
    total_actual = Decimal("0.00")
    has_any_price = False
    for ln in req_lines:
        unit_p = ln.actual_unit_price_aed if ln.actual_unit_price_aed is not None else ln.estimated_unit_price_aed
        if unit_p is not None:
            has_any_price = True
            basis_qty = ln.received_qty if ln.received_qty > 0 else ln.quantity
            total_actual += _q2(unit_p) * basis_qty
    if has_any_price:
        req.actual_total_aed = total_actual

    all_received = all(ln.received_qty >= ln.quantity for ln in req_lines)
    if all_received or mark_closed_short:
        req.status = "resolved"
        req.resolved_by = actor.id
        req.resolved_at = now
    else:
        req.status = "partially_received"

    if req.purchased_at is None:
        req.purchased_at = now
    req.updated_at = now

    summary_txt = ", ".join(received_summary) if received_summary else "Closed short"
    full_note = f"Warehouse receive ({summary_txt})"
    if mark_closed_short and not all_received:
        full_note = f"{full_note} — closed short"
    if note_clean:
        full_note = f"{full_note}: {note_clean}"

    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="receive",
            body=full_note,
            created_at=now,
        )
    )
    await db.flush()

    await _notify_user(
        db,
        user_id=req.requested_by,
        exclude_user_id=actor.id,
        title=f"Procurement {'resolved' if req.status == 'resolved' else 'partially received'}: {req.request_number}",
        body=full_note,
        req_id=req.id,
    )

    await db.commit()
    return await get_request_detail(db, req.id)


async def cancel_request(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    note: str | None = None,
) -> dict:
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    if req.status in ("resolved", "rejected", "cancelled"):
        raise HTTPException(409, detail=f"Cannot cancel request in status '{req.status}'")
    roles = set(actor.role_values)
    if req.requested_by != actor.id and not (roles & COO_DECISION_ROLES):
        raise HTTPException(403, detail="Only the requester or COO/Admin can cancel this request")

    received_sum = int(
        (
            await db.execute(
                select(func.coalesce(func.sum(ProcurementRequestItem.received_qty), 0)).where(
                    ProcurementRequestItem.request_id == req.id
                )
            )
        ).scalar()
        or 0
    )
    if received_sum > 0:
        raise HTTPException(
            409, detail="Cannot cancel a request after stock has been received; close short instead"
        )

    now = datetime.now(timezone.utc)
    req.status = "cancelled"
    req.updated_at = now
    reason = _clean_opt(note) or "Request cancelled"
    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="status_change",
            body=reason,
            created_at=now,
        )
    )
    await db.commit()
    return await get_request_detail(db, req.id)


async def add_note(
    db: AsyncSession,
    *,
    request_id: uuid.UUID,
    actor: User,
    body: str,
) -> dict:
    clean = (body or "").strip()
    if not clean:
        raise HTTPException(400, detail="Note body is required")
    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")

    now = datetime.now(timezone.utc)
    db.add(
        ProcurementRequestNote(
            id=uuid.uuid4(),
            request_id=req.id,
            author_id=actor.id,
            note_type="comment",
            body=clean,
            created_at=now,
        )
    )
    req.updated_at = now
    await db.commit()
    return await get_request_detail(db, req.id)


# ── Shopping List Excel Template & Import ─────────────────────────────────────

_PROC_IMPORT_HEADERS = {
    "item_name": ("item_name", "item", "product_name", "component"),
    "quantity": ("quantity", "qty", "amount"),
    "estimated_unit_price_aed": ("estimated_unit_price_aed", "unit_price_aed", "unit_price", "price_aed", "price"),
    "vendor_name": ("vendor_name", "vendor", "supplier"),
    "product_url": ("product_url", "url", "link"),
    "specification": ("specification", "spec", "model"),
    "category": ("category", "proposed_category"),
    "notes": ("notes", "note"),
}
_REQUIRED_PROC_COLS = ("item_name", "quantity")


def _norm_h(raw) -> str:
    return str(raw or "").strip().lower().replace(" ", "_").replace("-", "_")


def _cstr(val) -> str:
    if val is None or isinstance(val, bool):
        return ""
    if isinstance(val, float) and val.is_integer():
        val = int(val)
    return str(val).strip()


def _find_proc_headers(sheet) -> tuple[int, dict[str, int]]:
    for row_idx in range(1, 6):
        cells = [_norm_h(c.value) for c in sheet[row_idx]]
        col_map: dict[str, int] = {}
        for canonical, aliases in _PROC_IMPORT_HEADERS.items():
            for i, cell_h in enumerate(cells):
                if cell_h in aliases:
                    col_map[canonical] = i
                    break
        if all(req in col_map for req in _REQUIRED_PROC_COLS):
            return row_idx, col_map
    raise HTTPException(
        422,
        detail="Missing required columns in first 5 rows: item_name, quantity",
    )


async def generate_procurement_template_xlsx(db: AsyncSession) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Shopping List"

    header_fill = PatternFill(start_color="231134", end_color="231134", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    headers = [
        "item_name",
        "quantity",
        "estimated_unit_price_aed",
        "vendor_name",
        "product_url",
        "specification",
        "category",
        "notes",
    ]
    ws.append(headers)
    for idx in range(1, len(headers) + 1):
        c = ws.cell(row=1, column=idx)
        c.fill = header_fill
        c.font = header_font

    widths = [32, 12, 24, 24, 34, 24, 16, 28]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w

    ref_ws = wb.create_sheet("Catalogue & Vendors")
    ref_ws.append(["Catalogue Item", "Category", "Preferred Vendor", "Ref Price (AED)"])
    for idx in range(1, 5):
        c = ref_ws.cell(row=1, column=idx)
        c.fill = header_fill
        c.font = header_font

    items = (await db.execute(select(Item).order_by(Item.name))).scalars().all()
    vi_rows = (
        await db.execute(
            select(VendorItem.item_id, Vendor.name, VendorItem.unit_price_aed)
            .join(Vendor, Vendor.id == VendorItem.vendor_id)
            .order_by(VendorItem.is_preferred.desc(), VendorItem.unit_price_aed.asc())
        )
    ).all()
    best_vendor: dict[uuid.UUID, tuple[str, float]] = {}
    for iid, vname, price in vi_rows:
        if iid not in best_vendor:
            best_vendor[iid] = (vname, float(price))

    for it in items:
        vinfo = best_vendor.get(it.id)
        ref_ws.append([it.name, it.category, vinfo[0] if vinfo else "", vinfo[1] if vinfo else ""])

    ref_ws.column_dimensions["A"].width = 34
    ref_ws.column_dimensions["B"].width = 16
    ref_ws.column_dimensions["C"].width = 24
    ref_ws.column_dimensions["D"].width = 16

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def parse_procurement_xlsx(db: AsyncSession, file_bytes: bytes) -> dict:
    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
    except Exception:
        raise HTTPException(400, detail="Could not read Excel file (.xlsx)")

    sheet = wb.worksheets[0]
    header_row, col_map = _find_proc_headers(sheet)

    items_by_name = {
        i.name.strip().lower(): i for i in (await db.execute(select(Item))).scalars().all()
    }
    vendors_by_name = {
        v.name.strip().lower(): v for v in (await db.execute(select(Vendor))).scalars().all()
    }
    vi_by_pair: dict[tuple[uuid.UUID, uuid.UUID], VendorItem] = {}
    pref_vi_by_item: dict[uuid.UUID, tuple[VendorItem, Vendor]] = {}
    for vi, v in (
        await db.execute(
            select(VendorItem, Vendor)
            .join(Vendor, Vendor.id == VendorItem.vendor_id)
            .order_by(VendorItem.is_preferred.desc(), VendorItem.unit_price_aed.asc())
        )
    ).all():
        vi_by_pair[(vi.vendor_id, vi.item_id)] = vi
        if vi.item_id not in pref_vi_by_item:
            pref_vi_by_item[vi.item_id] = (vi, v)

    rows_out: list[dict] = []
    valid_rows = matched_count = new_item_count = errors = 0

    for row_idx in range(header_row + 1, sheet.max_row + 1):
        cells = sheet[row_idx]
        if all(c.value is None or str(c.value).strip() == "" for c in cells):
            continue

        def _val(key: str) -> str:
            idx = col_map.get(key)
            if idx is None or idx >= len(cells):
                return ""
            return _cstr(cells[idx].value)

        item_name = _val("item_name")
        qty_raw = _val("quantity")
        price_raw = _val("estimated_unit_price_aed")
        vendor_name = _val("vendor_name")
        product_url = _clean_opt(_val("product_url"))
        specification = _clean_opt(_val("specification"))
        category = _clean_opt(_val("category"))
        notes = _clean_opt(_val("notes"))

        if not item_name:
            errors += 1
            rows_out.append(
                {
                    "row_number": row_idx,
                    "item_name": "",
                    "status": "error",
                    "reason": "item_name is required",
                }
            )
            continue

        try:
            q_num = float(qty_raw)
            if not q_num.is_integer() or int(q_num) < 1:
                raise ValueError("must be an integer >= 1")
            qty_val = int(q_num)
        except Exception:
            errors += 1
            rows_out.append(
                {
                    "row_number": row_idx,
                    "item_name": item_name,
                    "status": "error",
                    "reason": f"Invalid quantity '{qty_raw}'",
                }
            )
            continue

        price_val: float | None = None
        if price_raw:
            try:
                p_dec = _q2(price_raw)
                if p_dec < 0:
                    raise ValueError("negative price")
                price_val = float(p_dec)
            except Exception:
                errors += 1
                rows_out.append(
                    {
                        "row_number": row_idx,
                        "item_name": item_name,
                        "quantity": qty_val,
                        "status": "error",
                        "reason": f"Invalid estimated_unit_price_aed '{price_raw}'",
                    }
                )
                continue

        cat_item = items_by_name.get(item_name.lower())
        vendor = vendors_by_name.get(vendor_name.lower()) if vendor_name else None
        if vendor_name and vendor is None:
            errors += 1
            rows_out.append(
                {
                    "row_number": row_idx,
                    "item_name": item_name,
                    "quantity": qty_val,
                    "status": "error",
                    "reason": f"Unknown vendor '{vendor_name}' (add it in Vendors first)",
                }
            )
            continue

        if cat_item is not None:
            is_new = False
            matched_count += 1
            if vendor is None and cat_item.id in pref_vi_by_item:
                vi, pref_v = pref_vi_by_item[cat_item.id]
                vendor = pref_v
                if price_val is None:
                    price_val = float(vi.unit_price_aed)
                if not product_url:
                    product_url = vi.product_url
            elif vendor is not None and (vendor.id, cat_item.id) in vi_by_pair:
                vi = vi_by_pair[(vendor.id, cat_item.id)]
                if price_val is None:
                    price_val = float(vi.unit_price_aed)
                if not product_url:
                    product_url = vi.product_url
        else:
            is_new = True
            new_item_count += 1

        valid_rows += 1
        rows_out.append(
            {
                "row_number": row_idx,
                "item_id": cat_item.id if cat_item else None,
                "is_new_item": is_new,
                "item_name": cat_item.name if cat_item else item_name,
                "proposed_category": category or (cat_item.category if cat_item else "other"),
                "specification": specification,
                "quantity": qty_val,
                "estimated_unit_price_aed": price_val,
                "vendor_id": vendor.id if vendor else None,
                "vendor_name": vendor.name if vendor else None,
                "product_url": product_url,
                "notes": notes,
                "status": "new_item" if is_new else "matched_item",
                "reason": "Will propose as new catalogue item" if is_new else None,
            }
        )

    return {
        "total_rows": len(rows_out),
        "valid_rows": valid_rows,
        "matched_count": matched_count,
        "new_item_count": new_item_count,
        "errors": errors,
        "rows": rows_out,
    }


async def import_procurement_xlsx(
    db: AsyncSession,
    file_bytes: bytes,
    *,
    actor_user_id: uuid.UUID,
    title: str,
    target_warehouse_id: uuid.UUID | None,
    fulfillment_mode: str = "team",
    priority: str = "medium",
    justification: str | None = None,
    dry_run: bool = True,
) -> dict:
    if target_warehouse_id is not None and await db.get(Warehouse, target_warehouse_id) is None:
        raise HTTPException(404, detail="Target warehouse not found")
    parsed = await parse_procurement_xlsx(db, file_bytes)
    if parsed["errors"] > 0 and not dry_run:
        raise HTTPException(
            422,
            detail=f"Fix {parsed['errors']} row error(s) before committing import",
        )
    valid_lines = [
        {
            "item_id": r["item_id"],
            "is_new_item": r["is_new_item"],
            "item_name": r["item_name"],
            "proposed_category": r.get("proposed_category"),
            "specification": r.get("specification"),
            "quantity": r["quantity"],
            "estimated_unit_price_aed": r.get("estimated_unit_price_aed"),
            "vendor_id": r.get("vendor_id"),
            "product_url": r.get("product_url"),
            "notes": r.get("notes"),
        }
        for r in parsed["rows"]
        if r["status"] != "error"
    ]
    if not valid_lines and not dry_run:
        raise HTTPException(422, detail="Spreadsheet contains no valid procurement items")

    created_req: dict | None = None
    if not dry_run:
        created_req = await create_request(
            db,
            actor_user_id=actor_user_id,
            data={
                "title": (title or "").strip() or "Excel Procurement Import",
                "request_type": "inventory" if target_warehouse_id else "general",
                "priority": priority or "medium",
                "target_warehouse_id": target_warehouse_id,
                "fulfillment_mode": fulfillment_mode or "team",
                "justification": justification,
                "lines": valid_lines,
            },
        )

    return {
        "dry_run": dry_run,
        **parsed,
        "created_request": created_req,
    }
