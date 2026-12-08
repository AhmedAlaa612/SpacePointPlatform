"""Vendors DB, vendor-item pricing links, immutable price change logs & Excel import."""

import io
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import openpyxl
from fastapi import HTTPException
from openpyxl.styles import Font, PatternFill
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.item import Item
from app.models.inventory.vendor import Vendor, VendorItem, VendorItemPriceLog
from app.models.user import User


def _q2(val: Decimal | float | int | str) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    s = val.strip()
    return s or None


async def _vendor_dict(db: AsyncSession, vendor: Vendor, item_count: int | None = None) -> dict:
    if item_count is None:
        item_count = int(
            (
                await db.execute(
                    select(func.count(VendorItem.id)).where(VendorItem.vendor_id == vendor.id)
                )
            ).scalar()
            or 0
        )
    return {
        "id": vendor.id,
        "name": vendor.name,
        "category": vendor.category,
        "country": vendor.country,
        "city": vendor.city,
        "address": vendor.address,
        "website_url": vendor.website_url,
        "logo_url": vendor.logo_url,
        "contact_name": vendor.contact_name,
        "contact_email": vendor.contact_email,
        "contact_phone": vendor.contact_phone,
        "contact_whatsapp": vendor.contact_whatsapp,
        "notes": vendor.notes,
        "is_active": vendor.is_active,
        "item_count": item_count,
        "created_at": vendor.created_at,
        "updated_at": vendor.updated_at,
    }


async def _serialize_vendor_items(db: AsyncSession, vendor_items: list[VendorItem]) -> list[dict]:
    if not vendor_items:
        return []
    vendor_ids = {vi.vendor_id for vi in vendor_items}
    item_ids = {vi.item_id for vi in vendor_items}
    vi_ids = [vi.id for vi in vendor_items]

    vendors_map = {
        row[0]: (row[1], row[2])
        for row in (
            await db.execute(select(Vendor.id, Vendor.name, Vendor.logo_url).where(Vendor.id.in_(vendor_ids)))
        ).all()
    }
    items_map = {
        row[0]: (row[1], row[2])
        for row in (
            await db.execute(select(Item.id, Item.name, Item.category).where(Item.id.in_(item_ids)))
        ).all()
    }
    log_counts = dict(
        (
            await db.execute(
                select(VendorItemPriceLog.vendor_item_id, func.count(VendorItemPriceLog.id))
                .where(VendorItemPriceLog.vendor_item_id.in_(vi_ids))
                .group_by(VendorItemPriceLog.vendor_item_id)
            )
        ).all()
    )

    out: list[dict] = []
    for vi in vendor_items:
        item_name, item_cat = items_map.get(vi.item_id, ("", None))
        vendor_name, vendor_logo_url = vendors_map.get(vi.vendor_id, ("", None))
        out.append(
            {
                "id": vi.id,
                "vendor_id": vi.vendor_id,
                "vendor_name": vendor_name,
                "vendor_logo_url": vendor_logo_url,
                "item_id": vi.item_id,
                "item_name": item_name,
                "item_category": item_cat,
                "vendor_sku": vi.vendor_sku,
                "product_url": vi.product_url,
                "unit_price_aed": float(vi.unit_price_aed),
                "currency": vi.currency,
                "lead_time_days": vi.lead_time_days,
                "is_preferred": vi.is_preferred,
                "notes": vi.notes,
                "last_price_at": vi.last_price_at,
                "created_at": vi.created_at,
                "updated_at": vi.updated_at,
                "price_change_count": int(log_counts.get(vi.id, 0)),
            }
        )
    return out


async def list_vendors(
    db: AsyncSession,
    *,
    q: str | None = None,
    category: str | None = None,
    active_only: bool = False,
) -> list[dict]:
    stmt = select(Vendor).order_by(Vendor.name)
    if active_only:
        stmt = stmt.where(Vendor.is_active.is_(True))
    if category:
        stmt = stmt.where(Vendor.category == category)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        stmt = stmt.where(
            Vendor.name.ilike(needle)
            | Vendor.city.ilike(needle)
            | Vendor.contact_name.ilike(needle)
            | Vendor.contact_email.ilike(needle)
        )
    vendors = (await db.execute(stmt)).scalars().all()
    if not vendors:
        return []

    counts = dict(
        (
            await db.execute(
                select(VendorItem.vendor_id, func.count(VendorItem.id))
                .where(VendorItem.vendor_id.in_([v.id for v in vendors]))
                .group_by(VendorItem.vendor_id)
            )
        ).all()
    )
    return [await _vendor_dict(db, v, int(counts.get(v.id, 0))) for v in vendors]


