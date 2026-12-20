"""Internal Portal Docs Wiki service (/portal-docs).

Separate from public website articles/CMS. Enforces role-scoped visibility,
zero N+1 batch hydration, safe slug generation, and storage-backed media
with 100 MB per-file and 250 MB per-article caps.
"""

from __future__ import annotations

import logging
import re
import uuid
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import and_, func, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dev_tickets import DevTicket
from app.models.portal_docs import (
    DevTicketDocLink,
    PortalDocsArticle,
    PortalDocsCategory,
    PortalDocsMedia,
)
from app.models.user import User
from app.schemas.portal_docs import (
    LinkedTicketBrief,
    PortalDocsArticleCardOut,
    PortalDocsArticleCreate,
    PortalDocsArticleDetailOut,
    PortalDocsArticleUpdate,
    PortalDocsCategoryCreate,
    PortalDocsCategoryOut,
    PortalDocsCategoryUpdate,
    PortalDocsMediaOut,
)
from app.services import storage
from app.services.dev_tickets.common import is_dev_or_admin

logger = logging.getLogger(__name__)

MEDIA_BUCKET = "documents"
MAX_MEDIA_FILE_BYTES = 100 * 1024 * 1024      # 100 MB per file
MAX_ARTICLE_MEDIA_BYTES = 250 * 1024 * 1024   # 250 MB per article


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _slugify(value: str, *, max_len: int = 180) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (value or "").strip().lower()).strip("-")
    slug = slug[:max_len].strip("-")
    return slug or f"doc-{uuid.uuid4().hex[:8]}"


def _normalize_roles(roles: list[str] | None) -> list[str]:
    out: list[str] = []
    for r in roles or []:
        cleaned = (r or "").strip().lower()[:32]
        if cleaned and cleaned not in out:
            out.append(cleaned)
    return out


def visible_article_predicate(viewer: User):
    if is_dev_or_admin(viewer):
        return true()
    role_list = list(viewer.role_values)
    role_check = (
        or_(
            PortalDocsArticle.is_all_roles.is_(True),
            PortalDocsArticle.visible_roles.overlap(role_list),
        )
        if role_list
        else PortalDocsArticle.is_all_roles.is_(True)
    )
    return and_(PortalDocsArticle.status == "published", role_check)


async def _unique_category_slug(
    db: AsyncSession, raw: str, *, exclude_id: uuid.UUID | None = None
) -> str:
    base = _slugify(raw, max_len=90)
    candidate = base
    counter = 2
    while True:
        q = select(PortalDocsCategory.id).where(PortalDocsCategory.slug == candidate)
        if exclude_id is not None:
            q = q.where(PortalDocsCategory.id != exclude_id)
        if (await db.execute(q)).first() is None:
            return candidate
        candidate = f"{base}-{counter}"
        counter += 1


async def _unique_article_slug(
    db: AsyncSession, raw: str, *, exclude_id: uuid.UUID | None = None
) -> str:
    base = _slugify(raw, max_len=200)
    candidate = base
    counter = 2
    while True:
        q = select(PortalDocsArticle.id).where(PortalDocsArticle.slug == candidate)
        if exclude_id is not None:
            q = q.where(PortalDocsArticle.id != exclude_id)
        if (await db.execute(q)).first() is None:
            return candidate
        candidate = f"{base}-{counter}"
        counter += 1


async def _ensure_category(
    db: AsyncSession, category_id: uuid.UUID | None
) -> PortalDocsCategory | None:
    if category_id is None:
        return None
    cat = (
        await db.execute(
            select(PortalDocsCategory).where(PortalDocsCategory.id == category_id)
        )
    ).scalars().first()
    if cat is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Category not found")
    return cat


def _media_out(m: PortalDocsMedia) -> PortalDocsMediaOut:
    return PortalDocsMediaOut(
        id=m.id,
        article_id=m.article_id,
        file_name=m.file_name,
        content_type=m.content_type,
        size_bytes=int(m.size_bytes),
        uploaded_by_user_id=m.uploaded_by_user_id,
        created_at=m.created_at,
        file_url=f"/portal-docs/articles/{m.article_id}/media/{m.id}/file",
    )


