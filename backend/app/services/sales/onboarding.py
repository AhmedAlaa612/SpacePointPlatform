"""BD Partner onboarding pipeline and partner roster service."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, create_refresh_token, get_password_hash
from app.models.enums import UserRole
from app.models.sales.assignment import SalesAssignment
from app.models.sales.commission import SalesCommission
from app.models.sales.partner import (
    SalesOnboardingItem,
    SalesOnboardingStage,
    SalesOnboardingStageState,
    SalesOnboardingSubmission,
    SalesPartnerProfile,
)
from app.models.user import User
from app.schemas.pagination import build_page, clamp_pagination
from app.schemas.sales import (
    ApplicantDeadlineUpdateIn,
    ApplicantStageSummaryOut,
    ApplicantStepSummaryOut,
    BdPartnerApplyIn,
    OnboardingItemCompleteIn,
    OnboardingItemOut,
    OnboardingStageProgressOut,
    OnboardingStateOut,
    OnboardingSubmissionOut,
    PartnerApplicantOut,
    PartnerProfileRowOut,
    PartnerProfileUpdateIn,
    StageReviewIn,
)
from app.services import storage
from app.services.notification import create_notification
from app.services.contractor_agreements import (
    get_active_agreement,
    issue_contractor_agreement,
)
from app.services.sales.config import (
    ensure_sales_defaults_seeded,
    get_rules,
    get_time_limits,
    hydrate_onboarding_item,
)
from app.services.spine.identity import ensure_user_contact
from app.services.spine.role_history import record_role_diff

SALES_ONBOARDING_BUCKET = "sales-onboarding"
_DONE_STATUSES = {"completed", "passed", "submitted"}


async def apply_for_bd_partner(
    db: AsyncSession, body: BdPartnerApplyIn, current_user: User | None = None
) -> dict[str, Any]:
    """Create or reuse a User with `student` role and initialize onboarding profile."""
    await ensure_sales_defaults_seeded(db)
    tokens_out: dict[str, str] | None = None

    if current_user is None:
        if not body.email or not body.password or not body.full_name:
            raise HTTPException(
                status_code=422, detail="Full name, email, and password are required"
            )
        norm_email = str(body.email).strip().lower()
        existing = (await db.execute(select(User).where(User.email == norm_email))).scalars().first()
        if existing:
            raise HTTPException(
                status_code=409,
                detail="An account with this email already exists. Please log in to continue onboarding.",
            )
        user = User(
            full_name=body.full_name.strip(),
            email=norm_email,
            password_hash=get_password_hash(body.password),
            roles=[UserRole.bd_applicant],
            status="active",
            phone=body.phone,
            country=body.country,
        )
        db.add(user)
        await db.flush()
        await ensure_user_contact(db, user, source="bd_partner_apply")
        role_strs = [r.value if hasattr(r, "value") else str(r) for r in user.roles]
        tokens_out = {
            "access_token": create_access_token(str(user.id), role_strs),
            "refresh_token": create_refresh_token(str(user.id), role_strs),
            "token_type": "bearer",
        }
    else:
        user = current_user
        if (
            UserRole.bd_applicant not in (user.roles or [])
            and UserRole.bd_partner not in (user.roles or [])
        ):
            user.roles = list(user.roles or []) + [UserRole.bd_applicant]

    profile = await db.get(SalesPartnerProfile, user.id)
    if profile is None:
        now = datetime.now(timezone.utc)
        tl = await get_time_limits(db)
        profile = SalesPartnerProfile(
            user_id=user.id,
            onboarding_status="in_progress",
            partner_status="active",
            country=body.country or user.country,
            bio_notes=body.bio_notes,
            onboarding_started_at=now,
            onboarding_deadline=now + timedelta(days=tl.onboarding_deadline_days),
        )
        db.add(profile)
    else:
        if body.country:
            profile.country = body.country
        if body.bio_notes:
            profile.bio_notes = body.bio_notes
        if profile.onboarding_started_at is None:
            now = datetime.now(timezone.utc)
            tl = await get_time_limits(db)
            profile.onboarding_started_at = now
            if profile.onboarding_deadline is None:
                profile.onboarding_deadline = now + timedelta(days=tl.onboarding_deadline_days)

    await db.commit()
    state = await get_my_onboarding(db, user)
    return {"onboarding": state.model_dump(), "tokens": tokens_out}


async def get_my_onboarding(db: AsyncSession, user: User) -> OnboardingStateOut:
    await ensure_sales_defaults_seeded(db)
    tl = await get_time_limits(db)
    profile = await db.get(SalesPartnerProfile, user.id)
    if profile is None:
        is_already_partner = UserRole.bd_partner in (user.roles or [])
        now = datetime.now(timezone.utc)
        profile = SalesPartnerProfile(
            user_id=user.id,
            onboarding_status="approved" if is_already_partner else "in_progress",
            partner_status="active",
            country=user.country,
            onboarding_started_at=None if is_already_partner else now,
            onboarding_deadline=(
                None
                if is_already_partner
                else now + timedelta(days=tl.onboarding_deadline_days)
            ),
        )
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    elif profile.onboarding_status == "in_progress" and profile.onboarding_started_at is None:
        now = datetime.now(timezone.utc)
        profile.onboarding_started_at = now
        if profile.onboarding_deadline is None:
            profile.onboarding_deadline = now + timedelta(days=tl.onboarding_deadline_days)
        await db.commit()
        await db.refresh(profile)

    stages_rows = (
        (
            await db.execute(
                select(SalesOnboardingStage)
                .where(SalesOnboardingStage.is_active == True)  # noqa: E712
                .order_by(SalesOnboardingStage.sort_order.asc())
            )
        )
        .scalars()
        .all()
    )
    items = (
        (
            await db.execute(
                select(SalesOnboardingItem)
                .where(SalesOnboardingItem.is_active == True)  # noqa: E712
                .order_by(SalesOnboardingItem.sort_order.asc())
            )
        )
        .scalars()
        .all()
    )
    subs = (
        (
            await db.execute(
                select(SalesOnboardingSubmission).where(
                    SalesOnboardingSubmission.user_id == user.id
                )
            )
        )
        .scalars()
        .all()
    )
    stage_states = (
        (
            await db.execute(
                select(SalesOnboardingStageState).where(
                    SalesOnboardingStageState.user_id == user.id
                )
            )
        )
        .scalars()
        .all()
    )
    stage_state_map = {st.stage_id: st for st in stage_states}

    sub_map: dict[str, OnboardingSubmissionOut] = {}
    for s in subs:
        resp = dict(s.response or {})
        signed_url: str | None = None
        if resp.get("bucket") and resp.get("file_path"):
            try:
                signed_url = await storage.get_signed_url(
                    resp["bucket"], resp["file_path"], expires_in=3600
                )
            except Exception:
                signed_url = None
        sub_map[str(s.item_id)] = OnboardingSubmissionOut(
            item_id=s.item_id,
            status=s.status,
            score_pct=s.score_pct,
            response=resp,
            signed_upload_url=signed_url,
            updated_at=s.updated_at,
        )

    hydrated_by_stage: dict[uuid.UUID, list[OnboardingItemOut]] = {}
    for it in items:
        hid = await hydrate_onboarding_item(it, strip_quiz=True)
        if it.stage_id:
            hydrated_by_stage.setdefault(it.stage_id, []).append(hid)

    stages_out: list[OnboardingStageProgressOut] = []
    ordered_items_out: list[OnboardingItemOut] = []
    prev_cleared = True
    for st in stages_rows:
        st_items = hydrated_by_stage.get(st.id, [])
        ordered_items_out.extend(st_items)
        req_st_items = [i for i in st_items if i.is_required]
        done_req = sum(
            1
            for i in req_st_items
            if (sub_map.get(str(i.id)) and sub_map[str(i.id)].status in _DONE_STATUSES)
        )
        st_state = stage_state_map.get(st.id)
        if profile.onboarding_status == "approved":
            st_status = "approved" if st.requires_approval else "completed"
            prev_cleared = True
        elif not prev_cleared:
            st_status = "locked"
            prev_cleared = False
        elif st.requires_approval:
            raw_st = st_state.status if st_state else "in_progress"
            st_status = raw_st
            prev_cleared = raw_st == "approved"
        else:
            all_done = done_req >= len(req_st_items)
            st_status = "completed" if all_done else "in_progress"
            prev_cleared = all_done

        stages_out.append(
            OnboardingStageProgressOut(
                stage_id=st.id,
                sort_order=st.sort_order,
                title=st.title,
                description=st.description,
                requires_approval=bool(st.requires_approval),
                deadline_days=st.deadline_days,
                status=st_status,
                completed_required=done_req,
                total_required=len(req_st_items),
                submitted_at=st_state.submitted_at if st_state else None,
                reviewed_at=st_state.reviewed_at if st_state else None,
                reviewer_notes=st_state.reviewer_notes if st_state else None,
                items=st_items,
            )
        )

    req_items = [i for i in items if i.is_required]
    completed_req = sum(
        1
        for i in req_items
        if (sub_map.get(str(i.id)) and sub_map[str(i.id)].status in _DONE_STATUSES)
    )

    return OnboardingStateOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        onboarding_status=profile.onboarding_status,
        partner_status=profile.partner_status,
        country=profile.country,
        bio_notes=profile.bio_notes,
        admin_notes=profile.admin_notes,
        onboarding_started_at=profile.onboarding_started_at,
        onboarding_deadline=profile.onboarding_deadline,
        onboarding_extension_used=bool(profile.onboarding_extension_used),
        onboarding_submitted_at=profile.onboarding_submitted_at,
        onboarding_extension_days=tl.onboarding_extension_days,
        stages=stages_out,
        items=ordered_items_out,
        submissions=sub_map,
        completed_required=completed_req,
        total_required=len(req_items),
    )


async def complete_onboarding_item(
    db: AsyncSession,
    user: User,
    item_id: uuid.UUID,
    body: OnboardingItemCompleteIn,
    *,
    file_bytes: bytes | None = None,
    filename: str | None = None,
    content_type: str | None = None,
) -> OnboardingSubmissionOut:
    item = await db.get(SalesOnboardingItem, item_id)
    if not item or not item.is_active:
        raise HTTPException(status_code=404, detail="Onboarding step not found")

    profile = await db.get(SalesPartnerProfile, user.id)
    if profile and profile.onboarding_status == "approved":
        raise HTTPException(status_code=400, detail="Onboarding already approved")

    # Enforce stage-level unlocking (earlier stages must be completed / approved)
    state = await get_my_onboarding(db, user)
    item_stage = next(
        (st for st in state.stages if any(i.id == item.id for i in st.items)),
        None,
    )
    if item_stage and item_stage.status == "locked":
        raise HTTPException(
            status_code=400,
            detail="Complete and get approval for previous stages first",
        )
    if item_stage and item_stage.status == "pending_approval":
        raise HTTPException(
            status_code=400,
            detail="This stage is currently pending approval",
        )

    status_val = "completed"
    score_pct: int | None = None
    response_data: dict[str, Any] = {}

    if item.item_type == "quiz":
        questions = (item.config or {}).get("questions") or []
        pass_score = int((item.config or {}).get("pass_score") or 70)
        answers = body.answers or {}
        question_results: list[dict[str, Any]] = []
        if questions:
            correct_count = 0
            for q in questions:
                if not isinstance(q, dict):
                    continue
                qid = str(q.get("id"))
                expected = q.get("correct")
                selected = answers.get(qid)
                is_ok = selected is not None and selected == expected
                if is_ok:
                    correct_count += 1
                question_results.append(
                    {
                        "id": qid,
                        "selected": selected,
                        "correct_index": expected,
                        "is_correct": is_ok,
                        "explanation": q.get("explanation"),
                    }
                )
            score_pct = round((correct_count / len(questions)) * 100)
        else:
            score_pct = 100
        status_val = "passed" if score_pct >= pass_score else "failed"
        response_data = {
            "answers": answers,
            "question_results": question_results,
        }
    elif item.item_type == "upload":
        url_val = (body.url or "").strip()
        file_path: str | None = None
        bucket: str | None = None
        if file_bytes and filename:
            safe_name = filename.replace("/", "_").replace("\\", "_")
            file_path = f"{user.id}/{item.id}/{safe_name}"
            bucket = SALES_ONBOARDING_BUCKET
            await storage.upload_to_path(
                bucket, file_path, file_bytes, content_type or "application/octet-stream"
            )
        if not url_val and not file_path:
            raise HTTPException(status_code=422, detail="Provide a link or file upload")
        status_val = "submitted"
        response_data = {
            "url": url_val or None,
            "notes": (body.notes or "").strip() or None,
            "bucket": bucket,
            "file_path": file_path,
            "filename": filename,
        }
    else:
        response_data = {"acknowledged_at": datetime.now(timezone.utc).isoformat()}

    stmt = (
        pg_insert(SalesOnboardingSubmission)
        .values(
            id=uuid.uuid4(),
            user_id=user.id,
            item_id=item.id,
            status=status_val,
            score_pct=score_pct,
            response=response_data,
        )
        .on_conflict_do_update(
            constraint="uq_sales_onboarding_submission_user_item",
            set_={
                "status": status_val,
                "score_pct": score_pct,
                "response": response_data,
                "updated_at": datetime.now(timezone.utc),
            },
        )
        .returning(SalesOnboardingSubmission)
    )
    sub = (await db.execute(stmt)).scalars().first()
    await db.commit()

    # Auto-transition stage / onboarding when all required items in this stage are done
    if status_val in _DONE_STATUSES and item_stage:
        req_items = [i for i in item_stage.items if i.is_required]
        done_req = sum(
            1
            for i in req_items
            if (
                i.id == item.id
                or (
                    state.submissions.get(str(i.id))
                    and state.submissions[str(i.id)].status in _DONE_STATUSES
                )
            )
        )
        if done_req >= len(req_items):
            now = datetime.now(timezone.utc)
            next_stage = (
                await db.execute(
                    select(SalesOnboardingStage)
                    .where(
                        SalesOnboardingStage.is_active == True,  # noqa: E712
                        SalesOnboardingStage.sort_order > item_stage.sort_order,
                    )
                    .order_by(SalesOnboardingStage.sort_order.asc())
                    .limit(1)
                )
            ).scalars().first()

            if item_stage.requires_approval:
                await db.execute(
                    pg_insert(SalesOnboardingStageState)
                    .values(
                        id=uuid.uuid4(),
                        user_id=user.id,
                        stage_id=item_stage.stage_id,
                        status="pending_approval",
                        submitted_at=now,
                    )
                    .on_conflict_do_update(
                        constraint="uq_sales_onboarding_stage_state_user_stage",
                        set_={
                            "status": "pending_approval",
                            "submitted_at": now,
                            "updated_at": now,
                        },
                    )
                )
                if not next_stage and profile:
                    profile.onboarding_status = "under_review"
                    profile.submitted_at = now
                await db.commit()
            elif next_stage:
                if next_stage.deadline_days and profile:
                    profile.onboarding_deadline = now + timedelta(days=next_stage.deadline_days)
                    profile.onboarding_extension_used = False
                    await db.commit()
            elif profile:
                await _finalize_partner_approval(db, user, profile, reviewer_id=None)
                await db.commit()

    signed_url: str | None = None
    if response_data.get("bucket") and response_data.get("file_path"):
        try:
            signed_url = await storage.get_signed_url(
                response_data["bucket"], response_data["file_path"], expires_in=3600
            )
        except Exception:
            signed_url = None

    return OnboardingSubmissionOut(
        item_id=sub.item_id,
        status=sub.status,
        score_pct=sub.score_pct,
        response=dict(sub.response or {}),
        signed_upload_url=signed_url,
        updated_at=sub.updated_at,
    )


async def submit_onboarding_stage(
    db: AsyncSession, user: User, stage_id: uuid.UUID
) -> OnboardingStateOut:
    state = await get_my_onboarding(db, user)
    if state.onboarding_status == "approved":
        raise HTTPException(status_code=400, detail="Onboarding already approved")
    target = next((s for s in state.stages if s.stage_id == stage_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Onboarding stage not found")
    if target.status == "locked":
        raise HTTPException(status_code=400, detail="Complete previous stages first")
    if target.completed_required < target.total_required:
        raise HTTPException(
            status_code=400,
            detail=f"Complete all required items in this stage ({target.completed_required}/{target.total_required})",
        )
    now = datetime.now(timezone.utc)
    if target.requires_approval:
        stmt = (
            pg_insert(SalesOnboardingStageState)
            .values(
                id=uuid.uuid4(),
                user_id=user.id,
                stage_id=stage_id,
                status="pending_approval",
                submitted_at=now,
            )
            .on_conflict_do_update(
                constraint="uq_sales_onboarding_stage_state_user_stage",
                set_={
                    "status": "pending_approval",
                    "submitted_at": now,
                    "updated_at": now,
                },
            )
        )
        await db.execute(stmt)
        admins = (
            (
                await db.execute(
                    select(User.id).where(
                        User.status == "active",
                        User.roles.overlap([UserRole.admin, UserRole.operations]),
                    )
                )
            )
            .scalars()
            .all()
        )
        for admin_id in admins:
            await create_notification(
                db,
                user_id=admin_id,
                title="BD Onboarding Stage Ready for Approval",
                body=f"{user.full_name} submitted '{target.title}' for stage approval.",
                type="sales_onboarding_stage_submitted",
                link="/bd/partners",
            )
        await db.commit()
    return await get_my_onboarding(db, user)


async def submit_onboarding(db: AsyncSession, user: User) -> OnboardingStateOut:
    state = await get_my_onboarding(db, user)
    if state.onboarding_status == "approved":
        raise HTTPException(status_code=400, detail="Onboarding already approved")
    if state.completed_required < state.total_required:
        raise HTTPException(
            status_code=400,
            detail=f"Complete all required onboarding steps ({state.completed_required}/{state.total_required})",
        )
    for st in state.stages[:-1]:
        if st.requires_approval and st.status != "approved":
            raise HTTPException(
                status_code=400,
                detail=f"Stage '{st.title}' must be approved before final submission",
            )

    now = datetime.now(timezone.utc)
    if state.stages:
        last_st = state.stages[-1]
        if last_st.requires_approval and last_st.status not in ("pending_approval", "approved"):
            await db.execute(
                pg_insert(SalesOnboardingStageState)
                .values(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    stage_id=last_st.stage_id,
                    status="pending_approval",
                    submitted_at=now,
                )
                .on_conflict_do_update(
                    constraint="uq_sales_onboarding_stage_state_user_stage",
                    set_={
                        "status": "pending_approval",
                        "submitted_at": now,
                        "updated_at": now,
                    },
                )
            )

    profile = await db.get(SalesPartnerProfile, user.id)
    assert profile is not None
    profile.onboarding_status = "under_review"
    profile.onboarding_submitted_at = now

    admins = (
        (
            await db.execute(
                select(User.id).where(
                    User.status == "active",
                    User.roles.overlap([UserRole.admin, UserRole.operations]),
                )
            )
        )
        .scalars()
        .all()
    )
    for admin_id in admins:
        await create_notification(
            db,
            user_id=admin_id,
            title="New BD Partner Onboarding Submission",
            body=f"{user.full_name} submitted BD Partner onboarding for review.",
            type="sales_onboarding_submitted",
            link="/bd/partners",
        )
    await db.commit()
    return await get_my_onboarding(db, user)


async def request_onboarding_extension(db: AsyncSession, user: User) -> OnboardingStateOut:
    profile = await db.get(SalesPartnerProfile, user.id)
    if not profile:
        raise HTTPException(status_code=404, detail="Onboarding profile not found")
    if profile.onboarding_status != "in_progress":
        raise HTTPException(status_code=400, detail="Extension is only available while in progress")
    if not profile.onboarding_deadline:
        raise HTTPException(status_code=400, detail="No active onboarding deadline")
    if profile.onboarding_extension_used:
        raise HTTPException(status_code=400, detail="Extension has already been used")

    tl = await get_time_limits(db)
    now = datetime.now(timezone.utc)
    if profile.onboarding_deadline - now > timedelta(hours=24):
        raise HTTPException(
            status_code=400,
            detail="Self-service extension is available within 24 hours of deadline or once expired",
        )

    base = max(now, profile.onboarding_deadline)
    profile.onboarding_deadline = base + timedelta(days=tl.onboarding_extension_days)
    profile.onboarding_extension_used = True
    await db.commit()
    return await get_my_onboarding(db, user)


async def _build_applicant_rows(
    db: AsyncSession,
    rows: list[tuple[SalesPartnerProfile, User]],
) -> list[PartnerApplicantOut]:
    all_stages = (
        (
            await db.execute(
                select(SalesOnboardingStage)
                .where(SalesOnboardingStage.is_active == True)  # noqa: E712
                .order_by(SalesOnboardingStage.sort_order.asc())
            )
        )
        .scalars()
        .all()
    )
    all_items = (
        (
            await db.execute(
                select(SalesOnboardingItem)
                .where(SalesOnboardingItem.is_active == True)  # noqa: E712
                .order_by(SalesOnboardingItem.sort_order.asc())
            )
        )
        .scalars()
        .all()
    )
    req_items = [i for i in all_items if i.is_required]
    req_ids = {i.id for i in req_items}

    items_by_stage: dict[uuid.UUID, list[SalesOnboardingItem]] = {}
    for it in all_items:
        if it.stage_id:
            items_by_stage.setdefault(it.stage_id, []).append(it)

    user_ids = [p.user_id for p, _ in rows]
    subs_by_user: dict[uuid.UUID, dict[uuid.UUID, SalesOnboardingSubmission]] = {
        uid: {} for uid in user_ids
    }
    stage_states_by_user: dict[uuid.UUID, dict[uuid.UUID, SalesOnboardingStageState]] = {
        uid: {} for uid in user_ids
    }
    if user_ids:
        subs = (
            (
                await db.execute(
                    select(SalesOnboardingSubmission).where(
                        SalesOnboardingSubmission.user_id.in_(user_ids)
                    )
                )
            )
            .scalars()
            .all()
        )
        for s in subs:
            subs_by_user.setdefault(s.user_id, {})[s.item_id] = s

        st_states = (
            (
                await db.execute(
                    select(SalesOnboardingStageState).where(
                        SalesOnboardingStageState.user_id.in_(user_ids)
                    )
                )
            )
            .scalars()
            .all()
        )
        for ss in st_states:
            stage_states_by_user.setdefault(ss.user_id, {})[ss.stage_id] = ss

    out: list[PartnerApplicantOut] = []
    for profile, user in rows:
        sub_map = subs_by_user.get(profile.user_id, {})
        ss_map = stage_states_by_user.get(profile.user_id, {})
        completed_count = sum(
            1
            for iid in req_ids
            if iid in sub_map and sub_map[iid].status in _DONE_STATUSES
        )
        quiz_score: int | None = None
        upload_summary: str | None = None
        upload_signed_url: str | None = None
        step_statuses: list[ApplicantStepSummaryOut] = []
        stage_statuses: list[ApplicantStageSummaryOut] = []
        current_step_title: str | None = None

        prev_cleared = True
        for st in all_stages:
            st_items = items_by_stage.get(st.id, [])
            st_steps: list[ApplicantStepSummaryOut] = []
            st_req_total = 0
            st_req_done = 0

            for it in st_items:
                s = sub_map.get(it.id)
                resp = dict(s.response or {}) if s else {}
                step_st = s.status if s else "pending"
                if it.is_required:
                    st_req_total += 1
                    if step_st in _DONE_STATUSES:
                        st_req_done += 1

                step_signed_url: str | None = None
                if resp.get("bucket") and resp.get("file_path"):
                    try:
                        step_signed_url = await storage.get_signed_url(
                            resp["bucket"], resp["file_path"], expires_in=3600
                        )
                    except Exception:
                        step_signed_url = None

                if s and it.item_type == "quiz" and s.score_pct is not None:
                    quiz_score = s.score_pct
                if s and it.item_type == "upload":
                    upload_summary = resp.get("url") or resp.get("filename") or "Submitted"
                    upload_signed_url = step_signed_url

                summary_row = ApplicantStepSummaryOut(
                    item_id=it.id,
                    stage_id=it.stage_id,
                    sort_order=it.sort_order,
                    item_type=it.item_type,
                    title=it.title,
                    is_required=it.is_required,
                    status=step_st,
                    score_pct=s.score_pct if s else None,
                    response=resp,
                    signed_upload_url=step_signed_url,
                    updated_at=s.updated_at if s else None,
                )
                step_statuses.append(summary_row)
                st_steps.append(summary_row)

            st_state = ss_map.get(st.id)
            if profile.onboarding_status == "approved":
                stage_st = "approved" if st.requires_approval else "completed"
                prev_cleared = True
            elif not prev_cleared:
                stage_st = "locked"
                prev_cleared = False
            elif st.requires_approval:
                raw_st = st_state.status if st_state else "in_progress"
                stage_st = raw_st
                prev_cleared = raw_st == "approved"
            else:
                all_done = st_req_done >= st_req_total
                stage_st = "completed" if all_done else "in_progress"
                prev_cleared = all_done

            if current_step_title is None and stage_st in (
                "in_progress",
                "pending_approval",
                "revision_requested",
            ):
                suffix = (
                    " (Pending Approval)"
                    if stage_st == "pending_approval"
                    else " (Revision Requested)"
                    if stage_st == "revision_requested"
                    else ""
                )
                current_step_title = f"{st.title}{suffix}"

            stage_statuses.append(
                ApplicantStageSummaryOut(
                    stage_id=st.id,
                    sort_order=st.sort_order,
                    title=st.title,
                    requires_approval=bool(st.requires_approval),
                    deadline_days=st.deadline_days,
                    status=stage_st,
                    completed_count=st_req_done,
                    total_required=st_req_total,
                    submitted_at=st_state.submitted_at if st_state else None,
                    reviewed_at=st_state.reviewed_at if st_state else None,
                    reviewer_notes=st_state.reviewer_notes if st_state else None,
                    steps=st_steps,
                )
            )

        if current_step_title is None:
            current_step_title = (
                "Approved"
                if profile.onboarding_status == "approved"
                else "Submitted for review"
                if profile.onboarding_status == "under_review"
                else "Ready to submit"
            )

        out.append(
            PartnerApplicantOut(
                user_id=user.id,
                full_name=user.full_name,
                email=user.email,
                phone=user.phone,
                country=profile.country,
                onboarding_status=profile.onboarding_status,
                bio_notes=profile.bio_notes,
                admin_notes=profile.admin_notes,
                onboarding_started_at=profile.onboarding_started_at,
                onboarding_deadline=profile.onboarding_deadline,
                onboarding_extension_used=bool(profile.onboarding_extension_used),
                onboarding_submitted_at=profile.onboarding_submitted_at,
                submitted_at=profile.onboarding_submitted_at or profile.updated_at,
                completed_count=completed_count,
                total_required=len(req_ids),
                current_step_title=current_step_title,
                quiz_score_pct=quiz_score,
                upload_summary=upload_summary,
                upload_signed_url=upload_signed_url,
                stage_statuses=stage_statuses,
                step_statuses=step_statuses,
            )
        )
    return out


async def list_applicants_queue(
    db: AsyncSession, *, status_filter: str | None = None
) -> list[PartnerApplicantOut]:
    await ensure_sales_defaults_seeded(db)
    q = (
        select(SalesPartnerProfile, User)
        .join(User, User.id == SalesPartnerProfile.user_id)
        .order_by(SalesPartnerProfile.updated_at.desc())
    )
    if status_filter == "all":
        pass
    elif status_filter == "expired":
        now = datetime.now(timezone.utc)
        q = q.where(
            SalesPartnerProfile.onboarding_status == "in_progress",
            SalesPartnerProfile.onboarding_deadline.isnot(None),
            SalesPartnerProfile.onboarding_deadline < now,
        )
    elif status_filter:
        q = q.where(SalesPartnerProfile.onboarding_status == status_filter)
    else:
        q = q.where(
            SalesPartnerProfile.onboarding_status.in_(["under_review", "in_progress", "rejected"])
        )
    rows = (await db.execute(q)).all()
    return await _build_applicant_rows(db, rows)


async def get_applicant_detail(
    db: AsyncSession, target_user_id: uuid.UUID
) -> PartnerApplicantOut:
    await ensure_sales_defaults_seeded(db)
    row = (
        await db.execute(
            select(SalesPartnerProfile, User)
            .join(User, User.id == SalesPartnerProfile.user_id)
            .where(SalesPartnerProfile.user_id == target_user_id)
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Applicant profile not found")
    return (await _build_applicant_rows(db, [row]))[0]


async def update_applicant_deadline(
    db: AsyncSession, target_user_id: uuid.UUID, body: ApplicantDeadlineUpdateIn
) -> PartnerApplicantOut:
    profile = await db.get(SalesPartnerProfile, target_user_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Applicant profile not found")
    now = datetime.now(timezone.utc)
    if body.clear_deadline:
        profile.onboarding_deadline = None
        profile.onboarding_extension_used = False
    elif body.extend_days is not None:
        base = max(now, profile.onboarding_deadline) if profile.onboarding_deadline else now
        profile.onboarding_deadline = base + timedelta(days=body.extend_days)
        profile.onboarding_extension_used = False
    elif body.onboarding_deadline is not None:
        profile.onboarding_deadline = body.onboarding_deadline
        profile.onboarding_extension_used = False

    if profile.onboarding_started_at is None:
        profile.onboarding_started_at = now

    await create_notification(
        db,
        user_id=target_user_id,
        title="BD Onboarding Time Limit Updated",
        body="Your BD Partner onboarding deadline has been updated.",
        type="sales_onboarding_deadline",
        link="/partners/onboarding",
    )
    await db.commit()
    return await get_applicant_detail(db, target_user_id)


async def review_applicant_stage(
    db: AsyncSession,
    reviewer: User,
    target_user_id: uuid.UUID,
    stage_id: uuid.UUID,
    body: StageReviewIn,
) -> PartnerApplicantOut:
    profile = await db.get(SalesPartnerProfile, target_user_id)
    stage = await db.get(SalesOnboardingStage, stage_id)
    if not profile or not stage:
        raise HTTPException(status_code=404, detail="Applicant or onboarding stage not found")

    now = datetime.now(timezone.utc)
    await db.execute(
        pg_insert(SalesOnboardingStageState)
        .values(
            id=uuid.uuid4(),
            user_id=target_user_id,
            stage_id=stage_id,
            status=body.decision,
            reviewed_by=reviewer.id,
            reviewed_at=now,
            reviewer_notes=body.reviewer_notes,
        )
        .on_conflict_do_update(
            constraint="uq_sales_onboarding_stage_state_user_stage",
            set_={
                "status": body.decision,
                "reviewed_by": reviewer.id,
                "reviewed_at": now,
                "reviewer_notes": body.reviewer_notes,
                "updated_at": now,
            },
        )
    )

    if body.decision == "approved":
        next_stage = (
            await db.execute(
                select(SalesOnboardingStage)
                .where(
                    SalesOnboardingStage.is_active == True,  # noqa: E712
                    SalesOnboardingStage.sort_order > stage.sort_order,
                )
                .order_by(SalesOnboardingStage.sort_order.asc())
                .limit(1)
            )
        ).scalars().first()
        if next_stage:
            if next_stage.deadline_days:
                profile.onboarding_deadline = now + timedelta(days=next_stage.deadline_days)
                profile.onboarding_extension_used = False
            await create_notification(
                db,
                user_id=target_user_id,
                title=f"Stage Approved: {stage.title}",
                body="Your onboarding stage was approved. You can now continue to the next stage.",
                type="sales_onboarding_stage_approved",
                link="/partners/onboarding",
            )
        else:
            target_user = await db.get(User, target_user_id)
            if target_user:
                await _finalize_partner_approval(
                    db, target_user, profile, reviewer_id=reviewer.id
                )
    else:
        if body.reset_deadline_days:
            profile.onboarding_deadline = now + timedelta(days=body.reset_deadline_days)
            profile.onboarding_extension_used = False
        if profile.onboarding_status == "under_review":
            profile.onboarding_status = "in_progress"
        await create_notification(
            db,
            user_id=target_user_id,
            title=f"Updates Requested: {stage.title}",
            body=body.reviewer_notes or "Please review feedback and update your stage submission.",
            type="sales_onboarding_stage_revision",
            link="/partners/onboarding",
        )

    await db.commit()
    return await get_applicant_detail(db, target_user_id)


async def _finalize_partner_approval(
    db: AsyncSession,
    user: User,
    profile: SalesPartnerProfile,
    reviewer_id: uuid.UUID | None,
    admin_notes: str | None = None,
) -> None:
    now = datetime.now(timezone.utc)
    old_roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    profile.onboarding_status = "approved"
    profile.partner_status = "active"
    profile.reviewed_by = reviewer_id
    profile.reviewed_at = now
    if admin_notes is not None:
        profile.admin_notes = admin_notes

    pending_states = (
        await db.execute(
            select(SalesOnboardingStageState).where(
                SalesOnboardingStageState.user_id == user.id,
                SalesOnboardingStageState.status == "pending_approval",
            )
        )
    ).scalars().all()
    for st_state in pending_states:
        st_state.status = "approved"
        st_state.reviewed_by = reviewer_id
        st_state.reviewed_at = now

    roles = [r for r in (user.roles or []) if r != UserRole.bd_applicant]
    if UserRole.bd_partner not in roles:
        roles.append(UserRole.bd_partner)
    user.roles = roles
    new_roles = [r.value if hasattr(r, "value") else str(r) for r in (user.roles or [])]
    contact = await ensure_user_contact(db, user, source="bd_partner_approved")
    await record_role_diff(
        db,
        contact.id,
        old_roles,
        new_roles,
        source="bd_partner_approval",
        changed_by_user_id=reviewer_id,
    )
    existing_ag = await get_active_agreement(db, user.id)
    schedules = ["A", "B"] if (existing_ag and "B" in (existing_ag.schedules or [])) else ["A"]
    await issue_contractor_agreement(
        db,
        user,
        schedules,
        issued_by_user_id=reviewer_id,
        notify=False,
    )
    await create_notification(
        db,
        user_id=user.id,
        title="BD Partner Application Approved",
        body="Your Business Development Partner role is now active. Review and sign your Independent Contractor Agreement in My Documents to submit or claim leads.",
        type="sales_onboarding_approved",
        link="/partners/documents",
    )


async def review_applicant(
    db: AsyncSession,
    reviewer: User,
    target_user_id: uuid.UUID,
    decision: str,
    admin_notes: str | None = None,
    *,
    reset_deadline_days: int | None = None,
) -> PartnerApplicantOut:
    profile = await db.get(SalesPartnerProfile, target_user_id)
    user = await db.get(User, target_user_id)
    if not profile or not user:
        raise HTTPException(status_code=404, detail="Applicant profile not found")

    if decision == "approved":
        await _finalize_partner_approval(
            db, user, profile, reviewer_id=reviewer.id, admin_notes=admin_notes
        )
    elif decision == "in_progress":
        profile.onboarding_status = decision
        profile.reviewed_by = reviewer.id
        profile.reviewed_at = datetime.now(timezone.utc)
        if admin_notes is not None:
            profile.admin_notes = admin_notes
        now = datetime.now(timezone.utc)
        if reset_deadline_days:
            profile.onboarding_deadline = now + timedelta(days=reset_deadline_days)
            profile.onboarding_extension_used = False
        await create_notification(
            db,
            user_id=user.id,
            title="BD Partner Onboarding Updates Requested",
            body=admin_notes or "Please review feedback and update your BD Partner onboarding steps.",
            type="sales_onboarding_reopened",
            link="/partners/onboarding",
        )
    else:
        profile.onboarding_status = "rejected"
        profile.reviewed_by = reviewer.id
        profile.reviewed_at = datetime.now(timezone.utc)
        if admin_notes is not None:
            profile.admin_notes = admin_notes
        await create_notification(
            db,
            user_id=user.id,
            title="BD Partner Application Update",
            body="Your BD Partner application was not approved.",
            type="sales_onboarding_rejected",
            link="/partners/onboarding",
        )

    await db.commit()
    return await get_applicant_detail(db, target_user_id)


async def list_partners_paged(
    db: AsyncSession,
    *,
    q: str | None = None,
    status_filter: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    rules = await get_rules(db)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)

    base_filter = [User.roles.any(UserRole.bd_partner)]
    if q:
        like_q = f"%{q.strip()}%"
        base_filter.append(User.full_name.ilike(like_q) | User.email.ilike(like_q))
    if status_filter:
        base_filter.append(SalesPartnerProfile.partner_status == status_filter)

    total = (
        await db.execute(
            select(func.count(User.id))
            .outerjoin(SalesPartnerProfile, SalesPartnerProfile.user_id == User.id)
            .where(*base_filter)
        )
    ).scalar() or 0

    rows = (
        await db.execute(
            select(User, SalesPartnerProfile)
            .outerjoin(SalesPartnerProfile, SalesPartnerProfile.user_id == User.id)
            .where(*base_filter)
            .order_by(User.full_name.asc())
            .offset(offset)
            .limit(safe_size)
        )
    ).all()

    user_ids = [u.id for u, _ in rows]
    active_counts: dict[uuid.UUID, int] = {}
    won_counts: dict[uuid.UUID, int] = {}
    comm_totals: dict[uuid.UUID, float] = {}

    if user_ids:
        active_expr = SalesAssignment.status == "ongoing"
        asg_stats = (
            await db.execute(
                select(
                    SalesAssignment.partner_user_id,
                    func.count(case((active_expr, 1))).label("active_cnt"),
                    func.count(case((SalesAssignment.close_outcome == "won", 1))).label("won_cnt"),
                )
                .where(SalesAssignment.partner_user_id.in_(user_ids))
                .group_by(SalesAssignment.partner_user_id)
            )
        ).all()
        for pid, active_cnt, won_cnt in asg_stats:
            active_counts[pid] = int(active_cnt or 0)
            won_counts[pid] = int(won_cnt or 0)

        comm_stats = (
            await db.execute(
                select(
                    SalesCommission.partner_user_id,
                    func.coalesce(func.sum(SalesCommission.commission_aed), 0),
                )
                .where(
                    SalesCommission.partner_user_id.in_(user_ids),
                    SalesCommission.status != "voided",
                )
                .group_by(SalesCommission.partner_user_id)
            )
        ).all()
        for pid, total_aed in comm_stats:
            comm_totals[pid] = float(total_aed or 0)

    items = []
    for u, prof in rows:
        cap_override = prof.active_cap_override if prof else None
        effective_cap = cap_override if cap_override is not None else rules.default_active_cap
        items.append(
            PartnerProfileRowOut(
                user_id=u.id,
                full_name=u.full_name,
                email=u.email,
                country=(prof.country if prof else None) or u.country,
                partner_status=prof.partner_status if prof else "active",
                onboarding_status=prof.onboarding_status if prof else "approved",
                active_assignments=active_counts.get(u.id, 0),
                effective_cap=effective_cap,
                active_cap_override=cap_override,
                agreement_signed=bool(prof and prof.agreement_signed_at),
                agreement_signed_at=prof.agreement_signed_at if prof else None,
                won_count=won_counts.get(u.id, 0),
                collected_commissions_aed=comm_totals.get(u.id, 0.0),
            )
        )
    return build_page(items, total=int(total), page=safe_page, page_size=safe_size)


async def update_partner_profile(
    db: AsyncSession, user_id: uuid.UUID, body: PartnerProfileUpdateIn
) -> PartnerProfileRowOut:
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Partner not found")
    prof = await db.get(SalesPartnerProfile, user_id)
    if prof is None:
        prof = SalesPartnerProfile(
            user_id=user_id, onboarding_status="approved", partner_status="active"
        )
        db.add(prof)

    if body.partner_status is not None:
        prof.partner_status = body.partner_status
    if body.clear_cap_override:
        prof.active_cap_override = None
    elif body.active_cap_override is not None:
        prof.active_cap_override = body.active_cap_override
    if body.agreement_signed is True and prof.agreement_signed_at is None:
        prof.agreement_signed_at = datetime.now(timezone.utc)
    elif body.agreement_signed is False:
        prof.agreement_signed_at = None
    if body.admin_notes is not None:
        prof.admin_notes = body.admin_notes

    await db.commit()
    res = await list_partners_paged(db, q=user.email, page=1, page_size=20)
    for item in res["items"]:
        if item.user_id == user_id:
            return item
    raise HTTPException(status_code=404, detail="Partner not found after update")
