"""Technical ticket serialization + write commands (create / update / review / reorder)."""

from __future__ import annotations

import logging
import uuid
from collections import defaultdict

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dev_tickets import (
    DevTicket,
    DevTicketAssignee,
    DevTicketAttachment,
    DevTicketComment,
    DevTicketRead,
    DevTicketTimeEntry,
)
from app.models.portal_docs import DevTicketDocLink, PortalDocsArticle
from app.models.user import User
from app.schemas.dev_tickets import (
    ArticleBrief,
    AssigneeOut,
    AttachmentOut,
    ClarificationRequestIn,
    CommentOut,
    DevTicketCreate,
    DevTicketUpdate,
    DevTicketWorkflowIn,
    ReadReceiptOut,
    ReviewDecisionIn,
    TicketCardOut,
    TicketDetailOut,
    TicketLinkOut,
    TimeEntryIn,
    TimeEntryOut,
)
from app.services import storage
from app.services.dev_tickets.common import (
    ATTACHMENT_LIMIT_BYTES,
    active_user_ids_with_role,
    assignee_ids as fetch_assignee_ids,
    can_delete_ticket,
    can_edit_ticket,
    can_request_type,
    can_review_ticket,
    dispatch_event,
    is_admin,
    is_dev_or_admin,
    is_developer,
    is_operations,
    is_reviewer_role,
    linked_article_titles,
    next_queue_position,
    next_ticket_number,
    normalize_labels,
    normalize_ticket_links,
    now_utc,
    resolve_reporter_role,
    validate_internal_users,
)

logger = logging.getLogger(__name__)


# ── Batch hydration (zero N+1: all lookups keyed by the page's ticket ids) ───


async def hydrate_cards(
    db: AsyncSession,
    tickets: list[DevTicket],
    viewer: User,
    *,
    include_internal: bool,
) -> list[TicketCardOut]:
    if not tickets:
        return []
    ids = [t.id for t in tickets]
    viewer_id = viewer.id

    # Reporter display names
    reporter_ids = list({t.reporter_user_id for t in tickets})
    reporter_names = dict(
        (
            await db.execute(
                select(User.id, User.full_name).where(User.id.in_(reporter_ids))
            )
        ).all()
    )

    # Assignees (with full names)
    assignee_map: dict[uuid.UUID, list[AssigneeOut]] = defaultdict(list)
    a_rows = (
        await db.execute(
            select(
                DevTicketAssignee.ticket_id,
                DevTicketAssignee.user_id,
                DevTicketAssignee.assigned_at,
                User.full_name,
            )
            .join(User, User.id == DevTicketAssignee.user_id)
            .where(DevTicketAssignee.ticket_id.in_(ids))
            .order_by(DevTicketAssignee.assigned_at.asc())
        )
    ).all()
    for tid, uid, assigned_at, full_name in a_rows:
        assignee_map[tid].append(
            AssigneeOut(user_id=uid, full_name=full_name, assigned_at=assigned_at)
        )

    # Comment counts
    cc_q = select(DevTicketComment.ticket_id, func.count(DevTicketComment.id)).where(
        DevTicketComment.ticket_id.in_(ids)
    )
    if not include_internal:
        cc_q = cc_q.where(DevTicketComment.is_internal.is_(False))
    comment_counts = dict((await db.execute(cc_q.group_by(DevTicketComment.ticket_id))).all())

    # Attachment counts + total bytes
    att_q = select(
        DevTicketAttachment.ticket_id,
        func.count(DevTicketAttachment.id),
        func.coalesce(func.sum(DevTicketAttachment.size_bytes), 0),
    ).where(DevTicketAttachment.ticket_id.in_(ids))
    if not include_internal:
        att_q = att_q.outerjoin(
            DevTicketComment, DevTicketComment.id == DevTicketAttachment.comment_id
        ).where(
            or_(
                DevTicketAttachment.comment_id.is_(None),
                DevTicketComment.is_internal.is_(False),
            )
        )
    att_rows = (
        await db.execute(
            att_q.group_by(DevTicketAttachment.ticket_id)
        )
    ).all()
    att_counts = {tid: int(cnt) for tid, cnt, _ in att_rows}
    att_bytes = {tid: int(total) for tid, _, total in att_rows}

    # Linked Wiki docs
    article_map: dict[uuid.UUID, list[ArticleBrief]] = defaultdict(list)
    la_q = (
        select(
            DevTicketDocLink.ticket_id,
            PortalDocsArticle.id,
            PortalDocsArticle.title,
            PortalDocsArticle.slug,
            PortalDocsArticle.status,
        )
        .join(PortalDocsArticle, PortalDocsArticle.id == DevTicketDocLink.article_id)
        .where(DevTicketDocLink.ticket_id.in_(ids))
        .order_by(PortalDocsArticle.title.asc())
    )
    if not include_internal:
        la_q = la_q.where(PortalDocsArticle.status == "published")
    for tid, aid, title, slug, astatus in (await db.execute(la_q)).all():
        article_map[tid].append(
            ArticleBrief(id=aid, title=title, slug=slug, status=astatus)
        )

    # Unread comment counts for the viewer (comments by others newer than last_read_at)
    last_read_map = dict(
        (
            await db.execute(
                select(DevTicketRead.ticket_id, DevTicketRead.last_read_at).where(
                    DevTicketRead.user_id == viewer_id, DevTicketRead.ticket_id.in_(ids)
                )
            )
        ).all()
    )
    unread_q = select(DevTicketComment.ticket_id, DevTicketComment.created_at).where(
        DevTicketComment.ticket_id.in_(ids),
        or_(
            DevTicketComment.author_user_id.is_(None),
            DevTicketComment.author_user_id != viewer_id,
        ),
    )
    if not include_internal:
        unread_q = unread_q.where(DevTicketComment.is_internal.is_(False))
    unread_map: dict[uuid.UUID, int] = defaultdict(int)
    for tid, created_at in (await db.execute(unread_q)).all():
        since = last_read_map.get(tid)
        if since is None or created_at > since:
            unread_map[tid] += 1

    cards: list[TicketCardOut] = []
    for t in tickets:
        cards.append(
            TicketCardOut(
                id=t.id,
                ticket_number=t.ticket_number,
                type=t.type,
                status=t.status,
                priority=t.priority,
                visibility=t.visibility,
                title=t.title,
                labels=list(t.labels or []),
                queue_position=t.queue_position,
                needed_by_date=t.needed_by_date,
                expected_date=t.expected_date,
                needs_clarification=t.needs_clarification,
                review_state=t.review_state,
                reporter_user_id=t.reporter_user_id,
                reporter_name=reporter_names.get(t.reporter_user_id, "Unknown"),
                reporter_role=t.reporter_role,
                created_at=t.created_at,
                last_activity_at=t.last_activity_at,
                resolved_at=t.resolved_at,
                assignees=assignee_map.get(t.id, []),
                comment_count=comment_counts.get(t.id, 0),
                attachment_count=att_counts.get(t.id, 0),
                link_count=len(t.links or []),
                doc_link_count=len(article_map.get(t.id, [])),
                unread_comment_count=unread_map.get(t.id, 0),
                linked_articles=article_map.get(t.id, []),
                attachment_used_bytes=att_bytes.get(t.id, 0),
            )
        )
    return cards


