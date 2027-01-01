"""Step 4 — FAQs, Media Coverage & Monthly Newsletters.

Public GET /public/faqs, /public/media, /public/newsletters are
unauthenticated and hide inactive rows; POST
/public/newsletter/subscribe deduplicates by email. Admin CRUD plus the
leads list require the admin role.
"""

import uuid

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.core.security import create_access_token, get_password_hash
from app.models.user import User
from app.models.website_faq import WebsiteFaq
from app.models.website_media import MediaClipping
from app.models.website_newsletter import Newsletter, WebsiteLead


async def _ensure_tables(db):
    conn = await db.connection()
    for table in (
        WebsiteFaq.__table__,
        MediaClipping.__table__,
        Newsletter.__table__,
        WebsiteLead.__table__,
    ):
        await conn.run_sync(lambda c, t=table: t.create(c, checkfirst=True))


async def _clear(db):
    for model in (WebsiteFaq, MediaClipping, Newsletter, WebsiteLead):
        await db.execute(delete(model))
    await db.flush()


async def _make_user(db, roles):
    user = User(
        id=uuid.uuid4(),
        full_name="Test User",
        email=f"user-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("pass"),
        roles=roles,
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user):
    return {"Authorization": f"Bearer {create_access_token(user.id, user.roles)}"}


