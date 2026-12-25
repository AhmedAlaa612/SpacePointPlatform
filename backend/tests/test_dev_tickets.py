"""Developer role + technical ticketing (/dev-tickets) backend tests.

Covers the Phase 1 acceptance gates:
  - feature/task submission role guards + reporter_role validation
  - private ticket isolation (404 for other devs, admin sees all)
  - internal comment + internal attachment isolation from reporters
  - review loop: reporter of record OR admin; stage changes only when the developer moves it
  - reporter reply clears needs_clarification, allowed when resolved
  - 100 MB per-ticket attachment cap (sum of size_bytes)
  - unread summary / mark read / read receipts + pulse
  - queue reorder atomic positions
  - worker copy + deep-link selection
"""

from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest

from app.core.security import create_access_token
from app.models.dev_tickets import MAX_TICKET_ATTACHMENT_BYTES, DevTicket
from app.models.portal_docs import PortalDocsArticle
from app.models.spine.contact import Contact
from app.models.user import User
from app.workers.tasks.dev_tickets import _copy, _ticket_link


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


@pytest.fixture(autouse=True)
def _mock_email(monkeypatch):
    async def fake_send_email(*args, **kwargs):
        return None

    monkeypatch.setattr("app.services.email.send_email", fake_send_email)


@pytest.fixture(autouse=True)
def _capture_notifications(monkeypatch):
    """Stub safe_enqueue so dispatch records events instead of spawning tasks."""
    calls: list[tuple] = []

    async def fake_safe_enqueue(arq_redis, function, *args, **kwargs):
        calls.append((function, args))
        return "queued"

    monkeypatch.setattr("app.workers.settings.safe_enqueue", fake_safe_enqueue)
    return calls


@pytest.fixture(autouse=True)
def _fake_storage(monkeypatch):
    blobs: dict[tuple[str, str], bytes] = {}

    async def fake_upload(bucket, path, data, content_type, **kwargs):
        blobs[(bucket, path)] = data
        return f"https://storage.test/{bucket}/{path}"

    async def fake_download(bucket, path, **kwargs):
        return blobs[(bucket, path)]

    monkeypatch.setattr("app.services.storage.upload_file", fake_upload)
    monkeypatch.setattr("app.services.storage.download_file", fake_download)
    return blobs


async def _make_user(db, *, roles: list[str], full_name: str) -> User:
    contact = Contact(
        id=uuid.uuid4(),
        full_name=full_name,
        email=f"c-{uuid.uuid4().hex[:8]}@example.com",
        contact_roles=[],
        secondary_phones=[],
        preferred_language="en",
        lifecycle_stage="lead",
    )
    db.add(contact)
    await db.flush()
    user = User(
        id=uuid.uuid4(),
        full_name=full_name,
        email=f"u-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=roles,
        status="active",
        contact_id=contact.id,
    )
    db.add(user)
    await db.flush()
    return user


async def _create(client, user: User, **overrides) -> dict:
    body = {
        "type": "problem",
        "title": "Login button does nothing",
        "description": "Clicking login on mobile Safari does nothing.",
        "reporter_role": (user.role_values or ["applicant"])[0],
    }
    body.update(overrides)
    resp = await client.post("/dev-tickets", json=body, headers=_headers(user))
    assert resp.status_code == 201, resp.text
    return resp.json()


