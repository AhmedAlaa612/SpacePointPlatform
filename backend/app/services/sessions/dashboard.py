from datetime import datetime, timedelta, timezone
import math
import sys
import time
import uuid

from sqlalchemy import Integer, and_, case, cast, distinct, func, or_, select, union, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.games.run import GameParticipant
from app.models.instructors.invitation_code import InvitationCode
from app.models.inventory.item import Item
from app.models.inventory.kit import Kit
from app.models.inventory.movement import Movement
from app.models.inventory.warehouse import Warehouse
from app.models.lms.arcade_game import ArcadeGameAttempt
from app.models.lms.cohort_quiz import CohortQuizAttempt, CohortQuizTemplate
from app.models.lms.course import Course, CourseModule, ModuleItem
from app.models.lms.enrollment import Enrollment, ItemProgress
from app.models.lms.invite_grant import UserInvitationCode
from app.models.lms.program import (
    LmsProgram,
    LmsProgramAssignment,
    LmsProgramCohortOverride,
    LmsProgramItem,
    LmsProgramItemProgress,
    LmsProgramTeamItemProgress,
)
from app.models.missions.mission import Mission, MissionAttempt, MissionAttemptMember
from app.models.sessions.attendance import AttendanceRecord
from app.models.sessions.cohort import Cohort
from app.models.sessions.registration import Registration
from app.models.sessions.session import Session
from app.models.team import Team
from app.models.user import User
from app.schemas.sessions.dashboard import (
    ActiveProgramProgressOut,
    ActiveTeamsSummaryOut,
    DashboardFunnelOut,
    DashboardRange,
    MilestoneKindFilter,
    OpsDashboardOut,
    OpsDashboardOverviewOut,
    PaginatedMilestonesOut,
    StudentMilestoneOut,
    TopInviteCodeOut,
    WarehouseInventoryDeltaOut,
    WarehouseMovementRowOut,
)


async def get_ops_dashboard(db: AsyncSession) -> OpsDashboardOut:
    now = datetime.now(timezone.utc)
    today = now.date()
    seven_days_ago = today - timedelta(days=7)
    thirty_days_ago = today - timedelta(days=30)

    trained = await db.scalar(
        select(func.count(Registration.id)).where(
            Registration.status != "cancelled",
            Registration.cohort_id.in_(
                select(Cohort.id).where(
                    Cohort.status == "completed",
                    Cohort.is_template_legacy.is_(False),
                    Cohort.management_mode == "spacepoint",
                )
            ),
        )
    ) or 0

    active = await db.scalar(
        select(func.count(Cohort.id)).where(
            Cohort.status == "running",
            Cohort.is_template_legacy.is_(False),
            Cohort.management_mode == "spacepoint",
        )
    ) or 0

    upcoming = await db.scalar(
        select(func.count(Session.id))
        .join(Cohort, Cohort.id == Session.cohort_id)
        .where(
            Session.meeting_date.between(today, today + timedelta(days=7)),
            Cohort.is_template_legacy.is_(False),
            Cohort.status != "draft",
            ~Cohort.name.ilike("[Template]%"),
            Cohort.management_mode == "spacepoint",
        )
    ) or 0

    total_records_30d, present_records_30d = (
        await db.execute(
            select(
                func.count(AttendanceRecord.id),
                func.count(AttendanceRecord.id).filter(AttendanceRecord.att_status == "present"),
            ).where(AttendanceRecord.recorded_at >= thirty_days_ago)
        )
    ).one()
    total_records_30d = total_records_30d or 0
    present_records_30d = present_records_30d or 0
    attendance_rate = (present_records_30d / total_records_30d) if total_records_30d else 0.0

    unpaid = (
        await db.execute(
            select(
                func.count(Registration.id),
                func.coalesce(func.sum(Registration.price_charged), 0),
            ).where(Registration.payment_status == "unpaid")
        )
    ).one()
    unpaid_count = unpaid[0] or 0
    unpaid_sum = unpaid[1]

    regs_7d = await db.scalar(
        select(func.count(Registration.id)).where(
            Registration.created_at >= seven_days_ago
        )
    ) or 0

    open_calls = await db.scalar(
        select(func.count(Session.id)).where(
            Session.staffing_status == "open_call"
        )
    ) or 0

    return OpsDashboardOut(
        students_trained=trained,
        active_cohorts=active,
        upcoming_meetings_7d=upcoming,
        attendance_rate_30d=round(attendance_rate, 4),
        unpaid_count=unpaid_count,
        unpaid_sum=unpaid_sum,
        registrations_7d=regs_7d,
        open_calls_pending=open_calls,
    )


_RANGE_DELTAS: dict[DashboardRange, timedelta | None] = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
    "all": None,
}

_RANGE_BUCKET_COUNT: dict[DashboardRange, int] = {
    "1h": 6,
    "24h": 8,
    "7d": 7,
    "30d": 6,
    "all": 6,
}

# Short-TTL in-process cache for the heavy overview snapshot (keyed by range_key).
# Bypassed automatically under pytest so test mutations are never masked.
_OVERVIEW_CACHE_TTL_SEC = 30.0
_overview_cache: dict[DashboardRange, tuple[float, OpsDashboardOverviewOut]] = {}


def clear_ops_dashboard_cache() -> None:
    _overview_cache.clear()


def _cache_enabled() -> bool:
    return "pytest" not in sys.modules


def _resolve_cutoff(now: datetime, range_key: DashboardRange) -> datetime | None:
    delta = _RANGE_DELTAS[range_key]
    return now - delta if delta is not None else None


