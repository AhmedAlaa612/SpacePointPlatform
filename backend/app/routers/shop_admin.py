"""Ground Station Shop 2.0 operations & fulfillment routes (/admin/shop/*)."""

import uuid
from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_storekeeper
from app.db.session import get_db
from app.models.inventory.shop_item import ShopItem, ShopItemWarehouse
from app.models.inventory.shop_order import ShopOrder
from app.models.inventory.warehouse import Warehouse
from app.models.user import User
from app.schemas.inventory.commercial_docs import CommercialDocDetailOut
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
from app.schemas.shop import (
    ShopItemAdminOut,
    ShopItemAllocationsUpdate,
    ShopItemCreate,
    ShopItemUpdate,
    ShopManualOrderCreateIn,
    ShopMovementOut,
    ShopOrderCommercialDocIn,
    ShopOrderDispatchUpdateIn,
    ShopOrderFulfillIn,
    ShopOrderFulfillmentOptionsOut,
    ShopOrderLabelsUpdateIn,
    ShopOrderNoteCreateIn,
    ShopOrderOut,
    ShopOrderStatusUpdateIn,
)
from app.services.shop_service import (
    SHOP_ORDER_STATUSES,
    create_commercial_doc_for_order,
    create_manual_order,
    delete_shop_order_attachment,
    fulfill_order,
    get_order_fulfillment_options,
    list_shop_movements,
    serialize_shop_order_out,
    to_admin_item_out,
    undo_order_fulfillment,
    update_order_status,
    upload_shop_order_attachment,
)

router = APIRouter(prefix="/shop", tags=["shop-admin"])


