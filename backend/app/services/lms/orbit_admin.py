"""SQL-aggregated Orbit analytics & curriculum management for Ops and Instructors.

Performance & scoping discipline:
- Zero N+1 queries (aggregates via GROUP BY / FILTER / batched .in_ lookups).
- Enforces `PaginatedResponse` (default 20/page) via `schemas/pagination.py`.
- Instructors / Org coordinators are strictly scoped to students with active
  registrations in `restrict_to_cohort_ids`.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import Integer, and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.lms.orbit import (
    OrbitDailyCompletion,
    OrbitDailyFuel,
    OrbitLesson,
    OrbitLessonCompletion,
    OrbitQuestion,
    OrbitQuestionAttempt,
    OrbitReminderPref,
    OrbitReviewItem,
    OrbitTrack,
)
from app.models.lms.points import PointEvent
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.spine.contact import Contact
from app.models.user import User
from app.schemas.pagination import build_page, clamp_pagination
from app.services.lms.orbit import (
    ORBIT_MAX_FUEL,
    ORBIT_POINTS_SOURCE,
    ORBIT_TZ,
    _active_streak,
    _completion_dates,
    _today,
)
from app.services.lms.orbit_catalog_seed import ensure_orbit_catalog_seeded
from app.services.sessions.registration import ACTIVE_REGISTRATION_STATUSES


ORBIT_QUALITY_MIN_ANSWERS = 20
ORBIT_QUALITY_MIN_OPT_ANSWERS = 30
ORBIT_QUALITY_TOO_HARD = 0.25
ORBIT_QUALITY_TOO_EASY = 0.95
ORBIT_QUALITY_DEAD_OPTION = 0.03


def _extract_en(val: Any) -> str:
    if isinstance(val, dict):
        for k in ("en", "label", "name", "text", "title"):
            v = val.get(k)
            if isinstance(v, str) and v.strip():
                return v.strip()
        for v in val.values():
            if isinstance(v, str) and v.strip():
                return v.strip()
        return ""
    return str(val or "").strip()


def _csv_safe(val: Any) -> Any:
    if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + val
    return val


def _resolve_choice_label(kind: str, payload: dict[str, Any] | None, choice_idx: int) -> str:
    data = payload or {}
    if kind in ("mcq", "tf"):
        opts = data.get("options") or []
        if 0 <= choice_idx < len(opts):
            label = _extract_en(opts[choice_idx])
            if label:
                return label
    elif kind == "hotspot":
        labels = data.get("labels") or data.get("parts") or []
        if 0 <= choice_idx < len(labels):
            label = _extract_en(labels[choice_idx])
            if label:
                return label
    elif kind == "template":
        return "Correct formula" if choice_idx == 0 else f"Distractor #{choice_idx}"
    return f"Choice #{choice_idx + 1}"


def _choice_option_meta(kind: str, payload: dict[str, Any] | None) -> tuple[int, int] | None:
    """Return `(option_count, correct_index)` for discrete choice questions, else None."""
    data = payload or {}
    if kind in ("mcq", "tf"):
        opts = data.get("options") or []
        correct_idx = int(data.get("correctIndex", 0) or 0)
        if len(opts) > 2:
            return len(opts), correct_idx
    elif kind == "hotspot":
        labels = data.get("labels") or data.get("parts") or []
        correct_idx = int(data.get("correctIndex", 0) or 0)
        if len(labels) > 2:
            return len(labels), correct_idx
    elif kind == "template" and data.get("as") == "mcq":
        return 4, 0
    return None


def _period_bounds(period: str, today: date) -> tuple[date, date, datetime, datetime]:
    """Return `(start_date, end_date, start_utc, end_utc_exclusive)` in Asia/Dubai Orbit calendar days."""
    if period == "week":
        start_d = today - timedelta(days=6)
    elif period == "month":
        start_d = today - timedelta(days=29)
    else:
        start_d = today
    start_dt = datetime.combine(start_d, time(0, 0), tzinfo=ORBIT_TZ).astimezone(timezone.utc)
    end_dt = datetime.combine(today + timedelta(days=1), time(0, 0), tzinfo=ORBIT_TZ).astimezone(timezone.utc)
    return start_d, today, start_dt, end_dt


def _scoped_student_ids_subquery(
    *,
    cohort_id: uuid.UUID | None,
    restrict_to_cohort_ids: list[uuid.UUID] | set[uuid.UUID] | None,
    restrict_to_student_ids_subquery: Any = None,
):
    """Return a selectable of allowed student `user_id`s when scoped by cohort(s) or org filter, or None for all."""
    if cohort_id is None and restrict_to_cohort_ids is None and restrict_to_student_ids_subquery is None:
        return None
    if restrict_to_student_ids_subquery is None and restrict_to_cohort_ids is not None and len(restrict_to_cohort_ids) == 0:
        # Caller has zero assigned cohorts -> empty result set
        return select(User.id).where(User.id.is_(None))
    if cohort_id is not None and restrict_to_cohort_ids is not None and cohort_id not in set(restrict_to_cohort_ids):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="No access to this cohort")

    if cohort_id is None and restrict_to_student_ids_subquery is not None:
        return restrict_to_student_ids_subquery

    stmt = (
        select(User.id)
        .join(Contact, Contact.id == User.contact_id)
        .join(Registration, Registration.contact_id == Contact.id)
        .where(
            Registration.status.in_(ACTIVE_REGISTRATION_STATUSES),
            User.roles.any("student"),
        )
    )
    if cohort_id is not None:
        stmt = stmt.where(Registration.cohort_id == cohort_id)
    elif restrict_to_cohort_ids is not None:
        stmt = stmt.where(Registration.cohort_id.in_(restrict_to_cohort_ids))
    if restrict_to_student_ids_subquery is not None:
        stmt = stmt.where(User.id.in_(restrict_to_student_ids_subquery))
    return stmt.distinct()


async def get_orbit_overview(
    db: AsyncSession,
    *,
    period: str = "today",
    cohort_id: uuid.UUID | None = None,
    restrict_to_cohort_ids: list[uuid.UUID] | set[uuid.UUID] | None = None,
    restrict_to_student_ids_subquery: Any = None,
) -> dict[str, Any]:
    await ensure_orbit_catalog_seeded(db)
    today = _today()
    start_d, end_d, start_utc, end_utc = _period_bounds(period, today)

    scoped_ids = _scoped_student_ids_subquery(
        cohort_id=cohort_id,
        restrict_to_cohort_ids=restrict_to_cohort_ids,
        restrict_to_student_ids_subquery=restrict_to_student_ids_subquery,
    )

    def _scope(col):
        return col.in_(scoped_ids) if scoped_ids is not None else True

    # Distinct active learners within the selected period (lesson attempt OR question attempt OR daily mission)
    active_attempt_uids = (
        select(OrbitQuestionAttempt.user_id.label("uid"))
        .where(
            OrbitQuestionAttempt.created_at >= start_utc,
            OrbitQuestionAttempt.created_at < end_utc,
            _scope(OrbitQuestionAttempt.user_id),
        )
    )
    active_lesson_uids = (
        select(OrbitLessonCompletion.user_id.label("uid"))
        .where(
            OrbitLessonCompletion.last_attempted_at >= start_utc,
            OrbitLessonCompletion.last_attempted_at < end_utc,
            _scope(OrbitLessonCompletion.user_id),
        )
    )
    active_students = int(
        (
            await db.scalar(
                select(func.count()).select_from(active_attempt_uids.union(active_lesson_uids).subquery())
            )
        )
        or 0
    )

    completed_today = int(
        (
            await db.scalar(
                select(func.count(func.distinct(OrbitDailyCompletion.user_id))).where(
                    OrbitDailyCompletion.activity_date == today,
                    _scope(OrbitDailyCompletion.user_id),
                )
            )
        )
        or 0
    )

    lesson_passed_ts = func.coalesce(
        OrbitLessonCompletion.completed_at,
        OrbitLessonCompletion.last_attempted_at,
    )
    total_lessons_passed = int(
        (
            await db.scalar(
                select(func.count(OrbitLessonCompletion.id)).where(
                    OrbitLessonCompletion.passed.is_(True),
                    lesson_passed_ts >= start_utc,
                    lesson_passed_ts < end_utc,
                    _scope(OrbitLessonCompletion.user_id),
                )
            )
        )
        or 0
    )

    att_row = (
        await db.execute(
            select(
                func.count(OrbitQuestionAttempt.id).label("cnt"),
                func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("ok"),
                func.coalesce(func.sum(OrbitQuestionAttempt.duration_sec), 0).label("dur_sec"),
            ).where(
                OrbitQuestionAttempt.created_at >= start_utc,
                OrbitQuestionAttempt.created_at < end_utc,
                _scope(OrbitQuestionAttempt.user_id),
            )
        )
    ).first()
    att_cnt = int(att_row.cnt or 0) if att_row else 0
    att_ok = int(att_row.ok or 0) if att_row else 0
    att_dur = int(att_row.dur_sec or 0) if att_row else 0
    avg_acc = round(100.0 * att_ok / att_cnt, 1) if att_cnt > 0 else None
    avg_minutes = round((att_dur / 60.0) / active_students, 1) if active_students > 0 else 0.0

    daily_missions_used = int(
        (
            await db.scalar(
                select(func.count(OrbitDailyFuel.id)).where(
                    OrbitDailyFuel.activity_date >= start_d,
                    OrbitDailyFuel.activity_date <= end_d,
                    OrbitDailyFuel.daily_mission_used.is_(True),
                    _scope(OrbitDailyFuel.user_id),
                )
            )
        )
        or 0
    )

    daily_missions_refueled = int(
        (
            await db.scalar(
                select(func.count(OrbitDailyFuel.id)).where(
                    OrbitDailyFuel.activity_date >= start_d,
                    OrbitDailyFuel.activity_date <= end_d,
                    OrbitDailyFuel.refueled_today.is_(True),
                    _scope(OrbitDailyFuel.user_id),
                )
            )
        )
        or 0
    )

    active_questions = int(
        (await db.scalar(select(func.count(OrbitQuestion.id)).where(OrbitQuestion.is_active.is_(True)))) or 0
    )
    daily_pool_questions = int(
        (
            await db.scalar(
                select(func.count(OrbitQuestion.id)).where(
                    OrbitQuestion.is_active.is_(True),
                    OrbitQuestion.in_daily_pool.is_(True),
                )
            )
        )
        or 0
    )

    # SQL daily aggregation across the requested period (Asia/Dubai calendar days)
    dubai_day_att = func.date(func.timezone("Asia/Dubai", OrbitQuestionAttempt.created_at))
    att_daily_rows = (
        await db.execute(
            select(
                dubai_day_att.label("day"),
                func.count(func.distinct(OrbitQuestionAttempt.user_id)).label("uids"),
                func.count(OrbitQuestionAttempt.id).label("cnt"),
                func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("ok"),
                func.coalesce(func.sum(OrbitQuestionAttempt.duration_sec), 0).label("dur_sec"),
            )
            .where(
                OrbitQuestionAttempt.created_at >= start_utc,
                OrbitQuestionAttempt.created_at < end_utc,
                _scope(OrbitQuestionAttempt.user_id),
            )
            .group_by(dubai_day_att)
        )
    ).all()
    att_by_day = {r.day: r for r in att_daily_rows}

    dubai_day_ls = func.date(func.timezone("Asia/Dubai", lesson_passed_ts))
    ls_daily_rows = (
        await db.execute(
            select(
                dubai_day_ls.label("day"),
                func.count(OrbitLessonCompletion.id).label("passed"),
            )
            .where(
                OrbitLessonCompletion.passed.is_(True),
                lesson_passed_ts >= start_utc,
                lesson_passed_ts < end_utc,
                _scope(OrbitLessonCompletion.user_id),
            )
            .group_by(dubai_day_ls)
        )
    ).all()
    ls_by_day = {r.day: int(r.passed or 0) for r in ls_daily_rows}

    fuel_daily_rows = (
        await db.execute(
            select(
                OrbitDailyFuel.activity_date.label("day"),
                func.count(OrbitDailyFuel.id).filter(OrbitDailyFuel.daily_mission_used.is_(True)).label("refills"),
            )
            .where(
                OrbitDailyFuel.activity_date >= start_d,
                OrbitDailyFuel.activity_date <= end_d,
                _scope(OrbitDailyFuel.user_id),
            )
            .group_by(OrbitDailyFuel.activity_date)
        )
    ).all()
    refill_by_day = {r.day: int(r.refills or 0) for r in fuel_daily_rows}

    daily_breakdown = []
    num_days = (end_d - start_d).days + 1
    for offset in range(num_days):
        d = end_d - timedelta(days=offset)
        arow = att_by_day.get(d)
        dcnt = int(arow.cnt or 0) if arow else 0
        dok = int(arow.ok or 0) if arow else 0
        ddur = int(arow.dur_sec or 0) if arow else 0
        daily_breakdown.append({
            "date": d.isoformat(),
            "active_students": int(arow.uids or 0) if arow else 0,
            "lessons_passed": ls_by_day.get(d, 0),
            "attempts": dcnt,
            "accuracy_pct": round(100.0 * dok / dcnt, 1) if dcnt > 0 else None,
            "daily_refills_used": refill_by_day.get(d, 0),
            "minutes": round(ddur / 60.0, 1),
        })

    # Hardest questions in period (>= 3 attempts), sorted by lowest accuracy
    hard_q_rows = (
        await db.execute(
            select(
                OrbitQuestionAttempt.question_id,
                func.count(OrbitQuestionAttempt.id).label("cnt"),
                func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("ok"),
                func.count(func.distinct(OrbitQuestionAttempt.user_id)).label("students"),
            )
            .where(
                OrbitQuestionAttempt.created_at >= start_utc,
                OrbitQuestionAttempt.created_at < end_utc,
                _scope(OrbitQuestionAttempt.user_id),
            )
            .group_by(OrbitQuestionAttempt.question_id)
            .having(func.count(OrbitQuestionAttempt.id) >= 3)
            .order_by(
                (1.0 * func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)) / func.count(OrbitQuestionAttempt.id)).asc(),
                func.count(OrbitQuestionAttempt.id).desc(),
            )
            .limit(15)
        )
    ).all()

    hardest_questions: list[dict[str, Any]] = []
    if hard_q_rows:
        hq_ids = [str(r.question_id) for r in hard_q_rows]
        q_meta_rows = (
            await db.execute(
                select(
                    OrbitQuestion.id,
                    OrbitQuestion.lesson_id,
                    OrbitQuestion.kind,
                    OrbitQuestion.prompt,
                    OrbitQuestion.payload,
                    OrbitLesson.title.label("lesson_title"),
                    OrbitTrack.title.label("track_title"),
                )
                .join(OrbitLesson, OrbitLesson.id == OrbitQuestion.lesson_id)
                .join(OrbitTrack, OrbitTrack.id == OrbitLesson.track_id)
                .where(OrbitQuestion.id.in_(hq_ids))
            )
        ).all()
        q_meta_map = {str(r.id): r for r in q_meta_rows}

        wrong_choice_rows = (
            await db.execute(
                select(
                    OrbitQuestionAttempt.question_id,
                    OrbitQuestionAttempt.choice_index,
                    func.count(OrbitQuestionAttempt.id).label("pick_cnt"),
                )
                .where(
                    OrbitQuestionAttempt.question_id.in_(hq_ids),
                    OrbitQuestionAttempt.correct.is_(False),
                    OrbitQuestionAttempt.choice_index.is_not(None),
                    OrbitQuestionAttempt.created_at >= start_utc,
                    OrbitQuestionAttempt.created_at < end_utc,
                    _scope(OrbitQuestionAttempt.user_id),
                )
                .group_by(OrbitQuestionAttempt.question_id, OrbitQuestionAttempt.choice_index)
                .order_by(func.count(OrbitQuestionAttempt.id).desc())
            )
        ).all()
        top_wrong_by_qid: dict[str, tuple[int, int]] = {}
        for wc in wrong_choice_rows:
            qid_str = str(wc.question_id)
            if qid_str not in top_wrong_by_qid:
                top_wrong_by_qid[qid_str] = (int(wc.choice_index), int(wc.pick_cnt))

        for hr in hard_q_rows:
            qid_str = str(hr.question_id)
            meta = q_meta_map.get(qid_str)
            if meta is None:
                continue
            cnt = int(hr.cnt or 0)
            ok = int(hr.ok or 0)
            wrong_total = cnt - ok
            acc = round(100.0 * ok / cnt, 1) if cnt > 0 else 0.0
            if acc >= 100.0:
                continue
            top_wrong = top_wrong_by_qid.get(qid_str)
            top_idx = top_wrong[0] if top_wrong else None
            top_cnt = top_wrong[1] if top_wrong else 0
            hardest_questions.append({
                "question_id": qid_str,
                "lesson_id": meta.lesson_id,
                "lesson_title": meta.lesson_title,
                "track_title": meta.track_title,
                "kind": meta.kind,
                "prompt": meta.prompt,
                "attempts": cnt,
                "students": int(hr.students or 0),
                "accuracy_pct": acc,
                "top_wrong_choice_index": top_idx,
                "top_wrong_choice_label": (
                    _resolve_choice_label(meta.kind, dict(meta.payload or {}), top_idx)
                    if top_idx is not None
                    else None
                ),
                "top_wrong_share_pct": (
                    round(100.0 * top_cnt / wrong_total, 1)
                    if top_idx is not None and wrong_total > 0
                    else None
                ),
            })

    return {
        "period": period if period in ("today", "week", "month") else "today",
        "period_start": start_d.isoformat(),
        "period_end": end_d.isoformat(),
        "active_students": active_students,
        "students_completed_today": completed_today,
        "total_lessons_passed": total_lessons_passed,
        "total_attempts": att_cnt,
        "avg_accuracy_pct": avg_acc,
        "avg_minutes_per_learner": avg_minutes,
        "daily_missions_used": daily_missions_used,
        "daily_missions_refueled": daily_missions_refueled,
        "active_questions": active_questions,
        "daily_pool_questions": daily_pool_questions,
        "daily_breakdown": daily_breakdown,
        "hardest_questions": hardest_questions,
    }


async def list_orbit_students_paged(
    db: AsyncSession,
    *,
    period: str = "month",
    cohort_id: uuid.UUID | None = None,
    restrict_to_cohort_ids: list[uuid.UUID] | set[uuid.UUID] | None = None,
    restrict_to_student_ids_subquery: Any = None,
    q: str | None = None,
    status_filter: str = "all",
    page: int = 1,
    page_size: int = 20,
) -> dict[str, Any]:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    today = _today()
    start_d, end_d, start_utc, end_utc = _period_bounds(period, today)
    period_window_days = (end_d - start_d).days + 1

    scoped_ids = _scoped_student_ids_subquery(
        cohort_id=cohort_id,
        restrict_to_cohort_ids=restrict_to_cohort_ids,
        restrict_to_student_ids_subquery=restrict_to_student_ids_subquery,
    )

    pts_sub = (
        select(
            PointEvent.user_id.label("uid"),
            func.coalesce(func.sum(PointEvent.points), 0).label("pts"),
        )
        .where(PointEvent.source == ORBIT_POINTS_SOURCE)
        .group_by(PointEvent.user_id)
        .subquery()
    )

    lesson_passed_ts = func.coalesce(
        OrbitLessonCompletion.completed_at,
        OrbitLessonCompletion.last_attempted_at,
    )
    ls_sub = (
        select(
            OrbitLessonCompletion.user_id.label("uid"),
            func.count(OrbitLessonCompletion.id)
            .filter(
                OrbitLessonCompletion.passed.is_(True),
                lesson_passed_ts >= start_utc,
                lesson_passed_ts < end_utc,
            )
            .label("lessons_passed"),
            func.max(OrbitLessonCompletion.last_attempted_at).label("last_active_at"),
        )
        .group_by(OrbitLessonCompletion.user_id)
        .subquery()
    )

    att_where = [
        OrbitQuestionAttempt.created_at >= start_utc,
        OrbitQuestionAttempt.created_at < end_utc,
    ]
    if scoped_ids is not None:
        att_where.append(OrbitQuestionAttempt.user_id.in_(scoped_ids))
    att_sub = (
        select(
            OrbitQuestionAttempt.user_id.label("uid"),
            func.count(OrbitQuestionAttempt.id).label("total_attempts"),
            func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("correct_attempts"),
            func.coalesce(func.sum(OrbitQuestionAttempt.duration_sec), 0).label("dur_sec"),
        )
        .where(*att_where)
        .group_by(OrbitQuestionAttempt.user_id)
        .subquery()
    )

    fuel_sub = (
        select(
            OrbitDailyFuel.user_id.label("uid"),
            OrbitDailyFuel.fuel.label("fuel"),
            OrbitDailyFuel.daily_mission_used.label("daily_used"),
            OrbitDailyFuel.refueled_today.label("refueled"),
        )
        .where(OrbitDailyFuel.activity_date == today)
        .subquery()
    )

    done_today_sub = (
        select(
            OrbitDailyCompletion.user_id.label("uid"),
            func.count(OrbitDailyCompletion.id).label("done_cnt"),
        )
        .where(OrbitDailyCompletion.activity_date == today)
        .group_by(OrbitDailyCompletion.user_id)
        .subquery()
    )

    filters = [User.roles.any("student"), User.status == "active"]
    if scoped_ids is not None:
        filters.append(User.id.in_(scoped_ids))
    if q and q.strip():
        pat = f"%{q.strip()}%"
        filters.append(or_(User.full_name.ilike(pat), User.email.ilike(pat)))

    if status_filter == "active":
        filters.append(or_(ls_sub.c.lessons_passed > 0, att_sub.c.total_attempts > 0))
    elif status_filter == "completed_today":
        filters.append(done_today_sub.c.done_cnt > 0)
    elif status_filter == "out_of_fuel":
        filters.append(fuel_sub.c.fuel == 0)

    base_from = (
        select(
            User.id,
            User.full_name,
            User.email,
            func.coalesce(pts_sub.c.pts, 0).label("orbit_points"),
            func.coalesce(ls_sub.c.lessons_passed, 0).label("lessons_passed"),
            ls_sub.c.last_active_at.label("last_active_at"),
            func.coalesce(att_sub.c.total_attempts, 0).label("total_attempts"),
            func.coalesce(att_sub.c.correct_attempts, 0).label("correct_attempts"),
            func.coalesce(att_sub.c.dur_sec, 0).label("dur_sec"),
            func.coalesce(fuel_sub.c.fuel, ORBIT_MAX_FUEL).label("fuel"),
            or_(
                func.coalesce(fuel_sub.c.daily_used, False).is_(True),
                func.coalesce(fuel_sub.c.refueled, False).is_(True),
            ).label("daily_used"),
            (func.coalesce(done_today_sub.c.done_cnt, 0) > 0).label("completed_today"),
        )
        .outerjoin(pts_sub, pts_sub.c.uid == User.id)
        .outerjoin(ls_sub, ls_sub.c.uid == User.id)
        .outerjoin(att_sub, att_sub.c.uid == User.id)
        .outerjoin(fuel_sub, fuel_sub.c.uid == User.id)
        .outerjoin(done_today_sub, done_today_sub.c.uid == User.id)
        .where(and_(*filters))
    )

    total = int((await db.scalar(select(func.count()).select_from(base_from.subquery()))) or 0)
    rows = (
        await db.execute(
            base_from.order_by(
                func.coalesce(ls_sub.c.lessons_passed, 0).desc(),
                func.coalesce(pts_sub.c.pts, 0).desc(),
                User.full_name.asc(),
            )
            .offset(offset)
            .limit(safe_size)
        )
    ).all()

    # Batch fetch completion + attempt dates for only the 20 users on this page
    page_uids = [r.id for r in rows]
    dates_by_uid: dict[uuid.UUID, set[date]] = {}
    att_dates_by_uid: dict[uuid.UUID, set[date]] = {}
    if page_uids:
        c_rows = (
            await db.execute(
                select(OrbitDailyCompletion.user_id, OrbitDailyCompletion.activity_date).where(
                    OrbitDailyCompletion.user_id.in_(page_uids),
                    OrbitDailyCompletion.activity_date <= today,
                )
            )
        ).all()
        for cr in c_rows:
            dates_by_uid.setdefault(cr.user_id, set()).add(cr.activity_date)

        dubai_day_col = func.date(func.timezone("Asia/Dubai", OrbitQuestionAttempt.created_at))
        a_day_rows = (
            await db.execute(
                select(OrbitQuestionAttempt.user_id, dubai_day_col.label("day"))
                .where(
                    OrbitQuestionAttempt.user_id.in_(page_uids),
                    OrbitQuestionAttempt.created_at >= start_utc,
                    OrbitQuestionAttempt.created_at < end_utc,
                )
                .distinct()
            )
        ).all()
        for ar in a_day_rows:
            if ar.day is not None:
                att_dates_by_uid.setdefault(ar.user_id, set()).add(ar.day)

    items = []
    for r in rows:
        t_att = int(r.total_attempts or 0)
        c_att = int(r.correct_attempts or 0)
        all_done_dates = dates_by_uid.get(r.id, set())
        streak = _active_streak(all_done_dates, today=today)
        period_days = {d for d in all_done_dates if start_d <= d <= end_d} | att_dates_by_uid.get(r.id, set())
        items.append({
            "user_id": r.id,
            "full_name": r.full_name or r.email,
            "email": r.email,
            "orbit_points": int(r.orbit_points or 0),
            "streak": streak,
            "completed_today": bool(r.completed_today),
            "fuel": int(r.fuel if r.fuel is not None else ORBIT_MAX_FUEL),
            "daily_refill_used_today": bool(r.daily_used),
            "lessons_passed": int(r.lessons_passed or 0),
            "total_attempts": t_att,
            "accuracy_pct": round(100.0 * c_att / t_att, 1) if t_att > 0 else None,
            "days_active": len(period_days),
            "period_window_days": period_window_days,
            "minutes_spent": round(int(r.dur_sec or 0) / 60.0, 1),
            "last_active_at": r.last_active_at.isoformat() if r.last_active_at else None,
        })

    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def list_orbit_lessons_stats_paged(
    db: AsyncSession,
    *,
    period: str = "month",
    cohort_id: uuid.UUID | None = None,
    restrict_to_cohort_ids: list[uuid.UUID] | set[uuid.UUID] | None = None,
    restrict_to_student_ids_subquery: Any = None,
    q: str | None = None,
    track_id: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict[str, Any]:
    await ensure_orbit_catalog_seeded(db)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    today = _today()
    start_d, end_d, start_utc, end_utc = _period_bounds(period, today)
    period_window_days = (end_d - start_d).days + 1

    scoped_ids = _scoped_student_ids_subquery(
        cohort_id=cohort_id,
        restrict_to_cohort_ids=restrict_to_cohort_ids,
        restrict_to_student_ids_subquery=restrict_to_student_ids_subquery,
    )

    lesson_passed_ts = func.coalesce(
        OrbitLessonCompletion.completed_at,
        OrbitLessonCompletion.last_attempted_at,
    )
    lc_filters = [
        OrbitLessonCompletion.last_attempted_at >= start_utc,
        OrbitLessonCompletion.last_attempted_at < end_utc,
    ]
    if scoped_ids is not None:
        lc_filters.append(OrbitLessonCompletion.user_id.in_(scoped_ids))

    lc_sub = (
        select(
            OrbitLessonCompletion.lesson_id.label("lid"),
            func.count(OrbitLessonCompletion.id).label("students_attempted"),
            func.count(OrbitLessonCompletion.id)
            .filter(
                OrbitLessonCompletion.passed.is_(True),
                lesson_passed_ts >= start_utc,
                lesson_passed_ts < end_utc,
            )
            .label("students_passed"),
            func.avg(
                case(
                    (OrbitLessonCompletion.best_total > 0, 100.0 * OrbitLessonCompletion.best_correct / OrbitLessonCompletion.best_total),
                    else_=None,
                )
            ).label("avg_score_pct"),
        )
        .where(*lc_filters)
        .group_by(OrbitLessonCompletion.lesson_id)
        .subquery()
    )

    qc_sub = (
        select(
            OrbitQuestion.lesson_id.label("lid"),
            func.count(OrbitQuestion.id).label("q_cnt"),
        )
        .where(OrbitQuestion.is_active.is_(True))
        .group_by(OrbitQuestion.lesson_id)
        .subquery()
    )

    filters = [OrbitLesson.is_active.is_(True)]
    if track_id:
        filters.append(OrbitLesson.track_id == track_id)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        filters.append(or_(OrbitLesson.title.ilike(pat), OrbitTrack.title.ilike(pat), OrbitLesson.id.ilike(pat)))

    base = (
        select(
            OrbitLesson.id.label("lesson_id"),
            OrbitLesson.track_id,
            OrbitTrack.title.label("track_title"),
            OrbitLesson.title.label("lesson_title"),
            OrbitLesson.level,
            func.coalesce(qc_sub.c.q_cnt, 0).label("question_count"),
            func.coalesce(lc_sub.c.students_attempted, 0).label("students_attempted"),
            func.coalesce(lc_sub.c.students_passed, 0).label("students_passed"),
            lc_sub.c.avg_score_pct.label("avg_score_pct"),
        )
        .join(OrbitTrack, OrbitTrack.id == OrbitLesson.track_id)
        .outerjoin(qc_sub, qc_sub.c.lid == OrbitLesson.id)
        .outerjoin(lc_sub, lc_sub.c.lid == OrbitLesson.id)
        .where(and_(*filters))
    )

    total = int((await db.scalar(select(func.count()).select_from(base.subquery()))) or 0)
    rows = (
        await db.execute(
            base.order_by(
                case((func.coalesce(lc_sub.c.students_attempted, 0) > 0, 0), else_=1).asc(),
                lc_sub.c.avg_score_pct.asc().nulls_last(),
                func.coalesce(lc_sub.c.students_attempted, 0).desc(),
                OrbitTrack.sort_order.asc(),
                OrbitLesson.sort_order.asc(),
            )
            .offset(offset)
            .limit(safe_size)
        )
    ).all()

    items = []
    for r in rows:
        att = int(r.students_attempted or 0)
        pas = int(r.students_passed or 0)
        items.append({
            "lesson_id": r.lesson_id,
            "track_id": r.track_id,
            "track_title": r.track_title,
            "lesson_title": r.lesson_title,
            "level": r.level,
            "question_count": int(r.question_count or 0),
            "students_attempted": att,
            "students_passed": pas,
            "pass_rate_pct": round(100.0 * pas / att, 1) if att > 0 else None,
            "avg_score_pct": round(float(r.avg_score_pct), 1) if r.avg_score_pct is not None else None,
        })

    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def list_orbit_questions_paged(
    db: AsyncSession,
    *,
    q: str | None = None,
    lesson_id: str | None = None,
    kind: str | None = None,
    include_inactive: bool = True,
    page: int = 1,
    page_size: int = 20,
) -> dict[str, Any]:
    await ensure_orbit_catalog_seeded(db)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)

    att_sub = (
        select(
            OrbitQuestionAttempt.question_id.label("qid"),
            func.count(OrbitQuestionAttempt.id).label("attempts"),
            func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("correct_cnt"),
        )
        .group_by(OrbitQuestionAttempt.question_id)
        .subquery()
    )

    rev_sub = (
        select(
            OrbitReviewItem.question_id.label("qid"),
            func.coalesce(func.sum(OrbitReviewItem.lapses), 0).label("lapses"),
        )
        .group_by(OrbitReviewItem.question_id)
        .subquery()
    )

    filters = []
    if not include_inactive:
        filters.append(OrbitQuestion.is_active.is_(True))
    if lesson_id:
        filters.append(OrbitQuestion.lesson_id == lesson_id)
    if kind:
        filters.append(OrbitQuestion.kind == kind)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        filters.append(or_(OrbitQuestion.prompt.ilike(pat), OrbitLesson.title.ilike(pat), OrbitTrack.title.ilike(pat), OrbitQuestion.id.ilike(pat)))

    base = (
        select(
            OrbitQuestion.id,
            OrbitQuestion.lesson_id,
            OrbitLesson.title.label("lesson_title"),
            OrbitLesson.track_id,
            OrbitTrack.title.label("track_title"),
            OrbitQuestion.kind,
            OrbitQuestion.prompt,
            OrbitQuestion.explain,
            OrbitQuestion.hint,
            OrbitQuestion.payload,
            OrbitQuestion.in_daily_pool,
            OrbitQuestion.is_active,
            func.coalesce(att_sub.c.attempts, 0).label("attempts"),
            func.coalesce(att_sub.c.correct_cnt, 0).label("correct_cnt"),
            func.coalesce(rev_sub.c.lapses, 0).label("lapses"),
        )
        .join(OrbitLesson, OrbitLesson.id == OrbitQuestion.lesson_id)
        .join(OrbitTrack, OrbitTrack.id == OrbitLesson.track_id)
        .outerjoin(att_sub, att_sub.c.qid == OrbitQuestion.id)
        .outerjoin(rev_sub, rev_sub.c.qid == OrbitQuestion.id)
        .where(*filters)
    )

    total = int((await db.scalar(select(func.count()).select_from(base.subquery()))) or 0)
    rows = (
        await db.execute(
            base.order_by(
                func.coalesce(att_sub.c.attempts, 0).desc(),
                OrbitQuestion.is_active.desc(),
                OrbitTrack.sort_order.asc(),
                OrbitLesson.sort_order.asc(),
                OrbitQuestion.sort_order.asc(),
            )
            .offset(offset)
            .limit(safe_size)
        )
    ).all()

    items = []
    for r in rows:
        att = int(r.attempts or 0)
        ok = int(r.correct_cnt or 0)
        items.append({
            "id": r.id,
            "lesson_id": r.lesson_id,
            "lesson_title": r.lesson_title,
            "track_id": r.track_id,
            "track_title": r.track_title,
            "kind": r.kind,
            "prompt": r.prompt,
            "explain": r.explain or "",
            "hint": r.hint,
            "payload": dict(r.payload or {}),
            "in_daily_pool": bool(r.in_daily_pool),
            "is_active": bool(r.is_active),
            "attempts": att,
            "accuracy_pct": round(100.0 * ok / att, 1) if att > 0 else None,
            "lapses": int(r.lapses or 0),
        })

    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def list_orbit_cohorts(
    db: AsyncSession,
    *,
    restrict_to_cohort_ids: list[uuid.UUID] | set[uuid.UUID] | None = None,
) -> list[dict[str, Any]]:
    if restrict_to_cohort_ids is not None and len(restrict_to_cohort_ids) == 0:
        return []
    stmt = (
        select(
            Cohort.id,
            Cohort.name,
            Cohort.organization_id,
            Program.name.label("program_name"),
        )
        .outerjoin(Program, Program.id == Cohort.program_id)
        .order_by(Cohort.name.asc())
    )
    if restrict_to_cohort_ids is not None:
        stmt = stmt.where(Cohort.id.in_(restrict_to_cohort_ids))
    rows = (await db.execute(stmt)).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "program_name": r.program_name,
            "organization_id": r.organization_id,
        }
        for r in rows
    ]


async def list_orbit_lessons_lookup(db: AsyncSession) -> list[dict[str, str]]:
    await ensure_orbit_catalog_seeded(db)
    rows = (
        await db.execute(
            select(
                OrbitLesson.id,
                OrbitLesson.track_id,
                OrbitTrack.title.label("track_title"),
                OrbitLesson.title,
            )
            .join(OrbitTrack, OrbitTrack.id == OrbitLesson.track_id)
            .where(OrbitLesson.is_active.is_(True))
            .order_by(OrbitTrack.sort_order.asc(), OrbitLesson.sort_order.asc())
        )
    ).all()
    return [
        {"id": r.id, "track_id": r.track_id, "track_title": r.track_title, "title": r.title}
        for r in rows
    ]


async def create_orbit_question(db: AsyncSession, *, data: dict[str, Any]) -> dict[str, Any]:
    await ensure_orbit_catalog_seeded(db)
    lesson = await db.get(OrbitLesson, data["lesson_id"])
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Orbit lesson not found")
    track = await db.get(OrbitTrack, lesson.track_id)
    max_sort = int(
        (await db.scalar(select(func.coalesce(func.max(OrbitQuestion.sort_order), 0)).where(OrbitQuestion.lesson_id == lesson.id)))
        or 0
    )
    now_utc = datetime.now(timezone.utc)
    q = OrbitQuestion(
        id=f"q-{uuid.uuid4().hex[:10]}",
        lesson_id=lesson.id,
        kind=data["kind"],
        prompt=data["prompt"].strip(),
        explain=(data.get("explain") or "").strip(),
        hint=(data.get("hint") or "").strip() or None,
        payload=dict(data.get("payload") or {}),
        in_daily_pool=bool(data.get("in_daily_pool", True)),
        sort_order=max_sort + 1,
        is_active=True,
        created_at=now_utc,
        updated_at=now_utc,
    )
    db.add(q)
    await db.flush()
    return {
        "id": q.id,
        "lesson_id": q.lesson_id,
        "lesson_title": lesson.title,
        "track_id": lesson.track_id,
        "track_title": track.title if track else lesson.track_id,
        "kind": q.kind,
        "prompt": q.prompt,
        "explain": q.explain,
        "hint": q.hint,
        "payload": dict(q.payload or {}),
        "in_daily_pool": bool(q.in_daily_pool),
        "is_active": bool(q.is_active),
        "attempts": 0,
        "accuracy_pct": None,
        "lapses": 0,
    }


async def update_orbit_question(db: AsyncSession, *, question_id: str, patch: dict[str, Any]) -> dict[str, Any]:
    q = await db.get(OrbitQuestion, question_id)
    if q is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Orbit question not found")

    if "lesson_id" in patch and patch["lesson_id"] is not None:
        lesson = await db.get(OrbitLesson, patch["lesson_id"])
        if lesson is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Orbit lesson not found")
        q.lesson_id = lesson.id
    if "kind" in patch and patch["kind"] is not None:
        q.kind = patch["kind"]
    if "prompt" in patch and patch["prompt"] is not None:
        q.prompt = patch["prompt"].strip()
    if "explain" in patch and patch["explain"] is not None:
        q.explain = patch["explain"].strip()
    if "hint" in patch:
        q.hint = (patch["hint"] or "").strip() or None
    if "payload" in patch and patch["payload"] is not None:
        q.payload = dict(patch["payload"])
    if "in_daily_pool" in patch and patch["in_daily_pool"] is not None:
        q.in_daily_pool = bool(patch["in_daily_pool"])
    if "is_active" in patch and patch["is_active"] is not None:
        q.is_active = bool(patch["is_active"])
    q.updated_at = datetime.now(timezone.utc)
    await db.flush()

    lesson = await db.get(OrbitLesson, q.lesson_id)
    track = await db.get(OrbitTrack, lesson.track_id) if lesson else None
    att_row = (
        await db.execute(
            select(
                func.count(OrbitQuestionAttempt.id).label("attempts"),
                func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("correct_cnt"),
            ).where(OrbitQuestionAttempt.question_id == q.id)
        )
    ).first()
    att = int(att_row.attempts or 0) if att_row else 0
    ok = int(att_row.correct_cnt or 0) if att_row else 0
    lapses = int((await db.scalar(select(func.coalesce(func.sum(OrbitReviewItem.lapses), 0)).where(OrbitReviewItem.question_id == q.id))) or 0)

    return {
        "id": q.id,
        "lesson_id": q.lesson_id,
        "lesson_title": lesson.title if lesson else q.lesson_id,
        "track_id": lesson.track_id if lesson else "",
        "track_title": track.title if track else "",
        "kind": q.kind,
        "prompt": q.prompt,
        "explain": q.explain or "",
        "hint": q.hint,
        "payload": dict(q.payload or {}),
        "in_daily_pool": bool(q.in_daily_pool),
        "is_active": bool(q.is_active),
        "attempts": att,
        "accuracy_pct": round(100.0 * ok / att, 1) if att > 0 else None,
        "lapses": lapses,
    }


async def get_student_orbit_detail(db: AsyncSession, *, user_id: uuid.UUID) -> dict[str, Any]:
    await ensure_orbit_catalog_seeded(db)
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Student not found")

    today = _today()
    dates = await _completion_dates(db, user_id=user_id, today=today)
    streak = _active_streak(dates, today=today)
    pts = int(
        (await db.scalar(select(func.coalesce(func.sum(PointEvent.points), 0)).where(PointEvent.user_id == user_id, PointEvent.source == ORBIT_POINTS_SOURCE)))
        or 0
    )

    fuel_row = (
        await db.execute(select(OrbitDailyFuel).where(OrbitDailyFuel.user_id == user_id, OrbitDailyFuel.activity_date == today))
    ).scalars().first()
    pref = await db.get(OrbitReminderPref, user_id)

    att_row = (
        await db.execute(
            select(
                func.count(OrbitQuestionAttempt.id).label("attempts"),
                func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("correct_cnt"),
            ).where(OrbitQuestionAttempt.user_id == user_id)
        )
    ).first()
    att = int(att_row.attempts or 0) if att_row else 0
    ok = int(att_row.correct_cnt or 0) if att_row else 0

    ls_rows = (
        await db.execute(
            select(
                OrbitLessonCompletion,
                OrbitLesson.title.label("lesson_title"),
                OrbitTrack.title.label("track_title"),
            )
            .outerjoin(OrbitLesson, OrbitLesson.id == OrbitLessonCompletion.lesson_id)
            .outerjoin(OrbitTrack, OrbitTrack.id == OrbitLessonCompletion.track_id)
            .where(OrbitLessonCompletion.user_id == user_id)
            .order_by(OrbitLessonCompletion.last_attempted_at.desc())
        )
    ).all()

    rev_rows = (
        await db.execute(
            select(
                OrbitReviewItem,
                OrbitQuestion.prompt.label("prompt"),
                OrbitLesson.title.label("lesson_title"),
            )
            .outerjoin(OrbitQuestion, OrbitQuestion.id == OrbitReviewItem.question_id)
            .outerjoin(OrbitLesson, OrbitLesson.id == OrbitQuestion.lesson_id)
            .where(OrbitReviewItem.user_id == user_id)
            .order_by(OrbitReviewItem.due_date.asc(), OrbitReviewItem.lapses.desc())
            .limit(50)
        )
    ).all()

    lessons_out = [
        {
            "lesson_id": row.OrbitLessonCompletion.lesson_id,
            "track_id": row.OrbitLessonCompletion.track_id,
            "track_title": row.track_title or row.OrbitLessonCompletion.track_id,
            "lesson_title": row.lesson_title or row.OrbitLessonCompletion.lesson_id,
            "passed": bool(row.OrbitLessonCompletion.passed),
            "best_correct": int(row.OrbitLessonCompletion.best_correct or 0),
            "best_total": int(row.OrbitLessonCompletion.best_total or 0),
            "attempts_count": int(row.OrbitLessonCompletion.attempts_count or 1),
            "last_attempted_at": (
                row.OrbitLessonCompletion.last_attempted_at.isoformat()
                if row.OrbitLessonCompletion.last_attempted_at
                else None
            ),
        }
        for row in ls_rows
    ]

    reviews_out = [
        {
            "question_id": row.OrbitReviewItem.question_id,
            "prompt": row.prompt or row.OrbitReviewItem.question_id,
            "lesson_title": row.lesson_title or "",
            "box": int(row.OrbitReviewItem.box),
            "due_date": row.OrbitReviewItem.due_date.isoformat(),
            "lapses": int(row.OrbitReviewItem.lapses),
        }
        for row in rev_rows
    ]

    return {
        "user_id": user.id,
        "full_name": user.full_name or user.email,
        "email": user.email,
        "streak": streak,
        "completed_today": today in dates,
        "orbit_points": pts,
        "fuel": max(0, min(ORBIT_MAX_FUEL, int(fuel_row.fuel))) if fuel_row is not None else ORBIT_MAX_FUEL,
        "max_fuel": ORBIT_MAX_FUEL,
        "daily_mission_used_today": bool(fuel_row.daily_mission_used or fuel_row.refueled_today) if fuel_row is not None else False,
        "refueled_today": bool(fuel_row.refueled_today) if fuel_row is not None else False,
        "reminder_enabled": bool(pref.enabled) if pref is not None else False,
        "reminder_timezone": (pref.timezone if pref is not None and pref.timezone else "UTC"),
        "lessons_passed": sum(1 for item in lessons_out if item["passed"]),
        "lessons_attempted": len(lessons_out),
        "total_attempts": att,
        "accuracy_pct": round(100.0 * ok / att, 1) if att > 0 else None,
        "lessons": lessons_out,
        "due_reviews": reviews_out,
    }


async def get_orbit_question_quality(db: AsyncSession) -> dict[str, Any]:
    """Audit active Orbit questions for too-hard (<25%), too-easy (>95%), or unused distractors (<3%)."""
    await ensure_orbit_catalog_seeded(db)
    q_agg_rows = (
        await db.execute(
            select(
                OrbitQuestion.id,
                OrbitQuestion.lesson_id,
                OrbitLesson.title.label("lesson_title"),
                OrbitTrack.title.label("track_title"),
                OrbitQuestion.kind,
                OrbitQuestion.prompt,
                OrbitQuestion.payload,
                func.count(OrbitQuestionAttempt.id).label("answers"),
                func.sum(case((OrbitQuestionAttempt.correct.is_(True), 1), else_=0)).label("correct_cnt"),
            )
            .join(OrbitLesson, OrbitLesson.id == OrbitQuestion.lesson_id)
            .join(OrbitTrack, OrbitTrack.id == OrbitLesson.track_id)
            .join(OrbitQuestionAttempt, OrbitQuestionAttempt.question_id == OrbitQuestion.id)
            .where(OrbitQuestion.is_active.is_(True))
            .group_by(
                OrbitQuestion.id,
                OrbitQuestion.lesson_id,
                OrbitLesson.title,
                OrbitTrack.title,
                OrbitQuestion.kind,
                OrbitQuestion.prompt,
                OrbitQuestion.payload,
            )
            .order_by(func.count(OrbitQuestionAttempt.id).desc())
        )
    ).all()

    total_answers = sum(int(r.answers or 0) for r in q_agg_rows)
    total_questions = len(q_agg_rows)

    eligible_opt_qids = [
        str(r.id)
        for r in q_agg_rows
        if int(r.answers or 0) >= ORBIT_QUALITY_MIN_OPT_ANSWERS
        and _choice_option_meta(r.kind, dict(r.payload or {})) is not None
    ]
    picks_by_qid: dict[str, dict[int, int]] = {}
    if eligible_opt_qids:
        pick_rows = (
            await db.execute(
                select(
                    OrbitQuestionAttempt.question_id,
                    OrbitQuestionAttempt.choice_index,
                    func.count(OrbitQuestionAttempt.id).label("cnt"),
                )
                .where(
                    OrbitQuestionAttempt.question_id.in_(eligible_opt_qids),
                    OrbitQuestionAttempt.choice_index.is_not(None),
                )
                .group_by(OrbitQuestionAttempt.question_id, OrbitQuestionAttempt.choice_index)
            )
        ).all()
        for pr in pick_rows:
            picks_by_qid.setdefault(str(pr.question_id), {})[int(pr.choice_index)] = int(pr.cnt)

    flagged: list[dict[str, Any]] = []
    for r in q_agg_rows:
        n = int(r.answers or 0)
        if n < ORBIT_QUALITY_MIN_ANSWERS:
            continue
        ok = int(r.correct_cnt or 0)
        ratio = ok / n
        flags: list[str] = []
        if ratio < ORBIT_QUALITY_TOO_HARD:
            flags.append("too-hard")
        if ratio > ORBIT_QUALITY_TOO_EASY:
            flags.append("too-easy")

        unused_labels: list[str] = []
        payload_dict = dict(r.payload or {})
        meta = _choice_option_meta(r.kind, payload_dict)
        qid_str = str(r.id)
        qid_picks = picks_by_qid.get(qid_str)
        if meta and qid_picks and n >= ORBIT_QUALITY_MIN_OPT_ANSWERS:
            choice_total = sum(qid_picks.values())
            if choice_total >= ORBIT_QUALITY_MIN_OPT_ANSWERS:
                opt_cnt, correct_idx = meta
                for idx in range(opt_cnt):
                    if idx == correct_idx:
                        continue
                    if qid_picks.get(idx, 0) / choice_total < ORBIT_QUALITY_DEAD_OPTION:
                        unused_labels.append(_resolve_choice_label(r.kind, payload_dict, idx))
                if unused_labels:
                    flags.append("unused-option")

        if flags:
            flagged.append({
                "question_id": qid_str,
                "lesson_id": r.lesson_id,
                "lesson_title": r.lesson_title,
                "track_title": r.track_title,
                "kind": r.kind,
                "prompt": r.prompt,
                "answers": n,
                "accuracy_pct": round(100.0 * ratio, 1),
                "flags": flags,
                "unused_options": unused_labels,
            })

    return {
        "total_answers_analyzed": total_answers,
        "total_questions_analyzed": total_questions,
        "min_answers_threshold": ORBIT_QUALITY_MIN_ANSWERS,
        "min_option_answers_threshold": ORBIT_QUALITY_MIN_OPT_ANSWERS,
        "items": flagged,
    }


async def export_orbit_question_quality_csv(db: AsyncSession) -> bytes:
    report = await get_orbit_question_quality(db)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "question_id",
        "lesson_id",
        "lesson_title",
        "track_title",
        "question",
        "answers",
        "accuracy_pct",
        "flags",
        "unused_options",
    ])
    for item in report["items"]:
        writer.writerow([
            _csv_safe(item["question_id"]),
            _csv_safe(item["lesson_id"]),
            _csv_safe(item["lesson_title"]),
            _csv_safe(item["track_title"]),
            _csv_safe(item["prompt"]),
            item["answers"],
            item["accuracy_pct"],
            _csv_safe(" ".join(item["flags"])),
            _csv_safe(" | ".join(item["unused_options"])),
        ])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")
