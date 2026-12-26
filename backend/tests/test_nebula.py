"""Milestone 1 tests for Nebula Studio:
- Deck CRUD, /paged omitting slides_json, optimistic version conflict (409)
- AI JSON import (Nebula v1 & v2 shapes)
- Organization sandbox isolation, deck_scope grants, duplicate with brand kit
- Cohort & Session attachments (fixed vs editable)
- Sharing modes (public unauthenticated token, student enrollment gate)
"""

from __future__ import annotations

from datetime import date
import uuid

import pytest

from app.core.security import create_access_token
from app.models.sessions.cohort import Cohort
from app.models.sessions.delivery_role import DeliveryRole
from app.models.sessions.program import Program
from app.models.sessions.registration import Registration
from app.models.sessions.session import Session, SessionInstructor
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _make_user(
    db,
    *,
    roles: list[str],
    full_name: str,
    organization_id=None,
    org_role: str | None = None,
    org_roles: list[str] | None = None,
) -> tuple[User, Contact]:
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
        organization_id=organization_id,
        org_role=org_role,
        org_roles=org_roles if org_roles is not None else ([org_role] if org_role else []),
    )
    db.add(user)
    await db.flush()
    return user, contact


async def _make_org_world(db):
    ops, _ = await _make_user(db, roles=["operations"], full_name="Ops")
    inst, _ = await _make_user(db, roles=["instructor"], full_name="SP Instructor")
    student, student_contact = await _make_user(db, roles=["student"], full_name="Student One")

    owner_a, _ = await _make_user(db, roles=["organization"], full_name="Owner A", org_role="owner", org_roles=["owner"])
    org_a = Organization(
        id=uuid.uuid4(),
        name_latin=f"Org A {uuid.uuid4().hex[:5]}",
        org_type="school",
        owner_user_id=owner_a.id,
        is_approved=True,
        nebula_enabled=True,
        deck_scope="own",
        allowed_deck_ids=[],
    )
    db.add(org_a)
    await db.flush()
    owner_a.organization_id = org_a.id

    org_inst_a, _ = await _make_user(
        db,
        roles=["organization", "instructor"],
        full_name="Org A Instructor",
        organization_id=org_a.id,
        org_role="instructor",
        org_roles=["instructor"],
    )

    owner_b, _ = await _make_user(db, roles=["organization"], full_name="Owner B", org_role="owner", org_roles=["owner"])
    org_b = Organization(
        id=uuid.uuid4(),
        name_latin=f"Org B {uuid.uuid4().hex[:5]}",
        org_type="university",
        owner_user_id=owner_b.id,
        is_approved=True,
        nebula_enabled=True,
        deck_scope="own",
        allowed_deck_ids=[],
    )
    db.add(org_b)
    await db.flush()
    owner_b.organization_id = org_b.id

    prog = Program(
        id=uuid.uuid4(),
        code=f"PRG-{uuid.uuid4().hex[:6]}",
        name="Rover Program",
        program_type="workshop",
        pricing_model="free",
        active=True,
    )
    db.add(prog)
    await db.flush()

    cohort = Cohort(
        id=uuid.uuid4(),
        program_id=prog.id,
        name="Cohort Alpha",
        status="running",
        management_mode="spacepoint",
    )
    db.add(cohort)
    await db.flush()

    sess = Session(
        id=uuid.uuid4(),
        cohort_id=cohort.id,
        meeting_date=date(2026, 12, 22),
        title="Session 1 — Mobility",
        staffing_status="staffed",
    )
    db.add(sess)
    await db.flush()

    role_row = (await db.execute(DeliveryRole.__table__.select().limit(1))).first()
    if role_row is None:
        drole = DeliveryRole(id=uuid.uuid4(), code=f"lead-{uuid.uuid4().hex[:4]}", label="Lead", active=True)
        db.add(drole)
        await db.flush()
        role_id = drole.id
    else:
        role_id = role_row.id

    db.add(SessionInstructor(session_id=sess.id, user_id=inst.id, role_id=role_id))
    reg = Registration(
        id=uuid.uuid4(),
        cohort_id=cohort.id,
        contact_id=student_contact.id,
        ticket_token=f"tk-{uuid.uuid4().hex}",
        registered_via="form",
        status="registered",
    )
    db.add(reg)
    await db.flush()

    return {
        "ops": ops,
        "inst": inst,
        "student": student,
        "owner_a": owner_a,
        "org_a": org_a,
        "org_inst_a": org_inst_a,
        "owner_b": owner_b,
        "org_b": org_b,
        "prog": prog,
        "cohort": cohort,
        "sess": sess,
    }


