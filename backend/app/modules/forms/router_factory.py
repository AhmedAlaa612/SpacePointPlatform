"""FastAPI router factory for the standalone Forms & Survey module."""

from __future__ import annotations

import os
import uuid
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.modules.forms import export as forms_export
from app.modules.forms import service as forms_service
from app.modules.forms.delivery import dispatch_jobs_background
from app.modules.forms.adapter_protocol import FormsActor, FormsHostAdapter
from app.modules.forms.registry import list_block_registry
from app.modules.forms.schemas import (
    FormAnalyticsOut,
    FormCreateRequest,
    FormDeliveryJobOut,
    FormDetailOut,
    FormImportJsonRequest,
    FormListItemOut,
    FormSubmissionOut,
    FormTemplateCreateRequest,
    FormTemplateOut,
    FormTemplateUpdateRequest,
    FormUpdateRequest,
    PublicDraftResponse,
    PublicDraftSaveRequest,
    PublicEventRequest,
    PublicFormOut,
    PublicSubmitRequest,
    PublicSubmitResponse,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, PaginatedResponse

FORMS_ASSETS_BUCKET = "forms-assets"
FORMS_UPLOADS_BUCKET = "forms-uploads"
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_EXTENSIONS = {
    "pdf",
    "png",
    "jpg",
    "jpeg",
    "webp",
    "gif",
    "svg",
    "docx",
    "doc",
    "xlsx",
    "xls",
    "csv",
    "txt",
    "mp4",
    "webm",
}
SAFE_PUBLIC_UPLOAD_EXTENSIONS = {
    "pdf",
    "png",
    "jpg",
    "jpeg",
    "webp",
    "docx",
    "doc",
    "xlsx",
    "csv",
    "txt",
}


def _ext_for_filename(filename: str | None) -> str:
    if not filename:
        return ""
    _, ext = os.path.splitext(filename)
    return ext.lstrip(".").lower()


def create_forms_router(adapter: FormsHostAdapter) -> APIRouter:
    """Build an APIRouter wired to the provided host adapter."""
    router = APIRouter(tags=["forms"])
    actor_dep = adapter.get_actor_dependency()
    optional_user_dep = adapter.get_optional_user_id_dependency()

    # ------------------------------------------------------------------
    # Authenticated Studio Routes — STATIC paths registered BEFORE /{id}
    # ------------------------------------------------------------------

    @router.get("/forms/block-registry")
    async def get_block_registry(_actor: FormsActor = Depends(actor_dep)):
        return {"blocks": list_block_registry()}

    @router.get("/forms/paged", response_model=PaginatedResponse[FormListItemOut])
    async def list_forms_paged(
        page: int = Query(1, ge=1),
        page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=100),
        search: str | None = Query(None),
        status_filter: str | None = Query(None, alias="status"),
        presentation_style: str | None = Query(None),
        tenant_id: UUID | None = Query(None),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.list_forms_paged(
            db,
            actor,
            page=page,
            page_size=page_size,
            search=search,
            status_filter=status_filter,
            presentation_style=presentation_style,
            tenant_filter=tenant_id,
        )

    @router.post("/forms/import-json", response_model=FormDetailOut, status_code=status.HTTP_201_CREATED)
    async def import_form_json(
        payload: FormImportJsonRequest,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.import_form_json(db, actor, payload)

    @router.get("/forms/templates", response_model=list[FormTemplateOut])
    async def list_templates(
        category: str | None = Query(None),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.list_templates(db, actor, category=category)

    @router.post("/forms/templates", response_model=FormTemplateOut, status_code=status.HTTP_201_CREATED)
    async def create_template(
        payload: FormTemplateCreateRequest,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.create_template(db, actor, payload)

    @router.patch("/forms/templates/{template_id}", response_model=FormTemplateOut)
    async def update_template(
        template_id: UUID,
        payload: FormTemplateUpdateRequest,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.update_template(db, actor, template_id, payload)

    @router.delete("/forms/templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_template(
        template_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        await forms_service.delete_template(db, actor, template_id)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.post(
        "/forms/from-template/{template_id}",
        response_model=FormDetailOut,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_form_from_template(
        template_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.create_form_from_template(db, actor, template_id)

    @router.post("/forms", response_model=FormDetailOut, status_code=status.HTTP_201_CREATED)
    async def create_form(
        payload: FormCreateRequest,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.create_form(db, actor, payload)

    @router.get("/forms/{form_id}", response_model=FormDetailOut)
    async def get_form(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.get_form(db, actor, form_id)

    @router.patch("/forms/{form_id}", response_model=FormDetailOut)
    async def update_form(
        form_id: UUID,
        payload: FormUpdateRequest,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.update_form(db, actor, form_id, payload)

    @router.delete("/forms/{form_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_form(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        await forms_service.soft_delete_form(db, actor, form_id)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.post("/forms/{form_id}/publish")
    async def publish_form(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.publish_form(db, actor, form_id)

    @router.post("/forms/{form_id}/unpublish")
    async def unpublish_form(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.unpublish_form(db, actor, form_id)

    @router.post("/forms/{form_id}/duplicate", response_model=FormDetailOut, status_code=status.HTTP_201_CREATED)
    async def duplicate_form(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.duplicate_form(db, actor, form_id)

    @router.get("/forms/{form_id}/export-json")
    async def export_form_json(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        detail = await forms_service.get_form(db, actor, form_id)
        return {
            "title": detail["title"],
            "description": detail["description"],
            "presentation_style": detail["presentation_style"],
            "language_mode": detail["language_mode"],
            "default_language": detail["default_language"],
            "schema": detail["draft_schema"],
            "theme": detail["theme"],
            "settings": detail["settings"],
        }

    @router.post("/forms/{form_id}/assets")
    async def upload_form_asset(
        form_id: UUID,
        file: UploadFile = File(...),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        await forms_service.get_form(db, actor, form_id)
        ext = _ext_for_filename(file.filename)
        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported file type '.{ext}'",
            )
        content = await file.read()
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="File exceeds 10 MB limit",
            )
        path = f"{form_id}/{uuid.uuid4().hex}.{ext}"
        url = await adapter.upload_file(
            bucket=FORMS_ASSETS_BUCKET,
            path=path,
            content=content,
            content_type=file.content_type or "application/octet-stream",
        )
        return {"url": url, "path": path, "name": file.filename or path, "size": len(content)}

    @router.get(
        "/forms/{form_id}/submissions/paged",
        response_model=PaginatedResponse[FormSubmissionOut],
    )
    async def list_submissions_paged(
        form_id: UUID,
        page: int = Query(1, ge=1),
        page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=100),
        search: str | None = Query(None),
        language: str | None = Query(None),
        status_filter: str = Query("completed", pattern="^(completed|partial|pending_payment|all)$"),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.list_submissions_paged(
            db,
            actor,
            form_id,
            page=page,
            page_size=page_size,
            search=search,
            language=language,
            status_filter=status_filter,
        )

    @router.get("/forms/{form_id}/submissions/export")
    async def export_submissions(
        form_id: UUID,
        format: str = Query("xlsx", pattern="^(xlsx|csv)$"),
        lang: str = Query("en", pattern="^(en|ar)$"),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        form, schema_snapshot, submissions = await forms_service.list_all_submissions_for_export(
            db, actor, form_id
        )
        if format == "csv":
            data = forms_export.export_submissions_csv(form, schema_snapshot, submissions, lang)
            return Response(
                content=data,
                media_type="text/csv; charset=utf-8",
                headers={"Content-Disposition": f'attachment; filename="{form.slug}-responses.csv"'},
            )
        data = forms_export.export_submissions_xlsx(form, schema_snapshot, submissions, lang)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{form.slug}-responses.xlsx"'},
        )

    @router.get("/forms/{form_id}/submissions/{submission_id}", response_model=FormSubmissionOut)
    async def get_submission(
        form_id: UUID,
        submission_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.get_submission(db, actor, form_id, submission_id)

    @router.delete("/forms/{form_id}/submissions/{submission_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_submission(
        form_id: UUID,
        submission_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        await forms_service.delete_submission(db, actor, form_id, submission_id)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.get("/forms/{form_id}/submissions/{submission_id}/receipt")
    async def download_admin_submission_receipt(
        form_id: UUID,
        submission_id: UUID,
        lang: str | None = Query(None, pattern="^(en|ar)$"),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        slug, pdf_bytes = await forms_service.generate_admin_receipt_pdf(
            db, actor, form_id, submission_id, lang=lang
        )
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{slug}-receipt.pdf"'},
        )

    @router.get("/forms/{form_id}/deliveries", response_model=list[FormDeliveryJobOut])
    async def list_form_deliveries(
        form_id: UUID,
        limit: int = Query(100, ge=1, le=250),
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.list_delivery_jobs(db, actor, form_id, limit=limit)

    @router.post("/forms/{form_id}/deliveries/{job_id}/retry", response_model=FormDeliveryJobOut)
    async def retry_form_delivery(
        form_id: UUID,
        job_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.retry_delivery_job(db, adapter, actor, form_id, job_id)

    @router.get("/forms/{form_id}/analytics", response_model=FormAnalyticsOut)
    async def get_form_analytics(
        form_id: UUID,
        actor: FormsActor = Depends(actor_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.get_form_analytics(db, actor, form_id)

    # ------------------------------------------------------------------
    # Public Respondent Routes (no auth required)
    # ------------------------------------------------------------------

    @router.post("/public/forms/stripe/webhook", include_in_schema=False)
    async def forms_stripe_webhook(
        request: Request,
        background_tasks: BackgroundTasks,
        db: AsyncSession = Depends(get_db),
    ):
        payload_bytes = await request.body()
        sig_header = request.headers.get("stripe-signature", "")
        result_status, job_ids = await forms_service.handle_stripe_webhook(
            db, adapter, payload_bytes, sig_header
        )
        if job_ids:
            background_tasks.add_task(dispatch_jobs_background, job_ids, adapter)
        return {"status": result_status}

    @router.get("/public/forms/{slug}", response_model=PublicFormOut)
    async def get_public_form(
        slug: str,
        lang: str | None = Query(None),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.get_public_form_by_slug(db, slug, requested_lang=lang)

    @router.post("/public/forms/{slug}/events", status_code=status.HTTP_202_ACCEPTED)
    async def record_public_event(
        slug: str,
        payload: PublicEventRequest,
        db: AsyncSession = Depends(get_db),
    ):
        await forms_service.record_view_event(db, slug, payload)
        return {"ok": True}

    @router.post("/public/forms/{slug}/upload")
    async def upload_public_response_file(
        slug: str,
        file: UploadFile = File(...),
        db: AsyncSession = Depends(get_db),
    ):
        pub = await forms_service.get_public_form_by_slug(db, slug)
        if pub["availability"] != "open":
            raise HTTPException(status_code=status.HTTP_410_GONE, detail="Form is closed")
        ext = _ext_for_filename(file.filename)
        if ext not in SAFE_PUBLIC_UPLOAD_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported file type '.{ext}'",
            )
        content = await file.read()
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="File exceeds 10 MB limit",
            )
        path = f"{pub['id']}/{uuid.uuid4().hex}.{ext}"
        url = await adapter.upload_file(
            bucket=FORMS_UPLOADS_BUCKET,
            path=path,
            content=content,
            content_type=file.content_type or "application/octet-stream",
        )
        return {"url": url, "path": path, "name": file.filename or path, "size": len(content)}

    @router.post("/public/forms/{slug}/draft", response_model=PublicDraftResponse)
    async def save_public_draft(
        slug: str,
        payload: PublicDraftSaveRequest,
        user_id: UUID | None = Depends(optional_user_dep),
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.save_public_draft(
            db,
            slug,
            payload,
            respondent_user_id=user_id,
        )

    @router.get("/public/forms/{slug}/draft/{token}", response_model=PublicDraftResponse)
    async def get_public_draft(
        slug: str,
        token: str,
        db: AsyncSession = Depends(get_db),
    ):
        return await forms_service.get_public_draft(db, slug, token)

    @router.get("/public/forms/{slug}/submissions/{submission_id}/receipt")
    async def download_public_submission_receipt(
        slug: str,
        submission_id: UUID,
        token: str = Query(..., min_length=8),
        lang: str | None = Query(None, pattern="^(en|ar)$"),
        db: AsyncSession = Depends(get_db),
    ):
        form_slug, pdf_bytes = await forms_service.generate_public_receipt_pdf(
            db, slug, submission_id, token, lang=lang
        )
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{form_slug}-receipt.pdf"'},
        )

    @router.get("/public/forms/{slug}/payment/verify", response_model=PublicSubmitResponse)
    async def verify_public_payment(
        slug: str,
        background_tasks: BackgroundTasks,
        session_id: str = Query(..., min_length=4, max_length=255),
        db: AsyncSession = Depends(get_db),
    ):
        result = await forms_service.verify_public_payment(db, adapter, slug, session_id)
        job_ids = result.pop("_delivery_job_ids", [])
        if job_ids:
            background_tasks.add_task(dispatch_jobs_background, job_ids, adapter)
        return result

    @router.post("/public/forms/{slug}/submit", response_model=PublicSubmitResponse, status_code=status.HTTP_201_CREATED)
    async def submit_public_form(
        slug: str,
        payload: PublicSubmitRequest,
        request: Request,
        background_tasks: BackgroundTasks,
        user_id: UUID | None = Depends(optional_user_dep),
        db: AsyncSession = Depends(get_db),
    ):
        ip_addr = request.client.host if request.client else None
        user_agent = request.headers.get("user-agent")
        result = await forms_service.submit_public_form(
            db,
            adapter,
            slug,
            payload,
            respondent_user_id=user_id,
            ip_address=ip_addr,
            user_agent=user_agent,
        )
        job_ids = result.pop("_delivery_job_ids", [])
        if job_ids:
            background_tasks.add_task(dispatch_jobs_background, job_ids, adapter)
        return result

    return router