async def _sync_ticket_links(
    db: AsyncSession,
    article_id: uuid.UUID,
    ticket_ids: list[uuid.UUID],
    actor: User,
) -> None:
    wanted = list(dict.fromkeys(ticket_ids))
    if wanted:
        found = set(
            (
                await db.execute(select(DevTicket.id).where(DevTicket.id.in_(wanted)))
            ).scalars().all()
        )
        if len(found) != len(wanted):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Unknown ticket id in ticket_ids"
            )
    existing_rows = (
        await db.execute(
            select(DevTicketDocLink).where(DevTicketDocLink.article_id == article_id)
        )
    ).scalars().all()
    existing_ids = {r.ticket_id for r in existing_rows}
    wanted_set = set(wanted)
    for row in existing_rows:
        if row.ticket_id not in wanted_set:
            await db.delete(row)
    now = _now()
    for tid in wanted:
        if tid not in existing_ids:
            db.add(
                DevTicketDocLink(
                    ticket_id=tid,
                    article_id=article_id,
                    linked_by_user_id=actor.id,
                    linked_at=now,
                )
            )


async def _hydrate_articles(
    db: AsyncSession, articles: list[PortalDocsArticle]
) -> list[PortalDocsArticleCardOut]:
    if not articles:
        return []
    ids = [a.id for a in articles]
    cat_ids = list({a.category_id for a in articles if a.category_id is not None})

    cat_names: dict[uuid.UUID, str] = {}
    if cat_ids:
        cat_names = dict(
            (
                await db.execute(
                    select(PortalDocsCategory.id, PortalDocsCategory.name).where(
                        PortalDocsCategory.id.in_(cat_ids)
                    )
                )
            ).all()
        )

    media_counts: dict[uuid.UUID, int] = defaultdict(int)
    video_set: set[uuid.UUID] = set()
    m_rows = (
        await db.execute(
            select(PortalDocsMedia.article_id, PortalDocsMedia.content_type).where(
                PortalDocsMedia.article_id.in_(ids)
            )
        )
    ).all()
    for aid, ctype in m_rows:
        media_counts[aid] += 1
        if (ctype or "").lower().startswith("video/"):
            video_set.add(aid)

    ticket_map: dict[uuid.UUID, list[LinkedTicketBrief]] = defaultdict(list)
    t_rows = (
        await db.execute(
            select(
                DevTicketDocLink.article_id,
                DevTicket.id,
                DevTicket.ticket_number,
                DevTicket.title,
                DevTicket.status,
            )
            .join(DevTicket, DevTicket.id == DevTicketDocLink.ticket_id)
            .where(DevTicketDocLink.article_id.in_(ids))
            .order_by(DevTicket.created_at.desc())
        )
    ).all()
    for aid, tid, tnum, ttitle, tstatus in t_rows:
        ticket_map[aid].append(
            LinkedTicketBrief(id=tid, ticket_number=tnum, title=ttitle, status=tstatus)
        )

    return [
        PortalDocsArticleCardOut(
            id=a.id,
            category_id=a.category_id,
            category_name=cat_names.get(a.category_id) if a.category_id else None,
            title=a.title,
            slug=a.slug,
            summary=a.summary,
            status=a.status,
            visible_roles=list(a.visible_roles or []),
            is_all_roles=bool(a.is_all_roles),
            media_count=media_counts.get(a.id, 0),
            has_video=a.id in video_set,
            linked_tickets=ticket_map.get(a.id, []),
            published_at=a.published_at,
            created_at=a.created_at,
            updated_at=a.updated_at,
        )
        for a in articles
    ]


# ── Categories ───────────────────────────────────────────────────────────────


