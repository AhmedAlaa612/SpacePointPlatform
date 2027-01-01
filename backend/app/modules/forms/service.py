"""Business logic and SQL-first queries for the standalone Forms module."""

from __future__ import annotations

import json
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import Date, Float, String, cast, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.forms.adapter_protocol import FormsActor, FormsHostAdapter
from app.modules.forms.delivery import (
    dispatch_delivery_job,
    enqueue_delivery_jobs,
    sign_receipt_token,
    verify_receipt_token,
)
from app.modules.forms.engine import (
    compute_submission_payment,
    compute_submission_score,
    resolve_effective_language,
    resolve_text,
    sanitize_schema,
    slugify_form_title,
    validate_submission_answers,
)
from app.modules.forms.models import (
    Form,
    FormDeliveryJob,
    FormSubmission,
    FormTemplate,
    FormVersion,
    FormView,
)
from app.modules.forms.receipt_pdf import generate_submission_receipt_pdf
from app.modules.forms.registry import INPUT_BLOCK_TYPES, OPTION_BLOCK_TYPES
from app.modules.forms.schemas import (
    FormCreateRequest,
    FormImportJsonRequest,
    FormTemplateCreateRequest,
    FormTemplateUpdateRequest,
    FormUpdateRequest,
    PublicDraftSaveRequest,
    PublicEventRequest,
    PublicSubmitRequest,
)
from app.schemas.pagination import build_page, clamp_pagination


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_localized(value: Any) -> Any:
    if isinstance(value, str):
        return {"en": value}
    if isinstance(value, dict):
        return {k: str(v) for k, v in value.items() if k in ("en", "ar") and v is not None}
    return {"en": ""}


def _normalize_redirect_url(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    if re.match(r"^https?://", raw, re.IGNORECASE):
        candidate = raw
    elif raw.startswith("//"):
        candidate = f"https:{raw}"
    else:
        if (
            re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", raw)
            and not re.match(r"^[a-zA-Z0-9.-]+:\d+", raw)
        ):
            return None
        candidate = f"https://{raw}"
    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        return None
    return candidate


def _normalize_form_settings(settings: Any) -> dict[str, Any]:
    if not isinstance(settings, dict):
        return {}
    normalized = dict(settings)
    if "redirect_url" in normalized:
        normalized["redirect_url"] = _normalize_redirect_url(normalized.get("redirect_url"))
    return normalized


def _apply_tenant_scope(stmt, actor: FormsActor, tenant_filter: UUID | None = None):
    """Strictly scope queries to the actor's tenant boundary."""
    if actor.is_super_admin:
        if tenant_filter is not None:
            return stmt.where(Form.tenant_id == tenant_filter)
        return stmt
    if actor.tenant_id is None:
        # Internal SP team (e.g. operations): own internal forms only.
        return stmt.where(Form.tenant_id.is_(None))
    # Partner organization manager: strictly fenced to own org.
    return stmt.where(Form.tenant_id == actor.tenant_id)


def _check_form_access(form: Form | None, actor: FormsActor) -> Form:
    if form is None or form.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form not found")
    if actor.is_super_admin:
        return form
    if actor.tenant_id is None and form.tenant_id is None:
        return form
    if actor.tenant_id is not None and form.tenant_id == actor.tenant_id:
        return form
    # Never leak existence of another tenant's form.
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form not found")


async def _ensure_unique_slug(db: AsyncSession, desired: str, *, exclude_id: UUID | None = None) -> str:
    base = slugify_form_title(desired)
    candidate = base
    attempt = 0
    while True:
        q = select(Form.id).where(Form.slug == candidate)
        if exclude_id is not None:
            q = q.where(Form.id != exclude_id)
        exists = (await db.execute(q)).scalar_one_or_none()
        if exists is None:
            return candidate
        attempt += 1
        suffix = secrets.token_hex(3) if attempt > 3 else str(attempt + 1)
        candidate = f"{base[:88]}-{suffix}"


def _serialize_form_detail(
    form: Form,
    *,
    published_version_number: int | None = None,
    submission_count: int = 0,
) -> dict[str, Any]:
    return {
        "id": form.id,
        "tenant_id": form.tenant_id,
        "created_by_id": form.created_by_id,
        "slug": form.slug,
        "title": form.title or {},
        "description": form.description or {},
        "status": form.status,
        "presentation_style": form.presentation_style,
        "language_mode": form.language_mode,
        "default_language": form.default_language,
        "draft_schema": form.draft_schema or {"schema_version": 1, "blocks": []},
        "theme": form.theme or {},
        "settings": _normalize_form_settings(form.settings or {}),
        "published_version_id": form.published_version_id,
        "published_version_number": published_version_number,
        "published_at": form.published_at,
        "submission_count": submission_count,
        "created_at": form.created_at,
        "updated_at": form.updated_at,
    }


def _serialize_submission(sub: FormSubmission) -> dict[str, Any]:
    return {
        "id": sub.id,
        "form_id": sub.form_id,
        "form_version_id": sub.form_version_id,
        "tenant_id": sub.tenant_id,
        "respondent_user_id": sub.respondent_user_id,
        "status": sub.status,
        "submitted_language": sub.submitted_language,
        "answers": sub.answers or {},
        "computed": sub.computed or {},
        "metadata": sub.metadata_json or {},
        "started_at": sub.started_at,
        "submitted_at": sub.submitted_at,
        "updated_at": sub.updated_at,
    }


async def list_forms_paged(
    db: AsyncSession,
    actor: FormsActor,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    status_filter: str | None = None,
    presentation_style: str | None = None,
    tenant_filter: UUID | None = None,
) -> dict[str, Any]:
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    base = select(Form).where(Form.deleted_at.is_(None))
    base = _apply_tenant_scope(base, actor, tenant_filter)

    if status_filter and status_filter in ("draft", "published", "closed", "archived"):
        base = base.where(Form.status == status_filter)
    if presentation_style and presentation_style in ("classic", "focused"):
        base = base.where(Form.presentation_style == presentation_style)
    if search and search.strip():
        needle = f"%{search.strip()}%"
        base = base.where(
            or_(
                Form.slug.ilike(needle),
                cast(Form.title, String).ilike(needle),
            )
        )

    total = int((await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one())
    rows = (
        await db.execute(base.order_by(Form.updated_at.desc(), Form.created_at.desc()).offset(offset).limit(safe_size))
    ).scalars().all()

    if not rows:
        return build_page([], total=total, page=safe_page, page_size=safe_size)

    form_ids = [r.id for r in rows]
    ver_ids = [r.published_version_id for r in rows if r.published_version_id is not None]

    # Batch aggregate submission counts (zero N+1)
    sub_counts_rows = (
        await db.execute(
            select(FormSubmission.form_id, func.count(FormSubmission.id))
            .where(FormSubmission.form_id.in_(form_ids), FormSubmission.status == "completed")
            .group_by(FormSubmission.form_id)
        )
    ).all()
    sub_counts = {fid: int(cnt) for fid, cnt in sub_counts_rows}

    # Batch aggregate unique view counts (zero N+1)
    view_counts_rows = (
        await db.execute(
            select(FormView.form_id, func.count(func.distinct(FormView.session_key)))
            .where(FormView.form_id.in_(form_ids), FormView.event_type == "view")
            .group_by(FormView.form_id)
        )
    ).all()
    view_counts = {fid: int(cnt) for fid, cnt in view_counts_rows}

    ver_numbers: dict[UUID, int] = {}
    if ver_ids:
        v_rows = (
            await db.execute(
                select(FormVersion.id, FormVersion.version_number).where(FormVersion.id.in_(ver_ids))
            )
        ).all()
        ver_numbers = {vid: int(num) for vid, num in v_rows}

    items = [
        {
            "id": r.id,
            "tenant_id": r.tenant_id,
            "created_by_id": r.created_by_id,
            "slug": r.slug,
            "title": r.title or {},
            "description": r.description or {},
            "status": r.status,
            "presentation_style": r.presentation_style,
            "language_mode": r.language_mode,
            "default_language": r.default_language,
            "published_version_id": r.published_version_id,
            "published_version_number": ver_numbers.get(r.published_version_id) if r.published_version_id else None,
            "published_at": r.published_at,
            "submission_count": sub_counts.get(r.id, 0),
            "view_count": view_counts.get(r.id, 0),
            "block_count": len(((r.draft_schema or {}).get("blocks") or [])),
            "created_at": r.created_at,
            "updated_at": r.updated_at,
        }
        for r in rows
    ]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def create_form(db: AsyncSession, actor: FormsActor, payload: FormCreateRequest) -> dict[str, Any]:
    try:
        clean_schema = sanitize_schema(payload.draft_schema)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    tenant_id = payload.tenant_id if actor.is_super_admin else actor.tenant_id
    desired_slug = payload.slug or resolve_text(payload.title, "en", "ar")
    slug = await _ensure_unique_slug(db, desired_slug)

    default_lang = payload.default_language
    if payload.language_mode == "en":
        default_lang = "en"
    elif payload.language_mode == "ar":
        default_lang = "ar"

    form = Form(
        tenant_id=tenant_id,
        created_by_id=actor.user_id,
        slug=slug,
        title=_normalize_localized(payload.title),
        description=_normalize_localized(payload.description),
        status="draft",
        presentation_style=payload.presentation_style,
        language_mode=payload.language_mode,
        default_language=default_lang,
        draft_schema=clean_schema,
        theme=payload.theme or {},
        settings=_normalize_form_settings(payload.settings or {}),
    )
    db.add(form)
    await db.commit()
    await db.refresh(form)
    return _serialize_form_detail(form)


async def get_form(db: AsyncSession, actor: FormsActor, form_id: UUID) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    ver_num: int | None = None
    if form.published_version_id:
        ver_num = (
            await db.execute(
                select(FormVersion.version_number).where(FormVersion.id == form.published_version_id)
            )
        ).scalar_one_or_none()
    sub_count = int(
        (
            await db.execute(
                select(func.count(FormSubmission.id)).where(
                    FormSubmission.form_id == form.id,
                    FormSubmission.status == "completed",
                )
            )
        ).scalar_one()
    )
    return _serialize_form_detail(form, published_version_number=ver_num, submission_count=sub_count)


async def update_form(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
    payload: FormUpdateRequest,
) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    data = payload.model_dump(exclude_unset=True)

    if "draft_schema" in data and data["draft_schema"] is not None:
        try:
            form.draft_schema = sanitize_schema(data["draft_schema"])
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    if "title" in data and data["title"] is not None:
        form.title = _normalize_localized(data["title"])
    if "description" in data and data["description"] is not None:
        form.description = _normalize_localized(data["description"])
    if "slug" in data and data["slug"]:
        form.slug = await _ensure_unique_slug(db, data["slug"], exclude_id=form.id)
    if "status" in data and data["status"] is not None:
        form.status = data["status"]
    if "presentation_style" in data and data["presentation_style"] is not None:
        form.presentation_style = data["presentation_style"]
    if "language_mode" in data and data["language_mode"] is not None:
        form.language_mode = data["language_mode"]
    if "default_language" in data and data["default_language"] is not None:
        form.default_language = data["default_language"]
    if form.language_mode == "en":
        form.default_language = "en"
    elif form.language_mode == "ar":
        form.default_language = "ar"
    if "theme" in data and data["theme"] is not None:
        form.theme = data["theme"]
    if "settings" in data and data["settings"] is not None:
        form.settings = _normalize_form_settings(data["settings"])

    form.updated_at = _utcnow()
    await db.commit()
    await db.refresh(form)
    return await get_form(db, actor, form.id)


async def soft_delete_form(db: AsyncSession, actor: FormsActor, form_id: UUID) -> None:
    form = _check_form_access(await db.get(Form, form_id), actor)
    form.deleted_at = _utcnow()
    form.status = "archived"
    await db.commit()


async def duplicate_form(db: AsyncSession, actor: FormsActor, form_id: UUID) -> dict[str, Any]:
    source = _check_form_access(await db.get(Form, form_id), actor)
    title = dict(source.title or {})
    if title.get("en"):
        title["en"] = f"{title['en']} (Copy)"
    if title.get("ar"):
        title["ar"] = f"{title['ar']} (نسخة)"
    if not title:
        title = {"en": "Untitled Form (Copy)"}

    slug = await _ensure_unique_slug(db, f"{source.slug}-copy")
    clone = Form(
        tenant_id=source.tenant_id if actor.is_super_admin else actor.tenant_id,
        created_by_id=actor.user_id,
        slug=slug,
        title=title,
        description=dict(source.description or {}),
        status="draft",
        presentation_style=source.presentation_style,
        language_mode=source.language_mode,
        default_language=source.default_language,
        draft_schema=sanitize_schema(source.draft_schema or {"schema_version": 1, "blocks": []}),
        theme=dict(source.theme or {}),
        settings=dict(source.settings or {}),
    )
    db.add(clone)
    await db.commit()
    await db.refresh(clone)
    return _serialize_form_detail(clone)


async def publish_form(db: AsyncSession, actor: FormsActor, form_id: UUID) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    clean_schema = sanitize_schema(form.draft_schema or {"schema_version": 1, "blocks": []})
    form.draft_schema = clean_schema
    form.settings = _normalize_form_settings(form.settings or {})

    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(FormVersion.version_number), 0)).where(
                FormVersion.form_id == form.id
            )
        )
    ).scalar_one()
    next_ver = int(max_ver) + 1
    now = _utcnow()

    version = FormVersion(
        form_id=form.id,
        version_number=next_ver,
        schema_snapshot=clean_schema,
        theme_snapshot=dict(form.theme or {}),
        settings_snapshot=dict(form.settings or {}),
        published_by_id=actor.user_id,
        published_at=now,
    )
    db.add(version)
    await db.flush()

    form.published_version_id = version.id
    form.published_at = now
    form.status = "published"
    form.updated_at = now
    await db.commit()
    await db.refresh(form)
    return {
        "form": await get_form(db, actor, form.id),
        "version": {
            "id": version.id,
            "form_id": version.form_id,
            "version_number": version.version_number,
            "published_by_id": version.published_by_id,
            "published_at": version.published_at,
        },
    }