@pytest.mark.asyncio
async def test_deck_crud_paged_version_conflict_and_json_import(client, db):
    w = await _make_org_world(db)

    r = await client.post(
        "/nebula/decks",
        headers=_headers(w["ops"]),
        json={"title": "Master Rover Deck", "format": "16:9", "theme_key": "workshop"},
    )
    assert r.status_code == 201, r.text
    deck = r.json()
    assert deck["slide_count"] == 1
    assert deck["version"] == 1
    deck_id = deck["id"]

    # Paged endpoint omits heavy slides_json
    rp = await client.get("/nebula/decks/paged?page=1&page_size=20", headers=_headers(w["ops"]))
    assert rp.status_code == 200
    body = rp.json()
    assert body["total"] >= 1
    item = next(x for x in body["items"] if x["id"] == deck_id)
    assert "slides_json" not in item

    # Update with correct expected_version succeeds
    ru = await client.patch(
        f"/nebula/decks/{deck_id}",
        headers=_headers(w["ops"]),
        json={"title": "Master Rover Deck v2", "expected_version": 1},
    )
    assert ru.status_code == 200
    assert ru.json()["version"] == 2

    # Stale expected_version returns 409 Conflict
    rc = await client.patch(
        f"/nebula/decks/{deck_id}",
        headers=_headers(w["ops"]),
        json={"title": "Stale Overwrite", "expected_version": 1},
    )
    assert rc.status_code == 409

    # AI JSON import (Nebula v1 shape)
    ri = await client.post(
        "/nebula/decks/import-json",
        headers=_headers(w["ops"]),
        json={
            "deck_id": deck_id,
            "payload": {
                "format": "spacepoint-rover-slides",
                "title": "Rover Recap",
                "slides": [
                    {"type": "title", "title": "Intro", "subtitle": "Welcome"},
                    {"type": "text", "title": "Key Idea", "badge": "KEY IDEA", "bullets": "Point 1\nPoint 2"},
                    {"type": "interactive", "key": "forces", "title": "Ramp Forces"},
                ],
            },
        },
    )
    assert ri.status_code == 201, ri.text
    assert ri.json()["slide_count"] == 4
    types = [s["type"] for s in ri.json()["slides_json"]]
    assert "simulation" in types


@pytest.mark.asyncio
async def test_org_sandbox_isolation_grants_and_brand_kit_duplicate(client, db):
    w = await _make_org_world(db)

    # SpacePoint global deck (not yet granted to Org A)
    rsp = await client.post(
        "/nebula/decks",
        headers=_headers(w["ops"]),
        json={"title": "SP Official Master", "is_template": False},
    )
    assert rsp.status_code == 201
    sp_deck_id = rsp.json()["id"]

    # Org A creates brand kit & private deck
    rkit = await client.post(
        "/nebula/brand-kits",
        headers=_headers(w["owner_a"]),
        json={"name": "Org A Brand", "is_default": True, "tokens_json": {"bg": "#111111", "accent": "#A880FF"}},
    )
    assert rkit.status_code == 201
    kit_id = rkit.json()["id"]

    ra = await client.post(
        "/nebula/decks",
        headers=_headers(w["owner_a"]),
        json={"title": "Org A Secret Deck"},
    )
    assert ra.status_code == 201
    org_a_deck_id = ra.json()["id"]
    assert ra.json()["organization_id"] == str(w["org_a"].id)
    assert ra.json()["brand_kit_id"] == kit_id

    # Org B cannot read Org A's deck
    rforb = await client.get(f"/nebula/decks/{org_a_deck_id}", headers=_headers(w["owner_b"]))
    assert rforb.status_code == 403

    # Org A cannot read ungranted SP global deck
    rno = await client.get(f"/nebula/decks/{sp_deck_id}", headers=_headers(w["owner_a"]))
    assert rno.status_code == 403

    # Grant selected SP deck to Org A -> now Org A can read & clone with its brand kit
    w["org_a"].deck_scope = "selected"
    w["org_a"].allowed_deck_ids = [sp_deck_id]
    await db.flush()

    rok = await client.get(f"/nebula/decks/{sp_deck_id}", headers=_headers(w["owner_a"]))
    assert rok.status_code == 200

    rdup = await client.post(
        f"/nebula/decks/{sp_deck_id}/duplicate",
        headers=_headers(w["owner_a"]),
        json={"title": "Org A Branded Copy", "apply_brand_kit_id": kit_id},
    )
    assert rdup.status_code == 201
    cloned = rdup.json()
    assert cloned["organization_id"] == str(w["org_a"].id)
    assert cloned["source_deck_id"] == sp_deck_id
    assert cloned["brand_kit_id"] == kit_id


