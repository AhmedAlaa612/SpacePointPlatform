"""Manual team management for ops (2026-08-26) — a hands-on complement to
the Roster import, not a replacement for it. Roster import is for the bulk
case (a whole tracker sheet at once); this is for the one-off corrections
that always come up afterward — a late signup, a team that needs splitting,
someone who switched teams — without re-uploading a whole sheet to change
one row.

Reuses the exact same identity/registration primitives Roster import uses
per row (`resolve_or_create_contact` -> `register` -> `sync_registration_lms`)
for "register a brand-new person and add them to a team" in one action, and
`services/teams.py`'s `join_team`/`leave_team` for plain membership changes.
Adds only what neither already had: rename, a guarded delete, and a
member-listing view with names/emails resolved.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.competitions.judging import CompetitionScore
from app.models.lms.program import LmsProgramItem, LmsProgramTeamItemProgress
from app.models.missions.mission import MissionAttempt
from app.models.sessions.cohort import Cohort
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.team import Team, TeamMember
from app.models.user import User, UserRole
from app.services.lms.ops_integration import sync_registration_lms
from app.services.sessions.registration import register
from app.services.spine.identity import normalize_email, resolve_or_create_contact
from app.services.teams import join_team, leave_team, team_member_ids, teams_for_cohort


async def create_empty_team(
    db: AsyncSession, *, cohort_id: uuid.UUID, name: str, created_by: uuid.UUID, is_observer: bool = False,
) -> Team:
    """Not `services/teams.py::create_team` — that always adds `created_by`
    as a member too, correct for a student self-forming a team but wrong
    here: an ops account creating a team shell for students to be added to
    afterward is not itself a competitor. `created_by` is still recorded
    for audit, just never turned into membership.

    Assign rebuild (2026-10): `roster_team_id` is seeded to the name
    itself, so the grouping code and the display name start identical and
    students rename later via the deadline-gated rename (which only ever
    touches `name`)."""
    team = Team(
        id=uuid.uuid4(), name=name, cohort_id=cohort_id, created_by=created_by,
        roster_team_id=name, is_observer=is_observer,
    )
    from app.services.teams import generate_unique_join_code
    team.join_code = await generate_unique_join_code(db, cohort_id=cohort_id)
    db.add(team)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError:
        raise HTTPException(409, detail="A team with this name already exists in this cohort")
    return team


async def _hydrate_teams_with_members(db: AsyncSession, teams: list[Team]) -> list[dict]:
    if not teams:
        return []
    team_ids = [t.id for t in teams]
    member_links = (
        await db.execute(
            select(TeamMember.team_id, TeamMember.user_id)
            .where(TeamMember.team_id.in_(team_ids))
        )
    ).all()
    user_ids = {uid for _, uid in member_links}
    users_by_id = {
        u.id: u
        for u in (
            (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
            if user_ids
            else []
        )
    }
    members_by_team: dict[uuid.UUID, list[User]] = {}
    for tid, uid in member_links:
        u = users_by_id.get(uid)
        if u is not None:
            members_by_team.setdefault(tid, []).append(u)
    for mlist in members_by_team.values():
        mlist.sort(key=lambda u: ((u.full_name or "").lower(), (u.email or "").lower()))

    out = []
    for team in teams:
        members = members_by_team.get(team.id, [])
        out.append(
            {
                "id": team.id,
                "name": team.name,
                "cohort_id": team.cohort_id,
                "member_ids": [m.id for m in members],
                "member_names": [m.full_name for m in members],
                "member_emails": [m.email for m in members],
                "is_observer": getattr(team, "is_observer", False),
                "join_code": getattr(team, "join_code", None),
                "roster_team_id": getattr(team, "roster_team_id", None),
                "mission_name": getattr(team, "mission_name", None),
                "mission_summary": getattr(team, "mission_summary", None),
            }
        )
    return out


async def get_team_with_members(db: AsyncSession, *, team_id: uuid.UUID) -> dict:
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    return (await _hydrate_teams_with_members(db, [team]))[0]


async def list_teams_with_members(db: AsyncSession, *, cohort_id: uuid.UUID) -> list[dict]:
    teams = list(await teams_for_cohort(db, cohort_id=cohort_id))
    return await _hydrate_teams_with_members(db, teams)


async def list_teams_with_members_paged(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    q: str | None = None,
    team_filter: str = "all",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    from app.schemas.pagination import build_page, clamp_pagination

    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = select(Team).where(Team.cohort_id == cohort_id)
    if team_filter == "student":
        stmt = stmt.where(Team.is_observer.is_(False))
    elif team_filter == "observer":
        stmt = stmt.where(Team.is_observer.is_(True))

    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Team.name.ilike(like),
                # Mission name is what ops screens actually show next to the
                # team name (2026-12) — searching for it must find the team.
                Team.mission_name.ilike(like),
                Team.roster_team_id.ilike(like),
                Team.join_code.ilike(like),
                exists(
                    select(1)
                    .select_from(TeamMember)
                    .join(User, User.id == TeamMember.user_id)
                    .where(
                        TeamMember.team_id == Team.id,
                        or_(User.full_name.ilike(like), User.email.ilike(like)),
                    )
                ),
            )
        )

    total = int(
        (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
    )
    page_teams = (
        await db.execute(stmt.order_by(Team.name).offset(offset).limit(safe_size))
    ).scalars().all()
    items = await _hydrate_teams_with_members(db, list(page_teams))
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def regenerate_team_code(db: AsyncSession, *, team_id: uuid.UUID) -> Team:
    """Ops regen — new unique code within the cohort."""
    from app.services.teams import generate_unique_join_code
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    if team.cohort_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This team has no cohort")
    team.join_code = await generate_unique_join_code(db, cohort_id=team.cohort_id)
    await db.flush()
    return team


async def rename_team(db: AsyncSession, *, team_id: uuid.UUID, name: str) -> Team:
    """Case-insensitive collision within the same cohort raises 409 (see
    `models/team.py`'s module docstring for the expression index this
    relies on). The mutation itself happens *inside* the `begin_nested()`
    block, not before it — found live, 2026-09-14 (see `create_team`'s own
    docstring for the same fix and why it matters): setting `team.name`
    first and only wrapping the `flush()` left the Session's outer
    transaction marked deactive after a caught collision, so the *next*
    unrelated operation on `db` raised an unhandled `PendingRollbackError`
    instead of this function's clean 409 actually being the end of it."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    try:
        async with db.begin_nested():
            team.name = name
            await db.flush()
    except IntegrityError:
        raise HTTPException(409, detail="A team with this name already exists in this cohort")
    return team


