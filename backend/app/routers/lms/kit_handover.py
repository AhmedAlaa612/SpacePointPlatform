"""LMS kit handover routes — student checklist step + top Kit button + cohort ops console."""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.lms.program import LmsProgramAssignment
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User
from app.services import storage
from app.services.lms import kit_handover as svc
from app.services.missions.authorization import is_staff
from app.services.missions.cohort_access import require_cohort_access

router = APIRouter(prefix="/lms", tags=["lms-kit-handover"])


class KitPhotoRef(BaseModel):
    bucket: str
    path: str


class KitHandoverSubmitIn(BaseModel):
    kit_id: uuid.UUID | None = None
    kit_query: str | None = None
    status: Literal["ok", "issue"] = "ok"
    comment: str | None = Field(default=None, max_length=2000)
    photos: list[KitPhotoRef] = []


class OpsAssignKitIn(BaseModel):
    team_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None
    kit_id: uuid.UUID | None = None


class OpsConfirmStepIn(BaseModel):
    program_item_id: uuid.UUID
    team_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None
    kit_id: uuid.UUID | None = None
    comment: str | None = Field(default=None, max_length=2000)


class OpsResolveLogIn(BaseModel):
    resolution: Literal["resolved", "inventory_updated", "ignored"]
    note: str | None = Field(default=None, max_length=2000)


class OpsMarkDamagedIn(BaseModel):
    note: str | None = Field(default=None, max_length=2000)
    log_id: uuid.UUID | None = None


async def _get_assignment_for_user(
    db: AsyncSession, assignment_id: uuid.UUID, user: User, *, allow_staff_read: bool = False,
) -> LmsProgramAssignment:
    assignment = await db.get(LmsProgramAssignment, assignment_id)
    if assignment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program assignment not found")
    if assignment.user_id != user.id:
        if not (allow_staff_read and is_staff(user)):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program assignment not found")
    return assignment


# ── Student endpoints ───────────────────────────────────────────────────────