def _activity_union(cutoff: datetime | None):
    """Build a SQL UNION ALL of (user_id, ts) across all 6 student activity signals.

    Pushing filtering and distinct/bucket aggregation into SQL avoids streaming tens of
    thousands of raw activity rows into Python (and avoids doing it twice for prior-period deltas).
    """
    ip_stmt = select(
        ItemProgress.user_id.label("user_id"),
        ItemProgress.updated_at.label("ts"),
    ).where(ItemProgress.user_id.isnot(None), ItemProgress.updated_at.isnot(None))

    lpip_stmt = (
        select(
            LmsProgramAssignment.user_id.label("user_id"),
            LmsProgramItemProgress.updated_at.label("ts"),
        )
        .join(LmsProgramAssignment, LmsProgramAssignment.id == LmsProgramItemProgress.assignment_id)
        .where(
            LmsProgramAssignment.mode == "participant",
            LmsProgramAssignment.user_id.isnot(None),
            LmsProgramItemProgress.updated_at.isnot(None),
        )
    )

    quiz_stmt = select(
        CohortQuizAttempt.user_id.label("user_id"),
        CohortQuizAttempt.started_at.label("ts"),
    ).where(CohortQuizAttempt.user_id.isnot(None), CohortQuizAttempt.started_at.isnot(None))

    mission_ts = func.coalesce(MissionAttempt.submitted_at, MissionAttempt.started_at)
    mission_stmt = select(
        MissionAttempt.user_id.label("user_id"),
        mission_ts.label("ts"),
    ).where(MissionAttempt.user_id.isnot(None), mission_ts.isnot(None))

    arcade_stmt = select(
        ArcadeGameAttempt.user_id.label("user_id"),
        ArcadeGameAttempt.completed_at.label("ts"),
    ).where(ArcadeGameAttempt.user_id.isnot(None), ArcadeGameAttempt.completed_at.isnot(None))

    game_stmt = select(
        GameParticipant.user_id.label("user_id"),
        GameParticipant.joined_at.label("ts"),
    ).where(GameParticipant.user_id.isnot(None), GameParticipant.joined_at.isnot(None))

    if cutoff is not None:
        ip_stmt = ip_stmt.where(ItemProgress.updated_at >= cutoff)
        lpip_stmt = lpip_stmt.where(LmsProgramItemProgress.updated_at >= cutoff)
        quiz_stmt = quiz_stmt.where(CohortQuizAttempt.started_at >= cutoff)
        mission_stmt = mission_stmt.where(
            or_(
                MissionAttempt.submitted_at >= cutoff,
                and_(MissionAttempt.submitted_at.is_(None), MissionAttempt.started_at >= cutoff),
            )
        )
        arcade_stmt = arcade_stmt.where(ArcadeGameAttempt.completed_at >= cutoff)
        game_stmt = game_stmt.where(GameParticipant.joined_at >= cutoff)

    return union_all(ip_stmt, lpip_stmt, quiz_stmt, mission_stmt, arcade_stmt, game_stmt)


async def _fetch_activity_metrics(
    db: AsyncSession,
    now: datetime,
    range_key: DashboardRange,
    cutoff: datetime | None,
) -> tuple[int, list[int], str]:
    """Compute (active_learners, learner_trend, learner_delta_label) purely in SQL."""
    n_buckets = _RANGE_BUCKET_COUNT[range_key]

    if range_key in ("24h", "7d", "30d"):
        delta = _RANGE_DELTAS[range_key]
        assert delta is not None and cutoff is not None
        prev_start = now - (delta * 2)
        act_2x = _activity_union(prev_start).subquery("act_2x")
        active_learners, prev_learners = (
            await db.execute(
                select(
                    func.count(distinct(act_2x.c.user_id)).filter(act_2x.c.ts >= cutoff),
                    func.count(distinct(act_2x.c.user_id)).filter(act_2x.c.ts < cutoff),
                )
            )
        ).one()
        active_learners = int(active_learners or 0)
        prev_learners = int(prev_learners or 0)
        if prev_learners <= 0:
            delta_label = f"Last {range_key}"
        else:
            pct = round(((active_learners - prev_learners) / prev_learners) * 100)
            sign = "+" if pct > 0 else ""
            delta_label = f"{sign}{pct}% vs prior {range_key}"
        trend_start = cutoff
    elif range_key == "1h":
        assert cutoff is not None
        act_cur = _activity_union(cutoff).subquery("act_cur")
        active_learners = int(
            (await db.scalar(select(func.count(distinct(act_cur.c.user_id))))) or 0
        )
        delta_label = "Last 60 min"
        trend_start = cutoff
    else:
        act_all = _activity_union(None).subquery("act_all")
        active_learners_raw, min_ts = (
            await db.execute(
                select(
                    func.count(distinct(act_all.c.user_id)),
                    func.min(act_all.c.ts),
                )
            )
        ).one()
        active_learners = int(active_learners_raw or 0)
        delta_label = "Across all records"
        if active_learners == 0 or min_ts is None:
            return 0, [0] * n_buckets, delta_label
        if min_ts.tzinfo is None:
            min_ts = min_ts.replace(tzinfo=timezone.utc)
        trend_start = now - timedelta(days=30) if min_ts >= now - timedelta(hours=1) else min_ts

    if active_learners == 0:
        return 0, [0] * n_buckets, delta_label

    span = max((now - trend_start).total_seconds(), 1.0)
    start_epoch = trend_start.timestamp()
    act_trend = _activity_union(cutoff).subquery("act_trend")
    bucket_expr = func.least(
        n_buckets - 1,
        func.greatest(
            0,
            cast(
                func.floor(((func.extract("epoch", act_trend.c.ts) - start_epoch) / span) * n_buckets),
                Integer,
            ),
        ),
    ).label("bucket")

    bucket_rows = (
        await db.execute(
            select(bucket_expr, func.count(distinct(act_trend.c.user_id)))
            .group_by(bucket_expr)
        )
    ).all()
    trend = [0] * n_buckets
    for b_idx, cnt in bucket_rows:
        if b_idx is not None and 0 <= int(b_idx) < n_buckets:
            trend[int(b_idx)] = int(cnt or 0)

    return active_learners, trend, delta_label