# ── FAQs ──────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_faq_public_and_admin_crud(db, client):
    await _ensure_tables(db)
    await _clear(db)
    admin = await _make_user(db, ["admin"])

    # Public starts empty
    assert (await client.get("/public/faqs")).json() == []

    # Unauthenticated admin access is rejected
    assert (await client.get("/admin/website/faqs")).status_code in (401, 403)
    assert (
        await client.post("/admin/website/faqs", json={"question": "Q?", "answer": "A."})
    ).status_code in (401, 403)

    # Create (category defaults to General)
    resp = await client.post(
        "/admin/website/faqs",
        json={"question": "What is SpacePoint?", "answer": "Space education."},
        headers=_headers(admin),
    )
    assert resp.status_code == 201, resp.text
    created = resp.json()
    assert created["category"] == "General"
    assert created["is_active"] is True

    # Public sees it, ordered
    public = (await client.get("/public/faqs")).json()
    assert [f["question"] for f in public] == ["What is SpacePoint?"]

    # Update
    resp = await client.put(
        f"/admin/website/faqs/{created['id']}",
        json={"category": "Programs", "is_active": False},
        headers=_headers(admin),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["category"] == "Programs"

    # Inactive is hidden from public but listed for admin
    assert (await client.get("/public/faqs")).json() == []
    assert len((await client.get("/admin/website/faqs", headers=_headers(admin))).json()) == 1

    # Unknown id → 404, not 500
    assert (
        await client.put(
            f"/admin/website/faqs/{uuid.uuid4()}", json={"question": "X"}, headers=_headers(admin)
        )
    ).status_code == 404

    # Delete
    assert (
        await client.delete(f"/admin/website/faqs/{created['id']}", headers=_headers(admin))
    ).status_code == 204
    assert (await client.get("/admin/website/faqs", headers=_headers(admin))).json() == []


# ── Media ─────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_media_public_and_admin_crud_with_arabic(db, client):
    await _ensure_tables(db)
    await _clear(db)
    admin = await _make_user(db, ["admin"])
    student = await _make_user(db, ["student"])

    assert (await client.get("/admin/website/media", headers=_headers(student))).status_code == 403

    for payload in [
        {
            "publisher_name": "Gulf News",
            "article_title": "Satellite kits for schools",
            "article_url": "https://gulfnews.com/x",
            "published_date": "2025-11-15",
            "display_order": 1,
        },
        {
            "publisher_name": "WAM",
            "article_title": "National space talent initiative",
            "article_url": "https://wam.ae/x",
            "published_date": "2025-10-20",
            "is_arabic": True,
            "snippet": "Arabic snippet",
            "display_order": 2,
        },
    ]:
        resp = await client.post("/admin/website/media", json=payload, headers=_headers(admin))
        assert resp.status_code == 201, resp.text

    public = (await client.get("/public/media")).json()
    assert len(public) == 2
    arabic = next(c for c in public if c["publisher_name"] == "WAM")
    assert arabic["is_arabic"] is True
    assert arabic["snippet"] == "Arabic snippet"
    assert [c["display_order"] for c in public] == [1, 2]

    # Delete one; public reflects immediately
    victim = next(c for c in public if c["publisher_name"] == "Gulf News")
    assert (
        await client.delete(f"/admin/website/media/{victim['id']}", headers=_headers(admin))
    ).status_code == 204
    assert len((await client.get("/public/media")).json()) == 1


# ── Newsletters & leads ───────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_newsletter_crud_and_subscribe_dedup(db, client):
    await _ensure_tables(db)
    await _clear(db)
    admin = await _make_user(db, ["admin"])

    assert (await client.get("/public/newsletters")).json() == []
    assert (await client.get("/admin/website/newsletters")).status_code in (401, 403)

    resp = await client.post(
        "/admin/website/newsletters",
        json={"title": "October Issue", "issue_date": "2025-10-01", "file_url": "/docs/oct.pdf"},
        headers=_headers(admin),
    )
    assert resp.status_code == 201, resp.text
    issue = resp.json()

    public = (await client.get("/public/newsletters")).json()
    assert [n["title"] for n in public] == ["October Issue"]

    # Subscribe (no auth) — twice with different casing deduplicates
    first = await client.post("/public/newsletter/subscribe", json={"email": "Reader@Example.com"})
    assert first.status_code == 200, first.text
    second = await client.post("/public/newsletter/subscribe", json={"email": "reader@example.com"})
    assert second.status_code == 200, second.text
    assert first.json()["id"] == second.json()["id"]

    count = (
        await db.execute(
            select(func.count())
            .select_from(WebsiteLead)
            .where(WebsiteLead.lead_type == "newsletter")
        )
    ).scalar()
    assert count == 1

    # Invalid email is rejected
    assert (await client.post("/public/newsletter/subscribe", json={"email": "not-an-email"})).status_code == 422

    # Leads list (admin) with type filter
    leads = (
        await client.get("/admin/website/leads", params={"type": "newsletter"}, headers=_headers(admin))
    ).json()
    assert [lead["email"] for lead in leads] == ["reader@example.com"]
    assert (
        await client.get("/admin/website/leads", params={"type": "workshop"}, headers=_headers(admin))
    ).json() == []
    assert (await client.get("/admin/website/leads")).status_code in (401, 403)

    # Delete the issue; public archive reflects immediately
    assert (
        await client.delete(f"/admin/website/newsletters/{issue['id']}", headers=_headers(admin))
    ).status_code == 204
    assert (await client.get("/public/newsletters")).json() == []


@pytest.mark.asyncio
async def test_operations_role_has_full_website_content_access(db, client):
    await _ensure_tables(db)
    await _clear(db)
    ops = await _make_user(db, ["operations"])

    # FAQs
    resp = await client.post(
        "/admin/website/faqs",
        json={"question": "Ops FAQ?", "answer": "Ops Answer."},
        headers=_headers(ops),
    )
    assert resp.status_code == 201, resp.text
    faq_id = resp.json()["id"]

    assert (await client.get("/admin/website/faqs", headers=_headers(ops))).status_code == 200
    assert (
        await client.delete(f"/admin/website/faqs/{faq_id}", headers=_headers(ops))
    ).status_code == 204

    # Leads
    assert (await client.get("/admin/website/leads", headers=_headers(ops))).status_code == 200


@pytest.mark.asyncio
async def test_newsletter_display_order_unique_and_resequenced(db, client):
    await _ensure_tables(db)
    await _clear(db)
    admin = await _make_user(db, ["admin"])
    headers = _headers(admin)

    async def _create(title: str, display_order: int | None = None):
        payload = {"title": title, "issue_date": "2026-01", "file_url": f"/docs/{title}.pdf"}
        if display_order is not None:
            payload["display_order"] = display_order
        resp = await client.post("/admin/website/newsletters", json=payload, headers=headers)
        assert resp.status_code == 201, resp.text
        return resp.json()

    async def _list():
        resp = await client.get("/admin/website/newsletters", headers=headers)
        assert resp.status_code == 200, resp.text
        return [(n["title"], n["display_order"]) for n in resp.json()]

    # 1. Creating 3 newsletters without display_order assigns 1, 2, 3
    a = await _create("Issue A")
    await _create("Issue B")
    c = await _create("Issue C")
    assert await _list() == [("Issue A", 1), ("Issue B", 2), ("Issue C", 3)]

    # 2. Creating a 4th newsletter with display_order=1 shifts existing to 2, 3, 4
    d = await _create("Issue D", display_order=1)
    assert d["display_order"] == 1
    assert await _list() == [("Issue D", 1), ("Issue A", 2), ("Issue B", 3), ("Issue C", 4)]

    # 3. Creating a 5th newsletter with display_order=3 shifts old 3, 4 to 4, 5
    e = await _create("Issue E", display_order=3)
    assert e["display_order"] == 3
    assert await _list() == [
        ("Issue D", 1),
        ("Issue A", 2),
        ("Issue E", 3),
        ("Issue B", 4),
        ("Issue C", 5),
    ]

    # 4. Updating newsletter at 5 -> 2 (moving up) lands at 2, shifting 2..4 -> 3..5
    resp = await client.put(
        f"/admin/website/newsletters/{c['id']}",
        json={"display_order": 2},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["display_order"] == 2
    assert await _list() == [
        ("Issue D", 1),
        ("Issue C", 2),
        ("Issue A", 3),
        ("Issue E", 4),
        ("Issue B", 5),
    ]

    # 5. Updating newsletter at 1 -> 4 (moving down) lands at exact order 4
    resp = await client.put(
        f"/admin/website/newsletters/{d['id']}",
        json={"display_order": 4},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["display_order"] == 4
    assert await _list() == [
        ("Issue C", 1),
        ("Issue A", 2),
        ("Issue E", 3),
        ("Issue D", 4),
        ("Issue B", 5),
    ]

    # 6. Updating is_active without display_order preserves all existing orders
    resp = await client.put(
        f"/admin/website/newsletters/{a['id']}",
        json={"is_active": False},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["is_active"] is False
    assert await _list() == [
        ("Issue C", 1),
        ("Issue A", 2),
        ("Issue E", 3),
        ("Issue D", 4),
        ("Issue B", 5),
    ]

    # 7. Deleting newsletter at order 2 closes the gap and resequences remaining rows to 1..4
    resp = await client.delete(f"/admin/website/newsletters/{a['id']}", headers=headers)
    assert resp.status_code == 204, resp.text
    assert await _list() == [
        ("Issue C", 1),
        ("Issue E", 2),
        ("Issue D", 3),
        ("Issue B", 4),
    ]

    # 8. Direct ORM insert with duplicate display_order raises IntegrityError
    with pytest.raises(IntegrityError):
        async with db.begin_nested():
            dup = Newsletter(
                title="Duplicate Order",
                issue_date="2026-02",
                file_url="/docs/dup.pdf",
                display_order=1,
            )
            db.add(dup)
            await db.flush()
