"""BD Partner endpoints (/sales/overview, /sales/pool/*, /sales/assignments/*, etc.)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_bd_partner
from app.db.session import get_db
from app.models.user import User
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse
from app.schemas.sales import (
    AssignmentDetailOut,
    AssignmentHandoffIn,
    AssignmentRequestCreateIn,
    AssignmentRowOut,
    AssignmentUpdateIn,
    CommissionOut,
    OfferingOut,
    PartnerLeadSubmitIn,
    PartnerOverviewOut,
    PipelineStageOut,
    PoolAssignmentRequestIn,
    PoolLeadOut,
    PoolQuestionIn,
    PoolQuestionOut,
    SalesResourceOut,
    SalesRulesConfig,
    SalesTimeLimitsConfig,
)
from app.services.sales.assignments import (
    create_assignment_request,
    get_assignment_detail,
    get_partner_overview,
    handoff_referral,
    list_partner_assignments_paged,
    log_assignment_update,
    request_pool_assignment,
)
from app.services.sales.commissions import list_commissions_paged
from app.services.sales.config import (
    get_rules,
    get_time_limits,
    list_offerings,
    list_resources,
    list_shop_products,
    list_stages,
)
from app.services.sales.leads import (
    ask_pool_lead_question,
    list_pool_paged,
    submit_partner_lead,
)

router = APIRouter(tags=["sales-partner"])


@router.get("/overview", response_model=PartnerOverviewOut)
async def partner_overview_route(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await get_partner_overview(db, current_user)


@router.get("/meta")
async def partner_meta_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_bd_partner),
):
    stages: list[PipelineStageOut] = await list_stages(db, active_only=True)
    offerings: list[OfferingOut] = await list_offerings(db, sales_only=True)
    shop_products = await list_shop_products(db, sales_only=True)
    rules: SalesRulesConfig = await get_rules(db)
    time_limits: SalesTimeLimitsConfig = await get_time_limits(db)
    return {
        "stages": [s.model_dump() for s in stages],
        "offerings": [o.model_dump() for o in offerings],
        "shop_products": [p.model_dump() for p in shop_products],
        "rules": rules.model_dump(),
        "time_limits": time_limits.model_dump(),
    }


@router.get("/pool/paged", response_model=PaginatedResponse[PoolLeadOut])
async def list_pool_paged_route(
    q: str | None = None,
    segment: str | None = None,
    country: str | None = None,
    offering_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await list_pool_paged(
        db,
        current_user,
        q=q,
        segment=segment,
        country=country,
        offering_id=offering_id,
        page=page,
        page_size=page_size,
    )


@router.post("/pool/{lead_id}/request", response_model=AssignmentRowOut)
async def request_pool_assignment_route(
    lead_id: uuid.UUID,
    body: PoolAssignmentRequestIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await request_pool_assignment(
        db, current_user, lead_id, body.track_key, body.request_note
    )


@router.post("/pool/{lead_id}/questions", response_model=PoolQuestionOut, status_code=201)
async def ask_pool_lead_question_route(
    lead_id: uuid.UUID,
    body: PoolQuestionIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await ask_pool_lead_question(db, current_user, lead_id, body)


@router.post("/leads/submit")
async def submit_partner_lead_route(
    body: PartnerLeadSubmitIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await submit_partner_lead(db, current_user, body)


@router.get("/assignments/paged", response_model=PaginatedResponse[AssignmentRowOut])
async def list_partner_assignments_paged_route(
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await list_partner_assignments_paged(
        db, current_user, status_filter=status, page=page, page_size=page_size
    )


@router.get("/assignments/{assignment_id}", response_model=AssignmentDetailOut)
async def get_partner_assignment_detail_route(
    assignment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await get_assignment_detail(db, current_user, assignment_id, is_admin=False)


@router.post("/assignments/{assignment_id}/updates", response_model=AssignmentDetailOut)
async def post_partner_assignment_update_route(
    assignment_id: uuid.UUID,
    body: AssignmentUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await log_assignment_update(
        db,
        current_user,
        assignment_id,
        body.body,
        stage_key=body.stage_key,
        is_internal=False,
        is_admin=False,
    )


@router.post("/assignments/{assignment_id}/handoff", response_model=AssignmentDetailOut)
async def handoff_referral_route(
    assignment_id: uuid.UUID,
    body: AssignmentHandoffIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await handoff_referral(
        db, current_user, assignment_id, body.note if body else None
    )


@router.post("/assignments/{assignment_id}/requests", response_model=AssignmentDetailOut)
async def create_assignment_request_route(
    assignment_id: uuid.UUID,
    body: AssignmentRequestCreateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await create_assignment_request(
        db,
        current_user,
        assignment_id,
        body.request_type,
        body.category,
        body.requested_days,
        body.message,
    )


@router.get("/commissions/paged", response_model=PaginatedResponse[CommissionOut])
async def list_partner_commissions_paged_route(
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_bd_partner),
):
    return await list_commissions_paged(
        db,
        partner_user_id=current_user.id,
        status_filter=status,
        page=page,
        page_size=page_size,
    )


@router.get("/resources", response_model=list[SalesResourceOut])
async def list_partner_resources_route(
    kind: str | None = "material",
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_bd_partner),
):
    return await list_resources(db, kind=kind, active_only=True)