def _attachment_out(att: DevTicketAttachment, uploader_name: str | None) -> AttachmentOut:
    return AttachmentOut(
        id=att.id,
        ticket_id=att.ticket_id,
        comment_id=att.comment_id,
        file_name=att.file_name,
        content_type=att.content_type,
        size_bytes=int(att.size_bytes),
        uploaded_by_user_id=att.uploaded_by_user_id,
        uploaded_by_name=uploader_name,
        label=att.label,
        is_resolution=att.is_resolution,
        created_at=att.created_at,
        download_url=f"/dev-tickets/{att.ticket_id}/attachments/{att.id}/download",
    )


async def serialize_detail(
    db: AsyncSession, ticket: DevTicket, viewer: User
) -> TicketDetailOut:
    include_internal = is_dev_or_admin(viewer)
    card = (
        await hydrate_cards(
            db, [ticket], viewer, include_internal=include_internal
        )
    )[0]

    comment_rows = (
        await db.execute(
            select(DevTicketComment)
            .where(DevTicketComment.ticket_id == ticket.id)
            .order_by(DevTicketComment.created_at.asc())
        )
    ).scalars().all()
    hidden_comment_ids = {
        c.id for c in comment_rows if c.is_internal and not include_internal
    }
    visible_comments = [
        c for c in comment_rows if include_internal or not c.is_internal
    ]

    att_rows = (
        await db.execute(
            select(DevTicketAttachment)
            .where(DevTicketAttachment.ticket_id == ticket.id)
            .order_by(DevTicketAttachment.created_at.asc())
        )
    ).scalars().all()
    visible_attachments = [
        a
        for a in att_rows
        if include_internal or a.comment_id is None or a.comment_id not in hidden_comment_ids
    ]

    user_ids = {a.uploaded_by_user_id for a in visible_attachments if a.uploaded_by_user_id}
    if ticket.reviewed_by_user_id:
        user_ids.add(ticket.reviewed_by_user_id)
    if ticket.reviewer_user_id:
        user_ids.add(ticket.reviewer_user_id)
    if ticket.resolved_by_user_id:
        user_ids.add(ticket.resolved_by_user_id)
    names = dict(
        (
            await db.execute(
                select(User.id, User.full_name).where(User.id.in_(list(user_ids)))
            )
        ).all()
    ) if user_ids else {}

    att_by_comment: dict[uuid.UUID, list[AttachmentOut]] = defaultdict(list)
    flat_attachments: list[AttachmentOut] = []
    for a in visible_attachments:
        out = _attachment_out(a, names.get(a.uploaded_by_user_id) if a.uploaded_by_user_id else None)
        flat_attachments.append(out)
        if a.comment_id is not None:
            att_by_comment[a.comment_id].append(out)

    comment_by_id = {c.id: c for c in visible_comments}
    comments = [
        CommentOut(
            id=c.id,
            ticket_id=c.ticket_id,
            author_user_id=c.author_user_id,
            author_name=c.author_name,
            author_role=c.author_role,
            is_internal=c.is_internal,
            parent_comment_id=c.parent_comment_id,
            parent_author_name=(
                comment_by_id[c.parent_comment_id].author_name
                if c.parent_comment_id in comment_by_id
                else None
            ),
            parent_body_preview=(
                (comment_by_id[c.parent_comment_id].body or "")
                .strip()
                .replace("\n", " ")[:120]
                if c.parent_comment_id in comment_by_id
                else None
            ),
            body=c.body,
            created_at=c.created_at,
            attachments=att_by_comment.get(c.id, []),
        )
        for c in visible_comments
    ]

    reads: list[ReadReceiptOut] = []
    if include_internal:
        read_rows = (
            await db.execute(
                select(DevTicketRead.user_id, User.full_name, DevTicketRead.last_read_at)
                .join(User, User.id == DevTicketRead.user_id)
                .where(DevTicketRead.ticket_id == ticket.id)
                .order_by(DevTicketRead.last_read_at.desc())
            )
        ).all()
        reads = [
            ReadReceiptOut(user_id=uid, full_name=full_name, last_read_at=ts)
            for uid, full_name, ts in read_rows
        ]

    time_entries: list[TimeEntryOut] = []
    total_logged_minutes = 0
    if include_internal:
        te_rows = (
            await db.execute(
                select(DevTicketTimeEntry)
                .where(DevTicketTimeEntry.ticket_id == ticket.id)
                .order_by(DevTicketTimeEntry.created_at.asc())
            )
        ).scalars().all()
        time_entries = [
            TimeEntryOut(
                id=r.id,
                category_label=r.category_label,
                minutes=int(r.minutes),
                logged_by_user_id=r.logged_by_user_id,
                updated_at=r.updated_at,
            )
            for r in te_rows
        ]
        total_logged_minutes = sum(te.minutes for te in time_entries)

    can_see_review_note = (
        include_internal
        or (ticket.reviewer_user_id is not None and ticket.reviewer_user_id == viewer.id)
        or (is_operations(viewer) and ticket.visibility == "general")
    )

    links_out: list[TicketLinkOut] = []
    for raw_link in ticket.links or []:
        if not isinstance(raw_link, dict) or not raw_link.get("url"):
            continue
        raw_added_by = raw_link.get("added_by_user_id")
        try:
            added_by_uuid = uuid.UUID(str(raw_added_by)) if raw_added_by else None
        except ValueError:
            added_by_uuid = None
        links_out.append(
            TicketLinkOut(
                id=str(raw_link.get("id") or uuid.uuid4()),
                url=str(raw_link["url"]),
                label=raw_link.get("label"),
                is_review=bool(raw_link.get("is_review", False)),
                added_by_user_id=added_by_uuid,
                added_by_name=raw_link.get("added_by_name"),
                created_at=raw_link.get("created_at"),
            )
        )

    used_bytes = sum(int(a.size_bytes) for a in visible_attachments)
    card_data = card.model_dump()
    card_data["attachment_used_bytes"] = used_bytes

    return TicketDetailOut(
        **card_data,
        department=ticket.department,
        description=ticket.description,
        delegated_from_ticket_id=ticket.delegated_from_ticket_id,
        review_feedback=ticket.review_feedback,
        reviewer_user_id=ticket.reviewer_user_id,
        reviewer_name=names.get(ticket.reviewer_user_id) if ticket.reviewer_user_id else None,
        review_request_note=ticket.review_request_note if can_see_review_note else None,
        reviewed_by_user_id=ticket.reviewed_by_user_id,
        reviewed_by_name=names.get(ticket.reviewed_by_user_id) if ticket.reviewed_by_user_id else None,
        reviewed_at=ticket.reviewed_at,
        resolved_by_user_id=ticket.resolved_by_user_id,
        resolved_by_name=names.get(ticket.resolved_by_user_id) if ticket.resolved_by_user_id else None,
        resolution_message=ticket.resolution_message,
        context_meta=ticket.context_meta,
        updated_at=ticket.updated_at,
        comments=comments,
        attachments=flat_attachments,
        links=links_out,
        reads=reads,
        time_entries=time_entries,
        total_logged_minutes=total_logged_minutes,
        attachment_limit_bytes=ATTACHMENT_LIMIT_BYTES,
        can_manage=include_internal,
        can_comment_internal=include_internal,
        can_review=can_review_ticket(viewer, ticket) and ticket.status == "under_review",
        can_edit=can_edit_ticket(viewer, ticket),
        can_delete=can_delete_ticket(viewer, ticket),
    )


