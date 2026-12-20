"""Comments, attachments, read receipts and unread helpers for /dev-tickets."""

from __future__ import annotations

import logging
import uuid

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dev_tickets import (
    MAX_TICKET_ATTACHMENT_BYTES,
    DevTicket,
    DevTicketAttachment,
    DevTicketComment,
    DevTicketRead,
)
from app.models.user import User
from app.schemas.dev_tickets import AttachmentOut, CommentCreate, CommentOut
from app.services import storage
from app.services.dev_tickets.common import (
    ATTACHMENT_LIMIT_BYTES,
    active_user_ids_with_role,
    assignee_ids as fetch_assignee_ids,
    dispatch_event,
    is_admin,
    is_dev_or_admin,
    is_developer,
    is_operations,
    now_utc,
)

ATTACHMENT_BUCKET = "documents"
logger = logging.getLogger(__name__)


def _actor_role(actor: User, ticket: DevTicket) -> str:
    if actor.id == ticket.reporter_user_id:
        return ticket.reporter_role
    roles = set(actor.role_values)
    if "admin" in roles:
        return "admin"
    if "developer" in roles:
        return "developer"
    return actor.role_values[0] if actor.role_values else "applicant"


def _comment_out(c: DevTicketComment) -> CommentOut:
    return CommentOut(
        id=c.id,
        ticket_id=c.ticket_id,
        author_user_id=c.author_user_id,
        author_name=c.author_name,
        author_role=c.author_role,
        is_internal=c.is_internal,
        body=c.body,
        created_at=c.created_at,
        attachments=[],
    )


async def add_comment(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    payload: CommentCreate,
    arq_redis,
) -> CommentOut:
    internal_actor = is_dev_or_admin(actor)
    is_reporter = actor.id == ticket.reporter_user_id
    is_ops_general = is_operations(actor) and ticket.visibility == "general"
    body = payload.body.strip()
    if not body:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Comment cannot be empty")
    if payload.is_internal and not internal_actor:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only developers and admins can post internal comments",
        )
    if not internal_actor and not is_reporter and not is_ops_general:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not allowed to comment")

    now = now_utc()
    comment = DevTicketComment(
        id=uuid.uuid4(),
        ticket_id=ticket.id,
        author_user_id=actor.id,
        author_name=actor.full_name,
        author_role=_actor_role(actor, ticket),
        is_internal=bool(payload.is_internal),
        body=body,
        created_at=now,
    )
    db.add(comment)

    cleared_clarification = False
    if (
        (is_reporter or (is_ops_general and ticket.reporter_role == "operations"))
        and not payload.is_internal
        and ticket.needs_clarification
    ):
        ticket.needs_clarification = False
        cleared_clarification = True

    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(comment)

    preview = body[:280]
    assigned = await fetch_assignee_ids(db, ticket.id)

    if payload.is_internal:
        # Internal note: notify other assigned devs/admins in-app only.
        recipients = [uid for uid in assigned if uid != actor.id]
        if recipients:
            await dispatch_event(
                arq_redis,
                event="internal_comment",
                ticket_id=ticket.id,
                recipient_ids=recipients,
                extra={"actor_name": actor.full_name, "preview": preview},
            )
    elif internal_actor:
        # Public dev/admin comment → notify reporter.
        if ticket.reporter_user_id != actor.id:
            await dispatch_event(
                arq_redis,
                event="public_comment",
                ticket_id=ticket.id,
                recipient_ids=[ticket.reporter_user_id],
                extra={"actor_name": actor.full_name, "preview": preview},
            )
    else:
        # Reporter reply (also clears needs_clarification; allowed when resolved)
        if assigned:
            recipients = [uid for uid in assigned if uid != actor.id]
        else:
            recipients = await active_user_ids_with_role(db, "developer", exclude={actor.id})
        if recipients:
            await dispatch_event(
                arq_redis,
                event="reporter_reply",
                ticket_id=ticket.id,
                recipient_ids=recipients,
                extra={
                    "actor_name": actor.full_name,
                    "preview": preview,
                    "cleared_clarification": cleared_clarification,
                },
            )
    return _comment_out(comment)


def _attachment_out(att: DevTicketAttachment, name: str | None) -> AttachmentOut:
    return AttachmentOut(
        id=att.id,
        ticket_id=att.ticket_id,
        comment_id=att.comment_id,
        file_name=att.file_name,
        content_type=att.content_type,
        size_bytes=int(att.size_bytes),
        uploaded_by_user_id=att.uploaded_by_user_id,
        uploaded_by_name=name,
        label=att.label,
        is_resolution=att.is_resolution,
        created_at=att.created_at,
        download_url=f"/dev-tickets/{att.ticket_id}/attachments/{att.id}/download",
    )


