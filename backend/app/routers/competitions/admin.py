"""Ops authoring/oversight surface for competition judging (2026-08-24) —
`/competitions/admin/*`. Gated by `require_lms_content` (operations,
facilitator, admin), same role that authors `/lms/admin` checklists — a
competition's rubric and judge roster are program/cohort configuration,
not a separate permission concept.
"""

import logging
import uuid
from typing import Literal

from arq.connections import ArqRedis
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

from app.core.dependencies import get_current_active_user, require_lms_content
from app.db.session import get_db
from app.workers.settings import get_arq_redis, safe_enqueue
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User
from app.models.team import Team
from app.schemas.competitions import (
    CompetitionAdvanceOptionsOut,
    CompetitionAdvanceResultOut, CompetitionAdvanceTeamsIn, CompetitionAnalyticsOut,
    CompetitionAssignableStudentOut, CompetitionAssignableStudentsPage,
    CompetitionAssignStudentRowOut, CompetitionAssignStudentsIn, CompetitionAssignStudentsOut,
    CompetitionRegisterUsersIn,
    CompetitionCertificateRecipientOut, CompetitionCertificateRecipientsSummaryOut,
    CompetitionCertificateSendIn, CompetitionCertificateSendResultOut,
    CompetitionCertificateDownloadIn, CompetitionCertificateTestEmailIn,
    CompetitionImportConfirmIn,
    CompetitionImportPreviewOut, CompetitionImportPreviewRowOut, CompetitionImportResultOut,
    CompetitionImportRowOut, CompetitionJudgeInviteIn, CompetitionJudgeOut, CompetitionJudgeProgressOut,
    CompetitionLeaderboardRowOut, CompetitionPublicationOut, CompetitionPublishIn, CompetitionVisibilitySettings,
    CompetitionRubricIn, CompetitionRubricOut,
    CompetitionTeamCreateIn, CompetitionTeamMemberIn, CompetitionTeamMissionSummaryIn, CompetitionTeamOut, CompetitionTeamRenameIn,
    CohortSubmissionWindowsUpdate, TeamCheckpointStateOut, TeamTimingAdjustmentUpdate, TeamScoreBreakdownOut,
    OpsGateLockIn, OpsScoreIn, OpsScoreOut, ExcuseLetterConfig,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse
from app.services.competitions import analytics as analytics_service
from app.services.competitions import certificates as certificates_service
from app.services.competitions import export as export_service
from app.services.competitions import judges as judges_service
from app.services.competitions import judging as judging_service
from app.services.competitions import progression as progression_service
from app.services.competitions import registration_import as import_service
from app.services.competitions import team_management as team_service
from app.services.email_cc import (
    CcRecipientSummaryRow,
    resolve_cc_emails,
    send_invitation_cc_summary_email,
)
from app.services.lms import students as student_search_service
from app.services.org_access import (
    can_org_read_program_template,
    can_read_cohort,
    cohort_organization_id,
    effective_org_roles,
    require_org_manager,
)
from app.services.website_events import resolve_user_organization
from app.services.scoped_access import (
    has_cohort_lms_access,
    has_cohort_ops_access,
    has_program_lms_access,
    has_program_ops_access,
    user_has_any_ops_grant,
)
from app.workers.settings import get_arq_redis, safe_enqueue


async def _require_competitions_admin_access(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> User:
    if any(r in current_user.role_values for r in ("admin", "operations", "facilitator", "lms_author")):
        return current_user
    is_read = request.method in ("GET", "HEAD", "OPTIONS")
    params = request.path_params
    cohort_id_raw = params.get("cohort_id")
    program_id_raw = params.get("program_id")
    team_id_raw = params.get("team_id")

    if team_id_raw and not cohort_id_raw:
        team = await db.get(Team, uuid.UUID(str(team_id_raw)))
        if team is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
        cohort_id_raw = team.cohort_id

    if cohort_id_raw:
        cid = uuid.UUID(str(cohort_id_raw))
        if await has_cohort_ops_access(db, cohort_id=cid, user=current_user):
            return current_user
        if is_read and await has_cohort_lms_access(db, cohort_id=cid, user=current_user):
            return current_user
    elif program_id_raw:
        pid = uuid.UUID(str(program_id_raw))
        if await has_program_ops_access(db, program_id=pid, user=current_user):
            return current_user
        if is_read and await has_program_lms_access(db, program_id=pid, user=current_user):
            return current_user
    elif await user_has_any_ops_grant(db, current_user):
        return current_user

    if "organization" not in current_user.role_values:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
    if not is_read:
        require_org_manager(current_user)
    org = await resolve_user_organization(db, current_user)
    if org is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No organization context")
    if is_read:
        roles = effective_org_roles(current_user, is_owner=(org.owner_user_id == current_user.id))
        if not any(r in ("owner", "coordinator", "observer") for r in roles):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Operation not permitted")

    if cohort_id_raw:
        cohort = await db.get(Cohort, uuid.UUID(str(cohort_id_raw)))
        if cohort is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cohort not found")
        if is_read:
            if not await can_read_cohort(db, cohort, current_user):
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cohort not found")
        elif await cohort_organization_id(db, cohort) != org.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    elif program_id_raw:
        if is_read:
            if not await can_org_read_program_template(db, uuid.UUID(str(program_id_raw)), current_user):
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Program not found")
        else:
            program = await db.get(Program, uuid.UUID(str(program_id_raw)))
            if program is None or program.organization_id != org.id:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Program not found")

    return current_user


# Roles that see the platform-wide user table. Anyone else reaching this
# router is an organization manager (guaranteed by the dependency above) and
# must only ever see/assign their own people.
_PLATFORM_SCOPE_ROLES = ("admin", "operations", "facilitator", "lms_author")


def _is_platform_scope(user: User) -> bool:
    return any(r in user.role_values for r in _PLATFORM_SCOPE_ROLES)


async def _org_scope_id(db: AsyncSession, current_user: User) -> uuid.UUID | None:
    """`None` for platform staff or scoped non-org grantees, otherwise the caller's org id."""
    if _is_platform_scope(current_user):
        return None
    if "organization" not in current_user.role_values and await user_has_any_ops_grant(db, current_user):
        return None
    org = await resolve_user_organization(db, current_user)
    if org is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No organization context")
    if is_read:
        roles = effective_org_roles(current_user, is_owner=(org.owner_user_id == current_user.id))
        if not any(r in ("owner", "coordinator", "observer") for r in roles):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
    return org.id


async def _effective_org_scope_id(
    db: AsyncSession, current_user: User, cohort: Cohort | None = None,
) -> uuid.UUID | None:
    """Org scope for Assign tab reads & writes:

    - If the cohort itself belongs to a partner organization, always scope to
      that organization — even when SpacePoint Ops/Admin co-manages it or when
      a caller holds both platform and organization roles.
    - Otherwise fall back to the caller's own org scope (`None` for platform staff).
    """
    if cohort is not None:
        cohort_org_id = await cohort_organization_id(db, cohort)
        if cohort_org_id is not None:
            return cohort_org_id
    return await _org_scope_id(db, current_user)


async def _assert_users_in_org_scope(
    db: AsyncSession, current_user: User, user_ids: list[uuid.UUID],
    *, cohort: Cohort | None = None,
) -> None:
    """Write-side twin of the Assign tab's org filter: in an org cohort (or
    for an org manager), only accounts belonging to that organization can be
    acted on. Platform cohorts remain unrestricted for platform staff."""
    org_id = await _effective_org_scope_id(db, current_user, cohort)
    if org_id is None:
        return
    for uid in {u for u in user_ids if u is not None}:
        if not await student_search_service.user_belongs_to_organization(db, uid, org_id):
            # 404, not 403: don't confirm the existence of other orgs' users.
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")


router = APIRouter(
    prefix="/competitions/admin", tags=["competitions-admin"],
    dependencies=[Depends(_require_competitions_admin_access)],
)


@router.get("/roster-template.xlsx")
async def download_roster_template():
    """Generates a styled Excel template (.xlsx) for bulk competition registration and team import."""
    import io
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from fastapi.responses import Response

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Roster Import Template"

    headers = [
        "Team ID",
        "Team Name",
        "Student Name",
        "Email",
        "Phone",
        "School / University",
        "Nationality",
        "Gender",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    thin_border = Border(
        left=Side(style='thin', color='CBD5E1'),
        right=Side(style='thin', color='CBD5E1'),
        top=Side(style='thin', color='CBD5E1'),
        bottom=Side(style='thin', color='CBD5E1')
    )

    for col_num in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_num)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = thin_border

    # Sample rows (generic names only, strictly zero real agency mentions)
    samples = [
        ["TEAM-01", "Orbital Pioneers", "Sara Al-Hashimi", "sara@example.com", "+971501234567", "Academy of Engineering", "Emirati", "Female"],
        ["TEAM-01", "Orbital Pioneers", "Zaid Al-Mansoor", "zaid@example.com", "+971509876543", "Academy of Engineering", "Emirati", "Male"],
        ["TEAM-02", "Nova Explorers", "Fatima Al-Khatib", "fatima@example.com", "+971502468135", "National University", "Jordanian", "Female"],
        ["TEAM-02", "Nova Explorers", "Omar Tarek", "omar@example.com", "+971508642097", "National University", "Egyptian", "Male"],
    ]

    for row in samples:
        ws.append(row)
        for col_num in range(1, len(headers) + 1):
            cell = ws.cell(row=ws.max_row, column=col_num)
            cell.border = thin_border
            cell.alignment = Alignment(vertical="center")

    column_widths = [14, 22, 22, 28, 18, 28, 16, 12]
    for i, width in enumerate(column_widths, 1):
        col_letter = openpyxl.utils.get_column_letter(i)
        ws.column_dimensions[col_letter].width = width

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="competition_roster_template.xlsx"',
            "Cache-Control": "no-cache",
        },
    )