async def set_team_mission_summary(
    db: AsyncSession, *, team_id: uuid.UUID,
    mission_name: str | None = None,
    summary: str | None = None,
    set_mission_name: bool = False,
    set_summary: bool = False,
) -> Team:
    """Ops-side edit of a team's judge-facing mission identity (2026-12).

    Deliberately unconditional: no deadline, no final-lock and no checkpoint
    check, unlike the student's own `set_mission_summary`
    (routers/lms/student.py). Ops fixing a typo or a missing brief the night
    before judging is exactly the case this exists for, and the team's final
    submission lock is already the student-side gate — ops is the escape
    hatch, same posture `unlock_team_submission` takes for the lock itself.

    `set_mission_name`/`set_summary` distinguish "not sent" (leave alone)
    from "sent as empty" (clear) — a plain `None` default can't express both,
    and PATCH semantics need to. The word cap is NOT enforced here on
    purpose: ops may need to fit an already-approved summary, and this is
    the only path that can edit after the student deadline."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    if set_mission_name:
        name = (mission_name or "").strip()
        if len(name) > 150:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mission name is too long (max 150 characters)")
        team.mission_name = name or None
    if set_summary:
        summary_text = (summary or "").strip()
        team.mission_summary = summary_text or None
    await db.flush()
    return team


async def delete_team(db: AsyncSession, *, team_id: uuid.UUID) -> None:
    """Deletes a team and cascades all dependent records (scores, checklist progress,
    team memberships, and mission attempts) so ops can freely delete teams."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")

    # Cascade dependent records
    await db.execute(delete(CompetitionScore).where(CompetitionScore.team_id == team_id))
    await db.execute(
        delete(LmsProgramTeamItemProgress).where(LmsProgramTeamItemProgress.team_id == team_id)
    )
    await db.execute(delete(TeamMember).where(TeamMember.team_id == team_id))
    await db.execute(delete(MissionAttempt).where(MissionAttempt.team_id == team_id))

    await db.delete(team)
    await db.flush()


