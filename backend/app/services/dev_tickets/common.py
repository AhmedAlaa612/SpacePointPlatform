"""Shared rules for the developer technical ticketing backlog (/dev-tickets).

Single source of truth for: role capabilities, ticket visibility predicates,
DEV-0001 numbering, queue positioning and async notification dispatch.
"""

from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dev_tickets import (
    MAX_TICKET_ATTACHMENT_BYTES,
    DevTicket,
    DevTicketAssignee,
)
from app.models.user import User

logger = logging.getLogger(__name__)

TICKET_TYPES = ("problem", "feature", "task")
TICKET_STATUSES = ("submitted", "queue", "under_dev", "under_review", "resolved")
TICKET_VISIBILITIES = ("general", "private")

# Role sets — mirrors spec §2. `admin` always passes RequireRole too.
NON_FEATURE_ROLES = frozenset({"student", "observer"})
TASK_ROLES = frozenset({"developer", "admin"})
INTERNAL_ROLES = frozenset({"developer", "admin"})
REVIEWER_ROLES = frozenset({"admin", "operations"})
DEFAULT_TIME_CATEGORIES = ("Planning", "Design", "Coding", "Testing")
DEFAULT_TICKET_LABELS = (
    "Research",
    "Design",
    "Implementation",
    "Testing",
    "Documentation",
)

ATTACHMENT_LIMIT_BYTES = MAX_TICKET_ATTACHMENT_BYTES


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def normalize_labels(raw) -> list[str]:
    out: list[str] = []
    for item in raw or []:
        if not isinstance(item, str):
            continue
        cleaned = item.strip()[:40]
        if cleaned and cleaned not in out:
            out.append(cleaned)
    return out[:20]


def normalize_ticket_links(
    raw_links,
    *,
    actor_id: uuid.UUID,
    actor_name: str,
    existing_links: list[dict] | None = None,
    force_review: bool = False,
    allow_review_flag: bool = True,
) -> list[dict]:
    existing_by_id = {
        str(item["id"]): item
        for item in (existing_links or [])
        if isinstance(item, dict) and item.get("id")
    }
    now_iso = now_utc().isoformat()
    out: list[dict] = []
    seen: set[tuple[str, bool]] = set()
    for item in raw_links or []:
        if isinstance(item, dict):
            raw_id = item.get("id")
            raw_url = item.get("url")
            raw_label = item.get("label")
            raw_is_review = bool(item.get("is_review", False))
        else:
            raw_id = getattr(item, "id", None)
            raw_url = getattr(item, "url", None)
            raw_label = getattr(item, "label", None)
            raw_is_review = bool(getattr(item, "is_review", False))

        url = (raw_url or "").strip()
        if not url:
            continue
        if "://" not in url:
            scheme_match = re.match(r"^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$", url)
            if scheme_match and not re.match(r"^\d+(/|$)", scheme_match.group(2)):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Links must use a valid http:// or https:// URL",
                )
            url = f"https://{url}"
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Links must use a valid http:// or https:// URL",
            )
        url = url[:2000]

        prev = existing_by_id.get(str(raw_id)) if raw_id else None
        is_review = (
            True
            if force_review
            else (
                bool(prev.get("is_review", False))
                if (prev is not None and not allow_review_flag)
                else (raw_is_review if allow_review_flag else False)
            )
        )
        key = (url, is_review)
        if key in seen:
            continue
        seen.add(key)

        label = (raw_label or "").strip()[:120] or None
        if prev is not None:
            out.append(
                {
                    "id": str(prev["id"]),
                    "url": url,
                    "label": label,
                    "is_review": is_review,
                    "added_by_user_id": prev.get("added_by_user_id") or str(actor_id),
                    "added_by_name": prev.get("added_by_name") or actor_name,
                    "created_at": prev.get("created_at") or now_iso,
                }
            )
        else:
            out.append(
                {
                    "id": str(uuid.uuid4()),
                    "url": url,
                    "label": label,
                    "is_review": is_review,
                    "added_by_user_id": str(actor_id),
                    "added_by_name": actor_name,
                    "created_at": now_iso,
                }
            )
    return out[:30]


def roles_of(user: User) -> set[str]:
    return set(user.role_values)


def is_admin(user: User) -> bool:
    return "admin" in roles_of(user)


def is_developer(user: User) -> bool:
    return "developer" in roles_of(user)


def is_dev_or_admin(user: User) -> bool:
    return bool(roles_of(user) & INTERNAL_ROLES)


def is_operations(user: User) -> bool:
    return "operations" in roles_of(user)


def is_reviewer_role(user: User) -> bool:
    return bool(roles_of(user) & REVIEWER_ROLES)


def can_edit_ticket(user: User, ticket: DevTicket) -> bool:
    return is_dev_or_admin(user) or ticket.reporter_user_id == user.id


def can_delete_ticket(user: User, ticket: DevTicket) -> bool:
    return is_admin(user) or ticket.reporter_user_id == user.id


def can_request_type(user: User, ticket_type: str) -> bool:
    roles = roles_of(user)
    if ticket_type == "problem":
        return True
    if ticket_type == "feature":
        return bool(roles - NON_FEATURE_ROLES)
    if ticket_type == "task":
        return bool(roles & TASK_ROLES)
    return False