# ── Create ───────────────────────────────────────────────────────────────────


async def create_ticket(
    db: AsyncSession,
    actor: User,
    payload: DevTicketCreate,
    arq_redis,
) -> DevTicket:
    if not can_request_type(actor, payload.type):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail=f"Your role cannot submit a {payload.type} ticket",
        )

    reporter_role = resolve_reporter_role(actor, payload.reporter_role)
    internal_actor = is_dev_or_admin(actor)

    if payload.visibility == "private" and not internal_actor:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only developers and admins can create private tickets",
        )

    if payload.labels is not None and not internal_actor:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Only developers and admins can set labels"
        )

    requested_assignees = list(dict.fromkeys(payload.assignee_ids or []))
    if requested_assignees and not internal_actor:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Only developers and admins can assign tickets"
        )
    if requested_assignees:
        requested_assignees = await validate_internal_users(db, requested_assignees)

    if payload.visibility == "private" and not requested_assignees:
        if is_admin(actor):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Select at least one developer for a private ticket",
            )
        # A developer's private ticket is always self-assigned so they keep access.
        requested_assignees = [actor.id]

    now = now_utc()
    ticket = DevTicket(
        ticket_number=await next_ticket_number(db),
        department="tech",
        type=payload.type,
        status="submitted",
        priority=payload.priority,
        visibility=payload.visibility,
        title=payload.title.strip(),
        description=payload.description.strip(),
        labels=normalize_labels(payload.labels) if payload.labels is not None else [],
        links=(
            normalize_ticket_links(
                payload.links,
                actor_id=actor.id,
                actor_name=actor.full_name,
                allow_review_flag=internal_actor,
            )
            if payload.links is not None
            else []
        ),
        queue_position=None,
        needed_by_date=payload.needed_by_date,
        expected_date=None,
        needs_clarification=False,
        reporter_user_id=actor.id,
        reporter_role=reporter_role,
        context_meta=payload.context_meta,
        last_activity_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(ticket)
    await db.flush()

    for uid in requested_assignees:
        db.add(
            DevTicketAssignee(
                ticket_id=ticket.id,
                user_id=uid,
                assigned_by_user_id=actor.id,
                assigned_at=now,
            )
        )

    await db.commit()
    await db.refresh(ticket)

    assigned_set = set(requested_assignees)
    if ticket.visibility == "general":
        recipients = await active_user_ids_with_role(
            db, "developer", exclude={actor.id} | assigned_set
        )
        await dispatch_event(
            arq_redis,
            event="new_ticket",
            ticket_id=ticket.id,
            recipient_ids=recipients,
            extra={"actor_name": actor.full_name},
        )
    assigned_recipients = [uid for uid in requested_assignees if uid != actor.id]
    if assigned_recipients:
        await dispatch_event(
            arq_redis,
            event="assigned",
            ticket_id=ticket.id,
            recipient_ids=assigned_recipients,
            extra={"actor_name": actor.full_name},
        )
    return ticket


# ── Update (PATCH) ───────────────────────────────────────────────────────────


async def _sync_linked_articles(
    db: AsyncSession,
    ticket: DevTicket,
    article_ids: list[uuid.UUID],
    actor: User,
) -> None:
    wanted = list(dict.fromkeys(article_ids))
    if wanted:
        valid = set(
            (
                await db.execute(
                    select(PortalDocsArticle.id).where(PortalDocsArticle.id.in_(wanted))
                )
            ).scalars().all()
        )
        if len(valid) != len(wanted):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Unknown article id in linked_article_ids",
            )
    existing_rows = (
        await db.execute(
            select(DevTicketDocLink).where(DevTicketDocLink.ticket_id == ticket.id)
        )
    ).scalars().all()
    existing = {r.article_id for r in existing_rows}
    wanted_set = set(wanted)
    for row in existing_rows:
        if row.article_id not in wanted_set:
            await db.delete(row)
    now = now_utc()
    for aid in wanted:
        if aid not in existing:
            db.add(
                DevTicketDocLink(
                    ticket_id=ticket.id,
                    article_id=aid,
                    linked_by_user_id=actor.id,
                    linked_at=now,
                )
            )


