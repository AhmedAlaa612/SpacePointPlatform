"""Admin management router for the website Program Estimator:
- Funnel analytics & stage-by-stage drop-off telemetry
- Estimator requests (Proposal & 15-min Call leads) + Portal Letterhead PDF export
- Audience Groups & Step-2 onboarding goals CRUD
- Programs & Cohort Price Ladders CRUD
- Case Study audience group & program mapping
"""

from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_website_admin
from app.db.session import get_db
from app.models.website_case_study import WebsiteCaseStudy
from app.models.website_estimator import WebsiteAudienceGroup, WebsiteEstimatorProgram
from app.models.website_newsletter import WebsiteLead
from app.schemas.website_case_study import WebsiteCaseStudyOut
from app.schemas.website_estimator import (
    AudienceGroupCreate,
    AudienceGroupOut,
    AudienceGroupUpdate,
    CaseStudyMappingUpdateIn,
    EstimatorAnalyticsOut,
    EstimatorProgramCreate,
    EstimatorProgramOut,
    EstimatorProgramUpdate,
    EstimatorRequestUpdateIn,
)
from app.schemas.website_newsletter import LeadOut
from app.services.website_estimator import (
    build_estimator_analytics,
    ensure_estimator_seeded,
    render_estimate_request_pdf,
)


router = APIRouter(
    prefix="/website/estimator",
    tags=["admin-website-estimator"],
    dependencies=[Depends(require_website_admin)],
)

ALLOWED_REQUEST_STATUSES = {"new", "proposal_sent", "call_booked", "won", "lost"}


