"""ARQ task: technical ticket notifications (in-app + email).

Event names mirror `app/services/dev_tickets` dispatch sites:
new_ticket, assigned, review_assigned, review_requested, review_decision, clarification_requested,
reporter_reply, public_comment, internal_comment, resolved.
"""

from __future__ import annotations

import logging
import uuid

from sqlalchemy import select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.models.dev_tickets import DevTicket
from app.models.user import User
from app.services.email import try_send_email
from app.services.notification import create_notification

logger = logging.getLogger(__name__)

IN_APP_ONLY_EVENTS = {"internal_comment"}


def _ticket_link(ticket_id: str, recipient: User) -> str:
    roles = set(recipient.role_values or [])
    if "developer" in roles or "admin" in roles:
        return f"/dev/backlog?ticket={ticket_id}"
    return f"/my-tickets?ticket={ticket_id}"


def _first_name(full_name: str | None) -> str:
    if not full_name:
        return "there"
    return full_name.strip().split(" ")[0] or "there"


def _copy(
    *, event: str, ticket: DevTicket, extra: dict, actor_name: str
) -> tuple[str, str]:
    """Return (title, body) for the in-app notification and email."""
    num = ticket.ticket_number
    title_text = ticket.title
    kind = ticket.type
    preview = (extra.get("preview") or "").strip()

    if event == "new_ticket":
        return (
            f"New {kind}: {num}",
            f"{actor_name} submitted {num} — {title_text}",
        )
    if event == "assigned":
        return (
            f"Assigned to you: {num}",
            f"{actor_name} assigned {num} — {title_text} to you.",
        )
    if event == "review_requested":
        note = (extra.get("note") or "").strip()
        body = (
            f"{actor_name} sent {num} — {title_text} to review. "
            "Open it to approve or request changes."
        )
        if note:
            body += f" Note: {note}"
        return (
            f"Ready for your review: {num}",
            body,
        )
    if event == "review_assigned":
        note = (extra.get("note") or "").strip()
        body = f"{actor_name} assigned {num} — {title_text} to you for review."
        if note:
            body += f" Note: {note}"
        return (
            f"Review assigned: {num}",
            body,
        )
    if event == "review_decision":
        decision = extra.get("decision", "")
        note = (extra.get("note") or "").strip()
        if decision == "approved":
            body = f"{actor_name} approved {num} — {title_text}."
        else:
            body = f"{actor_name} requested changes on {num} — {title_text}."
        if note:
            body = f"{body} Note: {note}"
        return (
            f"{'Approved' if decision == 'approved' else 'Changes requested'}: {num}",
            body,
        )
    if event == "clarification_requested":
        return (
            f"Clarification needed: {num}",
            f"{actor_name} needs more information on {num} — {title_text}. "
            "Reply in the portal to unblock it.",
        )
    if event == "reporter_reply":
        return (
            f"New reply: {num}",
            f"{actor_name} replied on {num} — {title_text}."
            + (f" \"{preview}\"" if preview else ""),
        )
    if event == "public_comment":
        is_reply = bool(extra.get("is_reply"))
        return (
            f"{'Reply to comment' if is_reply else 'New comment'}: {num}",
            f"{actor_name} {'replied to a comment' if is_reply else 'commented'} on {num} — {title_text}."
            + (f" \"{preview}\"" if preview else ""),
        )
    if event == "internal_comment":
        return (
            f"Internal note: {num}",
            f"{actor_name} added an internal note on {num} — {title_text}."
            + (f" \"{preview}\"" if preview else ""),
        )
    if event == "resolved":
        docs = [d for d in (extra.get("doc_titles") or []) if d]
        body = f"Your {kind} {title_text} ({num}) was resolved by {actor_name}."
        preview = (extra.get("preview") or "").strip()
        if preview:
            body += f" Resolution message: {preview}"
        if docs:
            body += f" Linked documentation: {', '.join(docs)}."
        body += " Open the portal to view details, comments and attachments."
        return (f"Resolved: {num}", body)
    return (f"Update on {num}", f"{num} — {title_text}")


async def notify_dev_ticket_job(
    ctx,
    ticket_id: str,
    event: str,
    recipient_ids: list[str],
    extra: dict | None = None,
) -> None:
    """Entry point used by ARQ and by safe_enqueue's inline fallback.

    Never raises: a notification failure must not surface as an unhandled
    background task error (or fail/retry an otherwise healthy batch).
    """
    try:
        await _notify_dev_ticket_impl(ctx, ticket_id, event, recipient_ids, extra)
    except Exception:  # noqa: BLE001
        logger.exception(
            "notify_dev_ticket_job failed (ticket=%s event=%s)", ticket_id, event
        )


async def _notify_dev_ticket_impl(
    ctx,
    ticket_id: str,
    event: str,
    recipient_ids: list[str],
    extra: dict | None = None,
) -> None:
    extra = extra or {}
    try:
        tid = uuid.UUID(str(ticket_id))
        ids = [uuid.UUID(str(r)) for r in (recipient_ids or [])]
    except (ValueError, TypeError):
        logger.warning("notify_dev_ticket_job: bad ids (%s, %s)", ticket_id, recipient_ids)
        return
    if not ids:
        return

    async with AsyncSessionLocal() as db:
        ticket = (
            await db.execute(select(DevTicket).where(DevTicket.id == tid))
        ).scalars().first()
        if ticket is None:
            logger.info("notify_dev_ticket_job: ticket %s no longer exists", ticket_id)
            return

        recipients = (
            await db.execute(select(User).where(User.id.in_(ids)))
        ).scalars().all()
        actor_name = extra.get("actor_name") or "A teammate"
        base = (settings.FRONTEND_URL or "http://localhost:5173").rstrip("/")

        for user in recipients:
            if not user.email and event not in IN_APP_ONLY_EVENTS:
                continue
            title, body = _copy(
                event=event, ticket=ticket, extra=extra, actor_name=actor_name
            )
            link = _ticket_link(str(ticket.id), user)
            try:
                await create_notification(
                    db,
                    user_id=user.id,
                    title=title,
                    body=body,
                    type=f"dev_ticket_{event}",
                    link=link,
                )
                await db.commit()
            except Exception:  # noqa: BLE001
                await db.rollback()
                logger.exception(
                    "Dev ticket notification insert failed (ticket=%s event=%s user=%s)",
                    ticket_id,
                    event,
                    user.id,
                )
                continue

            if event in IN_APP_ONLY_EVENTS:
                continue
            if not user.email:
                continue
            try:
                email_body = (
                    f"Hi {_first_name(user.full_name)},\n\n"
                    f"{body}\n\n"
                    f"View in the portal: {base}{link}\n\n"
                    "- SpacePoint"
                )
                await try_send_email(
                    user.email,
                    f"[{ticket.ticket_number}] {title}",
                    email_body,
                )
            except Exception:  # noqa: BLE001
                logger.exception(
                    "Dev ticket notification email failed (ticket=%s event=%s user=%s)",
                    ticket_id,
                    event,
                    user.id,
                )
