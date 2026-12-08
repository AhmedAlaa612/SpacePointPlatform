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
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_website_admin
from app.db.session import get_db
from app.models.inventory.commercial_document import CommercialDocument
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.website_case_study import WebsiteCaseStudy
from app.models.website_estimator import WebsiteAudienceGroup, WebsiteEstimatorProgram
from app.models.website_newsletter import WebsiteLead
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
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
    EstimatorRequestCreateIn,
    EstimatorRequestUpdateIn,
)
from app.schemas.website_newsletter import LeadOut
from app.services.inventory.clients import (
    ensure_contact_lead_or_client,
    promote_contact_to_client,
)
from app.services.website_estimator import (
    build_estimator_analytics,
    ensure_estimator_seeded,
    generate_reference_code,
    render_estimate_request_pdf,
)


router = APIRouter(
    prefix="/website/estimator",
    tags=["admin-website-estimator"],
)

ALLOWED_REQUEST_STATUSES = {"new", "proposal_sent", "call_booked", "won", "lost", "closed"}


def _clean_labels(raw: list[str] | None) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in raw or []:
        clean = str(item).strip()[:40]
        if clean and clean.lower() not in seen:
            seen.add(clean.lower())
            out.append(clean)
    return out


def _serialize_lead(row: WebsiteLead, doc_count: int = 0) -> LeadOut:
    data = LeadOut.model_validate(row)
    return data.model_copy(
        update={
            "labels": list(row.labels or []),
            "document_count": doc_count,
        }
    )


@router.get(
    "/analytics",
    response_model=EstimatorAnalyticsOut,
    dependencies=[Depends(require_website_admin)],
)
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


