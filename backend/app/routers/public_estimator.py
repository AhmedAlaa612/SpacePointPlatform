"""Public Program Estimator endpoints — no auth required.

Serves admin-configured audience groups, programs & cohort discount ladders,
and mapped case studies; ingests anonymous funnel drop-off telemetry; and
renders SpacePoint Portal Letterhead PDF estimate sheets.
"""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models.website_case_study import WebsiteCaseStudy
from app.models.website_estimator import (
    WebsiteAudienceGroup,
    WebsiteEstimatorEvent,
    WebsiteEstimatorProgram,
)
from app.models.website_newsletter import WebsiteLead
from app.schemas.website_estimator import (
    EstimatePdfRequestIn,
    EstimatorEventIn,
    PublicEstimatorConfigOut,
)
from app.services.website_estimator import (
    AGE_GROUPS,
    LANGUAGES,
    LOCATIONS,
    SCHEDULES,
    ensure_estimator_seeded,
    render_estimate_request_pdf,
)


router = APIRouter(prefix="/public/website", tags=["public-estimator"])

ALLOWED_EVENTS = {
    "flow_started",
    "onboarding_completed",
    "estimate_viewed",
    "form_opened",
    "submitted",
    "program_configured",
}


@router.get("/estimator-config", response_model=PublicEstimatorConfigOut)
async def get_public_estimator_config(db: AsyncSession = Depends(get_db)):
    aud_count = (await db.execute(select(WebsiteAudienceGroup.id))).first()
    prog_count = (await db.execute(select(WebsiteEstimatorProgram.id))).first()
    if aud_count is None or prog_count is None:
        await ensure_estimator_seeded(db)

    audiences = (
        await db.execute(
            select(WebsiteAudienceGroup)
            .where(WebsiteAudienceGroup.is_active.is_(True))
            .order_by(WebsiteAudienceGroup.display_order.asc(), WebsiteAudienceGroup.title.asc())
        )
    ).scalars().all()

    programs = (
        await db.execute(
            select(WebsiteEstimatorProgram)
            .where(WebsiteEstimatorProgram.is_active.is_(True))
            .order_by(WebsiteEstimatorProgram.display_order.asc(), WebsiteEstimatorProgram.name.asc())
        )
    ).scalars().all()

    case_studies = (
        await db.execute(
            select(WebsiteCaseStudy)
            .where(WebsiteCaseStudy.is_published.is_(True))
            .order_by(WebsiteCaseStudy.display_order.asc(), WebsiteCaseStudy.created_at.desc())
        )
    ).scalars().all()

    return {
        "audiences": audiences,
        "programs": programs,
        "case_studies": case_studies,
        "age_groups": AGE_GROUPS,
        "languages": LANGUAGES,
        "locations": LOCATIONS,
        "schedules": SCHEDULES,
    }


@router.post("/estimator-events", status_code=status.HTTP_201_CREATED)
async def record_public_estimator_event(
    body: EstimatorEventIn,
    db: AsyncSession = Depends(get_db),
):
    if body.event_type not in ALLOWED_EVENTS:
        raise HTTPException(status_code=400, detail="Invalid estimator event_type")

    ev = WebsiteEstimatorEvent(
        session_id=body.session_id.strip(),
        event_type=body.event_type,
        audience_slug=body.audience_slug,
        goal_id=body.goal_id,
        program_slug=body.program_slug,
        participants=body.participants,
        age_group=body.age_group,
        cohorts=body.cohorts,
        request_mode=body.request_mode,
        metadata_json=body.metadata or {},
    )
    db.add(ev)
    await db.commit()
    return {"recorded": True}


@router.post("/estimate-pdf")
async def generate_estimate_pdf_preview(body: EstimatePdfRequestIn):
    pdf_bytes = render_estimate_request_pdf(body.model_dump())
    filename = f"{body.reference_code or 'spacepoint-estimate'}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/leads/{reference_code}/pdf")
async def download_public_lead_pdf(
    reference_code: str,
    db: AsyncSession = Depends(get_db),
):
    lead = (
        await db.execute(
            select(WebsiteLead).where(WebsiteLead.reference_code == reference_code.strip())
        )
    ).scalars().first()
    if not lead:
        raise HTTPException(status_code=404, detail="Request not found")

    payload = {
        "reference_code": lead.reference_code,
        "request_mode": lead.request_mode,
        "organization_name": lead.organization_name,
        "contact_name": lead.contact_name,
        "email": lead.email,
        "phone": lead.phone,
        "audience_label": lead.audience_label,
        "goal_text": lead.goal_text,
        "program_name": lead.program_name,
        "participants": lead.participants,
        "age_group": lead.age_group,
        "language": lead.language,
        "location_pref": lead.location_pref,
        "preferred_start": lead.preferred_start,
        "schedule_pref": lead.schedule_pref,
        "cohorts": lead.cohorts,
        "estimated_total_aed": lead.estimated_total_aed,
        "per_participant_aed": lead.per_participant_aed,
        "estimated_list_total_aed": lead.estimated_list_total_aed,
        "kits_needed": lead.kits_needed,
        "instructors_label": lead.instructors_label,
        "created_at": lead.created_at.isoformat() if lead.created_at else None,
        "duration": (lead.snapshot or {}).get("duration") if isinstance(lead.snapshot, dict) else None,
        "basis": (lead.snapshot or {}).get("basis") if isinstance(lead.snapshot, dict) else None,
    }
    pdf_bytes = render_estimate_request_pdf(payload)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{lead.reference_code}.pdf"'},
    )