async def unpublish_form(db: AsyncSession, actor: FormsActor, form_id: UUID) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    form.published_version_id = None
    form.published_at = None
    form.status = "draft"
    form.updated_at = _utcnow()
    await db.commit()
    await db.refresh(form)
    return await get_form(db, actor, form.id)


async def import_form_json(
    db: AsyncSession,
    actor: FormsActor,
    req: FormImportJsonRequest,
) -> dict[str, Any]:
    data = req.payload or {}
    schema_in = data.get("schema") or data.get("draft_schema") or {
        "schema_version": 1,
        "blocks": data.get("blocks") or [],
    }
    try:
        clean_schema = sanitize_schema(schema_in)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    create_req = FormCreateRequest(
        title=data.get("title") or {"en": "Imported Form", "ar": "نموذج مستورد"},
        description=data.get("description") or "",
        slug=data.get("slug"),
        presentation_style=data.get("presentation_style") if data.get("presentation_style") in ("classic", "focused") else "classic",
        language_mode=data.get("language_mode") if data.get("language_mode") in ("en", "ar", "both") else "both",
        default_language=data.get("default_language") if data.get("default_language") in ("en", "ar") else "en",
        draft_schema=clean_schema,
        theme=data.get("theme") if isinstance(data.get("theme"), dict) else {},
        settings=data.get("settings") if isinstance(data.get("settings"), dict) else {},
        tenant_id=req.tenant_id,
    )
    return await create_form(db, actor, create_req)


# --- Templates ---

_SYSTEM_TEMPLATE_CREATOR = UUID(int=0)
_TEMPLATE_TOMBSTONE_CATEGORY = "__deleted__"
_STARTER_TEMPLATES_PATH = Path(__file__).with_name("starter_templates.json")


