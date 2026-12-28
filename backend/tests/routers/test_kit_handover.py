"""Kit handover end-to-end tests: template photos, LMS authoring/forking,
student QR/label lookup + soft duplicate warning, team-shared completion,
mid-program issue updates, datasheet gate, and cohort ops shortcuts."""

from __future__ import annotations

import uuid

import pytest
from fastapi import status as http_status
from sqlalchemy import select

from app.core.security import create_access_token
from app.models.inventory.item import Item
from app.models.inventory.kit import Kit
from app.models.inventory.kit_template import KitTemplate, KitTemplateItem
from app.models.inventory.location import Location
from app.models.inventory.warehouse import Warehouse
from app.models.lms.program import (
    LmsProgram,
    LmsProgramAssignment,
    LmsProgramItem,
    LmsProgramTeamItemProgress,
)
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.team import Team, TeamMember
from app.models.user import User
from app.services import storage
from app.services.lms.program import fork_cohort_override

pytestmark = pytest.mark.asyncio

TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)


async def _user(db, *, roles=None, name="Test User") -> User:
    user = User(
        id=uuid.uuid4(),
        full_name=name,
        email=f"kithandover-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",
        roles=list(roles) if roles else ["student"],
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _seed_inventory(db, *, with_datasheet: bool = True):
    loc = Location(id=uuid.uuid4(), name=f"HQ-{uuid.uuid4().hex[:6]}", country="AE")
    db.add(loc)
    await db.flush()
    wh = Warehouse(id=uuid.uuid4(), location_id=loc.id, name="Main WH")
    db.add(wh)
    await db.flush()
    tpl = KitTemplate(id=uuid.uuid4(), name="SatKit v1", code=f"SK{uuid.uuid4().hex[:6].upper()}")
    db.add(tpl)
    await db.flush()

    ds_bucket = None
    ds_path = None
    if with_datasheet:
        ds_bucket = "item-datasheets"
        ds_path = f"items/{uuid.uuid4()}/spec.pdf"
        await storage.upload_to_path(ds_bucket, ds_path, b"%PDF-1.4 spec", "application/pdf")

    item = Item(
        id=uuid.uuid4(),
        name=f"CDHS Board {uuid.uuid4().hex[:6]}",
        category="board",
        datasheet_bucket=ds_bucket,
        datasheet_path=ds_path,
    )
    db.add(item)
    await db.flush()
    db.add(KitTemplateItem(id=uuid.uuid4(), template_id=tpl.id, item_id=item.id, required_qty=1))

    kit_token = uuid.uuid4().hex + uuid.uuid4().hex
    kit = Kit(
        id=uuid.uuid4(),
        template_id=tpl.id,
        label=f"SP-{tpl.code}-0001",
        public_token=kit_token,
        status="working",
        current_location_id=loc.id,
        current_warehouse_id=wh.id,
    )
    db.add(kit)
    await db.flush()
    return tpl, item, kit


async def _seed_cohort_program(db, *, scope="team", allow_datasheets=True, tpl_id=None):
    program = Program(
        id=uuid.uuid4(),
        code=f"KH-{uuid.uuid4().hex[:6].upper()}",
        name="CubeSat Camp",
        program_type="workshop",
        pricing_model="free",
    )
    db.add(program)
    await db.flush()
    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=program.id,
        name="Cohort A",
        status="running",
    )
    db.add(cohort)
    await db.flush()
    lms_prog = LmsProgram(id=uuid.uuid4(), program_id=program.id, name="CubeSat Checklist")
    db.add(lms_prog)
    await db.flush()
    step = LmsProgramItem(
        id=uuid.uuid4(),
        owner_type="program",
        owner_id=lms_prog.id,
        position=1,
        item_type="kit_handover",
        title="Kit Check-in",
        scope=scope,
        kit_template_id=tpl_id,
        kit_allow_datasheets=allow_datasheets,
    )
    db.add(step)
    await db.flush()
    return program, cohort, lms_prog, step


