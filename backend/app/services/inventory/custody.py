"""Merchandise handovers (I2-4).

Vests, jackets, T-shirts — bulk items given to a person and, for the
returnable ones, expected back. Kits have no equivalent leg: they're assigned
to a session and the instructor reports on them directly (see
`services/inventory/session_kits.py`), with no separate issue/collect step.
"""

import uuid
from datetime import date

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.item import Item
from app.models.inventory.movement import Movement
from app.models.inventory.warehouse import Warehouse
from app.models.user import User
from app.services.inventory.movements import move


# ── merchandise ─────────────────────────────────────────────────────────────

async def issue_merch(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    item_id: uuid.UUID,
    to_user_id: uuid.UUID,
    from_warehouse_id: uuid.UUID,
    qty: int = 1,
    returnable: bool | None = None,
    due_back_on: date | None = None,
    note: str | None = None,
) -> Movement:
    """Give someone a vest, a jacket or a T-shirt.

    `returnable` defaults to the item's own setting so ops isn't answering the
    same question fifty times, but stays overridable per issue. A due date is
    only meaningful on something expected back — putting one on a T-shirt
    nobody will return fills the overdue list with noise and stops it working
    for kits, which is what it is actually for.
    """
    item = await db.get(Item, item_id)
    if item is None:
        raise HTTPException(404, detail="Item not found")

    if returnable is None:
        returnable = item.returnable_default
    if not returnable:
        due_back_on = None

    return await move(
        db,
        actor_user_id=actor_user_id,
        reason="issue",
        item_id=item_id,
        qty=qty,
        from_warehouse_id=from_warehouse_id,
        to_user_id=to_user_id,
        due_back_on=due_back_on,
        note=note,
    )


async def held_by_user(db: AsyncSession, user_id: uuid.UUID) -> list[dict]:
    """What bulk items this person currently holds.

    Derived from the ledger rather than a denormalised column: issue and
    return quantities net out. Kits keep a denormalised holder because kit
    lists read it constantly; bulk holdings are rare enough to compute, and
    one fewer thing to keep honest.
    """
    out = (await db.execute(
        select(Movement, Item)
        .join(Item, Item.id == Movement.item_id)
        .where(Movement.to_user_id == user_id, Movement.item_id.isnot(None))
    )).all()
    back = (await db.execute(
        select(Movement).where(Movement.from_user_id == user_id, Movement.item_id.isnot(None))
    )).scalars().all()

    net: dict[uuid.UUID, dict] = {}
    for movement, item in out:
        entry = net.setdefault(item.id, {
            "item_id": item.id, "item_name": item.name,
            "variant_group": item.variant_group, "variant_label": item.variant_label,
            "qty": 0, "due_back_on": None,
        })
        entry["qty"] += movement.qty or 0
        if movement.due_back_on and (
            entry["due_back_on"] is None or movement.due_back_on < entry["due_back_on"]
        ):
            entry["due_back_on"] = movement.due_back_on

    for movement in back:
        entry = net.get(movement.item_id)
        if entry:
            entry["qty"] -= movement.qty or 0

    return [e for e in net.values() if e["qty"] > 0]