def _load_starter_templates() -> list[dict[str, Any]]:
    try:
        raw = json.loads(_STARTER_TEMPLATES_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [item for item in raw if isinstance(item, dict) and item.get("id")]


_STARTER_TEMPLATES = _load_starter_templates()
_STARTER_TEMPLATE_IDS = {
    uuid.uuid5(uuid.NAMESPACE_URL, f"https://spacepoint.ae/forms/templates/{item['id']}")
    for item in _STARTER_TEMPLATES
}


async def _ensure_starter_templates(db: AsyncSession) -> None:
    """Materialize built-in starter templates once so admins can edit/delete them."""
    if not _STARTER_TEMPLATES:
        return
    existing_ids = set(
        (
            await db.execute(select(FormTemplate.id).where(FormTemplate.id.in_(_STARTER_TEMPLATE_IDS)))
        ).scalars().all()
    )
    missing = [item for item in _STARTER_TEMPLATES if uuid.uuid5(uuid.NAMESPACE_URL, f"https://spacepoint.ae/forms/templates/{item['id']}") not in existing_ids]
    if not missing:
        return
    for item in missing:
        try:
            clean_schema = sanitize_schema(item.get("schema_snapshot") or {"schema_version": 1, "blocks": []})
        except ValueError:
            continue
        db.add(
            FormTemplate(
                id=uuid.uuid5(uuid.NAMESPACE_URL, f"https://spacepoint.ae/forms/templates/{item['id']}"),
                tenant_id=None,
                created_by_id=_SYSTEM_TEMPLATE_CREATOR,
                name=_normalize_localized(item.get("name") or {"en": "Template"}),
                description=_normalize_localized(item.get("description") or ""),
                category=str(item.get("category") or "general")[:64],
                presentation_style=(
                    item.get("presentation_style")
                    if item.get("presentation_style") in ("classic", "focused")
                    else "classic"
                ),
                language_mode=(
                    item.get("language_mode")
                    if item.get("language_mode") in ("en", "ar", "both")
                    else "both"
                ),
                default_language=(
                    item.get("default_language")
                    if item.get("default_language") in ("en", "ar")
                    else "en"
                ),
                schema_snapshot=clean_schema,
                theme=item.get("theme") if isinstance(item.get("theme"), dict) else {},
                settings=_normalize_form_settings(item.get("settings") if isinstance(item.get("settings"), dict) else {}),
                is_featured=False,
            )
        )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()


def _check_template_access(tpl: FormTemplate | None, actor: FormsActor) -> FormTemplate:
    if tpl is None or tpl.category == _TEMPLATE_TOMBSTONE_CATEGORY:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    if not actor.is_super_admin:
        if actor.tenant_id is None and tpl.tenant_id is not None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
        if actor.tenant_id is not None and tpl.tenant_id != actor.tenant_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    return tpl


async def list_templates(
    db: AsyncSession,
    actor: FormsActor,
    *,
    category: str | None = None,
) -> list[FormTemplate]:
    await _ensure_starter_templates(db)
    q = select(FormTemplate).where(FormTemplate.category != _TEMPLATE_TOMBSTONE_CATEGORY)
    if category and category.strip():
        q = q.where(FormTemplate.category == category.strip())
    if not actor.is_super_admin:
        if actor.tenant_id is None:
            q = q.where(FormTemplate.tenant_id.is_(None))
        else:
            q = q.where(
                or_(
                    FormTemplate.tenant_id.is_(None),
                    FormTemplate.tenant_id == actor.tenant_id,
                )
            )
    return list(
        (
            await db.execute(q.order_by(FormTemplate.is_featured.desc(), FormTemplate.created_at.desc()))
        ).scalars().all()
    )


async def delete_template(
    db: AsyncSession,
    actor: FormsActor,
    template_id: UUID,
) -> None:
    tpl = _check_template_access(await db.get(FormTemplate, template_id), actor)
    # Keep a tombstone for seeded starters so they are not re-seeded on the next list.
    if tpl.created_by_id == _SYSTEM_TEMPLATE_CREATOR and tpl.id in _STARTER_TEMPLATE_IDS:
        tpl.category = _TEMPLATE_TOMBSTONE_CATEGORY
    else:
        await db.delete(tpl)
    await db.commit()


async def update_template(
    db: AsyncSession,
    actor: FormsActor,
    template_id: UUID,
    payload: FormTemplateUpdateRequest,
) -> FormTemplate:
    tpl = _check_template_access(await db.get(FormTemplate, template_id), actor)
    data = payload.model_dump(exclude_unset=True)

    if "source_form_id" in data and data["source_form_id"] is not None:
        src = _check_form_access(await db.get(Form, data["source_form_id"]), actor)
        tpl.schema_snapshot = sanitize_schema(src.draft_schema or {"schema_version": 1, "blocks": []})
        tpl.theme = src.theme or {}
        tpl.settings = _normalize_form_settings(src.settings or {})
        tpl.presentation_style = src.presentation_style
        tpl.language_mode = src.language_mode
        tpl.default_language = src.default_language

    if "schema_snapshot" in data and data["schema_snapshot"] is not None:
        try:
            tpl.schema_snapshot = sanitize_schema(data["schema_snapshot"])
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
            ) from exc
    if "name" in data and data["name"] is not None:
        tpl.name = _normalize_localized(data["name"])
    if "description" in data and data["description"] is not None:
        tpl.description = _normalize_localized(data["description"])
    if "category" in data and data["category"]:
        tpl.category = str(data["category"]).strip()[:64] or "general"
    if "presentation_style" in data and data["presentation_style"] in ("classic", "focused"):
        tpl.presentation_style = data["presentation_style"]
    if "language_mode" in data and data["language_mode"] in ("en", "ar", "both"):
        tpl.language_mode = data["language_mode"]
    if "default_language" in data and data["default_language"] in ("en", "ar"):
        tpl.default_language = data["default_language"]
    if "theme" in data and isinstance(data["theme"], dict):
        tpl.theme = data["theme"]
    if "settings" in data and isinstance(data["settings"], dict):
        tpl.settings = _normalize_form_settings(data["settings"])
    if "is_featured" in data and data["is_featured"] is not None:
        if actor.is_super_admin or actor.tenant_id is None:
            tpl.is_featured = bool(data["is_featured"])

    await db.commit()
    await db.refresh(tpl)
    return tpl


async def create_template(
    db: AsyncSession,
    actor: FormsActor,
    payload: FormTemplateCreateRequest,
) -> FormTemplate:
    schema_snapshot = payload.schema_snapshot
    theme = payload.theme
    settings = payload.settings
    presentation_style = payload.presentation_style
    language_mode = payload.language_mode
    default_language = payload.default_language

    if payload.source_form_id is not None:
        src = _check_form_access(await db.get(Form, payload.source_form_id), actor)
        schema_snapshot = src.draft_schema or {"schema_version": 1, "blocks": []}
        theme = src.theme or {}
        settings = src.settings or {}
        presentation_style = src.presentation_style  # type: ignore[assignment]
        language_mode = src.language_mode  # type: ignore[assignment]
        default_language = src.default_language  # type: ignore[assignment]

    try:
        clean_schema = sanitize_schema(schema_snapshot)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    tpl = FormTemplate(
        tenant_id=None if actor.is_super_admin and payload.is_featured else actor.tenant_id,
        created_by_id=actor.user_id,
        name=_normalize_localized(payload.name),
        description=_normalize_localized(payload.description),
        category=(payload.category or "general").strip()[:64],
        presentation_style=presentation_style,
        language_mode=language_mode,
        default_language=default_language,
        schema_snapshot=clean_schema,
        theme=theme or {},
        settings=_normalize_form_settings(settings or {}),
        is_featured=bool(payload.is_featured and (actor.is_super_admin or actor.tenant_id is None)),
    )
    db.add(tpl)
    await db.commit()
    await db.refresh(tpl)
    return tpl


async def create_form_from_template(
    db: AsyncSession,
    actor: FormsActor,
    template_id: UUID,
) -> dict[str, Any]:
    tpl = _check_template_access(await db.get(FormTemplate, template_id), actor)
    req = FormCreateRequest(
        title=tpl.name or {"en": "New Form"},
        description=tpl.description or "",
        presentation_style=tpl.presentation_style if tpl.presentation_style in ("classic", "focused") else "classic",
        language_mode=tpl.language_mode if tpl.language_mode in ("en", "ar", "both") else "both",
        default_language=tpl.default_language if tpl.default_language in ("en", "ar") else "en",
        draft_schema=tpl.schema_snapshot or {"schema_version": 1, "blocks": []},
        theme=tpl.theme or {},
        settings=tpl.settings or {},
    )
    return await create_form(db, actor, req)


# --- Public Operations ---