async def update_ticket(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    payload: DevTicketUpdate,
    arq_redis,
) -> DevTicket:
    values = payload.model_dump(exclude_unset=True)
    if not can_edit_ticket(actor, ticket):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only the reporter, developers, or admins can edit this ticket",
        )
    if not is_dev_or_admin(actor):
        restricted_fields = set(values) - {"title", "description", "needed_by_date", "links"}
        if restricted_fields:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail="Reporters may only edit the title, description, needed-by date, and links",
            )
    if "visibility" in values and not is_admin(actor):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only admins can change ticket visibility",
        )

    notifications: list[tuple[str, list[uuid.UUID], dict]] = []
    now = now_utc()

    if "title" in values and values["title"] is not None:
        cleaned = values["title"].strip()
        if len(cleaned) < 3:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Title is too short")
        ticket.title = cleaned
    if "description" in values and values["description"] is not None:
        cleaned = values["description"].strip()
        if not cleaned:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Description cannot be empty")
        ticket.description = cleaned
    if "resolution_message" in values:
        if not is_dev_or_admin(actor):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail="Only developers and admins can edit the resolution",
            )
        if ticket.status != "resolved":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Only resolved tickets have an editable resolution",
            )
        requested_status = values.get("status")
        if requested_status is not None and requested_status != ticket.status:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Edit the resolution separately from changing the ticket stage",
            )
        cleaned = (values["resolution_message"] or "").strip()
        if not cleaned:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Resolution message cannot be empty",
            )
        ticket.resolution_message = cleaned
    if "priority" in values and values["priority"] is not None:
        ticket.priority = values["priority"]
    if "labels" in values and values["labels"] is not None:
        ticket.labels = normalize_labels(values["labels"])
    if "links" in values and values["links"] is not None:
        internal_actor = is_dev_or_admin(actor)
        existing_links = list(ticket.links or [])
        normalized = normalize_ticket_links(
            values["links"],
            actor_id=actor.id,
            actor_name=actor.full_name,
            existing_links=existing_links,
            allow_review_flag=internal_actor,
        )
        if not internal_actor:
            # Preserve existing review links that reporters cannot edit or remove.
            existing_review = [
                item for item in existing_links if isinstance(item, dict) and item.get("is_review")
            ]
            seen_ids = {item["id"] for item in normalized}
            normalized.extend(
                item for item in existing_review if str(item.get("id")) not in seen_ids
            )
        ticket.links = normalized[:30]
    if "needed_by_date" in values:
        ticket.needed_by_date = values["needed_by_date"]
    if "expected_date" in values:
        ticket.expected_date = values["expected_date"]
    if "visibility" in values and values["visibility"] is not None:
        ticket.visibility = values["visibility"]
        if (
            ticket.visibility == "private"
            and is_developer(actor)
            and not is_admin(actor)
            and "assignee_ids" not in values
        ):
            current = await fetch_assignee_ids(db, ticket.id)
            if actor.id not in current:
                values["assignee_ids"] = current + [actor.id]

    if "needs_clarification" in values and values["needs_clarification"] is not None:
        new_flag = bool(values["needs_clarification"])
        if new_flag and not ticket.needs_clarification:
            ticket.needs_clarification = True
            if ticket.reporter_user_id != actor.id:
                notifications.append(
                    (
                        "clarification_requested",
                        [ticket.reporter_user_id],
                        {"actor_name": actor.full_name},
                    )
                )
        elif not new_flag:
            ticket.needs_clarification = False

    if "linked_article_ids" in values and values["linked_article_ids"] is not None:
        await _sync_linked_articles(db, ticket, values["linked_article_ids"], actor)

    # Status transition — never triggered by labels; explicit field only.
    new_status = values.get("status")
    if new_status and new_status != ticket.status:
        old_status = ticket.status
        ticket.status = new_status
        if new_status == "queue":
            if ticket.queue_position is None:
                ticket.queue_position = await next_queue_position(db)
        elif old_status == "queue":
            ticket.queue_position = None
        if new_status == "resolved":
            ticket.resolved_at = now
            ticket.resolved_by_user_id = actor.id
        elif old_status == "resolved":
            ticket.resolved_at = None
            ticket.resolved_by_user_id = None
            ticket.resolution_message = None
        if new_status == "under_review":
            ticket.review_state = "pending"
            ticket.review_feedback = None
            ticket.reviewed_by_user_id = None
            ticket.reviewed_at = None
        if ticket.reporter_user_id != actor.id:
            if new_status == "resolved":
                await db.flush()
                titles = await linked_article_titles(db, ticket.id)
                notifications.append(
                    (
                        "resolved",
                        [ticket.reporter_user_id],
                        {"actor_name": actor.full_name, "doc_titles": titles},
                    )
                )
            elif new_status == "under_review":
                notifications.append(
                    (
                        "review_requested",
                        [ticket.reporter_user_id],
                        {"actor_name": actor.full_name},
                    )
                )

    if "assignee_ids" in values and values["assignee_ids"] is not None:
        wanted = await validate_internal_users(db, values["assignee_ids"])
        current_rows = (
            await db.execute(
                select(DevTicketAssignee).where(DevTicketAssignee.ticket_id == ticket.id)
            )
        ).scalars().all()
        current = {r.user_id for r in current_rows}
        for row in current_rows:
            if row.user_id not in set(wanted):
                await db.delete(row)
        to_add = [uid for uid in wanted if uid not in current]
        for uid in to_add:
            db.add(
                DevTicketAssignee(
                    ticket_id=ticket.id,
                    user_id=uid,
                    assigned_by_user_id=actor.id,
                    assigned_at=now,
                )
            )
        recipients = [uid for uid in to_add if uid != actor.id]
        if recipients:
            notifications.append(("assigned", recipients, {"actor_name": actor.full_name}))

    if ticket.visibility == "private":
        final_assignee_ids = (
            await db.execute(
                select(DevTicketAssignee.user_id).where(
                    DevTicketAssignee.ticket_id == ticket.id
                )
            )
        ).scalars().all()
        if not final_assignee_ids:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Select at least one developer for a private ticket",
            )

    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(ticket)

    for event, recipients, extra in notifications:
        await dispatch_event(
            arq_redis,
            event=event,
            ticket_id=ticket.id,
            recipient_ids=recipients,
            extra=extra,
        )
    return ticket