async def test_template_reference_photos_upload_list_delete(db, client):
    ops = await _user(db, roles=["operations"], name="Ops")
    tpl, _, _ = await _seed_inventory(db, with_datasheet=False)
    await db.commit()

    upload = await client.post(
        f"/inventory/templates/{tpl.id}/photos",
        headers=_headers(ops),
        data={"caption": "CDHS Bag"},
        files={"file": ("cdhs.png", TINY_PNG, "image/png")},
    )
    assert upload.status_code == http_status.HTTP_201_CREATED, upload.text
    photo_id = upload.json()["id"]
    assert upload.json()["caption"] == "CDHS Bag"
    assert upload.json()["url"]

    detail = await client.get(f"/inventory/templates/{tpl.id}", headers=_headers(ops))
    assert detail.status_code == http_status.HTTP_200_OK
    assert len(detail.json()["reference_photos"]) == 1

    deleted = await client.delete(
        f"/inventory/templates/{tpl.id}/photos/{photo_id}",
        headers=_headers(ops),
    )
    assert deleted.status_code == http_status.HTTP_204_NO_CONTENT

    detail2 = await client.get(f"/inventory/templates/{tpl.id}", headers=_headers(ops))
    assert detail2.json()["reference_photos"] == []


async def test_lms_kit_handover_authoring_and_fork(db, client):
    ops = await _user(db, roles=["operations"], name="Ops")
    facilitator = await _user(db, roles=["facilitator"], name="Fac")
    tpl, _, _ = await _seed_inventory(db, with_datasheet=False)
    _, cohort, lms_prog, _ = await _seed_cohort_program(db, scope="team", tpl_id=tpl.id)
    await db.commit()

    # Facilitator can read lightweight template list without storekeeper role
    tpl_resp = await client.get("/lms/admin/kit-templates", headers=_headers(facilitator))
    assert tpl_resp.status_code == http_status.HTTP_200_OK
    assert any(t["id"] == str(tpl.id) for t in tpl_resp.json())

    # Ops can author a second kit_handover step (return)
    add_resp = await client.post(
        f"/lms/admin/programs/{lms_prog.id}/items",
        headers=_headers(ops),
        json={
            "item_type": "kit_handover",
            "title": "Kit Return",
            "scope": "team",
            "kit_template_id": str(tpl.id),
            "kit_allow_datasheets": False,
        },
    )
    assert add_resp.status_code == http_status.HTTP_201_CREATED, add_resp.text
    assert add_resp.json()["kit_template_name"] == tpl.name
    assert add_resp.json()["kit_allow_datasheets"] is False

    # Forking cohort override preserves kit_template_id and kit_allow_datasheets
    result = await fork_cohort_override(db, cohort_id=cohort.id)
    assert result is not None
    override, _ = result
    forked_items = list((await db.execute(
        select(LmsProgramItem).where(
            LmsProgramItem.owner_type == "cohort_override",
            LmsProgramItem.owner_id == override.id,
        )
    )).scalars().all())
    by_title = {i.title: i for i in forked_items}
    assert by_title["Kit Check-in"].kit_template_id == tpl.id
    assert by_title["Kit Check-in"].kit_allow_datasheets is True
    assert by_title["Kit Return"].kit_allow_datasheets is False