async def _fetch_course_and_mission_completion(
    db: AsyncSession,
    cutoff: datetime | None,
) -> tuple[float, float, int]:
    """Compute (avg_course_completion_pct, avg_mission_completion_pct, funnel_completed_users) in SQL.

    Replaces the N+1 `courses_overview()` loop (3 queries per course), the full ORM scan in
    `missions_overview()`, and the duplicate `ItemProgress` scan for funnel completions.
    """
    # 1. Course completion rate across all enrollments (matches batch_course_completion semantics)
    mod_counts = (
        select(
            CourseModule.course_id.label("course_id"),
            CourseModule.id.label("module_id"),
            func.count(ModuleItem.id).label("total_items"),
            func.count(ModuleItem.id).filter(ModuleItem.is_required.is_(True)).label("req_items"),
        )
        .outerjoin(ModuleItem, ModuleItem.module_id == CourseModule.id)
        .group_by(CourseModule.course_id, CourseModule.id)
        .cte("dash_mod_counts")
    )
    course_req = (
        select(
            Course.id.label("course_id"),
            func.coalesce(func.sum(mod_counts.c.req_items), 0).label("req_total"),
            func.count(mod_counts.c.module_id)
            .filter(mod_counts.c.total_items == 0)
            .label("empty_mods"),
        )
        .outerjoin(mod_counts, mod_counts.c.course_id == Course.id)
        .group_by(Course.id)
        .cte("dash_course_req")
    )
    user_done = (
        select(
            ItemProgress.user_id.label("user_id"),
            CourseModule.course_id.label("course_id"),
            func.count(distinct(ItemProgress.item_id)).label("done_req"),
        )
        .join(ModuleItem, ModuleItem.id == ItemProgress.item_id)
        .join(CourseModule, CourseModule.id == ModuleItem.module_id)
        .where(
            ModuleItem.is_required.is_(True),
            ItemProgress.status.in_(["completed", "skipped"]),
        )
        .group_by(ItemProgress.user_id, CourseModule.course_id)
        .cte("dash_user_done")
    )
    total_course_enrolled, total_course_completed = (
        await db.execute(
            select(
                func.count(Enrollment.id),
                func.count(Enrollment.id).filter(
                    and_(
                        course_req.c.empty_mods == 0,
                        func.coalesce(user_done.c.done_req, 0) >= course_req.c.req_total,
                    )
                ),
            )
            .join(course_req, course_req.c.course_id == Enrollment.course_id)
            .outerjoin(
                user_done,
                and_(
                    user_done.c.user_id == Enrollment.user_id,
                    user_done.c.course_id == Enrollment.course_id,
                ),
            )
        )
    ).one()
    total_course_enrolled = int(total_course_enrolled or 0)
    total_course_completed = int(total_course_completed or 0)
    avg_course_pct = (
        round((total_course_completed / total_course_enrolled) * 100, 1)
        if total_course_enrolled > 0
        else 0.0
    )

    # 2. Mission completion rate across all solo + team attempts (matches missions_overview semantics)
    uma = union_all(
        select(
            MissionAttempt.mission_id.label("mission_id"),
            MissionAttempt.user_id.label("user_id"),
            case((MissionAttempt.status == "passed", 1), else_=0).label("passed"),
        )
        .join(Mission, Mission.id == MissionAttempt.mission_id)
        .where(MissionAttempt.user_id.isnot(None)),
        select(
            MissionAttempt.mission_id.label("mission_id"),
            MissionAttemptMember.user_id.label("user_id"),
            case((MissionAttempt.status == "passed", 1), else_=0).label("passed"),
        )
        .join(Mission, Mission.id == MissionAttempt.mission_id)
        .join(MissionAttemptMember, MissionAttemptMember.attempt_id == MissionAttempt.id)
        .where(MissionAttempt.user_id.is_(None)),
    ).cte("dash_uma")
    per_mission_student = (
        select(
            uma.c.mission_id,
            uma.c.user_id,
            func.max(uma.c.passed).label("is_passed"),
        )
        .group_by(uma.c.mission_id, uma.c.user_id)
        .cte("dash_per_mission_student")
    )
    total_mission_attempted, total_mission_passed = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(per_mission_student.c.is_passed == 1),
            ).select_from(per_mission_student)
        )
    ).one()
    total_mission_attempted = int(total_mission_attempted or 0)
    total_mission_passed = int(total_mission_passed or 0)
    avg_mission_pct = (
        round((total_mission_passed / total_mission_attempted) * 100, 1)
        if total_mission_attempted > 0
        else 0.0
    )

    # 3. Funnel completed_users: distinct learners who passed >=1 mission or completed >=1 course
    mission_ts_expr = func.coalesce(
        MissionAttempt.decided_at, MissionAttempt.submitted_at, MissionAttempt.started_at
    )
    solo_passed = select(MissionAttempt.user_id.label("user_id")).where(
        MissionAttempt.status == "passed",
        MissionAttempt.user_id.isnot(None),
    )
    team_passed = (
        select(MissionAttemptMember.user_id.label("user_id"))
        .join(MissionAttempt, MissionAttempt.id == MissionAttemptMember.attempt_id)
        .where(
            MissionAttempt.status == "passed",
            MissionAttemptMember.user_id.isnot(None),
        )
    )
    if cutoff is not None:
        solo_passed = solo_passed.where(mission_ts_expr >= cutoff)
        team_passed = team_passed.where(mission_ts_expr >= cutoff)

    req_per_course = (
        select(
            CourseModule.course_id.label("course_id"),
            func.count(ModuleItem.id).label("req_cnt"),
        )
        .join(ModuleItem, ModuleItem.module_id == CourseModule.id)
        .where(ModuleItem.is_required.is_(True))
        .group_by(CourseModule.course_id)
        .having(func.count(ModuleItem.id) > 0)
        .cte("dash_req_per_course")
    )
    course_completers = (
        select(ItemProgress.user_id.label("user_id"))
        .join(ModuleItem, ModuleItem.id == ItemProgress.item_id)
        .join(CourseModule, CourseModule.id == ModuleItem.module_id)
        .join(req_per_course, req_per_course.c.course_id == CourseModule.course_id)
        .where(
            ModuleItem.is_required.is_(True),
            ItemProgress.status.in_(["completed", "skipped"]),
        )
        .group_by(ItemProgress.user_id, CourseModule.course_id, req_per_course.c.req_cnt)
        .having(func.count(ItemProgress.id) >= req_per_course.c.req_cnt)
    )
    if cutoff is not None:
        course_completers = course_completers.having(
            and_(
                func.max(ItemProgress.completed_at).isnot(None),
                func.max(ItemProgress.completed_at) >= cutoff,
            )
        )

    completed_u = union(solo_passed, team_passed, course_completers).subquery("dash_completed_u")
    completed_count = int((await db.scalar(select(func.count()).select_from(completed_u))) or 0)

    return avg_course_pct, avg_mission_pct, completed_count