# ── Submission guards ────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_submission_role_guards(client, db):
    student = await _make_user(db, roles=["student"], full_name="Student One")
    instructor = await _make_user(db, roles=["instructor"], full_name="Instructor One")
    ops = await _make_user(db, roles=["operations"], full_name="Ops One")
    dev = await _make_user(db, roles=["developer"], full_name="Dev One")

    # Problem: any role
    t = await _create(client, student, type="problem")
    assert t["ticket_number"].startswith("DEV-")
    assert t["status"] == "submitted"
    assert t["reporter_role"] == "student"

    # Feature: all non-student/non-observer roles
    for role_user in (student,):
        resp = await client.post(
            "/dev-tickets",
            json={
                "type": "feature",
                "title": "Dark mode please",
                "description": "Add a dark theme.",
                "reporter_role": "student",
            },
            headers=_headers(role_user),
        )
        assert resp.status_code == 403
    created_instructor_feature = await _create(client, instructor, type="feature")
    assert created_instructor_feature["type"] == "feature"
    created_ops_feature = await _create(client, ops, type="feature")
    assert created_ops_feature["type"] == "feature"

    # Task: developer / admin only
    for non_task_user, role_name in ((ops, "operations"), (instructor, "instructor")):
        resp = await client.post(
            "/dev-tickets",
            json={
                "type": "task",
                "title": "Cleanup job",
                "description": "Remove dead code.",
                "reporter_role": role_name,
            },
            headers=_headers(non_task_user),
        )
        assert resp.status_code == 403
    created_dev_task = await _create(client, dev, type="task")
    assert created_dev_task["type"] == "task"

    # reporter_role must be one of the caller's roles
    resp = await client.post(
        "/dev-tickets",
        json={
            "type": "problem",
            "title": "Bad role snapshot",
            "description": "Sending a role I do not hold.",
            "reporter_role": "admin",
        },
        headers=_headers(ops),
    )
    assert resp.status_code == 400

    # Reporters cannot create private tickets or set labels
    resp = await client.post(
        "/dev-tickets",
        json={
            "type": "problem",
            "title": "Private attempt",
            "description": "Should fail.",
            "visibility": "private",
            "reporter_role": "student",
        },
        headers=_headers(student),
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_ticket_number_increments(client, db):
    dev = await _make_user(db, roles=["developer"], full_name="Dev Number")
    a = await _create(client, dev, title="First numbered ticket")
    b = await _create(client, dev, title="Second numbered ticket")
    assert int(b["ticket_number"].split("-")[1]) == int(a["ticket_number"].split("-")[1]) + 1


# ── Private isolation ────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_private_ticket_isolation(client, db):
    dev_a = await _make_user(db, roles=["developer"], full_name="Dev A")
    dev_b = await _make_user(db, roles=["developer"], full_name="Dev B")
    admin = await _make_user(db, roles=["admin"], full_name="Admin One")

    private = await _create(
        client,
        dev_a,
        type="task",
        title="Private security fix",
        description="Do not share.",
        visibility="private",
    )
    assert private["visibility"] == "private"
    # Developer's private ticket auto-assigns to self so access is retained.
    assert [a["user_id"] for a in private["assignees"]] == [str(dev_a.id)]

    # Other dev: 404 on detail, 404 on patch, absent from board/list/paged
    r = await client.get(f"/dev-tickets/{private['id']}", headers=_headers(dev_b))
    assert r.status_code == 404
    r = await client.patch(
        f"/dev-tickets/{private['id']}",
        json={"title": "Hijacked title"},
        headers=_headers(dev_b),
    )
    assert r.status_code == 404
    board_b = await client.get("/dev-tickets/board", headers=_headers(dev_b))
    assert board_b.status_code == 200
    visible_ids_b = {
        item["id"] for col in board_b.json()["columns"] for item in col["items"]
    }
    assert private["id"] not in visible_ids_b

    # Admin sees every private ticket
    r = await client.get(f"/dev-tickets/{private['id']}", headers=_headers(admin))
    assert r.status_code == 200
    board_admin = await client.get("/dev-tickets/board", headers=_headers(admin))
    visible_ids_admin = {
        item["id"] for col in board_admin.json()["columns"] for item in col["items"]
    }
    assert private["id"] in visible_ids_admin


@pytest.mark.asyncio
async def test_reporter_can_edit_and_delete_own_ticket_admin_can_delete_any(client, db):
    reporter = await _make_user(db, roles=["student"], full_name="Ticket Reporter")
    other_reporter = await _make_user(db, roles=["student"], full_name="Other Reporter")
    admin = await _make_user(db, roles=["admin"], full_name="Ticket Admin")
    ticket = await _create(client, reporter)

    assert ticket["can_edit"] is True
    assert ticket["can_delete"] is True

    edited = await client.patch(
        f"/dev-tickets/{ticket['id']}",
        json={
            "title": "Updated login issue",
            "description": "It also fails on desktop now.",
            "needed_by_date": "2027-01-15",
        },
        headers=_headers(reporter),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["title"] == "Updated login issue"
    assert edited.json()["description"] == "It also fails on desktop now."

    restricted_edit = await client.patch(
        f"/dev-tickets/{ticket['id']}",
        json={"status": "resolved"},
        headers=_headers(reporter),
    )
    assert restricted_edit.status_code == 403

    other_edit = await client.patch(
        f"/dev-tickets/{ticket['id']}",
        json={"title": "Not your ticket"},
        headers=_headers(other_reporter),
    )
    assert other_edit.status_code == 404

    own_delete = await client.delete(
        f"/dev-tickets/{ticket['id']}", headers=_headers(reporter)
    )
    assert own_delete.status_code == 204
    missing = await client.get(
        f"/dev-tickets/{ticket['id']}", headers=_headers(reporter)
    )
    assert missing.status_code == 404

    another_ticket = await _create(client, other_reporter)
    admin_detail = await client.get(
        f"/dev-tickets/{another_ticket['id']}", headers=_headers(admin)
    )
    assert admin_detail.status_code == 200
    assert admin_detail.json()["can_edit"] is True
    assert admin_detail.json()["can_delete"] is True
    admin_delete = await client.delete(
        f"/dev-tickets/{another_ticket['id']}", headers=_headers(admin)
    )
    assert admin_delete.status_code == 204


# ── Internal comment + attachment isolation ──────────────────────────────────


@pytest.mark.asyncio
async def test_internal_comment_and_attachment_isolation(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Ops Reporter")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Commenter")
    other_dev = await _make_user(db, roles=["developer"], full_name="Dev Colleague")

    ticket = await _create(
        client,
        reporter,
        type="feature",
        title="Export to CSV",
        description="Need a CSV export button.",
    )
    tid = ticket["id"]
    r = await client.patch(
        f"/dev-tickets/{tid}",
        json={"assignee_ids": [str(dev.id)]},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text

    # Internal comment by dev
    r = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "Internal: this is a hack, fix the serializer first.", "is_internal": True},
        headers=_headers(dev),
    )
    assert r.status_code == 201, r.text
    internal_comment_id = r.json()["id"]

    # Reporter cannot post internal comments
    r = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "Sneaky internal", "is_internal": True},
        headers=_headers(reporter),
    )
    assert r.status_code == 403

    # Reporter never receives internal comments or their attachments
    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        data={"comment_id": internal_comment_id},
        files={"file": ("secret.txt", b"internal bytes", "text/plain")},
        headers=_headers(dev),
    )
    assert r.status_code == 201, r.text
    internal_att_id = r.json()["attachment"]["id"]

    reporter_detail = (
        await client.get(f"/dev-tickets/{tid}", headers=_headers(reporter))
    ).json()
    assert all(not c["is_internal"] for c in reporter_detail["comments"])
    assert reporter_detail["comment_count"] == 0
    assert internal_att_id not in {a["id"] for a in reporter_detail["attachments"]}
    assert not any(r["user_id"] == str(dev.id) for r in reporter_detail["reads"])

    # Reporter cannot download attachment on an internal comment
    r = await client.get(
        f"/dev-tickets/{tid}/attachments/{internal_att_id}/download",
        headers=_headers(reporter),
    )
    assert r.status_code == 404

    # Another developer (internal role) still sees internal comments + attachment
    colleague_detail = (
        await client.get(f"/dev-tickets/{tid}", headers=_headers(other_dev))
    ).json()
    assert any(c["is_internal"] for c in colleague_detail["comments"])
    r = await client.get(
        f"/dev-tickets/{tid}/attachments/{internal_att_id}/download",
        headers=_headers(other_dev),
    )
    assert r.status_code == 200
    assert r.content == b"internal bytes"
    assert "attachment;" in r.headers["content-disposition"]


