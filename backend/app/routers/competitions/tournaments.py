"""Cohort Tournament Management routers (2026-12).

Two surfaces matching the existing Competition domain split:
- Ops / Admin (`/competitions/admin/...`): full CRUD, bracket/round generation,
  batch pairing cards, match editing anytime, live match operation, and rubric
  points sync.
- Judge (`/competitions/judge/...`): cohort-scoped read of tournaments/brackets/
  standings + live match scoring controls (start, pause, goal, undo, end, reset).
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_judge
from app.db.session import get_db
from app.models.user import User
from app.routers.competitions.admin import _require_competitions_admin_access
from app.schemas.tournaments import (
    AddManualMatchIn,
    AddRoundMatchesIn,
    ApplyRubricResultOut,
    GenerateCupBracketIn,
    GenerateLeagueRoundsIn,
    MatchEndIn,
    MatchExtraTimeIn,
    MatchGoalActionIn,
    OpsEditMatchIn,
    TournamentCreateIn,
    TournamentDetailOut,
    TournamentSummaryOut,
    TournamentUpdateIn,
)
from app.services.competitions import tournament as tournament_service
from app.services.competitions.judges import require_judge_cohort_access
from app.services.org_access import can_read_cohort, require_org_manager
from app.services.scoped_access import has_cohort_lms_access, has_cohort_ops_access
from app.services.website_events import resolve_user_organization


async def _require_tournament_admin_access(
    request: Request,
    tournament_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> User:
    """Resolve `tournament_id -> cohort_id` and apply the same Ops/Org/Scoped access checks."""
    if any(r in current_user.role_values for r in ("admin", "operations", "facilitator", "lms_author")):
        return current_user

    t = await tournament_service.get_tournament_or_404(db, tournament_id)
    is_read = request.method in ("GET", "HEAD", "OPTIONS")

    if await has_cohort_ops_access(db, cohort_id=t.cohort_id, user=current_user):
        return current_user
    if is_read and await has_cohort_lms_access(db, cohort_id=t.cohort_id, user=current_user):
        return current_user

    if "organization" not in current_user.role_values:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
    if not is_read:
        require_org_manager(current_user)
    org = await resolve_user_organization(db, current_user)
    if org is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="No organization context")
    from app.models.sessions.cohort import Cohort

    cohort = await db.get(Cohort, t.cohort_id)
    if cohort is None or not await can_read_cohort(db, cohort, org.id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
    return current_user


async def _require_tournament_judge_access(
    tournament_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> User:
    t = await tournament_service.get_tournament_or_404(db, tournament_id)
    await require_judge_cohort_access(db, cohort_id=t.cohort_id, user=current_user)
    return current_user


# ── Ops / Admin Router ───────────────────────────────────────────────────

admin_tournament_router = APIRouter(
    prefix="/competitions/admin",
    tags=["competitions-tournaments-admin"],
)


@admin_tournament_router.get(
    "/cohorts/{cohort_id}/tournaments",
    response_model=list[TournamentSummaryOut],
    dependencies=[Depends(_require_competitions_admin_access)],
)
async def admin_list_cohort_tournaments(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.list_tournaments(db, cohort_id=cohort_id)


@admin_tournament_router.post(
    "/cohorts/{cohort_id}/tournaments",
    response_model=TournamentDetailOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(_require_competitions_admin_access)],
)
async def admin_create_tournament(
    cohort_id: uuid.UUID,
    payload: TournamentCreateIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.create_tournament(
        db, cohort_id=cohort_id, payload=payload, actor=current
    )


@admin_tournament_router.get(
    "/tournaments/{tournament_id}",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_get_tournament(
    tournament_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.get_tournament_detail(db, tournament_id=tournament_id)


@admin_tournament_router.patch(
    "/tournaments/{tournament_id}",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_update_tournament(
    tournament_id: uuid.UUID,
    payload: TournamentUpdateIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.update_tournament(
        db, tournament_id=tournament_id, payload=payload
    )


@admin_tournament_router.delete(
    "/tournaments/{tournament_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_delete_tournament(
    tournament_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    await tournament_service.delete_tournament(db, tournament_id=tournament_id)


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/generate-cup",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_generate_cup_bracket(
    tournament_id: uuid.UUID,
    payload: GenerateCupBracketIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.generate_cup_bracket(
        db, tournament_id=tournament_id, payload=payload
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/generate-rounds",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_generate_league_rounds(
    tournament_id: uuid.UUID,
    payload: GenerateLeagueRoundsIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.generate_league_rounds(
        db, tournament_id=tournament_id, payload=payload
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/round-matches",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_add_round_matches(
    tournament_id: uuid.UUID,
    payload: AddRoundMatchesIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.add_round_matches(
        db, tournament_id=tournament_id, payload=payload
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_add_manual_match(
    tournament_id: uuid.UUID,
    payload: AddManualMatchIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.add_manual_match(
        db, tournament_id=tournament_id, payload=payload
    )


@admin_tournament_router.patch(
    "/tournaments/{tournament_id}/matches/{match_id}",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_edit_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: OpsEditMatchIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.ops_edit_match(
        db, tournament_id=tournament_id, match_id=match_id, payload=payload
    )


@admin_tournament_router.delete(
    "/tournaments/{tournament_id}/matches/{match_id}",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_delete_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.delete_match(
        db, tournament_id=tournament_id, match_id=match_id
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/start",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_start_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.start_match(
        db, tournament_id=tournament_id, match_id=match_id, actor=current
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/pause",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_pause_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.pause_match(
        db, tournament_id=tournament_id, match_id=match_id
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/extra-time",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_extra_time_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchExtraTimeIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.add_extra_time(
        db,
        tournament_id=tournament_id,
        match_id=match_id,
        extra_seconds=payload.extra_seconds,
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/goal",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_record_goal(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchGoalActionIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.record_goal(
        db, tournament_id=tournament_id, match_id=match_id, side=payload.side, actor=current
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/undo-goal",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_undo_goal(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchGoalActionIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.undo_goal(
        db, tournament_id=tournament_id, match_id=match_id, side=payload.side
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/end-set",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_end_set(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchEndIn | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.end_set(
        db,
        tournament_id=tournament_id,
        match_id=match_id,
        actor=current,
        winner_team_id=payload.winner_team_id if payload else None,
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/end",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_end_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchEndIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.end_match(
        db,
        tournament_id=tournament_id,
        match_id=match_id,
        actor=current,
        winner_team_id=payload.winner_team_id,
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/reset",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_reset_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.reset_match(
        db, tournament_id=tournament_id, match_id=match_id
    )


@admin_tournament_router.post(
    "/tournaments/{tournament_id}/apply-rubric",
    response_model=ApplyRubricResultOut,
    dependencies=[Depends(_require_tournament_admin_access)],
)
async def admin_apply_rubric(
    tournament_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.apply_tournament_to_rubric(
        db, tournament_id=tournament_id, actor=current
    )


# ── Judge Router ─────────────────────────────────────────────────────────

judge_tournament_router = APIRouter(
    prefix="/competitions/judge",
    tags=["competitions-tournaments-judge"],
    dependencies=[Depends(require_judge)],
)


@judge_tournament_router.get(
    "/cohorts/{cohort_id}/tournaments",
    response_model=list[TournamentSummaryOut],
)
async def judge_list_cohort_tournaments(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await require_judge_cohort_access(db, cohort_id=cohort_id, user=current)
    return await tournament_service.list_tournaments(db, cohort_id=cohort_id)


@judge_tournament_router.get(
    "/tournaments/{tournament_id}",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_get_tournament(
    tournament_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.get_tournament_detail(db, tournament_id=tournament_id)


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/start",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_start_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.start_match(
        db, tournament_id=tournament_id, match_id=match_id, actor=current
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/pause",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_pause_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.pause_match(
        db, tournament_id=tournament_id, match_id=match_id
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/extra-time",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_extra_time_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchExtraTimeIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.add_extra_time(
        db,
        tournament_id=tournament_id,
        match_id=match_id,
        extra_seconds=payload.extra_seconds,
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/goal",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_record_goal(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchGoalActionIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.record_goal(
        db, tournament_id=tournament_id, match_id=match_id, side=payload.side, actor=current
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/undo-goal",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_undo_goal(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchGoalActionIn,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.undo_goal(
        db, tournament_id=tournament_id, match_id=match_id, side=payload.side
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/end-set",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_end_set(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchEndIn | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.end_set(
        db,
        tournament_id=tournament_id,
        match_id=match_id,
        actor=current,
        winner_team_id=payload.winner_team_id if payload else None,
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/end",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_end_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    payload: MatchEndIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await tournament_service.end_match(
        db,
        tournament_id=tournament_id,
        match_id=match_id,
        actor=current,
        winner_team_id=payload.winner_team_id,
    )


@judge_tournament_router.post(
    "/tournaments/{tournament_id}/matches/{match_id}/reset",
    response_model=TournamentDetailOut,
    dependencies=[Depends(_require_tournament_judge_access)],
)
async def judge_reset_match(
    tournament_id: uuid.UUID,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    return await tournament_service.reset_match(
        db, tournament_id=tournament_id, match_id=match_id
    )


router = APIRouter()
router.include_router(admin_tournament_router)
router.include_router(judge_tournament_router)