async def get_vendor_detail(db: AsyncSession, vendor_id: uuid.UUID) -> dict:
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None:
        raise HTTPException(404, detail="Vendor not found")
    vis = (
        await db.execute(
            select(VendorItem)
            .join(Item, Item.id == VendorItem.item_id)
            .where(VendorItem.vendor_id == vendor_id)
            .order_by(Item.name)
        )
    ).scalars().all()
    serialized = await _serialize_vendor_items(db, vis)
    base = await _vendor_dict(db, vendor, len(serialized))
    base["items"] = serialized
    return base


async def create_vendor(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    data: dict,
) -> dict:
    name = (data.get("name") or "").strip()
    if not name:
        raise HTTPException(400, detail="Vendor name is required")
    clash = (
        await db.execute(select(Vendor.id).where(func.lower(Vendor.name) == name.lower()))
    ).first()
    if clash is not None:
        raise HTTPException(409, detail="A vendor with this name already exists")

    vendor = Vendor(
        id=uuid.uuid4(),
        name=name,
        category=_clean_opt(data.get("category")),
        country=_clean_opt(data.get("country")),
        city=_clean_opt(data.get("city")),
        address=_clean_opt(data.get("address")),
        website_url=_clean_opt(data.get("website_url")),
        logo_url=_clean_opt(data.get("logo_url")),
        contact_name=_clean_opt(data.get("contact_name")),
        contact_email=_clean_opt(data.get("contact_email")),
        contact_phone=_clean_opt(data.get("contact_phone")),
        contact_whatsapp=_clean_opt(data.get("contact_whatsapp")),
        notes=_clean_opt(data.get("notes")),
        is_active=bool(data.get("is_active", True)),
        created_by=actor_user_id,
    )
    db.add(vendor)
    await db.flush()
    return await _vendor_dict(db, vendor, 0)


async def update_vendor(
    db: AsyncSession,
    *,
    vendor_id: uuid.UUID,
    data: dict,
) -> dict:
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None:
        raise HTTPException(404, detail="Vendor not found")

    if "name" in data and data["name"] is not None:
        name = data["name"].strip()
        if not name:
            raise HTTPException(400, detail="Vendor name cannot be empty")
        clash = (
            await db.execute(
                select(Vendor.id).where(
                    func.lower(Vendor.name) == name.lower(),
                    Vendor.id != vendor_id,
                )
            )
        ).first()
        if clash is not None:
            raise HTTPException(409, detail="A vendor with this name already exists")
        vendor.name = name

    str_fields = (
        "category",
        "country",
        "city",
        "address",
        "website_url",
        "logo_url",
        "contact_name",
        "contact_email",
        "contact_phone",
        "contact_whatsapp",
        "notes",
    )
    for field in str_fields:
        if field in data:
            setattr(vendor, field, _clean_opt(data[field]))
    if "is_active" in data and data["is_active"] is not None:
        vendor.is_active = bool(data["is_active"])
    vendor.updated_at = datetime.now(timezone.utc)
    await db.flush()
    return await _vendor_dict(db, vendor)


async def delete_vendor(db: AsyncSession, *, vendor_id: uuid.UUID) -> None:
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None:
        raise HTTPException(404, detail="Vendor not found")
    await db.delete(vendor)
    await db.flush()


async def _clear_other_preferred(db: AsyncSession, item_id: uuid.UUID, keep_id: uuid.UUID | None = None) -> None:
    stmt = update(VendorItem).where(VendorItem.item_id == item_id, VendorItem.is_preferred.is_(True))
    if keep_id is not None:
        stmt = stmt.where(VendorItem.id != keep_id)
    await db.execute(stmt.values(is_preferred=False))