@router.get("/programs/{assignment_id}/kit")
async def get_program_kit(
    assignment_id: uuid.UUID,
    item_id: uuid.UUID | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    assignment = await _get_assignment_for_user(db, assignment_id, current, allow_staff_read=True)
    return await svc.get_student_kit_state(db, assignment=assignment, item_id=item_id)


@router.get("/programs/{assignment_id}/kit/lookup")
async def lookup_program_kit(
    assignment_id: uuid.UUID,
    q: str = Query(min_length=1),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    assignment = await _get_assignment_for_user(db, assignment_id, current)
    return await svc.lookup_kit_for_assignment(db, assignment=assignment, query=q)


@router.post("/programs/{assignment_id}/kit/photos")
async def upload_kit_handover_photo(
    assignment_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Permissive photo upload — stores raw bytes directly without re-encoding."""
    await _get_assignment_for_user(db, assignment_id, current)
    content_type = (file.content_type or "").lower()
    if not content_type.startswith("image/"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Please upload an image file")
    data = await file.read()
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty file")
    if len(data) > svc.MAX_HANDOVER_PHOTO_BYTES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Image exceeds 20 MB limit")

    ext = (file.filename or "photo.jpg").rsplit(".", 1)[-1].lower()
    if not ext.isalnum() or len(ext) > 8:
        ext = "jpg"
    path = f"{assignment_id}/{uuid.uuid4()}.{ext}"
    await storage.upload_to_path(svc.KIT_HANDOVER_PHOTOS_BUCKET, path, data, content_type)
    url = await storage.resolve_url(svc.KIT_HANDOVER_PHOTOS_BUCKET, path)
    return {"bucket": svc.KIT_HANDOVER_PHOTOS_BUCKET, "path": path, "url": url}


@router.post("/programs/{assignment_id}/items/{item_id}/kit-handover")
async def submit_program_kit_handover(
    assignment_id: uuid.UUID,
    item_id: uuid.UUID,
    body: KitHandoverSubmitIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    assignment = await _get_assignment_for_user(db, assignment_id, current)
    return await svc.submit_kit_handover(
        db,
        assignment=assignment,
        item_id=item_id,
        actor_user_id=current.id,
        kit_id=body.kit_id,
        kit_query=body.kit_query,
        report_status=body.status,
        comment=body.comment,
        photos=[p.model_dump() for p in body.photos],
    )


@router.post("/programs/{assignment_id}/kit/report")
async def report_program_kit_issue(
    assignment_id: uuid.UUID,
    body: KitHandoverSubmitIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    assignment = await _get_assignment_for_user(db, assignment_id, current)
    return await svc.submit_kit_issue_update(
        db,
        assignment=assignment,
        actor_user_id=current.id,
        kit_id=body.kit_id,
        kit_query=body.kit_query,
        report_status=body.status,
        comment=body.comment,
        photos=[p.model_dump() for p in body.photos],
    )


@router.get("/programs/{assignment_id}/kit/items/{item_id}/datasheet-url")
async def get_program_kit_item_datasheet_url(
    assignment_id: uuid.UUID,
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    assignment = await _get_assignment_for_user(db, assignment_id, current, allow_staff_read=True)
    return await svc.get_kit_item_datasheet_url(db, assignment=assignment, item_id=item_id)


async def _require_spacepoint_cohort_kit_access(
    db: AsyncSession, *, cohort_id: uuid.UUID, user: User,
) -> Cohort:
    """Kit handover uses SpacePoint's internal warehouse inventory — block
    partner (`organization`) users and partner runs (`management_mode ==
    'partner'` or partner-hosted programs)."""
    if "organization" in user.role_values and not is_staff(user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Kit handover is not available for partner organizations",
        )
    await require_cohort_access(db, cohort_id=cohort_id, user=user)
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    program = await db.get(Program, cohort.program_id) if cohort.program_id else None
    if cohort.management_mode == "partner" or (program is not None and program.organization_id is not None):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Kit handover is not available for partner runs",
        )
    return cohort


# ── Ops / Instructor Cohort Console endpoints ──────────────────────────────

@router.get("/cohorts/{cohort_id}/kits-handover")
async def get_cohort_kits_handover(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await _require_spacepoint_cohort_kit_access(db, cohort_id=cohort_id, user=current)
    return await svc.build_cohort_kits_handover_overview(db, cohort_id=cohort_id)


@router.put("/cohorts/{cohort_id}/kits-handover/assign")
async def assign_cohort_kit_handover(
    cohort_id: uuid.UUID,
    body: OpsAssignKitIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await _require_spacepoint_cohort_kit_access(db, cohort_id=cohort_id, user=current)
    return await svc.ops_assign_kit(
        db,
        cohort_id=cohort_id,
        team_id=body.team_id,
        user_id=body.user_id,
        kit_id=body.kit_id,
        actor_user_id=current.id,
    )


@router.post("/cohorts/{cohort_id}/kits-handover/confirm-step")
async def confirm_cohort_kit_handover_step(
    cohort_id: uuid.UUID,
    body: OpsConfirmStepIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await _require_spacepoint_cohort_kit_access(db, cohort_id=cohort_id, user=current)
    return await svc.ops_confirm_handover_step(
        db,
        cohort_id=cohort_id,
        program_item_id=body.program_item_id,
        team_id=body.team_id,
        user_id=body.user_id,
        kit_id=body.kit_id,
        comment=body.comment,
        actor_user_id=current.id,
    )


@router.post("/cohorts/{cohort_id}/kits-handover/logs/{log_id}/resolve")
async def resolve_cohort_kit_handover_log(
    cohort_id: uuid.UUID,
    log_id: uuid.UUID,
    body: OpsResolveLogIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await _require_spacepoint_cohort_kit_access(db, cohort_id=cohort_id, user=current)
    return await svc.ops_resolve_log(
        db,
        cohort_id=cohort_id,
        log_id=log_id,
        resolution=body.resolution,
        note=body.note,
        actor_user_id=current.id,
    )


@router.post("/cohorts/{cohort_id}/kits-handover/kits/{kit_id}/mark-damaged")
async def mark_cohort_kit_damaged(
    cohort_id: uuid.UUID,
    kit_id: uuid.UUID,
    body: OpsMarkDamagedIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await _require_spacepoint_cohort_kit_access(db, cohort_id=cohort_id, user=current)
    return await svc.ops_mark_kit_damaged(
        db,
        cohort_id=cohort_id,
        kit_id=kit_id,
        note=body.note,
        log_id=body.log_id,
        actor_user_id=current.id,
    )