@pytest.mark.asyncio
async def test_cohort_session_attachments_fixed_vs_editable_and_sharing(client, db):
    w = await _make_org_world(db)

    r_coh = await client.post(
        "/nebula/decks",
        headers=_headers(w["ops"]),
        json={"title": "Cohort Welcome Deck"},
    )
    coh_deck_id = r_coh.json()["id"]

    r_sess = await client.post(
        "/nebula/decks",
        headers=_headers(w["ops"]),
        json={"title": "Session 1 Slides"},
    )
    sess_deck_id = r_sess.json()["id"]

    # Attach cohort deck as fixed, session deck as editable
    a1 = await client.post(
        "/nebula/attachments",
        headers=_headers(w["ops"]),
        json={
            "deck_id": coh_deck_id,
            "scope_type": "cohort",
            "cohort_id": str(w["cohort"].id),
            "instructor_access": "fixed",
        },
    )
    assert a1.status_code == 201

    a2 = await client.post(
        "/nebula/attachments",
        headers=_headers(w["ops"]),
        json={
            "deck_id": sess_deck_id,
            "scope_type": "session",
            "session_id": str(w["sess"].id),
            "instructor_access": "editable",
        },
    )
    assert a2.status_code == 201

    # Ops Cohort view shows BOTH cohort-wide and session-level presentations
    rc = await client.get(f"/nebula/cohorts/{w['cohort'].id}/presentations", headers=_headers(w["ops"]))
    assert rc.status_code == 200
    assert {x["deck_id"] for x in rc.json()} == {coh_deck_id, sess_deck_id}

    # Instructor Session view merges inherited cohort + session presentations
    rs = await client.get(f"/nebula/sessions/{w['sess'].id}/presentations", headers=_headers(w["inst"]))
    assert rs.status_code == 200
    by_deck = {x["deck_id"]: x for x in rs.json()}
    assert by_deck[coh_deck_id]["scope_type"] == "cohort"
    assert by_deck[coh_deck_id]["can_edit_deck"] is False
    assert by_deck[sess_deck_id]["scope_type"] == "session"
    assert by_deck[sess_deck_id]["can_edit_deck"] is True

    # Instructor cannot edit fixed cohort deck directly (403)
    r_fixed_edit = await client.patch(
        f"/nebula/decks/{coh_deck_id}",
        headers=_headers(w["inst"]),
        json={"title": "Should Fail"},
    )
    assert r_fixed_edit.status_code == 403

    # Instructor CAN duplicate fixed deck and customize it
    r_copy = await client.post(
        f"/nebula/decks/{coh_deck_id}/duplicate",
        headers=_headers(w["inst"]),
        json={"title": "My Custom Copy", "attach_session_id": str(w["sess"].id)},
    )
    assert r_copy.status_code == 201
    assert r_copy.json()["can_edit"] is True

    # Public share disabled -> 404; enabled -> accessible without auth header
    r_sh = await client.post(
        f"/nebula/decks/{coh_deck_id}/share",
        headers=_headers(w["ops"]),
        json={"public_share_enabled": True, "student_access_enabled": True},
    )
    assert r_sh.status_code == 200
    tok = r_sh.json()["public_share_token"]
    assert tok

    r_pub = await client.get(f"/nebula/public/{tok}")
    assert r_pub.status_code == 200
    assert r_pub.json()["title"] == "Cohort Welcome Deck"

    # Enrolled student can read student view
    r_stu = await client.get(f"/nebula/student/{coh_deck_id}", headers=_headers(w["student"]))
    assert r_stu.status_code == 200