async def test_student_lookup_duplicate_warning_handover_and_report(db, client):
    s1 = await _user(db, name="Alice")
    s2 = await _user(db, name="Bob")
    s3 = await _user(db, name="Charlie")
    tpl, item, kit = await _seed_inventory(db, with_datasheet=True)
    _, cohort, lms_prog, step = await _seed_cohort_program(
        db, scope="team", allow_datasheets=True, tpl_id=tpl.id,
    )

    team_a = Team(id=uuid.uuid4(), name="Team Falcon", cohort_id=cohort.id, created_by=s1.id)
    team_b = Team(id=uuid.uuid4(), name="Team Orion", cohort_id=cohort.id, created_by=s3.id)
    db.add_all([team_a, team_b])
    await db.flush()
    db.add_all([
        TeamMember(team_id=team_a.id, user_id=s1.id),
        TeamMember(team_id=team_a.id, user_id=s2.id),
        TeamMember(team_id=team_b.id, user_id=s3.id),
    ])
    a1 = LmsProgramAssignment(id=uuid.uuid4(), user_id=s1.id, lms_program_id=lms_prog.id, cohort_id=cohort.id)
    a2 = LmsProgramAssignment(id=uuid.uuid4(), user_id=s2.id, lms_program_id=lms_prog.id, cohort_id=cohort.id)
    a3 = LmsProgramAssignment(id=uuid.uuid4(), user_id=s3.id, lms_program_id=lms_prog.id, cohort_id=cohort.id)
    db.add_all([a1, a2, a3])
    await db.commit()

    # Lookup via QR URL and via kit label
    lu_qr = await client.get(
        f"/lms/programs/{a1.id}/kit/lookup",
        params={"q": f"https://portal.spacepoint.ae/k/{kit.public_token}"},
        headers=_headers(s1),
    )
    assert lu_qr.status_code == http_status.HTTP_200_OK, lu_qr.text
    assert lu_qr.json()["kit_id"] == str(kit.id)
    assert lu_qr.json()["duplicate_holders"] == []

    lu_label = await client.get(
        f"/lms/programs/{a1.id}/kit/lookup",
        params={"q": kit.label.lower()},
        headers=_headers(s1),
    )
    assert lu_label.status_code == http_status.HTTP_200_OK

    # Upload handover photo permissively
    photo = await client.post(
        f"/lms/programs/{a1.id}/kit/photos",
        headers=_headers(s1),
        files={"file": ("kit.png", TINY_PNG, "image/png")},
    )
    assert photo.status_code == http_status.HTTP_200_OK, photo.text
    photo_ref = {"bucket": photo.json()["bucket"], "path": photo.json()["path"]}

    # Team Falcon submits handover
    sub = await client.post(
        f"/lms/programs/{a1.id}/items/{step.id}/kit-handover",
        headers=_headers(s1),
        json={"kit_id": str(kit.id), "status": "ok", "comment": "All present", "photos": [photo_ref]},
    )
    assert sub.status_code == http_status.HTTP_200_OK, sub.text
    assert sub.json()["allocation"]["kit_label"] == kit.label
    assert sub.json()["allocation"]["current_state"] == "ok"

    # Team progress row is marked done with updated_by_user_id = s1.id
    tp = (await db.execute(
        select(LmsProgramTeamItemProgress).where(
            LmsProgramTeamItemProgress.item_id == step.id,
            LmsProgramTeamItemProgress.team_id == team_a.id,
        )
    )).scalars().first()
    assert tp is not None and tp.status == "done" and tp.updated_by_user_id == s1.id

    # Teammate s2 sees the same linked kit on their checklist
    s2_state = await client.get(f"/lms/programs/{a2.id}/kit", headers=_headers(s2))
    assert s2_state.status_code == http_status.HTTP_200_OK
    assert s2_state.json()["allocation"]["kit_id"] == str(kit.id)

    # Team Orion gets soft duplicate warning (not blocked!)
    lu_dup = await client.get(
        f"/lms/programs/{a3.id}/kit/lookup",
        params={"q": kit.label},
        headers=_headers(s3),
    )
    assert lu_dup.status_code == http_status.HTTP_200_OK
    assert lu_dup.json()["duplicate_holders"] == ["Team Falcon"]

    sub_dup = await client.post(
        f"/lms/programs/{a3.id}/items/{step.id}/kit-handover",
        headers=_headers(s3),
        json={"kit_id": str(kit.id), "status": "ok", "photos": []},
    )
    assert sub_dup.status_code == http_status.HTTP_200_OK
    assert sub_dup.json()["duplicate_holders"] == ["Team Falcon"]

    # Datasheet URL works when allow_datasheets=True
    ds = await client.get(
        f"/lms/programs/{a1.id}/kit/items/{item.id}/datasheet-url",
        headers=_headers(s1),
    )
    assert ds.status_code == http_status.HTTP_200_OK, ds.text
    assert ds.json()["url"]

    # Mid-program issue update flips current_state to "issue"
    rep = await client.post(
        f"/lms/programs/{a2.id}/kit/report",
        headers=_headers(s2),
        json={"status": "issue", "comment": "CDHS connector bent", "photos": [photo_ref]},
    )
    assert rep.status_code == http_status.HTTP_200_OK
    assert rep.json()["allocation"]["current_state"] == "issue"


