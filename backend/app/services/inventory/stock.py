"""Stock corrections, par levels (expected_amount), damaged quarantine & Excel import."""

import io
import uuid

import openpyxl
from fastapi import HTTPException
from openpyxl.styles import Font, PatternFill
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.item import Item
from app.models.inventory.location import Location
from app.models.inventory.movement import Movement
from app.models.inventory.stock import StockLevel
from app.models.inventory.warehouse import Warehouse
from app.services.inventory.movements import move


async def adjust_stock(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    item_id: uuid.UUID,
    warehouse_id: uuid.UUID,
    new_qty: int,
    reason: str,
) -> Movement:
    """Set a stock level to a counted figure — a stocktake correction."""
    if new_qty < 0:
        raise HTTPException(400, detail="Stock cannot be negative")
    if not reason or not reason.strip():
        raise HTTPException(400, detail="An adjustment needs a reason")

    level = (
        await db.execute(
            select(StockLevel).where(
                StockLevel.item_id == item_id, StockLevel.warehouse_id == warehouse_id
            )
        )
    ).scalars().first()

    current = level.qty if level is not None else 0
    delta = new_qty - current
    if delta == 0:
        raise HTTPException(409, detail="That is already the recorded quantity")

    if level is None:
        level = StockLevel(
            id=uuid.uuid4(),
            item_id=item_id,
            warehouse_id=warehouse_id,
            qty=0,
            damaged_qty=0,
        )
        db.add(level)
    level.qty = new_qty

    movement = Movement(
        id=uuid.uuid4(),
        item_id=item_id,
        qty=abs(delta),
        reason="adjust",
        note=f"{'+' if delta > 0 else '-'}{abs(delta)} ({current} → {new_qty}): {reason.strip()}",
        created_by=actor_user_id,
    )
    db.add(movement)
    await db.flush()
    return movement


async def set_expected_amount(
    db: AsyncSession,
    *,
    item_id: uuid.UUID,
    warehouse_id: uuid.UUID,
    expected_amount: int | None,
) -> StockLevel:
    """Set or clear the optional expected par level for an item at a warehouse."""
    if expected_amount is not None and expected_amount < 0:
        raise HTTPException(400, detail="Expected amount cannot be negative")
    if await db.get(Item, item_id) is None:
        raise HTTPException(404, detail="Item not found")
    if await db.get(Warehouse, warehouse_id) is None:
        raise HTTPException(404, detail="Warehouse not found")

    level = (
        await db.execute(
            select(StockLevel).where(
                StockLevel.item_id == item_id, StockLevel.warehouse_id == warehouse_id
            )
        )
    ).scalars().first()
    if level is None:
        level = StockLevel(
            id=uuid.uuid4(),
            item_id=item_id,
            warehouse_id=warehouse_id,
            qty=0,
            damaged_qty=0,
            expected_amount=expected_amount,
        )
        db.add(level)
    else:
        level.expected_amount = expected_amount
    await db.flush()
    return level


async def set_expected_bulk(
    db: AsyncSession,
    *,
    levels: list[tuple[uuid.UUID, uuid.UUID, int | None]],
) -> list[StockLevel]:
    """Update expected_amount across multiple (item_id, warehouse_id) pairs in one transaction."""
    updated: list[StockLevel] = []
    for item_id, warehouse_id, expected_amount in levels:
        updated.append(
            await set_expected_amount(
                db,
                item_id=item_id,
                warehouse_id=warehouse_id,
                expected_amount=expected_amount,
            )
        )
    return updated


