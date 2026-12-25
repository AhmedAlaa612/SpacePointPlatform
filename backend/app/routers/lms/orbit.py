"""Orbit daily mission, fuel, lesson progress, spaced repetition, and email reminder routes (`/lms/orbit/*`)."""

from fastapi import APIRouter, Body, Depends, Path
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.lms_orbit import (
    OrbitDailyCompleteIn,
    OrbitDailyCompleteOut,
    OrbitFuelSpendOut,
    OrbitLessonCompleteIn,
    OrbitLessonCompleteOut,
    OrbitReminderUpdateIn,
    OrbitReviewBatchIn,
    OrbitStateOut,
)
from app.services.lms import orbit as orbit_service
from app.services.lms.orbit_catalog_seed import get_active_catalog_payload

router = APIRouter(prefix="/lms/orbit", tags=["lms-orbit"])


@router.get("/catalog")
async def get_orbit_catalog(db: AsyncSession = Depends(get_db)):
    data = await get_active_catalog_payload(db)
    await db.commit()
    return data


@router.get("/state", response_model=OrbitStateOut)
async def get_orbit_state(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await orbit_service.get_orbit_state(db, user_id=current.id)


@router.post("/fuel/spend", response_model=OrbitFuelSpendOut)
async def spend_orbit_fuel(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    result = await orbit_service.spend_fuel(db, user_id=current.id)
    await db.commit()
    return result


@router.post("/lessons/{lesson_id}/complete", response_model=OrbitLessonCompleteOut)
async def complete_orbit_lesson(
    lesson_id: str = Path(..., min_length=1, max_length=80),
    payload: OrbitLessonCompleteIn = ...,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    result = await orbit_service.complete_lesson(
        db,
        user_id=current.id,
        lesson_id=lesson_id,
        track_id=payload.track_id,
        correct=payload.correct,
        total=payload.total,
        reviews=[r.model_dump() for r in payload.reviews],
    )
    await db.commit()
    return result


@router.post("/reviews", response_model=OrbitStateOut)
async def record_orbit_reviews(
    payload: OrbitReviewBatchIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    result = await orbit_service.record_reviews(
        db,
        user_id=current.id,
        reviews=[r.model_dump() for r in payload.reviews],
    )
    await db.commit()
    return result


@router.post("/daily-mission/complete", response_model=OrbitDailyCompleteOut)
async def complete_orbit_daily_mission(
    payload: OrbitDailyCompleteIn | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    result = await orbit_service.complete_daily_mission(
        db,
        user_id=current.id,
        correct=payload.correct if payload else None,
        total=payload.total if payload else None,
        reviews=[r.model_dump() for r in payload.reviews] if payload else None,
    )
    await db.commit()
    return result


@router.put("/reminder", response_model=OrbitStateOut)
async def update_orbit_reminder(
    payload: OrbitReminderUpdateIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    result = await orbit_service.update_reminder_pref(
        db,
        user_id=current.id,
        enabled=payload.enabled,
        reminder_minute=payload.reminder_minute,
        timezone_name=payload.timezone,
    )
    await db.commit()
    return result
