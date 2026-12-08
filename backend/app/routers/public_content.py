"""Public website content endpoints — no auth required.

Step 4 — FAQs, Media Coverage & Monthly Newsletters: the marketing site
reads active FAQs, press clippings, and newsletter issues here, and
collects newsletter subscribers (deduplicated into website_leads).
"""

import asyncio
import logging

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models.user import User, UserRole
from app.models.website_config import WebsiteConfig
from app.models.website_estimator import WebsiteEstimatorEvent
from app.models.website_faq import WebsiteFaq
from app.models.website_media import MediaClipping
from app.models.website_newsletter import Newsletter, WebsiteLead
from app.schemas.website_faq import FaqOut
from app.schemas.website_media import MediaClippingOut
from app.schemas.website_newsletter import (
    LeadCreateIn,
    LeadOut,
    NewsletterOut,
    NewsletterSubscribeIn,
)
from app.services.email import send_email
from app.services.inventory.clients import ensure_contact_lead_or_client
from app.services.notification import create_notification
from app.services.website_estimator import generate_reference_code

router = APIRouter(prefix="/public", tags=["public-content"])
logger = logging.getLogger(__name__)
_background_email_tasks: set[asyncio.Task] = set()


async def _send_lead_emails(recipients: list[str], subject: str, body: str) -> None:
    """Deliver lead notification emails concurrently in the background."""
    if not recipients:
        return
    results = await asyncio.gather(
        *(send_email(to=dest, subject=subject, body=body, html=False) for dest in recipients),
        return_exceptions=True,
    )
    for dest, res in zip(recipients, results):
        if isinstance(res, Exception):
            logger.warning("Failed to send lead notification email to %s: %s", dest, res)


async def flush_pending_lead_emails() -> None:
    """Wait for any in-flight background lead email tasks (primarily for tests)."""
    if _background_email_tasks:
        await asyncio.gather(*list(_background_email_tasks), return_exceptions=True)


async def _active_list(db: AsyncSession, model, out_model):
    """Active rows ordered for display; unmigrated (fresh table) reads as
    an empty list rather than a 500 so the marketing site's fallback
    content stays in charge."""
    try:
        rows = (
            await db.execute(
                select(model)
                .where(model.is_active.is_(True))
                .order_by(model.display_order, model.created_at)
            )
        ).scalars().all()
    except Exception:
        return []
    return [out_model.model_validate(r) for r in rows]


@router.get("/faqs", response_model=list[FaqOut])
async def list_public_faqs(db: AsyncSession = Depends(get_db)):
    return await _active_list(db, WebsiteFaq, FaqOut)


@router.get("/media", response_model=list[MediaClippingOut])
async def list_public_media(db: AsyncSession = Depends(get_db)):
    return await _active_list(db, MediaClipping, MediaClippingOut)


@router.get("/newsletters", response_model=list[NewsletterOut])
async def list_public_newsletters(db: AsyncSession = Depends(get_db)):
    return await _active_list(db, Newsletter, NewsletterOut)