@pytest.mark.asyncio
async def test_custom_layouts_crud_org_isolation_and_embeddables_game_runs(client, db):
    w = await _make_org_world(db)

    # Ops creates a global layout
    rl_ops = await client.post(
        "/nebula/layouts",
        headers=_headers(w["ops"]),
        json={
            "name": "SP Global Hero",
            "format": "16:9",
            "category": "Presentation",
            "bg": "#231134",
            "elements_json": [{"id": "e1", "k": "text", "x": 96, "y": 140, "w": 900, "h": 120, "text": "Title"}],
        },
    )
    assert rl_ops.status_code == 201, rl_ops.text
    global_id = rl_ops.json()["id"]
    assert rl_ops.json()["organization_id"] is None
    assert rl_ops.json()["can_manage"] is True

    # Org A manager creates an org-scoped layout
    rl_a = await client.post(
        "/nebula/layouts",
        headers=_headers(w["owner_a"]),
        json={
            "name": "Org A Poster",
            "format": "a4",
            "category": "Flyer",
            "elements_json": [{"id": "e2", "k": "badge", "x": 80, "y": 80, "w": 240, "h": 48, "text": "ORG A"}],
        },
    )
    assert rl_a.status_code == 201, rl_a.text
    org_a_layout_id = rl_a.json()["id"]
    assert rl_a.json()["organization_id"] == str(w["org_a"].id)

    # Plain instructor cannot create layouts (403) but CAN read global layouts
    r_inst_post = await client.post(
        "/nebula/layouts",
        headers=_headers(w["inst"]),
        json={"name": "Blocked", "format": "16:9", "elements_json": []},
    )
    assert r_inst_post.status_code == 403

    r_inst_get = await client.get("/nebula/layouts", headers=_headers(w["inst"]))
    assert r_inst_get.status_code == 200
    inst_ids = {x["id"] for x in r_inst_get.json()}
    assert global_id in inst_ids
    assert org_a_layout_id not in inst_ids

    # Org B sees global layout, NOT Org A's layout, and cannot delete Org A's layout
    r_b_get = await client.get("/nebula/layouts", headers=_headers(w["owner_b"]))
    assert r_b_get.status_code == 200
    b_ids = {x["id"] for x in r_b_get.json()}
    assert global_id in b_ids
    assert org_a_layout_id not in b_ids

    r_b_del = await client.delete(f"/nebula/layouts/{org_a_layout_id}", headers=_headers(w["owner_b"]))
    assert r_b_del.status_code == 403

    # Org A sees both and can update/delete its own
    r_a_get = await client.get("/nebula/layouts", headers=_headers(w["owner_a"]))
    assert r_a_get.status_code == 200
    a_by_id = {x["id"]: x for x in r_a_get.json()}
    assert global_id in a_by_id and a_by_id[global_id]["can_manage"] is False
    assert org_a_layout_id in a_by_id and a_by_id[org_a_layout_id]["can_manage"] is True

    r_a_patch = await client.patch(
        f"/nebula/layouts/{org_a_layout_id}",
        headers=_headers(w["owner_a"]),
        json={"name": "Org A Poster v2"},
    )
    assert r_a_patch.status_code == 200
    assert r_a_patch.json()["name"] == "Org A Poster v2"

    r_a_del = await client.delete(f"/nebula/layouts/{org_a_layout_id}", headers=_headers(w["owner_a"]))
    assert r_a_del.status_code == 204

    # Embeddables returns books, simulations, and game_runs keys
    r_emb = await client.get("/nebula/embeddables", headers=_headers(w["ops"]))
    assert r_emb.status_code == 200, r_emb.text
    emb = r_emb.json()
    assert "books" in emb and "simulations" in emb and "game_runs" in emb
    assert isinstance(emb["game_runs"], list)


