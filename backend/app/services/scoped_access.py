"""Scoped management access service for Program & Cohort LMS/Operations grants."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Literal

from fastapi import Depends, HTTPException, status
from sqlalchemy import and_, delete as sa_delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user
from app.db.session import get_db
from app.models.lms.program import CohortLmsEditor
from app.models.scoped_access import ScopedAccessGrant
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User

ScopedMode = Literal["lms", "operations"]
_MODE_RANK: dict[str, int] = {"lms": 1, "operations": 2}
_PLATFORM_OPS_ROLES = ("admin", "operations")
_PLATFORM_LMS_STAFF_ROLES = ("admin", "operations", "facilitator")


def is_platform_ops(user: User) -> bool:
    return any(r in _PLATFORM_OPS_ROLES for r in user.role_values)


def is_platform_lms_staff(user: User) -> bool:
    return any(r in _PLATFORM_LMS_STAFF_ROLES for r in user.role_values)


def is_lms_content_role(user: User) -> bool:
    return any(r in ("admin", "operations", "facilitator", "lms_author", "organization") for r in user.role_values)


def _higher_mode(a: str | None, b: str | None) -> ScopedMode | None:
    if a is None:
        return b  # type: ignore[return-value]
    if b is None:
        return a  # type: ignore[return-value]
    return a if _MODE_RANK.get(a, 0) >= _MODE_RANK.get(b, 0) else b  # type: ignore[return-value]


async def get_program_access_mode(
    db: AsyncSession, *, program_id: uuid.UUID, user: User
) -> ScopedMode | None:
    """Return 'operations', 'lms', or None for direct Program-level grant (or platform Ops)."""
    if is_platform_ops(user):
        return "operations"
    row = await db.scalar(
        select(ScopedAccessGrant.mode).where(
            ScopedAccessGrant.user_id == user.id,
            ScopedAccessGrant.program_id == program_id,
        )
    )
    if row in ("lms", "operations"):
        return row  # type: ignore[return-value]
    return None


async def get_cohort_access_mode(
    db: AsyncSession, *, cohort_id: uuid.UUID, user: User, cohort: Cohort | None = None
) -> ScopedMode | None:
    """Resolve effective mode ('operations' > 'lms' > None) for a cohort.

    Inheritance rule:
    - Direct grant on `cohort_id` applies.
    - Program grant on `cohort.program_id` inherits automatically to every cohort in that program.
    - When both exist, higher privilege (`operations` > `lms`) wins.
    - Legacy `cohort_lms_editors` rows count as `lms` access if no higher grant exists.
    """
    if is_platform_ops(user):
        return "operations"

    c = cohort or await db.get(Cohort, cohort_id)
    if c is None:
        return None

    modes = (
        await db.execute(
            select(ScopedAccessGrant.mode).where(
                ScopedAccessGrant.user_id == user.id,
                or_(
                    ScopedAccessGrant.cohort_id == cohort_id,
                    ScopedAccessGrant.program_id == c.program_id,
                ),
            )
        )
    ).scalars().all()

    effective: ScopedMode | None = None
    for m in modes:
        if m in ("lms", "operations"):
            effective = _higher_mode(effective, m)

    if effective is None:
        legacy = await db.scalar(
            select(CohortLmsEditor.id).where(
                CohortLmsEditor.cohort_id == cohort_id,
                CohortLmsEditor.user_id == user.id,
            )
        )
        if legacy is not None:
            return "lms"

    return effective


async def has_program_lms_access(db: AsyncSession, *, program_id: uuid.UUID, user: User) -> bool:
    return (await get_program_access_mode(db, program_id=program_id, user=user)) is not None


async def has_program_ops_access(db: AsyncSession, *, program_id: uuid.UUID, user: User) -> bool:
    return (await get_program_access_mode(db, program_id=program_id, user=user)) == "operations"


async def has_cohort_lms_access(
    db: AsyncSession, *, cohort_id: uuid.UUID, user: User, cohort: Cohort | None = None
) -> bool:
    return (await get_cohort_access_mode(db, cohort_id=cohort_id, user=user, cohort=cohort)) is not None


async def has_cohort_ops_access(
    db: AsyncSession, *, cohort_id: uuid.UUID, user: User, cohort: Cohort | None = None
) -> bool:
    return (await get_cohort_access_mode(db, cohort_id=cohort_id, user=user, cohort=cohort)) == "operations"


async def user_has_any_scoped_grant(db: AsyncSession, user: User) -> bool:
    if is_platform_ops(user):
        return True
    grant = await db.scalar(
        select(ScopedAccessGrant.id).where(ScopedAccessGrant.user_id == user.id).limit(1)
    )
    if grant is not None:
        return True
    legacy = await db.scalar(
        select(CohortLmsEditor.id).where(CohortLmsEditor.user_id == user.id).limit(1)
    )
    return legacy is not None


async def user_has_any_ops_grant(db: AsyncSession, user: User) -> bool:
    if is_platform_ops(user):
        return True
    grant = await db.scalar(
        select(ScopedAccessGrant.id)
        .where(ScopedAccessGrant.user_id == user.id, ScopedAccessGrant.mode == "operations")
        .limit(1)
    )
    return grant is not None


async def user_can_author_master_lms(db: AsyncSession, user: User) -> bool:
    """True when user may create/edit standalone LMS courses, books, paths, missions, quiz bank."""
    if is_platform_lms_staff(user) or "lms_author" in user.role_values:
        return True
    grant = await db.scalar(
        select(ScopedAccessGrant.id)
        .where(
            ScopedAccessGrant.user_id == user.id,
            ScopedAccessGrant.can_author_courses.is_(True),
        )
        .limit(1)
    )
    return grant is not None


async def scoped_program_access_map(
    db: AsyncSession, user: User
) -> dict[uuid.UUID, ScopedMode]:
    """Direct program grants (`program_id -> mode`), plus any cohort parent program readable
    ONLY at Cohort level is NOT included here — only explicit program grants."""
    rows = (
        await db.execute(
            select(ScopedAccessGrant.program_id, ScopedAccessGrant.mode).where(
                ScopedAccessGrant.user_id == user.id,
                ScopedAccessGrant.program_id.is_not(None),
            )
        )
    ).all()
    out: dict[uuid.UUID, ScopedMode] = {}
    for pid, mode in rows:
        if pid is not None and mode in ("lms", "operations"):
            out[pid] = _higher_mode(out.get(pid), mode)  # type: ignore[assignment]
    return out


async def scoped_cohort_access_map(
    db: AsyncSession, user: User
) -> dict[uuid.UUID, ScopedMode]:
    """Effective cohort grants (`cohort_id -> 'operations' | 'lms'`), combining direct cohort
    grants, inherited program grants, and legacy `cohort_lms_editors`."""
    direct_cohorts = (
        await db.execute(
            select(ScopedAccessGrant.cohort_id, ScopedAccessGrant.mode).where(
                ScopedAccessGrant.user_id == user.id,
                ScopedAccessGrant.cohort_id.is_not(None),
            )
        )
    ).all()
    prog_grants = await scoped_program_access_map(db, user)
    legacy_cohorts = (
        await db.execute(
            select(CohortLmsEditor.cohort_id).where(CohortLmsEditor.user_id == user.id)
        )
    ).scalars().all()

    out: dict[uuid.UUID, ScopedMode] = {}
    for cid in legacy_cohorts:
        out[cid] = "lms"
    for cid, mode in direct_cohorts:
        if cid is not None and mode in ("lms", "operations"):
            out[cid] = _higher_mode(out.get(cid), mode)  # type: ignore[assignment]
    if prog_grants:
        cohort_rows = (
            await db.execute(
                select(Cohort.id, Cohort.program_id).where(
                    Cohort.program_id.in_(list(prog_grants.keys()))
                )
            )
        ).all()
        for cid, pid in cohort_rows:
            pm = prog_grants.get(pid)
            if pm is not None:
                out[cid] = _higher_mode(out.get(cid), pm)  # type: ignore[assignment]
    return out


# ── FastAPI dependencies ─────────────────────────────────────────────────────

async def require_lms_catalog_read(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Allow LMS content roles OR any user holding an active Program/Cohort LMS/Ops grant.

    Used by pickers and import-source browsers so granted instructors can pick
    ANY course, book, mission, quiz template, or program/cohort checklist item.
    """
    if is_lms_content_role(current_user) or await user_has_any_scoped_grant(db, current_user):
        return current_user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="LMS catalog access requires authoring privileges or a program/cohort grant",
    )