async def list_categories(db: AsyncSession, viewer: User) -> list[PortalDocsCategoryOut]:
    vis = visible_article_predicate(viewer)
    rows = (
        await db.execute(
            select(
                PortalDocsCategory,
                func.count(PortalDocsArticle.id).label("article_count"),
            )
            .outerjoin(
                PortalDocsArticle,
                and_(
                    PortalDocsArticle.category_id == PortalDocsCategory.id,
                    vis,
                ),
            )
            .group_by(PortalDocsCategory.id)
            .order_by(
                PortalDocsCategory.sort_order.asc(),
                PortalDocsCategory.name.asc(),
            )
        )
    ).all()
    return [
        PortalDocsCategoryOut(
            id=cat.id,
            name=cat.name,
            slug=cat.slug,
            description=cat.description,
            sort_order=int(cat.sort_order or 0),
            article_count=int(cnt or 0),
            created_at=cat.created_at,
        )
        for cat, cnt in rows
    ]


async def create_category(
    db: AsyncSession, payload: PortalDocsCategoryCreate
) -> PortalDocsCategoryOut:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Category name is required")
    cat = PortalDocsCategory(
        id=uuid.uuid4(),
        name=name,
        slug=await _unique_category_slug(db, name),
        description=(payload.description or "").strip() or None,
        sort_order=payload.sort_order,
        created_at=_now(),
    )
    db.add(cat)
    await db.commit()
    await db.refresh(cat)
    return PortalDocsCategoryOut(
        id=cat.id,
        name=cat.name,
        slug=cat.slug,
        description=cat.description,
        sort_order=int(cat.sort_order or 0),
        article_count=0,
        created_at=cat.created_at,
    )


async def update_category(
    db: AsyncSession, category_id: uuid.UUID, payload: PortalDocsCategoryUpdate
) -> PortalDocsCategoryOut:
    cat = await _ensure_category(db, category_id)
    assert cat is not None
    values = payload.model_dump(exclude_unset=True)
    if "name" in values and values["name"] is not None:
        cleaned = values["name"].strip()
        if not cleaned:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Category name is required")
        cat.name = cleaned
        cat.slug = await _unique_category_slug(db, cleaned, exclude_id=cat.id)
    if "description" in values:
        cat.description = (values["description"] or "").strip() or None
    if "sort_order" in values and values["sort_order"] is not None:
        cat.sort_order = int(values["sort_order"])
    await db.commit()
    await db.refresh(cat)
    count = (
        await db.execute(
            select(func.count(PortalDocsArticle.id)).where(
                PortalDocsArticle.category_id == cat.id
            )
        )
    ).scalar_one()
    return PortalDocsCategoryOut(
        id=cat.id,
        name=cat.name,
        slug=cat.slug,
        description=cat.description,
        sort_order=int(cat.sort_order or 0),
        article_count=int(count or 0),
        created_at=cat.created_at,
    )


async def delete_category(db: AsyncSession, category_id: uuid.UUID) -> None:
    cat = await _ensure_category(db, category_id)
    assert cat is not None
    await db.delete(cat)
    await db.commit()


# ── Articles ─────────────────────────────────────────────────────────────────


async def list_articles(
    db: AsyncSession,
    viewer: User,
    *,
    category_id: uuid.UUID | None = None,
    search: str | None = None,
    status_filter: str | None = None,
    role_filter: str | None = None,
) -> list[PortalDocsArticleCardOut]:
    conds = [visible_article_predicate(viewer)]
    if category_id is not None:
        conds.append(PortalDocsArticle.category_id == category_id)
    if status_filter and is_dev_or_admin(viewer):
        conds.append(PortalDocsArticle.status == status_filter)
    if role_filter:
        rf = role_filter.strip().lower()
        conds.append(
            or_(
                PortalDocsArticle.is_all_roles.is_(True),
                PortalDocsArticle.visible_roles.any(rf),
            )
        )
    if search and search.strip():
        q = f"%{search.strip()}%"
        conds.append(
            or_(
                PortalDocsArticle.title.ilike(q),
                PortalDocsArticle.summary.ilike(q),
                PortalDocsArticle.content_md.ilike(q),
            )
        )
    rows = (
        await db.execute(
            select(PortalDocsArticle)
            .where(*conds)
            .order_by(PortalDocsArticle.updated_at.desc(), PortalDocsArticle.title.asc())
        )
    ).scalars().all()
    return await _hydrate_articles(db, list(rows))