async def add_existing_member(db: AsyncSession, *, team_id: uuid.UUID, user_id: uuid.UUID) -> None:
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")

    is_team_observer = getattr(team, "is_observer", False)
    is_user_observer = "observer" in user.role_values

    if is_team_observer and not is_user_observer and "student" not in user.role_values:
        # Assign rebuild (2026-10): dropping a staffer (non-student) onto
        # an observer team promotes them to observer in place, so they
        # show up under the Observers toggle immediately. Pure students
        # still hit the partition guard below — they must be onboarded
        # through the Students flow, never silently converted.
        user.roles = [*user.roles, UserRole.observer]
        await db.flush()
        is_user_observer = True

    if is_team_observer and not is_user_observer:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Cannot add a regular student to an observer team. Only observers can join observer teams.",
        )
    if not is_team_observer and is_user_observer:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Cannot add an observer to a student team.",
        )

    if team.cohort_id:
        cohort = await db.get(Cohort, team.cohort_id)
        if cohort:
            contact_id = user.contact_id
            if contact_id is None and user.email:
                contact, _ = await resolve_or_create_contact(
                    db, full_name=user.full_name, email=user.email,
                    contact_roles=["observer"] if is_team_observer else ["student"],
                    role_event_source="desk",
                )
                user.contact_id = contact.id
                contact_id = contact.id
            if contact_id:
                existing_reg = (await db.execute(
                    select(Registration).where(
                        Registration.contact_id == contact_id,
                        Registration.cohort_id == cohort.id,
                        Registration.status != "cancelled",
                    )
                )).scalars().first()
                if not existing_reg:
                    existing_reg = await register(
                        db, contact_id=contact_id, cohort_id=cohort.id, registered_via="desk", payment_status="waived",
                    )
                mode = "observer" if is_team_observer else "participant"
                await sync_registration_lms(
                    db, registration=existing_reg, cohort=cohort, create_account=True,
                    send_welcome_email=False, mode=mode,
                )
    await join_team(db, team_id=team_id, user_id=user_id)
    if team.cohort_id:
        # Single-team rule (2026-10 rebuild): moving onto this team leaves
        # every other team in the same cohort.
        other_team_ids = (await db.execute(
            select(TeamMember.team_id)
            .join(Team, Team.id == TeamMember.team_id)
            .where(
                Team.cohort_id == team.cohort_id,
                TeamMember.user_id == user.id,
                TeamMember.team_id != team.id,
            )
        )).scalars().all()
        for other_id in other_team_ids:
            await leave_team(db, team_id=other_id, user_id=user.id)