@router.get("/analytics", response_model=EstimatorAnalyticsOut)
async def get_estimator_analytics(
    days: int = Query(default=30, ge=1, le=365),
    audience_slugs: Optional[list[str]] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    await ensure_estimator_seeded(db)
    clean_slugs = [s.strip() for s in (audience_slugs or []) if s and s.strip()]
    return await build_estimator_analytics(
        db,
        days=days,
        audience_slugs=clean_slugs or None,
    )


@router.get("/requests", response_model=list[LeadOut])
async def list_estimator_requests(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    request_mode: Optional[str] = Query(default=None),
    audience_slug: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(WebsiteLead)
        .where(WebsiteLead.lead_type == "estimator")
        .order_by(WebsiteLead.created_at.desc())
    )
    if status_filter:
        stmt = stmt.where(WebsiteLead.status == status_filter)
    if request_mode:
        stmt = stmt.where(WebsiteLead.request_mode == request_mode)
    if audience_slug:
        stmt = stmt.where(WebsiteLead.audience_slug == audience_slug)
    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                WebsiteLead.organization_name.ilike(term),
                WebsiteLead.contact_name.ilike(term),
                WebsiteLead.email.ilike(term),
                WebsiteLead.reference_code.ilike(term),
                WebsiteLead.program_name.ilike(term),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    return rows


@router.patch("/requests/{lead_id}", response_model=LeadOut)
async def update_estimator_request(
    lead_id: UUID,
    body: EstimatorRequestUpdateIn,
    db: AsyncSession = Depends(get_db),
):
    lead = await db.get(WebsiteLead, lead_id)
    if not lead or lead.lead_type != "estimator":
        raise HTTPException(status_code=404, detail="Estimator request not found")

    if body.status is not None:
        if body.status not in ALLOWED_REQUEST_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid request status")
        lead.status = body.status
    if body.admin_notes is not None:
        lead.admin_notes = body.admin_notes
    lead.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(lead)
    return lead


@router.get("/requests/{lead_id}/pdf")
async def download_admin_estimator_request_pdf(
    lead_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    lead = await db.get(WebsiteLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Request not found")

    payload = {
        "reference_code": lead.reference_code or str(lead.id)[:8].upper(),
        "request_mode": lead.request_mode,
        "organization_name": lead.organization_name,
        "contact_name": lead.contact_name,
        "email": lead.email,
        "phone": lead.phone,
        "audience_label": lead.audience_label,
        "goal_text": lead.goal_text,
        "program_name": lead.program_name or "Custom Inquiry",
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
    fname = f"{payload['reference_code']}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.get("/audiences", response_model=list[AudienceGroupOut])
async def list_audience_groups(db: AsyncSession = Depends(get_db)):
    await ensure_estimator_seeded(db)
    return (
        await db.execute(
            select(WebsiteAudienceGroup).order_by(
                WebsiteAudienceGroup.display_order.asc(),
                WebsiteAudienceGroup.title.asc(),
            )
        )
    ).scalars().all()


@router.post("/audiences", response_model=AudienceGroupOut, status_code=status.HTTP_201_CREATED)
async def create_audience_group(
    body: AudienceGroupCreate,
    db: AsyncSession = Depends(get_db),
):
    exists = await db.scalar(
        select(WebsiteAudienceGroup.id).where(WebsiteAudienceGroup.slug == body.slug.strip())
    )
    if exists:
        raise HTTPException(status_code=409, detail="Audience group slug already exists")
    data = body.model_dump()
    data["slug"] = data["slug"].strip()
    row = WebsiteAudienceGroup(**data)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.put("/audiences/{audience_id}", response_model=AudienceGroupOut)
async def update_audience_group(
    audience_id: UUID,
    body: AudienceGroupUpdate,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteAudienceGroup, audience_id)
    if not row:
        raise HTTPException(status_code=404, detail="Audience group not found")
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(row, k, v)
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/audiences/{audience_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_audience_group(
    audience_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteAudienceGroup, audience_id)
    if not row:
        raise HTTPException(status_code=404, detail="Audience group not found")
    await db.delete(row)
    await db.commit()


@router.get("/programs", response_model=list[EstimatorProgramOut])
async def list_estimator_programs(db: AsyncSession = Depends(get_db)):
    await ensure_estimator_seeded(db)
    return (
        await db.execute(
            select(WebsiteEstimatorProgram).order_by(
                WebsiteEstimatorProgram.display_order.asc(),
                WebsiteEstimatorProgram.name.asc(),
            )
        )
    ).scalars().all()


@router.post("/programs", response_model=EstimatorProgramOut, status_code=status.HTTP_201_CREATED)
async def create_estimator_program(
    body: EstimatorProgramCreate,
    db: AsyncSession = Depends(get_db),
):
    exists = await db.scalar(
        select(WebsiteEstimatorProgram.id).where(WebsiteEstimatorProgram.slug == body.slug.strip())
    )
    if exists:
        raise HTTPException(status_code=409, detail="Program slug already exists")
    data = body.model_dump()
    data["slug"] = data["slug"].strip()
    row = WebsiteEstimatorProgram(**data)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.put("/programs/{program_id}", response_model=EstimatorProgramOut)
async def update_estimator_program(
    program_id: UUID,
    body: EstimatorProgramUpdate,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteEstimatorProgram, program_id)
    if not row:
        raise HTTPException(status_code=404, detail="Estimator program not found")
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(row, k, v)
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/programs/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_estimator_program(
    program_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteEstimatorProgram, program_id)
    if not row:
        raise HTTPException(status_code=404, detail="Estimator program not found")
    await db.delete(row)
    await db.commit()


@router.put("/case-studies/{case_study_id}/mapping", response_model=WebsiteCaseStudyOut)
async def update_case_study_mapping(
    case_study_id: UUID,
    body: CaseStudyMappingUpdateIn,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteCaseStudy, case_study_id)
    if not row:
        raise HTTPException(status_code=404, detail="Case study not found")
    row.audience_groups = body.audience_groups
    if body.age_groups is not None:
        row.age_groups = body.age_groups
    row.mapped_program_slug = body.mapped_program_slug
    row.default_participants = body.default_participants
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return row