@router.post("/newsletter/subscribe", response_model=LeadOut)
async def subscribe_newsletter(body: NewsletterSubscribeIn, db: AsyncSession = Depends(get_db)):
    """Idempotent subscribe: a repeat signup for the same email returns
    the existing row instead of creating a duplicate."""
    email = body.email.strip().lower()
    existing = (
        await db.execute(
            select(WebsiteLead).where(
                func.lower(WebsiteLead.email) == email,
                WebsiteLead.lead_type == "newsletter",
            )
        )
    ).scalars().first()
    if existing is not None:
        return existing
    row = WebsiteLead(email=email, lead_type="newsletter", status="new")
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.post("/leads")
async def create_public_lead(body: LeadCreateIn, db: AsyncSession = Depends(get_db)):
    """Capture a public contact/workshop/estimator inquiry into website_leads and
    forward it by email to the configured SpacePoint support address."""
    email = body.email.strip().lower()
    lead_type = (body.lead_type or "inquiry").strip()[:32]
    details = body.details if isinstance(body.details, dict) else {}

    is_estimator = lead_type == "estimator" or any(
        val is not None
        for val in (
            body.program_slug,
            body.audience_slug,
            body.request_mode,
            body.estimated_total_aed,
        )
    )
    reference_code = await generate_reference_code(db) if is_estimator else None

    linked_contact_id = None
    if is_estimator:
        contact = await ensure_contact_lead_or_client(
            db,
            full_name=body.contact_name or body.organization_name or email,
            email=email,
            phone=body.phone,
            organization_name=body.organization_name,
            source="program_estimator",
        )
        linked_contact_id = contact.id

    row = WebsiteLead(
        contact_id=linked_contact_id,
        labels=[],
        email=email,
        lead_type="estimator" if is_estimator else lead_type,
        status="new",
        reference_code=reference_code,
        request_mode=body.request_mode or details.get("request_mode"),
        contact_name=body.contact_name,
        organization_name=body.organization_name,
        phone=body.phone,
        audience_slug=body.audience_slug or details.get("audience_slug"),
        audience_label=body.audience_label or details.get("audience_label"),
        goal_text=body.goal_text or details.get("goal_text"),
        program_slug=body.program_slug or details.get("program_slug"),
        program_name=body.program_name or body.program_interest or details.get("program_name"),
        participants=body.participants if body.participants is not None else details.get("participants"),
        age_group=body.age_group or details.get("age_group"),
        language=body.language or details.get("language"),
        location_pref=body.location_pref or details.get("location_pref"),
        preferred_start=body.preferred_start or details.get("preferred_start"),
        schedule_pref=body.schedule_pref or details.get("schedule_pref"),
        cohorts=body.cohorts if body.cohorts is not None else details.get("cohorts"),
        estimated_total_aed=(
            body.estimated_total_aed
            if body.estimated_total_aed is not None
            else details.get("estimated_total_aed")
        ),
        per_participant_aed=(
            body.per_participant_aed
            if body.per_participant_aed is not None
            else details.get("per_participant_aed")
        ),
        estimated_list_total_aed=(
            body.estimated_list_total_aed
            if body.estimated_list_total_aed is not None
            else details.get("estimated_list_total_aed")
        ),
        kits_needed=(
            body.kits_needed if body.kits_needed is not None else details.get("kits_needed")
        ),
        instructors_label=body.instructors_label or details.get("instructors_label"),
        session_id=body.session_id or details.get("session_id"),
        snapshot=details,
    )
    db.add(row)

    if is_estimator and row.session_id:
        db.add(
            WebsiteEstimatorEvent(
                session_id=row.session_id,
                event_type="submitted",
                audience_slug=row.audience_slug,
                program_slug=row.program_slug,
                participants=row.participants,
                age_group=row.age_group,
                cohorts=row.cohorts,
                request_mode=row.request_mode,
                metadata_json={"reference_code": reference_code},
            )
        )

    await db.commit()
    await db.refresh(row)

    # Resolve recipient email from WebsiteConfig (defaults to info@spacepoint.ae)
    cfg = (await db.execute(select(WebsiteConfig).where(WebsiteConfig.id == 1))).scalars().first()
    recipient = (cfg.contact_email if cfg and cfg.contact_email else "info@spacepoint.ae").strip()

    msg_text = str(details.get("message") or "")
    label = row.program_name or body.program_interest or "New Inquiry"
    mode_label = "15-Min Call" if row.request_mode == "call" else "Proposal Request"
    subject = f"[SpacePoint Website] {label} — {body.contact_name or email}"
    lines = [
        f"New website {row.lead_type} received:",
        f"Reference: {reference_code}" if reference_code else "",
        f"Mode: {row.request_mode or 'inquiry'}",
        "",
        f"Name: {body.contact_name or '—'}",
        f"Email: {email}",
        f"Phone: {body.phone or '—'}",
        f"Organization: {body.organization_name or '—'}",
        f"Audience: {row.audience_label or row.audience_slug or '—'}",
        f"Program: {label}",
        f"Participants: {row.participants or '—'} ({row.cohorts or 1} cohort(s))",
        f"Age Group: {row.age_group or '—'} | Language: {row.language or '—'}",
        f"Location: {row.location_pref or '—'} | Start: {row.preferred_start or 'Flexible'}",
        f"Estimated Total: AED {row.estimated_total_aed:,} (excl. VAT)" if row.estimated_total_aed else "",
        "",
        "Goal / Notes:",
        row.goal_text or msg_text or "—",
    ]
    email_body = "\n".join([ln for ln in lines if ln != ""])

    admin_emails = {recipient.lower()} if recipient else set()
    if is_estimator:
        active_users = (
            await db.execute(select(User).where(User.status == "active"))
        ).scalars().all()
        notif_title = f"New Estimator {mode_label}: {reference_code or ''}".strip()
        who = row.organization_name or row.contact_name or email
        est_part = f", AED {row.estimated_total_aed:,}" if row.estimated_total_aed else ""
        notif_body = f"{who} requested {label} ({row.participants or '—'} participants{est_part})."
        for u in active_users:
            roles = getattr(u, "role_values", set())
            if UserRole.admin.value in roles or UserRole.operations.value in roles:
                await create_notification(
                    db,
                    user_id=u.id,
                    title=notif_title,
                    body=notif_body,
                    type="estimator_request",
                    link="/operations/website/estimator",
                )
                u_email = (u.email or "").strip().lower()
                if u_email and not u_email.endswith("@spacepoint.local"):
                    admin_emails.add(u_email)
        await db.commit()

    if admin_emails:
        task = asyncio.create_task(
            _send_lead_emails(sorted(admin_emails), subject, email_body)
        )
        _background_email_tasks.add(task)
        task.add_done_callback(_background_email_tasks.discard)

    return {
        "success": True,
        "message": "Inquiry received",
        "id": str(row.id),
        "reference_code": row.reference_code,
    }