def _parse_iso_dt(raw: Any) -> datetime | None:
    if not raw or not isinstance(raw, str):
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _compute_availability(
    form: Form,
    settings_doc: dict[str, Any],
    submission_count: int,
) -> str:
    if form.status != "published":
        return "closed"
    now = _utcnow()
    open_at = _parse_iso_dt(settings_doc.get("open_at"))
    close_at = _parse_iso_dt(settings_doc.get("close_at"))
    if open_at and now < open_at:
        return "not_open_yet"
    if close_at and now > close_at:
        return "closed"
    max_subs = settings_doc.get("max_submissions")
    if max_subs is not None and int(max_subs) > 0 and submission_count >= int(max_subs):
        return "limit_reached"
    return "open"


async def _get_published_form_and_version(
    db: AsyncSession,
    slug: str,
) -> tuple[Form, FormVersion, int]:
    form = (
        await db.execute(
            select(Form).where(Form.slug == slug, Form.deleted_at.is_(None))
        )
    ).scalars().first()
    if form is None or form.published_version_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form not found")
    version = await db.get(FormVersion, form.published_version_id)
    if version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Published form version not found")
    sub_count = int(
        (
            await db.execute(
                select(func.count(FormSubmission.id)).where(
                    FormSubmission.form_id == form.id,
                    FormSubmission.status == "completed",
                )
            )
        ).scalar_one()
    )
    return form, version, sub_count


def _has_capped_options(blocks: list[dict[str, Any]]) -> bool:
    for b in blocks:
        if b.get("type") not in OPTION_BLOCK_TYPES:
            continue
        for opt in b.get("options") or []:
            cap = opt.get("max_capacity")
            if isinstance(cap, (int, float)) and not isinstance(cap, bool) and cap >= 1:
                return True
    return False


async def _get_option_usage_map(
    db: AsyncSession,
    form_id: UUID,
    blocks: list[dict[str, Any]],
    *,
    exclude_submission_id: UUID | None = None,
) -> dict[str, dict[str, int]]:
    capped_block_ids = [
        str(b["id"])
        for b in blocks
        if b.get("type") in OPTION_BLOCK_TYPES
        and any(
            isinstance(o.get("max_capacity"), (int, float))
            and not isinstance(o.get("max_capacity"), bool)
            and o.get("max_capacity") >= 1
            for o in (b.get("options") or [])
        )
    ]
    if not capped_block_ids:
        return {}

    usage: dict[str, dict[str, int]] = {bid: {} for bid in capped_block_ids}
    params: dict[str, Any] = {"fid": form_id}
    exclude_clause = ""
    if exclude_submission_id is not None:
        exclude_clause = "AND s.id <> :excl_id"
        params["excl_id"] = exclude_submission_id

    scalar_sql = text(
        f"""
        SELECT kv.key AS block_id, kv.value #>> '{{}}' AS opt_val, COUNT(*)::int AS cnt
        FROM forms_submissions s,
             jsonb_each(s.answers) AS kv(key, value)
        WHERE s.form_id = :fid
          AND s.status = 'completed'
          {exclude_clause}
          AND jsonb_typeof(kv.value) = 'string'
        GROUP BY kv.key, opt_val
        """
    )
    for bid, opt_val, cnt in (await db.execute(scalar_sql, params)).all():
        bid_s = str(bid)
        if bid_s in usage and opt_val:
            usage[bid_s][str(opt_val)] = usage[bid_s].get(str(opt_val), 0) + int(cnt)

    array_sql = text(
        f"""
        SELECT kv.key AS block_id, elem.val AS opt_val, COUNT(*)::int AS cnt
        FROM forms_submissions s,
             jsonb_each(s.answers) AS kv(key, value),
             jsonb_array_elements_text(kv.value) AS elem(val)
        WHERE s.form_id = :fid
          AND s.status = 'completed'
          {exclude_clause}
          AND jsonb_typeof(kv.value) = 'array'
        GROUP BY kv.key, elem.val
        """
    )
    for bid, opt_val, cnt in (await db.execute(array_sql, params)).all():
        bid_s = str(bid)
        if bid_s in usage and opt_val:
            usage[bid_s][str(opt_val)] = usage[bid_s].get(str(opt_val), 0) + int(cnt)

    return usage


async def get_public_form_by_slug(
    db: AsyncSession,
    slug: str,
    requested_lang: str | None = None,
) -> dict[str, Any]:
    form, version, sub_count = await _get_published_form_and_version(db, slug)
    settings_doc = version.settings_snapshot or {}
    schema_doc = version.schema_snapshot or {"schema_version": 1, "blocks": []}
    availability = _compute_availability(form, settings_doc, sub_count)
    effective_lang = resolve_effective_language(
        form.language_mode, form.default_language, requested_lang
    )
    option_usage = await _get_option_usage_map(db, form.id, schema_doc.get("blocks") or [])
    return {
        "id": form.id,
        "slug": form.slug,
        "title": form.title or {},
        "description": form.description or {},
        "presentation_style": form.presentation_style,
        "language_mode": form.language_mode,
        "default_language": form.default_language,
        "effective_language": effective_lang,
        "availability": availability,
        "version_number": version.version_number,
        "schema_snapshot": schema_doc,
        "theme": version.theme_snapshot or {},
        "settings": settings_doc,
        "submission_count": sub_count,
        "option_usage": option_usage,
    }


async def record_view_event(
    db: AsyncSession,
    slug: str,
    payload: PublicEventRequest,
) -> None:
    form, _, _ = await _get_published_form_and_version(db, slug)
    event = FormView(
        form_id=form.id,
        session_key=payload.session_key[:64],
        event_type=payload.event_type,
        block_id=payload.block_id,
        language=payload.language,
        utm_source=payload.utm_source,
        utm_medium=payload.utm_medium,
        utm_campaign=payload.utm_campaign,
        referrer=payload.referrer,
    )
    db.add(event)
    await db.commit()


async def save_public_draft(
    db: AsyncSession,
    slug: str,
    payload: PublicDraftSaveRequest,
    *,
    respondent_user_id: UUID | None = None,
) -> dict[str, Any]:
    form, version, sub_count = await _get_published_form_and_version(db, slug)
    settings_doc = version.settings_snapshot or {}
    if not bool(settings_doc.get("allow_save_resume")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Save & resume is not enabled for this form.",
        )
    availability = _compute_availability(form, settings_doc, sub_count)
    if availability != "open":
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail={"availability": availability, "message": "This form is no longer accepting responses."},
        )

    effective_lang = resolve_effective_language(
        form.language_mode, form.default_language, payload.language
    )
    now = _utcnow()
    sub: FormSubmission | None = None
    if payload.resume_token:
        sub = (
            await db.execute(
                select(FormSubmission).where(
                    FormSubmission.form_id == form.id,
                    FormSubmission.resume_token == payload.resume_token.strip(),
                )
            )
        ).scalars().first()
        if sub is not None and sub.status != "partial":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This response has already been submitted.",
            )

    if sub is None:
        sub = FormSubmission(
            form_id=form.id,
            form_version_id=version.id,
            tenant_id=form.tenant_id,
            respondent_user_id=respondent_user_id,
            status="partial",
            resume_token=secrets.token_urlsafe(24),
            submitted_language=effective_lang,
            answers=payload.answers or {},
            computed={},
            metadata_json={
                "utm_source": payload.utm_source,
                "utm_medium": payload.utm_medium,
                "utm_campaign": payload.utm_campaign,
                "referrer": payload.referrer,
                "prefill": payload.prefill or {},
                "session_key": payload.session_key,
            },
            started_at=now,
            submitted_at=now,
        )
        db.add(sub)
    else:
        sub.answers = payload.answers or {}
        sub.submitted_language = effective_lang
        sub.updated_at = now

    await db.commit()
    await db.refresh(sub)
    return {
        "submission_id": sub.id,
        "resume_token": str(sub.resume_token),
        "status": sub.status,
        "answers": sub.answers or {},
        "submitted_language": sub.submitted_language,
        "updated_at": sub.updated_at,
    }