async def apply_workflow_action(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    payload: DevTicketWorkflowIn,
    arq_redis,
) -> DevTicket:
    if not is_dev_or_admin(actor):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only developers and admins can change ticket workflow",
        )
    if ticket.status == "resolved" and payload.action != "move":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Ticket is already resolved")

    now = now_utc()
    notifications: list[tuple[str, list[uuid.UUID], dict]] = []

    if payload.linked_article_ids is not None:
        await _sync_linked_articles(db, ticket, payload.linked_article_ids, actor)

    if payload.links:
        is_review_transition = (
            payload.target_status in ("under_review", "resolved")
            or payload.action in ("review", "resolve")
        )
        existing_links = list(ticket.links or [])
        new_links = normalize_ticket_links(
            payload.links,
            actor_id=actor.id,
            actor_name=actor.full_name,
            existing_links=existing_links,
            force_review=is_review_transition,
            allow_review_flag=True,
        )
        merged = list(existing_links)
        seen_keys = {
            (str(item.get("url")), bool(item.get("is_review", False)))
            for item in merged
            if isinstance(item, dict)
        }
        for item in new_links:
            key = (item["url"], bool(item.get("is_review", False)))
            if key not in seen_keys:
                seen_keys.add(key)
                merged.append(item)
        ticket.links = merged[:30]

    if payload.action == "move":
        target_status = payload.target_status
        if target_status is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Select a ticket stage",
            )
        if target_status == ticket.status:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Ticket is already in that stage",
            )

        reviewer = None
        note = payload.note.strip()
        if target_status == "queue":
            if payload.priority is None:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Select a priority when moving a ticket to the queue",
                )
            ticket.priority = payload.priority
        elif target_status == "under_review":
            if not note:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Add a note when sending a ticket to review",
                )
            if payload.reviewer_user_id is None:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Select a reviewer before sending the ticket to review",
                )
            reviewer = (
                await db.execute(
                    select(User).where(
                        User.id == payload.reviewer_user_id,
                        User.status == "active",
                    )
                )
            ).scalars().first()
            if reviewer is None or not is_reviewer_role(reviewer):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="The selected reviewer is not an active reviewer",
                )
        elif target_status == "resolved" and not note:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Add a resolution message before marking the ticket resolved",
            )

        old_status = ticket.status
        ticket.status = target_status
        ticket.queue_position = (
            await next_queue_position(db) if target_status == "queue" else None
        )
        if old_status == "resolved":
            ticket.resolved_at = None
            ticket.resolved_by_user_id = None
            ticket.resolution_message = None
        if old_status == "under_review" and target_status != "under_review":
            if ticket.review_state == "pending":
                ticket.review_state = None
                ticket.reviewer_user_id = None
                ticket.review_request_note = None
                ticket.review_feedback = None
                ticket.reviewed_by_user_id = None
                ticket.reviewed_at = None
        if target_status == "under_review":
            if reviewer is None:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Select an active reviewer before sending the ticket to review",
                )
            ticket.review_state = "pending"
            ticket.review_feedback = None
            ticket.reviewed_by_user_id = None
            ticket.reviewed_at = None
            ticket.reviewer_user_id = reviewer.id
            ticket.review_request_note = note
            if reviewer.id != actor.id:
                notifications.append(
                    (
                        "review_assigned",
                        [reviewer.id],
                        {"actor_name": actor.full_name, "note": note},
                    )
                )
            if ticket.reporter_user_id != actor.id and ticket.reporter_user_id != reviewer.id:
                notifications.append(
                    (
                        "review_requested",
                        [ticket.reporter_user_id],
                        {"actor_name": actor.full_name},
                    )
                )
        if target_status == "resolved":
            ticket.resolved_at = now
            ticket.resolved_by_user_id = actor.id
            ticket.resolution_message = note
            if ticket.reporter_user_id != actor.id:
                await db.flush()
                notifications.append(
                    (
                        "resolved",
                        [ticket.reporter_user_id],
                        {
                            "actor_name": actor.full_name,
                            "doc_titles": await linked_article_titles(db, ticket.id),
                            "preview": note[:280],
                        },
                    )
                )
    elif payload.action == "queue":
        if ticket.status != "submitted":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Only submitted tickets can be added to the queue",
            )
        if payload.priority is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Select a priority when adding a ticket to the queue",
            )
        ticket.priority = payload.priority
        if ticket.status != "queue":
            ticket.status = "queue"
            ticket.queue_position = await next_queue_position(db)
        elif ticket.queue_position is None:
            ticket.queue_position = await next_queue_position(db)
    elif payload.action == "start":
        if ticket.status != "queue":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Add the ticket to the queue before starting development",
            )
        ticket.status = "under_dev"
        ticket.queue_position = None
    elif payload.action == "review":
        if ticket.status != "under_dev":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Start development before sending a ticket to review",
            )
        note = payload.note.strip()
        if not note:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Add a note when sending a ticket to review",
            )
        if payload.reviewer_user_id is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Select a reviewer before sending the ticket to review",
            )
        reviewer = (
            await db.execute(
                select(User).where(
                    User.id == payload.reviewer_user_id,
                    User.status == "active",
                )
            )
        ).scalars().first()
        if reviewer is None or not is_reviewer_role(reviewer):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="The selected reviewer is not an active reviewer",
            )

        ticket.status = "under_review"
        ticket.queue_position = None
        ticket.review_state = "pending"
        ticket.review_feedback = None
        ticket.reviewed_by_user_id = None
        ticket.reviewed_at = None
        ticket.reviewer_user_id = reviewer.id
        ticket.review_request_note = note
        if reviewer.id != actor.id:
            notifications.append(
                (
                    "review_assigned",
                    [reviewer.id],
                    {"actor_name": actor.full_name, "note": note},
                )
            )
        if ticket.reporter_user_id != actor.id and ticket.reporter_user_id != reviewer.id:
            notifications.append(
                (
                    "review_requested",
                    [ticket.reporter_user_id],
                    {"actor_name": actor.full_name},
                )
            )
    else:
        if ticket.status != "under_dev":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Only in-progress tickets can be resolved",
            )
        note = payload.note.strip()
        if not note:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Add a resolution message before marking the ticket resolved",
            )
        ticket.status = "resolved"
        ticket.queue_position = None
        ticket.resolved_at = now
        ticket.resolved_by_user_id = actor.id
        ticket.resolution_message = note
        if ticket.reporter_user_id != actor.id:
            await db.flush()
            notifications.append(
                (
                    "resolved",
                    [ticket.reporter_user_id],
                    {
                        "actor_name": actor.full_name,
                        "doc_titles": await linked_article_titles(db, ticket.id),
                        "preview": note[:280],
                    },
                )
            )

    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(ticket)
    for event, recipients, extra in notifications:
        await dispatch_event(
            arq_redis,
            event=event,
            ticket_id=ticket.id,
            recipient_ids=recipients,
            extra=extra,
        )
    return ticket