async def add_attachment(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    file: UploadFile,
    comment_id: uuid.UUID | None = None,
    label: str | None = None,
    is_resolution: bool = False,
) -> tuple[AttachmentOut, int]:
    internal_actor = is_dev_or_admin(actor)
    is_reporter = actor.id == ticket.reporter_user_id
    is_ops_general = is_operations(actor) and ticket.visibility == "general"
    if not internal_actor and not is_reporter and not is_ops_general:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not allowed to attach files")
    if is_resolution and not internal_actor:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only developers and admins can attach resolution files",
        )
    if is_resolution and comment_id is not None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Resolution files cannot be attached to a comment",
        )
    if is_resolution and ticket.status not in {"under_dev", "under_review", "resolved"}:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Resolution files can only be attached to in-progress, review, or resolved tickets",
        )

    if comment_id is not None:
        comment = (
            await db.execute(
                select(DevTicketComment).where(
                    DevTicketComment.id == comment_id,
                    DevTicketComment.ticket_id == ticket.id,
                )
            )
        ).scalars().first()
        if comment is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Comment not found")
        if comment.is_internal and not internal_actor:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Comment not found")

    data = await file.read()
    size = len(data)
    if size <= 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="File is empty")

    await db.execute(
        select(DevTicket.id)
        .where(DevTicket.id == ticket.id)
        .with_for_update()
    )
    used = int(
        (
            await db.execute(
                select(func.coalesce(func.sum(DevTicketAttachment.size_bytes), 0)).where(
                    DevTicketAttachment.ticket_id == ticket.id
                )
            )
        ).scalar_one()
    )
    if used + size > MAX_TICKET_ATTACHMENT_BYTES:
        remaining_mb = max(0, (ATTACHMENT_LIMIT_BYTES - used)) / (1024 * 1024)
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Attachment cap exceeded: {remaining_mb:.1f} MB remaining of 100 MB per ticket",
        )

    raw_name = (file.filename or "file").replace("/", "_").replace("\\", "_")[:200]
    ctype = (file.content_type or "application/octet-stream")[:128]
    path = f"dev-tickets/{ticket.id}/{uuid.uuid4().hex}_{raw_name}"
    try:
        await storage.upload_file(ATTACHMENT_BUCKET, path, data, ctype)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, detail=f"Attachment upload failed: {exc}"
        ) from exc

    now = now_utc()
    att = DevTicketAttachment(
        id=uuid.uuid4(),
        ticket_id=ticket.id,
        comment_id=comment_id,
        uploaded_by_user_id=actor.id,
        file_name=raw_name,
        content_type=ctype,
        size_bytes=size,
        bucket=ATTACHMENT_BUCKET,
        path=path,
        label=(label or "").strip()[:100] or None,
        is_resolution=is_resolution,
        created_at=now,
    )
    db.add(att)
    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(att)
    new_used = used + size
    return _attachment_out(att, actor.full_name), new_used


async def update_attachment_label(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    attachment_id: uuid.UUID,
    label: str | None,
) -> None:
    att = (
        await db.execute(
            select(DevTicketAttachment).where(
                DevTicketAttachment.id == attachment_id,
                DevTicketAttachment.ticket_id == ticket.id,
            )
        )
    ).scalars().first()
    if att is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attachment not found")
    if (
        att.uploaded_by_user_id != actor.id
        and not is_admin(actor)
        and not (att.is_resolution and is_dev_or_admin(actor))
    ):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="You can only edit labels on your attachments or resolution files",
        )

    att.label = (label or "").strip()[:100] or None
    ticket.last_activity_at = now_utc()
    ticket.updated_at = ticket.last_activity_at
    await db.commit()


async def delete_attachment(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    attachment_id: uuid.UUID,
) -> None:
    att = (
        await db.execute(
            select(DevTicketAttachment).where(
                DevTicketAttachment.id == attachment_id,
                DevTicketAttachment.ticket_id == ticket.id,
            )
        )
    ).scalars().first()
    if att is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attachment not found")
    if (
        att.uploaded_by_user_id != actor.id
        and not is_admin(actor)
        and not (att.is_resolution and is_dev_or_admin(actor))
    ):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="You can only remove your attachments or resolution files",
        )

    try:
        await storage.delete_file(att.bucket, att.path)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Could not remove dev ticket attachment %s", att.id)
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail="Attachment could not be removed from storage",
        ) from exc

    await db.delete(att)
    now = now_utc()
    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()


async def load_attachment_for_download(
    db: AsyncSession, ticket: DevTicket, attachment_id: uuid.UUID, viewer: User
) -> tuple[DevTicketAttachment, bytes]:
    att = (
        await db.execute(
            select(DevTicketAttachment).where(
                DevTicketAttachment.id == attachment_id,
                DevTicketAttachment.ticket_id == ticket.id,
            )
        )
    ).scalars().first()
    if att is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attachment not found")
    if att.comment_id is not None and not is_dev_or_admin(viewer):
        comment = (
            await db.execute(
                select(DevTicketComment).where(DevTicketComment.id == att.comment_id)
            )
        ).scalars().first()
        if comment is not None and comment.is_internal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Attachment not found")
    try:
        data = await storage.download_file(att.bucket, att.path)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, detail=f"Attachment file unavailable: {exc}"
        ) from exc
    return att, data


async def mark_ticket_read(
    db: AsyncSession, ticket: DevTicket, viewer: User
) -> DevTicketRead:
    row = (
        await db.execute(
            select(DevTicketRead).where(
                DevTicketRead.ticket_id == ticket.id,
                DevTicketRead.user_id == viewer.id,
            )
        )
    ).scalars().first()
    now = now_utc()
    if row is None:
        row = DevTicketRead(ticket_id=ticket.id, user_id=viewer.id, last_read_at=now)
        db.add(row)
    else:
        row.last_read_at = now
    await db.commit()
    await db.refresh(row)
    return row


async def get_my_read(
    db: AsyncSession, ticket: DevTicket, viewer: User
) -> DevTicketRead | None:
    return (
        await db.execute(
            select(DevTicketRead).where(
                DevTicketRead.ticket_id == ticket.id,
                DevTicketRead.user_id == viewer.id,
            )
        )
    ).scalars().first()