@router.get(
    "/requests/paged",
    response_model=PaginatedResponse[LeadOut],
    dependencies=[Depends(require_inventory_manage)],
)
async def list_estimator_requests_paged(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    request_mode: Optional[str] = Query(default=None),
    audience_slug: Optional[str] = Query(default=None),
    contact_id: Optional[UUID] = Query(default=None),
    search: Optional[str] = Query(default=None),
    label: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
):
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = select(WebsiteLead).where(WebsiteLead.lead_type == "estimator")
    if status_filter:
        stmt = stmt.where(WebsiteLead.status == status_filter)
    if request_mode:
        stmt = stmt.where(WebsiteLead.request_mode == request_mode)
    if audience_slug:
        stmt = stmt.where(WebsiteLead.audience_slug == audience_slug)
    if contact_id:
        stmt = stmt.where(WebsiteLead.contact_id == contact_id)
    if search and search.strip():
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
    if label and label.strip():
        want = label.strip().lower()
        all_rows = list(
            (await db.execute(stmt.order_by(WebsiteLead.created_at.desc()))).scalars().all()
        )
        filtered = [
            r for r in all_rows if any((lbl or "").lower() == want for lbl in (r.labels or []))
        ]
        total = len(filtered)
        rows = filtered[offset : offset + safe_size]
    else:
        total = int(
            (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
        )
        rows = list(
            (
                await db.execute(
                    stmt.order_by(WebsiteLead.created_at.desc()).offset(offset).limit(safe_size)
                )
            ).scalars().all()
        )
    doc_counts: dict[UUID, int] = {}
    if rows:
        lead_ids = [r.id for r in rows]
        counts_rows = (
            await db.execute(
                select(CommercialDocument.website_lead_id, func.count(CommercialDocument.id))
                .where(CommercialDocument.website_lead_id.in_(lead_ids))
                .group_by(CommercialDocument.website_lead_id)
            )
        ).all()
        doc_counts = {lid: int(cnt) for lid, cnt in counts_rows if lid}
    items = [_serialize_lead(r, doc_counts.get(r.id, 0)) for r in rows]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get(
    "/requests",
    response_model=list[LeadOut],
    dependencies=[Depends(require_inventory_manage)],
)
async def list_estimator_requests(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    request_mode: Optional[str] = Query(default=None),
    audience_slug: Optional[str] = Query(default=None),
    contact_id: Optional[UUID] = Query(default=None),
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
    if contact_id:
        stmt = stmt.where(WebsiteLead.contact_id == contact_id)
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
    rows = list((await db.execute(stmt)).scalars().all())
    doc_counts: dict[UUID, int] = {}
    if rows:
        lead_ids = [r.id for r in rows]
        counts_rows = (
            await db.execute(
                select(CommercialDocument.website_lead_id, func.count(CommercialDocument.id))
                .where(CommercialDocument.website_lead_id.in_(lead_ids))
                .group_by(CommercialDocument.website_lead_id)
            )
        ).all()
        doc_counts = {lid: int(cnt) for lid, cnt in counts_rows if lid}
    return [_serialize_lead(r, doc_counts.get(r.id, 0)) for r in rows]


@router.post(
    "/requests",
    response_model=LeadOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_inventory_manage)],
)
async def create_estimator_request(
    body: EstimatorRequestCreateIn,
    db: AsyncSession = Depends(get_db),
):
    if body.status not in ALLOWED_REQUEST_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid request status")

    contact_id = body.contact_id
    contact_name = (body.contact_name or "").strip() or None
    email = (body.email or "").strip().lower() or None
    phone = (body.phone or "").strip() or None
    org_name = (body.organization_name or "").strip() or None

    if contact_id is not None:
        contact = await db.get(Contact, contact_id)
        if contact is None:
            raise HTTPException(status_code=404, detail="Selected client not found")
        contact_name = contact_name or contact.full_name
        email = email or (contact.email or "").strip().lower() or None
        phone = phone or contact.primary_phone_e164
        if not org_name and contact.organization_id:
            org = await db.get(Organization, contact.organization_id)
            if org:
                org_name = org.name_latin
    else:
        if not email and not contact_name:
            raise HTTPException(status_code=422, detail="Select a client or provide contact details")
        contact = await ensure_contact_lead_or_client(
            db,
            full_name=contact_name or org_name or (email or "Lead"),
            email=email,
            phone=phone,
            organization_name=org_name,
            source="program_request_manual",
        )
        contact_id = contact.id
        contact_name = contact_name or contact.full_name
        email = email or (contact.email or "").strip().lower() or None
        phone = phone or contact.primary_phone_e164

    ref_code = await generate_reference_code(db)
    per_part = (
        int(round(body.estimated_total_aed / body.participants))
        if body.estimated_total_aed and body.participants
        else None
    )
    row = WebsiteLead(
        contact_id=contact_id,
        labels=_clean_labels(body.labels),
        email=email or "",
        lead_type="estimator",
        status=body.status,
        reference_code=ref_code,
        request_mode=body.request_mode or "proposal",
        contact_name=contact_name,
        organization_name=org_name,
        phone=phone,
        audience_slug=body.audience_slug,
        audience_label=body.audience_label,
        goal_text=body.goal_text,
        program_slug=body.program_slug,
        program_name=(body.program_name or "").strip() or "Custom Training Program",
        participants=body.participants,
        cohorts=body.cohorts or 1,
        age_group=body.age_group,
        language=body.language,
        location_pref=body.location_pref,
        preferred_start=body.preferred_start,
        schedule_pref=body.schedule_pref,
        estimated_total_aed=body.estimated_total_aed,
        per_participant_aed=per_part,
        kits_needed=body.kits_needed,
        instructors_label=body.instructors_label,
        admin_notes=body.admin_notes,
        snapshot={},
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_lead(row, 0)


@router.get(
    "/requests/{lead_id}",
    response_model=LeadOut,
    dependencies=[Depends(require_inventory_manage)],
)
async def get_estimator_request(
    lead_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    lead = await db.get(WebsiteLead, lead_id)
    if not lead or lead.lead_type != "estimator":
        raise HTTPException(status_code=404, detail="Program request not found")
    doc_cnt = await db.scalar(
        select(func.count(CommercialDocument.id)).where(
            CommercialDocument.website_lead_id == lead.id
        )
    )
    return _serialize_lead(lead, int(doc_cnt or 0))


@router.patch(
    "/requests/{lead_id}",
    response_model=LeadOut,
    dependencies=[Depends(require_inventory_manage)],
)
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
    if body.labels is not None:
        lead.labels = _clean_labels(body.labels)
    if body.contact_id is not None:
        contact = await db.get(Contact, body.contact_id)
        if contact is None:
            raise HTTPException(status_code=404, detail="Selected client not found")
        lead.contact_id = contact.id
    elif lead.contact_id is None and (lead.email or lead.contact_name):
        # Backfill link for pre-update requests automatically on first touch
        linked = await ensure_contact_lead_or_client(
            db,
            full_name=lead.contact_name or lead.organization_name or lead.email or "Lead",
            email=lead.email or None,
            phone=lead.phone,
            organization_name=lead.organization_name,
            source="program_estimator",
        )
        lead.contact_id = linked.id
    if body.status == "won" and lead.contact_id is not None:
        c = await db.get(Contact, lead.contact_id)
        if c is not None:
            await promote_contact_to_client(db, c, source="program_request_won")
    for fld in (
        "contact_name",
        "organization_name",
        "phone",
        "program_name",
        "participants",
        "cohorts",
        "age_group",
        "language",
        "location_pref",
        "preferred_start",
        "schedule_pref",
        "estimated_total_aed",
    ):
        val = getattr(body, fld)
        if val is not None:
            setattr(lead, fld, val)
    if lead.estimated_total_aed and lead.participants:
        lead.per_participant_aed = int(round(lead.estimated_total_aed / lead.participants))
    lead.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(lead)
    doc_cnt = await db.scalar(
        select(func.count(CommercialDocument.id)).where(
            CommercialDocument.website_lead_id == lead.id
        )
    )
    return _serialize_lead(lead, int(doc_cnt or 0))


@router.delete(
    "/requests/{lead_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_inventory_manage)],
)
async def delete_estimator_request(
    lead_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    lead = await db.get(WebsiteLead, lead_id)
    if not lead or lead.lead_type != "estimator":
        raise HTTPException(status_code=404, detail="Program request not found")
    await db.delete(lead)
    await db.commit()
    return None


@router.get(
    "/requests/{lead_id}/pdf",
    dependencies=[Depends(require_inventory_manage)],
)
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


@router.get(
    "/audiences",
    response_model=list[AudienceGroupOut],
    dependencies=[Depends(require_inventory_manage)],
)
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


@router.post(
    "/audiences",
    response_model=AudienceGroupOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_website_admin)],
)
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


@router.put(
    "/audiences/{audience_id}",
    response_model=AudienceGroupOut,
    dependencies=[Depends(require_website_admin)],
)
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


@router.delete(
    "/audiences/{audience_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_website_admin)],
)
async def delete_audience_group(
    audience_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteAudienceGroup, audience_id)
    if not row:
        raise HTTPException(status_code=404, detail="Audience group not found")
    await db.delete(row)
    await db.commit()


@router.get(
    "/programs",
    response_model=list[EstimatorProgramOut],
    dependencies=[Depends(require_inventory_manage)],
)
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


@router.post(
    "/programs",
    response_model=EstimatorProgramOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_website_admin)],
)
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


@router.put(
    "/programs/{program_id}",
    response_model=EstimatorProgramOut,
    dependencies=[Depends(require_website_admin)],
)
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


@router.delete(
    "/programs/{program_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_website_admin)],
)
async def delete_estimator_program(
    program_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(WebsiteEstimatorProgram, program_id)
    if not row:
        raise HTTPException(status_code=404, detail="Estimator program not found")
    await db.delete(row)
    await db.commit()


@router.put(
    "/case-studies/{case_study_id}/mapping",
    response_model=WebsiteCaseStudyOut,
    dependencies=[Depends(require_website_admin)],
)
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
