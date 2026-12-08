"""Support Tickets & RMA Ledger routes (/inventory/tickets)."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_storekeeper
from app.db.session import get_db
from app.models.inventory.support_ticket import SupportTicket
from app.models.user import User
from app.schemas.inventory.support_tickets import (
    SupportTicketCreate,
    SupportTicketDetailOut,
    SupportTicketMessageCreate,
    SupportTicketOut,
    SupportTicketRmaIn,
    SupportTicketUpdate,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.services.inventory import support_tickets as svc

router = APIRouter(prefix="/inventory/tickets", tags=["inventory-support-tickets"])


async def _get_ticket_or_404(db: AsyncSession, ticket_id: uuid.UUID) -> SupportTicket:
    row = await db.get(SupportTicket, ticket_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Support ticket not found")
    return row


@router.get("/paged", response_model=PaginatedResponse[SupportTicketOut])
async def list_tickets_paged_route(
    status_filter: str | None = Query(default=None, alias="status"),
    priority: str | None = Query(default=None),
    q: str | None = Query(default=None),
    label: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    rows = await svc.list_tickets(db, status=status_filter, priority=priority, q=q)
    if label and label.strip():
        needle = label.strip().lower()
        rows = [
            r for r in rows
            if any(str(lb).lower() == needle for lb in (r.get("labels") or []))
        ]
    return slice_page(rows, page=page, page_size=page_size)


@router.get("", response_model=list[SupportTicketOut])
async def list_tickets_route(
    status_filter: str | None = Query(default=None, alias="status"),
    priority: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.list_tickets(db, status=status_filter, priority=priority, q=q)


@router.post("", response_model=SupportTicketDetailOut, status_code=status.HTTP_201_CREATED)
async def create_ticket_route(
    body: SupportTicketCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    tkt = await svc.create_ticket(
        db, data=body.model_dump(), author_type="staff", author_user=current_user
    )
    return await svc.serialize_ticket_detail(db, tkt)


@router.get("/{ticket_id}", response_model=SupportTicketDetailOut)
async def get_ticket_route(
    ticket_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    tkt = await _get_ticket_or_404(db, ticket_id)
    return await svc.serialize_ticket_detail(db, tkt)


@router.patch("/{ticket_id}", response_model=SupportTicketDetailOut)
async def update_ticket_route(
    ticket_id: uuid.UUID,
    body: SupportTicketUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    tkt = await _get_ticket_or_404(db, ticket_id)
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        if k == "labels" and v is not None:
            tkt.labels = list(
                dict.fromkeys(str(l).strip()[:40] for l in v if str(l).strip())
            )
        elif v is not None:
            setattr(tkt, k, v)
    if data.get("status") in ("resolved", "closed") and tkt.resolved_at is None:
        tkt.resolved_at = datetime.now(timezone.utc)
    elif data.get("status") and data["status"] not in ("resolved", "closed"):
        tkt.resolved_at = None
    tkt.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(tkt)
    return await svc.serialize_ticket_detail(db, tkt)


@router.delete("/{ticket_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_ticket_route(
    ticket_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    tkt = await _get_ticket_or_404(db, ticket_id)
    await db.delete(tkt)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{ticket_id}/messages", response_model=SupportTicketDetailOut, status_code=status.HTTP_201_CREATED)
async def post_ticket_message_route(
    ticket_id: uuid.UUID,
    body: SupportTicketMessageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    tkt = await _get_ticket_or_404(db, ticket_id)
    updated = await svc.add_ticket_message(
        db,
        ticket=tkt,
        body=body.body,
        author_type="staff",
        author_name=current_user.full_name,
        author_user_id=current_user.id,
        is_internal_note=body.is_internal_note,
    )
    return await svc.serialize_ticket_detail(db, updated)


@router.post("/{ticket_id}/attachments", response_model=SupportTicketDetailOut, status_code=status.HTTP_201_CREATED)
async def upload_ticket_attachment_route(
    ticket_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    tkt = await _get_ticket_or_404(db, ticket_id)
    updated = await svc.upload_ticket_attachment(
        db,
        ticket=tkt,
        filename=file.filename or "attachment",
        data=await file.read(),
        content_type=file.content_type,
        uploaded_by_type="staff",
    )
    return await svc.serialize_ticket_detail(db, updated)


@router.post("/{ticket_id}/rma", response_model=SupportTicketDetailOut)
async def process_ticket_rma_route(
    ticket_id: uuid.UUID,
    body: SupportTicketRmaIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    tkt = await _get_ticket_or_404(db, ticket_id)
    updated = await svc.process_ticket_rma(db, ticket=tkt, body=body, actor=current_user)
    return await svc.serialize_ticket_detail(db, updated)