async def _fetch_team_summary(
    db: AsyncSession,
    cutoff: datetime | None,
    range_key: DashboardRange,
) -> ActiveTeamsSummaryOut:
    cohort_filter = Cohort.status == "running" if range_key != "all" else Cohort.status != "cancelled"
    teams = (
        await db.execute(
            select(Team.id, Team.final_locked_at)
            .join(Cohort, Cohort.id == Team.cohort_id)
            .where(
                Team.is_observer.is_(False),
                cohort_filter,
                Cohort.is_template_legacy.is_(False),
                Cohort.management_mode == "spacepoint",
            )
        )
    ).all()
    if not teams:
        return ActiveTeamsSummaryOut(active=0, total=0, locked=0)

    team_ids = [t.id for t in teams]
    locked = sum(1 for t in teams if t.final_locked_at is not None)

    active_ids: set[uuid.UUID] = set()
    tip_stmt = select(distinct(LmsProgramTeamItemProgress.team_id)).where(
        LmsProgramTeamItemProgress.team_id.in_(team_ids),
        LmsProgramTeamItemProgress.updated_at.isnot(None),
    )
    ma_stmt = select(distinct(MissionAttempt.team_id)).where(
        MissionAttempt.team_id.in_(team_ids)
    )

    if cutoff is not None:
        tip_stmt = tip_stmt.where(LmsProgramTeamItemProgress.updated_at >= cutoff)
        ma_stmt = ma_stmt.where(
            or_(
                MissionAttempt.submitted_at >= cutoff,
                and_(MissionAttempt.submitted_at.is_(None), MissionAttempt.started_at >= cutoff),
            )
        )
        for t in teams:
            if t.final_locked_at is not None:
                ts = t.final_locked_at
                if ts.tzinfo is None:
                    ts = ts.replace(tzinfo=timezone.utc)
                if ts >= cutoff:
                    active_ids.add(t.id)
    else:
        for t in teams:
            if t.final_locked_at is not None:
                active_ids.add(t.id)

    for (tid,) in (await db.execute(tip_stmt)).all():
        if tid is not None:
            active_ids.add(tid)
    for (tid,) in (await db.execute(ma_stmt)).all():
        if tid is not None:
            active_ids.add(tid)

    return ActiveTeamsSummaryOut(
        active=len(active_ids),
        total=len(teams),
        locked=locked,
    )


async def _fetch_top_invite_codes(
    db: AsyncSession,
    cutoff: datetime | None,
) -> list[TopInviteCodeOut]:
    codes = (
        await db.execute(
            select(InvitationCode)
            .where(InvitationCode.kind == "student")
            .order_by(InvitationCode.used_count.desc(), InvitationCode.created_at.desc())
            .limit(40)
        )
    ).scalars().all()
    if not codes:
        return []

    code_ids = [c.id for c in codes]
    act_sub = _activity_union(cutoff).subquery("ic_act")
    active_users_sub = select(distinct(act_sub.c.user_id).label("user_id")).subquery("ic_active_u")

    stats_stmt = (
        select(
            UserInvitationCode.invitation_code_id,
            func.count(distinct(UserInvitationCode.user_id)),
            func.count(distinct(active_users_sub.c.user_id)),
        )
        .outerjoin(active_users_sub, active_users_sub.c.user_id == UserInvitationCode.user_id)
        .where(UserInvitationCode.invitation_code_id.in_(code_ids))
        .group_by(UserInvitationCode.invitation_code_id)
    )
    if cutoff is not None:
        stats_stmt = stats_stmt.where(UserInvitationCode.redeemed_at >= cutoff)

    stats_by_code: dict[uuid.UUID, tuple[int, int]] = {}
    for cid, redeemed_cnt, active_cnt in (await db.execute(stats_stmt)).all():
        stats_by_code[cid] = (int(redeemed_cnt or 0), int(active_cnt or 0))

    rows: list[TopInviteCodeOut] = []
    for c in codes:
        redeemed_in_window, active = stats_by_code.get(c.id, (0, 0))
        redeemed = redeemed_in_window if cutoff is not None else max(c.used_count, redeemed_in_window)
        if cutoff is not None and redeemed == 0:
            continue
        rows.append(
            TopInviteCodeOut(
                code=c.code,
                label=c.label,
                redeemed=redeemed,
                active=active,
            )
        )

    rows.sort(key=lambda r: (r.redeemed, r.active), reverse=True)
    return rows[:25]


