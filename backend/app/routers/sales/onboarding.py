"""BD Partner onboarding endpoints (/sales/onboarding/*)."""

from __future__ import annotations

import json
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, get_current_user_optional
from app.db.session import get_db
from app.models.user import User
from app.schemas.sales import (
    BdPartnerApplyIn,
    OnboardingItemCompleteIn,
    OnboardingStateOut,
    OnboardingSubmissionOut,
)
from app.services.sales.onboarding import (
    apply_for_bd_partner,
    complete_onboarding_item,
    get_my_onboarding,
    request_onboarding_extension,
    submit_onboarding,
    submit_onboarding_stage,
)

router = APIRouter(prefix="/onboarding", tags=["sales-onboarding"])


@router.post("/apply")
async def apply_bd_partner_route(
    body: BdPartnerApplyIn,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
):
    return await apply_for_bd_partner(db, body, current_user)


@router.get("/me", response_model=OnboardingStateOut)
async def get_my_onboarding_route(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await get_my_onboarding(db, current_user)


@router.post("/items/{item_id}/complete", response_model=OnboardingSubmissionOut)
async def complete_onboarding_item_route(
    item_id: uuid.UUID,
    body: OnboardingItemCompleteIn | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await complete_onboarding_item(
        db, current_user, item_id, body or OnboardingItemCompleteIn()
    )


@router.post("/items/{item_id}/upload", response_model=OnboardingSubmissionOut)
async def upload_onboarding_item_route(
    item_id: uuid.UUID,
    url: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    answers_json: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    answers = None
    if answers_json:
        try:
            answers = json.loads(answers_json)
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid answers_json") from exc
    file_bytes = await file.read() if file else None
    filename = file.filename if file else None
    content_type = file.content_type if file else None
    return await complete_onboarding_item(
        db,
        current_user,
        item_id,
        OnboardingItemCompleteIn(answers=answers, url=url, notes=notes),
        file_bytes=file_bytes,
        filename=filename,
        content_type=content_type,
    )


@router.post("/stages/{stage_id}/submit", response_model=OnboardingStateOut)
async def submit_onboarding_stage_route(
    stage_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await submit_onboarding_stage(db, current_user, stage_id)


@router.post("/submit", response_model=OnboardingStateOut)
async def submit_onboarding_route(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await submit_onboarding(db, current_user)


@router.post("/request-extension", response_model=OnboardingStateOut)
async def request_onboarding_extension_route(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return await request_onboarding_extension(db, current_user)