async def attach_vendor_item(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    vendor_id: uuid.UUID,
    data: dict,
    source: str = "manual",
) -> dict:
    if await db.get(Vendor, vendor_id) is None:
        raise HTTPException(404, detail="Vendor not found")
    item_id = data["item_id"]
    if await db.get(Item, item_id) is None:
        raise HTTPException(404, detail="Item not found")

    existing = (
        await db.execute(
            select(VendorItem).where(
                VendorItem.vendor_id == vendor_id, VendorItem.item_id == item_id
            )
        )
    ).scalars().first()
    if existing is not None:
        raise HTTPException(409, detail="This item is already attached to this vendor")

    price = _q2(data["unit_price_aed"])
    if price < 0:
        raise HTTPException(400, detail="Unit price cannot be negative")

    is_pref = bool(data.get("is_preferred", False))
    if is_pref:
        await _clear_other_preferred(db, item_id)

    now = datetime.now(timezone.utc)
    vi = VendorItem(
        id=uuid.uuid4(),
        vendor_id=vendor_id,
        item_id=item_id,
        vendor_sku=_clean_opt(data.get("vendor_sku")),
        product_url=_clean_opt(data.get("product_url")),
        unit_price_aed=price,
        currency=(data.get("currency") or "AED").strip().upper()[:8] or "AED",
        lead_time_days=data.get("lead_time_days"),
        is_preferred=is_pref,
        notes=_clean_opt(data.get("notes")),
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
            new_price_aed=price,
            source=source,
            note=_clean_opt(data.get("price_change_note")) or "Initial price",
            changed_by=actor_user_id,
            changed_at=now,
        )
    )
    await db.flush()
    return (await _serialize_vendor_items(db, [vi]))[0]


async def update_vendor_item(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    vendor_item_id: uuid.UUID,
    data: dict,
    source: str = "manual",
) -> dict:
    vi = await db.get(VendorItem, vendor_item_id)
    if vi is None:
        raise HTTPException(404, detail="Vendor item not found")

    if data.get("is_preferred") is True:
        await _clear_other_preferred(db, vi.item_id, keep_id=vi.id)

    now = datetime.now(timezone.utc)
    if "unit_price_aed" in data and data["unit_price_aed"] is not None:
        new_price = _q2(data["unit_price_aed"])
        if new_price < 0:
            raise HTTPException(400, detail="Unit price cannot be negative")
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
                    source=source,
                    note=_clean_opt(data.get("price_change_note")),
                    changed_by=actor_user_id,
                    changed_at=now,
                )
            )

    for field in ("vendor_sku", "product_url", "notes"):
        if field in data:
            setattr(vi, field, _clean_opt(data[field]))
    if "currency" in data and data["currency"] is not None:
        vi.currency = data["currency"].strip().upper()[:8] or "AED"
    if "lead_time_days" in data:
        vi.lead_time_days = data["lead_time_days"]
    if "is_preferred" in data and data["is_preferred"] is not None:
        vi.is_preferred = bool(data["is_preferred"])

    vi.updated_at = now
    await db.flush()
    return (await _serialize_vendor_items(db, [vi]))[0]


async def delete_vendor_item(db: AsyncSession, *, vendor_item_id: uuid.UUID) -> None:
    vi = await db.get(VendorItem, vendor_item_id)
    if vi is None:
        raise HTTPException(404, detail="Vendor item not found")
    await db.delete(vi)
    await db.flush()


async def list_price_logs(db: AsyncSession, *, vendor_item_id: uuid.UUID) -> list[dict]:
    if await db.get(VendorItem, vendor_item_id) is None:
        raise HTTPException(404, detail="Vendor item not found")
    logs = (
        await db.execute(
            select(VendorItemPriceLog)
            .where(VendorItemPriceLog.vendor_item_id == vendor_item_id)
            .order_by(VendorItemPriceLog.changed_at.desc())
        )
    ).scalars().all()
    user_ids = {log.changed_by for log in logs if log.changed_by}
    users = (
        dict((await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))).all())
        if user_ids
        else {}
    )
    return [
        {
            "id": log.id,
            "vendor_item_id": log.vendor_item_id,
            "old_price_aed": float(log.old_price_aed) if log.old_price_aed is not None else None,
            "new_price_aed": float(log.new_price_aed),
            "source": log.source,
            "note": log.note,
            "procurement_request_id": log.procurement_request_id,
            "changed_by": log.changed_by,
            "changed_by_name": users.get(log.changed_by) if log.changed_by else None,
            "changed_at": log.changed_at,
        }
        for log in logs
    ]


async def list_item_vendors(db: AsyncSession, *, item_id: uuid.UUID) -> list[dict]:
    if await db.get(Item, item_id) is None:
        raise HTTPException(404, detail="Item not found")
    vis = (
        await db.execute(
            select(VendorItem)
            .join(Vendor, Vendor.id == VendorItem.vendor_id)
            .where(VendorItem.item_id == item_id)
            .order_by(VendorItem.is_preferred.desc(), VendorItem.unit_price_aed.asc(), Vendor.name)
        )
    ).scalars().all()
    return await _serialize_vendor_items(db, vis)