async def _fetch_active_programs(db: AsyncSession) -> list[ActiveProgramProgressOut]:
    running_cohorts = (
        await db.execute(
            select(Cohort)
            .where(
                Cohort.status == "running",
                Cohort.is_template_legacy.is_(False),
                Cohort.management_mode == "spacepoint",
            )
            .order_by(Cohort.starts_on.asc().nulls_last(), Cohort.created_at.desc())
            .limit(6)
        )
    ).scalars().all()
    if not running_cohorts:
        return []

    cohort_ids = [c.id for c in running_cohorts]
    program_ids = list({c.program_id for c in running_cohorts if c.program_id is not None})

    overrides = {
        ov.cohort_id: ov.id
        for ov in (
            await db.execute(
                select(LmsProgramCohortOverride).where(
                    LmsProgramCohortOverride.cohort_id.in_(cohort_ids)
                )
            )
        ).scalars().all()
    }
    base_lms_by_program = (
        {
            lp.program_id: lp.id
            for lp in (
                await db.execute(
                    select(LmsProgram).where(LmsProgram.program_id.in_(program_ids))
                )
            ).scalars().all()
            if lp.program_id is not None
        }
        if program_ids
        else {}
    )

    owner_ids = list(set(overrides.values()) | set(base_lms_by_program.values()))
    req_items_by_owner: dict[tuple[str, uuid.UUID], int] = {}
    if owner_ids:
        for owner_type, owner_id, cnt in (
            await db.execute(
                select(
                    LmsProgramItem.owner_type,
                    LmsProgramItem.owner_id,
                    func.count(LmsProgramItem.id),
                )
                .where(
                    LmsProgramItem.optional.is_(False),
                    LmsProgramItem.owner_id.in_(owner_ids),
                )
                .group_by(LmsProgramItem.owner_type, LmsProgramItem.owner_id)
            )
        ).all():
            req_items_by_owner[(owner_type, owner_id)] = int(cnt or 0)

    # Single SQL aggregate over assignments + progress for just these <= 6 cohorts
    per_assignment = (
        await db.execute(
            select(
                LmsProgramAssignment.cohort_id,
                LmsProgramAssignment.id,
                func.count(LmsProgramItemProgress.id).filter(LmsProgramItemProgress.status == "done"),
                func.count(LmsProgramItemProgress.id).filter(LmsProgramItemProgress.updated_at.isnot(None)),
            )
            .outerjoin(
                LmsProgramItemProgress,
                LmsProgramItemProgress.assignment_id == LmsProgramAssignment.id,
            )
            .where(
                LmsProgramAssignment.cohort_id.in_(cohort_ids),
                LmsProgramAssignment.mode == "participant",
            )
            .group_by(LmsProgramAssignment.cohort_id, LmsProgramAssignment.id)
        )
    ).all()

    by_cohort: dict[uuid.UUID, list[tuple[int, int]]] = {}
    for cid, _aid, done_cnt, touched_cnt in per_assignment:
        if cid is not None:
            by_cohort.setdefault(cid, []).append((int(done_cnt or 0), int(touched_cnt or 0)))

    out: list[ActiveProgramProgressOut] = []
    for cohort in running_cohorts:
        cohort_rows = by_cohort.get(cohort.id, [])
        total_students = len(cohort_rows)
        if cohort.id in overrides:
            required_total = req_items_by_owner.get(("cohort_override", overrides[cohort.id]), 0)
        elif cohort.program_id in base_lms_by_program:
            required_total = req_items_by_owner.get(("program", base_lms_by_program[cohort.program_id]), 0)
        else:
            required_total = 0

        if total_students == 0:
            out.append(
                ActiveProgramProgressOut(
                    cohort_id=str(cohort.id),
                    cohort_name=cohort.name,
                    students=0,
                    completed_pct=0,
                    active_pct=0,
                    not_started_pct=100,
                    engaged_pct=0,
                )
            )
            continue

        completed_n = 0
        active_n = 0
        for done_cnt, touched_cnt in cohort_rows:
            if required_total > 0 and done_cnt >= required_total:
                completed_n += 1
            elif done_cnt > 0 or touched_cnt > 0:
                active_n += 1

        not_started_n = max(0, total_students - completed_n - active_n)
        completed_pct = round((completed_n / total_students) * 100)
        active_pct = round((active_n / total_students) * 100)
        not_started_pct = max(0, 100 - completed_pct - active_pct)
        if not_started_n == 0 and completed_pct + active_pct != 100:
            active_pct = max(0, 100 - completed_pct)
            not_started_pct = 0

        out.append(
            ActiveProgramProgressOut(
                cohort_id=str(cohort.id),
                cohort_name=cohort.name,
                students=total_students,
                completed_pct=completed_pct,
                active_pct=active_pct,
                not_started_pct=not_started_pct,
                engaged_pct=min(100, completed_pct + active_pct),
            )
        )
    return out


