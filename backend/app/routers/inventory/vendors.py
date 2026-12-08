"""Vendors, vendor-item price links, price history logs & Excel import routes."""

import io
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_storekeeper
from app.db.session import get_db
from app.models.inventory.vendor import Vendor, VendorCategory
from app.models.user import User
from app.schemas.inventory.vendors import (
    VendorCategoryCreate,
    VendorCategoryOut,
    VendorCategoryUpdate,
    VendorCreate,
    VendorDetailOut,
    VendorImportResultOut,
    VendorItemCreate,
    VendorItemOut,
    VendorItemPriceLogOut,
    VendorItemUpdate,
    VendorOut,
    VendorUpdate,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.services.inventory.vendors import (
    attach_vendor_item,
    create_vendor,
    delete_vendor,
    delete_vendor_item,
    generate_vendor_import_template_xlsx,
    get_vendor_detail,
    import_vendor_items_xlsx,
    list_item_vendors,
    list_price_logs,
    list_vendors,
    update_vendor,
    update_vendor_item,
)

router = APIRouter(prefix="/inventory", tags=["inventory-vendors"])


@router.get("/vendors/paged", response_model=PaginatedResponse[VendorOut])
async def list_vendors_paged_route(
    q: str | None = None,
    category: str | None = None,
    active_only: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    rows = await list_vendors(db, q=q, category=category, active_only=active_only)
    return slice_page(rows, page=page, page_size=page_size)


@router.get("/vendors", response_model=list[VendorOut])
async def list_vendors_route(
    q: str | None = None,
    category: str | None = None,
    active_only: bool = False,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await list_vendors(db, q=q, category=category, active_only=active_only)


@router.post("/vendors", response_model=VendorOut, status_code=status.HTTP_201_CREATED)
async def create_vendor_route(
    body: VendorCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    out = await create_vendor(db, actor_user_id=current_user.id, data=body.model_dump())
    await db.commit()
    return out


@router.get("/vendors/import/template")
async def download_vendor_import_template(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    data = await generate_vendor_import_template_xlsx(db)
    return StreamingResponse(
        io.BytesIO(data),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="spacepoint_vendors_template.xlsx"'},
    )


@router.post("/vendors/import", response_model=VendorImportResultOut)
async def import_vendors_route(
    file: UploadFile = File(...),
    dry_run: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    content = await file.read()
    result = await import_vendor_items_xlsx(
        db, content, actor_user_id=current_user.id, dry_run=dry_run
    )
    if not dry_run:
        await db.commit()
    return result


@router.get("/vendors/{vendor_id}", response_model=VendorDetailOut)
async def get_vendor_route(
    vendor_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await get_vendor_detail(db, vendor_id)


@router.patch("/vendors/{vendor_id}", response_model=VendorOut)
async def update_vendor_route(
    vendor_id: uuid.UUID,
    body: VendorUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    out = await update_vendor(
        db, vendor_id=vendor_id, data=body.model_dump(exclude_unset=True)
    )
    await db.commit()
    return out


@router.delete("/vendors/{vendor_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_vendor_route(
    vendor_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    await delete_vendor(db, vendor_id=vendor_id)
    await db.commit()
    return None


@router.post(
    "/vendors/{vendor_id}/items",
    response_model=VendorItemOut,
    status_code=status.HTTP_201_CREATED,
)
async def attach_vendor_item_route(
    vendor_id: uuid.UUID,
    body: VendorItemCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    out = await attach_vendor_item(
        db, actor_user_id=current_user.id, vendor_id=vendor_id, data=body.model_dump()
    )
    await db.commit()
    return out


@router.patch("/vendor-items/{vendor_item_id}", response_model=VendorItemOut)
async def update_vendor_item_route(
    vendor_item_id: uuid.UUID,
    body: VendorItemUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    out = await update_vendor_item(
        db,
        actor_user_id=current_user.id,
        vendor_item_id=vendor_item_id,
        data=body.model_dump(exclude_unset=True),
    )
    await db.commit()
    return out


@router.delete("/vendor-items/{vendor_item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_vendor_item_route(
    vendor_item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    await delete_vendor_item(db, vendor_item_id=vendor_item_id)
    await db.commit()
    return None


@router.get("/vendor-items/{vendor_item_id}/price-logs", response_model=list[VendorItemPriceLogOut])
async def list_vendor_item_price_logs_route(
    vendor_item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await list_price_logs(db, vendor_item_id=vendor_item_id)


@router.get("/items/{item_id}/vendors", response_model=list[VendorItemOut])
async def list_item_vendors_route(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await list_item_vendors(db, item_id=item_id)


@router.get("/vendor-categories", response_model=list[VendorCategoryOut])
async def list_vendor_categories_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    rows = (
        await db.scalars(
            select(VendorCategory).order_by(VendorCategory.sort_order, VendorCategory.name)
        )
    ).all()
    return list(rows)


@router.post(
    "/vendor-categories",
    response_model=VendorCategoryOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_vendor_category_route(
    body: VendorCategoryCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Category name cannot be blank")
    existing = await db.scalar(
        select(VendorCategory.id).where(func.lower(VendorCategory.name) == name.lower())
    )
    if existing:
        raise HTTPException(status_code=409, detail=f"Vendor category '{name}' already exists")
    top = await db.scalar(select(func.max(VendorCategory.sort_order)))
    cat = VendorCategory(id=uuid.uuid4(), name=name, sort_order=(top or 0) + 1)
    db.add(cat)
    await db.commit()
    await db.refresh(cat)
    return cat


@router.patch("/vendor-categories/{category_id}", response_model=VendorCategoryOut)
async def update_vendor_category_route(
    category_id: uuid.UUID,
    body: VendorCategoryUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    cat = await db.get(VendorCategory, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Vendor category not found")
    new_name = body.name.strip()
    if not new_name:
        raise HTTPException(status_code=422, detail="Category name cannot be blank")
    if new_name.lower() != cat.name.lower():
        clash = await db.scalar(
            select(VendorCategory.id).where(
                func.lower(VendorCategory.name) == new_name.lower(),
                VendorCategory.id != cat.id,
            )
        )
        if clash:
            raise HTTPException(status_code=409, detail=f"Vendor category '{new_name}' already exists")
    old_name = cat.name
    cat.name = new_name
    if old_name != new_name:
        await db.execute(
            update(Vendor).where(Vendor.category == old_name).values(category=new_name)
        )
    await db.commit()
    await db.refresh(cat)
    return cat


@router.delete("/vendor-categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_vendor_category_route(
    category_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    cat = await db.get(VendorCategory, category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Vendor category not found")
    in_use = await db.scalar(
        select(func.count()).select_from(Vendor).where(Vendor.category == cat.name)
    )
    if in_use:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete '{cat.name}' — {in_use} vendor(s) still use it",
        )
    await db.delete(cat)
    await db.commit()
    return None
