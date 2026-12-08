"""Stock levels, stock movements and the movement ledger (I1-3).

The writes here — moving stock, adjusting a count, confirming a movement —
are `require_storekeeper`, which admits `storekeeper`, `operations`, or
`coo`.

**`GET /stock` and `GET /overdue` are `require_storekeeper` too** (fixed
2026-07-30). They were `require_operations`, which meant the storekeeper's
own landing page — the only page in their two-item sidebar — returned 403 for
every call it made and rendered "nothing on the shelves yet" no matter what
was on them. The role was unusable in practice from I1-4 until this was
caught in the browser.

**`GET /movements` (the full ledger) is `require_storekeeper` too now**
(widened 2026-08-27) — it used to stay ops-only on the theory that "nothing
a storekeeper does needs it," but the operator directive that day ("storekeeper
should read everything") settled that the other way; it's read-only, so
there's nothing to protect by withholding it.

What the role still *cannot* reach is writes outside its own job — kit
create/edit/delete, the catalogue, session assignments — enforced by
`require_inventory_manage` (in `kits.py`/`catalog.py`) simply not listing
`storekeeper`, pinned by
`test_a_storekeeper_cannot_touch_the_catalogue_or_the_kits`.

`coo` was added to `require_storekeeper` and given its own
`require_inventory_manage` (full write parity with `operations`, inventory-
domain only) on the same 2026-08-27 directive: "if I can see a page with my
role, I can use it" — no inventory page may show a control that then 403s
for a role that can reach the page.
"""

import io
import uuid
from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_storekeeper
from app.db.session import get_db
from app.models.inventory.item import Item
from app.models.inventory.location import Location
from app.models.inventory.warehouse import Warehouse
from app.models.inventory.warehouse_cabin import ItemCabinAssignment, WarehouseBox, WarehouseCabin
from app.models.inventory.movement import Movement
from app.models.inventory.stock import StockLevel
from app.models.user import User
from app.schemas.inventory.kits import (
    ExpectedImportResultOut,
    ItemCabinBriefOut,
    MovementOut,
    StockAdjustBulkIn,
    StockAdjustIn,
    StockDamageActionIn,
    StockDamageActionOut,
    StockExpectedBulkIn,
    StockExpectedSetIn,
    StockLevelOut,
    StockMoveIn,
)
from app.services import storage
from app.services.inventory import (
    adjust_stock,
    apply_stock_damage_action,
    confirm,
    enrich_movements,
    generate_expected_template_xlsx,
    import_expected_levels_xlsx,
    move,
    overdue,
    set_expected_amount,
    set_expected_bulk,
)

router = APIRouter(prefix="/inventory", tags=["inventory-stock"])


async def _serialize_stock_level(db: AsyncSession, level: StockLevel) -> StockLevelOut:
    item = await db.get(Item, level.item_id)
    wh = await db.get(Warehouse, level.warehouse_id)
    loc = await db.get(Location, wh.location_id) if wh else None
    cabins_stmt = (
        select(
            ItemCabinAssignment.cabin_id,
            WarehouseCabin.name.label("cabin_name"),
            ItemCabinAssignment.box_id,
            WarehouseBox.name.label("box_name"),
            ItemCabinAssignment.notes,
        )
        .join(WarehouseCabin, WarehouseCabin.id == ItemCabinAssignment.cabin_id)
        .outerjoin(WarehouseBox, WarehouseBox.id == ItemCabinAssignment.box_id)
        .where(
            ItemCabinAssignment.warehouse_id == level.warehouse_id,
            ItemCabinAssignment.item_id == level.item_id,
        )
        .order_by(WarehouseCabin.sort_order, WarehouseCabin.name, WarehouseBox.sort_order.nullslast())
    )
    cabin_rows = (await db.execute(cabins_stmt)).all()
    img_url = (
        await storage.resolve_url(item.image_bucket, item.image_path)
        if item and item.image_bucket and item.image_path
        else None
    )
    datasheet_url = (
        await storage.resolve_url(item.datasheet_bucket, item.datasheet_path)
        if item and item.datasheet_bucket and item.datasheet_path
        else None
    )
    shortfall = (
        max(0, level.expected_amount - level.qty)
        if level.expected_amount is not None
        else 0
    )
    return StockLevelOut(
        item_id=level.item_id,
        item_name=item.name if item else "",
        category=item.category if item else None,
        subcategory=item.subcategory if item else None,
        image_url=img_url,
        datasheet_url=datasheet_url,
        location_id=loc.id if loc else wh.location_id,
        location_name=loc.name if loc else "",
        warehouse_id=level.warehouse_id,
        warehouse_name=wh.name if wh else "",
        qty=level.qty,
        expected_amount=level.expected_amount,
        damaged_qty=level.damaged_qty or 0,
        shortfall=shortfall,
        cabins=[
            ItemCabinBriefOut(
                cabin_id=cab_id,
                cabin_name=cab_name,
                box_id=b_id,
                box_name=b_name,
                notes=c_notes,
            )
            for cab_id, cab_name, b_id, b_name, c_notes in cabin_rows
        ],
    )