@pytest.mark.asyncio
async def test_resolution_attachments_are_separate_and_reporter_visible(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Resolution Reporter")
    dev = await _make_user(db, roles=["developer"], full_name="Resolution Developer")
    ticket = await _create(client, reporter, type="feature")
    tid = ticket["id"]

    r = await client.post(
        f"/dev-tickets/{tid}/workflow",
        json={"action": "queue", "priority": "medium"},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/dev-tickets/{tid}/workflow",
        json={"action": "start"},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text

    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        data={"is_resolution": "true"},
        files={"file": ("release-notes.txt", b"Resolved details", "text/plain")},
        headers=_headers(dev),
    )
    assert r.status_code == 201, r.text
    resolution_attachment = r.json()["attachment"]
    assert resolution_attachment["is_resolution"] is True

    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        files={"file": ("request-context.txt", b"Original context", "text/plain")},
        headers=_headers(reporter),
    )
    assert r.status_code == 201, r.text
    request_attachment = r.json()["attachment"]
    assert request_attachment["is_resolution"] is False

    detail = (
        await client.get(f"/dev-tickets/{tid}", headers=_headers(reporter))
    ).json()
    attachments = {attachment["id"]: attachment for attachment in detail["attachments"]}
    assert attachments[resolution_attachment["id"]]["is_resolution"] is True
    assert attachments[request_attachment["id"]]["is_resolution"] is False

    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        data={"is_resolution": "true"},
        files={"file": ("unauthorized.txt", b"not allowed", "text/plain")},
        headers=_headers(reporter),
    )
    assert r.status_code == 403


# ── Review loop: authority + developer-controlled stage ──────────────────────


