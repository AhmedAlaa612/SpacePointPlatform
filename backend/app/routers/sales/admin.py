"""Team / Admin Sales & BD Partner management endpoints (/sales/admin/*)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_sales_admin
from app.db.session import get_db
from app.models.instructors.invitation_code import InvitationCode
from app.models.inventory.commercial_document import CommercialDocument
from app.models.spine.organization import Organization
from app.models.user import User
from app.schemas.instructors import InvitationCodeCreate, InvitationCodeUpdate
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse
from app.schemas.sales import (
    AccountHistoryOut,
    AdminLeadOut,
    ApplicantDeadlineUpdateIn,
    ApplicantReviewIn,
    AssignmentDecisionIn,
    AssignmentDetailOut,
    AssignmentRateUpdateIn,
    AssignmentRequestResolveIn,
    AssignmentRowOut,
    AssignmentUpdateIn,
    BdDocumentRequirementConfig,
    BulkLeadsActionIn,
    CloseLostIn,
    CloseWonIn,
    CommissionFromReceiptIn,
    CommissionOut,
    CommissionUpdateIn,
    CompetingRequestOut,
    ExcelImportCommitIn,
    ExcelImportCommitOut,
    ExcelImportPreviewOut,
    LeadActivityCreateIn,
    LeadCountsOut,
    LeadParkIn,
    LeadPoolVisibilityIn,
    LeadReadOut,
    OfferingOut,
    OfferingSalesUpdate,
    OnboardingItemCreate,
    OnboardingItemOut,
    OnboardingItemUpdate,
    OnboardingStageCreate,
    OnboardingStageOut,
    OnboardingStageUpdate,
    PartnerApplicantOut,
    PartnerProfileRowOut,
    PartnerProfileUpdateIn,
    PendingLeadDecisionIn,
    PipelineStageCreate,
    PipelineStageOut,
    PipelineStageUpdate,
    PoolQuestionAnswerIn,
    ReturnToPoolIn,
    SalesAdminOwnerOut,
    SalesFullConfigOut,
    SalesResourceCreate,
    SalesResourceOut,
    SalesResourceUpdate,
    SalesRulesConfig,
    SalesTimeLimitsConfig,
    ShopProductOfferingOut,
    ShopProductSalesUpdate,
    StageReviewIn,
    TeamLeadCreateIn,
    TeamLeadUpdateIn,
    WebsiteLeadForSalesOut,
)
from app.services.sales.assignments import (
    close_assignment_lost,
    close_assignment_won,
    decide_assignment_request,
    get_assignment_detail,
    list_admin_assignments_paged,
    list_competing_requests_for_lead,
    log_assignment_update,
    resolve_assignment_request,
    return_assignment_to_pool,
    update_assignment_rate,
)
from app.services.sales.commissions import (
    create_commission_from_receipt,
    list_commissions_paged,
    update_commission_status,
)
from app.services.sales.config import (
    create_onboarding_item,
    create_onboarding_stage,
    create_resource,
    create_stage,
    delete_onboarding_item,
    delete_onboarding_stage,
    delete_resource,
    delete_stage,
    get_full_config,
    update_document_requirements,
    update_offering_sales_config,
    update_onboarding_item,
    update_onboarding_stage,
    update_resource,
    update_rules,
    update_shop_product_sales_config,
    update_stage,
    update_time_limits,
    upload_onboarding_item_asset,
)
from app.services.sales.excel_io import (
    build_excel_import_template,
    commit_excel_import,
    export_leads_excel,
    preview_excel_import,
)
from app.services.sales.leads import (
    answer_pool_lead_question,
    bulk_update_leads,
    close_lead_lost,
    close_lead_won,
    create_team_lead,
    decide_pending_lead,
    delete_lead_attachment,
    get_admin_lead_counts,
    get_lead_account_history,
    mark_lead_read,
    list_admin_leads_paged,
    list_pending_leads_admin,
    list_sales_admin_owners,
    list_website_leads_for_sales_paged,
    log_lead_activity,
    park_lead,
    send_website_lead_to_pool,
    set_lead_pool_visibility,
    unpark_lead,
    update_admin_lead,
    upload_lead_attachment,
)
from app.services.sales.onboarding import (
    get_applicant_detail,
    list_applicants_queue,
    list_partners_paged,
    review_applicant,
    review_applicant_stage,
    update_applicant_deadline,
    update_partner_profile,
)

router = APIRouter(prefix="/admin", tags=["sales-admin"])


# ── Assignments ──────────────────────────────────────────────────────────────
@router.get("/assignments/paged", response_model=PaginatedResponse[AssignmentRowOut])
async def list_admin_assignments_paged_route(
    status: str | None = None,
    partner_user_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_admin_assignments_paged(
        db,
        status_filter=status,
        partner_user_id=partner_user_id,
        page=page,
        page_size=page_size,
    )


@router.get("/assignments/{assignment_id}", response_model=AssignmentDetailOut)
async def get_admin_assignment_detail_route(
    assignment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await get_assignment_detail(db, current_user, assignment_id, is_admin=True)


@router.post("/assignments/{assignment_id}/decision", response_model=AssignmentRowOut)
async def decide_assignment_request_route(
    assignment_id: uuid.UUID,
    body: AssignmentDecisionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await decide_assignment_request(
        db, current_user, assignment_id, body.approve, body.reason
    )


@router.post("/assignments/{assignment_id}/updates", response_model=AssignmentDetailOut)
async def post_admin_assignment_update_route(
    assignment_id: uuid.UUID,
    body: AssignmentUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await log_assignment_update(
        db,
        current_user,
        assignment_id,
        body.body,
        stage_key=body.stage_key,
        is_internal=body.is_internal,
        is_admin=True,
    )


@router.post("/assignments/{assignment_id}/return-to-pool", response_model=AssignmentDetailOut)
async def return_to_pool_route(
    assignment_id: uuid.UUID,
    body: ReturnToPoolIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await return_assignment_to_pool(
        db, current_user, assignment_id, body.reason if body else None
    )


@router.post("/assignments/{assignment_id}/close-lost", response_model=AssignmentDetailOut)
async def close_lost_route(
    assignment_id: uuid.UUID,
    body: CloseLostIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await close_assignment_lost(
        db, current_user, assignment_id, body.loss_reason, body.notes
    )


@router.post("/assignments/{assignment_id}/close-won", response_model=AssignmentDetailOut)
async def close_won_route(
    assignment_id: uuid.UUID,
    body: CloseWonIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    payload = body or CloseWonIn()
    return await close_assignment_won(
        db,
        current_user,
        assignment_id,
        commercial_document_id=payload.commercial_document_id,
        eligible_collected_aed=payload.eligible_collected_aed,
        receipt_number=payload.receipt_number,
        notes=payload.notes,
    )


@router.patch("/assignments/{assignment_id}/rate", response_model=AssignmentDetailOut)
async def update_assignment_rate_route(
    assignment_id: uuid.UUID,
    body: AssignmentRateUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await update_assignment_rate(
        db, current_user, assignment_id, body.commission_rate_pct
    )


@router.post("/requests/{request_id}/resolve", response_model=AssignmentDetailOut)
async def resolve_request_route(
    request_id: uuid.UUID,
    body: AssignmentRequestResolveIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await resolve_assignment_request(
        db, current_user, request_id, body.approve, body.response_text
    )


# ── Leads & Website Leads Bridge ─────────────────────────────────────────────
@router.get("/owners", response_model=list[SalesAdminOwnerOut])
async def list_sales_admin_owners_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_sales_admin_owners(db)


@router.get("/leads/counts", response_model=LeadCountsOut)
async def get_admin_lead_counts_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await get_admin_lead_counts(db)


@router.get("/leads/pending", response_model=list[AdminLeadOut])
async def list_pending_leads_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_pending_leads_admin(db)


@router.get("/leads/paged", response_model=PaginatedResponse[AdminLeadOut])
async def list_admin_leads_paged_route(
    view: str | None = None,
    pool_status: str | None = None,
    q: str | None = None,
    owner_user_id: uuid.UUID | None = None,
    owner_user_ids: str | None = None,
    label: str | None = None,
    labels: str | None = None,
    segment: str | None = None,
    segments: str | None = None,
    country: str | None = None,
    stage_key: str | None = None,
    stage_keys: str | None = None,
    lead_types: str | None = None,
    category: str | None = None,
    sort: str = "newest",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_admin_leads_paged(
        db,
        view=view,
        pool_status=pool_status,
        q=q,
        owner_user_id=owner_user_id,
        owner_user_ids=owner_user_ids,
        label=label,
        labels=labels,
        segment=segment,
        segments=segments,
        country=country,
        stage_key=stage_key,
        stage_keys=stage_keys,
        lead_types=lead_types,
        category=category,
        sort=sort,
        page=page,
        page_size=page_size,
    )


@router.post("/leads/bulk")
async def bulk_update_leads_route(
    body: BulkLeadsActionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await bulk_update_leads(db, current_user, body)


@router.get("/leads/import-excel/template")
async def download_excel_import_template_route(
    _: User = Depends(require_sales_admin),
):
    xlsx_bytes = build_excel_import_template()
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="spacepoint-leads-template.xlsx"'},
    )


@router.post("/leads/import-excel/preview", response_model=ExcelImportPreviewOut)
async def preview_excel_import_route(
    file: UploadFile = File(...),
    sheet_name: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    data = await file.read()
    return await preview_excel_import(db, data, sheet_name=sheet_name)


@router.post("/leads/import-excel/commit", response_model=ExcelImportCommitOut)
async def commit_excel_import_route(
    body: ExcelImportCommitIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await commit_excel_import(db, current_user, body)


@router.get("/leads/export-excel")
async def export_leads_excel_route(
    view: str | None = None,
    pool_status: str | None = None,
    q: str | None = None,
    owner_user_id: uuid.UUID | None = None,
    label: str | None = None,
    segment: str | None = None,
    country: str | None = None,
    stage_key: str | None = None,
    category: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    xlsx_bytes = await export_leads_excel(
        db,
        view=view,
        pool_status=pool_status,
        q=q,
        owner_user_id=owner_user_id,
        label=label,
        segment=segment,
        country=country,
        stage_key=stage_key,
        category=category,
    )
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="spacepoint-leads.xlsx"'},
    )


@router.post("/leads", response_model=AdminLeadOut, status_code=status.HTTP_201_CREATED)
async def create_team_lead_route(
    body: TeamLeadCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await create_team_lead(db, current_user, body)


@router.patch("/leads/{lead_id}", response_model=AdminLeadOut)
async def update_admin_lead_route(
    lead_id: uuid.UUID,
    body: TeamLeadUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await update_admin_lead(db, current_user, lead_id, body)


@router.post("/leads/{lead_id}/activities", response_model=AdminLeadOut)
async def log_lead_activity_route(
    lead_id: uuid.UUID,
    body: LeadActivityCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await log_lead_activity(db, current_user, lead_id, body)


@router.post("/leads/{lead_id}/pool-visibility", response_model=AdminLeadOut)
async def set_lead_pool_visibility_route(
    lead_id: uuid.UUID,
    body: LeadPoolVisibilityIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await set_lead_pool_visibility(db, current_user, lead_id, body)


@router.post("/leads/{lead_id}/park", response_model=AdminLeadOut)
async def park_lead_route(
    lead_id: uuid.UUID,
    body: LeadParkIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await park_lead(db, current_user, lead_id, body)


@router.post("/leads/{lead_id}/unpark", response_model=AdminLeadOut)
async def unpark_lead_route(
    lead_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await unpark_lead(db, current_user, lead_id)


@router.post("/leads/{lead_id}/close-won", response_model=AdminLeadOut)
async def close_lead_won_route(
    lead_id: uuid.UUID,
    body: CloseWonIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await close_lead_won(db, current_user, lead_id, body)


@router.post("/leads/{lead_id}/close-lost", response_model=AdminLeadOut)
async def close_lead_lost_route(
    lead_id: uuid.UUID,
    body: CloseLostIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await close_lead_lost(db, current_user, lead_id, body)


@router.get("/leads/{lead_id}/requests", response_model=list[CompetingRequestOut])
async def list_competing_requests_route(
    lead_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_competing_requests_for_lead(db, lead_id)


@router.get("/leads/{lead_id}/account-history", response_model=AccountHistoryOut)
async def get_lead_account_history_route(
    lead_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await get_lead_account_history(db, lead_id)


@router.post("/leads/{lead_id}/read", response_model=list[LeadReadOut])
async def mark_lead_read_route(
    lead_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await mark_lead_read(db, current_user, lead_id)


@router.post("/leads/{lead_id}/attachments", response_model=AdminLeadOut)
async def upload_lead_attachment_route(
    lead_id: uuid.UUID,
    file: UploadFile = File(...),
    label: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    data = await file.read()
    return await upload_lead_attachment(
        db,
        current_user,
        lead_id,
        data,
        file.filename or "attachment",
        file.content_type,
        label=label,
    )


@router.delete("/leads/{lead_id}/attachments/{attachment_id}", response_model=AdminLeadOut)
async def delete_lead_attachment_route(
    lead_id: uuid.UUID,
    attachment_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await delete_lead_attachment(db, lead_id, attachment_id)


@router.post("/leads/{lead_id}/questions/{question_id}/answer", response_model=AdminLeadOut)
async def answer_pool_lead_question_route(
    lead_id: uuid.UUID,
    question_id: uuid.UUID,
    body: PoolQuestionAnswerIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await answer_pool_lead_question(db, current_user, lead_id, question_id, body)


@router.post("/leads/{lead_id}/decide", response_model=AdminLeadOut)
async def decide_pending_lead_route(
    lead_id: uuid.UUID,
    body: PendingLeadDecisionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await decide_pending_lead(db, current_user, lead_id, body)


@router.get("/website-leads/paged", response_model=PaginatedResponse[WebsiteLeadForSalesOut])
async def list_website_leads_for_sales_paged_route(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_website_leads_for_sales_paged(db, page=page, page_size=page_size)


@router.post("/website-leads/{website_lead_id}/send-to-pool", response_model=AdminLeadOut)
async def send_website_lead_to_pool_route(
    website_lead_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await send_website_lead_to_pool(db, current_user, website_lead_id)


@router.get("/organizations")
async def search_organizations_for_sales_route(
    q: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    stmt = select(Organization).order_by(Organization.name_latin.asc()).limit(50)
    if q and q.strip():
        stmt = (
            select(Organization)
            .where(Organization.name_latin.ilike(f"%{q.strip()}%"))
            .order_by(Organization.name_latin.asc())
            .limit(50)
        )
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": str(o.id),
            "name": o.name_latin,
            "org_type": o.org_type,
            "country": o.country,
            "website_domain": o.website_domain,
        }
        for o in rows
    ]


@router.get("/receipts")
async def list_receipts_for_commissions_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    rows = (
        (
            await db.execute(
                select(CommercialDocument)
                .where(CommercialDocument.doc_type == "receipt")
                .order_by(CommercialDocument.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": str(r.id),
            "doc_number": r.doc_number,
            "client_name": r.client_name,
            "client_organization_name": r.client_organization_name,
            "subtotal_aed": float(r.subtotal_aed or 0),
            "total_aed": float(r.total_aed or 0),
            "issue_date": r.issue_date.isoformat() if r.issue_date else None,
        }
        for r in rows
    ]


# ── Partners & Onboarding Review ─────────────────────────────────────────────
@router.get("/applicants", response_model=list[PartnerApplicantOut])
async def list_applicants_route(
    status: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_applicants_queue(db, status_filter=status)


@router.get("/applicants/{user_id}", response_model=PartnerApplicantOut)
async def get_applicant_detail_route(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await get_applicant_detail(db, user_id)


@router.patch("/applicants/{user_id}/deadline", response_model=PartnerApplicantOut)
async def update_applicant_deadline_route(
    user_id: uuid.UUID,
    body: ApplicantDeadlineUpdateIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_applicant_deadline(db, user_id, body)


@router.post("/applicants/{user_id}/stages/{stage_id}/review", response_model=PartnerApplicantOut)
async def review_applicant_stage_route(
    user_id: uuid.UUID,
    stage_id: uuid.UUID,
    body: StageReviewIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await review_applicant_stage(db, current_user, user_id, stage_id, body)


@router.post("/applicants/{user_id}/review", response_model=PartnerApplicantOut)
async def review_applicant_route(
    user_id: uuid.UUID,
    body: ApplicantReviewIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await review_applicant(
        db,
        current_user,
        user_id,
        body.decision,
        body.admin_notes,
        reset_deadline_days=body.reset_deadline_days,
    )


@router.get("/partners/paged", response_model=PaginatedResponse[PartnerProfileRowOut])
async def list_partners_paged_route(
    q: str | None = None,
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_partners_paged(
        db, q=q, status_filter=status, page=page, page_size=page_size
    )


@router.patch("/partners/{user_id}", response_model=PartnerProfileRowOut)
async def update_partner_profile_route(
    user_id: uuid.UUID,
    body: PartnerProfileUpdateIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_partner_profile(db, user_id, body)


# ── Commissions ──────────────────────────────────────────────────────────────
@router.get("/commissions/paged", response_model=PaginatedResponse[CommissionOut])
async def list_admin_commissions_paged_route(
    partner_user_id: uuid.UUID | None = None,
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await list_commissions_paged(
        db,
        partner_user_id=partner_user_id,
        status_filter=status,
        page=page,
        page_size=page_size,
    )


@router.post("/commissions/from-receipt", response_model=CommissionOut)
async def create_commission_from_receipt_route(
    body: CommissionFromReceiptIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await create_commission_from_receipt(db, body)


@router.patch("/commissions/{commission_id}", response_model=CommissionOut)
async def update_commission_status_route(
    commission_id: uuid.UUID,
    body: CommissionUpdateIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_commission_status(db, commission_id, body)


# ── Config (Zero Hardcoding) ─────────────────────────────────────────────────
@router.get("/config", response_model=SalesFullConfigOut)
async def get_sales_config_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await get_full_config(db)


@router.put("/config/time-limits", response_model=SalesTimeLimitsConfig)
async def update_sales_time_limits_route(
    body: SalesTimeLimitsConfig,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_time_limits(db, body)


@router.put("/config/rules", response_model=SalesRulesConfig)
async def update_sales_rules_route(
    body: SalesRulesConfig,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_rules(db, body)


@router.post("/config/stages", response_model=PipelineStageOut, status_code=status.HTTP_201_CREATED)
async def create_stage_route(
    body: PipelineStageCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await create_stage(db, body)


@router.patch("/config/stages/{stage_id}", response_model=PipelineStageOut)
async def update_stage_route(
    stage_id: uuid.UUID,
    body: PipelineStageUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_stage(db, stage_id, body)


@router.delete("/config/stages/{stage_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_stage_route(
    stage_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    await delete_stage(db, stage_id)
    return None


@router.patch("/config/offerings/{program_id}", response_model=OfferingOut)
async def update_offering_sales_config_route(
    program_id: uuid.UUID,
    body: OfferingSalesUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_offering_sales_config(db, program_id, body)


@router.post("/config/onboarding-stages", response_model=OnboardingStageOut, status_code=status.HTTP_201_CREATED)
async def create_onboarding_stage_route(
    body: OnboardingStageCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await create_onboarding_stage(db, body)


@router.patch("/config/onboarding-stages/{stage_id}", response_model=OnboardingStageOut)
async def update_onboarding_stage_route(
    stage_id: uuid.UUID,
    body: OnboardingStageUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_onboarding_stage(db, stage_id, body)


@router.delete("/config/onboarding-stages/{stage_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_onboarding_stage_route(
    stage_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    await delete_onboarding_stage(db, stage_id)
    return None


@router.post("/config/onboarding-items", response_model=OnboardingItemOut, status_code=status.HTTP_201_CREATED)
async def create_onboarding_item_route(
    body: OnboardingItemCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await create_onboarding_item(db, body)


@router.patch("/config/onboarding-items/{item_id}", response_model=OnboardingItemOut)
async def update_onboarding_item_route(
    item_id: uuid.UUID,
    body: OnboardingItemUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_onboarding_item(db, item_id, body)


@router.post("/config/onboarding-items/{item_id}/asset", response_model=OnboardingItemOut)
async def upload_onboarding_item_asset_route(
    item_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    file_bytes = await file.read()
    return await upload_onboarding_item_asset(
        db,
        item_id,
        file_bytes,
        file.filename or "asset",
        file.content_type,
    )


@router.delete("/config/onboarding-items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_onboarding_item_route(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    await delete_onboarding_item(db, item_id)
    return None


@router.post("/config/resources", response_model=SalesResourceOut, status_code=status.HTTP_201_CREATED)
async def create_resource_route(
    body: SalesResourceCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await create_resource(db, current_user.id, body)


@router.post("/config/resources/upload", response_model=SalesResourceOut, status_code=status.HTTP_201_CREATED)
async def upload_resource_route(
    title: str = Form(...),
    category: str | None = Form(default=None),
    format_label: str | None = Form(default="PDF"),
    external_url: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    file_bytes = await file.read() if file else None
    filename = file.filename if file else None
    content_type = file.content_type if file else None
    return await create_resource(
        db,
        current_user.id,
        SalesResourceCreate(
            kind="material",
            title=title,
            category=category,
            format_label=format_label,
            external_url=external_url,
        ),
        file_bytes=file_bytes,
        filename=filename,
        content_type=content_type,
    )


@router.patch("/config/resources/{resource_id}", response_model=SalesResourceOut)
async def update_resource_route(
    resource_id: uuid.UUID,
    body: SalesResourceUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_resource(db, resource_id, body)


@router.patch("/config/documents", response_model=list[BdDocumentRequirementConfig])
async def update_document_requirements_route(
    body: list[BdDocumentRequirementConfig],
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_document_requirements(db, body)


@router.patch("/config/shop-products/{shop_item_id}", response_model=ShopProductOfferingOut)
async def update_shop_product_sales_route(
    shop_item_id: uuid.UUID,
    body: ShopProductSalesUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await update_shop_product_sales_config(db, shop_item_id, body)


@router.delete("/config/resources/{resource_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_resource_route(
    resource_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    await delete_resource(db, resource_id)
    return None


# ── BD Partner Invitation Codes (kind="bd_partner") ──────────────────────────


@router.get("/invitations")
async def list_bd_invitations(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    rows = (
        await db.execute(
            select(InvitationCode)
            .where(InvitationCode.kind == "bd_partner")
            .order_by(InvitationCode.created_at.desc())
        )
    ).scalars().all()
    return rows


@router.post("/invitations", status_code=status.HTTP_201_CREATED)
async def create_bd_invitation(
    body: InvitationCodeCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    new_code = body.code.strip().upper()
    if not new_code:
        raise HTTPException(status_code=400, detail="Code can't be blank")
    existing = (
        await db.execute(select(InvitationCode).where(InvitationCode.code == new_code))
    ).scalars().first()
    if existing is not None:
        raise HTTPException(status_code=409, detail="That code already exists")
    row = InvitationCode(
        code=new_code,
        max_uses=body.max_uses,
        is_active=body.is_active,
        kind="bd_partner",
        created_by=current_user.id,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.put("/invitations/{invitation_id}")
async def update_bd_invitation(
    invitation_id: uuid.UUID,
    body: InvitationCodeUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    row = (
        await db.execute(
            select(InvitationCode).where(
                InvitationCode.id == invitation_id,
                InvitationCode.kind == "bd_partner",
            )
        )
    ).scalars().first()
    if not row:
        raise HTTPException(status_code=404, detail="Invitation code not found")
    updates = body.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"]:
        new_code = updates["code"].strip().upper()
        if not new_code:
            raise HTTPException(status_code=400, detail="Code can't be blank")
        if new_code != row.code:
            clash = (
                await db.execute(select(InvitationCode).where(InvitationCode.code == new_code))
            ).scalars().first()
            if clash is not None:
                raise HTTPException(status_code=409, detail="That code already exists")
            if await db.scalar(
                select(func.count()).select_from(User).where(User.invitation_code_used == row.code)
            ):
                raise HTTPException(
                    status_code=409,
                    detail="This code has already been used — create a new code instead.",
                )
        updates["code"] = new_code
    for field, value in updates.items():
        setattr(row, field, value)
    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/invitations/{invitation_id}")
async def delete_bd_invitation(
    invitation_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    row = (
        await db.execute(
            select(InvitationCode).where(
                InvitationCode.id == invitation_id,
                InvitationCode.kind == "bd_partner",
            )
        )
    ).scalars().first()
    if not row:
        raise HTTPException(status_code=404, detail="Invitation code not found")
    await db.delete(row)
    await db.commit()
    return {"status": "deleted"}