@router.get("/stock", response_model=list[StockLevelOut])
async def list_stock(
    location_id: uuid.UUID | None = None,
    warehouse_id: uuid.UUID | None = None,
    item_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    """`warehouse_id` is the real filter; `location_id` is a convenience that
    widens it to every warehouse under that location — stock is kept per
    warehouse (2026-08-01), a location can hold more than one."""
    stmt = (
        select(StockLevel, Item, Location, Warehouse)
        .join(Item, Item.id == StockLevel.item_id)
        .join(Warehouse, Warehouse.id == StockLevel.warehouse_id)
        .join(Location, Location.id == Warehouse.location_id)
        .order_by(Location.name, Warehouse.name, Item.name)
    )
    if location_id:
        stmt = stmt.where(Warehouse.location_id == location_id)
    if warehouse_id:
        stmt = stmt.where(StockLevel.warehouse_id == warehouse_id)
    if item_id:
        stmt = stmt.where(StockLevel.item_id == item_id)

    rows = (await db.execute(stmt)).all()

    # Load cabin & box assignments for the matching scope
    cabins_stmt = (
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
        .order_by(WarehouseCabin.sort_order, WarehouseCabin.name, WarehouseBox.sort_order.nullslast())
    )
    if warehouse_id:
        cabins_stmt = cabins_stmt.where(ItemCabinAssignment.warehouse_id == warehouse_id)
    if item_id:
        cabins_stmt = cabins_stmt.where(ItemCabinAssignment.item_id == item_id)

    cabin_rows = (await db.execute(cabins_stmt)).all()
    cabins_by_stock: dict[tuple[uuid.UUID, uuid.UUID], list[ItemCabinBriefOut]] = {}
    for wh_id, it_id, cab_id, cab_name, b_id, b_name, c_notes in cabin_rows:
        cabins_by_stock.setdefault((wh_id, it_id), []).append(
            ItemCabinBriefOut(
                cabin_id=cab_id,
                cabin_name=cab_name,
                box_id=b_id,
                box_name=b_name,
                notes=c_notes,
            )
        )

    out_list = []
    for level, item, location, wh in rows:
        img_url = (
            await storage.resolve_url(item.image_bucket, item.image_path)
            if item.image_bucket and item.image_path
            else None
        )
        datasheet_url = (
            await storage.resolve_url(item.datasheet_bucket, item.datasheet_path)
            if item.datasheet_bucket and item.datasheet_path
            else None
        )
        out_list.append(
            StockLevelOut(
                item_id=item.id,
                item_name=item.name,
                category=item.category,
                subcategory=item.subcategory,
                image_url=img_url,
                datasheet_url=datasheet_url,
                location_id=location.id,
                location_name=location.name,
                warehouse_id=wh.id,
                warehouse_name=wh.name,
                qty=level.qty,
                expected_amount=level.expected_amount,
                damaged_qty=level.damaged_qty or 0,
                shortfall=(
                    max(0, level.expected_amount - level.qty)
                    if level.expected_amount is not None
                    else 0
                ),
                cabins=cabins_by_stock.get((wh.id, item.id), []),
            )
        )
    return out_list


@router.post("/stock/move", response_model=MovementOut, status_code=status.HTTP_201_CREATED)
async def move_stock(
    body: StockMoveIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    """Move a quantity of one item. A refill into a kit is
    `from_warehouse_id` + `to_kit_id`; receiving goods has no source."""
    movement = await move(
        db,
        actor_user_id=current_user.id,
        reason=body.reason,
        item_id=body.item_id,
        qty=body.qty,
        from_warehouse_id=body.from_warehouse_id,
        from_kit_id=body.from_kit_id,
        to_warehouse_id=body.to_warehouse_id,
        to_user_id=body.to_user_id,
        to_kit_id=body.to_kit_id,
        due_back_on=body.due_back_on,
        note=body.note,
    )
    await db.commit()
    await db.refresh(movement)
    return movement


@router.post("/stock/adjust", response_model=MovementOut, status_code=status.HTTP_201_CREATED)
async def adjust(
    body: StockAdjustIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    """Correct a stock level to the counted total. Reason is mandatory."""
    if await db.get(Item, body.item_id) is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown item")
    if await db.get(Warehouse, body.warehouse_id) is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown warehouse")

    movement = await adjust_stock(
        db,
        actor_user_id=current_user.id,
        item_id=body.item_id,
        warehouse_id=body.warehouse_id,
        new_qty=body.new_qty,
        reason=body.reason,
    )
    await db.commit()
    await db.refresh(movement)
    return movement


@router.post("/stock/adjust-bulk", response_model=list[MovementOut], status_code=status.HTTP_201_CREATED)
async def adjust_bulk(
    body: StockAdjustBulkIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    """One stocktake, many item/warehouse counts, one reason. Loops the same
    `adjust_stock()` a single correction uses, in one transaction, skipping
    rows where the count didn't change instead of failing the whole save on
    the first one (`adjust_stock`'s own 409)."""
    for line in body.levels:
        if await db.get(Item, line.item_id) is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown item")
        if await db.get(Warehouse, line.warehouse_id) is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown warehouse")

    movements = []
    for line in body.levels:
        try:
            movements.append(await adjust_stock(
                db,
                actor_user_id=current_user.id,
                item_id=line.item_id,
                warehouse_id=line.warehouse_id,
                new_qty=line.new_qty,
                reason=body.reason,
            ))
        except HTTPException as e:
            if e.status_code == status.HTTP_409_CONFLICT:
                continue
            raise

    if not movements:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Nothing changed")

    await db.commit()
    for m in movements:
        await db.refresh(m)
    return movements


@router.put("/stock/expected", response_model=StockLevelOut)
async def set_stock_expected(
    body: StockExpectedSetIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    """Set or clear the expected par level for an item in a warehouse."""
    level = await set_expected_amount(
        db,
        item_id=body.item_id,
        warehouse_id=body.warehouse_id,
        expected_amount=body.expected_amount,
    )
    await db.commit()
    await db.refresh(level)
    return await _serialize_stock_level(db, level)


@router.put("/stock/expected/bulk", response_model=list[StockLevelOut])
async def set_stock_expected_bulk(
    body: StockExpectedBulkIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    """Bulk update expected par levels across item/warehouse pairs."""
    updated = await set_expected_bulk(
        db,
        levels=[(row.item_id, row.warehouse_id, row.expected_amount) for row in body.levels],
    )
    await db.commit()
    out: list[StockLevelOut] = []
    for level in updated:
        await db.refresh(level)
        out.append(await _serialize_stock_level(db, level))
    return out


@router.get("/stock/expected/template")
async def download_expected_template(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    """Download an .xlsx template for bulk par-level updates."""
    data = await generate_expected_template_xlsx(db)
    return StreamingResponse(
        io.BytesIO(data),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="spacepoint_par_levels_template.xlsx"'},
    )


@router.post("/stock/expected/import", response_model=ExpectedImportResultOut)
async def import_expected_levels(
    file: UploadFile = File(...),
    dry_run: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    """Dry-run or commit bulk par-level (expected_amount) updates from an .xlsx file."""
    content = await file.read()
    result = await import_expected_levels_xlsx(db, content, dry_run=dry_run)
    if not dry_run:
        await db.commit()
    return result


@router.post("/stock/damage", response_model=StockDamageActionOut, status_code=status.HTTP_201_CREATED)
async def damage_or_writeoff_stock(
    body: StockDamageActionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    """Quarantine damaged loose units, repair them back to usable, or permanently write off."""
    level, movement = await apply_stock_damage_action(
        db,
        actor_user_id=current_user.id,
        item_id=body.item_id,
        warehouse_id=body.warehouse_id,
        action=body.action,
        qty=body.qty,
        reason=body.reason,
    )
    await db.commit()
    await db.refresh(level)
    await db.refresh(movement)
    enriched = await enrich_movements(db, [movement])
    return StockDamageActionOut(
        stock_level=await _serialize_stock_level(db, level),
        movement=MovementOut(**enriched[0]),
    )


# ── the ledger ──────────────────────────────────────────────────────────────

@router.get("/movements", response_model=list[MovementOut])
async def list_movements(
    kit_id: uuid.UUID | None = None,
    item_id: uuid.UUID | None = None,
    session_id: uuid.UUID | None = None,
    unconfirmed_only: bool = False,
    limit: int = 200,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    stmt = select(Movement).order_by(Movement.created_at.desc()).limit(min(limit, 500))
    if kit_id:
        stmt = stmt.where(Movement.kit_id == kit_id)
    if item_id:
        stmt = stmt.where(Movement.item_id == item_id)
    if session_id:
        stmt = stmt.where(Movement.session_id == session_id)
    if unconfirmed_only:
        # The gap that matters: marked out, never acknowledged.
        stmt = stmt.where(Movement.confirmed_at.is_(None))
    rows = (await db.execute(stmt)).scalars().all()
    return await enrich_movements(db, rows)


@router.post("/movements/{movement_id}/confirm", response_model=MovementOut)
async def confirm_movement(
    movement_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    """The other party agrees this happened. Idempotent — the first
    confirmation stands, because that is when agreement actually occurred."""
    movement = await db.get(Movement, movement_id)
    if movement is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Movement not found")
    await confirm(db, movement, actor_user_id=current_user.id)
    await db.commit()
    await db.refresh(movement)
    return (await enrich_movements(db, [movement]))[0]


@router.get("/overdue", response_model=list[MovementOut])
async def list_overdue(
    as_of: date | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    """Issued to a person, past its due date, not yet returned. Nothing
    without a deadline ever appears — otherwise the list becomes noise and
    stops being read."""
    rows = await overdue(db, as_of=as_of)
    return await enrich_movements(db, rows)