async def get_visible_article(
    db: AsyncSession, slug_or_id: str, viewer: User
) -> PortalDocsArticle:
    ident = None
    try:
        ident = uuid.UUID(slug_or_id)
    except (ValueError, TypeError):
        ident = None

    match = (
        PortalDocsArticle.id == ident
        if ident is not None
        else PortalDocsArticle.slug == slug_or_id
    )
    article = (
        await db.execute(
            select(PortalDocsArticle).where(match, visible_article_predicate(viewer))
        )
    ).scalars().first()
    if article is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Article not found")
    return article


async def serialize_article_detail(
    db: AsyncSession, article: PortalDocsArticle, viewer: User
) -> PortalDocsArticleDetailOut:
    card = (await _hydrate_articles(db, [article]))[0]
    media_rows = (
        await db.execute(
            select(PortalDocsMedia)
            .where(PortalDocsMedia.article_id == article.id)
            .order_by(PortalDocsMedia.created_at.asc())
        )
    ).scalars().all()
    return PortalDocsArticleDetailOut(
        **card.model_dump(),
        content_md=article.content_md or "",
        media=[_media_out(m) for m in media_rows],
        can_edit=is_dev_or_admin(viewer),
    )


async def create_article(
    db: AsyncSession, actor: User, payload: PortalDocsArticleCreate
) -> PortalDocsArticle:
    title = payload.title.strip()
    if len(title) < 2:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Title is too short")
    await _ensure_category(db, payload.category_id)
    now = _now()
    slug = await _unique_article_slug(db, payload.slug or title)
    article = PortalDocsArticle(
        id=uuid.uuid4(),
        category_id=payload.category_id,
        title=title,
        slug=slug,
        summary=(payload.summary or "").strip() or None,
        content_md=payload.content_md or "",
        status=payload.status,
        visible_roles=_normalize_roles(payload.visible_roles),
        is_all_roles=bool(payload.is_all_roles),
        created_by_user_id=actor.id,
        updated_by_user_id=actor.id,
        published_at=now if payload.status == "published" else None,
        created_at=now,
        updated_at=now,
    )
    db.add(article)
    await db.flush()
    if payload.ticket_ids is not None:
        await _sync_ticket_links(db, article.id, payload.ticket_ids, actor)
    await db.commit()
    await db.refresh(article)
    return article


async def update_article(
    db: AsyncSession,
    article_id: uuid.UUID,
    actor: User,
    payload: PortalDocsArticleUpdate,
) -> PortalDocsArticle:
    article = (
        await db.execute(
            select(PortalDocsArticle).where(PortalDocsArticle.id == article_id)
        )
    ).scalars().first()
    if article is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Article not found")

    values = payload.model_dump(exclude_unset=True)
    if "category_id" in values:
        await _ensure_category(db, values["category_id"])
        article.category_id = values["category_id"]
    if "title" in values and values["title"] is not None:
        cleaned = values["title"].strip()
        if len(cleaned) < 2:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Title is too short")
        article.title = cleaned
    if "slug" in values and values["slug"]:
        article.slug = await _unique_article_slug(
            db, values["slug"], exclude_id=article.id
        )
    if "summary" in values:
        article.summary = (values["summary"] or "").strip() or None
    if "content_md" in values and values["content_md"] is not None:
        article.content_md = values["content_md"]
    if "visible_roles" in values and values["visible_roles"] is not None:
        article.visible_roles = _normalize_roles(values["visible_roles"])
    if "is_all_roles" in values and values["is_all_roles"] is not None:
        article.is_all_roles = bool(values["is_all_roles"])
    if "status" in values and values["status"] is not None:
        if values["status"] == "published" and article.published_at is None:
            article.published_at = _now()
        article.status = values["status"]
    if "ticket_ids" in values and values["ticket_ids"] is not None:
        await _sync_ticket_links(db, article.id, values["ticket_ids"], actor)

    article.updated_by_user_id = actor.id
    article.updated_at = _now()
    await db.commit()
    await db.refresh(article)
    return article