async def register_and_add_member(
    db: AsyncSession, *, team_id: uuid.UUID, full_name: str, email: str,
    phone: str | None = None, school: str | None = None, send_welcome_email: bool = True,
) -> tuple[User, uuid.UUID | None]:
    """The single-row equivalent of Roster import's per-row logic — same
    find-or-create-contact -> register -> sync_registration_lms chain, so a
    person added this way is indistinguishable from one who came through
    the bulk sheet. Returns the new registration's id alongside the user so
    the caller can enqueue the ticket email the same way the roster import
    does — None when this contact already had a registration for the
    cohort, so the caller doesn't fire a ticket job for someone who (per
    issue_ticket's own idempotency check) most likely already has one.

    The account itself always gets created (`join_team` needs a real
    `user_id`) — `send_welcome_email=False` only suppresses the "Your
    SpacePoint learning account" notification, not the account."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    cohort = await db.get(Cohort, team.cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team has no cohort")

    is_team_observer = getattr(team, "is_observer", False)

    contact, _ = await resolve_or_create_contact(
        db, full_name=full_name, phone=phone, email=email,
        contact_roles=["observer"] if is_team_observer else ["student"],
        role_event_source="desk", organization_name=school,
    )
    norm_email = normalize_email(email)
    existing = (await db.execute(
        select(Registration)
        .join(Contact, Contact.id == Registration.contact_id)
        .where(
            Registration.cohort_id == cohort.id,
            Registration.status != "cancelled",
            (Registration.contact_id == contact.id) | (func.lower(Contact.email) == norm_email),
        )
        .order_by(Registration.created_at.asc())
    )).scalars().first()
    if existing is None:
        existing = (await db.execute(
            select(Registration).where(Registration.contact_id == contact.id, Registration.cohort_id == cohort.id)
        )).scalars().first()

    is_new_registration = existing is None
    registration = existing or await register(
        db, contact_id=contact.id, cohort_id=cohort.id, registered_via="desk", payment_status="waived",
    )

    mode = "observer" if is_team_observer else "participant"
    user = await sync_registration_lms(
        db, registration=registration, cohort=cohort, create_account=True,
        send_welcome_email=send_welcome_email, mode=mode,
    )
    if user is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Registered, but couldn't create a student account (email may already belong to a different account)",
        )
    if is_team_observer:
        roles = [r for r in user.roles if r != UserRole.student]
        if UserRole.observer not in roles:
            roles.append(UserRole.observer)
        user.roles = roles
    await join_team(db, team_id=team_id, user_id=user.id)
    return user, (registration.id if is_new_registration else None)


async def remove_member(db: AsyncSession, *, team_id: uuid.UUID, user_id: uuid.UUID) -> None:
    await leave_team(db, team_id=team_id, user_id=user_id)


async def finalize_team_submission(db: AsyncSession, *, team_id: uuid.UUID, locked_by_user_id: uuid.UUID) -> Team:
    """The FINAL GATE button's one write — the caller (the student router)
    has already checked `team_final_submit_readiness`
    (`services/lms/program.py`), so this function only performs the
    mutation itself, staying a plain reusable write rather than
    re-deriving checklist status here too. Idempotent: calling it again on
    an already-locked team is a no-op, not a second lock — a stale
    double-click must never clobber the original `final_locked_by`/
    `final_locked_at`."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    if team.final_locked_at is None:
        now = datetime.now(timezone.utc)
        team.final_locked_at = now
        if team.first_locked_at is None:
            team.first_locked_at = now
        team.final_locked_by = locked_by_user_id
        team.final_lock_penalty = None
        team.final_lock_notes = None
        await db.flush()
    return team


async def lock_team_submission(
    db: AsyncSession,
    *,
    team_id: uuid.UUID,
    locked_by_user_id: uuid.UUID,
    penalty_points: float | None = None,
    notes: str | None = None,
) -> Team:
    """Ops-only final submission lock — locks a team's final submission (even
    after deadline or with incomplete items) and optionally records a penalty
    deduction and note on the final submission gate."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    now = datetime.now(timezone.utc)
    if team.final_locked_at is None:
        team.final_locked_at = now
    if team.first_locked_at is None:
        team.first_locked_at = now
    team.final_locked_by = locked_by_user_id

    norm_penalty: float | None = None
    if penalty_points is not None:
        try:
            val = float(penalty_points)
            if val != 0.0:
                norm_penalty = -abs(val)
        except (ValueError, TypeError):
            norm_penalty = None
    clean_notes = (notes or "").strip() or None
    team.final_lock_penalty = norm_penalty
    team.final_lock_notes = clean_notes[:255] if clean_notes else None
    await db.flush()
    return team


async def unlock_team_submission(db: AsyncSession, *, team_id: uuid.UUID) -> Team:
    """Ops-only reopen — clears both lock columns so the team's checklist
    writes are unblocked again. See `Team.final_locked_at`'s own docstring
    for why this is the only way a lock ever clears (a team can never
    re-open its own submission). first_locked_at is preserved for auditing."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    team.final_locked_at = None
    team.final_locked_by = None
    team.final_lock_penalty = None
    team.final_lock_notes = None
    await db.flush()
    return team


