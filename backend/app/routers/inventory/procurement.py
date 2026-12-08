"""Inventory Procurement, COO Approvals & Receipt Routes (M2)."""

import io
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_approval, require_storekeeper
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.procurement import (
    ProcurementConfirmReceiptFormIn,
    ProcurementCreateIn,
    ProcurementDecisionIn,
    ProcurementEligibilityIn,
    ProcurementEligibilityOut,
    ProcurementImportResultOut,
    ProcurementLabelsUpdateIn,
    ProcurementNoteCreateIn,
    ProcurementParseXlsxOut,
    ProcurementProcessingUpdateIn,
    ProcurementReceiveIn,
    ProcurementRequestDetailOut,
    ProcurementRequestListOut,
    ProcurementResubmitIn,
    ProcurementSettingsOut,
    ProcurementSettingsUpdate,
    ProcurementSummaryOut,
    ProcurementUpdateIn,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.services.inventory import procurement as svc

router = APIRouter(prefix="/inventory/procurement", tags=["inventory-procurement"])


# ── Static routes first (must precede /{request_id}) ──────────────────────────


@router.get("/settings", response_model=ProcurementSettingsOut)
async def get_settings_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.get_procurement_settings(db)


@router.put("/settings", response_model=ProcurementSettingsOut)
async def update_settings_route(
    body: ProcurementSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_approval),
):
    return await svc.update_procurement_settings(
        db,
        auto_approve_cap_aed=body.auto_approve_cap_aed,
        receipt_form_url=body.receipt_form_url,
    )