async def _fetch_milestones(
    db: AsyncSession,
    cutoff: datetime | None,
    kind: MilestoneKindFilter,
    page: int,
    page_size: int,
) -> PaginatedMilestonesOut:
    events: list[StudentMilestoneOut] = []

    if kind in ("all", "course"):
        stmt = (
            select(
                ItemProgress.id,
                ItemProgress.completed_at,
                User.full_name,
                ModuleItem.title.label("item_title"),
                ModuleItem.kind.label("item_kind"),
                Course.id.label("course_id"),
                Course.title.label("course_title"),
            )
            .join(User, User.id == ItemProgress.user_id)
            .join(ModuleItem, ModuleItem.id == ItemProgress.item_id)
            .join(CourseModule, CourseModule.id == ModuleItem.module_id)
            .join(Course, Course.id == CourseModule.course_id)
            .where(ItemProgress.completed_at.isnot(None))
            .order_by(ItemProgress.completed_at.desc())
            .limit(40)
        )
        if cutoff is not None:
            stmt = stmt.where(ItemProgress.completed_at >= cutoff)
        for row in (await db.execute(stmt)).all():
            item_label = row.item_title or row.item_kind.capitalize()
            events.append(
                StudentMilestoneOut(
                    id=f"course-{row.id}",
                    kind="course",
                    title=f"Completed {item_label}",
                    actor_name=row.full_name,
                    meta=row.course_title,
                    tone="green",
                    link="/lms-authoring/progress",
                    timestamp=row.completed_at,
                )
            )

    if kind in ("all", "mission"):
        stmt = (
            select(
                MissionAttempt.id,
                MissionAttempt.status,
                MissionAttempt.score,
                MissionAttempt.submitted_at,
                MissionAttempt.decided_at,
                Mission.title.label("mission_title"),
                User.full_name.label("user_name"),
                Team.name.label("team_name"),
                MissionAttempt.cohort_id,
            )
            .join(Mission, Mission.id == MissionAttempt.mission_id)
            .outerjoin(User, User.id == MissionAttempt.user_id)
            .outerjoin(Team, Team.id == MissionAttempt.team_id)
            .where(
                MissionAttempt.status.in_(["submitted", "passed", "failed"]),
                func.coalesce(MissionAttempt.decided_at, MissionAttempt.submitted_at).isnot(None),
            )
            .order_by(func.coalesce(MissionAttempt.decided_at, MissionAttempt.submitted_at).desc())
            .limit(40)
        )
        if cutoff is not None:
            stmt = stmt.where(
                or_(
                    MissionAttempt.decided_at >= cutoff,
                    and_(MissionAttempt.decided_at.is_(None), MissionAttempt.submitted_at >= cutoff),
                )
            )
        for row in (await db.execute(stmt)).all():
            ts = row.decided_at or row.submitted_at
            actor = row.team_name or row.user_name or "Student"
            verb = "Passed" if row.status == "passed" else "Failed" if row.status == "failed" else "Submitted"
            tone = "green" if row.status == "passed" else "rose" if row.status == "failed" else "purple"
            score_txt = f"Score {round(float(row.score))}%" if row.score is not None else row.status.capitalize()
            events.append(
                StudentMilestoneOut(
                    id=f"mission-{row.id}",
                    kind="mission",
                    title=f"{verb} {row.mission_title}",
                    actor_name=actor,
                    meta=score_txt,
                    tone=tone,
                    link=f"/operations/cohorts/{row.cohort_id}" if row.cohort_id else "/lms-authoring/missions",
                    timestamp=ts,
                )
            )

    if kind in ("all", "quiz"):
        stmt = (
            select(
                CohortQuizAttempt.id,
                CohortQuizAttempt.score,
                CohortQuizAttempt.total,
                CohortQuizAttempt.submitted_at,
                CohortQuizAttempt.cohort_id,
                User.full_name,
                CohortQuizTemplate.name.label("quiz_title"),
            )
            .join(User, User.id == CohortQuizAttempt.user_id)
            .join(CohortQuizTemplate, CohortQuizTemplate.id == CohortQuizAttempt.cohort_quiz_template_id)
            .where(
                CohortQuizAttempt.status == "submitted",
                CohortQuizAttempt.submitted_at.isnot(None),
            )
            .order_by(CohortQuizAttempt.submitted_at.desc())
            .limit(40)
        )
        if cutoff is not None:
            stmt = stmt.where(CohortQuizAttempt.submitted_at >= cutoff)
        for row in (await db.execute(stmt)).all():
            pct = round((row.score / row.total) * 100) if (row.score is not None and row.total) else None
            meta = f"{pct}% ({row.score}/{row.total})" if pct is not None else "Submitted"
            tone = "green" if (pct is not None and pct >= 70) else "rose" if (pct is not None and pct < 50) else "purple"
            events.append(
                StudentMilestoneOut(
                    id=f"quiz-{row.id}",
                    kind="quiz",
                    title=f"Submitted {row.quiz_title}",
                    actor_name=row.full_name,
                    meta=meta,
                    tone=tone,
                    link=f"/operations/cohorts/{row.cohort_id}" if row.cohort_id else "/lms-authoring/quiz-bank",
                    timestamp=row.submitted_at,
                )
            )

    if kind in ("all", "team"):
        lock_stmt = (
            select(
                Team.id,
                Team.name,
                Team.final_locked_at,
                Team.cohort_id,
                Cohort.name.label("cohort_name"),
            )
            .outerjoin(Cohort, Cohort.id == Team.cohort_id)
            .where(Team.is_observer.is_(False), Team.final_locked_at.isnot(None))
            .order_by(Team.final_locked_at.desc())
            .limit(30)
        )
        if cutoff is not None:
            lock_stmt = lock_stmt.where(Team.final_locked_at >= cutoff)
        for row in (await db.execute(lock_stmt)).all():
            events.append(
                StudentMilestoneOut(
                    id=f"team-lock-{row.id}",
                    kind="team",
                    title="Locked final team submission",
                    actor_name=row.name,
                    meta=row.cohort_name,
                    tone="green",
                    link=f"/operations/cohorts/{row.cohort_id}" if row.cohort_id else None,
                    timestamp=row.final_locked_at,
                )
            )

        tip_stmt = (
            select(
                LmsProgramTeamItemProgress.id,
                LmsProgramTeamItemProgress.completed_at,
                Team.name.label("team_name"),
                Team.cohort_id,
                LmsProgramItem.title.label("item_title"),
            )
            .join(Team, Team.id == LmsProgramTeamItemProgress.team_id)
            .join(LmsProgramItem, LmsProgramItem.id == LmsProgramTeamItemProgress.item_id)
            .where(
                Team.is_observer.is_(False),
                LmsProgramTeamItemProgress.completed_at.isnot(None),
            )
            .order_by(LmsProgramTeamItemProgress.completed_at.desc())
            .limit(30)
        )
        if cutoff is not None:
            tip_stmt = tip_stmt.where(LmsProgramTeamItemProgress.completed_at >= cutoff)
        for row in (await db.execute(tip_stmt)).all():
            events.append(
                StudentMilestoneOut(
                    id=f"team-item-{row.id}",
                    kind="team",
                    title=f"Completed {row.item_title}",
                    actor_name=row.team_name,
                    meta="Team checklist",
                    tone="purple",
                    link=f"/operations/cohorts/{row.cohort_id}" if row.cohort_id else None,
                    timestamp=row.completed_at,
                )
            )

    def _aware_ts(ev: StudentMilestoneOut) -> datetime:
        return ev.timestamp if ev.timestamp.tzinfo is not None else ev.timestamp.replace(tzinfo=timezone.utc)

    events.sort(key=_aware_ts, reverse=True)
    total = len(events)
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size
    return PaginatedMilestonesOut(
        items=events[start:start + page_size],
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
    )


