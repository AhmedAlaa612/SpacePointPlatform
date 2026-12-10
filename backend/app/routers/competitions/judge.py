"""Judge scoring surface (2026-08-24) — `/competitions/judge/*`, gated by
`require_judge`. Every route is cohort-scoped via
`services/competitions/judges.py::require_judge_cohort_access` on top of
the role gate, same split `/missions/instructor` uses for instructors —
a judge with no `CompetitionJudge` row for a cohort 404s on it rather than
403ing, so a judge can't tell a real cohort they're not assigned to apart
from one that doesn't exist.
"""

from typing import Literal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_judge
from app.db.session import get_db
from app.models.lms.program import LmsProgramTeamItemProgress
from app.models.missions.design import Design
from app.models.missions.mission import MissionAttempt
from app.models.sessions.cohort import Cohort
from app.models.team import Team, TeamMember
from app.models.user import User
from app.routers.missions.design import design_state_out
from app.schemas.competitions import (
    CompetitionJudgeCohortOut, CompetitionJudgeTeamOut, CompetitionMissionRunOut, CompetitionScoreIn,
    CompetitionScoreOut, CompetitionSubmissionItemOut, CompetitionTeamDetailOut,
)
from app.schemas.missions_design import DesignStateOut
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.schemas.teams import TeamOut
from app.services.competitions.judges import assigned_cohorts, require_judge_cohort_access
from app.services.competitions.judging import get_own_score, get_rubric, scored_team_ids, submit_score
from app.services.lms.program import effective_cohort_program_items, team_mission_run_items, team_submission_items
from app.services.teams import team_member_ids, teams_for_cohort

router = APIRouter(
    prefix="/competitions/judge", tags=["competitions-judge"],
    dependencies=[Depends(require_judge)],
)


async def _team_out(db: AsyncSession, team: Team) -> TeamOut:
    member_ids = await team_member_ids(db, team_id=team.id)
    members = [await db.get(User, uid) for uid in member_ids]
    return TeamOut(
        id=team.id, name=team.name, cohort_id=team.cohort_id, member_ids=member_ids,
        member_names=[m.full_name for m in members if m is not None],
        mission_name=getattr(team, "mission_name", None),
        mission_summary=getattr(team, "mission_summary", None),
    )


async def _team_or_404(db: AsyncSession, team_id: uuid.UUID, *, current: User) -> Team:
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    await require_judge_cohort_access(db, cohort_id=team.cohort_id, user=current)
    return team