async def test_datasheet_gate_blocks_when_disabled(db, client):
    s1 = await _user(db, name="Dana")
    tpl, item, kit = await _seed_inventory(db, with_datasheet=True)
    _, cohort, lms_prog, _ = await _seed_cohort_program(
        db, scope="individual", allow_datasheets=False, tpl_id=tpl.id,
    )
    a1 = LmsProgramAssignment(id=uuid.uuid4(), user_id=s1.id, lms_program_id=lms_prog.id, cohort_id=cohort.id)
    db.add(a1)
    await db.commit()

    ds = await client.get(
        f"/lms/programs/{a1.id}/kit/items/{item.id}/datasheet-url",
        headers=_headers(s1),
    )
    assert ds.status_code == http_status.HTTP_403_FORBIDDEN


async def test_ops_cohort_kits_console_and_shortcuts(db, client):
    ops = await _user(db, roles=["operations"], name="Ops Lead")
    s1 = await _user(db, name="Eve")
    tpl, _, kit = await _seed_inventory(db, with_datasheet=False)
    _, cohort, lms_prog, step = await _seed_cohort_program(
        db, scope="team", allow_datasheets=True, tpl_id=tpl.id,
    )
    team = Team(id=uuid.uuid4(), name="Team Nova", cohort_id=cohort.id, created_by=s1.id)
    db.add(team)
    await db.flush()
    db.add(TeamMember(team_id=team.id, user_id=s1.id))
    a1 = LmsProgramAssignment(id=uuid.uuid4(), user_id=s1.id, lms_program_id=lms_prog.id, cohort_id=cohort.id)
    db.add(a1)
    await db.commit()

    # Ops pre-assigns kit
    assign = await client.put(
        f"/lms/cohorts/{cohort.id}/kits-handover/assign",
        headers=_headers(ops),
        json={"team_id": str(team.id), "kit_id": str(kit.id)},
    )
    assert assign.status_code == http_status.HTTP_200_OK, assign.text

    # Ops manually confirms a missed handover step
    confirm = await client.post(
        f"/lms/cohorts/{cohort.id}/kits-handover/confirm-step",
        headers=_headers(ops),
        json={"program_item_id": str(step.id), "team_id": str(team.id), "kit_id": str(kit.id)},
    )
    assert confirm.status_code == http_status.HTTP_200_OK, confirm.text

    # Student reports issue
    rep = await client.post(
        f"/lms/programs/{a1.id}/kit/report",
        headers=_headers(s1),
        json={"status": "issue", "comment": "Cracked frame", "photos": []},
    )
    assert rep.status_code == http_status.HTTP_200_OK
    issue_log_id = rep.json()["logs"][0]["id"]

    # Overview shows open issue
    ov = await client.get(f"/lms/cohorts/{cohort.id}/kits-handover", headers=_headers(ops))
    assert ov.status_code == http_status.HTTP_200_OK
    assert ov.json()["summary"]["assigned_count"] == 1
    assert ov.json()["summary"]["open_issues_count"] == 1

    # Ops marks kit damaged (also marks log inventory_updated and clears open issue)
    dmg = await client.post(
        f"/lms/cohorts/{cohort.id}/kits-handover/kits/{kit.id}/mark-damaged",
        headers=_headers(ops),
        json={"note": "Verified crack", "log_id": issue_log_id},
    )
    assert dmg.status_code == http_status.HTTP_200_OK
    assert dmg.json()["kit_status"] == "damaged"

    await db.refresh(kit)
    assert kit.status == "damaged"

    ov2 = await client.get(f"/lms/cohorts/{cohort.id}/kits-handover", headers=_headers(ops))
    assert ov2.json()["summary"]["open_issues_count"] == 0


