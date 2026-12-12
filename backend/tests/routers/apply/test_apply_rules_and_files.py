"""Tests for source_rules, file_upload questions, conditional visibility (including
applicant_age), cycle/delete/hide/option guards, and user_prompt_state.
"""

import json
import uuid
from datetime import date, timedelta

import pytest

from app.core.security import create_access_token, get_password_hash
from app.models.instructors.payment import PortalSetting
from app.models.inventory.city import City
from app.models.user import User


def _headers(user: User, roles: list[str]) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, roles)}"}


async def _make_user(db, *, roles: list[str], birthdate: date | None = None) -> User:
    u = User(
        id=uuid.uuid4(),
        full_name=f"Test {roles[0].title()}",
        email=f"{roles[0]}-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("not-a-real-password"),
        roles=roles,
        status="active",
        birthdate=birthdate,
    )
    db.add(u)
    await db.flush()
    return u


@pytest.mark.asyncio
async def test_age_gated_file_upload_question_and_source_rules(db, client):
    admin = await _make_user(db, roles=["admin"])
    admin_headers = _headers(admin, ["admin"])

    # Enable 16+ internship intake
    db.add(PortalSetting(key="internship_intake_min_age", value="16"))
    await db.flush()

    # Admin creates a file_upload consent question: required for <18 student & public, hidden for instructor
    create_resp = await client.post(
        "/admin/applications/questions",
        headers=admin_headers,
        json={
            "audience": "intern",
            "question_text": "Guardian Consent Form",
            "question_type": "file_upload",
            "options": [],
            "source_rules": {
                "public": "required",
                "student": "required",
                "instructor": "hidden",
            },
            "config": {
                "template_button_label": "Download consent form",
                "upload_button_label": "Upload signed copy",
                "accepted_extensions": [".pdf", ".jpg", ".png"],
                "max_size_mb": 10,
            },
            "condition": {
                "match": "all",
                "rules": [{"source": "applicant_age", "op": "lt", "value": 18}],
            },
        },
    )
    assert create_resp.status_code == 200, create_resp.text
    consent_q = create_resp.json()
    qid = consent_q["id"]
    assert consent_q["question_type"] == "file_upload"
    assert consent_q["source_rules"]["instructor"] == "hidden"

    # Upload template document
    tpl_resp = await client.post(
        f"/admin/applications/questions/{qid}/template",
        headers=admin_headers,
        files={"file": ("SpacePoint-Guardian-Consent.pdf", b"%PDF-1.4 template", "application/pdf")},
    )
    assert tpl_resp.status_code == 200, tpl_resp.text
    assert tpl_resp.json()["config"]["template_filename"] == "SpacePoint-Guardian-Consent.pdf"
    assert tpl_resp.json()["config"]["template_url"]

    # 17-year-old student applying without consent file -> 400
    today = date.today()
    dob_17 = date(today.year - 17, today.month, min(today.day, 28))
    student_17 = await _make_user(db, roles=["student"], birthdate=dob_17)
    s17_headers = _headers(student_17, ["student"])

    missing_file_resp = await client.post(
        "/internship/apply-as-student",
        headers=s17_headers,
        data={"payload": json.dumps({"answers": {}})},
    )
    assert missing_file_resp.status_code == 400
    assert "Guardian Consent Form" in missing_file_resp.json()["detail"]

    # 17-year-old student applying WITH consent file (and no university/student_id!) -> 201
    ok_17_resp = await client.post(
        "/internship/apply-as-student",
        headers=s17_headers,
        data={"payload": json.dumps({"answers": {}})},
        files={f"file_{qid}": ("signed_consent.pdf", b"%PDF-1.4 signed", "application/pdf")},
    )
    assert ok_17_resp.status_code == 201, ok_17_resp.text
    details = ok_17_resp.json()["details"]
    assert details["answers"][qid]["filename"] == "signed_consent.pdf"

    # 19-year-old student applying WITHOUT consent file -> 201 (condition <18 is false)
    dob_19 = date(today.year - 19, today.month, min(today.day, 28))
    student_19 = await _make_user(db, roles=["student"], birthdate=dob_19)
    s19_headers = _headers(student_19, ["student"])
    ok_19_resp = await client.post(
        "/internship/apply-as-student",
        headers=s19_headers,
        data={"payload": json.dumps({"answers": {}})},
    )
    assert ok_19_resp.status_code == 201, ok_19_resp.text

    # Public applicant WITHOUT birthdate -> blocked because age-gated question exists
    city = City(id=uuid.uuid4(), name=f"Dubai-{uuid.uuid4().hex[:6]}", country="AE")
    db.add(city)
    await db.flush()
    no_dob_resp = await client.post(
        "/apply/intern",
        data={
            "full_name": "Public Minor",
            "email": f"pub-{uuid.uuid4().hex[:6]}@example.com",
            "password": "password123",
            "country": "AE",
            "city_id": str(city.id),
            "nationality": "UAE",
        },
        files={"cv": ("cv.pdf", b"%PDF-1.4 cv", "application/pdf")},
    )
    assert no_dob_resp.status_code == 400
    assert "Date of birth" in no_dob_resp.json()["detail"]


