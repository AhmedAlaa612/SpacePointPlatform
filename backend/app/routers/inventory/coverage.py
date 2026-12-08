"""Hardware Warranty & SpacePoint Care+ Coverage routes (/inventory/coverages)."""

import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_inventory_manage, require_storekeeper
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.commercial_docs import CommercialDocDetailOut
from app.schemas.inventory.coverage import (
    CoverageIncidentCreate,
    CoverageRenewIn,
    CoverageRenewQuoteIn,
    CoverageTiersConfigOut,
    CoverageTiersConfigUpdate,
    HardwareCoverageCreate,
    HardwareCoverageDetailOut,
    HardwareCoverageOut,
    HardwareCoverageUpdate,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.services.inventory import coverage as svc

router = APIRouter(prefix="/inventory/coverages", tags=["inventory-coverages"])


@router.get("/tiers", response_model=CoverageTiersConfigOut)
async def get_coverage_tiers_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.get_coverage_tiers_config(db)


@router.put("/tiers", response_model=CoverageTiersConfigOut)
async def update_coverage_tiers_route(
    body: CoverageTiersConfigUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await svc.update_coverage_tiers_config(db, tiers=body.tiers)


@router.get("/paged", response_model=PaginatedResponse[HardwareCoverageOut])
async def list_coverages_paged_route(
    plan_tier: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    expiring_days: int | None = Query(default=None, ge=1, le=365),
    q: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    rows = await svc.list_coverages(
        db,
        plan_tier=plan_tier,
        status=status_filter,
        expiring_days=expiring_days,
        q=q,
    )
    return slice_page(rows, page=page, page_size=page_size)


@router.get("", response_model=list[HardwareCoverageOut])
async def list_coverages_route(
    plan_tier: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    expiring_days: int | None = Query(default=None, ge=1, le=365),
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.list_coverages(
        db,
        plan_tier=plan_tier,
        status=status_filter,
        expiring_days=expiring_days,
        q=q,
    )


@router.post("", response_model=HardwareCoverageDetailOut, status_code=status.HTTP_201_CREATED)
async def create_coverage_route(
    body: HardwareCoverageCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await svc.create_coverage(db, data=body.model_dump())


@router.get("/{coverage_id}", response_model=HardwareCoverageDetailOut)
async def get_coverage_route(
    coverage_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await svc.get_coverage_detail(db, coverage_id)


@router.patch("/{coverage_id}", response_model=HardwareCoverageDetailOut)
async def update_coverage_route(
    coverage_id: uuid.UUID,
    body: HardwareCoverageUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await svc.update_coverage(
        db, coverage_id=coverage_id, data=body.model_dump(exclude_unset=True)
    )


@router.delete("/{coverage_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_coverage_route(
    coverage_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    await svc.delete_coverage(db, coverage_id=coverage_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{coverage_id}/incidents",
    response_model=HardwareCoverageDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def record_incident_route(
    coverage_id: uuid.UUID,
    body: CoverageIncidentCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    return await svc.record_coverage_incident(
        db,
        coverage_id=coverage_id,
        data=body.model_dump(),
        actor_user_id=current_user.id,
        commit=True,
    )


@router.post(
    "/{coverage_id}/renewal-quote",
    response_model=CommercialDocDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_renewal_quote_route(
    coverage_id: uuid.UUID,
    body: CoverageRenewQuoteIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_inventory_manage),
):
    return await svc.create_renewal_quotation(
        db,
        coverage_id=coverage_id,
        plan_tier=body.plan_tier,
        renewal_price_aed=body.renewal_price_aed,
        notes=body.notes,
        actor_user_id=current_user.id,
    )


@router.post("/{coverage_id}/renew", response_model=HardwareCoverageDetailOut)
async def renew_coverage_route(
    coverage_id: uuid.UUID,
    body: CoverageRenewIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await svc.renew_coverage(
        db,
        coverage_id=coverage_id,
        plan_tier=body.plan_tier,
        months=body.months,
        notes=body.notes,
    )