async def delete_ticket(db: AsyncSession, ticket: DevTicket, actor: User) -> None:
    if not can_delete_ticket(actor, ticket):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only the reporter or an admin can delete this ticket",
        )

    attachments = (
        await db.execute(
            select(DevTicketAttachment.bucket, DevTicketAttachment.path).where(
                DevTicketAttachment.ticket_id == ticket.id
            )
        )
    ).all()
    await db.delete(ticket)
    await db.commit()

    for bucket, path in attachments:
        try:
            await storage.delete_file(bucket, path)
        except Exception:
            logger.exception(
                "Could not delete storage object for deleted dev ticket (%s/%s)",
                bucket,
                path,
            )


async def request_clarification(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    payload: ClarificationRequestIn,
    arq_redis,
) -> CommentOut:
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Clarification request cannot be empty",
        )
    if ticket.reporter_user_id == actor.id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="You cannot request clarification from yourself",
        )
    if ticket.status == "resolved":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Resolved tickets cannot request clarification",
        )

    now = now_utc()
    roles = set(actor.role_values)
    author_role = "admin" if "admin" in roles else "developer"
    comment = DevTicketComment(
        id=uuid.uuid4(),
        ticket_id=ticket.id,
        author_user_id=actor.id,
        author_name=actor.full_name,
        author_role=author_role,
        is_internal=False,
        body=body,
        created_at=now,
    )
    db.add(comment)
    ticket.needs_clarification = True
    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(comment)

    await dispatch_event(
        arq_redis,
        event="clarification_requested",
        ticket_id=ticket.id,
        recipient_ids=[ticket.reporter_user_id],
        extra={"actor_name": actor.full_name, "preview": body[:280]},
    )
    return CommentOut(
        id=comment.id,
        ticket_id=comment.ticket_id,
        author_user_id=comment.author_user_id,
        author_name=comment.author_name,
        author_role=comment.author_role,
        is_internal=False,
        body=comment.body,
        created_at=comment.created_at,
        attachments=[],
    )