async def apply_stock_damage_action(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    item_id: uuid.UUID,
    warehouse_id: uuid.UUID,
    action: str,
    qty: int,
    reason: str,
) -> tuple[StockLevel, Movement]:
    """Quarantine damaged loose stock, repair it back to usable, or permanently write it off."""
    if qty <= 0:
        raise HTTPException(400, detail="Quantity must be at least 1")
    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise HTTPException(400, detail="A reason is required")

    if await db.get(Item, item_id) is None:
        raise HTTPException(404, detail="Item not found")
    wh = await db.get(Warehouse, warehouse_id)
    if wh is None:
        raise HTTPException(404, detail="Warehouse not found")

    level = (
        await db.execute(
            select(StockLevel).where(
                StockLevel.item_id == item_id, StockLevel.warehouse_id == warehouse_id
            )
        )
    ).scalars().first()

    if action == "mark_damaged":
        available = level.qty if level is not None else 0
        if level is None or available < qty:
            raise HTTPException(
                409, detail=f"Not enough usable stock: {available} available, {qty} requested"
            )
        level.qty -= qty
        level.damaged_qty = (level.damaged_qty or 0) + qty
        movement = Movement(
            id=uuid.uuid4(),
            item_id=item_id,
            qty=qty,
            from_location_id=wh.location_id,
            from_warehouse_id=warehouse_id,
            to_location_id=wh.location_id,
            to_warehouse_id=warehouse_id,
            reason="adjust",
            note=f"Marked damaged ({qty}): {clean_reason}",
            created_by=actor_user_id,
        )
        db.add(movement)
        await db.flush()
        return level, movement

    if action == "repair":
        damaged = level.damaged_qty if level is not None else 0
        if level is None or damaged < qty:
            raise HTTPException(
                409, detail=f"Not enough damaged stock in quarantine: {damaged} available, {qty} requested"
            )
        level.damaged_qty -= qty
        level.qty += qty
        movement = Movement(
            id=uuid.uuid4(),
            item_id=item_id,
            qty=qty,
            from_location_id=wh.location_id,
            from_warehouse_id=warehouse_id,
            to_location_id=wh.location_id,
            to_warehouse_id=warehouse_id,
            reason="adjust",
            note=f"Repaired from quarantine ({qty}): {clean_reason}",
            created_by=actor_user_id,
        )
        db.add(movement)
        await db.flush()
        return level, movement

    if action == "writeoff_usable":
        movement = await move(
            db,
            actor_user_id=actor_user_id,
            reason="writeoff",
            item_id=item_id,
            qty=qty,
            from_warehouse_id=warehouse_id,
            note=clean_reason,
        )
        level = (
            await db.execute(
                select(StockLevel).where(
                    StockLevel.item_id == item_id, StockLevel.warehouse_id == warehouse_id
                )
            )
        ).scalars().one()
        return level, movement

    if action == "writeoff_damaged":
        damaged = level.damaged_qty if level is not None else 0
        if level is None or damaged < qty:
            raise HTTPException(
                409, detail=f"Not enough damaged stock in quarantine: {damaged} available, {qty} requested"
            )
        level.damaged_qty -= qty
        movement = Movement(
            id=uuid.uuid4(),
            item_id=item_id,
            qty=qty,
            from_location_id=wh.location_id,
            from_warehouse_id=warehouse_id,
            reason="writeoff",
            note=f"Written off from damaged quarantine: {clean_reason}",
            created_by=actor_user_id,
        )
        db.add(movement)
        await db.flush()
        return level, movement

    raise HTTPException(400, detail=f"Unknown damage action '{action}'")


# ── Par-Level Excel Import / Template ─────────────────────────────────────────

_EXPECTED_HEADERS = {
    "item_name": ("item_name", "item", "product_name"),
    "warehouse_name": ("warehouse_name", "warehouse", "warehouse_code"),
    "expected_amount": ("expected_amount", "expected", "par_level", "par"),
}


def _norm_header(raw) -> str:
    return str(raw or "").strip().lower().replace(" ", "_").replace("-", "_")


def _cell_str(val) -> str:
    if val is None or isinstance(val, bool):
        return ""
    if isinstance(val, float) and val.is_integer():
        val = int(val)
    return str(val).strip()


