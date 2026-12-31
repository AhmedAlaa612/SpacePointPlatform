"""Team-member CC scoping, validation, and summary-email dispatch for cohort
and competition invitation flows.

Classification rule (identical for SpacePoint and partner organizations):
A user counts as a team member when their `roles` array contains at least one
role that is neither `student`, `applicant`, nor `bd_applicant` (and their
account is active with a non-empty email address).

Tenant isolation:
- Partner organization callers see and may CC only team members belonging to
  their own organization (`users.organization_id == org_id` or
  `organizations.owner_user_id == users.id`).
- SpacePoint platform callers (`admin`, `operations`, `facilitator`,
  `lms_author`, or non-org scoped ops grantees) see all active team members.

Security invariant:
- Password-setup emails (`send_set_password_email`) NEVER receive `Cc:` headers.
  When a caller only sends LMS onboarding mail (or chooses `cc_mode="summary"`),
  CC'd team members receive a single summary email listing the invited
  participants without any password-setup tokens.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from html import escape
from typing import Literal, Sequence

from fastapi import HTTPException, status
from sqlalchemy import exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import UserRole
from app.models.sessions.cohort import Cohort
from app.models.spine.organization import Organization
from app.models.user import User
from app.services.email import try_send_email
from app.services.scoped_access import user_has_any_ops_grant
from app.services.website_events import resolve_user_organization

CcMode = Literal["each", "summary"]

MAX_CC_RECIPIENTS = 10

_EXCLUDED_ROLES: frozenset[UserRole] = frozenset({
    UserRole.student,
    UserRole.applicant,
    UserRole.bd_applicant,
})

TEAM_MEMBER_ROLE_VALUES: tuple[str, ...] = tuple(
    r.value for r in UserRole if r not in _EXCLUDED_ROLES
)

_PLATFORM_SCOPE_ROLES: tuple[str, ...] = (
    "admin",
    "operations",
    "facilitator",
    "lms_author",
)


@dataclass(frozen=True)
class CcRecipientSummaryRow:
    name: str
    email: str | None = None
    team_name: str | None = None


def is_team_member_sql(user_model=User):
    """SQL predicate: user holds at least one role other than student/applicant."""
    return or_(*(user_model.roles.any(role_val) for role_val in TEAM_MEMBER_ROLE_VALUES))


def _org_member_sql(org_id: uuid.UUID, user_model=User):
    return or_(
        user_model.organization_id == org_id,
        exists(
            select(1).where(
                Organization.id == org_id,
                Organization.owner_user_id == user_model.id,
            )
        ),
    )


async def resolve_cc_scope_org_id(
    db: AsyncSession,
    current_user: User,
) -> uuid.UUID | None:
    """Return `None` for SpacePoint platform callers (unrestricted across team
    members), or the caller's `organization_id` for partner organization callers.
    """
    if any(r in current_user.role_values for r in _PLATFORM_SCOPE_ROLES):
        return None
    if "organization" not in current_user.role_values and await user_has_any_ops_grant(db, current_user):
        return None
    org = await resolve_user_organization(db, current_user)
    if org is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No organization context",
        )
    return org.id


def _eligible_cc_users_stmt(org_id: uuid.UUID | None, q: str | None = None):
    stmt = select(User).where(
        User.status == "active",
        User.email.isnot(None),
        func.trim(User.email) != "",
        is_team_member_sql(User),
    )
    if org_id is not None:
        stmt = stmt.where(_org_member_sql(org_id, User))
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), User.email.ilike(like)))
    return stmt


async def list_cc_recipients(
    db: AsyncSession,
    current_user: User,
    *,
    q: str | None = None,
    limit: int = 200,
) -> list[dict]:
    """List eligible team members the caller may CC on invitation emails."""
    org_id = await resolve_cc_scope_org_id(db, current_user)
    stmt = (
        _eligible_cc_users_stmt(org_id, q=q)
        .order_by(func.lower(User.full_name), func.lower(User.email))
        .limit(limit)
    )
    users = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "roles": [r for r in u.role_values if r not in ("student", "applicant", "bd_applicant")],
            "org_roles": list(getattr(u, "org_roles", None) or ([] if not u.org_role else [u.org_role])),
        }
        for u in users
    ]


async def resolve_cc_emails(
    db: AsyncSession,
    current_user: User,
    cc_user_ids: Sequence[uuid.UUID] | None,
) -> list[str]:
    """Validate requested `cc_user_ids` in a single SQL query against the
    caller's tenant scope and team-member role rule, returning deduplicated
    email addresses.
    """
    if not cc_user_ids:
        return []

    unique_ids: list[uuid.UUID] = []
    seen_ids: set[uuid.UUID] = set()
    for uid in cc_user_ids:
        if uid not in seen_ids:
            seen_ids.add(uid)
            unique_ids.append(uid)

    if len(unique_ids) > MAX_CC_RECIPIENTS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"You can CC at most {MAX_CC_RECIPIENTS} team members at a time.",
        )

    org_id = await resolve_cc_scope_org_id(db, current_user)
    stmt = _eligible_cc_users_stmt(org_id).where(User.id.in_(unique_ids))
    users = (await db.execute(stmt)).scalars().all()
    by_id = {u.id: u for u in users}

    missing = [str(uid) for uid in unique_ids if uid not in by_id]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="One or more selected CC recipients are not eligible team members.",
        )

    emails: list[str] = []
    seen_emails: set[str] = set()
    for uid in unique_ids:
        addr = (by_id[uid].email or "").strip()
        if addr and addr.lower() not in seen_emails:
            seen_emails.add(addr.lower())
            emails.append(addr)
    return emails


def parse_cc_user_ids_form(raw: str | None) -> list[uuid.UUID]:
    """Parse multipart Form field `cc_user_ids` (JSON array or comma-separated UUIDs)."""
    if not raw or not raw.strip():
        return []
    text = raw.strip()
    items: list[str]
    if text.startswith("["):
        import json

        try:
            parsed = json.loads(text)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Invalid cc_user_ids format",
            ) from exc
        if not isinstance(parsed, list):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="cc_user_ids must be a list of user IDs",
            )
        items = [str(v).strip() for v in parsed if v is not None and str(v).strip()]
    else:
        items = [part.strip() for part in text.split(",") if part.strip()]

    out: list[uuid.UUID] = []
    for item in items:
        try:
            out.append(uuid.UUID(item))
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid CC user ID: {item}",
            ) from exc
    return out


async def send_invitation_cc_summary_email(
    *,
    cc_emails: Sequence[str],
    cohort_name: str,
    action_label: str,
    recipients: Sequence[CcRecipientSummaryRow],
    sent_items: Sequence[str],
    actor_name: str | None = None,
    program_name: str | None = None,
) -> int:
    """Send one clean summary email to each CC'd team member instead of copying
    them onto 10-30 individual participant emails. Returns the number of CC
    summary emails sent successfully.
    """
    clean_cc = [e.strip() for e in cc_emails if e and e.strip()]
    if not clean_cc or not recipients:
        return 0

    count = len(recipients)
    noun = "participant" if count == 1 else "participants"
    subject = f"Invitation Summary — {cohort_name} ({count} {noun})"

    has_teams = any(r.team_name for r in recipients)
    sent_summary = ", ".join(sent_items) if sent_items else "Invitations"

    header_cells = (
        '<th style="text-align:left;padding:8px 10px;border-bottom:1px solid #D7D2CB;font-size:12px;color:#653F84;">Name</th>'
        '<th style="text-align:left;padding:8px 10px;border-bottom:1px solid #D7D2CB;font-size:12px;color:#653F84;">Email</th>'
    )
    if has_teams:
        header_cells += '<th style="text-align:left;padding:8px 10px;border-bottom:1px solid #D7D2CB;font-size:12px;color:#653F84;">Team</th>'

    rows_html_parts: list[str] = []
    for r in recipients:
        team_cell = (
            f'<td style="padding:8px 10px;border-bottom:1px solid #EAE6DF;font-size:13px;color:#140D21;">{escape(r.team_name or "—")}</td>'
            if has_teams
            else ""
        )
        rows_html_parts.append(
            "<tr>"
            f'<td style="padding:8px 10px;border-bottom:1px solid #EAE6DF;font-size:13px;color:#140D21;">{escape(r.name or "—")}</td>'
            f'<td style="padding:8px 10px;border-bottom:1px solid #EAE6DF;font-size:13px;color:#4A3A60;">{escape(r.email or "—")}</td>'
            f"{team_cell}"
            "</tr>"
        )

    program_line = f"<p style=\"margin:4px 0;font-size:14px;color:#4A3A60;\"><strong>Program:</strong> {escape(program_name)}</p>" if program_name else ""
    actor_line = f"<p style=\"margin:4px 0;font-size:14px;color:#4A3A60;\"><strong>Sent by:</strong> {escape(actor_name)}</p>" if actor_name else ""

    body = (
        '<div style="font-family:Inter,Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px;background:#F6F4F0;color:#140D21;border:1px solid #D7D2CB;border-radius:10px;">'
        f'<h2 style="margin:0 0 12px 0;font-size:18px;color:#231134;">{escape(action_label)}</h2>'
        f"{program_line}"
        f'<p style="margin:4px 0;font-size:14px;color:#4A3A60;"><strong>Cohort:</strong> {escape(cohort_name)}</p>'
        f'<p style="margin:4px 0;font-size:14px;color:#4A3A60;"><strong>Emails dispatched:</strong> {escape(sent_summary)}</p>'
        f"{actor_line}"
        f'<p style="margin:12px 0 8px 0;font-size:14px;color:#140D21;"><strong>Invited {noun} ({count}):</strong></p>'
        '<table style="width:100%;border-collapse:collapse;background:#FFFFFF;border:1px solid #D7D2CB;border-radius:10px;">'
        f"<thead><tr>{header_cells}</tr></thead>"
        f'<tbody>{"".join(rows_html_parts)}</tbody>'
        "</table>"
        '<p style="margin:16px 0 0 0;font-size:12px;color:#653F84;">Password setup links are sent privately to participants and are never included in CC copies.</p>'
        '<p style="margin:12px 0 0 0;font-size:13px;color:#4A3A60;">— SpacePoint</p>'
        "</div>"
    )

    sent_count = 0
    for addr in clean_cc:
        ok = await try_send_email(addr, subject, body, html=True)
        if ok:
            sent_count += 1
    return sent_count