async def get_ops_dashboard_milestones(
    db: AsyncSession,
    range_key: DashboardRange = "7d",
    kind: MilestoneKindFilter = "all",
    page: int = 1,
    page_size: int = 10,
) -> PaginatedMilestonesOut:
    now = datetime.now(timezone.utc)
    cutoff = _resolve_cutoff(now, range_key)
    return await _fetch_milestones(db, cutoff, kind, page, page_size)


async def _fetch_warehouse_inventory(
    db: AsyncSession,
    cutoff: datetime | None,
) -> tuple[list[WarehouseInventoryDeltaOut], list[WarehouseMovementRowOut]]:
    """Aggregate warehouse added/removed deltas in SQL and load ONLY the latest 8 movements."""
    warehouses = (
        await db.execute(
            select(Warehouse)
            .where(Warehouse.is_active.is_(True))
            .order_by(Warehouse.name)
        )
    ).scalars().all()
    wh_names: dict[uuid.UUID, str] = {w.id: w.name for w in warehouses}

    amount_expr = func.abs(func.coalesce(Movement.qty, 1))
    add_stmt = (
        select(Movement.to_warehouse_id, func.coalesce(func.sum(amount_expr), 0))
        .where(Movement.to_warehouse_id.isnot(None))
        .group_by(Movement.to_warehouse_id)
    )
    rem_stmt = (
        select(Movement.from_warehouse_id, func.coalesce(func.sum(amount_expr), 0))
        .where(Movement.from_warehouse_id.isnot(None))
        .group_by(Movement.from_warehouse_id)
    )
    recent_stmt = (
        select(Movement)
        .where(or_(Movement.to_warehouse_id.isnot(None), Movement.from_warehouse_id.isnot(None)))
        .order_by(Movement.created_at.desc())
        .limit(8)
    )
    if cutoff is not None:
        add_stmt = add_stmt.where(Movement.created_at >= cutoff)
        rem_stmt = rem_stmt.where(Movement.created_at >= cutoff)
        recent_stmt = recent_stmt.where(Movement.created_at >= cutoff)

    added_by_wh: dict[uuid.UUID, int] = {
        wid: int(total or 0) for wid, total in (await db.execute(add_stmt)).all()
    }
    removed_by_wh: dict[uuid.UUID, int] = {
        wid: int(total or 0) for wid, total in (await db.execute(rem_stmt)).all()
    }

    wh_summaries = [
        WarehouseInventoryDeltaOut(
            warehouse_id=str(w.id),
            warehouse_name=w.name,
            added=added_by_wh.get(w.id, 0),
            removed=removed_by_wh.get(w.id, 0),
        )
        for w in warehouses
    ]
    wh_summaries.sort(key=lambda r: (r.added + r.removed, r.warehouse_name), reverse=True)

    recent_raw = (await db.execute(recent_stmt)).scalars().all()
    if not recent_raw:
        return wh_summaries, []

    item_ids = {m.item_id for m in recent_raw if m.item_id is not None}
    kit_ids = {m.kit_id for m in recent_raw if m.kit_id is not None}
    actor_ids = {m.created_by for m in recent_raw if m.created_by is not None}
    extra_wh_ids = (
        {m.to_warehouse_id for m in recent_raw if m.to_warehouse_id is not None}
        | {m.from_warehouse_id for m in recent_raw if m.from_warehouse_id is not None}
    ) - set(wh_names.keys())

    items_map: dict[uuid.UUID, str] = {}
    if item_ids:
        for iid, name in (await db.execute(select(Item.id, Item.name).where(Item.id.in_(item_ids)))).all():
            items_map[iid] = name

    kits_map: dict[uuid.UUID, str] = {}
    if kit_ids:
        for kid, label in (await db.execute(select(Kit.id, Kit.label).where(Kit.id.in_(kit_ids)))).all():
            kits_map[kid] = label

    actors_map: dict[uuid.UUID, str] = {}
    if actor_ids:
        for uid, full_name in (await db.execute(select(User.id, User.full_name).where(User.id.in_(actor_ids)))).all():
            actors_map[uid] = full_name

    if extra_wh_ids:
        for wid, name in (await db.execute(select(Warehouse.id, Warehouse.name).where(Warehouse.id.in_(extra_wh_ids)))).all():
            wh_names[wid] = name

    recent_rows: list[WarehouseMovementRowOut] = []
    for m in recent_raw:
        amount = abs(m.qty) if m.qty is not None else 1
        unit_suffix = "" if m.qty is not None else " kit"
        item_label = (
            items_map.get(m.item_id, "Item")
            if m.item_id is not None
            else kits_map.get(m.kit_id, "Kit")
        )
        from_name = wh_names.get(m.from_warehouse_id) if m.from_warehouse_id else None
        to_name = wh_names.get(m.to_warehouse_id) if m.to_warehouse_id else None

        if from_name and to_name:
            qty_display = f"{amount}{unit_suffix}"
            tone = "purple"
            wh_label = f"{from_name} -> {to_name}"
        elif to_name:
            qty_display = f"+{amount}{unit_suffix}"
            tone = "green"
            wh_label = to_name
        else:
            qty_display = f"-{amount}{unit_suffix}"
            tone = "rose"
            wh_label = from_name or "Warehouse"

        recent_rows.append(
            WarehouseMovementRowOut(
                id=str(m.id),
                item_label=item_label,
                qty_display=qty_display,
                tone=tone,
                warehouse_label=wh_label,
                reason=m.reason.replace("_", " ").capitalize(),
                actor_name=actors_map.get(m.created_by),
                created_at=m.created_at,
            )
        )

    return wh_summaries, recent_rows