# ── Vendor Catalogue Excel Import / Template ──────────────────────────────────

_VENDOR_IMPORT_HEADERS = {
    "vendor_name": ("vendor_name", "vendor", "supplier", "supplier_name"),
    "item_name": ("item_name", "item", "product_name"),
    "unit_price_aed": ("unit_price_aed", "unit_price", "price_aed", "price"),
    "product_url": ("product_url", "url", "link"),
    "vendor_sku": ("vendor_sku", "sku"),
    "lead_time_days": ("lead_time_days", "lead_time"),
    "is_preferred": ("is_preferred", "preferred"),
    "vendor_city": ("vendor_city", "city"),
    "vendor_country": ("vendor_country", "country"),
    "contact_name": ("contact_name",),
    "contact_phone": ("contact_phone", "phone"),
    "contact_email": ("contact_email", "email"),
    "notes": ("notes", "note"),
}
_REQUIRED_VENDOR_COLS = ("vendor_name", "item_name", "unit_price_aed")


def _norm_h(raw) -> str:
    return str(raw or "").strip().lower().replace(" ", "_").replace("-", "_")


def _cstr(val) -> str:
    if val is None or isinstance(val, bool):
        return ""
    if isinstance(val, float) and val.is_integer():
        val = int(val)
    return str(val).strip()


def _parse_bool(val) -> bool | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return val
    s = str(val).strip().lower()
    if s in ("true", "yes", "1", "y"):
        return True
    if s in ("false", "no", "0", "n"):
        return False
    return None