@pytest.mark.asyncio
async def test_review_flow_stays_under_review_until_developer_moves_it(client, db):
    ops_reporter = await _make_user(db, roles=["operations"], full_name="Ops Requester")
    student = await _make_user(db, roles=["student"], full_name="Student Reporter")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Owner")
    admin = await _make_user(db, roles=["admin"], full_name="Admin Reviewer")

    feature = await _create(
        client,
        ops_reporter,
        type="feature",
        title="Bulk import wizard",
        description="Import leads from XLSX.",
    )
    fid = feature["id"]
    r = await client.patch(
        f"/dev-tickets/{fid}",
        json={"assignee_ids": [str(dev.id)]},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text

    # Move to under_review via explicit Send to Review
    r = await client.post(f"/dev-tickets/{fid}/request-review", headers=_headers(dev))
    assert r.status_code == 200, r.text
    detail = r.json()
    assert detail["status"] == "under_review"
    assert detail["review_state"] == "pending"
    assert detail["can_review"] is False  # dev is not the requester of record

    # Unrelated user (even a developer) cannot review somebody else's ticket
    r = await client.post(
        f"/dev-tickets/{fid}/review",
        json={"decision": "approved", "feedback_note": ""},
        headers=_headers(dev),
    )
    assert r.status_code == 403

    # Reporter requests changes, but the ticket remains under review.
    r = await client.post(
        f"/dev-tickets/{fid}/review",
        json={"decision": "changes_required", "feedback_note": "Handle duplicate emails."},
        headers=_headers(ops_reporter),
    )
    assert r.status_code == 200, r.text
    after_changes = r.json()
    assert after_changes["status"] == "under_review"
    assert after_changes["review_state"] == "changes_required"
    assert "changes-required" in after_changes["labels"]
    assert after_changes["review_feedback"] == "Handle duplicate emails."
    assert any(
        (not c["is_internal"]) and c["body"] == "Handle duplicate emails."
        for c in after_changes["comments"]
    )

    # The developer decides to continue work, then can send it for another review.
    r = await client.post(
        f"/dev-tickets/{fid}/workflow",
        json={"action": "move", "target_status": "under_dev"},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "under_dev"
    r = await client.post(f"/dev-tickets/{fid}/request-review", headers=_headers(dev))
    assert r.status_code == 200, r.text

    # Admin approval does not move it; the developer chooses the next stage.
    r = await client.post(
        f"/dev-tickets/{fid}/review",
        json={"decision": "approved", "feedback_note": "Looks good."},
        headers=_headers(admin),
    )
    assert r.status_code == 200, r.text
    after_approve = r.json()
    assert after_approve["status"] == "under_review"
    assert after_approve["review_state"] == "approved"

    # Problem ticket reported by a student: student is requester of record → can review
    problem = await _create(client, student, type="problem")
    pid = problem["id"]
    r = await client.post(f"/dev-tickets/{pid}/request-review", headers=_headers(dev))
    assert r.status_code == 200
    r = await client.post(
        f"/dev-tickets/{pid}/review",
        json={"decision": "approved", "feedback_note": ""},
        headers=_headers(student),
    )
    assert r.status_code == 200, r.text
    assert r.json()["review_state"] == "approved"
    assert r.json()["status"] == "under_review"


@pytest.mark.asyncio
async def test_only_admin_can_change_visibility(client, db):
    dev = await _make_user(db, roles=["developer"], full_name="Visibility Dev")
    admin = await _make_user(db, roles=["admin"], full_name="Visibility Admin")
    ticket = await _create(
        client,
        dev,
        type="task",
        title="Private work",
        description="Keep visibility admin-controlled.",
        visibility="private",
    )
    tid = ticket["id"]

    r = await client.patch(
        f"/dev-tickets/{tid}",
        json={"visibility": "general"},
        headers=_headers(admin),
    )
    assert r.status_code == 200, r.text
    assert r.json()["visibility"] == "general"

    r = await client.patch(
        f"/dev-tickets/{tid}",
        json={"visibility": "private"},
        headers=_headers(dev),
    )
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_resolution_message_is_saved_separately_from_comments(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Resolution Reporter")
    dev = await _make_user(db, roles=["developer"], full_name="Resolution Dev")
    ticket = await _create(client, reporter, type="feature")

    r = await client.post(
        f"/dev-tickets/{ticket['id']}/workflow",
        json={"action": "queue", "priority": "medium"},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/dev-tickets/{ticket['id']}/workflow",
        json={"action": "start"},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text

    r = await client.post(
        f"/dev-tickets/{ticket['id']}/workflow",
        json={"action": "resolve", "note": "The export flow now supports CSV."},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    detail = r.json()
    assert detail["status"] == "resolved"
    assert detail["resolution_message"] == "The export flow now supports CSV."
    assert all(
        comment["body"] != "The export flow now supports CSV."
        for comment in detail["comments"]
    )

    r = await client.patch(
        f"/dev-tickets/{ticket['id']}",
        json={"resolution_message": "CSV export is available in the download menu."},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    assert r.json()["resolution_message"] == "CSV export is available in the download menu."

    r = await client.patch(
        f"/dev-tickets/{ticket['id']}",
        json={"resolution_message": "Reporter cannot edit this."},
        headers=_headers(reporter),
    )
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_reporter_reply_clears_clarification_and_works_when_resolved(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Ops Reply")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Flag")

    ticket = await _create(client, reporter, type="feature")
    tid = ticket["id"]
    r = await client.patch(
        f"/dev-tickets/{tid}",
        json={"assignee_ids": [str(dev.id)]},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text

    r = await client.patch(
        f"/dev-tickets/{tid}",
        json={"needs_clarification": True},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    assert r.json()["needs_clarification"] is True

    # Reporter sees needs_clarification on /mine
    mine = (await client.get("/dev-tickets/mine", headers=_headers(reporter))).json()
    assert mine[0]["needs_clarification"] is True

    # Reporter reply clears it
    r = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "Here is the extra detail you asked for."},
        headers=_headers(reporter),
    )
    assert r.status_code == 201, r.text
    detail = (await client.get(f"/dev-tickets/{tid}", headers=_headers(dev))).json()
    assert detail["needs_clarification"] is False

    # Resolve, then reporter can still reply
    r = await client.patch(
        f"/dev-tickets/{tid}", json={"status": "resolved"}, headers=_headers(dev)
    )
    assert r.status_code == 200
    assert r.json()["resolved_at"] is not None

    r = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "Thanks, one small follow-up after resolution."},
        headers=_headers(reporter),
    )
    assert r.status_code == 201, r.text


# ── Attachment cap ───────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_attachment_cap_is_100mb_per_ticket_sum(client, db, monkeypatch):
    assert MAX_TICKET_ATTACHMENT_BYTES == 100 * 1024 * 1024

    # Shrink the cap in this test so we don't push 100 MB through ASGI.
    monkeypatch.setattr(
        "app.services.dev_tickets.engagement.MAX_TICKET_ATTACHMENT_BYTES", 1000
    )
    repo_reporter = await _make_user(db, roles=["operations"], full_name="Ops Attach")
    ticket = await _create(client, repo_reporter, type="feature")
    tid = ticket["id"]

    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        files={"file": ("first.bin", b"a" * 600, "application/octet-stream")},
        headers=_headers(repo_reporter),
    )
    assert r.status_code == 201, r.text
    assert r.json()["attachment_used_bytes"] == 600

    # 600 + 500 > 1000 → 413
    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        files={"file": ("second.bin", b"b" * 500, "application/octet-stream")},
        headers=_headers(repo_reporter),
    )
    assert r.status_code == 413

    # Exactly filling the remaining quota works
    r = await client.post(
        f"/dev-tickets/{tid}/attachments",
        files={"file": ("fill.bin", b"c" * 400, "application/octet-stream")},
        headers=_headers(repo_reporter),
    )
    assert r.status_code == 201
    att = r.json()["attachment"]
    assert r.json()["attachment_used_bytes"] == 1000

    # Download returns safe headers
    r = await client.get(
        f"/dev-tickets/{tid}/attachments/{att['id']}/download",
        headers=_headers(repo_reporter),
    )
    assert r.status_code == 200
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "attachment;" in r.headers["content-disposition"]


# ── Unread / read receipts / pulse ───────────────────────────────────────────


@pytest.mark.asyncio
async def test_unread_summary_and_read_receipts(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Ops Unread")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Reader")

    ticket = await _create(client, reporter, type="feature", title="Unread flow")
    tid = ticket["id"]

    # Dev posts a public comment → reporter has unread
    r = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "We started on this."},
        headers=_headers(dev),
    )
    assert r.status_code == 201

    summary = (
        await client.get("/dev-tickets/unread-summary", headers=_headers(reporter))
    ).json()
    assert summary["my_tickets_unread"] >= 1

    detail = (
        await client.get(f"/dev-tickets/{tid}", headers=_headers(reporter))
    ).json()
    assert detail["unread_comment_count"] >= 1

    # Mark read → unread clears, receipt recorded
    r = await client.post(f"/dev-tickets/{tid}/read", headers=_headers(reporter))
    assert r.status_code == 200
    summary = (
        await client.get("/dev-tickets/unread-summary", headers=_headers(reporter))
    ).json()
    assert summary["my_tickets_unread"] == 0
    detail = (
        await client.get(f"/dev-tickets/{tid}", headers=_headers(reporter))
    ).json()
    assert detail["unread_comment_count"] == 0

    # Move to under_review and check read receipt list (developer/admin only)
    r = await client.patch(
        f"/dev-tickets/{tid}", json={"status": "under_review"}, headers=_headers(dev)
    )
    assert r.status_code == 200
    reads = (
        await client.get(f"/dev-tickets/{tid}/reads", headers=_headers(dev))
    ).json()
    assert any(row["user_id"] == str(reporter.id) for row in reads["reads"])
    # Reporters cannot call the dev-only receipts endpoint
    r = await client.get(f"/dev-tickets/{tid}/reads", headers=_headers(reporter))
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_pulse_counts_resolved_and_under_dev(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Ops Pulse")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Pulse")
    t1 = await _create(client, reporter, type="feature", title="Pulse feature")
    t2 = await _create(client, reporter, type="problem", title="Pulse problem")
    t3 = await _create(client, reporter, type="feature", title="Pulse under dev")

    await client.patch(
        f"/dev-tickets/{t1['id']}",
        json={"status": "resolved"},
        headers=_headers(dev),
    )
    await client.patch(
        f"/dev-tickets/{t2['id']}",
        json={"status": "resolved"},
        headers=_headers(dev),
    )
    await client.patch(
        f"/dev-tickets/{t3['id']}",
        json={
            "status": "under_dev",
            "expected_date": "2026-12-31",
            "assignee_ids": [str(dev.id)],
        },
        headers=_headers(dev),
    )

    pulse = (await client.get("/dev-tickets/pulse", headers=_headers(dev))).json()
    assert pulse["today"]["feature"] >= 1
    assert pulse["today"]["problem"] >= 1
    assert pulse["today"]["total"] >= 2
    assert pulse["under_dev_count"] >= 1
    assert any(item["id"] == t3["id"] for item in pulse["under_dev"])
    assert pulse["under_dev"][0]["expected_date"] in ("2026-12-31", "2027-01-01")

    # Filter by developer_id
    other_dev = await _make_user(db, roles=["developer"], full_name="Dev Pulse Other")
    pulse_other = (
        await client.get(
            f"/dev-tickets/pulse?developer_id={other_dev.id}",
            headers=_headers(dev),
        )
    ).json()
    assert pulse_other["under_dev_count"] == 0


