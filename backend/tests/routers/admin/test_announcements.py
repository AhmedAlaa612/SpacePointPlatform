"""Tests for Admin Email Announcements & 1:1 Live Email Designer."""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select

from app.core.security import create_access_token, get_password_hash
from app.models.announcement import Announcement, AnnouncementRecipient
from app.models.lms.program import LmsProgram, LmsProgramAssignment
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User
from app.services import email as email_service
from app.services.announcements import process_announcement_dispatch


async def _ensure_tables(db):
    conn = await db.connection()
    await conn.run_sync(
        lambda c: Announcement.__table__.create(c, checkfirst=True)
    )
    await conn.run_sync(
        lambda c: AnnouncementRecipient.__table__.create(c, checkfirst=True)
    )


async def _make_user(
    db,
    *,
    full_name: str = "Test User",
    email: str | None = None,
    roles: list[str] | None = None,
    status: str = "active",
) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=full_name,
        email=email or f"user-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("pass123"),
        roles=roles or ["student"],
        status=status,
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.roles)}"}


async def _make_cohort_with_student(db, name: str, student: User) -> Cohort:
    prog = Program(
        id=uuid.uuid4(),
        code=f"ANN-{uuid.uuid4().hex[:6].upper()}",
        name=f"Program {name}",
        program_type="workshop",
        pricing_model="free",
    )
    db.add(prog)
    await db.flush()

    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=prog.id,
        name=name,
        status="running",
    )
    db.add(cohort)
    await db.flush()

    lms_prog = LmsProgram(
        id=uuid.uuid4(),
        program_id=prog.id,
        name=f"LMS {name}",
    )
    db.add(lms_prog)
    await db.flush()

    assign = LmsProgramAssignment(
        id=uuid.uuid4(),
        user_id=student.id,
        lms_program_id=lms_prog.id,
        cohort_id=cohort.id,
        mode="participant",
    )
    db.add(assign)
    await db.flush()
    return cohort


def _sample_payload(**overrides):
    data = {
        "title": "Fall Kickoff Broadcast",
        "subject": "Welcome to SpacePoint, {full_name}",
        "theme": "dark",
        "eyebrow": "SPACEPOINT ANNOUNCEMENT",
        "headline": "Mission Briefing for {first_name} ({full_name})",
        "intro_text": "Please review your upcoming schedule.",
        "banner_url": "https://spacepoint.ae/banner.png",
        "banner_alt": "Orbital Banner",
        "sections": [
            {"id": "b1", "type": "paragraph", "text": "Read the **Mission Guide** [here](https://portal.spacepoint.ae)."},
            {"id": "b2", "type": "callout", "title": "Check-in Required", "body": "Arrive 15 minutes early.", "tone": "purple"},
            {"id": "b3", "type": "bullets", "heading": "Checklist", "items": ["Laptop", "Badge"]},
        ],
        "cta_label": "Open Portal",
        "cta_url": "https://portal.spacepoint.ae",
        "footer_note": "SpacePoint Team",
        "audience_filter": {
            "mode": "filtered",
            "roles": ["instructor"],
            "cohort_ids": [],
            "exclude_roles": [],
            "user_ids": [],
            "exclude_user_ids": [],
        },
    }
    data.update(overrides)
    return data


@pytest.mark.asyncio
async def test_announcements_require_operations_rbac(db, client):
    await _ensure_tables(db)
    instructor = await _make_user(db, roles=["instructor"])
    ops = await _make_user(db, roles=["operations"])
    student = await _make_user(db, roles=["student"])

    assert (await client.get("/admin/announcements")).status_code in (401, 403)
    for unauthorized in (instructor, student):
        h = _headers(unauthorized)
        assert (await client.get("/admin/announcements", headers=h)).status_code == 403
        assert (await client.post("/admin/announcements", json=_sample_payload(), headers=h)).status_code == 403
        assert (
            await client.post(
                "/admin/announcements/preview-recipients",
                json={"mode": "all_active"},
                headers=h,
            )
        ).status_code == 403

    # Operations role is allowed to list, preview, and access CC recipients
    ops_h = _headers(ops)
    assert (await client.get("/admin/announcements", headers=ops_h)).status_code == 200
    assert (await client.get("/admin/announcements/cc-recipients", headers=ops_h)).status_code == 200