async def test_partner_users_and_partner_runs_are_blocked(db, client):
    from app.models.spine.organization import Organization

    ops = await _user(db, roles=["operations"], name="Ops")
    partner_user = await _user(db, roles=["organization"], name="Partner Owner")
    org = Organization(
        id=uuid.uuid4(),
        name_latin=f"Partner Org {uuid.uuid4().hex[:6]}",
        org_type="school",
        owner_user_id=partner_user.id,
    )
    db.add(org)
    await db.flush()

    # Partner user is blocked from kit templates, kit_handover authoring, and cohort kits console
    tpl_block = await client.get("/lms/admin/kit-templates", headers=_headers(partner_user))
    assert tpl_block.status_code == http_status.HTTP_403_FORBIDDEN

    # SpacePoint-hosted program with a partner-managed cohort run
    sp_prog = Program(
        id=uuid.uuid4(),
        code=f"PR-{uuid.uuid4().hex[:6].upper()}",
        name="Partner Run Program",
        program_type="workshop",
        pricing_model="free",
    )
    db.add(sp_prog)
    await db.flush()
    partner_cohort = Cohort(
        id=uuid.uuid4(),
        program_id=sp_prog.id,
        name="Partner Run",
        status="running",
        organization_id=org.id,
        management_mode="partner",
    )
    b2b_sp_cohort = Cohort(
        id=uuid.uuid4(),
        program_id=sp_prog.id,
        name="SpacePoint B2B Run",
        status="running",
        organization_id=org.id,
        management_mode="spacepoint",
    )
    db.add_all([partner_cohort, b2b_sp_cohort])
    await db.flush()
    lms_prog = LmsProgram(id=uuid.uuid4(), program_id=sp_prog.id, name="Shared Checklist")
    db.add(lms_prog)
    await db.flush()
    await db.commit()

    # Partner user blocked from authoring kit_handover and reading cohort kits
    auth_block = await client.post(
        f"/lms/admin/programs/{lms_prog.id}/items",
        headers=_headers(partner_user),
        json={"item_type": "kit_handover", "title": "Should fail", "scope": "individual"},
    )
    assert auth_block.status_code == http_status.HTTP_403_FORBIDDEN

    cohort_block_partner = await client.get(
        f"/lms/cohorts/{partner_cohort.id}/kits-handover",
        headers=_headers(partner_user),
    )
    assert cohort_block_partner.status_code == http_status.HTTP_403_FORBIDDEN

    # Even SpacePoint ops is blocked on a partner-managed run
    ops_block_partner_run = await client.get(
        f"/lms/cohorts/{partner_cohort.id}/kits-handover",
        headers=_headers(ops),
    )
    assert ops_block_partner_run.status_code == http_status.HTTP_403_FORBIDDEN

    ops_add_block = await client.post(
        f"/lms/admin/cohorts/{partner_cohort.id}/program-override/items",
        headers=_headers(ops),
        json={"item_type": "kit_handover", "title": "Should fail", "scope": "individual"},
    )
    assert ops_add_block.status_code == http_status.HTTP_400_BAD_REQUEST

    # SpacePoint-managed B2B cohort stays accessible to SpacePoint ops
    b2b_ok = await client.get(
        f"/lms/cohorts/{b2b_sp_cohort.id}/kits-handover",
        headers=_headers(ops),
    )
    assert b2b_ok.status_code == http_status.HTTP_200_OK