async def generate_vendor_import_template_xlsx(db: AsyncSession) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Vendor Catalogue"

    header_fill = PatternFill(start_color="231134", end_color="231134", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    headers = [
        "vendor_name",
        "item_name",
        "unit_price_aed",
        "product_url",
        "vendor_sku",
        "lead_time_days",
        "is_preferred",
        "vendor_city",
        "vendor_country",
        "contact_name",
        "contact_phone",
        "contact_email",
        "notes",
    ]
    ws.append(headers)
    for idx in range(1, len(headers) + 1):
        c = ws.cell(row=1, column=idx)
        c.fill = header_fill
        c.font = header_font

    existing = (
        await db.execute(
            select(Vendor, VendorItem, Item)
            .join(VendorItem, VendorItem.vendor_id == Vendor.id)
            .join(Item, Item.id == VendorItem.item_id)
            .order_by(Vendor.name, Item.name)
        )
    ).all()
    for v, vi, it in existing:
        ws.append(
            [
                v.name,
                it.name,
                float(vi.unit_price_aed),
                vi.product_url or "",
                vi.vendor_sku or "",
                vi.lead_time_days,
                "TRUE" if vi.is_preferred else "FALSE",
                v.city or "",
                v.country or "",
                v.contact_name or "",
                v.contact_phone or "",
                v.contact_email or "",
                vi.notes or "",
            ]
        )

    widths = [24, 30, 16, 36, 16, 15, 13, 16, 16, 20, 18, 26, 28]
    for idx, w in enumerate(widths, start=1):
        col_letter = openpyxl.utils.get_column_letter(idx)
        ws.column_dimensions[col_letter].width = w

    ref_ws = wb.create_sheet("Catalogue Items")
    ref_ws.append(["item_name", "category"])
    for idx in (1, 2):
        c = ref_ws.cell(row=1, column=idx)
        c.fill = header_fill
        c.font = header_font
    for name, cat in (await db.execute(select(Item.name, Item.category).order_by(Item.name))).all():
        ref_ws.append([name, cat])
    ref_ws.column_dimensions["A"].width = 34
    ref_ws.column_dimensions["B"].width = 18

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _find_vendor_headers(sheet) -> tuple[int, dict[str, int]]:
    for row_idx in range(1, 6):
        cells = [_norm_h(c.value) for c in sheet[row_idx]]
        col_map: dict[str, int] = {}
        for canonical, aliases in _VENDOR_IMPORT_HEADERS.items():
            for i, cell_h in enumerate(cells):
                if cell_h in aliases:
                    col_map[canonical] = i
                    break
        if all(req in col_map for req in _REQUIRED_VENDOR_COLS):
            return row_idx, col_map
    raise HTTPException(
        422,
        detail="Missing required columns in first 5 rows: vendor_name, item_name, unit_price_aed",
    )


async def import_vendor_items_xlsx(
    db: AsyncSession,
    file_bytes: bytes,
    *,
    actor_user_id: uuid.UUID,
    dry_run: bool,
) -> dict:
    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
    except Exception:
        raise HTTPException(400, detail="Could not read Excel file (.xlsx)")

    sheet = wb.worksheets[0]
    header_row, col_map = _find_vendor_headers(sheet)

    items_by_name = {
        i.name.strip().lower(): i for i in (await db.execute(select(Item))).scalars().all()
    }
    vendors_by_name = {
        v.name.strip().lower(): v for v in (await db.execute(select(Vendor))).scalars().all()
    }
    vis_by_pair = {
        (vi.vendor_id, vi.item_id): vi
        for vi in (await db.execute(select(VendorItem))).scalars().all()
    }

    parsed_rows: list[dict] = []
    for row_idx in range(header_row + 1, sheet.max_row + 1):
        cells = sheet[row_idx]
        if all(c.value is None or str(c.value).strip() == "" for c in cells):
            continue
        raw: dict[str, object] = {"row_number": row_idx}
        for key, idx in col_map.items():
            raw[key] = cells[idx].value if idx < len(cells) else None
        parsed_rows.append(raw)

    results: list[dict] = []
    created = updated = skipped = errors = vendors_created = price_logs_created = 0

    sp = await db.begin_nested()
    try:
        for row in parsed_rows:
            row_num = int(row["row_number"])
            vendor_name = _cstr(row.get("vendor_name"))
            item_name = _cstr(row.get("item_name"))
            price_raw = _cstr(row.get("unit_price_aed"))

            if not vendor_name:
                errors += 1
                results.append({
                    "row_number": row_num, "vendor_name": "", "item_name": item_name,
                    "unit_price_aed": None, "status": "error", "vendor_created": False,
                    "price_logged": False, "reason": "vendor_name is required",
                })
                continue
            if not item_name:
                errors += 1
                results.append({
                    "row_number": row_num, "vendor_name": vendor_name, "item_name": "",
                    "unit_price_aed": None, "status": "error", "vendor_created": False,
                    "price_logged": False, "reason": "item_name is required",
                })
                continue

            item = items_by_name.get(item_name.lower())
            if item is None:
                errors += 1
                results.append({
                    "row_number": row_num, "vendor_name": vendor_name, "item_name": item_name,
                    "unit_price_aed": None, "status": "error", "vendor_created": False,
                    "price_logged": False, "reason": f"Unknown catalogue item '{item_name}'",
                })
                continue

            if not price_raw:
                errors += 1
                results.append({
                    "row_number": row_num, "vendor_name": vendor_name, "item_name": item.name,
                    "unit_price_aed": None, "status": "error", "vendor_created": False,
                    "price_logged": False, "reason": "unit_price_aed is required",
                })
                continue
            try:
                price_dec = _q2(price_raw)
                if price_dec < 0:
                    raise ValueError("cannot be negative")
            except Exception:
                errors += 1
                results.append({
                    "row_number": row_num, "vendor_name": vendor_name, "item_name": item.name,
                    "unit_price_aed": None, "status": "error", "vendor_created": False,
                    "price_logged": False, "reason": f"Invalid unit_price_aed '{price_raw}'",
                })
                continue

            lead_days: int | None = None
            lead_raw = _cstr(row.get("lead_time_days"))
            if lead_raw:
                try:
                    num = float(lead_raw)
                    if not num.is_integer() or int(num) < 0:
                        raise ValueError("must be a non-negative integer")
                    lead_days = int(num)
                except ValueError as exc:
                    errors += 1
                    results.append({
                        "row_number": row_num, "vendor_name": vendor_name, "item_name": item.name,
                        "unit_price_aed": float(price_dec), "status": "error", "vendor_created": False,
                        "price_logged": False, "reason": f"Invalid lead_time_days: {exc}",
                    })
                    continue

            v_created = False
            vendor = vendors_by_name.get(vendor_name.lower())
            if vendor is None:
                vendor = Vendor(
                    id=uuid.uuid4(),
                    name=vendor_name,
                    city=_clean_opt(_cstr(row.get("vendor_city"))),
                    country=_clean_opt(_cstr(row.get("vendor_country"))),
                    contact_name=_clean_opt(_cstr(row.get("contact_name"))),
                    contact_phone=_clean_opt(_cstr(row.get("contact_phone"))),
                    contact_email=_clean_opt(_cstr(row.get("contact_email"))),
                    created_by=actor_user_id,
                )
                db.add(vendor)
                await db.flush()
                vendors_by_name[vendor_name.lower()] = vendor
                v_created = True
                vendors_created += 1

            pref_val = _parse_bool(row.get("is_preferred"))
            url_val = _clean_opt(_cstr(row.get("product_url")))
            sku_val = _clean_opt(_cstr(row.get("vendor_sku")))
            notes_val = _clean_opt(_cstr(row.get("notes")))

            vi = vis_by_pair.get((vendor.id, item.id))
            now = datetime.now(timezone.utc)
            if vi is None:
                if pref_val:
                    await _clear_other_preferred(db, item.id)
                vi = VendorItem(
                    id=uuid.uuid4(),
                    vendor_id=vendor.id,
                    item_id=item.id,
                    vendor_sku=sku_val,
                    product_url=url_val,
                    unit_price_aed=price_dec,
                    currency="AED",
                    lead_time_days=lead_days,
                    is_preferred=bool(pref_val) if pref_val is not None else False,
                    notes=notes_val,
                    last_price_at=now,
                    created_at=now,
                    updated_at=now,
                )
                db.add(vi)
                await db.flush()
                vis_by_pair[(vendor.id, item.id)] = vi
                db.add(
                    VendorItemPriceLog(
                        id=uuid.uuid4(),
                        vendor_item_id=vi.id,
                        old_price_aed=None,
                        new_price_aed=price_dec,
                        source="excel_import",
                        note="Imported from Excel",
                        changed_by=actor_user_id,
                        changed_at=now,
                    )
                )
                await db.flush()
                created += 1
                price_logs_created += 1
                results.append({
                    "row_number": row_num, "vendor_name": vendor.name, "item_name": item.name,
                    "unit_price_aed": float(price_dec), "status": "create",
                    "vendor_created": v_created, "price_logged": True, "reason": None,
                })
            else:
                old_price = _q2(vi.unit_price_aed)
                price_changed = price_dec != old_price
                meta_changed = (
                    (url_val is not None and url_val != vi.product_url)
                    or (sku_val is not None and sku_val != vi.vendor_sku)
                    or (lead_days is not None and lead_days != vi.lead_time_days)
                    or (notes_val is not None and notes_val != vi.notes)
                    or (pref_val is not None and pref_val != vi.is_preferred)
                )
                if not price_changed and not meta_changed:
                    skipped += 1
                    results.append({
                        "row_number": row_num, "vendor_name": vendor.name, "item_name": item.name,
                        "unit_price_aed": float(price_dec), "status": "skip",
                        "vendor_created": v_created, "price_logged": False,
                        "reason": "No price or field changes",
                    })
                    continue

                if pref_val is True:
                    await _clear_other_preferred(db, item.id, keep_id=vi.id)
                if url_val is not None:
                    vi.product_url = url_val
                if sku_val is not None:
                    vi.vendor_sku = sku_val
                if lead_days is not None:
                    vi.lead_time_days = lead_days
                if notes_val is not None:
                    vi.notes = notes_val
                if pref_val is not None:
                    vi.is_preferred = pref_val

                p_logged = False
                if price_changed:
                    vi.unit_price_aed = price_dec
                    vi.last_price_at = now
                    db.add(
                        VendorItemPriceLog(
                            id=uuid.uuid4(),
                            vendor_item_id=vi.id,
                            old_price_aed=old_price,
                            new_price_aed=price_dec,
                            source="excel_import",
                            note="Updated via Excel import",
                            changed_by=actor_user_id,
                            changed_at=now,
                        )
                    )
                    p_logged = True
                    price_logs_created += 1

                vi.updated_at = now
                await db.flush()
                updated += 1
                results.append({
                    "row_number": row_num, "vendor_name": vendor.name, "item_name": item.name,
                    "unit_price_aed": float(price_dec), "status": "update",
                    "vendor_created": v_created, "price_logged": p_logged, "reason": None,
                })
    finally:
        if dry_run:
            await sp.rollback()
        else:
            await sp.commit()

    return {
        "dry_run": dry_run,
        "total_rows": len(parsed_rows),
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "errors": errors,
        "vendors_created": vendors_created,
        "price_logs_created": price_logs_created,
        "rows": results,
    }