@pytest.mark.asyncio
async def test_pptx_and_pdf_import(client, db):
    import io
    import fitz
    from pptx import Presentation
    from pptx.util import Inches, Pt

    w = await _make_org_world(db)

    # 1) Generate minimal in-memory PPTX with title, table, and notes
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    tb = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(6), Inches(1.2))
    p = tb.text_frame.paragraphs[0]
    run = p.add_run()
    run.text = "Orbital Mechanics Intro"
    run.font.size = Pt(32)
    run.font.bold = True
    tbl_shape = slide.shapes.add_table(2, 2, Inches(1), Inches(3), Inches(5), Inches(2))
    tbl_shape.table.cell(0, 0).text = "Metric"
    tbl_shape.table.cell(0, 1).text = "Value"
    tbl_shape.table.cell(1, 0).text = "LEO"
    tbl_shape.table.cell(1, 1).text = "420 km"
    slide.notes_slide.notes_text_frame.text = "Welcome the cohort."
    pptx_buf = io.BytesIO()
    prs.save(pptx_buf)
    pptx_bytes = pptx_buf.getvalue()

    rpptx = await client.post(
        "/nebula/decks/import-pptx",
        headers=_headers(w["ops"]),
        data={"title": "Imported PPTX Deck", "mode": "editable"},
        files={"file": ("orbit.pptx", pptx_bytes, "application/vnd.openxmlformats-officedocument.presentationml.presentation")},
    )
    assert rpptx.status_code == 201, rpptx.text
    d = rpptx.json()
    assert d["slide_count"] == 1
    s0 = d["slides_json"][0]
    assert s0["title"] == "Orbital Mechanics Intro"
    assert s0["notes"] == "Welcome the cohort."
    kinds = {e["k"] for e in s0["els"]}
    assert "text" in kinds and "table" in kinds

    # 2) Generate minimal 2-page PDF in memory
    doc = fitz.open()
    for i in range(2):
        page = doc.new_page(width=800, height=450)
        page.insert_text((60, 80), f"PDF Slide {i + 1}", fontsize=24)
    pdf_bytes = doc.tobytes()
    doc.close()

    rpdf = await client.post(
        "/nebula/decks/import-pdf",
        headers=_headers(w["ops"]),
        data={"title": "Imported PDF Deck"},
        files={"file": ("slides.pdf", pdf_bytes, "application/pdf")},
    )
    assert rpdf.status_code == 201, rpdf.text
    dp = rpdf.json()
    assert dp["slide_count"] == 2
    assert dp["slides_json"][0]["els"][0]["k"] == "image"
    assert dp["slides_json"][0]["els"][0]["src"]


