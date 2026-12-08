"""Commercial Documents & Branded PDF routes (Quotations, Tax Invoices, Receipts)."""

import io
import uuid

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.commercial_docs import (
    CommercialDocConvertIn,
    CommercialDocCreate,
    CommercialDocDetailOut,
    CommercialDocOut,
    CommercialDocUpdate,
    CommercialSettingsOut,
    CommercialSettingsUpdate,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.services.inventory.commercial_docs import (
    convert_commercial_document,
    create_commercial_document,
    delete_commercial_branding_asset,
    delete_commercial_document,
    generate_commercial_document_pdf,
    get_commercial_document_detail,
    get_commercial_settings,
    list_commercial_documents,
    preview_commercial_document_pdf,
    update_commercial_document,
    update_commercial_settings,
    upload_commercial_branding_asset,
)

router = APIRouter(prefix="/inventory/commercial-docs", tags=["inventory-commercial-docs"])


@router.get("/settings", response_model=CommercialSettingsOut)
async def get_commercial_settings_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await get_commercial_settings(db)


@router.put("/settings", response_model=CommercialSettingsOut)
async def update_commercial_settings_route(
    body: CommercialSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await update_commercial_settings(db, body.model_dump(exclude_unset=True))


@router.put("/settings/stamp", response_model=CommercialSettingsOut)
async def upload_commercial_stamp_route(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await upload_commercial_branding_asset(
        db, kind="stamp", data=await file.read(), content_type=file.content_type
    )


@router.delete("/settings/stamp", response_model=CommercialSettingsOut)
async def delete_commercial_stamp_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await delete_commercial_branding_asset(db, kind="stamp")


@router.put("/settings/signature", response_model=CommercialSettingsOut)
async def upload_commercial_signature_route(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await upload_commercial_branding_asset(
        db, kind="signature", data=await file.read(), content_type=file.content_type
    )


@router.delete("/settings/signature", response_model=CommercialSettingsOut)
async def delete_commercial_signature_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await delete_commercial_branding_asset(db, kind="signature")


@router.get("/paged", response_model=PaginatedResponse[CommercialDocOut])
async def list_commercial_docs_paged_route(
    doc_type: str | None = None,
    status: str | None = None,
    q: str | None = None,
    contact_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    shop_order_id: uuid.UUID | None = None,
    website_lead_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    rows = await list_commercial_documents(
        db,
        doc_type=doc_type,
        status=status,
        q=q,
        contact_id=contact_id,
        organization_id=organization_id,
        shop_order_id=shop_order_id,
        website_lead_id=website_lead_id,
        limit=5000,
        offset=0,
    )
    return slice_page(rows, page=page, page_size=page_size)


@router.get("", response_model=list[CommercialDocOut])
async def list_commercial_docs_route(
    doc_type: str | None = None,
    status: str | None = None,
    q: str | None = None,
    contact_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    shop_order_id: uuid.UUID | None = None,
    website_lead_id: uuid.UUID | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await list_commercial_documents(
        db,
        doc_type=doc_type,
        status=status,
        q=q,
        contact_id=contact_id,
        organization_id=organization_id,
        shop_order_id=shop_order_id,
        website_lead_id=website_lead_id,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=CommercialDocDetailOut, status_code=status.HTTP_201_CREATED)
async def create_commercial_doc_route(
    body: CommercialDocCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    return await create_commercial_document(
        db, actor_user_id=current_user.id, data=body.model_dump()
    )


@router.post("/preview-pdf")
async def preview_commercial_doc_pdf_route(
    body: CommercialDocCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    filename, pdf_bytes = await preview_commercial_document_pdf(db, data=body.model_dump())
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.get("/{doc_id}", response_model=CommercialDocDetailOut)
async def get_commercial_doc_route(
    doc_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await get_commercial_document_detail(db, doc_id)


@router.patch("/{doc_id}", response_model=CommercialDocDetailOut)
async def update_commercial_doc_route(
    doc_id: uuid.UUID,
    body: CommercialDocUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await update_commercial_document(
        db, doc_id=doc_id, data=body.model_dump(exclude_unset=True)
    )


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_commercial_doc_route(
    doc_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    await delete_commercial_document(db, doc_id=doc_id)
    return None


@router.post(
    "/{doc_id}/convert",
    response_model=CommercialDocDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def convert_commercial_doc_route(
    doc_id: uuid.UUID,
    body: CommercialDocConvertIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    return await convert_commercial_document(
        db, doc_id=doc_id, actor_user_id=current_user.id, data=body.model_dump()
    )


@router.get("/{doc_id}/pdf")
async def download_commercial_doc_pdf_route(
    doc_id: uuid.UUID,
    download: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    filename, pdf_bytes = await generate_commercial_document_pdf(db, doc_id)
    disp = "attachment" if download else "inline"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disp}; filename="{filename}"'},
    )