@pytest.mark.asyncio
async def test_draft_crud_duplicate_and_render_preview(db, client):
    await _ensure_tables(db)
    admin = await _make_user(db, full_name="Admin Lead", roles=["admin"])
    h = _headers(admin)

    # Create
    create_resp = await client.post("/admin/announcements", json=_sample_payload(), headers=h)
    assert create_resp.status_code == 201, create_resp.text
    ann = create_resp.json()
    ann_id = ann["id"]
    assert ann["status"] == "draft"
    assert ann["theme"] == "dark"

    # Update
    patch_resp = await client.patch(
        f"/admin/announcements/{ann_id}",
        json={"title": "Updated Kickoff", "theme": "light"},
        headers=h,
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["title"] == "Updated Kickoff"
    assert patch_resp.json()["theme"] == "light"

    # Duplicate
    dup_resp = await client.post(f"/admin/announcements/{ann_id}/duplicate", headers=h)
    assert dup_resp.status_code == 201
    dup_id = dup_resp.json()["id"]
    assert dup_id != ann_id
    assert dup_resp.json()["status"] == "draft"
    assert "(Copy)" in dup_resp.json()["title"]

    # List with search
    list_resp = await client.get("/admin/announcements?search=Updated", headers=h)
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 2

    # Render preview (dark + light + XSS escape check)
    preview_resp = await client.post(
        "/admin/announcements/render-preview",
        json={
            **_sample_payload(theme="light"),
            "preview_name": "Sara <script>alert(1)</script>",
        },
        headers=h,
    )
    assert preview_resp.status_code == 200
    preview = preview_resp.json()
    assert "<script>" not in preview["html"]
    assert "Sara &lt;script&gt;alert(1)&lt;/script&gt;" in preview["html"]
    assert "<table" in preview["html"]
    assert "Open Portal" in preview["html"]
    assert "Open Portal: https://portal.spacepoint.ae" in preview["text"]

    # Delete duplicate
    del_resp = await client.delete(f"/admin/announcements/{dup_id}", headers=h)
    assert del_resp.status_code == 204


@pytest.mark.asyncio
async def test_audience_targeting_cohort_scoping_dedup_and_breakdown(db, client):
    await _ensure_tables(db)
    admin = await _make_user(db, full_name="Admin", roles=["admin"])
    instructor = await _make_user(db, full_name="Inst One", roles=["instructor"])
    stu_a = await _make_user(db, full_name="Student Cohort A", roles=["student"])
    stu_b = await _make_user(db, full_name="Student Cohort B", roles=["student"])
    stu_none = await _make_user(db, full_name="Student Unassigned", roles=["student"])
    inactive_inst = await _make_user(db, full_name="Inactive Inst", roles=["instructor"], status="inactive")
    direct_mentor = await _make_user(db, full_name="Direct Mentor", roles=["mentor"])

    cohort_a = await _make_cohort_with_student(db, "Cohort Alpha", stu_a)
    _cohort_b = await _make_cohort_with_student(db, "Cohort Beta", stu_b)

    h = _headers(admin)

    # 1. Selecting student + cohort_a MUST NOT leak stu_b or stu_none!
    resp = await client.post(
        "/admin/announcements/preview-recipients",
        json={
            "mode": "filtered",
            "roles": ["student", "instructor"],
            "cohort_ids": [str(cohort_a.id)],
            "exclude_roles": [],
            "user_ids": [str(direct_mentor.id)],
            "exclude_user_ids": [],
        },
        headers=h,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    returned_ids = {r["id"] for r in data["recipients"]}
    assert str(stu_a.id) in returned_ids
    assert str(instructor.id) in returned_ids
    assert str(direct_mentor.id) in returned_ids
    assert str(stu_b.id) not in returned_ids
    assert str(stu_none.id) not in returned_ids
    assert str(inactive_inst.id) not in returned_ids
    assert data["excluded_inactive_count"] >= 1

    breakdown = {b["role"]: b["count"] for b in data["role_breakdown"]}
    assert breakdown.get("student") == 1
    assert breakdown.get("instructor") == 1
    assert breakdown.get("mentor") == 1

    # 2. All active mode with exclude_roles=["student"] and exclude_user_ids=[direct_mentor.id]
    all_resp = await client.post(
        "/admin/announcements/preview-recipients",
        json={
            "mode": "all_active",
            "roles": [],
            "cohort_ids": [],
            "exclude_roles": ["student"],
            "user_ids": [],
            "exclude_user_ids": [str(direct_mentor.id)],
        },
        headers=h,
    )
    assert all_resp.status_code == 200
    all_ids = {r["id"] for r in all_resp.json()["recipients"]}
    assert str(admin.id) in all_ids
    assert str(instructor.id) in all_ids
    assert str(stu_a.id) not in all_ids
    assert str(direct_mentor.id) not in all_ids


@pytest.mark.asyncio
async def test_test_send_publish_worker_dispatch_and_retry_failed(db, client, monkeypatch):
    await _ensure_tables(db)
    admin = await _make_user(db, full_name="Admin One", email="admin-ann@spacepoint.local", roles=["admin"])
    rec1 = await _make_user(db, full_name="Omar & Friends", email="omar-ann@spacepoint.local", roles=["instructor"])
    rec2 = await _make_user(db, full_name="Lina Failing", email="lina-ann@spacepoint.local", roles=["instructor"])
    h = _headers(admin)

    # Create draft targeting instructors
    create_resp = await client.post("/admin/announcements", json=_sample_payload(), headers=h)
    assert create_resp.status_code == 201
    ann_id = uuid.UUID(create_resp.json()["id"])

    # Mock email_service.try_send_email
    sent_calls: list[dict] = []
    fail_for: set[str] = {rec2.email}

    async def fake_try_send_email(to: str, subject: str, body: str, **kwargs) -> bool:
        sent_calls.append({"to": to, "subject": subject, "body": body, "html": kwargs.get("html")})
        return to not in fail_for

    monkeypatch.setattr(email_service, "try_send_email", fake_try_send_email)

    # 1. Test-send does not touch announcement_recipients
    test_resp = await client.post(
        f"/admin/announcements/{ann_id}/test-send",
        json={"email": "preview-test@spacepoint.local", "preview_name": "Preview Admin"},
        headers=h,
    )
    assert test_resp.status_code == 200, test_resp.text
    assert len(sent_calls) == 1
    assert sent_calls[0]["to"] == "preview-test@spacepoint.local"
    assert "[TEST]" in sent_calls[0]["subject"]
    assert "Preview Admin" in sent_calls[0]["body"]

    # 2. Publish queues recipients and calls safe_enqueue
    enqueue_mock = AsyncMock(return_value="queued")
    monkeypatch.setattr("app.routers.admin.announcements.safe_enqueue", enqueue_mock)

    pub_resp = await client.post(f"/admin/announcements/{ann_id}/publish", headers=h)
    assert pub_resp.status_code == 200, pub_resp.text
    pub_data = pub_resp.json()
    assert pub_data["total_queued"] == 2
    assert pub_data["announcement"]["status"] == "sending"
    assert pub_data["dispatch_mode"] == "queued"
    enqueue_mock.assert_awaited_once()
    assert enqueue_mock.await_args.args[1] == "send_announcement_job"
    assert enqueue_mock.await_args.args[2] == str(ann_id)

    # Locked draft cannot be edited or deleted once published
    assert (
        await client.patch(f"/admin/announcements/{ann_id}", json={"title": "Blocked"}, headers=h)
    ).status_code == 409
    assert (await client.delete(f"/admin/announcements/{ann_id}", headers=h)).status_code == 409

    # 3. Execute worker dispatch logic (simulating ARQ job) -> rec1 succeeds, rec2 fails
    sent_calls.clear()
    result1 = await process_announcement_dispatch(db, ann_id, commit_per_batch=False)
    assert result1["status"] == "partial_failed"
    assert result1["sent"] == 1
    assert result1["failed"] == 1
    assert len(sent_calls) == 2

    # Check HTML personalization & escaping for rec1 ("Omar & Friends" -> first_name "Omar")
    rec1_call = next(c for c in sent_calls if c["to"] == rec1.email)
    assert rec1_call["html"] is True
    assert "Mission Briefing for Omar (Omar &amp; Friends)" in rec1_call["body"]
    assert "Omar & Friends" in rec1_call["subject"]

    # Check recipient logs endpoint
    logs_resp = await client.get(f"/admin/announcements/{ann_id}/recipients", headers=h)
    assert logs_resp.status_code == 200
    logs_data = logs_resp.json()
    assert logs_data["counts"] == {"total": 2, "pending": 0, "sent": 1, "failed": 1}

    # 4. Retry failed -> only rec2 is re-sent and status becomes "sent"
    fail_for.clear()
    sent_calls.clear()
    retry_resp = await client.post(f"/admin/announcements/{ann_id}/retry-failed", headers=h)
    assert retry_resp.status_code == 200, retry_resp.text
    assert retry_resp.json()["total_queued"] == 1

    result2 = await process_announcement_dispatch(db, ann_id, commit_per_batch=False)
    assert result2["status"] == "sent"
    assert result2["sent"] == 1
    assert result2["failed"] == 0
    assert len(sent_calls) == 1
    assert sent_calls[0]["to"] == rec2.email

    # Verify DB state
    ann_row = (await db.execute(select(Announcement).where(Announcement.id == ann_id))).scalars().one()
    assert ann_row.status == "sent"
    assert ann_row.rendered_html is not None
    assert ann_row.rendered_text is not None


@pytest.mark.asyncio
async def test_case_insensitive_email_dedup_and_worker_entrypoint(db, monkeypatch):
    from app.schemas.announcement import AudienceFilterIn
    from app.services.announcements import resolve_announcement_recipients
    from app.workers.tasks.announcements import send_announcement_job

    u1 = User(
        id=uuid.uuid4(),
        full_name="Primary User",
        email="dup-check@example.com",
        password_hash="x",
        roles=["mentor"],
        status="active",
    )
    u2 = User(
        id=uuid.uuid4(),
        full_name="Duplicate Case User",
        email="dup-check@example.com",
        password_hash="x",
        roles=["mentor"],
        status="active",
    )
    # Bypass @validates to simulate legacy mixed-case email
    u2.__dict__["email"] = "DUP-CHECK@EXAMPLE.COM"

    class _FakeScalarResult:
        def __init__(self, rows):
            self._rows = rows

        def all(self):
            return self._rows

    class _FakeExecResult:
        def __init__(self, rows):
            self._rows = rows

        def scalars(self):
            return _FakeScalarResult(self._rows)

    class _FakeDb:
        async def execute(self, _stmt):
            return _FakeExecResult([u1, u2])

    res = await resolve_announcement_recipients(
        _FakeDb(),  # type: ignore[arg-type]
        AudienceFilterIn(mode="filtered", roles=["mentor"]),
    )
    assert res.total_count == 1
    assert res.deduped_count == 1
    assert res.recipients[0].email == "dup-check@example.com"

    # Worker invalid UUID guard
    invalid_res = await send_announcement_job(None, "not-a-uuid")
    assert invalid_res["status"] == "invalid_id"


@pytest.mark.asyncio
async def test_announcement_cc_each_summary_and_student_rejection(db, client, monkeypatch):
    await _ensure_tables(db)
    ops = await _make_user(db, full_name="Rayan Ops", roles=["operations"])
    teammate = await _make_user(db, full_name="Ops Lead", roles=["operations"])
    instructor = await _make_user(db, full_name="Invited Instructor", roles=["instructor"])
    pure_student = await _make_user(db, full_name="Pure Student", roles=["student"])
    h = _headers(ops)

    # CC recipients list includes team members and excludes pure students
    cc_resp = await client.get("/admin/announcements/cc-recipients", headers=h)
    assert cc_resp.status_code == 200, cc_resp.text
    cc_ids = {r["id"] for r in cc_resp.json()}
    assert str(teammate.id) in cc_ids
    assert str(pure_student.id) not in cc_ids

    # Trying to publish with a pure student in cc_user_ids is rejected (422)
    bad_create = await client.post(
        "/admin/announcements",
        json=_sample_payload(
            audience_filter={
                "mode": "filtered",
                "roles": [],
                "cohort_ids": [],
                "exclude_roles": [],
                "user_ids": [str(instructor.id)],
                "exclude_user_ids": [],
                "cc_user_ids": [str(pure_student.id)],
                "cc_mode": "each",
            }
        ),
        headers=h,
    )
    assert bad_create.status_code == 201
    bad_pub = await client.post(f"/admin/announcements/{bad_create.json()['id']}/publish", headers=h)
    assert bad_pub.status_code == 422

    # Mock enqueue and SMTP send to inspect exact CC dispatch
    async def fake_enqueue(*args, **kwargs):
        return "queued"

    sent_log: list[dict] = []

    async def fake_try_send_email(to: str, subject: str, body: str, **kwargs):
        sent_log.append({"to": to, "subject": subject, "body": body, "kwargs": kwargs})
        return True

    from app.services import email_cc as email_cc_service

    monkeypatch.setattr("app.routers.admin.announcements.safe_enqueue", fake_enqueue)
    monkeypatch.setattr("app.services.announcements.email_service.try_send_email", fake_try_send_email)
    monkeypatch.setattr(email_cc_service, "try_send_email", fake_try_send_email)

    # 1. Per-email CC ("each")
    each_draft = await client.post(
        "/admin/announcements",
        json=_sample_payload(
            title="Hands-On Training Invite",
            subject="Dubai / Abu Dhabi Training",
            audience_filter={
                "mode": "filtered",
                "roles": [],
                "cohort_ids": [],
                "exclude_roles": [],
                "user_ids": [str(instructor.id)],
                "exclude_user_ids": [],
                "cc_user_ids": [str(teammate.id)],
                "cc_mode": "each",
            },
        ),
        headers=h,
    )
    assert each_draft.status_code == 201
    each_id = uuid.UUID(each_draft.json()["id"])
    pub_each = await client.post(f"/admin/announcements/{each_id}/publish", headers=h)
    assert pub_each.status_code == 200, pub_each.text

    await process_announcement_dispatch(db, each_id, commit_per_batch=False)
    assert len(sent_log) == 1
    assert sent_log[0]["to"] == instructor.email
    assert sent_log[0]["kwargs"].get("cc") == [teammate.email]

    # 2. Single summary CC ("summary")
    sent_log.clear()
    sum_draft = await client.post(
        "/admin/announcements",
        json=_sample_payload(
            title="Bulk Training Announcement",
            subject="Confirm Dubai or Abu Dhabi",
            audience_filter={
                "mode": "filtered",
                "roles": [],
                "cohort_ids": [],
                "exclude_roles": [],
                "user_ids": [str(instructor.id)],
                "exclude_user_ids": [],
                "cc_user_ids": [str(teammate.id)],
                "cc_mode": "summary",
            },
        ),
        headers=h,
    )
    assert sum_draft.status_code == 201
    sum_id = uuid.UUID(sum_draft.json()["id"])
    pub_sum = await client.post(f"/admin/announcements/{sum_id}/publish", headers=h)
    assert pub_sum.status_code == 200, pub_sum.text

    await process_announcement_dispatch(db, sum_id, commit_per_batch=False)
    assert len(sent_log) == 2
    inst_msgs = [m for m in sent_log if m["to"] == instructor.email]
    cc_msgs = [m for m in sent_log if m["to"] == teammate.email]
    assert len(inst_msgs) == 1 and not inst_msgs[0]["kwargs"].get("cc")
    assert len(cc_msgs) == 1 and instructor.full_name in cc_msgs[0]["body"]


@pytest.mark.asyncio
async def test_letterhead_renderer_logo_endpoint_and_role_targeting_options(db, client):
    await _ensure_tables(db)
    ops = await _make_user(db, full_name="Ops Lead", roles=["operations"])
    inst = await _make_user(db, full_name="Inst Target", roles=["instructor"])
    stu_a = await _make_user(db, full_name="Cohort A Student", roles=["student"])
    stu_b = await _make_user(db, full_name="Cohort B Student", roles=["student"])
    cohort_a = await _make_cohort_with_student(db, "Cohort Alpha Filter", stu_a)
    await _make_cohort_with_student(db, "Cohort Beta Filter", stu_b)
    await db.commit()

    h = _headers(ops)

    # 1. Public branding logo asset serves cleanly
    logo_resp = await client.get("/files/branding/spacepoint-logo.png")
    assert logo_resp.status_code == 200
    assert logo_resp.headers.get("content-type", "").startswith("image/png")
    assert len(logo_resp.content) > 100

    # 2. Clean white letterhead render: centered SpacePoint logo + #653F84 accent bar, rounded CTA button
    preview_resp = await client.post(
        "/admin/announcements/render-preview",
        json=_sample_payload(theme="light", eyebrow="December 2026"),
        headers=h,
    )
    assert preview_resp.status_code == 200
    rendered_html = preview_resp.json()["html"]
    assert "/files/branding/spacepoint-logo.png" in rendered_html
    assert "#653F84" in rendered_html
    assert "December 2026" in rendered_html
    # No outer rounded card frame (only the CTA button stays rounded)
    assert "overflow: hidden;" not in rendered_html
    assert "border-radius: 10px;" in rendered_html

    # 3. Targeting options filter by role and optional student cohort_ids + return role_counts
    inst_opts = await client.get("/admin/announcements/targeting-options?role=instructor", headers=h)
    assert inst_opts.status_code == 200, inst_opts.text
    inst_data = inst_opts.json()
    assert inst_data["role_counts"].get("instructor", 0) >= 1
    assert str(inst.id) in {u["id"] for u in inst_data["users"]}
    assert str(stu_a.id) not in {u["id"] for u in inst_data["users"]}

    stu_opts = await client.get(
        f"/admin/announcements/targeting-options?role=student&cohort_ids={cohort_a.id}",
        headers=h,
    )
    assert stu_opts.status_code == 200, stu_opts.text
    stu_ids = {u["id"] for u in stu_opts.json()["users"]}
    assert str(stu_a.id) in stu_ids
    assert str(stu_b.id) not in stu_ids