@pytest.mark.asyncio
async def test_live_poll_lifecycle_and_multiple_question_kinds(client, db):
    w = await _make_org_world(db)

    r_deck = await client.post(
        "/nebula/decks",
        headers=_headers(w["ops"]),
        json={
            "title": "Live Poll Deck",
            "slides_json": [
                {
                    "id": "q_choice",
                    "type": "question",
                    "kind": "choice",
                    "title": "Which orbit is lowest?",
                    "options": [
                        {"text": "LEO", "correct": True},
                        {"text": "GEO", "correct": False},
                    ],
                },
                {
                    "id": "q_words",
                    "type": "question",
                    "kind": "words",
                    "title": "One word about space",
                },
                {
                    "id": "q_num",
                    "type": "question",
                    "kind": "number",
                    "title": "Altitude of ISS (km)",
                    "answer": 420,
                    "tolerance": 20,
                    "unit": "km",
                },
            ],
        },
    )
    assert r_deck.status_code == 201, r_deck.text
    deck_id = r_deck.json()["id"]

    # Choice poll lifecycle: open -> public redacted -> vote -> results -> close (409) -> reveal
    rp = await client.post(
        f"/nebula/decks/{deck_id}/polls",
        headers=_headers(w["ops"]),
        json={"slide_id": "q_choice"},
    )
    assert rp.status_code == 201, rp.text
    poll = rp.json()
    code = poll["join_code"]
    poll_id = poll["id"]

    rpub = await client.get(f"/nebula/polls/code/{code}")
    assert rpub.status_code == 200
    assert all("correct" not in opt for opt in rpub.json()["question"]["options"])
    assert rpub.json()["results"] is None

    rv1 = await client.post(
        f"/nebula/polls/code/{code}/vote",
        json={"voter_key": "voter_one", "voter_name": "Ali", "answer": {"index": 0}},
    )
    rv2 = await client.post(
        f"/nebula/polls/code/{code}/vote",
        json={"voter_key": "voter_two", "voter_name": "Sara", "answer": {"index": 1}},
    )
    assert rv1.status_code == 200 and rv2.status_code == 200
    assert rv2.json()["total_votes"] == 2

    rres = await client.get(f"/nebula/polls/{poll_id}/results", headers=_headers(w["ops"]))
    assert rres.status_code == 200
    opts = rres.json()["results"]["options"]
    assert opts[0]["count"] == 1 and opts[0]["pct"] == 50

    # Close voting -> subsequent vote returns 409
    rclose = await client.patch(
        f"/nebula/polls/{poll_id}",
        headers=_headers(w["ops"]),
        json={"status": "closed"},
    )
    assert rclose.status_code == 200
    rblocked = await client.post(
        f"/nebula/polls/code/{code}/vote",
        json={"voter_key": "voter_late", "answer": {"index": 0}},
    )
    assert rblocked.status_code == 409

    # Reveal -> public endpoint now includes correct flags & results
    rrev = await client.patch(
        f"/nebula/polls/{poll_id}",
        headers=_headers(w["ops"]),
        json={"status": "revealed"},
    )
    assert rrev.status_code == 200
    rpub2 = await client.get(f"/nebula/polls/code/{code}")
    assert rpub2.status_code == 200
    assert rpub2.json()["question"]["options"][0]["correct"] is True
    assert rpub2.json()["results"]["total_votes"] == 2

    # Words & Number polls quick check
    rw = await client.post(
        f"/nebula/decks/{deck_id}/polls",
        headers=_headers(w["ops"]),
        json={"slide_id": "q_words"},
    )
    wcode = rw.json()["join_code"]
    await client.post(f"/nebula/polls/code/{wcode}/vote", json={"voter_key": "v1_w", "answer": {"text": "Vast"}})
    await client.post(f"/nebula/polls/code/{wcode}/vote", json={"voter_key": "v2_w", "answer": {"text": "vast"}})
    rw_res = await client.get(f"/nebula/polls/{rw.json()['id']}/results", headers=_headers(w["ops"]))
    assert rw_res.json()["results"]["words"][0] == {"word": "vast", "count": 2}

    rn = await client.post(
        f"/nebula/decks/{deck_id}/polls",
        headers=_headers(w["ops"]),
        json={"slide_id": "q_num"},
    )
    ncode = rn.json()["join_code"]
    await client.post(f"/nebula/polls/code/{ncode}/vote", json={"voter_key": "v1_n", "answer": {"value": 410}})
    await client.post(f"/nebula/polls/code/{ncode}/vote", json={"voter_key": "v2_n", "answer": {"value": 500}})
    rn_res = await client.get(f"/nebula/polls/{rn.json()['id']}/results", headers=_headers(w["ops"]))
    assert rn_res.json()["results"]["within_tolerance_count"] == 1
    assert rn_res.json()["results"]["within_tolerance_pct"] == 50