async def get_public_draft(
    db: AsyncSession,
    slug: str,
    token: str,
) -> dict[str, Any]:
    form, version, _ = await _get_published_form_and_version(db, slug)
    settings_doc = version.settings_snapshot or {}
    sub = (
        await db.execute(
            select(FormSubmission).where(
                FormSubmission.form_id == form.id,
                FormSubmission.resume_token == token.strip(),
            )
        )
    ).scalars().first()
    if sub is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found")
    if sub.status == "partial" and not bool(settings_doc.get("allow_save_resume")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Save & resume is not enabled for this form.",
        )
    if sub.status == "completed" and not bool(settings_doc.get("allow_edit_after_submit")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Editing submitted responses is not enabled for this form.",
        )
    # Note: pending_payment drafts are always restorable via valid resume_token
    # so cancelled Stripe checkouts seamlessly restore respondent answers.
    return {
        "submission_id": sub.id,
        "resume_token": str(sub.resume_token),
        "status": sub.status,
        "answers": sub.answers or {},
        "submitted_language": sub.submitted_language,
        "updated_at": sub.updated_at,
    }


def _extract_respondent_email(
    schema_doc: dict[str, Any],
    settings_doc: dict[str, Any],
    cleaned_answers: dict[str, Any],
) -> str | None:
    target_bid = settings_doc.get("respondent_email_block_id")
    if target_bid:
        val = cleaned_answers.get(str(target_bid))
        if isinstance(val, str) and "@" in val:
            return val.strip().lower()
    for block in (schema_doc or {}).get("blocks") or []:
        if block.get("type") == "email":
            val = cleaned_answers.get(str(block.get("id") or ""))
            if isinstance(val, str) and "@" in val:
                return val.strip().lower()
    return None


def _build_submit_response(
    form: Form,
    settings_doc: dict[str, Any],
    submission: FormSubmission,
    effective_lang: str,
    allow_edit: bool,
    job_ids: list[UUID],
    *,
    checkout_url: str | None = None,
    payment_status: str | None = None,
) -> dict[str, Any]:
    enable_receipt = bool(settings_doc.get("enable_pdf_receipt"))
    is_paid_or_free = submission.status == "completed"
    return {
        "submission_id": submission.id,
        "submitted_at": submission.submitted_at,
        "submitted_language": effective_lang,
        "thank_you_title": settings_doc.get("thank_you_title") or {"en": "Thank you", "ar": "شكرًا لك"},
        "thank_you_message": settings_doc.get("thank_you_message") or {
            "en": "Your response has been recorded.",
            "ar": "تم تسجيل إجابتك بنجاح.",
        },
        "redirect_url": _normalize_redirect_url(settings_doc.get("redirect_url")),
        "edit_token": (
            str(submission.resume_token)
            if is_paid_or_free and allow_edit and submission.resume_token
            else None
        ),
        "resume_token": (
            str(submission.resume_token)
            if submission.status == "pending_payment" and submission.resume_token
            else None
        ),
        "computed": submission.computed or {},
        "receipt_token": (
            sign_receipt_token(form.id, submission.id)
            if is_paid_or_free and enable_receipt
            else None
        ),
        "checkout_url": checkout_url,
        "payment_status": payment_status,
        "_delivery_job_ids": job_ids,
    }


async def _finalize_paid_submission(
    db: AsyncSession,
    adapter: FormsHostAdapter,
    form: Form,
    version: FormVersion,
    submission: FormSubmission,
    *,
    payment_intent_id: str | None = None,
    amount_total_minor: int | None = None,
) -> list[UUID]:
    locked = (
        await db.execute(
            select(FormSubmission)
            .where(FormSubmission.id == submission.id)
            .with_for_update()
        )
    ).scalars().first()
    if locked is None:
        return []

    computed = dict(locked.computed or {})
    payment = dict(computed.get("payment") or {}) if isinstance(computed.get("payment"), dict) else {}
    if locked.status == "completed" and payment.get("status") == "paid":
        return []

    now = _utcnow()
    payment["status"] = "paid"
    if payment_intent_id:
        payment["payment_intent_id"] = payment_intent_id
    if amount_total_minor is not None:
        payment["amount_total_minor"] = int(amount_total_minor)
    payment["paid_at"] = now.isoformat()
    computed["payment"] = payment

    locked.computed = computed
    locked.status = "completed"
    locked.submitted_at = now
    locked.updated_at = now

    meta = locked.metadata_json or {}
    db.add(
        FormView(
            form_id=form.id,
            session_key=(str(meta.get("session_key") or f"sub_{uuid.uuid4().hex[:16]}"))[:64],
            event_type="submit",
            language=locked.submitted_language or form.default_language,
            utm_source=meta.get("utm_source"),
            utm_medium=meta.get("utm_medium"),
            utm_campaign=meta.get("utm_campaign"),
            referrer=meta.get("referrer"),
            created_at=now,
        )
    )
    await db.flush()
    enqueued_jobs = enqueue_delivery_jobs(
        db, form, version, locked, locked.submitted_language or form.default_language
    )
    await db.flush()
    await adapter.on_submission_committed(db, form=form, submission=locked)
    await db.commit()
    await db.refresh(submission)
    return [j.id for j in enqueued_jobs]


