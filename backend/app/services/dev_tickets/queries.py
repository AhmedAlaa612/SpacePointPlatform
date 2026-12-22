"""Read queries for /dev-tickets: board, paged list, mine, pulse, tracker, receipts.

Zero N+1: every query slices in SQL first, then hydrates the page's ids in one
batch via hydrate_cards(). Aggregates are computed in SQL (COUNT / GROUP BY).
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dev_tickets import (
    DevTicket,
    DevTicketAssignee,
    DevTicketComment,
    DevTicketRead,
    DevTicketTimeEntry,
)
from app.models.user import User
from app.schemas.dev_tickets import (
    AdminTrackerOut,
    AssigneeOut,
    BoardColumnOut,
    BoardOut,
    PickerUserOut,
    PulseCounts,
    PulseOut,
    ReadReceiptOut,
    ReadReceiptsOut,
    TicketCardOut,
    TimeCategoryTotalOut,
    TrackerColumnOut,
    UnderDevItem,
    UnreadSummaryOut,
)
from app.schemas.pagination import build_page, clamp_pagination
from app.services.dev_tickets.common import (
    DEFAULT_TICKET_LABELS,
    DEFAULT_TIME_CATEGORIES,
    TICKET_STATUSES,
    is_dev_or_admin,
    is_operations,
    now_utc,
    visible_ticket_predicate,
)
from app.services.dev_tickets.tickets import hydrate_cards

# Per-column ordering for the 5-column pipeline board.
BOARD_ORDER: dict[str, tuple] = {
    "submitted": (DevTicket.created_at.asc(), DevTicket.id.asc()),
    "queue": (DevTicket.queue_position.asc().nulls_last(), DevTicket.created_at.asc()),
    "under_dev": (
        DevTicket.expected_date.asc().nulls_last(),
        DevTicket.created_at.asc(),
    ),
    "under_review": (DevTicket.last_activity_at.desc(), DevTicket.id.desc()),
    "resolved": (
        DevTicket.resolved_at.desc().nulls_last(),
        DevTicket.last_activity_at.desc(),
    ),
}


def _build_conds(
    viewer: User,
    *,
    scope: str = "all",
    developer_id: uuid.UUID | None = None,
    ticket_type: str | None = None,
    status_filter: str | None = None,
    exclude_status: str | None = None,
    label: str | None = None,
    search: str | None = None,
) -> list:
    conds = [visible_ticket_predicate(viewer)]
    if scope == "general":
        conds.append(DevTicket.visibility == "general")
    elif scope == "mine":
        conds.append(
            DevTicket.id.in_(
                select(DevTicketAssignee.ticket_id).where(
                    DevTicketAssignee.user_id == viewer.id
                )
            )
        )
    elif scope == "my_private":
        conds.append(DevTicket.visibility == "private")
        conds.append(DevTicket.reporter_user_id == viewer.id)
    elif scope == "developer_id":
        if developer_id is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="developer_id is required when scope=developer_id",
            )
    if developer_id is not None:
        conds.append(
            DevTicket.id.in_(
                select(DevTicketAssignee.ticket_id).where(
                    DevTicketAssignee.user_id == developer_id
                )
            )
        )
    if ticket_type:
        conds.append(DevTicket.type == ticket_type)
    if status_filter:
        conds.append(DevTicket.status == status_filter)
    if exclude_status:
        conds.append(DevTicket.status != exclude_status)
    if label:
        conds.append(DevTicket.labels.contains([label]))
    if search and search.strip():
        q = f"%{search.strip()}%"
        conds.append(
            or_(
                DevTicket.ticket_number.ilike(q),
                DevTicket.title.ilike(q),
                DevTicket.description.ilike(q),
            )
        )
    return conds


# ── Board (5 columns, each capped at column_limit) ───────────────────────────


async def board(
    db: AsyncSession,
    viewer: User,
    *,
    scope: str = "all",
    developer_id: uuid.UUID | None = None,
    ticket_type: str | None = None,
    status_filter: str | None = None,
    exclude_status: str | None = None,
    label: str | None = None,
    search: str | None = None,
    column_limit: int = 20,
) -> BoardOut:
    conds = _build_conds(
        viewer,
        scope=scope,
        developer_id=developer_id,
        ticket_type=ticket_type,
        status_filter=status_filter,
        exclude_status=exclude_status,
        label=label,
        search=search,
    )

    totals_by_status = dict(
        (
            await db.execute(
                select(DevTicket.status, func.count(DevTicket.id))
                .where(*conds)
                .group_by(DevTicket.status)
            )
        ).all()
    )

    rows_by_status: dict[str, list[DevTicket]] = {}
    for st in TICKET_STATUSES:
        if not totals_by_status.get(st):
            rows_by_status[st] = []
            continue
        rows = (
            await db.execute(
                select(DevTicket)
                .where(*conds, DevTicket.status == st)
                .order_by(*BOARD_ORDER[st])
                .limit(column_limit)
            )
        ).scalars().all()
        rows_by_status[st] = list(rows)

    all_rows = [t for st in TICKET_STATUSES for t in rows_by_status[st]]
    cards = await hydrate_cards(
        db, all_rows, viewer, include_internal=is_dev_or_admin(viewer)
    )
    card_by_id = {c.id: c for c in cards}

    columns = [
        BoardColumnOut(
            status=st,
            items=[card_by_id[t.id] for t in rows_by_status[st]],
            total=int(totals_by_status.get(st, 0)),
            has_more=int(totals_by_status.get(st, 0)) > len(rows_by_status[st]),
        )
        for st in TICKET_STATUSES
    ]
    total_all = sum(int(v) for v in totals_by_status.values())
    return BoardOut(columns=columns, total=total_all, column_limit=column_limit)


# ── List view (paginated 20 / 50 / 100) ──────────────────────────────────────


async def list_paged(
    db: AsyncSession,
    viewer: User,
    *,
    scope: str = "all",
    developer_id: uuid.UUID | None = None,
    ticket_type: str | None = None,
    status_filter: str | None = None,
    exclude_status: str | None = None,
    label: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    conds = _build_conds(
        viewer,
        scope=scope,
        developer_id=developer_id,
        ticket_type=ticket_type,
        status_filter=status_filter,
        exclude_status=exclude_status,
        label=label,
        search=search,
    )
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    total = (
        await db.execute(select(func.count(DevTicket.id)).where(*conds))
    ).scalar_one()
    rows = (
        await db.execute(
            select(DevTicket)
            .where(*conds)
            .order_by(DevTicket.last_activity_at.desc(), DevTicket.id.desc())
            .offset(offset)
            .limit(safe_size)
        )
    ).scalars().all()
    cards = await hydrate_cards(
        db, list(rows), viewer, include_internal=is_dev_or_admin(viewer)
    )
    return build_page(cards, total=int(total), page=safe_page, page_size=safe_size)


# ── Reporter "My Tickets" ─────────────────────────────────────────────────────


async def _mine_conds(
    viewer: User, status_filter: str | None, search: str | None, scope: str = "mine"
) -> list:
    if scope == "general" and (is_dev_or_admin(viewer) or is_operations(viewer)):
        conds = [
            or_(
                DevTicket.visibility == "general",
                DevTicket.reporter_user_id == viewer.id,
            )
        ]
    else:
        conds = [DevTicket.reporter_user_id == viewer.id]
    if status_filter:
        conds.append(DevTicket.status == status_filter)
    if search and search.strip():
        q = f"%{search.strip()}%"
        conds.append(
            or_(
                DevTicket.ticket_number.ilike(q),
                DevTicket.title.ilike(q),
                DevTicket.description.ilike(q),
            )
        )
    return conds


async def mine_paged(
    db: AsyncSession,
    viewer: User,
    *,
    status_filter: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    conds = await _mine_conds(viewer, status_filter, search)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    total = (
        await db.execute(select(func.count(DevTicket.id)).where(*conds))
    ).scalar_one()
    rows = (
        await db.execute(
            select(DevTicket)
            .where(*conds)
            .order_by(DevTicket.last_activity_at.desc(), DevTicket.id.desc())
            .offset(offset)
            .limit(safe_size)
        )
    ).scalars().all()
    cards = await hydrate_cards(db, list(rows), viewer, include_internal=False)
    return build_page(cards, total=int(total), page=safe_page, page_size=safe_size)


async def mine_all(
    db: AsyncSession,
    viewer: User,
    *,
    status_filter: str | None = None,
    search: str | None = None,
    scope: str = "mine",
) -> list[TicketCardOut]:
    conds = await _mine_conds(viewer, status_filter, search, scope=scope)
    rows = (
        await db.execute(
            select(DevTicket)
            .where(*conds)
            .order_by(DevTicket.last_activity_at.desc(), DevTicket.id.desc())
        )
    ).scalars().all()
    return await hydrate_cards(
        db, list(rows), viewer, include_internal=False
    )


# ── Dev Activity / Pulse ─────────────────────────────────────────────────────


async def pulse(
    db: AsyncSession, *, developer_id: uuid.UUID | None = None
) -> PulseOut:
    now = now_utc()
    today = now.date()
    today_start = datetime(today.year, today.month, today.day, tzinfo=timezone.utc)
    week_start = today_start - timedelta(days=today.weekday())
    month_start = datetime(today.year, today.month, 1, tzinfo=timezone.utc)

    dev_conds = []
    if developer_id is not None:
        dev_conds.append(
            DevTicket.id.in_(
                select(DevTicketAssignee.ticket_id).where(
                    DevTicketAssignee.user_id == developer_id
                )
            )
        )

    async def counts_since(start: datetime) -> PulseCounts:
        rows = (
            await db.execute(
                select(DevTicket.type, func.count(DevTicket.id))
                .where(
                    DevTicket.status == "resolved",
                    DevTicket.resolved_at.is_not(None),
                    DevTicket.resolved_at >= start,
                    *dev_conds,
                )
                .group_by(DevTicket.type)
            )
        ).all()
        counts = {"problem": 0, "feature": 0, "task": 0}
        for t, c in rows:
            if t in counts:
                counts[t] = int(c)
        return PulseCounts(
            problem=counts["problem"],
            feature=counts["feature"],
            task=counts["task"],
            total=counts["problem"] + counts["feature"] + counts["task"],
        )

    today_counts = await counts_since(today_start)
    week_counts = await counts_since(week_start)
    month_counts = await counts_since(month_start)

    under_dev_conds = [DevTicket.status == "under_dev", *dev_conds]
    under_dev_count = (
        await db.execute(select(func.count(DevTicket.id)).where(*under_dev_conds))
    ).scalar_one()
    rows = (
        await db.execute(
            select(DevTicket)
            .where(*under_dev_conds)
            .order_by(
                DevTicket.expected_date.asc().nulls_last(), DevTicket.created_at.asc()
            )
            .limit(100)
        )
    ).scalars().all()

    ids = [t.id for t in rows]
    assignee_map = await _assignees_for(db, ids)
    under_dev = [
        UnderDevItem(
            id=t.id,
            ticket_number=t.ticket_number,
            title=t.title,
            type=t.type,
            priority=t.priority,
            expected_date=t.expected_date,
            last_activity_at=t.last_activity_at,
            assignees=assignee_map.get(t.id, []),
        )
        for t in rows
    ]

    # Resolved-this-month time breakdown aggregated directly in SQL.
    time_base_conds = [
        DevTicket.status == "resolved",
        DevTicket.resolved_at.is_not(None),
        DevTicket.resolved_at >= month_start,
        *dev_conds,
    ]
    tb_rows = (
        await db.execute(
            select(
                DevTicketTimeEntry.category_label,
                func.coalesce(func.sum(DevTicketTimeEntry.minutes), 0),
                func.count(func.distinct(DevTicketTimeEntry.ticket_id)),
            )
            .join(DevTicket, DevTicket.id == DevTicketTimeEntry.ticket_id)
            .where(*time_base_conds)
            .group_by(DevTicketTimeEntry.category_label)
            .order_by(func.sum(DevTicketTimeEntry.minutes).desc())
        )
    ).all()
    time_breakdown = [
        TimeCategoryTotalOut(
            category_label=label,
            minutes=int(mins),
            ticket_count=int(tcount),
        )
        for label, mins, tcount in tb_rows
    ]
    time_logged_tickets = (
        await db.execute(
            select(func.count(func.distinct(DevTicketTimeEntry.ticket_id)))
            .join(DevTicket, DevTicket.id == DevTicketTimeEntry.ticket_id)
            .where(*time_base_conds)
        )
    ).scalar_one()
    time_total_minutes = sum(item.minutes for item in time_breakdown)

    return PulseOut(
        today=today_counts,
        this_week=week_counts,
        this_month=month_counts,
        under_dev_count=int(under_dev_count),
        under_dev=under_dev,
        time_breakdown_this_month=time_breakdown,
        time_logged_tickets_this_month=int(time_logged_tickets),
        time_total_minutes_this_month=int(time_total_minutes),
        generated_at=now,
    )


async def _assignees_for(
    db: AsyncSession, ticket_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[AssigneeOut]]:
    result: dict[uuid.UUID, list[AssigneeOut]] = defaultdict(list)
    if not ticket_ids:
        return result
    rows = (
        await db.execute(
            select(
                DevTicketAssignee.ticket_id,
                DevTicketAssignee.user_id,
                DevTicketAssignee.assigned_at,
                User.full_name,
            )
            .join(User, User.id == DevTicketAssignee.user_id)
            .where(DevTicketAssignee.ticket_id.in_(ticket_ids))
            .order_by(DevTicketAssignee.assigned_at.asc())
        )
    ).all()
    for tid, uid, assigned_at, full_name in rows:
        result[tid].append(
            AssigneeOut(user_id=uid, full_name=full_name, assigned_at=assigned_at)
        )
    return result


# ── Admin 3-column tracker ───────────────────────────────────────────────────


async def admin_tracker(
    db: AsyncSession, viewer: User, *, limit: int = 20
) -> AdminTrackerOut:
    buckets: dict[str, tuple[list, list]] = {
        "under_dev": (
            [DevTicket.status == "under_dev"],
            [DevTicket.expected_date.asc().nulls_last(), DevTicket.created_at.asc()],
        ),
        "queue": (
            [DevTicket.status == "queue"],
            [DevTicket.queue_position.asc().nulls_last(), DevTicket.created_at.asc()],
        ),
        "clarification_needed": (
            [
                DevTicket.needs_clarification.is_(True),
                DevTicket.status != "resolved",
            ],
            [DevTicket.last_activity_at.desc(), DevTicket.id.desc()],
        ),
        "pending_review": (
            [
                DevTicket.status == "under_review",
                DevTicket.review_state == "pending",
            ],
            [DevTicket.last_activity_at.desc(), DevTicket.id.desc()],
        ),
        "resolved": (
            [DevTicket.status == "resolved"],
            [DevTicket.resolved_at.desc().nulls_last(), DevTicket.last_activity_at.desc()],
        ),
    }

    rows_per_bucket: dict[str, list[DevTicket]] = {}
    totals: dict[str, int] = {}
    all_rows: list[DevTicket] = []
    for key, (conds, order) in buckets.items():
        total = (
            await db.execute(select(func.count(DevTicket.id)).where(*conds))
        ).scalar_one()
        rows = (
            await db.execute(
                select(DevTicket).where(*conds).order_by(*order).limit(limit)
            )
        ).scalars().all()
        rows_per_bucket[key] = list(rows)
        totals[key] = int(total)
        all_rows.extend(rows)

    cards = await hydrate_cards(db, all_rows, viewer, include_internal=True)
    card_by_id = {c.id: c for c in cards}
    out = {}
    for key in buckets:
        items = [card_by_id[t.id] for t in rows_per_bucket[key]]
        out[key] = TrackerColumnOut(
            key=key,
            items=items,
            total=totals[key],
            has_more=totals[key] > len(items),
        )
    return AdminTrackerOut(**out)


# ── Unread summary / read receipts / pickers ─────────────────────────────────


def _unread_exists(viewer: User, *, include_internal: bool):
    read_match = and_(
        DevTicketRead.ticket_id == DevTicketComment.ticket_id,
        DevTicketRead.user_id == viewer.id,
    )
    conds = [
        DevTicketComment.ticket_id == DevTicket.id,
        or_(
            DevTicketComment.author_user_id.is_(None),
            DevTicketComment.author_user_id != viewer.id,
        ),
        or_(
            DevTicketRead.last_read_at.is_(None),
            DevTicketComment.created_at > DevTicketRead.last_read_at,
        ),
    ]
    if not include_internal:
        conds.append(DevTicketComment.is_internal.is_(False))
    return exists(
        select(DevTicketComment.id)
        .select_from(DevTicketComment)
        .outerjoin(DevTicketRead, read_match)
        .where(*conds)
    )


async def unread_summary(db: AsyncSession, viewer: User) -> UnreadSummaryOut:
    my_unread = (
        await db.execute(
            select(func.count(DevTicket.id)).where(
                DevTicket.reporter_user_id == viewer.id,
                _unread_exists(viewer, include_internal=False),
            )
        )
    ).scalar_one()
    my_clarification = (
        await db.execute(
            select(func.count(DevTicket.id)).where(
                DevTicket.reporter_user_id == viewer.id,
                DevTicket.needs_clarification.is_(True),
                DevTicket.status != "resolved",
            )
        )
    ).scalar_one()
    board_unread = 0
    if is_dev_or_admin(viewer):
        board_unread = (
            await db.execute(
                select(func.count(DevTicket.id)).where(
                    visible_ticket_predicate(viewer),
                    DevTicket.status != "resolved",
                    _unread_exists(viewer, include_internal=True),
                )
            )
        ).scalar_one()
    return UnreadSummaryOut(
        my_tickets_unread=int(my_unread),
        my_tickets_needs_clarification=int(my_clarification),
        board_unread=int(board_unread),
    )


async def list_reads(db: AsyncSession, ticket: DevTicket) -> ReadReceiptsOut:
    rows = (
        await db.execute(
            select(DevTicketRead.user_id, User.full_name, DevTicketRead.last_read_at)
            .join(User, User.id == DevTicketRead.user_id)
            .where(DevTicketRead.ticket_id == ticket.id)
            .order_by(DevTicketRead.last_read_at.desc())
        )
    ).all()
    return ReadReceiptsOut(
        ticket_id=ticket.id,
        reads=[
            ReadReceiptOut(user_id=uid, full_name=full_name, last_read_at=ts)
            for uid, full_name, ts in rows
        ],
    )


async def list_picker_users(db: AsyncSession, role: str) -> list[PickerUserOut]:
    users = (
        await db.execute(
            select(User)
            .where(User.roles.any(role), User.status == "active")
            .order_by(User.full_name.asc())
        )
    ).scalars().all()
    return [
        PickerUserOut(
            id=u.id, full_name=u.full_name, email=u.email, roles=u.role_values
        )
        for u in users
    ]


async def list_reviewer_users(db: AsyncSession) -> list[PickerUserOut]:
    users = (
        await db.execute(
            select(User)
            .where(
                or_(User.roles.any("admin"), User.roles.any("operations")),
                User.status == "active",
            )
            .order_by(User.full_name.asc())
        )
    ).scalars().all()
    return [
        PickerUserOut(
            id=u.id, full_name=u.full_name, email=u.email, roles=u.role_values
        )
        for u in users
    ]


async def list_time_categories(db: AsyncSession) -> list[str]:
    rows = (
        await db.execute(
            select(DevTicketTimeEntry.category_label).distinct()
        )
    ).scalars().all()
    seen = {d.lower() for d in DEFAULT_TIME_CATEGORIES}
    out = list(DEFAULT_TIME_CATEGORIES)
    extras = sorted(
        {r.strip() for r in rows if r and r.strip() and r.strip().lower() not in seen},
        key=str.lower,
    )
    out.extend(extras)
    return out


async def list_ticket_labels(db: AsyncSession) -> list[str]:
    rows = (
        await db.execute(
            select(DevTicket.labels).where(func.jsonb_array_length(DevTicket.labels) > 0)
        )
    ).scalars().all()
    seen = {d.lower() for d in DEFAULT_TICKET_LABELS}
    ignored = {"changes-required"}
    out = list(DEFAULT_TICKET_LABELS)
    extras: set[str] = set()
    for arr in rows:
        if not isinstance(arr, list):
            continue
        for item in arr:
            if not isinstance(item, str):
                continue
            cleaned = item.strip()[:40]
            low = cleaned.lower()
            if cleaned and low not in seen and low not in ignored:
                extras.add(cleaned)
    out.extend(sorted(extras, key=str.lower))
    return out