@router.get("/summary", response_model=ProcurementSummaryOut)
async def summary_route(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.get_procurement_summary(db, user_id=current_user.id)


@router.post("/check-eligibility", response_model=ProcurementEligibilityOut)
async def check_eligibility_route(
    body: ProcurementEligibilityIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.evaluate_par_eligibility(
        db,
        request_type=body.request_type,
        target_warehouse_id=body.target_warehouse_id,
        lines=[ln.model_dump() for ln in body.lines],
        exclude_request_id=body.exclude_request_id,
    )


@router.get("/import/template")
async def download_procurement_template_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    data = await svc.generate_procurement_template_xlsx(db)
    return StreamingResponse(
        io.BytesIO(data),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="spacepoint_procurement_list_template.xlsx"'
        },
    )


@router.post("/parse-xlsx", response_model=ProcurementParseXlsxOut)
async def parse_procurement_xlsx_route(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.parse_procurement_xlsx(db, await file.read())


@router.post("/import", response_model=ProcurementImportResultOut)
async def import_procurement_xlsx_route(
    file: UploadFile = File(...),
    title: str = Form(default="Excel Procurement Import"),
    target_warehouse_id: str | None = Form(default=None),
    fulfillment_mode: str = Form(default="team"),
    priority: str = Form(default="medium"),
    justification: str | None = Form(default=None),
    dry_run: bool = Query(default=True),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    parsed_wh: uuid.UUID | None = None
    if target_warehouse_id and target_warehouse_id.strip():
        try:
            parsed_wh = uuid.UUID(target_warehouse_id.strip())
        except ValueError:
            raise HTTPException(422, detail="Invalid target_warehouse_id")

    return await svc.import_procurement_xlsx(
        db,
        await file.read(),
        actor_user_id=current_user.id,
        title=title,
        target_warehouse_id=parsed_wh,
        fulfillment_mode=fulfillment_mode,
        priority=priority,
        justification=justification,
        dry_run=dry_run,
    )


# ── Requests CRUD & Lifecycle Transitions ─────────────────────────────────────


@router.get("/paged", response_model=PaginatedResponse[ProcurementRequestListOut])
async def list_requests_paged_route(
    status_filter: str | None = Query(default=None, alias="status"),
    warehouse_id: uuid.UUID | None = None,
    fulfillment_mode: str | None = None,
    request_type: str | None = None,
    mine: bool = False,
    q: str | None = None,
    label: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    rows = await svc.list_requests(
        db,
        status=status_filter,
        warehouse_id=warehouse_id,
        fulfillment_mode=fulfillment_mode,
        request_type=request_type,
        mine_user_id=current_user.id if mine else None,
        q=q,
    )
    if label and label.strip():
        needle = label.strip().lower()
        rows = [
            r for r in rows
            if any(str(lb).lower() == needle for lb in (r.get("labels") or []))
        ]
    return slice_page(rows, page=page, page_size=page_size)


@router.get("", response_model=list[ProcurementRequestListOut])
async def list_requests_route(
    status_filter: str | None = Query(default=None, alias="status"),
    warehouse_id: uuid.UUID | None = None,
    fulfillment_mode: str | None = None,
    request_type: str | None = None,
    mine: bool = False,
    q: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.list_requests(
        db,
        status=status_filter,
        warehouse_id=warehouse_id,
        fulfillment_mode=fulfillment_mode,
        request_type=request_type,
        mine_user_id=current_user.id if mine else None,
        q=q,
    )


@router.post("", response_model=ProcurementRequestDetailOut, status_code=status.HTTP_201_CREATED)
async def create_request_route(
    body: ProcurementCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.create_request(
        db,
        actor_user_id=current_user.id,
        data=body.model_dump(),
    )


@router.get("/{request_id}", response_model=ProcurementRequestDetailOut)
async def get_request_route(
    request_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.get_request_detail(db, request_id)


@router.patch("/{request_id}", response_model=ProcurementRequestDetailOut)
async def update_request_route(
    request_id: uuid.UUID,
    body: ProcurementUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.update_request(
        db,
        request_id=request_id,
        actor=current_user,
        data=body.model_dump(exclude_unset=True),
    )


@router.patch("/{request_id}/labels", response_model=ProcurementRequestDetailOut)
async def update_request_labels_route(
    request_id: uuid.UUID,
    body: ProcurementLabelsUpdateIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    from datetime import datetime, timezone
    from app.models.inventory.procurement import ProcurementRequest

    req = await db.get(ProcurementRequest, request_id)
    if req is None:
        raise HTTPException(404, detail="Procurement request not found")
    req.labels = list(
        dict.fromkeys(str(l).strip()[:40] for l in (body.labels or []) if str(l).strip())
    )
    req.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await svc.get_request_detail(db, request_id)


@router.post("/{request_id}/approve", response_model=ProcurementRequestDetailOut)
async def approve_request_route(
    request_id: uuid.UUID,
    body: ProcurementDecisionIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_approval),
):
    return await svc.approve_request(
        db,
        request_id=request_id,
        actor=current_user,
        note=body.note if body else None,
    )


@router.post("/{request_id}/reject", response_model=ProcurementRequestDetailOut)
async def reject_request_route(
    request_id: uuid.UUID,
    body: ProcurementDecisionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_approval),
):
    return await svc.reject_request(
        db,
        request_id=request_id,
        actor=current_user,
        note=body.note,
    )


@router.post("/{request_id}/request-clarification", response_model=ProcurementRequestDetailOut)
async def request_clarification_route(
    request_id: uuid.UUID,
    body: ProcurementDecisionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_approval),
):
    return await svc.request_clarification(
        db,
        request_id=request_id,
        actor=current_user,
        note=body.note,
    )


@router.post("/{request_id}/resubmit", response_model=ProcurementRequestDetailOut)
async def resubmit_request_route(
    request_id: uuid.UUID,
    body: ProcurementResubmitIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.resubmit_request(
        db,
        request_id=request_id,
        actor=current_user,
        data=body.model_dump(exclude_unset=True) if body else {},
    )


@router.patch("/{request_id}/processing", response_model=ProcurementRequestDetailOut)
async def update_processing_route(
    request_id: uuid.UUID,
    body: ProcurementProcessingUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.update_processing(
        db,
        request_id=request_id,
        actor=current_user,
        data=body.model_dump(exclude_unset=True),
    )


@router.post("/{request_id}/receipt", response_model=ProcurementRequestDetailOut)
async def upload_receipt_route(
    request_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.upload_receipt(
        db,
        request_id=request_id,
        actor=current_user,
        file_bytes=await file.read(),
        filename=file.filename or "receipt.pdf",
        content_type=file.content_type or "application/pdf",
    )


@router.post("/{request_id}/confirm-receipt-form", response_model=ProcurementRequestDetailOut)
async def confirm_receipt_form_route(
    request_id: uuid.UUID,
    body: ProcurementConfirmReceiptFormIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.confirm_receipt_form(
        db,
        request_id=request_id,
        actor=current_user,
        note=body.note if body else None,
    )


@router.post("/{request_id}/receive", response_model=ProcurementRequestDetailOut)
async def receive_request_route(
    request_id: uuid.UUID,
    body: ProcurementReceiveIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.receive_request(
        db,
        request_id=request_id,
        actor=current_user,
        data=body.model_dump(),
    )


@router.post("/{request_id}/cancel", response_model=ProcurementRequestDetailOut)
async def cancel_request_route(
    request_id: uuid.UUID,
    body: ProcurementDecisionIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.cancel_request(
        db,
        request_id=request_id,
        actor=current_user,
        note=body.note if body else None,
    )


@router.post(
    "/{request_id}/notes",
    response_model=ProcurementRequestDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_note_route(
    request_id: uuid.UUID,
    body: ProcurementNoteCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await svc.add_note(
        db,
        request_id=request_id,
        actor=current_user,
        body=body.body,
    )
