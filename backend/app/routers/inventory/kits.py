"""Kits — list, detail, create (including bulk), move, and an instructor's own
kits (I1-3).

Writes are `require_inventory_manage` (operations or coo). `/inventory/my-kits`
is `require_session_delivery` (instructor|facilitator|operations), and an
instructor only ever sees kits they are actually holding — an unrelated kit
is a **404, not a 403**, matching this codebase's don't-leak-existence
convention (see services/sessions/delivery.py).

**Reads are `require_storekeeper`** (storekeeper, operations, or coo) — same
shape as `catalog.py`'s reads. A storekeeper who "restocks kits, receives
goods and records stock movements" (their own role docstring,
`core/dependencies.py`) cannot actually do that job blind to which kits
exist, where they are, or what's already happened to them; a coo who can
navigate to the page at all needs every read on it to actually work, full
stop (operator directive, 2026-08-27: "if I can see a page with my role, I
can use it"). Found live in production (2026-08-27): a storekeeper's Kits
page rendered completely empty with no error, because every read here
403'd while the sibling stock/locations/warehouses endpoints they could
already reach stayed silent about it.

Every *write* still stays manage-only — a storekeeper can't create, edit,
bulk-add, or move a kit, only count/move stock into one that already
exists (`POST /kits/{kit_id}/count` is `require_storekeeper`). `coo` gets
full write parity same as `operations`, per the same 2026-08-27 directive
("COO alone should be able to do anything with the inv") — that's a
blanket grant, not the real approve/allocate workflow described
separately; see `require_inventory_manage`'s own docstring.
"""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_inventory_manage, require_session_delivery, require_storekeeper
from app.db.session import get_db
from app.models.inventory.coverage import HardwareCoverage
from app.models.inventory.item import Item
from app.models.inventory.kit import Kit, KitItem
from app.models.inventory.kit_template import KitTemplate, KitTemplateItem
from app.models.inventory.location import Location
from app.models.inventory.warehouse import Warehouse
from app.models.inventory.movement import Movement
from app.models.spine.contact import Contact
from app.models.user import User
from app.schemas.inventory.checks import KitSessionOut
from app.schemas.inventory.kits import (
    HolderOut,
    KitBulkCreate,
    KitContentOut,
    KitCountIn,
    KitCreate,
    KitDetailOut,
    KitListItem,
    KitMoveIn,
    KitSellIn,
    KitShortageOut,
    KitUpdate,
    MovementOut,
    MyKitOut,
)
from app.services.inventory import (
    count_kit,
    default_kit_return_warehouse,
    kit_shortages,
    kit_sessions,
    move,
    shortages_for_kits,
)

router = APIRouter(prefix="/inventory", tags=["inventory-kits"])


def _token() -> str:
    """QR payload: random, never derived from the label. A guessable code on a
    box is the same mistake as a guessable ticket id."""
    return uuid.uuid4().hex + uuid.uuid4().hex  # 64 chars


async def _names(db: AsyncSession, kits: list[Kit]) -> tuple[dict, dict, dict, dict]:
    location_ids = {k.current_location_id for k in kits}
    warehouse_ids = {k.current_warehouse_id for k in kits if k.current_warehouse_id}
    holder_ids = {k.current_holder_user_id for k in kits if k.current_holder_user_id}
    template_ids = {k.template_id for k in kits}

    locations = dict((await db.execute(
        select(Location.id, Location.name).where(Location.id.in_(location_ids))
    )).all()) if location_ids else {}
    warehouses = dict((await db.execute(
        select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(warehouse_ids))
    )).all()) if warehouse_ids else {}
    holders = dict((await db.execute(
        select(User.id, User.full_name).where(User.id.in_(holder_ids))
    )).all()) if holder_ids else {}
    templates = dict((await db.execute(
        select(KitTemplate.id, KitTemplate.code).where(KitTemplate.id.in_(template_ids))
    )).all()) if template_ids else {}
    return locations, warehouses, holders, templates