def _rubric_out(rubric, criteria) -> CompetitionRubricOut:
    return CompetitionRubricOut(
        id=rubric.id, program_id=rubric.program_id, cohort_id=rubric.cohort_id, name=rubric.name,
        criteria=[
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
    )


async def _get_cohort_or_404(db: AsyncSession, cohort_id: uuid.UUID) -> Cohort:
    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    return cohort


# ── Rubric ───────────────────────────────────────────────────────────────

@router.get("/cohorts/{cohort_id}/rubric", response_model=CompetitionRubricOut)
async def get_cohort_rubric(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    result = await judging_service.get_rubric(db, cohort_id=cohort_id)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No rubric configured for this cohort yet")
    return _rubric_out(*result)


@router.put("/cohorts/{cohort_id}/rubric", response_model=CompetitionRubricOut)
async def put_cohort_rubric(cohort_id: uuid.UUID, body: CompetitionRubricIn, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    rubric, criteria = await judging_service.upsert_rubric(
        db, cohort_id=cohort_id, name=body.name,
        criteria=[c.model_dump() for c in body.criteria],
    )
    await db.commit()
    return _rubric_out(rubric, criteria)


@router.get("/programs/{program_id}/rubric", response_model=CompetitionRubricOut)
async def get_program_rubric(
    program_id: uuid.UUID, variation_id: uuid.UUID | None = None, db: AsyncSession = Depends(get_db),
):
    result = await judging_service.get_rubric(db, variation_id=variation_id, program_id=program_id)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No rubric configured for this program yet")
    return _rubric_out(*result)


@router.put("/programs/{program_id}/rubric", response_model=CompetitionRubricOut)
async def put_program_rubric(
    program_id: uuid.UUID,
    body: CompetitionRubricIn,
    variation_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
):
    if await db.get(Program, program_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Program not found")
    rubric, criteria = await judging_service.upsert_rubric(
        db, program_id=program_id, variation_id=variation_id, name=body.name,
        criteria=[c.model_dump() for c in body.criteria],
    )
    await db.commit()
    return _rubric_out(rubric, criteria)


# ── Judges ───────────────────────────────────────────────────────────────

@router.get("/cohorts/{cohort_id}/judges", response_model=list[CompetitionJudgeProgressOut])
async def get_cohort_judges(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    rows = await judging_service.list_judges_with_progress(db, cohort_id=cohort_id)
    return [CompetitionJudgeProgressOut(**row) for row in rows]


@router.post("/cohorts/{cohort_id}/judges", response_model=CompetitionJudgeOut, status_code=status.HTTP_201_CREATED)
async def post_cohort_judge(cohort_id: uuid.UUID, body: CompetitionJudgeInviteIn, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    user = await judges_service.invite_judge(
        db, cohort_id=cohort_id, name=body.name, email=body.email, send_email=body.send_email,
    )
    await db.commit()
    return CompetitionJudgeOut(user_id=user.id, full_name=user.full_name, email=user.email)


@router.delete("/cohorts/{cohort_id}/judges/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_cohort_judge(cohort_id: uuid.UUID, user_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    removed = await judges_service.revoke_judge(db, cohort_id=cohort_id, user_id=user_id)
    if not removed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This judge isn't assigned to this cohort")
    await db.commit()


@router.post("/cohorts/{cohort_id}/judges/{user_id}/resend-onboarding-email")
async def resend_judge_onboarding_email(cohort_id: uuid.UUID, user_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    sent = await judges_service.resend_judge_onboarding_email(db, cohort_id=cohort_id, user_id=user_id)
    await db.commit()
    return {"sent": sent}


# ── Teams (manual management — 2026-08-26) ─────────────────────────────
# Complements Roster import: that's for the whole-sheet bulk case, this is
# for the one-off corrections after — a late signup, a team split, someone
# switching teams — without re-uploading a whole sheet over one row.

@router.get("/cohorts/{cohort_id}/teams/paged", response_model=PaginatedResponse[CompetitionTeamOut])
async def get_cohort_teams_paged(
    cohort_id: uuid.UUID,
    q: str | None = Query(default=None),
    team_filter: Literal["all", "student", "observer"] = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
):
    await _get_cohort_or_404(db, cohort_id)
    res = await team_service.list_teams_with_members_paged(
        db,
        cohort_id=cohort_id,
        q=q,
        team_filter=team_filter,
        page=page,
        page_size=page_size,
    )
    res["items"] = [CompetitionTeamOut(**row) for row in res["items"]]
    return res


@router.get("/cohorts/{cohort_id}/teams", response_model=list[CompetitionTeamOut])
async def get_cohort_teams(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    rows = await team_service.list_teams_with_members(db, cohort_id=cohort_id)
    return [CompetitionTeamOut(**row) for row in rows]


@router.post("/cohorts/{cohort_id}/teams", response_model=CompetitionTeamOut, status_code=status.HTTP_201_CREATED)
async def post_cohort_team(
    cohort_id: uuid.UUID, body: CompetitionTeamCreateIn,
    db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    await _get_cohort_or_404(db, cohort_id)
    team = await team_service.create_empty_team(
        db, cohort_id=cohort_id, name=body.name, created_by=current.id, is_observer=body.is_observer,
    )
    await db.commit()
    await db.refresh(team)
    return CompetitionTeamOut(
        id=team.id, name=team.name, cohort_id=team.cohort_id, is_observer=team.is_observer,
        join_code=getattr(team, "join_code", None), roster_team_id=getattr(team, "roster_team_id", None),
    )


@router.patch("/teams/{team_id}", response_model=CompetitionTeamOut)
async def patch_team(team_id: uuid.UUID, body: CompetitionTeamRenameIn, db: AsyncSession = Depends(get_db)):
    await team_service.rename_team(db, team_id=team_id, name=body.name)
    await db.commit()
    return CompetitionTeamOut(**(await team_service.get_team_with_members(db, team_id=team_id)))


@router.patch("/teams/{team_id}/mission-summary", response_model=CompetitionTeamOut)
async def patch_team_mission_summary(
    team_id: uuid.UUID, body: CompetitionTeamMissionSummaryIn, db: AsyncSession = Depends(get_db),
):
    """Ops can (re)write a team's mission name/summary at any time, including
    after the team has locked its final submission — the judge-facing brief
    is presentation, not a graded deliverable. Omitted fields are left
    untouched; an explicit empty string clears one. See
    services/competitions/team_management.py::set_team_mission_summary."""
    sent = body.model_dump(exclude_unset=True)
    await team_service.set_team_mission_summary(
        db, team_id=team_id,
        mission_name=sent.get("mission_name"),
        summary=sent.get("summary"),
        set_mission_name="mission_name" in sent,
        set_summary="summary" in sent,
    )
    await db.commit()
    return CompetitionTeamOut(**(await team_service.get_team_with_members(db, team_id=team_id)))


@router.delete("/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_team(team_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await team_service.delete_team(db, team_id=team_id)
    await db.commit()


@router.post("/teams/{team_id}/lock", response_model=CompetitionTeamOut)
async def lock_team(
    team_id: uuid.UUID,
    body: OpsGateLockIn | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Ops-side lock for a team's final submission, with an optional penalty
    deduction and note."""
    await team_service.lock_team_submission(
        db,
        team_id=team_id,
        locked_by_user_id=current.id,
        penalty_points=body.penalty_points if body else None,
        notes=body.notes if body else None,
    )
    await db.commit()
    return CompetitionTeamOut(**(await team_service.get_team_with_members(db, team_id=team_id)))


@router.post("/teams/{team_id}/unlock", response_model=CompetitionTeamOut)
async def unlock_team(team_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Reopens a team's checklist after "Final Submit" — the only way that
    lock ever clears (see `Team.final_locked_at`'s own docstring). Already
    gated ops-only by this whole router's `require_lms_content` dependency
    — no separate check needed here."""
    await team_service.unlock_team_submission(db, team_id=team_id)
    await db.commit()
    return CompetitionTeamOut(**(await team_service.get_team_with_members(db, team_id=team_id)))


@router.get("/teams/{team_id}/checkpoints", response_model=list[TeamCheckpointStateOut])
async def get_team_checkpoints(team_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """This team's checkpoint gates with their lock states — backs the ops
    Teams tab's gate badges + per-gate unlock buttons. Same ops-only gating
    as everything else on this router."""
    return await team_service.team_checkpoint_states(db, team_id=team_id)


@router.post("/teams/{team_id}/lock-checkpoint/{checkpoint_item_id}", response_model=CompetitionTeamOut)
async def lock_team_checkpoint(
    team_id: uuid.UUID,
    checkpoint_item_id: uuid.UUID,
    body: OpsGateLockIn | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    """Ops-side lock for one checkpoint gate for a team, with an optional
    penalty deduction and note."""
    await team_service.lock_team_checkpoint(
        db,
        team_id=team_id,
        checkpoint_item_id=checkpoint_item_id,
        locked_by_user_id=current.id,
        penalty_points=body.penalty_points if body else None,
        notes=body.notes if body else None,
    )
    await db.commit()
    rows = await team_service.list_teams_with_members(db, cohort_id=(await _team_cohort_id(db, team_id)))
    return next(CompetitionTeamOut(**r) for r in rows if r["id"] == team_id)


@router.post("/teams/{team_id}/unlock-checkpoint/{checkpoint_item_id}", response_model=CompetitionTeamOut)
async def unlock_team_checkpoint(
    team_id: uuid.UUID, checkpoint_item_id: uuid.UUID, db: AsyncSession = Depends(get_db),
):
    """Reopens one checkpoint gate for a team and cascades down: every
    checkpoint at or after it on the team's checklist resets too, plus
    the team's final lock — so the team can re-work and re-lock forward
    again. Same ops-only gating as `unlock_team` above."""
    await team_service.unlock_team_checkpoint(db, team_id=team_id, checkpoint_item_id=checkpoint_item_id)
    await db.commit()
    rows = await team_service.list_teams_with_members(db, cohort_id=(await _team_cohort_id(db, team_id)))
    return next(CompetitionTeamOut(**r) for r in rows if r["id"] == team_id)


@router.post("/teams/{team_id}/observer-reset", response_model=CompetitionTeamOut)
async def observer_reset_team(team_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Reset an observer team's deliverables and judging scores, unlocking the team."""
    await team_service.reset_observer_team(db, team_id=team_id)
    await db.commit()
    cohort_id = await _team_cohort_id(db, team_id)
    rows = await team_service.list_teams_with_members(db, cohort_id=cohort_id)
    return next(CompetitionTeamOut(**r) for r in rows if r["id"] == team_id)


@router.post("/teams/{team_id}/regenerate-code", response_model=CompetitionTeamOut)
async def regenerate_team_code(team_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Ops regen of a team's student-shareable join code."""
    await team_service.regenerate_team_code(db, team_id=team_id)
    await db.commit()
    cohort_id = await _team_cohort_id(db, team_id)
    rows = await team_service.list_teams_with_members(db, cohort_id=cohort_id)
    return next(CompetitionTeamOut(**r) for r in rows if r["id"] == team_id)


@router.post("/teams/{team_id}/members", response_model=CompetitionTeamOut, status_code=status.HTTP_201_CREATED)
async def post_team_member(
    team_id: uuid.UUID, body: CompetitionTeamMemberIn, db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    registration_id: uuid.UUID | None = None
    cc_emails: list[str] = []
    added_user: User | None = None
    if body.user_id is not None:
        team = await db.get(Team, team_id)
        if team is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
        cohort = await _get_cohort_or_404(db, team.cohort_id)
        await _assert_users_in_org_scope(db, current_user, [body.user_id], cohort=cohort)
        await team_service.add_existing_member(db, team_id=team_id, user_id=body.user_id)
    elif body.full_name and body.email:
        if (body.send_ticket_email or body.send_welcome_email) and body.cc_user_ids:
            cc_emails = await resolve_cc_emails(db, current_user, body.cc_user_ids)
        added_user, registration_id = await team_service.register_and_add_member(
            db, team_id=team_id, full_name=body.full_name, email=body.email,
            phone=body.phone, school=body.school, send_welcome_email=body.send_welcome_email,
        )
    else:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Provide either user_id, or full_name and email")
    await db.commit()
    per_email_cc = cc_emails if (cc_emails and body.cc_mode == "each" and body.send_ticket_email) else None
    if registration_id is not None and body.send_ticket_email:
        if per_email_cc:
            await safe_enqueue(arq_redis, "send_ticket_email", str(registration_id), cc_emails=per_email_cc)
        else:
            await safe_enqueue(arq_redis, "send_ticket_email", str(registration_id))
    cohort_id = await _team_cohort_id(db, team_id)
    if (
        added_user is not None
        and cc_emails
        and (body.cc_mode == "summary" or (not body.send_ticket_email and body.send_welcome_email))
    ):
        cohort = await db.get(Cohort, cohort_id)
        program = await db.get(Program, cohort.program_id) if cohort and cohort.program_id else None
        team_obj = await db.get(Team, team_id)
        sent_items = []
        if body.send_ticket_email and registration_id is not None:
            sent_items.append("Ticket email")
        if body.send_welcome_email:
            sent_items.append("LMS onboarding email")
        if sent_items:
            await send_invitation_cc_summary_email(
                cc_emails=cc_emails,
                cohort_name=cohort.name if cohort else "Cohort",
                program_name=program.name if program else None,
                action_label="Team Member Invitation",
                recipients=[
                    CcRecipientSummaryRow(
                        name=added_user.full_name,
                        email=added_user.email,
                        team_name=team_obj.name if team_obj else None,
                    )
                ],
                sent_items=sent_items,
                actor_name=current_user.full_name,
            )
    rows = await team_service.list_teams_with_members(db, cohort_id=cohort_id)
    return next(CompetitionTeamOut(**r) for r in rows if r["id"] == team_id)


@router.delete("/teams/{team_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_team_member(team_id: uuid.UUID, user_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await team_service.remove_member(db, team_id=team_id, user_id=user_id)
    await db.commit()


async def _team_cohort_id(db: AsyncSession, team_id: uuid.UUID) -> uuid.UUID:
    from app.models.team import Team
    team = await db.get(Team, team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found")
    return team.cohort_id


# ── Team analytics (2026-09-16) ─────────────────────────────────────────
# One payload for the Judging page's Analysis tab. Read-only and cohort
# -scoped, same as every other progress view here; deliberately team-first,
# since per-student checklist progress already has its own surface (the
# cohort's LMS > Progress tab).

@router.get("/cohorts/{cohort_id}/team-analytics", response_model=CompetitionAnalyticsOut)
async def get_cohort_team_analytics(
    cohort_id: uuid.UUID,
    mode: Literal["participant", "observer", "all"] = Query("participant"),
    db: AsyncSession = Depends(get_db),
):
    result = await analytics_service.cohort_team_analytics(db, cohort_id=cohort_id, mode=mode)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")
    return CompetitionAnalyticsOut(**result)


# ── Registration import, progression ────────────────────────────────────

@router.post("/cohorts/{cohort_id}/registration-import/preview", response_model=CompetitionImportPreviewOut)
async def post_cohort_registration_import_preview(
    cohort_id: uuid.UUID, file: UploadFile = File(...), db: AsyncSession = Depends(get_db),
):
    """Parse the sheet and report every row's issues — writes nothing. Ops
    reviews and fixes flagged rows (a malformed email, most often) in the
    browser, then calls .../confirm with the corrected rows to actually
    import. Safe to call as many times as needed on the same or a re-picked
    file while ops is still fixing things."""
    await _get_cohort_or_404(db, cohort_id)
    file_bytes = await file.read()
    rows = await import_service.preview_registration_sheet_for_cohort(
        db, cohort_id=cohort_id, file_bytes=file_bytes, filename=file.filename,
    )
    return CompetitionImportPreviewOut(
        rows=[CompetitionImportPreviewRowOut(**r) for r in import_service.preview_rows_as_dicts(rows)],
    )


@router.post("/cohorts/{cohort_id}/registration-import/confirm", response_model=CompetitionImportResultOut)
async def post_cohort_registration_import_confirm(
    cohort_id: uuid.UUID, body: CompetitionImportConfirmIn, db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    """Actually commits. Re-checks required fields (team/member/email
    present) and refuses a row missing one of those — but a still-malformed
    email is only ever a warning, so a row ops leaves flagged (a bad email
    is fine to keep, fix later) still gets written.

    When `body.async_mode` is True (used by the Roster UI for large sheets),
    persists an `ImportBatch` row and enqueues
    `run_competition_registration_import_job` on ARQ so DB creation and
    throttled onboarding/ticket emails execute asynchronously in the worker
    while the UI polls `/registration-import/batches/{batch_id}`."""
    from app.models.sessions.import_batch import ImportBatch

    cohort = await _get_cohort_or_404(db, cohort_id)
    cc_emails = (
        await resolve_cc_emails(db, current, body.cc_user_ids)
        if (body.send_ticket_email or body.send_welcome_email) and body.cc_user_ids
        else []
    )
    rows = [
        {"row_number": r.row_number, "raw": r.model_dump(exclude={"row_number"})}
        for r in body.rows
    ]
    if body.async_mode:
        initial_summary = {"total": len(rows), "created": 0, "matched": 0, "error": 0}
        batch_options: dict = {
            "send_ticket_email": body.send_ticket_email,
            "send_welcome_email": body.send_welcome_email,
        }
        if cc_emails:
            batch_options["cc_emails"] = cc_emails
            batch_options["cc_mode"] = body.cc_mode
            batch_options["actor_name"] = current.full_name
        batch = ImportBatch(
            id=uuid.uuid4(),
            uploaded_by=current.id,
            source="competition",
            cohort_id=cohort_id,
            filename="competition_roster",
            status="queued",
            counts={
                "rows_in": rows,
                "options": batch_options,
                "progress": {"processed": 0, "total": len(rows)},
                "summary": initial_summary,
                "rows": [],
            },
        )
        db.add(batch)
        await db.commit()
        dispatch_status = await safe_enqueue(
            arq_redis, "run_competition_registration_import_job", str(batch.id),
        )
        return CompetitionImportResultOut(
            batch_id=batch.id,
            status="queued" if dispatch_status == "queued" else "running",
            progress={"processed": 0, "total": len(rows)},
            summary=initial_summary,
            rows=[],
        )

    results = await import_service.import_registrations(
        db, cohort_id=cohort_id, rows=rows, send_welcome_email=body.send_welcome_email,
    )
    await db.commit()
    per_email_cc = cc_emails if (cc_emails and body.cc_mode == "each" and body.send_ticket_email) else None
    if body.send_ticket_email:
        for r in results:
            if r.disposition == "created" and r.registration_id is not None:
                if per_email_cc:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(r.registration_id), cc_emails=per_email_cc)
                else:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(r.registration_id))
    if cc_emails and (body.cc_mode == "summary" or (not body.send_ticket_email and body.send_welcome_email)):
        summary_rows = [
            CcRecipientSummaryRow(
                name=str(entry["raw"].get("member_name") or entry["raw"].get("email") or "Participant"),
                email=r.email,
                team_name=r.team_name or r.team_id,
            )
            for r, entry in zip(results, rows)
            if r.disposition == "created" and r.registration_id is not None
        ]
        if summary_rows:
            program = await db.get(Program, cohort.program_id) if cohort.program_id else None
            sent_items = []
            if body.send_ticket_email:
                sent_items.append("Ticket email")
            if body.send_welcome_email:
                sent_items.append("LMS onboarding email")
            await send_invitation_cc_summary_email(
                cc_emails=cc_emails,
                cohort_name=cohort.name,
                program_name=program.name if program else None,
                action_label="Roster Import Invitations",
                recipients=summary_rows,
                sent_items=sent_items,
                actor_name=current.full_name,
            )
    return CompetitionImportResultOut(
        status="committed",
        summary=import_service.summarize(results),
        rows=[
            CompetitionImportRowOut(**{k: v for k, v in r.items() if k != "registration_id"})
            for r in import_service.results_as_dicts(results)
        ],
    )


@router.get("/cohorts/{cohort_id}/registration-import/batches/{batch_id}", response_model=CompetitionImportResultOut)
async def get_cohort_registration_import_batch_status(
    cohort_id: uuid.UUID, batch_id: uuid.UUID, db: AsyncSession = Depends(get_db),
):
    """Polls the status and results of an async ARQ competition roster import batch."""
    from app.models.sessions.import_batch import ImportBatch

    await _get_cohort_or_404(db, cohort_id)
    batch = await db.get(ImportBatch, batch_id)
    if batch is None or batch.cohort_id != cohort_id or batch.source != "competition":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Import batch not found")
    counts = batch.counts or {}
    return CompetitionImportResultOut(
        batch_id=batch.id,
        status=batch.status,
        progress=counts.get("progress"),
        error=counts.get("error"),
        summary=counts.get("summary", {"total": 0, "created": 0, "matched": 0, "error": 0}),
        rows=[CompetitionImportRowOut(**r) for r in counts.get("rows", [])],
    )


@router.get("/cohorts/{cohort_id}/assignable-students", response_model=CompetitionAssignableStudentsPage)
async def get_cohort_assignable_students(
    cohort_id: uuid.UUID, q: str | None = None, invite_code: str | None = None,
    registered_only: bool = False,
    team_status: Literal["all", "has_team", "no_team"] = "all",
    lms_status: Literal["all", "has_access", "no_access"] = "all",
    login_status: Literal["all", "never", "has_logged_in"] = "all",
    mode: Literal["all", "student", "observer", "staff"] = "student",
    role: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    sort: Literal["full_name", "card_number", "created_at", "email"] = "full_name",
    direction: Literal["asc", "desc"] = "asc",
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
):
    """Backs the Assign tab's search + filters (2026-09-15: `registered_only`,
    `team_status`, `lms_status` replaced the original boolean
    `unassigned_only`; `login_status` added 2026-09-16; paginated +
    `staff` mode + `role` + sorting added 2026-10 rebuild). See
    `student_search_service.search_cohort_assignable_students` for what each
    does — `registered_only` switches the candidate set between "matches my
    search, anywhere on the platform" (the original behavior, for finding an
    unregistered invite-code signup to assign) and "actually registered in
    this cohort" (for viewing the roster itself); `team_status`/
    `login_status` filter either set further. The tab's "In program" state
    reads `registered`, not `lms_access` — registration and LMS assignment
    are created interchangeably by every assign path."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    org_id = await _effective_org_scope_id(db, current_user, cohort)
    result = await student_search_service.search_cohort_assignable_students(
        db, cohort_id=cohort_id, q=q, invite_code=invite_code, registered_only=registered_only,
        team_status=team_status, lms_status=lms_status, login_status=login_status, mode=mode,
        role=role, page=page, page_size=page_size, sort=sort, direction=direction,
        org_id=org_id,
    )
    return CompetitionAssignableStudentsPage(**result)


@router.post("/cohorts/{cohort_id}/assign-students", response_model=CompetitionAssignStudentsOut)
async def post_cohort_assign_students(
    cohort_id: uuid.UUID, body: CompetitionAssignStudentsIn, db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    """Assign tab (2026-09-14): ops has already found these students via
    `/lms/admin/students` search (they self-registered with an invite code)
    and typed in a Team ID per row — this registers each one into `cohort`
    and adds them to that team, creating the team if it's new. See
    `registration_import.assign_existing_students`'s own docstring for why
    this exists alongside the CSV roster-import path rather than replacing
    it.

    Same `send_ticket_email` rule as the CSV confirm endpoint: only a row
    that actually created a new Registration (`disposition == "created"`)
    gets a ticket-email job — a row that just moved an already-registered
    student to a different team has nothing new to ticket."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    await _assert_users_in_org_scope(db, current_user, [r.user_id for r in body.rows], cohort=cohort)
    cc_emails = (
        await resolve_cc_emails(db, current_user, body.cc_user_ids)
        if (body.send_ticket_email or body.send_welcome_email) and body.cc_user_ids
        else []
    )
    rows = [
        {"row_number": i, "user_id": r.user_id, "team_id": r.team_id, "team_name": r.team_name}
        for i, r in enumerate(body.rows, start=1)
    ]
    results = await import_service.assign_existing_students(
        db, cohort_id=cohort_id, rows=rows, send_welcome_email=body.send_welcome_email,
    )
    await db.commit()
    per_email_cc = cc_emails if (cc_emails and body.cc_mode == "each" and body.send_ticket_email) else None
    if body.send_ticket_email:
        for r in results:
            if r.disposition == "created" and r.registration_id is not None:
                if per_email_cc:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(r.registration_id), cc_emails=per_email_cc)
                else:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(r.registration_id))
    if cc_emails and (body.cc_mode == "summary" or (not body.send_ticket_email and body.send_welcome_email)):
        created_user_ids = [r.user_id for r in results if r.disposition == "created" and r.user_id is not None]
        if created_user_ids:
            users_map = {
                u.id: u
                for u in (await db.execute(select(User).where(User.id.in_(created_user_ids)))).scalars().all()
            }
            summary_rows = [
                CcRecipientSummaryRow(
                    name=users_map[r.user_id].full_name,
                    email=users_map[r.user_id].email,
                    team_name=r.team_name or r.team_id,
                )
                for r in results
                if r.disposition == "created" and r.user_id in users_map
            ]
            program = await db.get(Program, cohort.program_id) if cohort.program_id else None
            sent_items = []
            if body.send_ticket_email:
                sent_items.append("Ticket email")
            if body.send_welcome_email:
                sent_items.append("LMS onboarding email")
            await send_invitation_cc_summary_email(
                cc_emails=cc_emails,
                cohort_name=cohort.name,
                program_name=program.name if program else None,
                action_label="Student Assignment Invitations",
                recipients=summary_rows,
                sent_items=sent_items,
                actor_name=current_user.full_name,
            )
    return CompetitionAssignStudentsOut(
        summary=import_service.summarize_assign_results(results),
        rows=[
            CompetitionAssignStudentRowOut(**{k: v for k, v in r.items() if k != "registration_id"})
            for r in import_service.assign_results_as_dicts(results)
        ],
    )


@router.post("/cohorts/{cohort_id}/register-users", response_model=CompetitionAssignStudentsOut)
async def post_cohort_register_users(
    cohort_id: uuid.UUID, body: CompetitionRegisterUsersIn, db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_lms_content),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    """Assign tab add-to-program (2026-10 rebuild): registers each account
    into `cohort` WITHOUT putting them on a team (the `no_team` backlog).
    Registration + LMS assignment are created interchangeably in one
    transaction; accounts without a Contact get one auto-created; staff
    (non-student) accounts get the `observer` role appended + a
    `mode="observer"` assignment. Idempotent per user: re-adding an
    already-registered account reports `matched`.

    Same ticket-email rule as assign-students: only a genuinely new
    Registration gets a job."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    await _assert_users_in_org_scope(db, current_user, list(body.user_ids), cohort=cohort)
    cc_emails = (
        await resolve_cc_emails(db, current_user, body.cc_user_ids)
        if (body.send_ticket_email or body.send_welcome_email) and body.cc_user_ids
        else []
    )
    results = await import_service.register_existing_users(
        db, cohort_id=cohort_id,
        user_ids=[r for r in body.user_ids],
        send_welcome_email=body.send_welcome_email,
    )
    await db.commit()
    per_email_cc = cc_emails if (cc_emails and body.cc_mode == "each" and body.send_ticket_email) else None
    if body.send_ticket_email:
        for r in results:
            if r.disposition == "created" and r.registration_id is not None:
                if per_email_cc:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(r.registration_id), cc_emails=per_email_cc)
                else:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(r.registration_id))
    if cc_emails and (body.cc_mode == "summary" or (not body.send_ticket_email and body.send_welcome_email)):
        created_user_ids = [r.user_id for r in results if r.disposition == "created" and r.user_id is not None]
        if created_user_ids:
            users_map = {
                u.id: u
                for u in (await db.execute(select(User).where(User.id.in_(created_user_ids)))).scalars().all()
            }
            summary_rows = [
                CcRecipientSummaryRow(
                    name=users_map[r.user_id].full_name,
                    email=users_map[r.user_id].email,
                )
                for r in results
                if r.disposition == "created" and r.user_id in users_map
            ]
            program = await db.get(Program, cohort.program_id) if cohort.program_id else None
            sent_items = []
            if body.send_ticket_email:
                sent_items.append("Ticket email")
            if body.send_welcome_email:
                sent_items.append("LMS onboarding email")
            await send_invitation_cc_summary_email(
                cc_emails=cc_emails,
                cohort_name=cohort.name,
                program_name=program.name if program else None,
                action_label="Program Registration Invitations",
                recipients=summary_rows,
                sent_items=sent_items,
                actor_name=current_user.full_name,
            )
    return CompetitionAssignStudentsOut(
        summary=import_service.summarize_assign_results(results),
        rows=[
            CompetitionAssignStudentRowOut(
                row_number=r.row_number, user_id=r.user_id, team_id=None,
                team_name=None, disposition=r.disposition, reason=r.reason,
            )
            for r in results
        ],
    )


@router.get("/cohorts/{cohort_id}/advance-options", response_model=CompetitionAdvanceOptionsOut)
async def get_cohort_advance_options(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """What the Advance Teams dialog may offer for this cohort (2026-12).

    Only the mission-carry-over checkbox so far: it is offered solely when
    this cohort's checklist has a `mission_summary` step, since copying
    `mission_name`/`mission_summary` onto the next stage's Team rows is
    meaningless otherwise. Read here rather than derived client-side so the
    answer uses the same resolved checklist the advance service itself
    re-checks (cohort override → program → variation)."""
    from app.services.lms.program import effective_cohort_program_items

    await _get_cohort_or_404(db, cohort_id)
    resolved = await effective_cohort_program_items(db, cohort_id)
    has_step = bool(
        resolved is not None
        and any(i.item_type == "mission_summary" for i in resolved[1])
    )
    return CompetitionAdvanceOptionsOut(has_mission_summary_step=has_step)


@router.post("/cohorts/{cohort_id}/advance-teams", response_model=list[CompetitionAdvanceResultOut])
async def post_cohort_advance_teams(
    cohort_id: uuid.UUID, body: CompetitionAdvanceTeamsIn, db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    await _get_cohort_or_404(db, cohort_id)
    cc_emails = (
        await resolve_cc_emails(db, current_user, body.cc_user_ids)
        if body.cc_user_ids
        else []
    )
    results = await progression_service.advance_teams(
        db, team_ids=body.team_ids, from_cohort_id=cohort_id, to_cohort_id=body.to_cohort_id,
        send_welcome_email=body.send_welcome_email,
        attach_excuse_letter=body.attach_excuse_letter,
        excuse_letter_mode=body.excuse_letter_mode,
        excuse_letter_overrides=body.excuse_letter_overrides.dict() if body.excuse_letter_overrides else None,
        save_letter_config_as_default=body.save_letter_config_as_default,
        copy_mission_summary=body.copy_mission_summary,
        cc_emails=cc_emails,
        cc_mode=body.cc_mode,
    )
    await db.commit()
    # Same "only genuinely new registrations get a ticket job" rule the bulk
    # import confirm endpoint already follows — a member already registered
    # in the target cohort (idempotent re-run) most likely already has one.
    per_email_cc = cc_emails if (cc_emails and body.cc_mode == "each" and body.send_ticket_email) else None
    if body.send_ticket_email:
        for r in results:
            for registration_id in r.new_registration_ids:
                if per_email_cc:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(registration_id), cc_emails=per_email_cc)
                else:
                    await safe_enqueue(arq_redis, "send_ticket_email", str(registration_id))
    if cc_emails and body.cc_mode == "summary":
        summary_rows = [
            CcRecipientSummaryRow(
                name=m["name"],
                email=m["email"],
                team_name=m["team_name"],
            )
            for r in results
            for m in r.advanced_members
        ]
        if summary_rows:
            to_cohort = await db.get(Cohort, body.to_cohort_id)
            program = await db.get(Program, to_cohort.program_id) if to_cohort and to_cohort.program_id else None
            sent_items = ["Advancement invitation email"]
            if body.attach_excuse_letter:
                sent_items.append("Excuse & invitation letter PDF")
            if body.send_ticket_email:
                sent_items.append("Ticket email")
            if body.send_welcome_email:
                sent_items.append("LMS onboarding email")
            await send_invitation_cc_summary_email(
                cc_emails=cc_emails,
                cohort_name=to_cohort.name if to_cohort else "Target Cohort",
                program_name=program.name if program else None,
                action_label="Competition Team Advancement Invitations",
                recipients=summary_rows,
                sent_items=sent_items,
                actor_name=current_user.full_name,
            )
    return [
        CompetitionAdvanceResultOut(
            **{k: v for k, v in r.items() if k not in ("new_registration_ids", "advanced_members")}
        )
        for r in progression_service.results_as_dicts(results)
    ]


@router.get("/cohorts/{cohort_id}/excuse-letter-template", response_model=ExcuseLetterConfig)
async def get_cohort_excuse_letter_template(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    """Retrieve the resolved excuse letter template configuration for this cohort."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    resolved = progression_service.resolve_excuse_letter_config(cohort)
    return ExcuseLetterConfig(**resolved)


@router.put("/cohorts/{cohort_id}/excuse-letter-template", response_model=ExcuseLetterConfig)
async def put_cohort_excuse_letter_template(
    cohort_id: uuid.UUID,
    body: ExcuseLetterConfig,
    db: AsyncSession = Depends(get_db),
):
    """Update and persist the excuse letter template configuration for this cohort."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    clean = {k: v for k, v in body.dict().items() if v is not None and v != ""}
    cohort.excuse_letter_config = clean
    await db.commit()
    resolved = progression_service.resolve_excuse_letter_config(cohort)
    return ExcuseLetterConfig(**resolved)


@router.get("/cohorts/{cohort_id}/teams/{team_id}/excuse-letter")
async def get_team_excuse_letter(
    cohort_id: uuid.UUID,
    team_id: uuid.UUID,
    student_user_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Download official University Excuse & Formal Invitation Letter PDF for a team or single student."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id != cohort_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found in this cohort")

    pdf_bytes = await progression_service.build_team_excuse_letter_pdf(
        db, team=team, target_cohort=cohort, single_user_id=student_user_id,
    )
    clean_name = "".join(c for c in team.name if c.isalnum() or c in (" ", "-", "_")).strip()
    suffix = f"_{student_user_id}" if student_user_id else ""
    filename = f"{clean_name}{suffix}_University_Excuse_Letter.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/cohorts/{cohort_id}/teams/{team_id}/excuse-letter")
async def post_team_excuse_letter(
    cohort_id: uuid.UUID,
    team_id: uuid.UUID,
    body: ExcuseLetterConfig | None = None,
    student_user_id: uuid.UUID | None = None,
    save_as_default: bool = False,
    db: AsyncSession = Depends(get_db),
):
    """Download PDF with custom overrides reviewed or edited in the modal."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id != cohort_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found in this cohort")

    overrides = body.dict() if body else None
    if save_as_default and overrides:
        clean = {k: v for k, v in overrides.items() if v is not None and v != ""}
        cohort.excuse_letter_config = {**(cohort.excuse_letter_config or {}), **clean}
        await db.commit()

    pdf_bytes = await progression_service.build_team_excuse_letter_pdf(
        db, team=team, target_cohort=cohort, single_user_id=student_user_id, overrides=overrides,
    )
    clean_name = "".join(c for c in team.name if c.isalnum() or c in (" ", "-", "_")).strip()
    suffix = f"_{student_user_id}" if student_user_id else ""
    filename = f"{clean_name}{suffix}_University_Excuse_Letter.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/cohorts/{cohort_id}/excuse-letter-preview")
async def post_cohort_excuse_letter_preview(
    cohort_id: uuid.UUID,
    body: ExcuseLetterConfig,
    team_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Download a preview PDF of the excuse / invitation letter using the provided configuration."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    overrides = {k: v for k, v in body.dict().items() if v is not None and v != ""}

    target_team = None
    if team_id:
        target_team = await db.get(Team, team_id)
    if not target_team:
        first_team = (await db.execute(select(Team).where(Team.cohort_id == cohort_id).limit(1))).scalars().first()
        target_team = first_team

    pdf_bytes = None
    if target_team:
        try:
            pdf_bytes = await progression_service.build_team_excuse_letter_pdf(
                db, team=target_team, target_cohort=cohort, overrides=overrides,
            )
        except Exception as exc:
            logger.warning("Failed to build team preview with target_team %s, falling back to sample preview: %s", target_team.id, exc)
            pdf_bytes = None

    if not pdf_bytes:
        from app.services.documents.excuse_letter import generate_excuse_letter_pdf
        resolved = progression_service.resolve_excuse_letter_config(cohort, overrides)
        pdf_bytes = generate_excuse_letter_pdf(
            team_name="Sample Finalist Team",
            members=[
                {"name": "Sarah Al-Nuaimi", "student_id": "202409812"},
                {"name": "Omar Mansoor", "student_id": ""},
            ],
            event_name=resolved["event_name"],
            organizer=resolved["organizer"],
            dates_text=resolved["dates_text"],
            location_text=resolved["location_text"],
            student_role=resolved["student_role"],
            participation_mode=resolved["participation_mode"],
            description_text=resolved["description_text"],
            invitation_text=resolved.get("invitation_text"),
            signoff_entities=resolved.get("signoff_entities"),
            committee_name=resolved["committee_name"],
            contact_email=resolved["contact_email"],
            contact_phone=resolved["contact_phone"],
            contact_website=resolved["contact_website"],
            institution_name=None,
        )

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="Excuse_Letter_Preview.pdf"'},
    )


# ── Leaderboard, publish, export ────────────────────────────────────────

@router.get("/cohorts/{cohort_id}/leaderboard", response_model=list[CompetitionLeaderboardRowOut])
async def get_cohort_leaderboard(
    cohort_id: uuid.UUID,
    mode: Literal["participant", "observer", "all"] = Query("participant"),
    db: AsyncSession = Depends(get_db),
):
    await _get_cohort_or_404(db, cohort_id)
    try:
        rows = await judging_service.leaderboard(db, cohort_id=cohort_id, mode=mode)
        return [CompetitionLeaderboardRowOut(**row) for row in rows]
    except Exception as exc:
        logger.exception("Failed to get leaderboard for cohort %s: %s", cohort_id, exc)
        raise


@router.get("/cohorts/{cohort_id}/export-top20", response_model=list[CompetitionLeaderboardRowOut])
async def get_cohort_export_top20(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    rows = await judging_service.export_top(db, cohort_id=cohort_id, limit=20)
    return [CompetitionLeaderboardRowOut(**row) for row in rows]


@router.get("/cohorts/{cohort_id}/export.xlsx")
async def export_cohort_results_workbook(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """A single spreadsheet for offline review: every team's rank/average/
    each judge's own score on one sheet, every team's link submissions
    (who sent it, when) on another. Same numbers as the Results tab and
    judge team-detail view, just handed over as a file."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    content = await export_service.export_results_workbook(db, cohort_id=cohort_id)
    safe_name = "".join(c if c.isalnum() or c in " -_" else "_" for c in cohort.name).strip() or cohort_id
    return Response(
        content=content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_name} results.xlsx"'},
    )


@router.get("/cohorts/{cohort_id}/export-detailed.xlsx")
async def export_cohort_detailed_results_workbook(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Detailed judging spreadsheet: unified breakdown sheet with every team's
    per-judge criterion/sub-criterion scores, criterion comments, bonus points,
    overall judge notes, operations breakdown, timing adjustments, total score,
    and Z-scores, alongside the summary Scores and Submissions sheets."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    content = await export_service.export_detailed_results_workbook(db, cohort_id=cohort_id)
    safe_name = "".join(c if c.isalnum() or c in " -_" else "_" for c in cohort.name).strip() or cohort_id
    return Response(
        content=content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_name} detailed results.xlsx"'},
    )


@router.get("/cohorts/{cohort_id}/quiz-answers.xlsx")
async def export_cohort_quiz_answers_workbook(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Exports all quiz answers for the cohort, grouped by team and quiz,
    with an overview summary sheet and per-question answer breakdown sheet."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    content = await export_service.export_quiz_answers_workbook(db, cohort_id=cohort_id)
    safe_name = "".join(c if c.isalnum() or c in " -_" else "_" for c in cohort.name).strip() or cohort_id
    return Response(
        content=content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_name} quiz answers.xlsx"'},
    )


@router.get("/cohorts/{cohort_id}/teams.xlsx")
async def export_cohort_teams_workbook(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """Exports all teams and their students for a cohort, including phone and organization."""
    cohort = await _get_cohort_or_404(db, cohort_id)
    content = await export_service.export_teams_workbook(db, cohort_id=cohort_id)
    safe_name = "".join(c if c.isalnum() or c in " -_" else "_" for c in cohort.name).strip() or str(cohort_id)
    return Response(
        content=content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_name} teams.xlsx"'},
    )


@router.get("/cohorts/{cohort_id}/publication", response_model=CompetitionPublicationOut)
async def get_cohort_publication(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    row = await judging_service.get_publication(db, cohort_id=cohort_id)
    settings = row.visibility_settings if row and row.visibility_settings else {}
    return CompetitionPublicationOut(
        published=row is not None,
        published_at=row.published_at if row else None,
        visibility_settings=CompetitionVisibilitySettings(**settings),
    )


@router.post("/cohorts/{cohort_id}/publish", response_model=CompetitionPublicationOut)
async def post_cohort_publish(
    cohort_id: uuid.UUID,
    body: CompetitionPublishIn | None = None,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    await _get_cohort_or_404(db, cohort_id)
    settings = body.visibility_settings.model_dump() if body else None
    row = await judging_service.publish(db, cohort_id=cohort_id, actor_user_id=current.id, visibility_settings=settings)
    await db.commit()
    row_settings = row.visibility_settings if row and row.visibility_settings else {}
    return CompetitionPublicationOut(
        published=True,
        published_at=row.published_at,
        visibility_settings=CompetitionVisibilitySettings(**row_settings),
    )


@router.put("/cohorts/{cohort_id}/publication/settings", response_model=CompetitionPublicationOut)
async def put_cohort_publication_settings(
    cohort_id: uuid.UUID,
    body: CompetitionPublishIn,
    db: AsyncSession = Depends(get_db),
):
    await _get_cohort_or_404(db, cohort_id)
    row = await judging_service.update_publication_settings(
        db, cohort_id=cohort_id, visibility_settings=body.visibility_settings.model_dump()
    )
    await db.commit()
    row_settings = row.visibility_settings if row and row.visibility_settings else {}
    return CompetitionPublicationOut(
        published=True,
        published_at=row.published_at,
        visibility_settings=CompetitionVisibilitySettings(**row_settings),
    )


@router.post("/cohorts/{cohort_id}/unpublish", status_code=status.HTTP_204_NO_CONTENT)
async def post_cohort_unpublish(cohort_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await _get_cohort_or_404(db, cohort_id)
    unpublished = await judging_service.unpublish(db, cohort_id=cohort_id)
    if not unpublished:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This cohort's results aren't published")
    await db.commit()


# ── Certificates (2026-09) ───────────────────────────────────────────────────

@router.get("/cohorts/{cohort_id}/certificates/recipients", response_model=CompetitionCertificateRecipientsSummaryOut)
async def get_cohort_certificate_recipients(
    cohort_id: uuid.UUID,
    filter: Literal["locked_only", "participation", "at_least_one", "all_completed", "all"] = Query("all"),
    db: AsyncSession = Depends(get_db),
):
    await _get_cohort_or_404(db, cohort_id)
    result = await certificates_service.get_cohort_certificate_recipients(db, cohort_id=cohort_id, filter_type=filter)
    return CompetitionCertificateRecipientsSummaryOut(**result)


@router.post("/cohorts/{cohort_id}/certificates/send", response_model=CompetitionCertificateSendResultOut)
async def post_cohort_certificates_send(
    cohort_id: uuid.UUID,
    body: CompetitionCertificateSendIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    await _get_cohort_or_404(db, cohort_id)

    will_send_email = body.delivery_mode != "publish" or body.notify_by_email
    cc_emails = (
        await resolve_cc_emails(db, current, body.cc_user_ids)
        if (will_send_email and body.cc_user_ids)
        else []
    )

    # Quickly resolve recipient count to report back to admin
    recip_summary = await certificates_service.get_cohort_certificate_recipients(
        db, cohort_id=cohort_id, filter_type="all" if (body.registration_ids or body.team_ids) else body.filter
    )
    target_ids: list[str] = []
    selected_set = {str(r) for r in body.registration_ids} if body.registration_ids else None
    selected_teams = {str(t) for t in body.team_ids} if body.team_ids else None
    want_ind = (body.primary_kind == "individual") or body.also_send_other
    want_team = (body.primary_kind == "team") or body.also_send_other

    for r in recip_summary.get("recipients", []):
        rid_str = str(r["registration_id"])
        tid_str = str(r["team_id"]) if r.get("team_id") else None
        if selected_set is not None and rid_str not in selected_set:
            continue
        if selected_teams is not None and tid_str not in selected_teams:
            continue
        need_ind = want_ind and (not body.skip_already_issued or not r.get("student_cert_issued"))
        need_team = want_team and (tid_str is not None) and (not body.skip_already_issued or not r.get("team_cert_issued"))
        if not need_ind and not need_team:
            continue
        target_ids.append(rid_str)

    if not target_ids:
        return CompetitionCertificateSendResultOut(
            status="sent",
            sent_count=0,
            skipped_count=len(recip_summary.get("recipients", [])),
            total_targeted=0,
            recipient_names=[],
            errors=[],
        )

    # If requested to save email template, persist it immediately
    if body.save_email_to_template and body.template_id:
        try:
            tmpl_uuid = uuid.UUID(str(body.template_id))
            from app.models.sessions.program_certificate_template import ProgramCertificateTemplate
            tmpl = await db.get(ProgramCertificateTemplate, tmpl_uuid)
            if tmpl:
                if body.custom_email_subject is not None:
                    tmpl.email_subject = body.custom_email_subject.strip() or None
                if body.custom_email_body is not None:
                    tmpl.email_body = body.custom_email_body.strip() or None
                await db.commit()
        except Exception as exc:
            logger.warning("Could not persist email template synchronously: %s", exc)

    status_result = await safe_enqueue(
        arq_redis,
        "send_cohort_certificates_job",
        str(cohort_id),
        str(current.id),
        filter_type=body.filter,
        registration_ids=target_ids,
        team_ids=[str(t) for t in body.team_ids] if body.team_ids else None,
        theme=body.theme,
        template_id=body.template_id,
        primary_kind=body.primary_kind,
        primary_template_id=body.primary_template_id,
        primary_email_template_id=str(body.primary_email_template_id) if body.primary_email_template_id else None,
        also_send_other=body.also_send_other,
        secondary_template_id=body.secondary_template_id,
        secondary_email_template_id=str(body.secondary_email_template_id) if body.secondary_email_template_id else None,
        delivery_mode=body.delivery_mode,
        notify_by_email=body.notify_by_email,
        skip_already_issued=body.skip_already_issued,
        custom_email_subject=body.custom_email_subject,
        custom_email_body=body.custom_email_body,
        save_email_to_template=False,
        force_certificate_type=body.force_certificate_type,
        cc_emails=cc_emails or None,
        cc_mode=body.cc_mode,
        actor_name=current.full_name,
    )

    return CompetitionCertificateSendResultOut(
        status=status_result,
        sent_count=0,
        skipped_count=0,
        total_targeted=len(target_ids),
        recipient_names=[],
        errors=[],
    )


@router.get("/cohorts/{cohort_id}/certificates/download")
async def download_cohort_certificates(
    cohort_id: uuid.UUID,
    filter: Literal["locked_only", "participation", "at_least_one", "all_completed", "all"] = Query("at_least_one"),
    theme: str = Query("dark"),
    template_id: str | None = Query(None),
    kind: Literal["individual", "team"] = Query("individual"),
    registration_ids: list[uuid.UUID] | None = Query(None),
    force_certificate_type: Literal["completion", "participation"] | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """Download merged certificate PDF for students matching the filter or selected registration IDs."""
    await _get_cohort_or_404(db, cohort_id)
    content, filename = await certificates_service.render_cohort_certificates_pdf(
        db,
        cohort_id=cohort_id,
        filter_type=filter,
        theme=theme,
        template_id=template_id,
        kind=kind,
        registration_ids=registration_ids,
        force_certificate_type=force_certificate_type,
    )
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/cohorts/{cohort_id}/certificates/download")
async def download_cohort_certificates_post(
    cohort_id: uuid.UUID,
    body: CompetitionCertificateDownloadIn,
    db: AsyncSession = Depends(get_db),
):
    """Download merged certificate PDF for students matching the filter or selected registration IDs."""
    await _get_cohort_or_404(db, cohort_id)
    content, filename = await certificates_service.render_cohort_certificates_pdf(
        db,
        cohort_id=cohort_id,
        filter_type=body.filter,
        theme=body.theme,
        template_id=body.template_id,
        kind=body.kind,
        registration_ids=body.registration_ids,
        team_ids=body.team_ids,
        force_certificate_type=body.force_certificate_type,
    )
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/cohorts/{cohort_id}/certificates/test-email")
async def post_cohort_certificates_test_email(
    cohort_id: uuid.UUID,
    body: CompetitionCertificateTestEmailIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_lms_content),
):
    """Send a test certificate email (with a sample PDF) to the given address."""
    await _get_cohort_or_404(db, cohort_id)
    result = await certificates_service.send_test_certificate_email(
        db,
        cohort_id=cohort_id,
        to_email=body.to_email,
        recipient_name=body.recipient_name,
        theme=body.theme,
        template_id=body.template_id,
        kind=body.kind,
        email_template_id=body.email_template_id,
        delivery_mode=body.delivery_mode,
        notify_by_email=body.notify_by_email,
        certificate_type=body.certificate_type,
        custom_email_subject=body.custom_email_subject,
        custom_email_body=body.custom_email_body,
    )
    return result


# ── Submission Windows & Timing Adjustments ─────────────────────────────

@router.get("/cohorts/{cohort_id}/checkpoints")
async def get_cohort_checkpoints(
    cohort_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    """Retrieve checklist checkpoints for a cohort."""
    from app.services.lms.program import resolve_cohort_program
    resolved = await resolve_cohort_program(db, cohort_id)
    if resolved is None:
        return []
    _program, items = resolved
    checkpoints = sorted(
        [i for i in items if i.item_type == "checkpoint"],
        key=lambda i: i.position,
    )
    return [
        {
            "id": str(i.id),
            "title": i.title,
            "position": i.position,
            "description": i.description,
        }
        for i in checkpoints
    ]


@router.get("/cohorts/{cohort_id}/submission-windows")
async def get_cohort_submission_windows(
    cohort_id: uuid.UUID,
    checkpoint_id: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Retrieve configured submission time windows for a cohort, optionally filtered by checkpoint_id."""
    from app.services.competitions.timing_windows import filter_windows_for_gate
    cohort = await _get_cohort_or_404(db, cohort_id)
    windows = cohort.submission_windows or []
    if checkpoint_id is not None:
        target_cid = None if checkpoint_id == "final" else checkpoint_id
        return filter_windows_for_gate(windows, target_cid)
    return windows


@router.put("/cohorts/{cohort_id}/submission-windows")
async def update_cohort_submission_windows(
    cohort_id: uuid.UUID,
    body: CohortSubmissionWindowsUpdate,
    checkpoint_id: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Save or update submission time windows for a cohort.
    If checkpoint_id is provided, only windows for that gate are replaced.
    """
    from sqlalchemy.orm.attributes import flag_modified
    cohort = await _get_cohort_or_404(db, cohort_id)
    new_dicts = [w.model_dump() for w in body.windows]

    if checkpoint_id is not None:
        existing = cohort.submission_windows or []
        target_cid = None if checkpoint_id == "final" else checkpoint_id
        # Retain windows not belonging to this gate
        if target_cid is None:
            retained = [w for w in existing if w.get("checkpoint_id") and w.get("checkpoint_id") != "final"]
        else:
            retained = [w for w in existing if str(w.get("checkpoint_id") or "") != str(target_cid)]
        cohort.submission_windows = retained + new_dicts
    else:
        cohort.submission_windows = new_dicts

    flag_modified(cohort, "submission_windows")
    await db.commit()
    return cohort.submission_windows


@router.patch("/cohorts/{cohort_id}/teams/{team_id}/timing-adjustment", response_model=TeamScoreBreakdownOut)
async def update_team_timing_adjustment(
    cohort_id: uuid.UUID,
    team_id: uuid.UUID,
    body: TeamTimingAdjustmentUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Manual Ops override for a team's timing bonus/deduction points."""
    team = await db.get(Team, team_id)
    if team is None or team.cohort_id != cohort_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found in this cohort")
    team.timing_adjustment_override = body.override_points
    team.timing_adjustment_notes = body.notes
    await db.commit()
    breakdown = await judging_service.get_team_score_breakdown(db, cohort_id=cohort_id, team_id=team_id)
    return TeamScoreBreakdownOut(**breakdown)


# ── Score Breakdown & Comments Inspector ────────────────────────────────

@router.get("/cohorts/{cohort_id}/teams/{team_id}/score-breakdown", response_model=TeamScoreBreakdownOut)
async def get_team_score_breakdown(
    cohort_id: uuid.UUID,
    team_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    """Returns the full evaluation breakdown per judge for inspection,
    including individual criteria scores, criterion comments, and judge notes."""
    breakdown = await judging_service.get_team_score_breakdown(db, cohort_id=cohort_id, team_id=team_id)
    return TeamScoreBreakdownOut(**breakdown)


# ── Operations Scoring ─────────────────────────────────────────────────

@router.put(
    "/cohorts/{cohort_id}/teams/{team_id}/ops-score",
    response_model=OpsScoreOut,
)
async def put_team_ops_score(
    cohort_id: uuid.UUID,
    team_id: uuid.UUID,
    body: OpsScoreIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Operations team — submit or update the operations-graded criterion
    scores for a team. These are stored directly on the team row and
    combined with the judge average on the leaderboard."""
    if await judging_service.is_published(db, cohort_id=cohort_id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Results are published — scoring is closed for this stage")

    team = await db.get(Team, team_id)
    if team is None or team.cohort_id != cohort_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Team not found in this cohort")

    cohort = await db.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Cohort not found")

    rubric_tuple = await judging_service.get_rubric(db, cohort_id=cohort.id)
    criteria = rubric_tuple[1] if rubric_tuple else []
    ops_criteria = {c.key: c for c in criteria if getattr(c, "scored_by", "judge") == "operations"}

    from datetime import datetime, timezone
    stored: dict[str, float] = dict(team.ops_criterion_scores or {})
    if body.criterion_scores:
        if not ops_criteria:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This rubric has no operations-graded criteria")

        leaf_spec: dict[str, tuple[str, str, int]] = {}  # leaf key -> (parent key, label, max)
        for c in ops_criteria.values():
            subs = getattr(c, "sub_criteria", None) or []
            if subs:
                for s in subs:
                    leaf_spec[f"{c.key}.{s['key']}"] = (c.key, s["label"], int(s["max_points"]))
            else:
                leaf_spec[c.key] = (c.key, c.label, c.max_points)
        for key in body.criterion_scores:
            if key not in leaf_spec:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"'{key}' is not an operations score — submit sub-criteria leaves (e.g. 'mission.clarity')",
                )
        touched_parents = {leaf_spec[k][0] for k in body.criterion_scores}
        for parent_key in touched_parents:
            c = ops_criteria[parent_key]
            subs = getattr(c, "sub_criteria", None) or []
            if subs:
                missing = [s["key"] for s in subs if f"{parent_key}.{s['key']}" not in body.criterion_scores]
                if missing:
                    raise HTTPException(
                        status.HTTP_400_BAD_REQUEST,
                        detail=f"'{c.label}' needs all sub-scores ({', '.join(missing)} missing)",
                    )
        for key, pts in body.criterion_scores.items():
            _parent, label, max_pts = leaf_spec[key]
            if not (0 <= pts <= max_pts):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"'{label}' must be between 0 and {max_pts}",
                )

        stored = dict(body.criterion_scores)
        for parent_key in touched_parents:
            c = ops_criteria[parent_key]
            subs = getattr(c, "sub_criteria", None) or []
            if subs:
                stored[parent_key] = float(sum(body.criterion_scores[f"{parent_key}.{s['key']}"] for s in subs))

    team.ops_criterion_scores = stored
    team.ops_criterion_notes = body.notes
    team.ops_scored_by = current_user.id
    team.ops_scored_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(team)

    return OpsScoreOut(
        team_id=team.id,
        ops_criterion_scores=team.ops_criterion_scores or {},
        ops_criterion_notes=team.ops_criterion_notes,
        ops_scored_at=team.ops_scored_at,
        ops_scored_by_name=current_user.full_name or current_user.email,
    )
