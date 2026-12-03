"""Scoped Program & Cohort management grant endpoints (`lms` vs `operations`)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_operations
from app.db.session import get_db
from app.models.scoped_access import ScopedAccessGrant
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User
from app.services import scoped_access as svc

router = APIRouter(prefix="/access-grants", tags=["access-grants"])


class EligibleInstructorOut(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str
    photo_url: str | None = None
    roles: list[str] = []


class ScopedGrantOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    full_name: str
    email: str
    photo_url: str | None = None
    roles: list[str] = []
    scope_type: Literal["program", "cohort"]
    program_id: uuid.UUID | None = None
    program_name: str | None = None
    cohort_id: uuid.UUID | None = None
    cohort_name: str | None = None
    parent_program_id: uuid.UUID | None = None
    mode: Literal["lms", "operations"]
    can_author_courses: bool = False
    created_at: datetime


class ScopedGrantUpsertIn(BaseModel):
    user_id: uuid.UUID
    mode: Literal["lms", "operations"] = "lms"
    can_author_courses: bool = False


class AdminScopedGrantCreateIn(ScopedGrantUpsertIn):
    scope_type: Literal["program", "cohort"]
    target_id: uuid.UUID


class ProgramGrantsOut(BaseModel):
    program_id: uuid.UUID
    grants: list[ScopedGrantOut]
    eligible_instructors: list[EligibleInstructorOut]


class CohortGrantsOut(BaseModel):
    cohort_id: uuid.UUID
    direct_grants: list[ScopedGrantOut]
    inherited_program_grants: list[ScopedGrantOut]
    eligible_instructors: list[EligibleInstructorOut]


class AdminTargetProgramOut(BaseModel):
    id: uuid.UUID
    name: str
    code: str | None = None


class AdminTargetCohortOut(BaseModel):
    id: uuid.UUID
    name: str
    program_id: uuid.UUID
    program_name: str | None = None


class AdminGrantsOverviewOut(BaseModel):
    grants: list[ScopedGrantOut]
    eligible_instructors: list[EligibleInstructorOut]
    programs: list[AdminTargetProgramOut]
    cohorts: list[AdminTargetCohortOut]


class MyAccessSummaryOut(BaseModel):
    has_any_grant: bool
    has_ops_grant: bool
    can_author_courses: bool
    program_grants: list[ScopedGrantOut]
    cohort_grants: list[ScopedGrantOut]
    effective_cohort_modes: dict[str, Literal["lms", "operations"]]


async def _validate_grantee(db: AsyncSession, user_id: uuid.UUID) -> User:
    target = await db.get(User, user_id)
    if target is None or target.status != "active":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Active instructor user not found")
    if "instructor" not in target.role_values:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Program/cohort management grants are for active instructor accounts",
        )
    return target


@router.get("/me", response_model=MyAccessSummaryOut)
async def get_my_access_summary(
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    rows = (
        await db.execute(
            select(ScopedAccessGrant)
            .where(ScopedAccessGrant.user_id == current.id)
            .order_by(ScopedAccessGrant.created_at.asc())
        )
    ).scalars().all()
    hydrated = await svc._hydrate_grants(db, list(rows))
    prog_grants = [ScopedGrantOut(**g) for g in hydrated if g["scope_type"] == "program"]
    cohort_grants = [ScopedGrantOut(**g) for g in hydrated if g["scope_type"] == "cohort"]
    cohort_map = await svc.scoped_cohort_access_map(db, current)
    return MyAccessSummaryOut(
        has_any_grant=await svc.user_has_any_scoped_grant(db, current),
        has_ops_grant=await svc.user_has_any_ops_grant(db, current),
        can_author_courses=await svc.user_can_author_master_lms(db, current),
        program_grants=prog_grants,
        cohort_grants=cohort_grants,
        effective_cohort_modes={str(cid): mode for cid, mode in cohort_map.items()},
    )


@router.get("/admin", response_model=AdminGrantsOverviewOut)
async def list_all_access_grants(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
):
    grants = (
        await db.execute(select(ScopedAccessGrant).order_by(ScopedAccessGrant.created_at.desc()))
    ).scalars().all()
    hydrated = await svc._hydrate_grants(db, list(grants))
    progs = (
        await db.execute(select(Program).order_by(Program.name.asc()))
    ).scalars().all()
    prog_names = {p.id: p.name for p in progs}
    cohorts = (
        await db.execute(
            select(Cohort)
            .where(
                Cohort.is_template_legacy.is_(False),
                Cohort.status != "draft",
                ~Cohort.name.ilike("[Template]%"),
            )
            .order_by(Cohort.created_at.desc())
        )
    ).scalars().all()
    return AdminGrantsOverviewOut(
        grants=[ScopedGrantOut(**g) for g in hydrated],
        eligible_instructors=[EligibleInstructorOut(**u) for u in await svc.list_eligible_instructors(db)],
        programs=[AdminTargetProgramOut(id=p.id, name=p.name, code=p.code) for p in progs],
        cohorts=[
            AdminTargetCohortOut(
                id=c.id,
                name=c.name,
                program_id=c.program_id,
                program_name=prog_names.get(c.program_id),
            )
            for c in cohorts
        ],
    )


@router.post("/admin", response_model=AdminGrantsOverviewOut, status_code=status.HTTP_201_CREATED)
async def upsert_admin_access_grant(
    body: AdminScopedGrantCreateIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_operations),
):
    await _validate_grantee(db, body.user_id)
    if body.scope_type == "program":
        prog = await db.get(Program, body.target_id)
        if prog is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program not found")
        await svc.upsert_program_grant(
            db,
            program_id=body.target_id,
            user_id=body.user_id,
            mode=body.mode,
            can_author_courses=body.can_author_courses,
            actor_id=current.id,
        )
    else:
        cohort = await db.get(Cohort, body.target_id)
        if cohort is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
        await svc.upsert_cohort_grant(
            db,
            cohort_id=body.target_id,
            user_id=body.user_id,
            mode=body.mode,
            can_author_courses=body.can_author_courses,
            actor_id=current.id,
        )
    await db.commit()
    return await list_all_access_grants(db=db, _=current)


@router.delete("/admin/{grant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_admin_access_grant(
    grant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
):
    ok = await svc.revoke_grant_by_id(db, grant_id)
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Access grant not found")
    await db.commit()


@router.get("/programs/{program_id}", response_model=ProgramGrantsOut)
async def list_program_access_grants(
    program_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
):
    if await db.get(Program, program_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program not found")
    return ProgramGrantsOut(
        program_id=program_id,
        grants=[ScopedGrantOut(**g) for g in await svc.list_program_grants(db, program_id)],
        eligible_instructors=[EligibleInstructorOut(**u) for u in await svc.list_eligible_instructors(db)],
    )


@router.put("/programs/{program_id}", response_model=ProgramGrantsOut)
async def upsert_program_access_grant(
    program_id: uuid.UUID,
    body: ScopedGrantUpsertIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_operations),
):
    if await db.get(Program, program_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program not found")
    await _validate_grantee(db, body.user_id)
    await svc.upsert_program_grant(
        db,
        program_id=program_id,
        user_id=body.user_id,
        mode=body.mode,
        can_author_courses=body.can_author_courses,
        actor_id=current.id,
    )
    await db.commit()
    return await list_program_access_grants(program_id=program_id, db=db, _=current)


@router.delete("/programs/{program_id}/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_program_access_grant(
    program_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
):
    await svc.revoke_program_user_grant(db, program_id=program_id, user_id=user_id)
    await db.commit()


@router.get("/cohorts/{cohort_id}", response_model=CohortGrantsOut)
async def list_cohort_access_grants(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
):
    if await db.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    direct, inherited = await svc.list_cohort_grants(db, cohort_id)
    return CohortGrantsOut(
        cohort_id=cohort_id,
        direct_grants=[ScopedGrantOut(**g) for g in direct],
        inherited_program_grants=[ScopedGrantOut(**g) for g in inherited],
        eligible_instructors=[EligibleInstructorOut(**u) for u in await svc.list_eligible_instructors(db)],
    )


@router.put("/cohorts/{cohort_id}", response_model=CohortGrantsOut)
async def upsert_cohort_access_grant(
    cohort_id: uuid.UUID,
    body: ScopedGrantUpsertIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(require_operations),
):
    if await db.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    await _validate_grantee(db, body.user_id)
    await svc.upsert_cohort_grant(
        db,
        cohort_id=cohort_id,
        user_id=body.user_id,
        mode=body.mode,
        can_author_courses=body.can_author_courses,
        actor_id=current.id,
    )
    await db.commit()
    return await list_cohort_access_grants(cohort_id=cohort_id, db=db, _=current)


@router.delete("/cohorts/{cohort_id}/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_cohort_access_grant(
    cohort_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_operations),
):
    await svc.revoke_cohort_user_grant(db, cohort_id=cohort_id, user_id=user_id)
    await db.commit()