# ── Queue reorder ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_queue_reorder(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Ops Queue")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Queue")
    a = await _create(client, reporter, type="feature", title="Queue A")
    b = await _create(client, reporter, type="feature", title="Queue B")

    for t in (a, b):
        r = await client.patch(
            f"/dev-tickets/{t['id']}",
            json={"status": "queue"},
            headers=_headers(dev),
        )
        assert r.status_code == 200, r.text

    r = await client.post(
        "/dev-tickets/queue/reorder",
        json={"ticket_ids": [b["id"], a["id"]]},
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text

    board = (await client.get("/dev-tickets/board", headers=_headers(dev))).json()
    queue_col = next(c for c in board["columns"] if c["status"] == "queue")
    ordered_ids = [item["id"] for item in queue_col["items"]]
    assert ordered_ids.index(b["id"]) < ordered_ids.index(a["id"])

    # A submitted ticket cannot be included in a queue reorder
    c = await _create(client, reporter, type="feature", title="Not queued")
    r = await client.post(
        "/dev-tickets/queue/reorder",
        json={"ticket_ids": [a["id"], c["id"]]},
        headers=_headers(dev),
    )
    assert r.status_code == 409


# ── Linked docs + board filters + paged/board separation ─────────────────────


@pytest.mark.asyncio
async def test_linked_articles_labels_and_list_endpoints(client, db):
    reporter = await _make_user(db, roles=["operations"], full_name="Ops Filter")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Filter")

    article = PortalDocsArticle(
        id=uuid.uuid4(),
        title="Billing guide",
        slug=f"billing-{uuid.uuid4().hex[:6]}",
        content_md="# Billing",
        status="published",
        visible_roles=[],
        is_all_roles=True,
    )
    db.add(article)
    await db.flush()

    t = await _create(client, reporter, type="feature", title="Invoice PDF total wrong")
    r = await client.patch(
        f"/dev-tickets/{t['id']}",
        json={
            "labels": ["billing", "urgent"],
            "linked_article_ids": [str(article.id)],
        },
        headers=_headers(dev),
    )
    assert r.status_code == 200, r.text
    detail = r.json()
    assert set(detail["labels"]) == {"billing", "urgent"}
    assert [a["slug"] for a in detail["linked_articles"]] == [article.slug]
    assert detail["doc_link_count"] == 1

    # Board filter by label + search finds it
    board = (
        await client.get(
            "/dev-tickets/board?label=billing&q=Invoice", headers=_headers(dev)
        )
    ).json()
    submitted = next(c for c in board["columns"] if c["status"] == "submitted")
    assert any(i["id"] == t["id"] for i in submitted["items"])

    # Paged list endpoint returns a standard envelope
    paged = (
        await client.get("/dev-tickets/paged?page=1&page_size=20", headers=_headers(dev))
    ).json()
    assert paged["page"] == 1 and paged["page_size"] == 20
    assert any(i["id"] == t["id"] for i in paged["items"])
    work = (
        await client.get(
            "/dev-tickets/paged?page=1&page_size=20&exclude_status=submitted",
            headers=_headers(dev),
        )
    ).json()
    assert all(i["status"] != "submitted" for i in work["items"])

    # Reporter role cannot use board endpoints
    r = await client.get("/dev-tickets/board", headers=_headers(reporter))
    assert r.status_code == 403


# ── Worker copy / deep link selection ────────────────────────────────────────


def test_worker_copy_and_deep_links():
    ticket = SimpleNamespace(
        ticket_number="DEV-0007", title="Export broken", type="problem"
    )
    dev_user = SimpleNamespace(role_values=["developer"])
    admin_user = SimpleNamespace(role_values=["admin"])
    ops_user = SimpleNamespace(role_values=["operations", "developer"])
    student_user = SimpleNamespace(role_values=["student"])

    tid = str(uuid.uuid4())
    assert _ticket_link(tid, dev_user) == f"/dev/backlog?ticket={tid}"
    assert _ticket_link(tid, admin_user) == f"/dev/backlog?ticket={tid}"
    assert _ticket_link(tid, ops_user) == f"/dev/backlog?ticket={tid}"
    assert _ticket_link(tid, student_user) == f"/my-tickets?ticket={tid}"

    title, body = _copy(
        event="resolved",
        ticket=ticket,
        extra={"actor_name": "Dev One", "doc_titles": ["Billing guide"]},
        actor_name="Dev One",
    )
    assert title == "Resolved: DEV-0007"
    assert "Billing guide" in body and "was resolved" in body

    title, body = _copy(
        event="review_decision",
        ticket=ticket,
        extra={"actor_name": "Ops One", "decision": "changes_required", "note": "Add tests"},
        actor_name="Ops One",
    )
    assert "Changes requested" in title
    assert "Add tests" in body

    title, body = _copy(
        event="internal_comment",
        ticket=ticket,
        extra={"actor_name": "Dev Two", "preview": "looks risky"},
        actor_name="Dev Two",
    )
    assert "Internal note" in title


# ── Ops general visibility, ops reviewers, time entries & inline media ───────


@pytest.mark.asyncio
async def test_ops_general_visibility_and_ops_reviewer(client, db):
    ops_a = await _make_user(db, roles=["operations"], full_name="Ops A")
    ops_b = await _make_user(db, roles=["operations"], full_name="Ops B")
    student = await _make_user(db, roles=["student"], full_name="Student A")
    dev = await _make_user(db, roles=["developer"], full_name="Dev One")
    admin = await _make_user(db, roles=["admin"], full_name="Boss Admin")

    # Ops A creates a general feature ticket
    t = await _create(
        client, ops_a, type="feature", title="Ops scheduling conflict check", visibility="general"
    )
    # Dev creates a private task
    priv = await _create(
        client, dev, type="task", title="Internal secret task", visibility="private"
    )

    # Ops B can see general ticket via /mine?scope=general and detail, NOT private
    ops_general = (
        await client.get("/dev-tickets/mine?scope=general", headers=_headers(ops_b))
    ).json()
    assert any(item["id"] == t["id"] for item in ops_general)
    assert all(item["id"] != priv["id"] for item in ops_general)
    assert (
        await client.get(f"/dev-tickets/{priv['id']}", headers=_headers(ops_b))
    ).status_code == 404

    # Ops B can post a public comment on general ticket, NOT internal
    pub_c = await client.post(
        f"/dev-tickets/{t['id']}/comments",
        json={"body": "We need this for Thursday too", "is_internal": False},
        headers=_headers(ops_b),
    )
    assert pub_c.status_code == 201
    int_c = await client.post(
        f"/dev-tickets/{t['id']}/comments",
        json={"body": "secret", "is_internal": True},
        headers=_headers(ops_b),
    )
    assert int_c.status_code == 403

    # Reviewers picker includes both admin and operations (not student/developer)
    reviewers = (
        await client.get("/dev-tickets/reviewers", headers=_headers(dev))
    ).json()
    reviewer_ids = {r["id"] for r in reviewers}
    assert admin.id and str(admin.id) in reviewer_ids
    assert str(ops_a.id) in reviewer_ids
    assert str(ops_b.id) in reviewer_ids
    assert str(student.id) not in reviewer_ids

    # Dev moves ticket to under_review assigning Ops A as reviewer
    wf = await client.post(
        f"/dev-tickets/{t['id']}/workflow",
        json={
            "action": "move",
            "target_status": "under_review",
            "reviewer_user_id": str(ops_a.id),
            "note": "Check Thursday 4 PM conflict warning.",
        },
        headers=_headers(dev),
    )
    assert wf.status_code == 200, wf.text

    # Ops A sees review_request_note and can approve
    ops_detail = (
        await client.get(f"/dev-tickets/{t['id']}", headers=_headers(ops_a))
    ).json()
    assert ops_detail["review_request_note"] == "Check Thursday 4 PM conflict warning."
    assert ops_detail["can_review"] is True

    # Unassigned Ops B cannot review
    bad_rev = await client.post(
        f"/dev-tickets/{t['id']}/review",
        json={"decision": "approved", "feedback_note": "Looks fine"},
        headers=_headers(ops_b),
    )
    assert bad_rev.status_code == 403

    ok_rev = await client.post(
        f"/dev-tickets/{t['id']}/review",
        json={"decision": "approved", "feedback_note": "Works cleanly"},
        headers=_headers(ops_a),
    )
    assert ok_rev.status_code == 200
    assert ok_rev.json()["review_state"] == "approved"


@pytest.mark.asyncio
async def test_time_entries_pulse_breakdown_and_admin_tracker_now_next(client, db):
    dev = await _make_user(db, roles=["developer"], full_name="Dev Time")
    admin = await _make_user(db, roles=["admin"], full_name="Boss Time")

    t_active = await _create(
        client, dev, type="feature", title="Active ticket", priority="high"
    )
    t_queue = await _create(
        client, dev, type="problem", title="Queued ticket", priority="urgent"
    )
    t_done = await _create(
        client, dev, type="task", title="Done ticket", priority="medium"
    )

    await client.post(
        f"/dev-tickets/{t_active['id']}/workflow",
        json={"action": "move", "target_status": "under_dev"},
        headers=_headers(dev),
    )
    await client.post(
        f"/dev-tickets/{t_queue['id']}/workflow",
        json={"action": "move", "target_status": "queue", "priority": "urgent"},
        headers=_headers(dev),
    )
    await client.post(
        f"/dev-tickets/{t_done['id']}/workflow",
        json={"action": "move", "target_status": "resolved", "note": "Shipped"},
        headers=_headers(dev),
    )

    # Replace time entries on resolved ticket (including custom category)
    te = await client.put(
        f"/dev-tickets/{t_done['id']}/time-entries",
        json={
            "entries": [
                {"category_label": "Planning", "minutes": 30},
                {"category_label": "Coding", "minutes": 180},
                {"category_label": "QA", "minutes": 60},
            ]
        },
        headers=_headers(dev),
    )
    assert te.status_code == 200, te.text
    assert te.json()["total_logged_minutes"] == 270

    # Time categories include defaults + custom QA
    cats = (
        await client.get("/dev-tickets/time-categories", headers=_headers(dev))
    ).json()
    for expected in ("Planning", "Design", "Coding", "Testing", "QA"):
        assert expected in cats

    # Pulse aggregates resolved time breakdown in SQL
    pulse = (await client.get("/dev-tickets/pulse", headers=_headers(admin))).json()
    assert pulse["time_total_minutes_this_month"] >= 270
    assert pulse["time_logged_tickets_this_month"] >= 1
    by_label = {item["category_label"]: item["minutes"] for item in pulse["time_breakdown_this_month"]}
    assert by_label["Coding"] >= 180
    assert by_label["QA"] >= 60

    # Admin tracker includes under_dev and queue alongside existing buckets
    tracker = (
        await client.get("/dev-tickets/admin-tracker", headers=_headers(admin))
    ).json()
    assert any(i["id"] == t_active["id"] for i in tracker["under_dev"]["items"])
    assert any(i["id"] == t_queue["id"] for i in tracker["queue"]["items"])


@pytest.mark.asyncio
async def test_attachment_inline_preview_header(client, db):
    ops = await _make_user(db, roles=["operations"], full_name="Ops Media")
    t = await _create(client, ops, type="problem", title="Video bug report")

    up = await client.post(
        f"/dev-tickets/{t['id']}/attachments",
        files={"file": ("bug.mp4", b"video-data", "video/mp4")},
        headers=_headers(ops),
    )
    assert up.status_code == 201
    att_id = up.json()["attachment"]["id"]

    dl_default = await client.get(
        f"/dev-tickets/{t['id']}/attachments/{att_id}/download",
        headers=_headers(ops),
    )
    assert dl_default.headers["content-disposition"].startswith("attachment;")

    dl_inline = await client.get(
        f"/dev-tickets/{t['id']}/attachments/{att_id}/download?inline=true",
        headers=_headers(ops),
    )
    assert dl_inline.headers["content-disposition"].startswith("inline;")
    assert dl_inline.headers["x-content-type-options"] == "nosniff"


@pytest.mark.asyncio
async def test_ticket_links_workflow_docs_and_all_status_reads(client, db):
    ops = await _make_user(db, roles=["operations"], full_name="Ops Links")
    dev = await _make_user(db, roles=["developer"], full_name="Dev Links")
    admin = await _make_user(db, roles=["admin"], full_name="Admin Links")

    doc = PortalDocsArticle(
        id=uuid.uuid4(),
        title="Release walkthrough",
        slug=f"release-{uuid.uuid4().hex[:6]}",
        content_md="# Release",
        status="published",
        visible_roles=[],
        is_all_roles=True,
    )
    db.add(doc)
    await db.flush()

    # Invalid javascript: URL rejected on create
    bad = await client.post(
        "/dev-tickets",
        json={
            "type": "feature",
            "title": "Bad link ticket",
            "description": "Should fail",
            "links": [{"url": "javascript:alert(1)", "label": "XSS"}],
        },
        headers=_headers(ops),
    )
    assert bad.status_code == 400

    # Auto-https prefixing works on create
    created = await client.post(
        "/dev-tickets",
        json={
            "type": "feature",
            "title": "Links and reads flow",
            "description": "Check Loom link",
            "links": [{"url": "example.com/context", "label": "Context"}],
        },
        headers=_headers(ops),
    )
    assert created.status_code == 201, created.text
    tid = created.json()["id"]
    assert created.json()["links"][0]["url"] == "https://example.com/context"
    assert created.json()["links"][0]["is_review"] is False
    assert created.json()["link_count"] == 1

    # Reporter can update context links on their ticket
    updated = await client.patch(
        f"/dev-tickets/{tid}",
        json={
            "links": [
                {"id": created.json()["links"][0]["id"], "url": "https://example.com/context", "label": "Context"},
                {"url": "https://example.com/figma", "label": "Design"},
            ]
        },
        headers=_headers(ops),
    )
    assert updated.status_code == 200, updated.text
    assert len(updated.json()["links"]) == 2

    # Reads are returned for dev/admin even while ticket is still in submitted status
    await client.post(f"/dev-tickets/{tid}/read", headers=_headers(ops))
    dev_detail = (await client.get(f"/dev-tickets/{tid}", headers=_headers(dev))).json()
    assert any(r["user_id"] == str(ops.id) for r in dev_detail["reads"])

    # Moving to under_review attaches docs + review links in the same call
    moved = await client.post(
        f"/dev-tickets/{tid}/workflow",
        json={
            "action": "move",
            "target_status": "under_review",
            "reviewer_user_id": str(admin.id),
            "note": "Ready for check",
            "linked_article_ids": [str(doc.id)],
            "links": [{"url": "loom.com/share/demo123", "label": "Demo video"}],
        },
        headers=_headers(dev),
    )
    assert moved.status_code == 200, moved.text
    md = moved.json()
    assert [a["id"] for a in md["linked_articles"]] == [str(doc.id)]
    review_links = [l for l in md["links"] if l["is_review"]]
    assert len(review_links) == 1
    assert review_links[0]["url"] == "https://loom.com/share/demo123"

    # Reporter cannot drop existing review links when editing their context links
    rep_patch = await client.patch(
        f"/dev-tickets/{tid}",
        json={"links": [{"url": "https://example.com/only-context", "label": "Only context"}]},
        headers=_headers(ops),
    )
    assert rep_patch.status_code == 200, rep_patch.text
    assert any(l["url"] == "https://loom.com/share/demo123" and l["is_review"] for l in rep_patch.json()["links"])
    assert any(l["url"] == "https://example.com/only-context" and not l["is_review"] for l in rep_patch.json()["links"])


@pytest.mark.asyncio
async def test_comment_replies_saved_labels_and_reviewer_notifications(client, db, monkeypatch):
    import app.services.dev_tickets.common as common_mod

    dispatched: list[dict] = []

    async def fake_dispatch(arq_redis, *, event, ticket_id, recipient_ids, extra=None):
        dispatched.append(
            {
                "event": event,
                "ticket_id": str(ticket_id),
                "recipient_ids": [str(r) for r in recipient_ids],
                "extra": extra or {},
            }
        )

    monkeypatch.setattr(common_mod, "dispatch_event", fake_dispatch)
    # engagement.py imported dispatch_event directly
    import app.services.dev_tickets.engagement as eng_mod

    monkeypatch.setattr(eng_mod, "dispatch_event", fake_dispatch)

    ops = await _make_user(db, roles=["operations"], full_name="Ops Owner")
    dev = await _make_user(db, roles=["developer"], full_name="Dev One")
    admin = await _make_user(db, roles=["admin"], full_name="Boss Admin")

    ticket = await _create(client, ops, type="feature", title="Threaded reply & labels")
    tid = ticket["id"]

    # Preset stage labels + custom saved labels
    labels_initial = (await client.get("/dev-tickets/labels", headers=_headers(dev))).json()
    for preset in ("Research", "Design", "Implementation", "Testing", "Documentation"):
        assert preset in labels_initial

    await client.patch(
        f"/dev-tickets/{tid}",
        json={"labels": ["Research", "Backend Refactor", "changes-required"]},
        headers=_headers(dev),
    )
    labels_after = (await client.get("/dev-tickets/labels", headers=_headers(dev))).json()
    assert "Backend Refactor" in labels_after
    assert "changes-required" not in labels_after

    # Move to under_review with admin as reviewer
    moved = await client.post(
        f"/dev-tickets/{tid}/workflow",
        json={
            "action": "move",
            "target_status": "under_review",
            "reviewer_user_id": str(admin.id),
            "note": "Ready for review",
        },
        headers=_headers(dev),
    )
    assert moved.status_code == 200, moved.text

    # Boss submits review feedback (creates one public comment)
    dispatched.clear()
    reviewed = await client.post(
        f"/dev-tickets/{tid}/review",
        json={"decision": "changes_required", "feedback_note": "Why did we change this?"},
        headers=_headers(admin),
    )
    assert reviewed.status_code == 200, reviewed.text
    comments = reviewed.json()["comments"]
    assert len(comments) == 1
    assert comments[0]["is_internal"] is False
    parent_id = comments[0]["id"]

    # Dev replies directly to the boss's review comment -> boss MUST be notified!
    dispatched.clear()
    rep = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={
            "body": "Because Ops requested that flow.",
            "is_internal": False,
            "parent_comment_id": parent_id,
        },
        headers=_headers(dev),
    )
    assert rep.status_code == 201, rep.text
    rep_json = rep.json()
    assert rep_json["parent_comment_id"] == parent_id
    assert rep_json["parent_author_name"] == "Boss Admin"
    assert "Why did we change this?" in (rep_json["parent_body_preview"] or "")

    assert any(
        d["event"] == "public_comment"
        and str(admin.id) in d["recipient_ids"]
        and d["extra"].get("is_reply") is True
        for d in dispatched
    )

    # Admin posts a public follow-up on Ops's ticket -> dev MUST be notified!
    dispatched.clear()
    boss_q = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "Makes sense, can you check mobile too?", "is_internal": False},
        headers=_headers(admin),
    )
    assert boss_q.status_code == 201
    assert any(
        d["event"] == "public_comment" and str(dev.id) in d["recipient_ids"]
        for d in dispatched
    )

    # Internal comment notifies other devs/admins even with zero assignees
    dispatched.clear()
    internal_c = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={"body": "Checking mobile Safari CSS", "is_internal": True},
        headers=_headers(dev),
    )
    assert internal_c.status_code == 201
    assert any(
        d["event"] == "internal_comment" and str(admin.id) in d["recipient_ids"]
        for d in dispatched
    )

    # Reporter cannot reply to an internal comment (404)
    blocked = await client.post(
        f"/dev-tickets/{tid}/comments",
        json={
            "body": "Trying to peek",
            "is_internal": False,
            "parent_comment_id": internal_c.json()["id"],
        },
        headers=_headers(ops),
    )
    assert blocked.status_code == 404


