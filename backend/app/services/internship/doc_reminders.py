"""Intern document completion checks and personalized reminder dispatch.

Evaluates each intern across:
- Internship Letter signature (`InternProfile.letter_path` + `letter_signed_at`)
- CV / Resume (across `RoleRequest`, `ApplicantProfile`, `Application`, and Personal Vault)
- Mandatory Personal Vault documents (Emirates ID, Passport, Personal Picture,
  Clearance Document 1, Clearance Document 2)
"""

from __future__ import annotations

import logging
from typing import Sequence
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.application import Application
from app.models.instructors.applicant_profile import ApplicantProfile
from app.models.instructors.instructor_document import InstructorDocument
from app.models.internship import InternProfile, RoleRequest
from app.models.user import User
from app.services.documents.user_zip import _normalize_category
from app.services.email import send_intern_documents_reminder_email
from app.services.notification import create_notification as notify

logger = logging.getLogger(__name__)

INTERN_DOCS_REMINDER_NOTIFICATION_TYPE = "intern_docs_reminder"

REQUIRED_VAULT_DOCS: list[tuple[str, str]] = [
    ("emirates_id", "Emirates ID / National ID"),
    ("passport", "Passport"),
    ("photo", "Personal Picture"),
    ("clearance_1", "Clearance Document 1"),
    ("clearance_2", "Clearance Document 2"),
]


async def evaluate_intern_documents_status(
    db: AsyncSession,
    users: Sequence[User],
) -> dict[UUID, dict]:
    """Batch-evaluate missing internship documents for a list of users."""
    if not users:
        return {}

    user_ids = [u.id for u in users]

    ip_map = {
        ip.user_id: ip
        for ip in (
            await db.execute(select(InternProfile).where(InternProfile.user_id.in_(user_ids)))
        ).scalars().all()
    }

    # Personal Vault categories uploaded per user
    vault_cats: dict[UUID, set[str]] = {uid: set() for uid in user_ids}
    v_rows = (
        await db.execute(select(InstructorDocument).where(InstructorDocument.user_id.in_(user_ids)))
    ).scalars().all()
    for doc in v_rows:
        cat = _normalize_category(doc.document_type or "other")
        vault_cats.setdefault(doc.user_id, set()).add(cat)

    # CVs across ApplicantProfile, RoleRequest, and Application
    has_cv_ids: set[UUID] = {uid for uid, cats in vault_cats.items() if "cv" in cats}

    ap_rows = (
        await db.execute(
            select(ApplicantProfile.user_id, ApplicantProfile.cv_path).where(
                ApplicantProfile.user_id.in_(user_ids)
            )
        )
    ).all()
    for uid, cv_path in ap_rows:
        if cv_path:
            has_cv_ids.add(uid)

    rr_rows = (
        await db.execute(
            select(RoleRequest.requester_user_id, RoleRequest.details).where(
                RoleRequest.requester_user_id.in_(user_ids)
            )
        )
    ).all()
    for uid, details in rr_rows:
        d = details or {}
        if d.get("cv_path") or d.get("cv_url"):
            has_cv_ids.add(uid)

    emails = {(u.email or "").strip().lower() for u in users if u.email}
    app_cv_emails: set[str] = set()
    if emails:
        app_rows = (
            await db.execute(
                select(Application.email, Application.cv_path, Application.cv_url).where(
                    func.lower(Application.email).in_(emails)
                )
            )
        ).all()
        for em, cv_path, cv_url in app_rows:
            if em and (cv_path or cv_url):
                app_cv_emails.add(em.strip().lower())

    result: dict[UUID, dict] = {}
    for u in users:
        ip = ip_map.get(u.id)
        unsigned_letter = bool(ip and ip.letter_path and ip.letter_signed_at is None)
        has_cv = (u.id in has_cv_ids) or (
            bool(u.email) and u.email.strip().lower() in app_cv_emails
        )
        missing_cv = not has_cv

        cats = vault_cats.get(u.id, set())
        missing_vault_docs: list[str] = []
        for cat_key, label in REQUIRED_VAULT_DOCS:
            if cat_key not in cats:
                missing_vault_docs.append(label)

        missing_items: list[str] = []
        if unsigned_letter:
            missing_items.append("Sign your Internship Letter")
        if missing_cv:
            missing_items.append("Upload your CV / Resume")
        for label in missing_vault_docs:
            missing_items.append(f"Upload {label}")

        result[u.id] = {
            "unsigned_letter": unsigned_letter,
            "missing_cv": missing_cv,
            "missing_vault_docs": missing_vault_docs,
            "missing_items": missing_items,
            "is_complete": len(missing_items) == 0,
        }

    return result


async def send_intern_docs_reminders(
    db: AsyncSession,
    users: Sequence[User],
) -> dict[str, int]:
    """Send personalized email + in-app notification to each intern with missing items.
    Skips interns who have already completed everything."""
    statuses = await evaluate_intern_documents_status(db, users)
    sent_count = 0
    skipped_count = 0
    failed_count = 0

    for u in users:
        st = statuses.get(u.id)
        if not st or st["is_complete"]:
            skipped_count += 1
            continue

        missing_items: list[str] = st["missing_items"]
        summary_text = "; ".join(missing_items[:3])
        if len(missing_items) > 3:
            summary_text += f" (+{len(missing_items) - 3} more)"

        email_ok = True
        if u.email:
            email_ok = await send_intern_documents_reminder_email(
                u.email,
                u.full_name or "Intern",
                missing_items,
            )

        await notify(
            db,
            u.id,
            "Complete Your Internship Documents",
            f"Pending: {summary_text}",
            type=INTERN_DOCS_REMINDER_NOTIFICATION_TYPE,
            link="/documents",
        )

        if email_ok:
            sent_count += 1
        else:
            failed_count += 1

    return {
        "sent_count": sent_count,
        "skipped_count": skipped_count,
        "failed_count": failed_count,
        "total_checked": len(users),
    }