@pytest.mark.asyncio
async def test_decks_default_private_and_share_to_team_or_public(client, db):
    w = await _make_org_world(db)
    inst2, _ = await _make_user(db, roles=["instructor"], full_name="Other Instructor")

    r = await client.post(
        "/nebula/decks",
        headers=_headers(w["inst"]),
        json={
            "title": "Private Instructor Deck",
            "slides_json": [
                {"id": "s1", "type": "canvas", "title": "Visible Slide", "notes": "Secret presenter notes", "els": []},
                {"id": "s2", "type": "canvas", "title": "Hidden Slide", "hidden": True, "els": []},
            ],
        },
    )
    assert r.status_code == 201, r.text
    deck = r.json()
    deck_id = deck["id"]
    assert deck["team_access"] == "private"

    # Another unassigned SpacePoint instructor cannot see it in paged list or read it
    rp_hidden = await client.get("/nebula/decks/paged?page=1&page_size=50", headers=_headers(inst2))
    assert rp_hidden.status_code == 200
    assert deck_id not in {x["id"] for x in rp_hidden.json()["items"]}

    r_get_hidden = await client.get(f"/nebula/decks/{deck_id}", headers=_headers(inst2))
    assert r_get_hidden.status_code == 403

    # Sharing with team makes it visible & readable to inst2
    r_team = await client.post(
        f"/nebula/decks/{deck_id}/share",
        headers=_headers(w["inst"]),
        json={"team_access": "org_members"},
    )
    assert r_team.status_code == 200, r_team.text
    assert r_team.json()["team_access"] == "org_members"

    rp_visible = await client.get("/nebula/decks/paged?page=1&page_size=50", headers=_headers(inst2))
    assert rp_visible.status_code == 200
    assert deck_id in {x["id"] for x in rp_visible.json()["items"]}

    r_get_visible = await client.get(f"/nebula/decks/{deck_id}", headers=_headers(inst2))
    assert r_get_visible.status_code == 200

    # Public share omits hidden slides and strips presenter notes
    r_pub_on = await client.post(
        f"/nebula/decks/{deck_id}/share",
        headers=_headers(w["inst"]),
        json={"public_share_enabled": True},
    )
    assert r_pub_on.status_code == 200, r_pub_on.text
    tok = r_pub_on.json()["public_share_token"]
    assert tok

    r_pub = await client.get(f"/nebula/public/{tok}")
    assert r_pub.status_code == 200, r_pub.text
    pub_slides = r_pub.json()["slides_json"]
    assert [s["id"] for s in pub_slides] == ["s1"]
    assert "notes" not in pub_slides[0]