def can_review_ticket(user: User, ticket: DevTicket) -> bool:
    """Review decisions belong to the assigned admin/ops reviewer when set.

    Legacy tickets without an assigned reviewer retain the requester/admin rules.
    """
    if ticket.reviewer_user_id is not None:
        return is_reviewer_role(user) and user.id == ticket.reviewer_user_id
    if is_admin(user):
        return True
    if ticket.reporter_user_id != user.id:
        return False
    return can_request_type(user, ticket.type)


def resolve_reporter_role(user: User, requested: str | None) -> str:
    roles = list(user.role_values)
    if requested:
        clean = requested.strip().lower()
        if clean not in roles:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="reporter_role must be one of your roles",
            )
        return clean
    return roles[0] if roles else "applicant"


def visible_ticket_predicate(user: User):
    """SQL predicate: which dev_tickets rows `user` may see.

    - admin: everything
    - developer: all general + private where creator or assignee
    - operations: all general + own reported
    - everyone else: only their own reported tickets
    """
    if is_admin(user):
        return true()
    if is_developer(user):
        return or_(
            DevTicket.visibility == "general",
            DevTicket.reporter_user_id == user.id,
            DevTicket.id.in_(
                select(DevTicketAssignee.ticket_id).where(DevTicketAssignee.user_id == user.id)
            ),
        )
    if is_operations(user):
        return or_(
            DevTicket.visibility == "general",
            DevTicket.reporter_user_id == user.id,
        )
    return DevTicket.reporter_user_id == user.id


async def get_visible_ticket(
    db: AsyncSession, ticket_id: uuid.UUID, user: User
) -> DevTicket:
    ticket = (
        await db.execute(
            select(DevTicket).where(
                DevTicket.id == ticket_id, visible_ticket_predicate(user)
            )
        )
    ).scalars().first()
    if ticket is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    return ticket


async def next_ticket_number(db: AsyncSession) -> str:
    """MAX(DEV-NNNN)+1 — same convention as support_tickets.py."""
    prefix = "DEV-"
    rows = (
        await db.execute(
            select(DevTicket.ticket_number).where(DevTicket.ticket_number.like(f"{prefix}%"))
        )
    ).scalars().all()
    max_seq = 0
    for code in rows:
        tail = code.rsplit("-", 1)[-1]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1:04d}"


async def next_queue_position(db: AsyncSession) -> int:
    current = (
        await db.execute(
            select(func.coalesce(func.max(DevTicket.queue_position), 0)).where(
                DevTicket.status == "queue"
            )
        )
    ).scalar_one()
    return int(current) + 1


async def active_user_ids_with_role(
    db: AsyncSession, role: str, *, exclude: set[uuid.UUID] | None = None
) -> list[uuid.UUID]:
    rows = (
        await db.execute(
            select(User.id).where(User.roles.any(role), User.status == "active")
        )
    ).scalars().all()
    skip = exclude or set()
    return [uid for uid in rows if uid not in skip]


async def assignee_ids(db: AsyncSession, ticket_id: uuid.UUID) -> list[uuid.UUID]:
    rows = (
        await db.execute(
            select(DevTicketAssignee.user_id).where(
                DevTicketAssignee.ticket_id == ticket_id
            )
        )
    ).scalars().all()
    return list(rows)


async def validate_internal_users(
    db: AsyncSession, user_ids: list[uuid.UUID]
) -> list[uuid.UUID]:
    """Dedupe and verify every assignee holds developer or admin."""
    wanted = list(dict.fromkeys(user_ids))
    if not wanted:
        return []
    users = (
        await db.execute(select(User).where(User.id.in_(wanted)))
    ).scalars().all()
    found = {u.id: u for u in users}
    valid: list[uuid.UUID] = []
    for uid in wanted:
        u = found.get(uid)
        if u is None or not (roles_of(u) & INTERNAL_ROLES):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Assignees must be active developers or admins",
            )
        valid.append(uid)
    return valid


async def dispatch_event(
    arq_redis,
    *,
    event: str,
    ticket_id: uuid.UUID,
    recipient_ids: list[uuid.UUID],
    extra: dict | None = None,
) -> None:
    """Hand a notification job to ARQ (or its in-process fallback).

    Never raises: a broken notification pipeline must not undo a successful
    ticket mutation.
    """
    ids = list(dict.fromkeys(str(r) for r in recipient_ids if r is not None))
    if not ids:
        return
    try:
        from app.workers.settings import safe_enqueue

        await safe_enqueue(
            arq_redis,
            "notify_dev_ticket_job",
            str(ticket_id),
            event,
            ids,
            extra or {},
        )
    except Exception:  # noqa: BLE001
        logger.exception("Dev ticket notification dispatch failed (event=%s)", event)


async def linked_article_titles(db: AsyncSession, ticket_id: uuid.UUID) -> list[str]:
    from app.models.portal_docs import DevTicketDocLink, PortalDocsArticle

    rows = (
        await db.execute(
            select(PortalDocsArticle.title)
            .join(DevTicketDocLink, DevTicketDocLink.article_id == PortalDocsArticle.id)
            .where(DevTicketDocLink.ticket_id == ticket_id)
            .order_by(PortalDocsArticle.title.asc())
        )
    ).scalars().all()
    return list(rows)
