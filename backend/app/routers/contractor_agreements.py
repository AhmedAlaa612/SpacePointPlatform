"""Unified Independent Contractor Agreement routes (/contractor-agreements/*)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_sales_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.contractor_agreements import (
    AdminContractorAgreementBundleOut,
    ContractorAgreementDetailsIn,
    ContractorAgreementIssueIn,
    ContractorAgreementOut,
    ContractorAgreementSignIn,
    ContractorComplianceUpdateIn,
)
from app.services.contractor_agreements import (
    _to_out,
    get_admin_user_agreement_bundle,
    get_my_agreement_out,
    issue_contractor_agreement,
    sign_my_agreement,
    update_compliance_checks,
    update_my_agreement_details,
)

router = APIRouter(prefix="/contractor-agreements", tags=["contractor-agreements"])


@router.get("/me", response_model=ContractorAgreementOut | None)
async def get_my_contractor_agreement_route(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await get_my_agreement_out(db, current_user)


@router.put("/me/details", response_model=ContractorAgreementOut)
async def update_my_contractor_agreement_details_route(
    body: ContractorAgreementDetailsIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await update_my_agreement_details(db, current_user, body)


@router.post("/me/sign", response_model=ContractorAgreementOut)
async def sign_my_contractor_agreement_route(
    body: ContractorAgreementSignIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await sign_my_agreement(db, current_user, body.signature_data)


@router.get("/admin/user/{user_id}", response_model=AdminContractorAgreementBundleOut)
async def admin_get_user_agreement_bundle_route(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_sales_admin),
):
    return await get_admin_user_agreement_bundle(db, user_id)


@router.post("/admin/user/{user_id}/issue", response_model=ContractorAgreementOut)
async def admin_issue_contractor_agreement_route(
    user_id: uuid.UUID,
    body: ContractorAgreementIssueIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    ag = await issue_contractor_agreement(
        db,
        user,
        list(body.schedules),
        effective_date=body.effective_date,
        issued_by_user_id=current_user.id,
        notify=True,
    )
    await db.commit()
    await db.refresh(ag)
    return await _to_out(db, ag)


@router.patch("/admin/{agreement_id}/compliance", response_model=ContractorAgreementOut)
async def admin_update_contractor_compliance_route(
    agreement_id: uuid.UUID,
    body: ContractorComplianceUpdateIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_sales_admin),
):
    return await update_compliance_checks(
        db,
        current_user,
        agreement_id,
        [c.model_dump() for c in body.checks],
    )