# ── Review loop ──────────────────────────────────────────────────────────────


async def request_review(
    db: AsyncSession, ticket: DevTicket, actor: User, arq_redis
) -> DevTicket:
    if ticket.status == "resolved":
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Resolved tickets cannot be sent to review"
        )
    if ticket.status == "under_review":
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Ticket is already under review"
        )
    now = now_utc()
    ticket.status = "under_review"
    ticket.review_state = "pending"
    ticket.review_feedback = None
    ticket.reviewed_by_user_id = None
    ticket.reviewed_at = None
    if ticket.queue_position is not None:
        ticket.queue_position = None
    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(ticket)

    if ticket.reporter_user_id != actor.id:
        await dispatch_event(
            arq_redis,
            event="review_requested",
            ticket_id=ticket.id,
            recipient_ids=[ticket.reporter_user_id],
            extra={"actor_name": actor.full_name},
        )
    return ticket


async def review_ticket(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    payload: ReviewDecisionIn,
    arq_redis,
) -> DevTicket:
    if not can_review_ticket(actor, ticket):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only the requester or an admin can review this ticket",
        )
    if ticket.status != "under_review":
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Ticket is not under review"
        )

    decision = payload.decision
    feedback = (payload.feedback_note or "").strip()
    now = now_utc()

    ticket.review_state = decision
    ticket.review_feedback = feedback or None
    ticket.reviewed_by_user_id = actor.id
    ticket.reviewed_at = now

    if decision == "changes_required":
        labels = list(ticket.labels or [])
        if "changes-required" not in labels:
            labels.append("changes-required")
            ticket.labels = labels

    if feedback:
        if actor.id == ticket.reporter_user_id:
            author_role = ticket.reporter_role
        elif is_admin(actor):
            author_role = "admin"
        else:
            author_role = actor.role_values[0] if actor.role_values else "admin"
        db.add(
            DevTicketComment(
                ticket_id=ticket.id,
                author_user_id=actor.id,
                author_name=actor.full_name,
                author_role=author_role,
                is_internal=False,
                body=feedback,
                created_at=now,
            )
        )

    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(ticket)

    assigned = await fetch_assignee_ids(db, ticket.id)
    recipients = assigned if assigned else await active_user_ids_with_role(db, "developer")
    recipients = [uid for uid in recipients if uid != actor.id]
    await dispatch_event(
        arq_redis,
        event="review_decision",
        ticket_id=ticket.id,
        recipient_ids=recipients,
        extra={
            "decision": decision,
            "actor_name": actor.full_name,
            "note": feedback[:500],
        },
    )
    return ticket