async def team_checkpoint_states(db: AsyncSession, *, team_id: uuid.UUID) -> list[dict]:
    """Every checkpoint gate on this team's own checklist with this team's
    lock state — read-only backing for the ops Teams tab's gate badges.
    A gate with no team row yet reads `pending` (never locked). Raises 404
    when the team (or its checklist) doesn't exist."""
    from app.services.lms.program import resolve_cohort_program

    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    if team.cohort_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team has no cohort checklist")
    resolved = await resolve_cohort_program(db, team.cohort_id)
    if resolved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team's cohort has no checklist")
    _program, items = resolved
    checkpoints = sorted(
        (i for i in items if i.item_type == "checkpoint"), key=lambda i: i.position,
    )
    states = {c.id: "pending" for c in checkpoints}
    locked_ats = {}
    locked_by_user_ids = {}
    penalties: dict[uuid.UUID, tuple[float | None, str | None]] = {}
    if checkpoints:
        rows = (await db.execute(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.team_id == team.id,
                LmsProgramTeamItemProgress.item_id.in_([c.id for c in checkpoints]),
            )
        )).scalars().all()
        updater_ids = {r.updated_by_user_id for r in rows if r.updated_by_user_id}
        updater_names = {}
        if updater_ids:
            u_rows = (await db.execute(select(User.id, User.full_name).where(User.id.in_(updater_ids)))).all()
            updater_names = {r[0]: (r[1] or "") for r in u_rows}
        for progress in rows:
            states[progress.item_id] = progress.status
            if progress.status == "done":
                locked_ats[progress.item_id] = progress.completed_at or progress.updated_at
                locked_by_user_ids[progress.item_id] = progress.updated_by_user_id
                penalties[progress.item_id] = (progress.penalty_points, progress.penalty_notes)
    return [
        {
            "item_id": c.id,
            "title": c.title,
            "position": c.position,
            "status": states[c.id],
            "locked_at": locked_ats.get(c.id),
            "locked_by_user_id": locked_by_user_ids.get(c.id),
            "locked_by_name": updater_names.get(locked_by_user_ids.get(c.id)) if locked_by_user_ids.get(c.id) else None,
            "penalty_points": penalties.get(c.id, (None, None))[0],
            "penalty_notes": penalties.get(c.id, (None, None))[1],
        }
        for c in checkpoints
    ]


async def lock_team_checkpoint(
    db: AsyncSession,
    *,
    team_id: uuid.UUID,
    checkpoint_item_id: uuid.UUID,
    locked_by_user_id: uuid.UUID,
    penalty_points: float | None = None,
    notes: str | None = None,
) -> Team:
    """Ops-only checkpoint lock — locks a specific checkpoint gate on behalf
    of a team and optionally records a penalty deduction and note."""
    from app.services.lms.program import _get_or_create_team_progress, resolve_cohort_program

    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    target = await db.get(LmsProgramItem, checkpoint_item_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checkpoint item not found")
    if target.item_type != "checkpoint":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This item isn't a checkpoint")
    if team.cohort_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team has no cohort checklist")
    resolved = await resolve_cohort_program(db, team.cohort_id)
    if resolved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team's cohort has no checklist")
    _program, items = resolved
    if target.id not in {i.id for i in items}:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="This checkpoint isn't on the team's checklist",
        )
    progress = await _get_or_create_team_progress(db, item_id=target.id, team_id=team.id)
    now = datetime.now(timezone.utc)
    progress.status = "done"
    if progress.completed_at is None:
        progress.completed_at = now
    progress.confirmed_by_user_id = locked_by_user_id
    progress.updated_by_user_id = locked_by_user_id
    progress.updated_at = now

    norm_penalty: float | None = None
    if penalty_points is not None:
        try:
            val = float(penalty_points)
            if val != 0.0:
                norm_penalty = -abs(val)
        except (ValueError, TypeError):
            norm_penalty = None
    clean_notes = (notes or "").strip() or None
    progress.penalty_points = norm_penalty
    progress.penalty_notes = clean_notes[:255] if clean_notes else None
    await db.flush()
    from app.services.lms.points import award_program_item_target
    await award_program_item_target(db, item=target, target=progress)
    return team