@pytest.mark.asyncio
async def test_condition_cycle_and_dependency_guards(db, client):
    admin = await _make_user(db, roles=["admin"])
    headers = _headers(admin, ["admin"])

    root_resp = await client.post(
        "/admin/applications/questions",
        headers=headers,
        json={
            "audience": "intern",
            "question_text": "Do you have prior robotics experience?",
            "question_type": "radio",
            "options": ["Yes", "No"],
            "source_rules": {"public": "required", "student": "required", "instructor": "optional"},
        },
    )
    assert root_resp.status_code == 200
    root_id = root_resp.json()["id"]

    child_resp = await client.post(
        "/admin/applications/questions",
        headers=headers,
        json={
            "audience": "intern",
            "question_text": "Describe your robotics project",
            "question_type": "text",
            "options": [],
            "source_rules": {"public": "required", "student": "required", "instructor": "optional"},
            "condition": {
                "match": "all",
                "rules": [{"source": "question", "question_id": root_id, "op": "eq", "value": "Yes"}],
            },
        },
    )
    assert child_resp.status_code == 200
    child_id = child_resp.json()["id"]

    # Cycle check: making root depend on child must 400
    cycle_resp = await client.patch(
        f"/admin/applications/questions/{root_id}",
        headers=headers,
        json={
            "condition": {
                "match": "all",
                "rules": [{"source": "question", "question_id": child_id, "op": "not_empty"}],
            }
        },
    )
    assert cycle_resp.status_code == 400

    # Hiding root for "student" while child depends on it -> 409 with blocker
    hide_resp = await client.patch(
        f"/admin/applications/questions/{root_id}",
        headers=headers,
        json={"source_rules": {"public": "required", "student": "hidden", "instructor": "optional"}},
    )
    assert hide_resp.status_code == 409
    assert hide_resp.json()["detail"]["blockers"][0]["id"] == child_id

    # Deleting root without force -> 409 with blocker
    del_resp = await client.delete(f"/admin/applications/questions/{root_id}", headers=headers)
    assert del_resp.status_code == 409
    assert del_resp.json()["detail"]["blockers"][0]["id"] == child_id

    # Deleting root with force=true strips child's condition and deletes root
    force_del = await client.delete(f"/admin/applications/questions/{root_id}?force=true", headers=headers)
    assert force_del.status_code == 200

    cfg_after = await client.get("/admin/applications/form-config/intern", headers=headers)
    child_after = next(q for q in cfg_after.json()["questions"] if q["id"] == child_id)
    assert child_after["condition"] is None


@pytest.mark.asyncio
async def test_user_prompt_state_lifecycle(db, client):
    student = await _make_user(db, roles=["student"], birthdate=date(2009, 5, 1))
    headers = _headers(student, ["student"])
    key = "internship_interest_v1"

    s0 = await client.get(f"/me/prompt-state/{key}", headers=headers)
    assert s0.status_code == 200
    assert s0.json()["shown"] is False

    s1 = await client.post(f"/me/prompt-state/{key}/shown", headers=headers)
    assert s1.status_code == 200
    assert s1.json()["first_shown_at"] is not None

    s2 = await client.post(f"/me/prompt-state/{key}/respond", headers=headers, json={"answer": "yes"})
    assert s2.status_code == 200
    assert s2.json()["answer"] == "yes"

    s3 = await client.post(f"/me/prompt-state/{key}/complete", headers=headers)
    assert s3.status_code == 200
    assert s3.json()["completed_at"] is not None
