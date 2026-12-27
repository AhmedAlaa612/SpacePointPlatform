"""Merchandise endpoints (I2-4).

Kits have no equivalent here — they're assigned to a session and the
instructor reports on them directly (see routers/inventory/checks.py), with
no separate issue/collect/return-to-a-location step.

Issuing/returning merch is `require_inventory_manage` (operations or coo) —
handing a T-shirt or vest to a person is ops logistics, not the storekeeper's
restock job. `GET /merch/held/{user_id}` is `require_storekeeper` (read
everything, 2026-08-27).
"""

import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_session_delivery, require_storekeeper
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.custody import AdjustHeldStockIn, HeldItemOut, IssueMerchIn, ReturnMerchIn, StockHeldOut
from app.schemas.inventory.kits import MovementOut
from app.services.inventory import adjust_held_stock, all_held_items, held_by_user, issue_merch, return_merch

router = APIRouter(prefix="/inventory", tags=["inventory-custody"])


# ── merchandise ─────────────────────────────────────────────────────────────

@router.post("/merch/issue", response_model=MovementOut, status_code=status.HTTP_201_CREATED)
async def give_merch(
    body: IssueMerchIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    """Whether it comes back defaults to the item's own setting — vests yes,
    T-shirts no — and stays overridable per issue."""
    movement = await issue_merch(
        db,
        actor_user_id=current_user.id,
        item_id=body.item_id,
        to_user_id=body.to_user_id,
        from_warehouse_id=body.from_warehouse_id,
        qty=body.qty,
        returnable=body.returnable,
        due_back_on=body.due_back_on,
        note=body.note,
    )
    await db.commit()
    await db.refresh(movement)
    return movement


@router.post("/merch/return", response_model=MovementOut, status_code=status.HTTP_201_CREATED)
async def take_merch_back(
    body: ReturnMerchIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    movement = await return_merch(
        db,
        actor_user_id=current_user.id,
        item_id=body.item_id,
        from_user_id=body.from_user_id,
        to_warehouse_id=body.to_warehouse_id,
        qty=body.qty,
        note=body.note,
    )
    await db.commit()
    await db.refresh(movement)
    return movement


@router.get("/stock/held", response_model=list[StockHeldOut])
async def list_held_stock(
    item_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    """All bulk stock currently held by people, optionally filtered by item or user."""
    rows = await all_held_items(db, item_id=item_id, user_id=user_id)
    return [StockHeldOut(**r) for r in rows]


@router.patch("/stock/held", response_model=StockHeldOut | None)
async def update_held_stock(
    body: AdjustHeldStockIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    """Adjust the quantity and/or due-back date of stock currently held by a person."""
    updated = await adjust_held_stock(
        db,
        actor_user_id=current_user.id,
        user_id=body.user_id,
        item_id=body.item_id,
        new_qty=body.new_qty,
        warehouse_id=body.warehouse_id,
        due_back_on=body.due_back_on,
        update_due_back=body.update_due_back,
        note=body.note,
    )
    await db.commit()
    return StockHeldOut(**updated) if updated else None


@router.get("/merch/held/{user_id}", response_model=list[HeldItemOut])
async def merch_held_by(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return [HeldItemOut(**h) for h in await held_by_user(db, user_id)]


@router.get("/my-merch", response_model=list[HeldItemOut])
async def my_merch(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_session_delivery),
):
    """What I'm holding, and what I owe back."""
    return [HeldItemOut(**h) for h in await held_by_user(db, current_user.id)]
