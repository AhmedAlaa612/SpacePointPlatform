"""Technical ticketing routes (/dev-tickets).

Static routes are registered before /{ticket_id} so `/board`, `/pulse`, etc.
never hit the UUID path converter.
"""

from __future__ import annotations

import re
import uuid
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import (
    get_current_active_user,
    require_admin,
    require_developer,
)
from app.db.session import get_db
from app.models.dev_tickets import DevStickyNote, MAX_STICKY_NOTES
from app.models.user import User
from app.schemas.dev_tickets import (
    AdminTrackerOut,
    AttachmentLabelUpdateIn,
    BoardOut,
    ClarificationRequestIn,
    CommentCreate,
    CommentOut,
    DevTicketCreate,
    DevTicketUpdate,
    DevTicketWorkflowIn,
    PickerUserOut,
    PulseOut,
    QueueReorderIn,
    ReadReceiptsOut,
    ReviewDecisionIn,
    StickyNoteCreate,
    StickyNoteOut,
    StickyNoteUpdate,
    TicketCardOut,
    TicketDetailOut,
    TimeEntryReplaceIn,
    UnreadSummaryOut,
    UploadResultOut,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, PaginatedResponse
from app.services.dev_tickets import engagement as engagement_svc
from app.services.dev_tickets import queries as queries_svc
from app.services.dev_tickets import tickets as tickets_svc
from app.services.dev_tickets.common import (
    ATTACHMENT_LIMIT_BYTES,
    get_visible_ticket,
)
from app.workers.settings import get_arq_redis

router = APIRouter(prefix="/dev-tickets", tags=["dev-tickets"])


# ── Reporter / shared routes ─────────────────────────────────────────────────


@router.post("", response_model=TicketDetailOut, status_code=status.HTTP_201_CREATED)
async def create_ticket_route(
    payload: DevTicketCreate,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await tickets_svc.create_ticket(db, current, payload, arq_redis)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.get("/mine", response_model=list[TicketCardOut])
async def my_tickets_route(
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None, alias="q"),
    scope: Literal["mine", "general"] = Query(default="mine"),
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.mine_all(
        db, current, status_filter=status_filter, search=search, scope=scope
    )


@router.get("/unread-summary", response_model=UnreadSummaryOut)
async def unread_summary_route(
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.unread_summary(db, current)


# ── Board / list / aggregates (developer + admin) ────────────────────────────


@router.get("/board", response_model=BoardOut)
async def board_route(
    scope: str = Query(default="all"),
    developer_id: uuid.UUID | None = Query(default=None),
    ticket_type: str | None = Query(default=None, alias="type"),
    status_filter: str | None = Query(default=None, alias="status"),
    label: str | None = Query(default=None),
    search: str | None = Query(default=None, alias="q"),
    column_limit: int = Query(default=20, ge=1, le=100),
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.board(
        db,
        current,
        scope=scope,
        developer_id=developer_id,
        ticket_type=ticket_type,
        status_filter=status_filter,
        label=label,
        search=search,
        column_limit=column_limit,
    )


@router.get("/paged", response_model=PaginatedResponse[TicketCardOut])
async def list_paged_route(
    scope: str = Query(default="all"),
    developer_id: uuid.UUID | None = Query(default=None),
    ticket_type: str | None = Query(default=None, alias="type"),
    status_filter: str | None = Query(default=None, alias="status"),
    exclude_status: str | None = Query(default=None),
    label: str | None = Query(default=None),
    search: str | None = Query(default=None, alias="q"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=100),
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.list_paged(
        db,
        current,
        scope=scope,
        developer_id=developer_id,
        ticket_type=ticket_type,
        status_filter=status_filter,
        exclude_status=exclude_status,
        label=label,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.get("/pulse", response_model=PulseOut)
async def pulse_route(
    developer_id: uuid.UUID | None = Query(default=None),
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.pulse(db, developer_id=developer_id)


@router.get("/admin-tracker", response_model=AdminTrackerOut)
async def admin_tracker_route(
    limit: int = Query(default=20, ge=1, le=100),
    current: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.admin_tracker(db, current, limit=limit)


@router.get("/developers", response_model=list[PickerUserOut])
async def developers_route(
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.list_picker_users(db, "developer")


@router.get("/reviewers", response_model=list[PickerUserOut])
async def reviewers_route(
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.list_reviewer_users(db)


@router.get("/time-categories", response_model=list[str])
async def time_categories_route(
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.list_time_categories(db)


@router.get("/labels", response_model=list[str])
async def labels_route(
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await queries_svc.list_ticket_labels(db)


# ── Shared Dev Backlog sticky notes ──────────────────────────────────────────


@router.get("/sticky-notes", response_model=list[StickyNoteOut])
async def list_sticky_notes_route(
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(DevStickyNote).order_by(
                DevStickyNote.sort_order.asc(),
                DevStickyNote.created_at.asc(),
            )
        )
    ).scalars().all()
    return rows


@router.post(
    "/sticky-notes",
    response_model=StickyNoteOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_sticky_note_route(
    payload: StickyNoteCreate,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    count, max_order = (
        await db.execute(
            select(func.count(DevStickyNote.id), func.coalesce(func.max(DevStickyNote.sort_order), -1))
        )
    ).one()
    if count >= MAX_STICKY_NOTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"You can keep up to {MAX_STICKY_NOTES} sticky notes on the dashboard.",
        )
    note = DevStickyNote(
        body=payload.body,
        color=payload.color,
        sort_order=int(max_order) + 1,
        created_by_user_id=current.id,
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return note


@router.patch("/sticky-notes/{note_id}", response_model=StickyNoteOut)
async def update_sticky_note_route(
    note_id: uuid.UUID,
    payload: StickyNoteUpdate,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    note = await db.get(DevStickyNote, note_id)
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sticky note not found")
    if payload.body is not None:
        note.body = payload.body
    if payload.color is not None:
        note.color = payload.color
    await db.commit()
    await db.refresh(note)
    return note


@router.delete("/sticky-notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_sticky_note_route(
    note_id: uuid.UUID,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    note = await db.get(DevStickyNote, note_id)
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sticky note not found")
    await db.delete(note)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/queue/reorder")
async def reorder_queue_route(
    payload: QueueReorderIn,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    await tickets_svc.reorder_queue(db, current, payload.ticket_ids)
    return {"ok": True}


# ── Per-ticket routes ────────────────────────────────────────────────────────


@router.get("/{ticket_id}", response_model=TicketDetailOut)
async def get_ticket_route(
    ticket_id: uuid.UUID,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.patch("/{ticket_id}", response_model=TicketDetailOut)
async def update_ticket_route(
    ticket_id: uuid.UUID,
    payload: DevTicketUpdate,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await tickets_svc.update_ticket(db, ticket, current, payload, arq_redis)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.post("/{ticket_id}/workflow", response_model=TicketDetailOut)
async def ticket_workflow_route(
    ticket_id: uuid.UUID,
    payload: DevTicketWorkflowIn,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await tickets_svc.apply_workflow_action(db, ticket, current, payload, arq_redis)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.delete("/{ticket_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_ticket_route(
    ticket_id: uuid.UUID,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await tickets_svc.delete_ticket(db, ticket, current)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{ticket_id}/request-review", response_model=TicketDetailOut)
async def request_review_route(
    ticket_id: uuid.UUID,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await tickets_svc.request_review(db, ticket, current, arq_redis)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.post(
    "/{ticket_id}/clarification",
    response_model=CommentOut,
    status_code=status.HTTP_201_CREATED,
)
async def request_clarification_route(
    ticket_id: uuid.UUID,
    payload: ClarificationRequestIn,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    return await tickets_svc.request_clarification(
        db, ticket, current, payload, arq_redis
    )


@router.post("/{ticket_id}/review", response_model=TicketDetailOut)
async def review_ticket_route(
    ticket_id: uuid.UUID,
    payload: ReviewDecisionIn,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await tickets_svc.review_ticket(db, ticket, current, payload, arq_redis)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.put("/{ticket_id}/time-entries", response_model=TicketDetailOut)
async def replace_time_entries_route(
    ticket_id: uuid.UUID,
    payload: TimeEntryReplaceIn,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await tickets_svc.replace_time_entries(db, ticket, current, payload.entries)
    return await tickets_svc.serialize_detail(db, ticket, current)


@router.get("/{ticket_id}/reads", response_model=ReadReceiptsOut)
async def read_receipts_route(
    ticket_id: uuid.UUID,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    return await queries_svc.list_reads(db, ticket)


@router.post("/{ticket_id}/read")
async def mark_read_route(
    ticket_id: uuid.UUID,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    row = await engagement_svc.mark_ticket_read(db, ticket, current)
    return {
        "ticket_id": str(ticket.id),
        "user_id": str(current.id),
        "last_read_at": row.last_read_at.isoformat(),
    }


@router.get("/{ticket_id}/read")
async def my_read_route(
    ticket_id: uuid.UUID,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    row = await engagement_svc.get_my_read(db, ticket, current)
    return {
        "ticket_id": str(ticket.id),
        "user_id": str(current.id),
        "last_read_at": row.last_read_at.isoformat() if row else None,
    }


@router.post("/{ticket_id}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
async def add_comment_route(
    ticket_id: uuid.UUID,
    payload: CommentCreate,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    arq_redis=Depends(get_arq_redis),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    return await engagement_svc.add_comment(db, ticket, current, payload, arq_redis)


@router.post(
    "/{ticket_id}/attachments",
    response_model=UploadResultOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_attachment_route(
    ticket_id: uuid.UUID,
    file: UploadFile = File(...),
    comment_id: uuid.UUID | None = Form(default=None),
    label: str | None = Form(default=None),
    is_resolution: bool = Form(default=False),
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    attachment, used = await engagement_svc.add_attachment(
        db,
        ticket,
        current,
        file,
        comment_id=comment_id,
        label=label,
        is_resolution=is_resolution,
    )
    return UploadResultOut(
        attachment=attachment,
        attachment_used_bytes=used,
        attachment_limit_bytes=ATTACHMENT_LIMIT_BYTES,
    )


@router.patch(
    "/{ticket_id}/attachments/{attachment_id}/label",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def update_attachment_label_route(
    ticket_id: uuid.UUID,
    attachment_id: uuid.UUID,
    payload: AttachmentLabelUpdateIn,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await engagement_svc.update_attachment_label(
        db, ticket, current, attachment_id, payload.label
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{ticket_id}/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_attachment_route(
    ticket_id: uuid.UUID,
    attachment_id: uuid.UUID,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    await engagement_svc.delete_attachment(db, ticket, current, attachment_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{ticket_id}/attachments/{attachment_id}/download")
async def download_attachment_route(
    ticket_id: uuid.UUID,
    attachment_id: uuid.UUID,
    inline: bool = Query(default=False),
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    ticket = await get_visible_ticket(db, ticket_id, current)
    att, data = await engagement_svc.load_attachment_for_download(
        db, ticket, attachment_id, current
    )
    ascii_name = re.sub(r"[^A-Za-z0-9._ -]", "_", att.file_name) or "attachment"
    quoted = quote(att.file_name, safe="")
    ctype = (att.content_type or "").lower()
    can_inline = inline and (
        ctype.startswith("image/")
        or ctype.startswith("video/")
        or ctype == "application/pdf"
    )
    disposition = "inline" if can_inline else "attachment"
    headers = {
        "Content-Disposition": (
            f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{quoted}"
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    return Response(content=data, media_type=att.content_type, headers=headers)
