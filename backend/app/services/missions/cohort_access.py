"""Instructor cohort-scoped Missions access (2026-08-17) — the boss's ask
for instructors to track/gate/review their own cohort's Design runs,
without becoming ops/facilitator generally.

Reuses `SessionInstructor` exactly as `services/sessions/delivery.py::
_get_deliverable_session` already does for session delivery/roster, rather
than inventing a second "instructor owns cohort X" concept. A dedicated
cohort-level grant table (`CohortInstructor`) existed once for this same
purpose and was removed 2026-08-01 because it drifted from the real
staffing source of truth (`SessionInstructor`) — reintroducing that drift
risk here would undo that fix.

Same "staff OR a row here" composition as `authorization.py::
require_mission_manager_or_staff`, and the same plain-async-helper shape
(not a `Depends` factory) — this codebase's stated convention for
per-resource checks.
"""

from __future__ import annotations

import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.lms.program import CohortLmsEditor
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.session import Session, SessionInstructor
from app.models.user import User
from app.services.missions.authorization import is_staff


async def instructor_cohort_ids(db: AsyncSession, *, user: User) -> set[uuid.UUID] | None:
    """`None` means no restriction (staff — operations/facilitator/admin).
    Otherwise the set of cohort_ids this instructor is assigned to via
    `SessionInstructor` OR granted LMS edit access via `CohortLmsEditor` OR
    manages/observes via their Organization sandbox membership."""
    if is_staff(user):
        return None
    session_cohorts = (await db.execute(
        select(Session.cohort_id)
        .join(SessionInstructor, SessionInstructor.session_id == Session.id)
        .where(SessionInstructor.user_id == user.id)
        .distinct()
    )).scalars().all()
    editor_cohorts = (await db.execute(
        select(CohortLmsEditor.cohort_id)
        .where(CohortLmsEditor.user_id == user.id)
        .distinct()
    )).scalars().all()
    from app.services.scoped_access import scoped_cohort_access_map

    scoped_map = await scoped_cohort_access_map(db, user)
    allowed = set(session_cohorts) | set(editor_cohorts) | set(scoped_map.keys())

    if "organization" in user.role_values:
        from app.services.org_access import accessible_org_cohort_ids, cohort_organization_id
        from app.services.website_events import resolve_user_organization

        org = await resolve_user_organization(db, user)
        if org is not None:
            org_allowed = await accessible_org_cohort_ids(db, org, user)
            if org_allowed is None:
                org_cohorts = (await db.execute(
                    select(Cohort.id)
                    .outerjoin(Program, Program.id == Cohort.program_id)
                    .where((Cohort.organization_id == org.id) | (Program.organization_id == org.id))
                )).scalars().all()
                allowed.update(org_cohorts)
            else:
                allowed.update(org_allowed)
    return allowed


async def is_cohort_lms_editor(db: AsyncSession, *, cohort_id: uuid.UUID, user: User) -> bool:
    """Return True if user is staff (admin, operations, facilitator) OR has a scoped
    LMS/Operations grant (cohort-level or inherited from program) OR legacy
    CohortLmsEditor OR an org manager permitted on this cohort."""
    if is_staff(user):
        return True
    from app.services.scoped_access import has_cohort_lms_access

    if await has_cohort_lms_access(db, cohort_id=cohort_id, user=user):
        return True
    if "organization" in user.role_values:
        from app.services.org_access import is_cohort_org_manager

        cohort = await db.get(Cohort, cohort_id)
        if cohort is not None and await is_cohort_org_manager(db, cohort, user):
            return True
    return False


async def require_cohort_access(db: AsyncSession, *, cohort_id: uuid.UUID, user: User) -> None:
    """Instructor OR staff, cohort-scoped — the check every cohort-scoped
    Missions endpoint shares. 404s, not 403s, on a cohort the instructor
    isn't assigned to (matches `_get_deliverable_session`'s "don't leak
    existence" convention)."""
    allowed = await instructor_cohort_ids(db, user=user)
    if allowed is not None and cohort_id not in allowed:
        raise HTTPException(404, detail="Cohort not found")
