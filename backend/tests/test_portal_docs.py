"""Portal Docs Wiki (/portal-docs) backend tests."""

from __future__ import annotations

import uuid

import pytest

from app.core.security import create_access_token
from app.models.spine.contact import Contact
from app.models.user import User


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


@pytest.fixture(autouse=True)
def _fake_storage(monkeypatch):
    blobs: dict[tuple[str, str], bytes] = {}

    async def fake_upload(bucket, path, data, content_type, **kwargs):
        blobs[(bucket, path)] = data
        return f"https://storage.test/{bucket}/{path}"

    async def fake_download(bucket, path, **kwargs):
        return blobs[(bucket, path)]

    async def fake_delete(bucket, path, **kwargs):
        blobs.pop((bucket, path), None)

    monkeypatch.setattr("app.services.storage.upload_file", fake_upload)
    monkeypatch.setattr("app.services.storage.download_file", fake_download)
    monkeypatch.setattr("app.services.storage.delete_file", fake_delete)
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


@pytest.mark.asyncio
async def test_portal_docs_categories_articles_and_role_visibility(client, db):
    dev = await _make_user(db, roles=["developer"], full_name="Dev Author")
    ops = await _make_user(db, roles=["operations"], full_name="Ops Reader")
    student = await _make_user(db, roles=["student"], full_name="Student Reader")

    # Non-dev cannot create category
    r = await client.post(
        "/portal-docs/categories", json={"name": "Operations"}, headers=_headers(ops)
    )
    assert r.status_code == 403

    cat = (
        await client.post(
            "/portal-docs/categories",
            json={"name": "Operations", "sort_order": 1},
            headers=_headers(dev),
        )
    )
    assert cat.status_code == 201, cat.text
    cat_id = cat.json()["id"]

    # Draft doc (hidden from ops & student)
    draft = await client.post(
        "/portal-docs/articles",
        json={
            "title": "Internal Draft Guide",
            "category_id": cat_id,
            "status": "draft",
            "visible_roles": ["operations"],
            "content_md": "## Draft\nWIP",
        },
        headers=_headers(dev),
    )
    assert draft.status_code == 201, draft.text

    # Published ops-only doc
    ops_doc = await client.post(
        "/portal-docs/articles",
        json={
            "title": "Workshop Scheduling Check",
            "summary": "Conflict warning guide",
            "category_id": cat_id,
            "status": "published",
            "visible_roles": ["operations"],
            "is_all_roles": False,
            "content_md": "## What Changed\nLive conflict check.",
        },
        headers=_headers(dev),
    )
    assert ops_doc.status_code == 201, ops_doc.text
    ops_slug = ops_doc.json()["slug"]

    # Published all-roles doc
    all_doc = await client.post(
        "/portal-docs/articles",
        json={
            "title": "Getting Started",
            "category_id": cat_id,
            "status": "published",
            "is_all_roles": True,
            "content_md": "## Hello",
        },
        headers=_headers(dev),
    )
    assert all_doc.status_code == 201, all_doc.text

    # Dev sees all 3
    dev_list = (await client.get("/portal-docs/articles", headers=_headers(dev))).json()
    assert len(dev_list) == 3

    # Ops sees 2 (published ops + all_roles; no draft)
    ops_list = (await client.get("/portal-docs/articles", headers=_headers(ops))).json()
    assert {a["title"] for a in ops_list} == {"Workshop Scheduling Check", "Getting Started"}

    # Student sees only 1 (all_roles)
    stu_list = (await client.get("/portal-docs/articles", headers=_headers(student))).json()
    assert {a["title"] for a in stu_list} == {"Getting Started"}

    # Student gets 404 reading ops-only doc directly
    assert (
        await client.get(f"/portal-docs/articles/{ops_slug}", headers=_headers(student))
    ).status_code == 404

    # Categories report visible article counts accurately in SQL
    stu_cats = (await client.get("/portal-docs/categories", headers=_headers(student))).json()
    assert stu_cats[0]["article_count"] == 1
    ops_cats = (await client.get("/portal-docs/categories", headers=_headers(ops))).json()
    assert ops_cats[0]["article_count"] == 2


@pytest.mark.asyncio
async def test_portal_docs_media_and_ticket_linking(client, db):
    dev = await _make_user(db, roles=["developer"], full_name="Dev One")
    ops = await _make_user(db, roles=["operations"], full_name="Ops One")
    student = await _make_user(db, roles=["student"], full_name="Student One")

    ticket = (
        await client.post(
            "/dev-tickets",
            json={
                "type": "feature",
                "title": "Add conflict check",
                "description": "Prevent double booking.",
                "reporter_role": "operations",
            },
            headers=_headers(ops),
        )
    ).json()

    doc = (
        await client.post(
            "/portal-docs/articles",
            json={
                "title": "Conflict Check Walkthrough",
                "status": "published",
                "visible_roles": ["operations"],
                "content_md": "## How to Use\nWatch the video.",
                "ticket_ids": [ticket["id"]],
            },
            headers=_headers(dev),
        )
    ).json()
    assert len(doc["linked_tickets"]) == 1
    assert doc["linked_tickets"][0]["ticket_number"] == ticket["ticket_number"]

    # Ticket detail reflects linked doc
    t_detail = (
        await client.get(f"/dev-tickets/{ticket['id']}", headers=_headers(ops))
    ).json()
    assert [a["id"] for a in t_detail["linked_articles"]] == [doc["id"]]

    # Upload video media
    upload = await client.post(
        f"/portal-docs/articles/{doc['id']}/media",
        files={"file": ("demo.mp4", b"fake-video-bytes", "video/mp4")},
        headers=_headers(dev),
    )
    assert upload.status_code == 201, upload.text
    media_id = upload.json()["id"]

    # Ops can stream inline
    stream = await client.get(
        f"/portal-docs/articles/{doc['id']}/media/{media_id}/file",
        headers=_headers(ops),
    )
    assert stream.status_code == 200
    assert stream.headers["content-disposition"].startswith("inline;")
    assert stream.headers["x-content-type-options"] == "nosniff"
    assert stream.content == b"fake-video-bytes"

    # Student cannot access media of ops-only doc
    assert (
        await client.get(
            f"/portal-docs/articles/{doc['id']}/media/{media_id}/file",
            headers=_headers(student),
        )
    ).status_code == 404

    # Download flag forces attachment
    dl = await client.get(
        f"/portal-docs/articles/{doc['id']}/media/{media_id}/file?download=true",
        headers=_headers(ops),
    )
    assert dl.headers["content-disposition"].startswith("attachment;")

    # Delete media
    assert (
        await client.delete(
            f"/portal-docs/articles/{doc['id']}/media/{media_id}",
            headers=_headers(dev),
        )
    ).status_code == 204