async def generate_expected_template_xlsx(db: AsyncSession) -> bytes:
    """Generate an .xlsx template pre-populated with current stocked rows + reference sheets."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Par Levels"

    header_fill = PatternFill(start_color="231134", end_color="231134", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    headers = ["item_name", "warehouse_name", "expected_amount"]
    ws.append(headers)
    for idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=idx)
        cell.fill = header_fill
        cell.font = header_font

    stock_rows = (
        await db.execute(
            select(Item.name, Warehouse.name, StockLevel.expected_amount)
            .join(StockLevel, StockLevel.item_id == Item.id)
            .join(Warehouse, Warehouse.id == StockLevel.warehouse_id)
            .order_by(Warehouse.name, Item.name)
        )
    ).all()
    for item_name, wh_name, expected in stock_rows:
        ws.append([item_name, wh_name, expected])

    ws.column_dimensions["A"].width = 34
    ws.column_dimensions["B"].width = 28
    ws.column_dimensions["C"].width = 18

    ref_ws = wb.create_sheet("Reference")
    ref_ws.append(["Available Items", "Available Warehouses", "Warehouse Code", "Location"])
    for idx in range(1, 5):
        c = ref_ws.cell(row=1, column=idx)
        c.fill = header_fill
        c.font = header_font

    all_items = (await db.execute(select(Item.name).order_by(Item.name))).scalars().all()
    all_wh = (
        await db.execute(
            select(Warehouse.name, Warehouse.code, Location.name)
            .join(Location, Location.id == Warehouse.location_id)
            .where(Warehouse.is_active.is_(True))
            .order_by(Location.name, Warehouse.name)
        )
    ).all()

    max_len = max(len(all_items), len(all_wh), 0)
    for i in range(max_len):
        item_val = all_items[i] if i < len(all_items) else ""
        wh_name, wh_code, loc_name = all_wh[i] if i < len(all_wh) else ("", "", "")
        ref_ws.append([item_val, wh_name, wh_code or "", loc_name])
    ref_ws.column_dimensions["A"].width = 34
    ref_ws.column_dimensions["B"].width = 28
    ref_ws.column_dimensions["C"].width = 18
    ref_ws.column_dimensions["D"].width = 24

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _find_expected_headers(sheet) -> tuple[int, dict[str, int]]:
    for row_idx in range(1, 6):
        cells = [_norm_header(c.value) for c in sheet[row_idx]]
        col_map: dict[str, int] = {}
        for canonical, aliases in _EXPECTED_HEADERS.items():
            for i, c in enumerate(cells):
                if c in aliases:
                    col_map[canonical] = i
                    break
        if all(req in col_map for req in ("item_name", "warehouse_name", "expected_amount")):
            return row_idx, col_map
    raise HTTPException(
        422,
        detail="Missing required columns in the first 5 rows: item_name, warehouse_name, expected_amount",
    )


async def import_expected_levels_xlsx(
    db: AsyncSession,
    file_bytes: bytes,
    *,
    dry_run: bool,
) -> dict:
    """Bulk import/update warehouse par levels (expected_amount) from .xlsx."""
    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
    except Exception:
        raise HTTPException(400, detail="Could not read Excel file (.xlsx)")

    sheet = wb.worksheets[0]
    header_row, col_map = _find_expected_headers(sheet)

    items = (await db.execute(select(Item))).scalars().all()
    items_by_name = {i.name.strip().lower(): i for i in items}

    wh_rows = (
        await db.execute(
            select(Warehouse, Location.name)
            .join(Location, Location.id == Warehouse.location_id)
        )
    ).all()
    wh_by_name: dict[str, list[Warehouse]] = {}
    wh_by_code: dict[str, Warehouse] = {}
    wh_by_loc_pair: dict[str, Warehouse] = {}
    for wh, loc_name in wh_rows:
        wh_by_name.setdefault(wh.name.strip().lower(), []).append(wh)
        if wh.code:
            wh_by_code[wh.code.strip().lower()] = wh
        wh_by_loc_pair[f"{loc_name.strip().lower()} · {wh.name.strip().lower()}"] = wh
        wh_by_loc_pair[f"{loc_name.strip().lower()} - {wh.name.strip().lower()}"] = wh

    existing_levels = {
        (sl.item_id, sl.warehouse_id): sl
        for sl in (await db.execute(select(StockLevel))).scalars().all()
    }

    parsed_rows: list[dict] = []
    for row_idx in range(header_row + 1, sheet.max_row + 1):
        cells = sheet[row_idx]
        if all(c.value is None or str(c.value).strip() == "" for c in cells):
            continue
        item_name = _cell_str(cells[col_map["item_name"]].value if col_map["item_name"] < len(cells) else None)
        wh_name = _cell_str(cells[col_map["warehouse_name"]].value if col_map["warehouse_name"] < len(cells) else None)
        raw_exp = cells[col_map["expected_amount"]].value if col_map["expected_amount"] < len(cells) else None
        parsed_rows.append(
            {
                "row_number": row_idx,
                "item_name": item_name,
                "warehouse_name": wh_name,
                "raw_expected": raw_exp,
            }
        )

    results: list[dict] = []
    created = updated = skipped = errors = 0

    sp = await db.begin_nested()
    try:
        for entry in parsed_rows:
            row_num = entry["row_number"]
            item_name = entry["item_name"]
            wh_name = entry["warehouse_name"]
            raw_exp = entry["raw_expected"]

            if not item_name:
                errors += 1
                results.append({
                    "row_number": row_num, "item_name": "", "warehouse_name": wh_name,
                    "expected_amount": None, "status": "error", "reason": "item_name is required",
                })
                continue
            if not wh_name:
                errors += 1
                results.append({
                    "row_number": row_num, "item_name": item_name, "warehouse_name": "",
                    "expected_amount": None, "status": "error", "reason": "warehouse_name is required",
                })
                continue

            item = items_by_name.get(item_name.lower())
            if item is None:
                errors += 1
                results.append({
                    "row_number": row_num, "item_name": item_name, "warehouse_name": wh_name,
                    "expected_amount": None, "status": "error", "reason": f"Unknown item '{item_name}'",
                })
                continue

            wh_key = wh_name.lower()
            wh = wh_by_loc_pair.get(wh_key) or wh_by_code.get(wh_key)
            if wh is None:
                matches = wh_by_name.get(wh_key, [])
                if len(matches) == 1:
                    wh = matches[0]
                elif len(matches) > 1:
                    errors += 1
                    results.append({
                        "row_number": row_num, "item_name": item.name, "warehouse_name": wh_name,
                        "expected_amount": None, "status": "error",
                        "reason": f"Multiple warehouses named '{wh_name}'; use warehouse code or 'Location - Warehouse'",
                    })
                    continue

            if wh is None:
                errors += 1
                results.append({
                    "row_number": row_num, "item_name": item.name, "warehouse_name": wh_name,
                    "expected_amount": None, "status": "error", "reason": f"Unknown warehouse '{wh_name}'",
                })
                continue

            exp_str = _cell_str(raw_exp)
            if exp_str == "":
                skipped += 1
                results.append({
                    "row_number": row_num, "item_name": item.name, "warehouse_name": wh.name,
                    "expected_amount": None, "status": "skip", "reason": "Blank expected_amount skipped",
                })
                continue

            try:
                num = float(exp_str)
                if not num.is_integer():
                    raise ValueError("must be a whole number")
                exp_val = int(num)
                if exp_val < 0:
                    raise ValueError("cannot be negative")
            except ValueError as exc:
                errors += 1
                results.append({
                    "row_number": row_num, "item_name": item.name, "warehouse_name": wh.name,
                    "expected_amount": None, "status": "error", "reason": f"Invalid expected_amount: {exc}",
                })
                continue

            existing = existing_levels.get((item.id, wh.id))
            prev_val = existing.expected_amount if existing is not None else None
            if prev_val == exp_val:
                skipped += 1
                results.append({
                    "row_number": row_num, "item_name": item.name, "warehouse_name": wh.name,
                    "expected_amount": exp_val, "status": "skip", "reason": "Already matches current par level",
                })
                continue

            level = await set_expected_amount(
                db, item_id=item.id, warehouse_id=wh.id, expected_amount=exp_val
            )
            existing_levels[(item.id, wh.id)] = level

            if prev_val is None:
                created += 1
                row_status = "create"
            else:
                updated += 1
                row_status = "update"
            results.append({
                "row_number": row_num, "item_name": item.name, "warehouse_name": wh.name,
                "expected_amount": exp_val, "status": row_status, "reason": None,
            })

        await db.flush()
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
        "rows": results,
    }