async def delete_article(db: AsyncSession, article_id: uuid.UUID) -> None:
    article = (
        await db.execute(
            select(PortalDocsArticle).where(PortalDocsArticle.id == article_id)
        )
    ).scalars().first()
    if article is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Article not found")

    media_blobs = (
        await db.execute(
            select(PortalDocsMedia.bucket, PortalDocsMedia.path).where(
                PortalDocsMedia.article_id == article.id
            )
        )
    ).all()
    await db.delete(article)
    await db.commit()

    for bucket, path in media_blobs:
        try:
            await storage.delete_file(bucket, path)
        except Exception:  # noqa: BLE001
            logger.exception(
                "Could not delete storage object for deleted portal doc media (%s/%s)",
                bucket,
                path,
            )


# ── Media ────────────────────────────────────────────────────────────────────


async def upload_media(
    db: AsyncSession, article_id: uuid.UUID, actor: User, file: UploadFile
) -> PortalDocsMediaOut:
    article = (
        await db.execute(
            select(PortalDocsArticle)
            .where(PortalDocsArticle.id == article_id)
            .with_for_update()
        )
    ).scalars().first()
    if article is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Article not found")

    data = await file.read()
    size = len(data)
    if size <= 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="File is empty")
    if size > MAX_MEDIA_FILE_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File exceeds 100 MB per-file limit",
        )

    used = int(
        (
            await db.execute(
                select(func.coalesce(func.sum(PortalDocsMedia.size_bytes), 0)).where(
                    PortalDocsMedia.article_id == article.id
                )
            )
        ).scalar_one()
    )
    if used + size > MAX_ARTICLE_MEDIA_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Article media exceeds 250 MB total limit",
        )

    raw_name = (file.filename or "file").replace("/", "_").replace("\\", "_")[:200]
    ctype = (file.content_type or "application/octet-stream")[:128]
    path = f"portal-docs/{article.id}/{uuid.uuid4().hex}_{raw_name}"
    try:
        await storage.upload_file(MEDIA_BUCKET, path, data, ctype)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, detail=f"Media upload failed: {exc}"
        ) from exc

    now = _now()
    media = PortalDocsMedia(
        id=uuid.uuid4(),
        article_id=article.id,
        uploaded_by_user_id=actor.id,
        file_name=raw_name,
        content_type=ctype,
        size_bytes=size,
        bucket=MEDIA_BUCKET,
        path=path,
        created_at=now,
    )
    db.add(media)
    article.updated_at = now
    article.updated_by_user_id = actor.id
    await db.commit()
    await db.refresh(media)
    return _media_out(media)


async def delete_media(
    db: AsyncSession, article_id: uuid.UUID, media_id: uuid.UUID
) -> None:
    media = (
        await db.execute(
            select(PortalDocsMedia).where(
                PortalDocsMedia.id == media_id,
                PortalDocsMedia.article_id == article_id,
            )
        )
    ).scalars().first()
    if media is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Media not found")
    bucket, path = media.bucket, media.path
    await db.delete(media)
    await db.commit()
    try:
        await storage.delete_file(bucket, path)
    except Exception:  # noqa: BLE001
        logger.exception("Could not delete portal doc media (%s/%s)", bucket, path)


async def load_media_file(
    db: AsyncSession, article_id: uuid.UUID, media_id: uuid.UUID, viewer: User
) -> tuple[PortalDocsMedia, bytes]:
    await get_visible_article(db, str(article_id), viewer)
    media = (
        await db.execute(
            select(PortalDocsMedia).where(
                PortalDocsMedia.id == media_id,
                PortalDocsMedia.article_id == article_id,
            )
        )
    ).scalars().first()
    if media is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Media not found")
    try:
        data = await storage.download_file(media.bucket, media.path)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, detail=f"Media file unavailable: {exc}"
        ) from exc
    return media, data