async def all_held_items(
    db: AsyncSession,
    *,
    item_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
) -> list[dict]:
    """All bulk items currently held by people, derived from the ledger.

    Optional `item_id` or `user_id` narrows the query for per-item breakdowns
    or per-person lookups. Also attaches `last_from_warehouse_id` /
    `last_from_warehouse_name` from the most recent issue movement so returns
    can default to the warehouse the stock came from.
    """
    out_stmt = (
        select(Movement, Item, User)
        .join(Item, Item.id == Movement.item_id)
        .join(User, User.id == Movement.to_user_id)
        .where(Movement.to_user_id.isnot(None), Movement.item_id.isnot(None))
        .order_by(Movement.created_at.asc())
    )
    back_stmt = select(Movement).where(
        Movement.from_user_id.isnot(None), Movement.item_id.isnot(None)
    )
    if item_id is not None:
        out_stmt = out_stmt.where(Movement.item_id == item_id)
        back_stmt = back_stmt.where(Movement.item_id == item_id)
    if user_id is not None:
        out_stmt = out_stmt.where(Movement.to_user_id == user_id)
        back_stmt = back_stmt.where(Movement.from_user_id == user_id)

    out_rows = (await db.execute(out_stmt)).all()
    back_rows = (await db.execute(back_stmt)).scalars().all()

    net: dict[tuple[uuid.UUID, uuid.UUID], dict] = {}
    for movement, item, user in out_rows:
        key = (user.id, item.id)
        entry = net.setdefault(key, {
            "user_id": user.id,
            "user_name": user.full_name,
            "item_id": item.id,
            "item_name": item.name,
            "category": item.category,
            "variant_group": item.variant_group,
            "variant_label": item.variant_label,
            "qty": 0,
            "due_back_on": None,
            "assigned_at": None,
            "last_from_warehouse_id": None,
        })
        entry["qty"] += movement.qty or 0
        if movement.due_back_on and (
            entry["due_back_on"] is None or movement.due_back_on < entry["due_back_on"]
        ):
            entry["due_back_on"] = movement.due_back_on
        if movement.created_at is not None:
            entry["assigned_at"] = movement.created_at
        if movement.from_warehouse_id is not None:
            entry["last_from_warehouse_id"] = movement.from_warehouse_id

    for movement in back_rows:
        key = (movement.from_user_id, movement.item_id)
        entry = net.get(key)
        if entry:
            entry["qty"] -= movement.qty or 0

    active = [e for e in net.values() if e["qty"] > 0]
    wh_ids = {e["last_from_warehouse_id"] for e in active if e["last_from_warehouse_id"]}
    wh_names = (
        dict((await db.execute(select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(wh_ids)))).all())
        if wh_ids
        else {}
    )
    for e in active:
        e["last_from_warehouse_name"] = (
            wh_names.get(e["last_from_warehouse_id"]) if e["last_from_warehouse_id"] else None
        )

    active.sort(key=lambda e: ((e["user_name"] or "").lower(), (e["item_name"] or "").lower()))
    return active


async def return_merch(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    item_id: uuid.UUID,
    from_user_id: uuid.UUID,
    to_warehouse_id: uuid.UUID,
    qty: int = 1,
    note: str | None = None,
) -> Movement:
    held = {h["item_id"]: h["qty"] for h in await held_by_user(db, from_user_id)}
    if held.get(item_id, 0) < qty:
        raise HTTPException(
            409, detail=f"They only have {held.get(item_id, 0)} of those to give back"
        )

    return await move(
        db,
        actor_user_id=actor_user_id,
        reason="return",
        item_id=item_id,
        qty=qty,
        from_user_id=from_user_id,
        to_warehouse_id=to_warehouse_id,
        note=note,
    )


async def adjust_held_stock(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID,
    user_id: uuid.UUID,
    item_id: uuid.UUID,
    new_qty: int,
    warehouse_id: uuid.UUID | None = None,
    due_back_on: date | None = None,
    update_due_back: bool = True,
    note: str | None = None,
) -> dict | None:
    """Adjust the quantity and/or due date of stock currently held by a person.

    Quantity changes always go through `move()` (`issue` for increases,
    `return` for decreases) so warehouse `StockLevel` and the ledger stay
    strictly in sync. Due-date changes update the open `to_user_id` movement(s)
    so `all_held_items()` and `overdue()` reflect the new deadline.
    """
    current_rows = await all_held_items(db, item_id=item_id, user_id=user_id)
    current = current_rows[0] if current_rows else None
    current_qty = current["qty"] if current else 0

    if current_qty == 0 and new_qty == 0:
        raise HTTPException(404, detail="This person is not holding that item")

    delta = new_qty - current_qty
    if delta != 0:
        target_wh = warehouse_id or (current["last_from_warehouse_id"] if current else None)
        if target_wh is None:
            raise HTTPException(400, detail="Choose a warehouse for the quantity adjustment")
        if delta > 0:
            await move(
                db,
                actor_user_id=actor_user_id,
                reason="issue",
                item_id=item_id,
                qty=delta,
                from_warehouse_id=target_wh,
                to_user_id=user_id,
                due_back_on=due_back_on if update_due_back else (current["due_back_on"] if current else None),
                note=note,
            )
        else:
            await move(
                db,
                actor_user_id=actor_user_id,
                reason="return",
                item_id=item_id,
                qty=-delta,
                from_user_id=user_id,
                to_warehouse_id=target_wh,
                note=note,
            )

    if update_due_back and new_qty > 0:
        out_movements = (await db.execute(
            select(Movement)
            .where(
                Movement.to_user_id == user_id,
                Movement.item_id == item_id,
            )
            .order_by(Movement.created_at.desc())
        )).scalars().all()
        for idx, m in enumerate(out_movements):
            # Put the new due date on the latest issue movement and clear older
            # deadlines so neither `all_held_items` nor `overdue()` keeps a stale date.
            m.due_back_on = due_back_on if idx == 0 else None
        await db.flush()

    updated = await all_held_items(db, item_id=item_id, user_id=user_id)
    return updated[0] if updated else None