async def unlock_team_checkpoint(db: AsyncSession, *, team_id: uuid.UUID, checkpoint_item_id: uuid.UUID) -> Team:
    """Ops-only checkpoint reopen — clears the target checkpoint's team
    lock *and cascades down*: every checkpoint positioned at or after the
    target on this team's own checklist is reset too (a later gate must
    never read locked while an earlier one just reopened), plus the team's
    final lock, so the team can re-work and re-lock the section. Only
    checkpoint rows reset — section items above stay done, the team
    re-locks rather than re-does them. first_locked_at is preserved for
    auditing, same as `unlock_team_submission`. Idempotent: unlocking an
    already-open checkpoint still clears anything locked after it (and the
    final lock), rather than no-op-ing on the target alone."""
    from app.services.lms.program import resolve_cohort_program

    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    target = await db.get(LmsProgramItem, checkpoint_item_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checkpoint item not found")
    if target.item_type != "checkpoint":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This item isn't a checkpoint")
    if team.cohort_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team has no cohort checklist")
    resolved = await resolve_cohort_program(db, team.cohort_id)
    if resolved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team's cohort has no checklist")
    _program, items = resolved
    if target.id not in {i.id for i in items}:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="This checkpoint isn't on the team's checklist",
        )
    cascade_ids = [
        i.id for i in items
        if i.item_type == "checkpoint" and i.position >= target.position
    ]
    if cascade_ids:
        rows = (await db.execute(
            select(LmsProgramTeamItemProgress).where(
                LmsProgramTeamItemProgress.team_id == team.id,
                LmsProgramTeamItemProgress.item_id.in_(cascade_ids),
            )
        )).scalars().all()
        for progress in rows:
            progress.status = "pending"
            progress.completed_at = None
            progress.confirmed_by_user_id = None
            progress.penalty_points = None
            progress.penalty_notes = None
    team.final_locked_at = None
    team.final_locked_by = None
    team.final_lock_penalty = None
    team.final_lock_notes = None
    await db.flush()
    return team


async def reset_observer_team(db: AsyncSession, *, team_id: uuid.UUID) -> Team:
    """Wipes deliverables, clears locks, and deletes any competition scores
    for an observer team. Raises 403 if team is not an observer team."""
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    if not getattr(team, "is_observer", False):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Only observer teams can be reset")

    team.final_locked_at = None
    team.final_locked_by = None
    team.final_lock_penalty = None
    team.final_lock_notes = None

    team_rows = (await db.execute(
        select(LmsProgramTeamItemProgress).where(LmsProgramTeamItemProgress.team_id == team.id)
    )).scalars().all()
    for progress in team_rows:
        progress.status = "pending"
        progress.completed_at = None
        progress.confirmed_by_user_id = None
        progress.submitted_url = None
        progress.submitted_text = None
        progress.submitted_links = None
        progress.updated_by_user_id = None
        progress.updated_at = None
        progress.penalty_points = None
        progress.penalty_notes = None

    await db.execute(
        delete(CompetitionScore).where(CompetitionScore.team_id == team.id)
    )

    await db.flush()
    return team