async def _compute_overview_snapshot(
    db: AsyncSession,
    range_key: DashboardRange,
) -> OpsDashboardOverviewOut:
    now = datetime.now(timezone.utc)
    today = now.date()
    cutoff = _resolve_cutoff(now, range_key)

    active_cohorts = int(
        (
            await db.scalar(
                select(func.count(Cohort.id)).where(
                    Cohort.status == "running",
                    Cohort.is_template_legacy.is_(False),
                    Cohort.management_mode == "spacepoint",
                )
            )
        )
        or 0
    )
    upcoming_sessions_7d = int(
        (
            await db.scalar(
                select(func.count(Session.id))
                .join(Cohort, Cohort.id == Session.cohort_id)
                .where(
                    Session.meeting_date.between(today, today + timedelta(days=7)),
                    Cohort.is_template_legacy.is_(False),
                    Cohort.management_mode == "spacepoint",
                )
            )
        )
        or 0
    )

    active_learners, learner_trend, learner_delta_label = await _fetch_activity_metrics(
        db, now, range_key, cutoff
    )

    act_sub = _activity_union(cutoff).subquery("enr_act")
    enrolled_u = union(
        select(Enrollment.user_id.label("user_id")).where(Enrollment.status == "active"),
        select(LmsProgramAssignment.user_id.label("user_id")).where(
            LmsProgramAssignment.mode == "participant"
        ),
        select(act_sub.c.user_id.label("user_id")),
    ).subquery("enrolled_u")
    enrolled_count = int((await db.scalar(select(func.count()).select_from(enrolled_u))) or 0)

    avg_course_pct, avg_mission_pct, completed_count = await _fetch_course_and_mission_completion(
        db, cutoff
    )

    funnel = DashboardFunnelOut(
        enrolled=enrolled_count,
        active=active_learners,
        completed=completed_count,
    )

    active_teams = await _fetch_team_summary(db, cutoff, range_key)
    top_invite_codes = await _fetch_top_invite_codes(db, cutoff)
    active_programs = await _fetch_active_programs(db)
    warehouses, recent_movements = await _fetch_warehouse_inventory(db, cutoff)

    return OpsDashboardOverviewOut(
        range=range_key,
        active_cohorts=active_cohorts,
        upcoming_sessions_7d=upcoming_sessions_7d,
        active_learners=active_learners,
        learner_trend=learner_trend,
        learner_delta_label=learner_delta_label,
        funnel=funnel,
        active_teams=active_teams,
        avg_course_completion_pct=avg_course_pct,
        avg_mission_completion_pct=avg_mission_pct,
        top_invite_codes=top_invite_codes,
        active_programs=active_programs,
        milestones=PaginatedMilestonesOut(items=[], total=0, page=1, page_size=10, total_pages=1),
        warehouses=warehouses,
        recent_movements=recent_movements,
    )


async def get_ops_dashboard_overview(
    db: AsyncSession,
    range_key: DashboardRange = "7d",
    kind: MilestoneKindFilter = "all",
    page: int = 1,
    page_size: int = 8,
    include_milestones: bool = True,
) -> OpsDashboardOverviewOut:
    snapshot: OpsDashboardOverviewOut | None = None
    now_mono = time.monotonic()

    if _cache_enabled():
        cached = _overview_cache.get(range_key)
        if cached is not None and (now_mono - cached[0]) < _OVERVIEW_CACHE_TTL_SEC:
            snapshot = cached[1]

    if snapshot is None:
        snapshot = await _compute_overview_snapshot(db, range_key)
        if _cache_enabled():
            _overview_cache[range_key] = (now_mono, snapshot)

    if not include_milestones:
        return snapshot

    now = datetime.now(timezone.utc)
    cutoff = _resolve_cutoff(now, range_key)
    milestones = await _fetch_milestones(db, cutoff, kind, page, page_size)
    return snapshot.model_copy(update={"milestones": milestones})