# ── Queue reorder ────────────────────────────────────────────────────────────


async def reorder_queue(
    db: AsyncSession, actor: User, ticket_ids: list[uuid.UUID]
) -> None:
    ids = list(dict.fromkeys(ticket_ids))
    if not ids:
        return
    rows = (
        await db.execute(
            select(DevTicket).where(DevTicket.id.in_(ids)).with_for_update()
        )
    ).scalars().all()
    by_id = {t.id: t for t in rows}
    for tid in ids:
        t = by_id.get(tid)
        if t is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Ticket not found")
        if t.status != "queue":
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"{t.ticket_number} is not in the queue",
            )
        if t.visibility == "private" and not is_admin(actor) and t.reporter_user_id != actor.id:
            current = await fetch_assignee_ids(db, t.id)
            if actor.id not in current:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    for idx, tid in enumerate(ids, start=1):
        by_id[tid].queue_position = idx
    await db.commit()


# ── Manual time entries ──────────────────────────────────────────────────────


async def replace_time_entries(
    db: AsyncSession,
    ticket: DevTicket,
    actor: User,
    entries: list[TimeEntryIn],
) -> None:
    if not is_dev_or_admin(actor):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Only developers and admins can log ticket time",
        )

    deduped: dict[str, tuple[str, int]] = {}
    for entry in entries:
        label = entry.category_label.strip()[:40]
        if not label:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Time category label cannot be empty"
            )
        if entry.minutes <= 0:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Logged minutes must be positive"
            )
        deduped[label.lower()] = (label, int(entry.minutes))

    existing_rows = (
        await db.execute(
            select(DevTicketTimeEntry).where(DevTicketTimeEntry.ticket_id == ticket.id)
        )
    ).scalars().all()
    for row in existing_rows:
        await db.delete(row)
    await db.flush()

    now = now_utc()
    for label, minutes in deduped.values():
        db.add(
            DevTicketTimeEntry(
                id=uuid.uuid4(),
                ticket_id=ticket.id,
                category_label=label,
                minutes=minutes,
                logged_by_user_id=actor.id,
                created_at=now,
                updated_at=now,
            )
        )

    ticket.last_activity_at = now
    ticket.updated_at = now
    await db.commit()
    await db.refresh(ticket)