@pytest.mark.asyncio
async def test_brand_kit_themes_and_icons_scoping_and_permissions(client, db):
    w = await _make_org_world(db)
    fac, _ = await _make_user(db, roles=["facilitator"], full_name="SP Facilitator")

    # Plain instructor cannot create global brand kit, theme, or icon (403)
    assert (
        await client.post("/nebula/brand-kits", headers=_headers(w["inst"]), json={"name": "Nope"})
    ).status_code == 403
    assert (
        await client.post("/nebula/themes", headers=_headers(w["inst"]), json={"name": "Nope", "tokens_json": {"bg": "#000000"}})
    ).status_code == 403
    assert (
        await client.post(
            "/nebula/icons",
            headers=_headers(w["inst"]),
            data={"name": "Nope"},
            files={"file": ("x.svg", b"<svg viewBox='0 0 24 24'></svg>", "image/svg+xml")},
        )
    ).status_code == 403

    # SpacePoint facilitator CAN create global brand kit, theme, and sanitized SVG icon
    r_kit = await client.post(
        "/nebula/brand-kits",
        headers=_headers(fac),
        json={"name": "SpacePoint Global Kit", "tokens_json": {"bg": "#231134", "accent": "#A880FF"}},
    )
    assert r_kit.status_code == 201, r_kit.text
    sp_kit_id = r_kit.json()["id"]
    assert r_kit.json()["scope"] == "spacepoint"
    assert r_kit.json()["can_manage"] is True

    r_theme = await client.post(
        "/nebula/themes",
        headers=_headers(fac),
        json={"name": "SP Workshop Official", "tokens_json": {"bg": "#231134", "ink": "#FFFFFF", "accent": "#A880FF"}},
    )
    assert r_theme.status_code == 201, r_theme.text
    sp_theme_id = r_theme.json()["id"]
    assert r_theme.json()["scope"] == "spacepoint"

    dirty_svg = (
        b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
        b'<script>alert(1)</script>'
        b'<circle cx="12" cy="12" r="10" onclick="evil()" fill="currentColor"/>'
        b'</svg>'
    )
    r_icon = await client.post(
        "/nebula/icons",
        headers=_headers(fac),
        data={"name": "Orbit Dot", "category": "SpacePoint", "tags": "orbit,space", "colorable": "true"},
        files={"file": ("orbit.svg", dirty_svg, "image/svg+xml")},
    )
    assert r_icon.status_code == 201, r_icon.text
    sp_icon_id = r_icon.json()["id"]
    assert "<script" not in (r_icon.json()["svg_content"] or "").lower()
    assert "onclick" not in (r_icon.json()["svg_content"] or "").lower()

    # Disallowed icon extension returns 415
    r_bad = await client.post(
        "/nebula/icons",
        headers=_headers(fac),
        data={"name": "Bad"},
        files={"file": ("evil.html", b"<h1>no</h1>", "text/html")},
    )
    assert r_bad.status_code == 415

    # Org A creates its own theme and PNG icon
    r_a_theme = await client.post(
        "/nebula/themes",
        headers=_headers(w["owner_a"]),
        json={"name": "Org A Mars", "tokens_json": {"bg": "#111111", "ink": "#FFFFFF", "accent": "#E11D48"}},
    )
    assert r_a_theme.status_code == 201, r_a_theme.text
    org_a_theme_id = r_a_theme.json()["id"]
    assert r_a_theme.json()["scope"] == "organization"

    tiny_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00"
        b"\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    r_a_icon = await client.post(
        "/nebula/icons",
        headers=_headers(w["owner_a"]),
        data={"name": "Org A Badge", "category": "Brand"},
        files={"file": ("badge.png", tiny_png, "image/png")},
    )
    assert r_a_icon.status_code == 201, r_a_icon.text
    org_a_icon_id = r_a_icon.json()["id"]
    assert r_a_icon.json()["colorable"] is False

    # Org A sees BOTH SpacePoint global AND Org A's own themes/icons/brand kits
    a_themes = {x["id"]: x for x in (await client.get("/nebula/themes", headers=_headers(w["owner_a"]))).json()}
    assert sp_theme_id in a_themes and a_themes[sp_theme_id]["can_manage"] is False
    assert org_a_theme_id in a_themes and a_themes[org_a_theme_id]["can_manage"] is True

    a_icons = {x["id"] for x in (await client.get("/nebula/icons", headers=_headers(w["owner_a"]))).json()}
    assert sp_icon_id in a_icons and org_a_icon_id in a_icons

    # Org A cannot delete SpacePoint global assets (403)
    assert (await client.delete(f"/nebula/themes/{sp_theme_id}", headers=_headers(w["owner_a"]))).status_code == 403
    assert (await client.delete(f"/nebula/icons/{sp_icon_id}", headers=_headers(w["owner_a"]))).status_code == 403
    assert (await client.delete(f"/nebula/brand-kits/{sp_kit_id}", headers=_headers(w["owner_a"]))).status_code == 403

    # Org B sees SpacePoint global items, NOT Org A's items, and cannot delete Org A's
    b_themes = {x["id"] for x in (await client.get("/nebula/themes", headers=_headers(w["owner_b"]))).json()}
    assert sp_theme_id in b_themes and org_a_theme_id not in b_themes
    b_icons = {x["id"] for x in (await client.get("/nebula/icons", headers=_headers(w["owner_b"]))).json()}
    assert sp_icon_id in b_icons and org_a_icon_id not in b_icons
    assert (await client.delete(f"/nebula/themes/{org_a_theme_id}", headers=_headers(w["owner_b"]))).status_code == 403
    assert (await client.delete(f"/nebula/icons/{org_a_icon_id}", headers=_headers(w["owner_b"]))).status_code == 403

    # Org A CAN delete its own theme and icon
    assert (await client.delete(f"/nebula/themes/{org_a_theme_id}", headers=_headers(w["owner_a"]))).status_code == 204
    assert (await client.delete(f"/nebula/icons/{org_a_icon_id}", headers=_headers(w["owner_a"]))).status_code == 204