# ── Dev Backlog sticky notes ─────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_dev_sticky_notes_crud_and_guards(client, db):
    dev = await _make_user(db, roles=["developer"], full_name="Dev Sticky")
    admin = await _make_user(db, roles=["admin"], full_name="Admin Sticky")
    student = await _make_user(db, roles=["student"], full_name="Student Sticky")

    # Non-dev/non-admin blocked
    assert (
        await client.get("/dev-tickets/sticky-notes", headers=_headers(student))
    ).status_code == 403
    assert (
        await client.post(
            "/dev-tickets/sticky-notes",
            json={"body": "nope", "color": "lime"},
            headers=_headers(student),
        )
    ).status_code == 403

    # Invalid color rejected
    assert (
        await client.post(
            "/dev-tickets/sticky-notes",
            json={"body": "bad color", "color": "neon_purple"},
            headers=_headers(dev),
        )
    ).status_code == 422

    # Create
    created = await client.post(
        "/dev-tickets/sticky-notes",
        json={"body": "Check deploy tonight", "color": "lime"},
        headers=_headers(dev),
    )
    assert created.status_code == 201, created.text
    note_id = created.json()["id"]
    assert created.json()["color"] == "lime"
    assert created.json()["body"] == "Check deploy tonight"

    # Admin sees shared note & edits body + color
    listed = await client.get("/dev-tickets/sticky-notes", headers=_headers(admin))
    assert listed.status_code == 200
    assert any(n["id"] == note_id for n in listed.json())

    updated = await client.patch(
        f"/dev-tickets/sticky-notes/{note_id}",
        json={"body": "Deploy verified", "color": "green"},
        headers=_headers(admin),
    )
    assert updated.status_code == 200
    assert updated.json()["body"] == "Deploy verified"
    assert updated.json()["color"] == "green"

    # Delete
    deleted = await client.delete(
        f"/dev-tickets/sticky-notes/{note_id}", headers=_headers(dev)
    )
    assert deleted.status_code == 204
    assert (
        await client.delete(
            f"/dev-tickets/sticky-notes/{note_id}", headers=_headers(dev)
        )
    ).status_code == 404