async def _get_item_or_404(db: AsyncSession, item_id: UUID) -> ShopItem:
    row = await db.get(ShopItem, item_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Shop item not found")
    return row


async def _get_order_or_404(db: AsyncSession, order_id: UUID) -> ShopOrder:
    row = await db.get(ShopOrder, order_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return row


@router.get("/items", response_model=list[ShopItemAdminOut])
async def list_shop_items(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_storekeeper)
):
    rows = (
        await db.execute(select(ShopItem).order_by(ShopItem.display_order, ShopItem.display_name))
    ).scalars().all()
    return [await to_admin_item_out(db, r) for r in rows]


@router.post("/items", response_model=ShopItemAdminOut, status_code=status.HTTP_201_CREATED)
async def create_shop_item(
    body: ShopItemCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    data = body.model_dump()
    data["slug"] = data["slug"].strip()
    if (
        await db.execute(select(ShopItem.id).where(ShopItem.slug == data["slug"]))
    ).first() is not None:
        raise HTTPException(status_code=409, detail="Slug already in use")
    row = ShopItem(**data)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return await to_admin_item_out(db, row)


@router.put("/items/{item_id}", response_model=ShopItemAdminOut)
async def update_shop_item(
    item_id: UUID,
    body: ShopItemUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    row = await _get_item_or_404(db, item_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("slug"):
        data["slug"] = data["slug"].strip()
        if (
            await db.execute(
                select(ShopItem.id).where(ShopItem.slug == data["slug"], ShopItem.id != item_id)
            )
        ).first() is not None:
            raise HTTPException(status_code=409, detail="Slug already in use")
    for field, value in data.items():
        setattr(row, field, value)
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return await to_admin_item_out(db, row)


@router.put("/items/{item_id}/allocations", response_model=ShopItemAdminOut)
async def put_shop_item_allocations(
    item_id: UUID,
    body: ShopItemAllocationsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    row = await _get_item_or_404(db, item_id)
    existing = list(
        (
            await db.execute(
                select(ShopItemWarehouse).where(ShopItemWarehouse.shop_item_id == row.id)
            )
        ).scalars().all()
    )
    for e in existing:
        await db.delete(e)
    await db.flush()

    wh_ids = {a.warehouse_id for a in body.allocations}
    valid_whs = (
        set((await db.execute(select(Warehouse.id).where(Warehouse.id.in_(wh_ids)))).scalars().all())
        if wh_ids
        else set()
    )
    for alloc in body.allocations:
        if alloc.warehouse_id not in valid_whs:
            raise HTTPException(status_code=404, detail=f"Warehouse {alloc.warehouse_id} not found")
        db.add(
            ShopItemWarehouse(
                id=uuid.uuid4(),
                shop_item_id=row.id,
                warehouse_id=alloc.warehouse_id,
                allocation_mode=alloc.allocation_mode,
                sellable_cap=alloc.sellable_cap if alloc.allocation_mode == "capped" else None,
            )
        )
    await db.commit()
    await db.refresh(row)
    return await to_admin_item_out(db, row)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_shop_item(
    item_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    row = await _get_item_or_404(db, item_id)
    await db.delete(row)
    await db.commit()
    return None


@router.get("/orders/paged", response_model=PaginatedResponse[ShopOrderOut])
async def list_shop_orders_paged(
    status: str | None = Query(default=None),
    channel: str | None = Query(default=None),
    q: str | None = Query(default=None),
    label: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    if status is not None and status not in SHOP_ORDER_STATUSES:
        raise HTTPException(status_code=400, detail=f"Unknown status: {status}")
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = select(ShopOrder)
    if status is not None:
        stmt = stmt.where(ShopOrder.status == status)
    if channel is not None:
        stmt = stmt.where(ShopOrder.checkout_channel == channel)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ShopOrder.order_number.ilike(pat),
                ShopOrder.customer_name.ilike(pat),
                ShopOrder.customer_email.ilike(pat),
                ShopOrder.organization_name.ilike(pat),
            )
        )
    if label and label.strip():
        want = label.strip().lower()
        all_rows = (
            await db.execute(stmt.order_by(ShopOrder.created_at.desc()))
        ).scalars().all()
        filtered = [
            o for o in all_rows if any((lbl or "").lower() == want for lbl in (o.labels or []))
        ]
        total = len(filtered)
        rows = filtered[offset : offset + safe_size]
    else:
        total = int(
            (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
        )
        rows = (
            await db.execute(
                stmt.order_by(ShopOrder.created_at.desc()).offset(offset).limit(safe_size)
            )
        ).scalars().all()
    items = [await serialize_shop_order_out(o) for o in rows]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get("/orders", response_model=list[ShopOrderOut])
async def list_shop_orders(
    status: str | None = Query(default=None),
    channel: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    if status is not None and status not in SHOP_ORDER_STATUSES:
        raise HTTPException(status_code=400, detail=f"Unknown status: {status}")
    stmt = select(ShopOrder).order_by(ShopOrder.created_at.desc())
    if status is not None:
        stmt = stmt.where(ShopOrder.status == status)
    if channel is not None:
        stmt = stmt.where(ShopOrder.checkout_channel == channel)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ShopOrder.order_number.ilike(pat),
                ShopOrder.customer_name.ilike(pat),
                ShopOrder.customer_email.ilike(pat),
                ShopOrder.organization_name.ilike(pat),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    return [await serialize_shop_order_out(o) for o in rows]


@router.post("/orders/manual", response_model=ShopOrderOut, status_code=status.HTTP_201_CREATED)
async def create_manual_shop_order(
    body: ShopManualOrderCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await create_manual_order(db, body, actor_user_id=current_user.id)
    return await serialize_shop_order_out(order)


@router.get("/orders/{order_id}", response_model=ShopOrderOut)
async def get_shop_order(
    order_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    return await serialize_shop_order_out(order)


@router.get("/orders/{order_id}/fulfillment-options", response_model=ShopOrderFulfillmentOptionsOut)
async def get_shop_order_fulfillment_options(
    order_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    return await get_order_fulfillment_options(db, order)


@router.patch("/orders/{order_id}/status", response_model=ShopOrderOut)
async def patch_shop_order_status(
    order_id: UUID,
    body: ShopOrderStatusUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    updated = await update_order_status(
        db, order, new_status=body.status, notes=body.notes, actor=current_user
    )
    return await serialize_shop_order_out(updated)


@router.patch("/orders/{order_id}/dispatch", response_model=ShopOrderOut)
async def patch_shop_order_dispatch(
    order_id: UUID,
    body: ShopOrderDispatchUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    changes = body.model_dump(exclude_unset=True)
    mode = changes.get("dispatch_mode")
    if mode == "provider":
        order.dispatch_mode = "provider"
        order.dispatch_details = None
    elif mode == "pickup":
        order.dispatch_mode = "pickup"
        order.delivery_provider_id = None
        order.delivery_provider_name = None
        order.dispatch_details = None
    elif mode == "other":
        order.dispatch_mode = "other"
        order.delivery_provider_id = None
        order.delivery_provider_name = None

    for k, v in changes.items():
        setattr(order, k, v)
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return await serialize_shop_order_out(order)


@router.patch("/orders/{order_id}/labels", response_model=ShopOrderOut)
async def patch_shop_order_labels(
    order_id: UUID,
    body: ShopOrderLabelsUpdateIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in body.labels:
        lbl = str(raw or "").strip()
        if not lbl:
            continue
        key = lbl.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(lbl[:48])
    order.labels = cleaned
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return await serialize_shop_order_out(order)


@router.post("/orders/{order_id}/notes", response_model=ShopOrderOut, status_code=status.HTTP_201_CREATED)
async def post_shop_order_note(
    order_id: UUID,
    body: ShopOrderNoteCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    role_priority = ("admin", "coo", "operations", "storekeeper")
    roles = list(current_user.role_values or [])
    primary_role = next((r for r in role_priority if r in roles), roles[0] if roles else "staff")
    author_name = (
        getattr(current_user, "full_name", None)
        or getattr(current_user, "name", None)
        or current_user.email
    )
    entry = {
        "id": str(uuid4()),
        "body": body.body.strip(),
        "author_user_id": str(current_user.id),
        "author_name": str(author_name),
        "author_role": str(primary_role),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    order.internal_notes = [*(order.internal_notes or []), entry]
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return await serialize_shop_order_out(order)


@router.patch("/orders/{order_id}/notes/{note_id}", response_model=ShopOrderOut)
async def update_shop_order_note(
    order_id: UUID,
    note_id: str,
    body: ShopOrderNoteCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    notes = list(order.internal_notes or [])
    idx = next((i for i, n in enumerate(notes) if str(n.get("id")) == note_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Note not found")
    target = dict(notes[idx])
    is_admin = "admin" in (current_user.role_values or [])
    if str(target.get("author_user_id") or "") != str(current_user.id) and not is_admin:
        raise HTTPException(status_code=403, detail="You can only edit your own notes")
    now_iso = datetime.now(timezone.utc).isoformat()
    target["body"] = body.body.strip()
    target["updated_at"] = now_iso
    notes[idx] = target
    order.internal_notes = notes
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return await serialize_shop_order_out(order)


@router.delete("/orders/{order_id}/notes/{note_id}", response_model=ShopOrderOut)
async def delete_shop_order_note(
    order_id: UUID,
    note_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    notes = list(order.internal_notes or [])
    target = next((n for n in notes if str(n.get("id")) == note_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Note not found")
    is_admin = "admin" in (current_user.role_values or [])
    if str(target.get("author_user_id") or "") != str(current_user.id) and not is_admin:
        raise HTTPException(status_code=403, detail="You can only delete your own notes")
    order.internal_notes = [n for n in notes if str(n.get("id")) != note_id]
    order.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(order)
    return await serialize_shop_order_out(order)


@router.post("/orders/{order_id}/fulfill", response_model=ShopOrderOut)
async def fulfill_shop_order(
    order_id: UUID,
    body: ShopOrderFulfillIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    updated = await fulfill_order(
        db,
        order,
        warehouse_id=body.warehouse_id,
        notes=body.notes,
        actor_user_id=current_user.id,
        kit_ids=body.kit_ids,
        lines_payload=body.lines or None,
        actor=current_user,
    )
    return await serialize_shop_order_out(updated)


@router.delete("/orders/{order_id}/fulfillments/{fulfillment_id}", response_model=ShopOrderOut)
async def undo_shop_order_fulfillment(
    order_id: UUID,
    fulfillment_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    updated = await undo_order_fulfillment(
        db, order, fulfillment_id=fulfillment_id, actor=current_user
    )
    return await serialize_shop_order_out(updated)


@router.post(
    "/orders/{order_id}/attachments",
    response_model=ShopOrderOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_order_attachment_route(
    order_id: UUID,
    file: UploadFile = File(...),
    label: str = Form("Order File"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    data = await file.read()
    updated = await upload_shop_order_attachment(
        db,
        order,
        label=label,
        filename=file.filename or "file",
        data=data,
        content_type=file.content_type,
        actor=current_user,
    )
    return await serialize_shop_order_out(updated)


@router.delete("/orders/{order_id}/attachments/{attachment_id}", response_model=ShopOrderOut)
async def delete_order_attachment_route(
    order_id: UUID,
    attachment_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    order = await _get_order_or_404(db, order_id)
    updated = await delete_shop_order_attachment(
        db, order, attachment_id=attachment_id, actor=current_user
    )
    return await serialize_shop_order_out(updated)


@router.post(
    "/orders/{order_id}/commercial-doc",
    response_model=CommercialDocDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_order_commercial_doc(
    order_id: UUID,
    body: ShopOrderCommercialDocIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    order = await _get_order_or_404(db, order_id)
    return await create_commercial_doc_for_order(
        db,
        order,
        doc_type=body.doc_type,
        payment_method=body.payment_method,
        payment_reference=body.payment_reference,
        notes=body.notes,
        actor_user_id=current_user.id,
    )


@router.get("/movements", response_model=list[ShopMovementOut])
async def get_shop_movements(
    limit: int = Query(default=100, ge=1, le=300),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await list_shop_movements(db, limit=limit)