async def submit_public_form(
    db: AsyncSession,
    adapter: FormsHostAdapter,
    slug: str,
    payload: PublicSubmitRequest,
    *,
    respondent_user_id: UUID | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> dict[str, Any]:
    form, version, sub_count = await _get_published_form_and_version(db, slug)
    settings_doc = version.settings_snapshot or {}
    schema_doc = version.schema_snapshot or {"schema_version": 1, "blocks": []}
    blocks = schema_doc.get("blocks") or []

    existing_sub: FormSubmission | None = None
    if payload.resume_token:
        existing_sub = (
            await db.execute(
                select(FormSubmission).where(
                    FormSubmission.form_id == form.id,
                    FormSubmission.resume_token == payload.resume_token.strip(),
                )
            )
        ).scalars().first()
        if existing_sub is not None and existing_sub.status == "completed":
            if not bool(settings_doc.get("allow_edit_after_submit")):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Editing submitted responses is not enabled for this form.",
                )

    is_editing_completed = existing_sub is not None and existing_sub.status == "completed"
    if not is_editing_completed:
        availability = _compute_availability(form, settings_doc, sub_count)
        if availability != "open":
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail={
                    "availability": availability,
                    "message": resolve_text(
                        settings_doc.get("closed_message"),
                        resolve_effective_language(form.language_mode, form.default_language, payload.language),
                    )
                    or "This form is no longer accepting responses.",
                },
            )

    effective_lang = resolve_effective_language(
        form.language_mode, form.default_language, payload.language
    )
    cleaned_answers, errors = validate_submission_answers(
        schema_doc, payload.answers or {}, effective_lang
    )
    if errors:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"message": "Validation failed", "field_errors": errors},
        )

    # Race-safe option capacity enforcement (locks the form row while verifying slot counts)
    if _has_capped_options(blocks):
        await db.execute(
            text("SELECT id FROM forms_forms WHERE id = :fid FOR UPDATE"),
            {"fid": form.id},
        )
        usage_map = await _get_option_usage_map(
            db,
            form.id,
            blocks,
            exclude_submission_id=existing_sub.id if is_editing_completed else None,
        )
        cap_errors: dict[str, str] = {}
        for block in blocks:
            bid = str(block["id"])
            if bid not in cleaned_answers or block.get("type") not in OPTION_BLOCK_TYPES:
                continue
            raw_sel = cleaned_answers[bid]
            selected_ids = raw_sel if isinstance(raw_sel, list) else [raw_sel]
            block_usage = usage_map.get(bid, {})
            for opt in block.get("options") or []:
                cap = opt.get("max_capacity")
                if not isinstance(cap, (int, float)) or isinstance(cap, bool) or cap < 1:
                    continue
                oid = str(opt.get("id") or "")
                if oid in selected_ids and block_usage.get(oid, 0) >= int(cap):
                    opt_label = resolve_text(opt.get("label"), effective_lang) or oid
                    cap_errors[bid] = (
                        f"الخيار «{opt_label}» مكتمل العدد."
                        if effective_lang == "ar"
                        else f"\"{opt_label}\" is full."
                    )
                    break
        if cap_errors:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "message": "Selected option is full",
                    "field_errors": cap_errors,
                    "option_usage": usage_map,
                },
            )

    now = _utcnow()
    started_at = (
        now - timedelta(milliseconds=payload.duration_ms)
        if payload.duration_ms is not None
        else None
    )
    allow_edit = bool(settings_doc.get("allow_edit_after_submit"))
    computed_data = compute_submission_score(schema_doc, settings_doc, cleaned_answers)
    payment_calc = (
        None
        if is_editing_completed
        else compute_submission_payment(
            schema_doc, settings_doc, cleaned_answers, form.title, effective_lang
        )
    )
    requires_payment = bool(payment_calc and payment_calc["amount_minor"] > 0)

    if requires_payment and payment_calc is not None:
        prev_payment = (
            (existing_sub.computed or {}).get("payment")
            if existing_sub is not None and isinstance(existing_sub.computed, dict)
            else None
        )
        attempt = int(prev_payment.get("attempt", 0)) + 1 if isinstance(prev_payment, dict) else 1
        computed_data["payment"] = {
            "status": "pending",
            "subtotal": payment_calc["subtotal"],
            "tax_mode": payment_calc["tax_mode"],
            "tax_rate": payment_calc["tax_rate"],
            "tax_label": payment_calc["tax_label"],
            "tax_amount": payment_calc["tax_amount"],
            "amount": payment_calc["amount"],
            "amount_minor": payment_calc["amount_minor"],
            "currency": payment_calc["currency"],
            "line_items": payment_calc["line_items"],
            "attempt": attempt,
        }
        if existing_sub is not None:
            existing_sub.answers = cleaned_answers
            existing_sub.computed = computed_data
            existing_sub.submitted_language = effective_lang
            existing_sub.status = "pending_payment"
            existing_sub.updated_at = now
            if not existing_sub.resume_token:
                existing_sub.resume_token = secrets.token_urlsafe(24)
            submission = existing_sub
        else:
            submission = FormSubmission(
                form_id=form.id,
                form_version_id=version.id,
                tenant_id=form.tenant_id,
                respondent_user_id=respondent_user_id,
                status="pending_payment",
                resume_token=secrets.token_urlsafe(24),
                submitted_language=effective_lang,
                answers=cleaned_answers,
                computed=computed_data,
                metadata_json={
                    "utm_source": payload.utm_source,
                    "utm_medium": payload.utm_medium,
                    "utm_campaign": payload.utm_campaign,
                    "referrer": payload.referrer,
                    "duration_ms": payload.duration_ms,
                    "ip_address": ip_address,
                    "user_agent": (user_agent or "")[:255],
                    "prefill": payload.prefill or {},
                    "session_key": payload.session_key,
                },
                started_at=started_at,
                submitted_at=now,
            )
            db.add(submission)

        await db.flush()
        frontend_base = adapter.get_frontend_base_url().rstrip("/")
        success_url = (
            f"{frontend_base}/f/{form.slug}/{effective_lang}"
            "?payment=success&session_id={CHECKOUT_SESSION_ID}"
        )
        cancel_url = (
            f"{frontend_base}/f/{form.slug}/{effective_lang}"
            f"?payment=cancelled&resume={submission.resume_token}"
        )
        customer_email = _extract_respondent_email(schema_doc, settings_doc, cleaned_answers)
        idem_key = f"forms-sub-{submission.id}" if attempt == 1 else f"forms-sub-{submission.id}-{attempt}"
        checkout = await adapter.create_checkout_session(
            currency=payment_calc["currency"],
            line_items=payment_calc["stripe_line_items"],
            success_url=success_url,
            cancel_url=cancel_url,
            customer_email=customer_email,
            metadata={
                "forms_submission_id": str(submission.id),
                "forms_form_id": str(form.id),
                "forms_slug": form.slug,
            },
            allow_promotion_codes=bool(settings_doc.get("payment_allow_promo_codes")),
            automatic_tax=bool(payment_calc["automatic_tax"]),
            idempotency_key=idem_key,
        )
        submission.computed = {
            **computed_data,
            "payment": {
                **computed_data["payment"],
                "checkout_session_id": checkout["session_id"],
            },
        }
        await db.commit()
        await db.refresh(submission)
        return _build_submit_response(
            form,
            settings_doc,
            submission,
            effective_lang,
            allow_edit,
            [],
            checkout_url=checkout["checkout_url"],
            payment_status="pending",
        )

    if existing_sub is not None:
        existing_sub.answers = cleaned_answers
        existing_sub.computed = computed_data
        existing_sub.submitted_language = effective_lang
        existing_sub.status = "completed"
        existing_sub.submitted_at = now
        existing_sub.updated_at = now
        if allow_edit and not existing_sub.resume_token:
            existing_sub.resume_token = secrets.token_urlsafe(24)
        submission = existing_sub
    else:
        submission = FormSubmission(
            form_id=form.id,
            form_version_id=version.id,
            tenant_id=form.tenant_id,
            respondent_user_id=respondent_user_id,
            status="completed",
            resume_token=secrets.token_urlsafe(24) if allow_edit else None,
            submitted_language=effective_lang,
            answers=cleaned_answers,
            computed=computed_data,
            metadata_json={
                "utm_source": payload.utm_source,
                "utm_medium": payload.utm_medium,
                "utm_campaign": payload.utm_campaign,
                "referrer": payload.referrer,
                "duration_ms": payload.duration_ms,
                "ip_address": ip_address,
                "user_agent": (user_agent or "")[:255],
                "prefill": payload.prefill or {},
                "session_key": payload.session_key,
            },
            started_at=started_at,
            submitted_at=now,
        )
        db.add(submission)

    if not is_editing_completed:
        db.add(
            FormView(
                form_id=form.id,
                session_key=(payload.session_key or f"sub_{uuid.uuid4().hex[:16]}")[:64],
                event_type="submit",
                language=effective_lang,
                utm_source=payload.utm_source,
                utm_medium=payload.utm_medium,
                utm_campaign=payload.utm_campaign,
                referrer=payload.referrer,
                created_at=now,
            )
        )
    await db.flush()
    enqueued_jobs = (
        enqueue_delivery_jobs(db, form, version, submission, effective_lang)
        if not is_editing_completed
        else []
    )
    await db.flush()
    await adapter.on_submission_committed(db, form=form, submission=submission)
    await db.commit()
    await db.refresh(submission)

    return _build_submit_response(
        form,
        settings_doc,
        submission,
        effective_lang,
        allow_edit,
        [j.id for j in enqueued_jobs],
    )