@router.get("/kits", response_model=list[KitListItem])
async def list_kits(
    location_id: uuid.UUID | None = None,
    warehouse_id: uuid.UUID | None = None,
    holder_user_id: uuid.UUID | None = None,
    template_id: uuid.UUID | None = None,
    kit_status: str | None = Query(default=None, alias="status"),
    available_only: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    from app.services.scoped_access import user_has_any_ops_grant

    if not any(r in ("storekeeper", "operations", "coo", "admin") for r in current_user.role_values):
        if not await user_has_any_ops_grant(db, current_user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    """`available_only` is "could be handed out right now" — on the shelf
    (nobody holding it) and in working order. Damaged/retired/lost kits on a
    shelf aren't available even though nobody has them."""
    stmt = select(Kit).order_by(Kit.label)
    if location_id:
        stmt = stmt.where(Kit.current_location_id == location_id)
    if warehouse_id:
        stmt = stmt.where(Kit.current_warehouse_id == warehouse_id)
    if holder_user_id:
        stmt = stmt.where(Kit.current_holder_user_id == holder_user_id)
    if template_id:
        stmt = stmt.where(Kit.template_id == template_id)
    if kit_status:
        stmt = stmt.where(Kit.status == kit_status)
    if available_only:
        stmt = stmt.where(Kit.current_holder_user_id.is_(None), Kit.status == "working")

    kits = (await db.execute(stmt)).scalars().all()
    if not kits:
        return []

    locations, warehouses, holders, templates = await _names(db, kits)
    # One query for the whole page, never one per row.
    shortages = await shortages_for_kits(db, [k.id for k in kits])

    kit_ids = [k.id for k in kits]
    sold_contact_ids = {k.sold_to_contact_id for k in kits if k.sold_to_contact_id}
    sold_contacts = (
        dict(
            (await db.execute(select(Contact.id, Contact.full_name).where(Contact.id.in_(sold_contact_ids)))).all()
        )
        if sold_contact_ids
        else {}
    )
    cov_rows = (
        await db.execute(
            select(HardwareCoverage)
            .where(HardwareCoverage.kit_id.in_(kit_ids))
            .order_by(HardwareCoverage.created_at.desc())
        )
    ).scalars().all()
    cov_by_kit: dict[uuid.UUID, HardwareCoverage] = {}
    for c in cov_rows:
        if c.kit_id and c.kit_id not in cov_by_kit:
            cov_by_kit[c.kit_id] = c

    return [
        KitListItem(
            id=k.id, template_id=k.template_id, label=k.label, status=k.status,
            current_location_id=k.current_location_id,
            current_warehouse_id=k.current_warehouse_id,
            current_holder_user_id=k.current_holder_user_id,
            notes=k.notes,
            template_code=templates.get(k.template_id, ""),
            location_name=locations.get(k.current_location_id, ""),
            warehouse_name=warehouses.get(k.current_warehouse_id, ""),
            holder_name=holders.get(k.current_holder_user_id),
            sold_to_contact_id=k.sold_to_contact_id,
            sold_to_contact_name=sold_contacts.get(k.sold_to_contact_id) if k.sold_to_contact_id else None,
            sold_at=k.sold_at,
            coverage_id=cov_by_kit[k.id].id if k.id in cov_by_kit else None,
            coverage_number=cov_by_kit[k.id].coverage_number if k.id in cov_by_kit else None,
            coverage_plan_tier=cov_by_kit[k.id].plan_tier if k.id in cov_by_kit else None,
            coverage_status=cov_by_kit[k.id].status if k.id in cov_by_kit else None,
            shortage_count=shortages.get(k.id, 0),
        )
        for k in kits
    ]


@router.post("/kits", response_model=KitDetailOut, status_code=status.HTTP_201_CREATED)
async def create_kit(
    body: KitCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    template = await db.get(KitTemplate, body.template_id)
    if template is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown template")
    warehouse = await db.get(Warehouse, body.current_warehouse_id)
    if warehouse is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown warehouse")

    clash = (await db.execute(select(Kit.id).where(Kit.label == body.label))).first()
    if clash:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="A kit with this label already exists")

    kit = Kit(
        id=uuid.uuid4(), public_token=_token(), current_location_id=warehouse.location_id,
        **body.model_dump(exclude={"complete"}),
    )
    db.add(kit)
    await db.flush()

    # "Arrived complete" — receive the whole BOM straight into the kit, no
    # shelf involved. Unlike bulk_create_kits' `complete` (a fleet backfill,
    # no movement rows), this is a real single event worth an audit trail.
    if body.complete:
        bom = (await db.execute(
            select(KitTemplateItem.item_id, KitTemplateItem.required_qty)
            .where(KitTemplateItem.template_id == body.template_id)
        )).all()
        for item_id, qty in bom:
            await move(
                db, actor_user_id=current_user.id, reason="receive",
                item_id=item_id, qty=qty, to_kit_id=kit.id, note="Kit created complete",
            )

    await db.commit()
    return await get_kit(kit.id, db, current_user)


@router.post("/kits/bulk", response_model=list[KitListItem], status_code=status.HTTP_201_CREATED)
async def bulk_create_kits(
    body: KitBulkCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    """Create N kits of one template in one warehouse.

    This is the first-day path: entering an existing fleet one 28-field form
    at a time stalls halfway, and a half-entered register is worse than none.
    Labels continue from the highest existing number for that template's code,
    so running it twice doesn't collide.
    """
    template = await db.get(KitTemplate, body.template_id)
    if template is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown template")
    warehouse = await db.get(Warehouse, body.warehouse_id)
    if warehouse is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unknown warehouse")

    custom_labels: list[str] = []
    if body.labels:
        for raw in body.labels:
            clean = raw.strip() if isinstance(raw, str) else ""
            if not clean:
                continue
            if len(clean) > 32:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Kit label '{clean}' exceeds 32 characters")
            custom_labels.append(clean)

        if custom_labels:
            if "admin" not in current_user.role_values:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only administrators can set custom kit names",
                )

            if len(custom_labels) != len(set(custom_labels)):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Duplicate kit labels in request")

            clash = (await db.execute(
                select(Kit.label).where(Kit.label.in_(custom_labels))
            )).scalars().all()
            if clash:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    detail=f"Kit label already exists: {', '.join(clash)}",
                )

    prefix = f"SP-{template.code}-"
    existing = (await db.execute(
        select(Kit.label).where(Kit.label.like(f"{prefix}%"))
    )).scalars().all()
    highest = 0
    for label in existing:
        tail = label[len(prefix):]
        if tail.isdigit():
            highest = max(highest, int(tail))

    bom = (await db.execute(
        select(KitTemplateItem.item_id, KitTemplateItem.required_qty)
        .where(KitTemplateItem.template_id == body.template_id)
    )).all() if body.complete else []

    total_count = len(custom_labels) if custom_labels else body.count
    created: list[Kit] = []
    for offset in range(1, total_count + 1):
        kit_label = custom_labels[offset - 1] if custom_labels else f"{prefix}{highest + offset:04d}"
        kit = Kit(
            id=uuid.uuid4(),
            template_id=body.template_id,
            label=kit_label,
            public_token=_token(),
            current_location_id=warehouse.location_id,
            current_warehouse_id=warehouse.id,
        )
        db.add(kit)
        created.append(kit)
        for item_id, qty in bom:
            db.add(KitItem(id=uuid.uuid4(), kit_id=kit.id, item_id=item_id, qty=qty))

    await db.commit()

    locations, warehouses, holders, templates = await _names(db, created)
    shortages = await shortages_for_kits(db, [k.id for k in created])
    return [
        KitListItem(
            id=k.id, template_id=k.template_id, label=k.label, status=k.status,
            current_location_id=k.current_location_id,
            current_warehouse_id=k.current_warehouse_id,
            current_holder_user_id=None, notes=None,
            template_code=templates.get(k.template_id, ""),
            location_name=locations.get(k.current_location_id, ""),
            warehouse_name=warehouses.get(k.current_warehouse_id, ""),
            holder_name=None,
            shortage_count=shortages.get(k.id, 0),
        )
        for k in created
    ]


@router.get("/kits/{kit_id}", response_model=KitDetailOut)
async def get_kit(
    kit_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    from app.services.scoped_access import user_has_any_ops_grant

    if not any(r in ("storekeeper", "operations", "coo", "admin") for r in current_user.role_values):
        if not await user_has_any_ops_grant(db, current_user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    kit = await db.get(Kit, kit_id)
    if kit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    template = await db.get(KitTemplate, kit.template_id)
    location = await db.get(Location, kit.current_location_id)
    warehouse = await db.get(Warehouse, kit.current_warehouse_id)
    holder = await db.get(User, kit.current_holder_user_id) if kit.current_holder_user_id else None
    sold_contact = await db.get(Contact, kit.sold_to_contact_id) if kit.sold_to_contact_id else None
    cov = (
        await db.execute(
            select(HardwareCoverage)
            .where(HardwareCoverage.kit_id == kit.id)
            .order_by(HardwareCoverage.created_at.desc())
            .limit(1)
        )
    ).scalars().first()

    contents = (await db.execute(
        select(KitItem, Item).join(Item, Item.id == KitItem.item_id)
        .where(KitItem.kit_id == kit_id).order_by(Item.category, Item.name)
    )).all()

    return KitDetailOut(
        id=kit.id, template_id=kit.template_id, label=kit.label, status=kit.status,
        current_location_id=kit.current_location_id,
        current_warehouse_id=kit.current_warehouse_id,
        current_holder_user_id=kit.current_holder_user_id,
        notes=kit.notes, public_token=kit.public_token,
        template_code=template.code if template else "",
        template_name=template.name if template else "",
        location_name=location.name if location else "",
        warehouse_name=warehouse.name if warehouse else "",
        holder_name=holder.full_name if holder else None,
        sold_to_contact_id=kit.sold_to_contact_id,
        sold_to_contact_name=sold_contact.full_name if sold_contact else None,
        sold_at=kit.sold_at,
        coverage_id=cov.id if cov else None,
        coverage_number=cov.coverage_number if cov else None,
        coverage_plan_tier=cov.plan_tier if cov else None,
        coverage_status=cov.status if cov else None,
        contents=[
            KitContentOut(item_id=item.id, item_name=item.name, qty=ki.qty)
            for ki, item in contents
        ],
        shortages=[KitShortageOut(**s) for s in await kit_shortages(db, kit)],
    )


@router.post("/kits/{kit_id}/sell", response_model=KitDetailOut)
async def sell_kit(
    kit_id: uuid.UUID,
    body: KitSellIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    """Mark a physical kit as sold, assign it to a client, and optionally register coverage."""
    kit = await db.get(Kit, kit_id)
    if kit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    contact = await db.get(Contact, body.contact_id)
    if contact is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Selected client not found")

    template = await db.get(KitTemplate, kit.template_id)
    now = datetime.now(timezone.utc)
    was_sold = kit.status == "sold"

    kit.status = "sold"
    kit.sold_to_contact_id = contact.id
    kit.sold_at = kit.sold_at or now
    kit.current_holder_user_id = None
    if body.notes and body.notes.strip():
        kit.notes = body.notes.strip()

    if not was_sold:
        db.add(
            Movement(
                id=uuid.uuid4(),
                kit_id=kit.id,
                qty=None,
                from_warehouse_id=kit.current_warehouse_id,
                from_location_id=kit.current_location_id,
                reason="sold",
                note=(body.notes or "").strip() or f"Sold to {contact.full_name}",
                created_by=current_user.id,
            )
        )

    clean_tier = (body.plan_tier or "").strip()
    if clean_tier and clean_tier.lower() != "none":
        from app.services.inventory.coverage import create_coverage, update_coverage

        existing_cov = (
            await db.execute(
                select(HardwareCoverage)
                .where(HardwareCoverage.kit_id == kit.id)
                .order_by(HardwareCoverage.created_at.desc())
                .limit(1)
            )
        ).scalars().first()
        if existing_cov is not None:
            await update_coverage(
                db,
                coverage_id=existing_cov.id,
                data={
                    "contact_id": contact.id,
                    "organization_id": body.organization_id or contact.organization_id,
                    "plan_tier": clean_tier,
                    "status": "active",
                    "notes": (body.notes or "").strip() or existing_cov.notes,
                },
            )
        else:
            await create_coverage(
                db,
                data={
                    "kit_id": kit.id,
                    "serial_number": kit.label,
                    "product_name": template.name if template else kit.label,
                    "contact_id": contact.id,
                    "organization_id": body.organization_id or contact.organization_id,
                    "plan_tier": clean_tier,
                    "notes": (body.notes or "").strip() or None,
                },
            )
    else:
        await db.commit()

    return await get_kit(kit_id, db, current_user)


@router.patch("/kits/{kit_id}", response_model=KitDetailOut)
async def update_kit(
    kit_id: uuid.UUID,
    body: KitUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    kit = await db.get(Kit, kit_id)
    if kit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    changes = body.model_dump(exclude_unset=True)
    if "label" in changes and changes["label"]:
        changes["label"] = changes["label"].strip()
        if changes["label"] != kit.label:
            if "admin" not in current_user.role_values:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only administrators can rename kits",
                )
            clash = (await db.execute(select(Kit.id).where(Kit.label == changes["label"]))).first()
            if clash:
                raise HTTPException(status.HTTP_409_CONFLICT, detail="A kit with this label already exists")

    for field, value in changes.items():
        setattr(kit, field, value)
    await db.commit()
    return await get_kit(kit_id, db, current_user)


@router.post("/kits/{kit_id}/move", response_model=MovementOut, status_code=status.HTTP_201_CREATED)
async def move_kit(
    kit_id: uuid.UUID,
    body: KitMoveIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    kit = await db.get(Kit, kit_id)
    if kit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    movement = await move(
        db,
        actor_user_id=current_user.id,
        reason=body.reason,
        kit_id=kit_id,
        from_warehouse_id=kit.current_warehouse_id if body.to_user_id else None,
        from_user_id=kit.current_holder_user_id if body.to_warehouse_id else None,
        to_warehouse_id=body.to_warehouse_id,
        to_user_id=body.to_user_id,
        session_id=body.session_id,
        due_back_on=body.due_back_on,
        note=body.note,
    )
    await db.commit()
    await db.refresh(movement)
    return movement


@router.post("/kits/{kit_id}/count", response_model=list[MovementOut], status_code=status.HTTP_201_CREATED)
async def count_kit_route(
    kit_id: uuid.UUID,
    body: KitCountIn,
    db: AsyncSession = Depends(get_db),
    # `require_storekeeper` (storekeeper, operations, or coo) rather than
    # this router's usual `require_inventory_manage` — a storekeeper
    # standing in front of an open box is exactly who should be able to say
    # what's in it, and this is the one kit-write they get. See
    # test_a_storekeeper_cannot_touch_the_catalogue_or_the_kits, which this
    # is an intentional, narrow carve-out from.
    current_user: User = Depends(require_storekeeper),
):
    movements = await count_kit(
        db,
        actor_user_id=current_user.id,
        kit_id=kit_id,
        from_shelf=body.from_shelf,
        reason=body.reason,
        lines=[(line.item_id, line.new_qty) for line in body.lines],
    )
    await db.commit()
    for m in movements:
        await db.refresh(m)
    return movements


@router.get("/kits/{kit_id}/movements", response_model=list[MovementOut])
async def kit_history(
    kit_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    from app.services.scoped_access import user_has_any_ops_grant

    if not any(r in ("storekeeper", "operations", "coo", "admin") for r in current_user.role_values):
        if not await user_has_any_ops_grant(db, current_user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    """Everything that ever happened to this kit — where it went, and what
    went into or out of it."""
    if await db.get(Kit, kit_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    movements = (await db.execute(
        select(Movement)
        .where(
            (Movement.kit_id == kit_id)
            | (Movement.to_kit_id == kit_id)
            | (Movement.from_kit_id == kit_id)
        )
        .order_by(Movement.created_at.desc())
    )).scalars().all()

    loc_ids = {m.from_location_id for m in movements if m.from_location_id} | {m.to_location_id for m in movements if m.to_location_id}
    wh_ids = {m.from_warehouse_id for m in movements if m.from_warehouse_id} | {m.to_warehouse_id for m in movements if m.to_warehouse_id}
    usr_ids = {m.from_user_id for m in movements if m.from_user_id} | {m.to_user_id for m in movements if m.to_user_id}

    locations = {l.id: l.name for l in (await db.execute(select(Location).where(Location.id.in_(loc_ids)))).scalars().all()} if loc_ids else {}
    warehouses = {w.id: w.name for w in (await db.execute(select(Warehouse).where(Warehouse.id.in_(wh_ids)))).scalars().all()} if wh_ids else {}
    users = {u.id: u.full_name for u in (await db.execute(select(User).where(User.id.in_(usr_ids)))).scalars().all()} if usr_ids else {}

    out = []
    for m in movements:
        d = MovementOut.model_validate(m).model_dump()
        d["from_location_name"] = locations.get(m.from_location_id)
        d["to_location_name"] = locations.get(m.to_location_id)
        d["from_warehouse_name"] = warehouses.get(m.from_warehouse_id)
        d["to_warehouse_name"] = warehouses.get(m.to_warehouse_id)
        d["from_user_name"] = users.get(m.from_user_id)
        d["to_user_name"] = users.get(m.to_user_id)
        out.append(MovementOut(**d))

    return out


@router.get("/kits/{kit_id}/sessions", response_model=list[KitSessionOut])
async def kit_sessions_route(
    kit_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    from app.services.scoped_access import user_has_any_ops_grant

    if not any(r in ("storekeeper", "operations", "coo", "admin") for r in current_user.role_values):
        if not await user_has_any_ops_grant(db, current_user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    """Every session this kit has been earmarked for — past and future, for
    the kit's own calendar view."""
    if await db.get(Kit, kit_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Kit not found")

    return [KitSessionOut(**row) for row in await kit_sessions(db, kit_id)]


@router.get("/holders", response_model=list[HolderOut])
async def list_holders(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    from app.services.scoped_access import user_has_any_ops_grant

    if not any(r in ("storekeeper", "operations", "coo", "admin") for r in current_user.role_values):
        if not await user_has_any_ops_grant(db, current_user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    """People a kit can be handed to.

    Its own endpoint rather than reusing `/admin/users`, which is
    `require_admin` — ops needs to pick a recipient without being handed the
    whole user-management surface. Returns only roles that plausibly carry
    equipment, so the picker isn't every account in the company.
    """
    users = (await db.execute(
        select(User).where(
            User.roles.any("instructor")
            | User.roles.any("facilitator")
            | User.roles.any("operations")
            | User.roles.any("storekeeper")
        ).order_by(User.full_name)
    )).scalars().all()
    return [
        HolderOut(id=u.id, full_name=u.full_name, roles=u.role_values)
        for u in users
        if u.status == "active"
    ]


# ── instructor-facing ───────────────────────────────────────────────────────

@router.get("/my-kits", response_model=list[MyKitOut])
async def my_kits(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_session_delivery),
):
    """Kits this person is currently holding. Reads the denormalised holder
    column rather than replaying the ledger — that is what it is for."""
    kits = (await db.execute(
        select(Kit).where(Kit.current_holder_user_id == current_user.id).order_by(Kit.label)
    )).scalars().all()
    if not kits:
        return []

    locations, _warehouses, _holders, _templates = await _names(db, kits)
    template_names = dict((await db.execute(
        select(KitTemplate.id, KitTemplate.name)
        .where(KitTemplate.id.in_({k.template_id for k in kits}))
    )).all())
    shortages = await shortages_for_kits(db, [k.id for k in kits])

    # The open issue movement carries the deadline, if there is one.
    due = dict((await db.execute(
        select(Movement.kit_id, Movement.due_back_on).where(
            Movement.kit_id.in_([k.id for k in kits]),
            Movement.to_user_id == current_user.id,
            Movement.due_back_on.isnot(None),
        ).order_by(Movement.created_at.desc())
    )).all())

    default_ids = {k.id: await default_kit_return_warehouse(db, k) for k in kits}
    default_names = dict((await db.execute(
        select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(set(default_ids.values())))
    )).all())

    return [
        MyKitOut(
            id=k.id, label=k.label,
            template_name=template_names.get(k.template_id, ""),
            status=k.status,
            location_name=locations.get(k.current_location_id, ""),
            due_back_on=due.get(k.id),
            shortage_count=shortages.get(k.id, 0),
            default_return_warehouse_id=default_ids.get(k.id),
            default_return_warehouse_name=default_names.get(default_ids.get(k.id), ""),
        )
        for k in kits
    ]