@router.get("/cohorts", response_model=list[CompetitionJudgeCohortOut])
async def list_my_cohorts(
    scope: Literal["all", "org"] = Query("all"),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    rows = await assigned_cohorts(db, user=current)
    is_pure_org = "organization" in current.role_values and "judge" not in current.role_values
    if scope == "org" or is_pure_org:
        from app.models.sessions.program import Program

        prog_ids = {c.program_id for c, _ in rows}
        prog_org_map: dict[uuid.UUID, uuid.UUID | None] = {}
        if prog_ids:
            p_rows = (
                await db.execute(select(Program.id, Program.organization_id).where(Program.id.in_(prog_ids)))
            ).all()
            prog_org_map = dict(p_rows)
        rows = [
            (cohort, program_name)
            for cohort, program_name in rows
            if current.organization_id
            and (
                cohort.organization_id == current.organization_id
                or prog_org_map.get(cohort.program_id) == current.organization_id
            )
        ]
    return [
        CompetitionJudgeCohortOut(id=cohort.id, name=cohort.name, program_name=program_name)
        for cohort, program_name in rows
    ]


async def _batch_team_outs(db: AsyncSession, teams: list[Team]) -> dict[uuid.UUID, TeamOut]:
    if not teams:
        return {}
    team_ids = [t.id for t in teams]
    links = (
        await db.execute(
            select(TeamMember.team_id, TeamMember.user_id)
            .where(TeamMember.team_id.in_(team_ids))
            .order_by(TeamMember.user_id)
        )
    ).all()
    user_ids = {uid for _, uid in links}
    users_by_id = {
        u.id: u
        for u in (
            (await db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
            if user_ids
            else []
        )
    }
    member_ids_by_team: dict[uuid.UUID, list[uuid.UUID]] = {}
    member_names_by_team: dict[uuid.UUID, list[str]] = {}
    for tid, uid in links:
        member_ids_by_team.setdefault(tid, []).append(uid)
        u = users_by_id.get(uid)
        if u is not None:
            member_names_by_team.setdefault(tid, []).append(u.full_name)
    return {
        t.id: TeamOut(
            id=t.id,
            name=t.name,
            cohort_id=t.cohort_id,
            member_ids=member_ids_by_team.get(t.id, []),
            member_names=member_names_by_team.get(t.id, []),
            mission_name=getattr(t, "mission_name", None),
            mission_summary=getattr(t, "mission_summary", None),
        )
        for t in teams
    }


async def _list_judge_teams_all(
    db: AsyncSession,
    *,
    cohort_id: uuid.UUID,
    mode: Literal["participant", "observer", "all"],
    current: User,
) -> list[CompetitionJudgeTeamOut]:
    await require_judge_cohort_access(db, cohort_id=cohort_id, user=current)
    if await db.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    teams = list(await teams_for_cohort(db, cohort_id=cohort_id))
    if mode == "participant":
        teams = [t for t in teams if not getattr(t, "is_observer", False)]
    elif mode == "observer":
        teams = [t for t in teams if getattr(t, "is_observer", False)]
    scored = await scored_team_ids(db, judge_user_id=current.id, cohort_id=cohort_id)

    resolved = await effective_cohort_program_items(db, cohort_id)
    team_items = []
    if resolved is not None:
        _, items, _ = resolved
        team_items = [i for i in items if i.scope == "team" and i.item_type != "mission_run"]
    required_team_items = [i for i in team_items if not i.optional] or team_items
    total_items = len(required_team_items)

    progress_by_team_item: dict[tuple[uuid.UUID, uuid.UUID], LmsProgramTeamItemProgress] = {}
    if teams and required_team_items:
        progress_rows = (
            await db.execute(
                select(LmsProgramTeamItemProgress).where(
                    LmsProgramTeamItemProgress.team_id.in_([t.id for t in teams]),
                    LmsProgramTeamItemProgress.item_id.in_([i.id for i in required_team_items]),
                )
            )
        ).scalars().all()
        for p in progress_rows:
            progress_by_team_item[(p.team_id, p.item_id)] = p

    base_map = await _batch_team_outs(db, teams)
    out = []
    for team in teams:
        base = base_map[team.id]
        done_count = sum(
            1
            for item in required_team_items
            if (p := progress_by_team_item.get((team.id, item.id))) is not None
            and (
                p.status == "done"
                or p.status == "awaiting_confirmation"
                or bool(p.submitted_url)
                or bool(p.submitted_text)
                or bool(p.submitted_links)
            )
        )
        pct = round(100 * done_count / total_items) if total_items else 0

        out.append(
            CompetitionJudgeTeamOut(
                **base.model_dump(),
                already_scored=team.id in scored,
                locked=team.final_locked_at is not None,
                locked_at=team.final_locked_at,
                roster_team_id=team.roster_team_id,
                member_count=len(base.member_ids),
                items_done=done_count,
                items_total=total_items,
                pct=pct,
            )
        )

    out.sort(key=lambda t: (not t.locked, -t.pct, -t.items_done, t.name.lower()))
    return out


@router.get("/teams/paged", response_model=PaginatedResponse[CompetitionJudgeTeamOut])
async def list_my_teams_paged(
    cohort_id: uuid.UUID,
    mode: Literal["participant", "observer", "all"] = Query("participant"),
    q: str | None = Query(default=None),
    locked_filter: Literal["all", "locked", "unlocked"] = Query("all"),
    sort: Literal["default", "pct", "name", "members"] = Query("default"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    rows = await _list_judge_teams_all(db, cohort_id=cohort_id, mode=mode, current=current)
    if locked_filter == "locked":
        rows = [r for r in rows if r.locked]
    elif locked_filter == "unlocked":
        rows = [r for r in rows if not r.locked]
    if q and q.strip():
        needle = q.strip().lower()
        rows = [
            r
            for r in rows
            if needle in r.name.lower()
            or needle in (r.roster_team_id or "").lower()
            or needle in (r.mission_name or "").lower()
            or any(needle in m.lower() for m in r.member_names)
        ]
    if sort == "pct":
        rows.sort(key=lambda t: (-t.pct, t.name.lower()))
    elif sort == "name":
        rows.sort(key=lambda t: t.name.lower())
    elif sort == "members":
        rows.sort(key=lambda t: (-t.member_count, t.name.lower()))
    return slice_page(rows, page=page, page_size=page_size)


@router.get("/teams", response_model=list[CompetitionJudgeTeamOut])
async def list_my_teams(
    cohort_id: uuid.UUID,
    mode: Literal["participant", "observer", "all"] = Query("participant"),
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    return await _list_judge_teams_all(db, cohort_id=cohort_id, mode=mode, current=current)


@router.get("/teams/{team_id}", response_model=CompetitionTeamDetailOut)
async def get_my_team(
    team_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    team = await _team_or_404(db, team_id, current=current)
    rubric_result = await get_rubric(db, cohort_id=team.cohort_id) if team.cohort_id else None
    submissions = await team_submission_items(db, team_id=team.id)
    mission_runs = await team_mission_run_items(db, team_id=team.id)

    rubric_out = None
    own_score_out = None
    if rubric_result is not None:
        rubric, criteria = rubric_result
        rubric_out = {
            "id": rubric.id, "program_id": rubric.program_id, "name": rubric.name,
            "criteria": [
                {
                    "key": c.key, "label": c.label, "max_points": c.max_points, "position": c.position,
                    "scored_by": getattr(c, "scored_by", "judge") or "judge",
                    "sub_criteria": [
                        {
                            "key": s["key"], "label": s["label"],
                            "max_points": int(s["max_points"]), "position": s.get("position", i),
                        }
                        for i, s in enumerate(getattr(c, "sub_criteria", None) or [])
                    ],
                }
                for c in criteria
            ],
        }
        own_score = await get_own_score(
            db, rubric_id=rubric.id, team_id=team.id, judge_user_id=current.id, cohort_id=team.cohort_id,
        )
        if own_score is not None:
            own_score_out = CompetitionScoreOut.model_validate(own_score, from_attributes=True)

    ops_criteria = (
        [c for c in rubric_result[1] if getattr(c, "scored_by", "judge") == "operations"]
        if rubric_result else []
    )
    return CompetitionTeamDetailOut(
        team=await _team_out(db, team),
        submissions=[CompetitionSubmissionItemOut(**s) for s in submissions],
        mission_runs=[CompetitionMissionRunOut(**m) for m in mission_runs],
        rubric=rubric_out,
        own_score=own_score_out,
        locked=team.final_locked_at is not None,
        locked_at=team.final_locked_at,
        ops_criterion_scores=getattr(team, "ops_criterion_scores", None) or {},
        ops_max_points=float(sum(c.max_points for c in ops_criteria)) if ops_criteria else None,
    )


@router.get("/teams/{team_id}/mission-runs/{attempt_id}/design-detail", response_model=DesignStateOut)
async def get_my_team_mission_run_design_detail(
    team_id: uuid.UUID, attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    """Read-only design dashboard for one of this team's mission runs
    (Phase 3, 2026-09) — the same full wizard state ops already sees via
    `/missions/instructor/attempts/{id}/design-detail` (`design_state_out`,
    reused here rather than duplicated), but reached only through a team
    this judge is actually assigned to: `_team_or_404` enforces the
    CompetitionJudge cohort check first, then the attempt itself must
    belong to `team_id` — a judge is never handed a bare "any attempt id"
    route, only ever one confirmed to belong to a team they can see."""
    team = await _team_or_404(db, team_id, current=current)
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None or attempt.team_id != team.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission run not found")
    design = (await db.execute(select(Design).where(Design.attempt_id == attempt.id))).scalars().first()
    if design is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team hasn't started their design yet")
    return await design_state_out(db, attempt=attempt, design=design)


@router.get("/teams/{team_id}/mission-runs/{attempt_id}/drone-detail", response_model=None)
async def get_my_team_mission_run_drone_detail(
    team_id: uuid.UUID, attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    from app.models.missions.drone import DroneBenchRun
    from app.routers.missions.drone import build_drone_state_out

    team = await _team_or_404(db, team_id, current=current)
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None or attempt.team_id != team.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission run not found")
    run = (await db.execute(select(DroneBenchRun).where(DroneBenchRun.attempt_id == attempt.id))).scalars().first()
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team hasn't started their drone bench yet")
    return await build_drone_state_out(db, attempt=attempt, run=run)


@router.get("/teams/{team_id}/mission-runs/{attempt_id}/rocketlab-detail", response_model=None)
async def get_my_team_mission_run_rocketlab_detail(
    team_id: uuid.UUID, attempt_id: uuid.UUID,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    from app.models.missions.rocketlab import RocketLabRun
    from app.routers.missions.rocketlab import build_rocketlab_state_out

    team = await _team_or_404(db, team_id, current=current)
    attempt = await db.get(MissionAttempt, attempt_id)
    if attempt is None or attempt.team_id != team.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mission run not found")
    run = (await db.execute(select(RocketLabRun).where(RocketLabRun.attempt_id == attempt.id))).scalars().first()
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This team hasn't started their RocketLab mission yet")
    return await build_rocketlab_state_out(db, attempt=attempt, run=run)


@router.put("/teams/{team_id}/score", response_model=CompetitionScoreOut)
async def put_my_team_score(
    team_id: uuid.UUID, body: CompetitionScoreIn, db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    team = await _team_or_404(db, team_id, current=current)
    rubric_result = await get_rubric(db, cohort_id=team.cohort_id) if team.cohort_id else None
    if rubric_result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No rubric configured for this competition yet")
    rubric, criteria = rubric_result

    score = await submit_score(
        db, rubric=rubric, criteria=criteria, team_id=team.id, judge_user_id=current.id, cohort_id=team.cohort_id,
        criterion_scores=body.criterion_scores,
        criterion_comments=body.criterion_comments,
        bonus_points=body.bonus_points,
        timing_adjustment=body.timing_adjustment,
        notes=body.notes,
        submitted=body.submitted,
    )
    await db.commit()
    return CompetitionScoreOut.model_validate(score, from_attributes=True)