async def verify_public_payment(
    db: AsyncSession,
    adapter: FormsHostAdapter,
    slug: str,
    session_id: str,
) -> dict[str, Any]:
    form, version, _ = await _get_published_form_and_version(db, slug)
    session = await adapter.retrieve_checkout_session(session_id)
    meta = session.get("metadata") or {}
    if meta.get("forms_form_id") != str(form.id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment session not found")
    sub_id_raw = meta.get("forms_submission_id")
    if not sub_id_raw:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")
    try:
        sub_id = UUID(str(sub_id_raw))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid submission ID") from exc

    submission = await db.get(FormSubmission, sub_id)
    if submission is None or submission.form_id != form.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    settings_doc = version.settings_snapshot or {}
    allow_edit = bool(settings_doc.get("allow_edit_after_submit"))
    effective_lang = submission.submitted_language or form.default_language
    job_ids: list[UUID] = []

    if str(session.get("payment_status") or "").lower() == "paid":
        job_ids = await _finalize_paid_submission(
            db,
            adapter,
            form,
            version,
            submission,
            payment_intent_id=session.get("payment_intent"),
            amount_total_minor=session.get("amount_total"),
        )
        pay_status = "paid"
    else:
        payment = (submission.computed or {}).get("payment") if isinstance(submission.computed, dict) else {}
        pay_status = str((payment or {}).get("status") or "pending")

    return _build_submit_response(
        form,
        settings_doc,
        submission,
        effective_lang,
        allow_edit,
        job_ids,
        payment_status=pay_status,
    )


async def handle_stripe_webhook(
    db: AsyncSession,
    adapter: FormsHostAdapter,
    payload_bytes: bytes,
    sig_header: str,
) -> tuple[str, list[UUID]]:
    try:
        event = adapter.construct_stripe_webhook_event(payload_bytes, sig_header)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    event_type = str(event.get("type") or "")
    obj = event.get("data") or {}
    meta = obj.get("metadata") or {}

    if event_type in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        sub_id_raw = meta.get("forms_submission_id")
        if not sub_id_raw:
            return "ignored", []
        try:
            sub_id = UUID(str(sub_id_raw))
        except ValueError:
            return "ignored", []
        submission = await db.get(FormSubmission, sub_id)
        if submission is None:
            return "ignored", []
        form = await db.get(Form, submission.form_id)
        version = await db.get(FormVersion, submission.form_version_id)
        if form is None or version is None:
            return "ignored", []
        job_ids = await _finalize_paid_submission(
            db,
            adapter,
            form,
            version,
            submission,
            payment_intent_id=obj.get("payment_intent"),
            amount_total_minor=obj.get("amount_total"),
        )
        return "handled", job_ids

    if event_type in ("checkout.session.expired", "checkout.session.async_payment_failed"):
        sub_id_raw = meta.get("forms_submission_id")
        if not sub_id_raw:
            return "ignored", []
        try:
            sub_id = UUID(str(sub_id_raw))
        except ValueError:
            return "ignored", []
        submission = await db.get(FormSubmission, sub_id)
        if submission is not None and submission.status == "pending_payment":
            computed = dict(submission.computed or {})
            payment = dict(computed.get("payment") or {})
            payment["status"] = "expired"
            computed["payment"] = payment
            submission.computed = computed
            submission.updated_at = _utcnow()
            await db.commit()
        return "handled", []

    if event_type == "charge.refunded":
        if not obj.get("refunded"):
            return "ignored", []
        pi_id = obj.get("payment_intent")
        if not pi_id:
            return "ignored", []
        submission = (
            await db.execute(
                select(FormSubmission).where(
                    FormSubmission.computed["payment"]["payment_intent_id"].astext == str(pi_id)
                )
            )
        ).scalars().first()
        if submission is not None:
            computed = dict(submission.computed or {})
            payment = dict(computed.get("payment") or {})
            if payment.get("status") != "refunded":
                payment["status"] = "refunded"
                payment["refunded_at"] = _utcnow().isoformat()
                computed["payment"] = payment
                submission.computed = computed
                submission.updated_at = _utcnow()
                await db.commit()
            return "handled", []
        return "ignored", []

    return "ignored", []


async def list_delivery_jobs(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
    *,
    limit: int = 100,
) -> list[FormDeliveryJob]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    safe_limit = max(1, min(limit, 250))
    return list(
        (
            await db.execute(
                select(FormDeliveryJob)
                .where(FormDeliveryJob.form_id == form.id)
                .order_by(FormDeliveryJob.created_at.desc())
                .limit(safe_limit)
            )
        ).scalars().all()
    )


async def retry_delivery_job(
    db: AsyncSession,
    adapter: FormsHostAdapter,
    actor: FormsActor,
    form_id: UUID,
    job_id: UUID,
) -> FormDeliveryJob:
    form = _check_form_access(await db.get(Form, form_id), actor)
    job = await db.get(FormDeliveryJob, job_id)
    if job is None or job.form_id != form.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Delivery job not found")
    submission = await db.get(FormSubmission, job.submission_id)
    if submission is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")
    version = await db.get(FormVersion, submission.form_version_id)
    if version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form version not found")
    return await dispatch_delivery_job(db, adapter, job, form, version, submission)


async def generate_admin_receipt_pdf(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
    submission_id: UUID,
    lang: str | None = None,
) -> tuple[str, bytes]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    submission = await db.get(FormSubmission, submission_id)
    if submission is None or submission.form_id != form.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")
    version = await db.get(FormVersion, submission.form_version_id)
    schema_snapshot = (version.schema_snapshot if version else None) or form.draft_schema or {}
    eff_lang = lang if lang in ("en", "ar") else (submission.submitted_language or "en")
    pdf_bytes = generate_submission_receipt_pdf(form, schema_snapshot, submission, eff_lang)
    return form.slug, pdf_bytes


async def generate_public_receipt_pdf(
    db: AsyncSession,
    slug: str,
    submission_id: UUID,
    token: str,
    lang: str | None = None,
) -> tuple[str, bytes]:
    form, _, _ = await _get_published_form_and_version(db, slug)
    if not verify_receipt_token(form.id, submission_id, token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid receipt token")
    submission = await db.get(FormSubmission, submission_id)
    if submission is None or submission.form_id != form.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")
    version = await db.get(FormVersion, submission.form_version_id)
    schema_snapshot = (version.schema_snapshot if version else None) or {}
    eff_lang = lang if lang in ("en", "ar") else (submission.submitted_language or "en")
    pdf_bytes = generate_submission_receipt_pdf(form, schema_snapshot, submission, eff_lang)
    return form.slug, pdf_bytes


# --- Submissions & Exports ---


async def list_submissions_paged(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
    *,
    page: int = 1,
    page_size: int = 20,
    search: str | None = None,
    language: str | None = None,
    status_filter: str = "completed",
) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    base = select(FormSubmission).where(FormSubmission.form_id == form.id)
    if status_filter in ("completed", "partial", "pending_payment"):
        base = base.where(FormSubmission.status == status_filter)
    if language in ("en", "ar"):
        base = base.where(FormSubmission.submitted_language == language)
    if search and search.strip():
        needle = f"%{search.strip()}%"
        base = base.where(cast(FormSubmission.answers, String).ilike(needle))

    total = int((await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one())
    rows = (
        await db.execute(
            base.order_by(FormSubmission.submitted_at.desc()).offset(offset).limit(safe_size)
        )
    ).scalars().all()
    items = [_serialize_submission(s) for s in rows]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


async def get_submission(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
    submission_id: UUID,
) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    sub = await db.get(FormSubmission, submission_id)
    if sub is None or sub.form_id != form.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")
    return _serialize_submission(sub)


async def delete_submission(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
    submission_id: UUID,
) -> None:
    form = _check_form_access(await db.get(Form, form_id), actor)
    sub = await db.get(FormSubmission, submission_id)
    if sub is None or sub.form_id != form.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")
    await db.delete(sub)
    await db.commit()


async def list_all_submissions_for_export(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
) -> tuple[Form, dict[str, Any], list[FormSubmission]]:
    form = _check_form_access(await db.get(Form, form_id), actor)
    schema_snapshot = form.draft_schema or {"schema_version": 1, "blocks": []}
    if form.published_version_id:
        ver = await db.get(FormVersion, form.published_version_id)
        if ver is not None and ver.schema_snapshot:
            schema_snapshot = ver.schema_snapshot
    subs = list(
        (
            await db.execute(
                select(FormSubmission)
                .where(FormSubmission.form_id == form.id, FormSubmission.status == "completed")
                .order_by(FormSubmission.submitted_at.desc())
            )
        ).scalars().all()
    )
    return form, schema_snapshot, subs


# --- Analytics (SQL Aggregations) ---


async def get_form_analytics(
    db: AsyncSession,
    actor: FormsActor,
    form_id: UUID,
) -> dict[str, Any]:
    form = _check_form_access(await db.get(Form, form_id), actor)

    # Active schema for block labels & option lists
    schema_doc = form.draft_schema or {"blocks": []}
    if form.published_version_id:
        ver = await db.get(FormVersion, form.published_version_id)
        if ver and ver.schema_snapshot:
            schema_doc = ver.schema_snapshot
    blocks = [b for b in (schema_doc.get("blocks") or []) if isinstance(b, dict)]

    # Funnel metrics in one SQL grouped query
    funnel_rows = (
        await db.execute(
            select(FormView.event_type, func.count(func.distinct(FormView.session_key)))
            .where(FormView.form_id == form.id, FormView.event_type.in_(["view", "start", "submit"]))
            .group_by(FormView.event_type)
        )
    ).all()
    funnel = {evt: int(cnt) for evt, cnt in funnel_rows}

    total_submissions = int(
        (
            await db.execute(
                select(func.count(FormSubmission.id)).where(
                    FormSubmission.form_id == form.id,
                    FormSubmission.status == "completed",
                )
            )
        ).scalar_one()
    )
    total_views = max(funnel.get("view", 0), total_submissions)
    total_starts = max(funnel.get("start", 0), total_submissions)
    completion_rate = round((total_submissions / total_views) * 100, 1) if total_views > 0 else 0.0

    # Language breakdown (SQL GROUP BY)
    lang_rows = (
        await db.execute(
            select(FormSubmission.submitted_language, func.count(FormSubmission.id))
            .where(FormSubmission.form_id == form.id, FormSubmission.status == "completed")
            .group_by(FormSubmission.submitted_language)
            .order_by(func.count(FormSubmission.id).desc())
        )
    ).all()
    by_language = [{"key": str(k or "en"), "count": int(c)} for k, c in lang_rows]

    # UTM source breakdown (SQL GROUP BY)
    utm_expr = func.coalesce(
        func.nullif(FormSubmission.metadata_json["utm_source"].astext, ""),
        "direct",
    )
    utm_rows = (
        await db.execute(
            select(utm_expr, func.count(FormSubmission.id))
            .where(FormSubmission.form_id == form.id, FormSubmission.status == "completed")
            .group_by(utm_expr)
            .order_by(func.count(FormSubmission.id).desc())
            .limit(12)
        )
    ).all()
    by_utm_source = [{"key": str(k), "count": int(c)} for k, c in utm_rows]

    # Average duration (SQL AVG)
    dur_expr = cast(FormSubmission.metadata_json["duration_ms"].astext, String)
    avg_dur_val = (
        await db.execute(
            select(func.avg(cast(FormSubmission.metadata_json["duration_ms"].astext, Float)))
            .where(
                FormSubmission.form_id == form.id,
                FormSubmission.status == "completed",
                dur_expr.is_not(None),
                dur_expr != "",
            )
        )
    ).scalar_one_or_none()
    avg_duration_ms = round(float(avg_dur_val), 1) if avg_dur_val is not None else None

    # Daily submissions (last 30 days, SQL GROUP BY)
    since = _utcnow() - timedelta(days=30)
    day_expr = cast(FormSubmission.submitted_at, Date)
    daily_rows = (
        await db.execute(
            select(day_expr, func.count(FormSubmission.id))
            .where(
                FormSubmission.form_id == form.id,
                FormSubmission.status == "completed",
                FormSubmission.submitted_at >= since,
            )
            .group_by(day_expr)
            .order_by(day_expr.asc())
        )
    ).all()
    daily_submissions = [{"date": d.isoformat(), "count": int(c)} for d, c in daily_rows if d is not None]

    # Per-block step view counts (SQL GROUP BY)
    step_rows = (
        await db.execute(
            select(FormView.block_id, func.count(func.distinct(FormView.session_key)))
            .where(
                FormView.form_id == form.id,
                FormView.event_type == "step_view",
                FormView.block_id.is_not(None),
            )
            .group_by(FormView.block_id)
        )
    ).all()
    step_views = {str(bid): int(cnt) for bid, cnt in step_rows if bid}

    # Aggregate answered counts & choice breakdowns in SQL over jsonb_each
    answered_counts: dict[str, int] = {}
    choice_counts: dict[str, dict[str, int]] = {}

    if total_submissions > 0:
        ans_sql = text(
            """
            SELECT kv.key AS block_id, COUNT(*)::int AS cnt
            FROM forms_submissions s,
                 jsonb_each(s.answers) AS kv(key, value)
            WHERE s.form_id = :fid
              AND s.status = 'completed'
              AND kv.value IS NOT NULL
              AND kv.value <> 'null'::jsonb
              AND kv.value <> '""'::jsonb
              AND kv.value <> '[]'::jsonb
            GROUP BY kv.key
            """
        )
        for bid, cnt in (await db.execute(ans_sql, {"fid": form.id})).all():
            answered_counts[str(bid)] = int(cnt)

        scalar_choice_sql = text(
            """
            SELECT kv.key AS block_id, kv.value #>> '{}' AS opt_val, COUNT(*)::int AS cnt
            FROM forms_submissions s,
                 jsonb_each(s.answers) AS kv(key, value)
            WHERE s.form_id = :fid
              AND s.status = 'completed'
              AND jsonb_typeof(kv.value) IN ('string', 'number', 'boolean')
            GROUP BY kv.key, opt_val
            """
        )
        for bid, opt_val, cnt in (await db.execute(scalar_choice_sql, {"fid": form.id})).all():
            if opt_val is not None and opt_val != "":
                choice_counts.setdefault(str(bid), {})[str(opt_val)] = int(cnt)

        array_choice_sql = text(
            """
            SELECT kv.key AS block_id, elem.val AS opt_val, COUNT(*)::int AS cnt
            FROM forms_submissions s,
                 jsonb_each(s.answers) AS kv(key, value),
                 jsonb_array_elements_text(kv.value) AS elem(val)
            WHERE s.form_id = :fid
              AND s.status = 'completed'
              AND jsonb_typeof(kv.value) = 'array'
            GROUP BY kv.key, elem.val
            """
        )
        for bid, opt_val, cnt in (await db.execute(array_choice_sql, {"fid": form.id})).all():
            if opt_val is not None and opt_val != "":
                choice_counts.setdefault(str(bid), {})[str(opt_val)] = int(cnt)

    block_dropoffs: list[dict[str, Any]] = []
    choice_breakdowns: list[dict[str, Any]] = []

    for block in blocks:
        b_type = block.get("type")
        if b_type not in INPUT_BLOCK_TYPES or b_type == "hidden":
            continue
        bid = block["id"]
        label = block.get("label") or {}
        ans = answered_counts.get(bid, 0)
        v_cnt = max(step_views.get(bid, 0), ans)
        drop_off = round(((v_cnt - ans) / v_cnt) * 100, 1) if v_cnt > 0 else 0.0
        block_dropoffs.append(
            {
                "block_id": bid,
                "label": label,
                "views": v_cnt,
                "answered": ans,
                "drop_off_rate": max(0.0, drop_off),
            }
        )

        if b_type in OPTION_BLOCK_TYPES or b_type in ("toggle", "rating", "scale"):
            dist = choice_counts.get(bid, {})
            opts_out: list[dict[str, Any]] = []
            denom = ans if ans > 0 else 0
            if b_type in OPTION_BLOCK_TYPES:
                for opt in block.get("options") or []:
                    oid = str(opt.get("id") or "")
                    cnt = dist.get(oid, 0)
                    opts_out.append(
                        {
                            "option_id": oid,
                            "label": opt.get("label") or oid,
                            "count": cnt,
                            "percentage": round((cnt / denom) * 100, 1) if denom > 0 else 0.0,
                        }
                    )
                other_cnt = sum(
                    cnt for k, cnt in dist.items() if k == "__other__" or k.startswith("__other__:")
                )
                if (block.get("config") or {}).get("allow_other") or other_cnt > 0:
                    opts_out.append(
                        {
                            "option_id": "__other__",
                            "label": {"en": "Other", "ar": "أخرى"},
                            "count": other_cnt,
                            "percentage": round((other_cnt / denom) * 100, 1) if denom > 0 else 0.0,
                        }
                    )
            elif b_type == "toggle":
                for val_key, val_label in (("true", {"en": "Yes", "ar": "نعم"}), ("false", {"en": "No", "ar": "لا"})):
                    cnt = dist.get(val_key, 0)
                    opts_out.append(
                        {
                            "option_id": val_key,
                            "label": val_label,
                            "count": cnt,
                            "percentage": round((cnt / denom) * 100, 1) if denom > 0 else 0.0,
                        }
                    )
            else:
                for val_key in sorted(dist.keys(), key=lambda x: float(x) if x.replace(".", "", 1).isdigit() else 0):
                    cnt = dist[val_key]
                    opts_out.append(
                        {
                            "option_id": val_key,
                            "label": {"en": val_key, "ar": val_key},
                            "count": cnt,
                            "percentage": round((cnt / denom) * 100, 1) if denom > 0 else 0.0,
                        }
                    )
            choice_breakdowns.append(
                {
                    "block_id": bid,
                    "block_type": b_type,
                    "label": label,
                    "total_answers": ans,
                    "options": opts_out,
                }
            )

    return {
        "total_views": total_views,
        "total_starts": total_starts,
        "total_submissions": total_submissions,
        "completion_rate": completion_rate,
        "avg_duration_ms": avg_duration_ms,
        "by_language": by_language,
        "by_utm_source": by_utm_source,
        "daily_submissions": daily_submissions,
        "block_dropoffs": block_dropoffs,
        "choice_breakdowns": choice_breakdowns,
    }
