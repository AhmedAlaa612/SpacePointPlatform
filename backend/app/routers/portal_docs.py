"""Internal Portal Docs Wiki routes (/portal-docs)."""

from __future__ import annotations

import re
import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_active_user, require_developer
from app.db.session import get_db
from app.models.user import User
from app.schemas.portal_docs import (
    PortalDocsArticleCardOut,
    PortalDocsArticleCreate,
    PortalDocsArticleDetailOut,
    PortalDocsArticleUpdate,
    PortalDocsCategoryCreate,
    PortalDocsCategoryOut,
    PortalDocsCategoryUpdate,
    PortalDocsMediaOut,
)
from app.services import portal_docs as docs_svc

router = APIRouter(prefix="/portal-docs", tags=["portal-docs"])


# ── Categories ───────────────────────────────────────────────────────────────


@router.get("/categories", response_model=list[PortalDocsCategoryOut])
async def list_categories_route(
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    return await docs_svc.list_categories(db, current)


@router.post(
    "/categories",
    response_model=PortalDocsCategoryOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_category_route(
    payload: PortalDocsCategoryCreate,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await docs_svc.create_category(db, payload)


@router.patch("/categories/{category_id}", response_model=PortalDocsCategoryOut)
async def update_category_route(
    category_id: uuid.UUID,
    payload: PortalDocsCategoryUpdate,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await docs_svc.update_category(db, category_id, payload)


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_category_route(
    category_id: uuid.UUID,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    await docs_svc.delete_category(db, category_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Articles ─────────────────────────────────────────────────────────────────


@router.get("/articles", response_model=list[PortalDocsArticleCardOut])
async def list_articles_route(
    category_id: uuid.UUID | None = Query(default=None),
    search: str | None = Query(default=None, alias="q"),
    status_filter: str | None = Query(default=None, alias="status"),
    role_filter: str | None = Query(default=None, alias="role"),
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    return await docs_svc.list_articles(
        db,
        current,
        category_id=category_id,
        search=search,
        status_filter=status_filter,
        role_filter=role_filter,
    )


@router.post(
    "/articles",
    response_model=PortalDocsArticleDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_article_route(
    payload: PortalDocsArticleCreate,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    article = await docs_svc.create_article(db, current, payload)
    return await docs_svc.serialize_article_detail(db, article, current)


@router.get("/articles/{slug_or_id}", response_model=PortalDocsArticleDetailOut)
async def get_article_route(
    slug_or_id: str,
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    article = await docs_svc.get_visible_article(db, slug_or_id, current)
    return await docs_svc.serialize_article_detail(db, article, current)


@router.patch("/articles/{article_id}", response_model=PortalDocsArticleDetailOut)
async def update_article_route(
    article_id: uuid.UUID,
    payload: PortalDocsArticleUpdate,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    article = await docs_svc.update_article(db, article_id, current, payload)
    return await docs_svc.serialize_article_detail(db, article, current)


@router.delete("/articles/{article_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_article_route(
    article_id: uuid.UUID,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    await docs_svc.delete_article(db, article_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Media ────────────────────────────────────────────────────────────────────


@router.post(
    "/articles/{article_id}/media",
    response_model=PortalDocsMediaOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_media_route(
    article_id: uuid.UUID,
    file: UploadFile = File(...),
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    return await docs_svc.upload_media(db, article_id, current, file)


@router.delete(
    "/articles/{article_id}/media/{media_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_media_route(
    article_id: uuid.UUID,
    media_id: uuid.UUID,
    current: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    await docs_svc.delete_media(db, article_id, media_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/articles/{article_id}/media/{media_id}/file")
async def stream_media_file_route(
    article_id: uuid.UUID,
    media_id: uuid.UUID,
    download: bool = Query(default=False),
    current: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    media, data = await docs_svc.load_media_file(db, article_id, media_id, current)
    ascii_name = re.sub(r"[^A-Za-z0-9._ -]", "_", media.file_name) or "media"
    quoted = quote(media.file_name, safe="")
    ctype = (media.content_type or "").lower()
    can_inline = not download and (
        ctype.startswith("image/")
        or ctype.startswith("video/")
        or ctype == "application/pdf"
    )
    disposition = "inline" if can_inline else "attachment"
    headers = {
        "Content-Disposition": (
            f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{quoted}"
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    return Response(content=data, media_type=media.content_type, headers=headers)