async def require_lms_master_write(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Allow creating/editing shared master LMS content (courses, books, paths, missions, quiz bank).

    Allows normal `require_lms_content` roles OR granted users whose grant has
    `can_author_courses=True`.
    """
    if is_lms_content_role(current_user) or await user_can_author_master_lms(db, current_user):
        return current_user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Master LMS content authoring is not enabled for this account",
    )


async def require_quiz_bank_write(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Allow authoring the shared Cohort Quiz Bank (questions + templates).

    Quizzes are a low-risk, deliberately shared surface, so this is the same
    population as `require_lms_catalog_read`: normal LMS content roles plus
    ANY active Program/Cohort grant. Unlike `require_lms_master_write`, it
    does not require the `can_author_courses` flag — a scoped instructor
    needs to be able to build the quiz they just attached to their cohort's
    checklist. `organization` role users stay org-scoped via
    `cohort_quiz_admin._resolve_quiz_org_scope`.
    """
    if is_lms_content_role(current_user) or await user_has_any_scoped_grant(db, current_user):
        return current_user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Quiz authoring requires LMS access",
    )


async def require_scoped_ops_role_or_ops(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Coarse dependency allowing Ops/Admin OR users with at least one `operations` grant.
    Specific endpoints still verify target program/cohort/session ownership inside the handler.
    """
    if is_platform_ops(current_user) or await user_has_any_ops_grant(db, current_user):
        return current_user
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Operations access required")


async def enforce_program_ops_access(db: AsyncSession, *, program_id: uuid.UUID, user: User) -> Program:
    program = await db.get(Program, program_id)
    if program is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program not found")
    if await has_program_ops_access(db, program_id=program_id, user=user):
        return program
    raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operations permission on this program required")


async def enforce_cohort_ops_access(db: AsyncSession, *, cohort_id: uuid.UUID, user: User) -> Cohort:
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    if await has_cohort_ops_access(db, cohort_id=cohort_id, user=user, cohort=cohort):
        return cohort
    raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operations permission on this cohort required")


# ── CRUD helpers for Admin & Program/Cohort management UIs ───────────────────

@dataclass
class ResolvedGrantRow:
    id: uuid.UUID
    user_id: uuid.UUID
    full_name: str
    email: str
    photo_url: str | None
    roles: list[str]
    scope_type: Literal["program", "cohort"]
    program_id: uuid.UUID | None
    program_name: str | None
    cohort_id: uuid.UUID | None
    cohort_name: str | None
    mode: ScopedMode
    can_author_courses: bool
    created_at: object


async def list_eligible_instructors(db: AsyncSession) -> list[dict]:
    users = (
        await db.execute(
            select(User)
            .where(User.status == "active", User.roles.any("instructor"))
            .order_by(User.full_name)
        )
    ).scalars().all()
    return [
        {
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "photo_url": u.photo_url,
            "roles": list(u.role_values),
        }
        for u in users
    ]


async def _hydrate_grants(db: AsyncSession, grants: list[ScopedAccessGrant]) -> list[dict]:
    if not grants:
        return []
    user_ids = list({g.user_id for g in grants})
    prog_ids = list({g.program_id for g in grants if g.program_id is not None})
    cohort_ids = list({g.cohort_id for g in grants if g.cohort_id is not None})

    users_by_id = {
        u.id: u
        for u in (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
    }
    progs_by_id = (
        {
            p.id: p
            for p in (await db.execute(select(Program).where(Program.id.in_(prog_ids)))).scalars().all()
        }
        if prog_ids
        else {}
    )
    cohorts_by_id = (
        {
            c.id: c
            for c in (await db.execute(select(Cohort).where(Cohort.id.in_(cohort_ids)))).scalars().all()
        }
        if cohort_ids
        else {}
    )
    # Resolve parent program names for cohort grants too so Admin overview shows "Program -> Cohort"
    cohort_prog_ids = list({
        c.program_id for c in cohorts_by_id.values() if c.program_id is not None and c.program_id not in progs_by_id
    })
    if cohort_prog_ids:
        for p in (await db.execute(select(Program).where(Program.id.in_(cohort_prog_ids)))).scalars().all():
            progs_by_id[p.id] = p

    out: list[dict] = []
    for g in grants:
        u = users_by_id.get(g.user_id)
        if u is None:
            continue
        scope_type: Literal["program", "cohort"] = "program" if g.program_id is not None else "cohort"
        cohort = cohorts_by_id.get(g.cohort_id) if g.cohort_id else None
        prog_id = g.program_id if g.program_id else (cohort.program_id if cohort else None)
        prog = progs_by_id.get(prog_id) if prog_id else None
        out.append(
            {
                "id": g.id,
                "user_id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "photo_url": u.photo_url,
                "roles": list(u.role_values),
                "scope_type": scope_type,
                "program_id": g.program_id,
                "program_name": prog.name if prog else None,
                "cohort_id": g.cohort_id,
                "cohort_name": cohort.name if cohort else None,
                "parent_program_id": prog_id,
                "mode": g.mode,
                "can_author_courses": bool(g.can_author_courses),
                "created_at": g.created_at,
            }
        )
    return out


async def list_program_grants(db: AsyncSession, program_id: uuid.UUID) -> list[dict]:
    grants = (
        await db.execute(
            select(ScopedAccessGrant)
            .where(ScopedAccessGrant.program_id == program_id)
            .order_by(ScopedAccessGrant.created_at.asc())
        )
    ).scalars().all()
    return await _hydrate_grants(db, list(grants))


async def list_cohort_grants(
    db: AsyncSession, cohort_id: uuid.UUID
) -> tuple[list[dict], list[dict]]:
    """Return `(direct_grants, inherited_program_grants)` for a cohort."""
    cohort = await db.get(Cohort, cohort_id)
    direct = (
        await db.execute(
            select(ScopedAccessGrant)
            .where(ScopedAccessGrant.cohort_id == cohort_id)
            .order_by(ScopedAccessGrant.created_at.asc())
        )
    ).scalars().all()

    inherited: list[ScopedAccessGrant] = []
    if cohort and cohort.program_id:
        inherited = list(
            (
                await db.execute(
                    select(ScopedAccessGrant)
                    .where(ScopedAccessGrant.program_id == cohort.program_id)
                    .order_by(ScopedAccessGrant.created_at.asc())
                )
            ).scalars().all()
        )
    return await _hydrate_grants(db, list(direct)), await _hydrate_grants(db, inherited)


async def upsert_program_grant(
    db: AsyncSession,
    *,
    program_id: uuid.UUID,
    user_id: uuid.UUID,
    mode: ScopedMode,
    can_author_courses: bool,
    actor_id: uuid.UUID,
) -> ScopedAccessGrant:
    existing = await db.scalar(
        select(ScopedAccessGrant).where(
            ScopedAccessGrant.program_id == program_id,
            ScopedAccessGrant.user_id == user_id,
        )
    )
    if existing is not None:
        existing.mode = mode
        existing.can_author_courses = can_author_courses
        await db.flush()
        return existing

    grant = ScopedAccessGrant(
        id=uuid.uuid4(),
        user_id=user_id,
        program_id=program_id,
        cohort_id=None,
        mode=mode,
        can_author_courses=can_author_courses,
        created_by_user_id=actor_id,
    )
    db.add(grant)
    await db.flush()
    return grant


async def upsert_cohort_grant(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    user_id: uuid.UUID,
    mode: ScopedMode,
    can_author_courses: bool,
    actor_id: uuid.UUID,
) -> ScopedAccessGrant:
    existing = await db.scalar(
        select(ScopedAccessGrant).where(
            ScopedAccessGrant.cohort_id == cohort_id,
            ScopedAccessGrant.user_id == user_id,
        )
    )
    if existing is not None:
        existing.mode = mode
        existing.can_author_courses = can_author_courses
        await db.flush()
        return existing

    grant = ScopedAccessGrant(
        id=uuid.uuid4(),
        user_id=user_id,
        program_id=None,
        cohort_id=cohort_id,
        mode=mode,
        can_author_courses=can_author_courses,
        created_by_user_id=actor_id,
    )
    db.add(grant)
    await db.flush()
    return grant


async def revoke_cohort_user_grant(
    db: AsyncSession, *, cohort_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    res = await db.execute(
        sa_delete(ScopedAccessGrant).where(
            ScopedAccessGrant.cohort_id == cohort_id,
            ScopedAccessGrant.user_id == user_id,
        )
    )
    res_legacy = await db.execute(
        sa_delete(CohortLmsEditor).where(
            CohortLmsEditor.cohort_id == cohort_id,
            CohortLmsEditor.user_id == user_id,
        )
    )
    return bool((res.rowcount or 0) + (res_legacy.rowcount or 0))


async def revoke_program_user_grant(
    db: AsyncSession, *, program_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    res = await db.execute(
        sa_delete(ScopedAccessGrant).where(
            ScopedAccessGrant.program_id == program_id,
            ScopedAccessGrant.user_id == user_id,
        )
    )
    return bool(res.rowcount or 0)


async def revoke_grant_by_id(db: AsyncSession, grant_id: uuid.UUID) -> bool:
    grant = await db.get(ScopedAccessGrant, grant_id)
    if grant is None:
        return False
    if grant.cohort_id is not None:
        await db.execute(
            sa_delete(CohortLmsEditor).where(
                CohortLmsEditor.cohort_id == grant.cohort_id,
                CohortLmsEditor.user_id == grant.user_id,
            )
        )
    await db.delete(grant)
    await db.flush()
    return True
