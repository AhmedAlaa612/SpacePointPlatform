"""Delivery outbox (Email notifications, signed Webhooks, and PDF receipt signing)."""

from __future__ import annotations

import hashlib
import hmac
import html
import json
import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.modules.forms.adapter_protocol import FormsHostAdapter
from app.modules.forms.engine import resolve_text
from app.modules.forms.export import _format_cell_value
from app.modules.forms.models import Form, FormDeliveryJob, FormSubmission, FormVersion
from app.modules.forms.receipt_pdf import generate_submission_receipt_pdf
from app.modules.forms.registry import INPUT_BLOCK_TYPES

logger = logging.getLogger("forms.delivery")


def sign_receipt_token(form_id: UUID | str, submission_id: UUID | str) -> str:
    msg = f"forms_receipt|{form_id}|{submission_id}".encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()[:40]


def verify_receipt_token(form_id: UUID | str, submission_id: UUID | str, token: str | None) -> bool:
    if not token:
        return False
    expected = sign_receipt_token(form_id, submission_id)
    return hmac.compare_digest(expected, token.strip())


def _extract_respondent_email(
    schema_snapshot: dict[str, Any],
    settings_doc: dict[str, Any],
    answers: dict[str, Any],
) -> str | None:
    target_id = settings_doc.get("respondent_email_block_id")
    if target_id and isinstance(answers.get(target_id), str):
        val = answers[target_id].strip()
        if "@" in val:
            return val
    for b in (schema_snapshot or {}).get("blocks") or []:
        if isinstance(b, dict) and b.get("type") == "email":
            val = answers.get(b.get("id"))
            if isinstance(val, str) and "@" in val.strip():
                return val.strip()
    return None


def enqueue_delivery_jobs(
    db: AsyncSession,
    form: Form,
    version: FormVersion,
    submission: FormSubmission,
    lang: str,
) -> list[FormDeliveryJob]:
    """Enqueue email notification and webhook delivery jobs inside the submit tx."""
    settings_doc = version.settings_snapshot or {}
    schema_doc = version.schema_snapshot or {"schema_version": 1, "blocks": []}
    jobs: list[FormDeliveryJob] = []

    notify_emails = [
        str(addr).strip()
        for addr in (settings_doc.get("notify_emails") or [])
        if isinstance(addr, str) and "@" in addr.strip()
    ]
    for addr in dict.fromkeys(notify_emails):
        job = FormDeliveryJob(
            form_id=form.id,
            submission_id=submission.id,
            job_type="email_staff",
            status="pending",
            payload={"to": addr, "lang": lang},
            attempts=0,
        )
        db.add(job)
        jobs.append(job)

    if bool(settings_doc.get("send_respondent_confirmation")):
        resp_email = _extract_respondent_email(schema_doc, settings_doc, submission.answers or {})
        if resp_email:
            job = FormDeliveryJob(
                form_id=form.id,
                submission_id=submission.id,
                job_type="email_respondent",
                status="pending",
                payload={"to": resp_email, "lang": lang},
                attempts=0,
            )
            db.add(job)
            jobs.append(job)

    webhook_url = str(settings_doc.get("webhook_url") or "").strip()
    if webhook_url and webhook_url.lower().startswith(("https://", "http://")):
        job = FormDeliveryJob(
            form_id=form.id,
            submission_id=submission.id,
            job_type="webhook",
            status="pending",
            payload={"url": webhook_url, "lang": lang},
            attempts=0,
        )
        db.add(job)
        jobs.append(job)

    return jobs


def _build_answers_html(
    schema_snapshot: dict[str, Any],
    submission: FormSubmission,
    lang: str,
) -> str:
    dir_attr = "rtl" if lang == "ar" else "ltr"
    align = "right" if lang == "ar" else "left"
    blocks = [
        b
        for b in ((schema_snapshot or {}).get("blocks") or [])
        if isinstance(b, dict) and b.get("type") in INPUT_BLOCK_TYPES and b.get("type") != "hidden"
    ]
    answers = submission.answers or {}
    rows_html: list[str] = []
    for block in blocks:
        label = html.escape(resolve_text(block.get("label"), lang) or block.get("key") or block["id"])
        val = html.escape(_format_cell_value(block, answers.get(block["id"]), lang) or "—").replace(
            "\n", "<br/>"
        )
        rows_html.append(
            f'<tr><td style="padding:8px 10px;border-bottom:1px solid #e5e0ec;color:#5e5569;font-size:12px;font-weight:600;vertical-align:top;text-align:{align};">{label}</td>'
            f'<td style="padding:8px 10px;border-bottom:1px solid #e5e0ec;color:#1a0f26;font-size:13px;vertical-align:top;text-align:{align};">{val}</td></tr>'
        )
    table = (
        f'<table dir="{dir_attr}" style="width:100%;border-collapse:collapse;margin-top:16px;">'
        + "".join(rows_html)
        + "</table>"
    )
    quiz = (submission.computed or {}).get("quiz") if isinstance(submission.computed, dict) else None
    score_html = ""
    if isinstance(quiz, dict):
        label = "النتيجة" if lang == "ar" else "Score"
        score_html = (
            f'<div style="margin-top:14px;padding:10px 12px;border:1px solid #653f84;border-radius:8px;font-size:13px;color:#1a0f26;">'
            f'<strong>{label}:</strong> {quiz.get("score", 0)} / {quiz.get("max_score", 0)} ({quiz.get("percentage", 0)}%)'
            f"</div>"
        )
    return score_html + table


def _build_webhook_payload(
    form: Form,
    schema_snapshot: dict[str, Any],
    submission: FormSubmission,
    lang: str,
) -> dict[str, Any]:
    blocks = [
        b
        for b in ((schema_snapshot or {}).get("blocks") or [])
        if isinstance(b, dict) and b.get("type") in INPUT_BLOCK_TYPES
    ]
    answers = submission.answers or {}
    labeled: dict[str, Any] = {}
    for b in blocks:
        key = b.get("key") or resolve_text(b.get("label"), "en", "ar") or b["id"]
        labeled[str(key)] = _format_cell_value(b, answers.get(b["id"]), lang)
    return {
        "event": "form.submission.created",
        "form_id": str(form.id),
        "form_slug": form.slug,
        "form_title": form.title or {},
        "submission_id": str(submission.id),
        "submitted_at": submission.submitted_at.isoformat() if submission.submitted_at else None,
        "language": submission.submitted_language,
        "answers": answers,
        "formatted_answers": labeled,
        "computed": submission.computed or {},
        "metadata": submission.metadata_json or {},
    }


async def dispatch_delivery_job(
    db: AsyncSession,
    adapter: FormsHostAdapter,
    job: FormDeliveryJob,
    form: Form,
    version: FormVersion,
    submission: FormSubmission,
) -> FormDeliveryJob:
    """Execute a single delivery job and persist updated status/attempts/error."""
    schema_snapshot = version.schema_snapshot or {"schema_version": 1, "blocks": []}
    settings_doc = version.settings_snapshot or {}
    payload = job.payload or {}
    lang = str(payload.get("lang") or submission.submitted_language or "en")
    dir_attr = "rtl" if lang == "ar" else "ltr"
    form_title = resolve_text(form.title, lang) or form.slug

    job.attempts = int(job.attempts or 0) + 1
    try:
        if job.job_type == "email_staff":
            to_addr = str(payload.get("to") or "").strip()
            subject = (
                f"إجابة جديدة: {form_title}"
                if lang == "ar"
                else f"New submission: {form_title}"
            )
            body = (
                f'<div dir="{dir_attr}" style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1a0f26;">'
                f'<h2 style="margin:0 0 8px;">{html.escape(form_title)}</h2>'
                f'<p style="margin:0;color:#5e5569;font-size:12px;">ID: {html.escape(str(submission.id))}</p>'
                f"{_build_answers_html(schema_snapshot, submission, lang)}"
                f"</div>"
            )
            await adapter.send_email(to=to_addr, subject=subject, html_body=body)

        elif job.job_type == "email_respondent":
            to_addr = str(payload.get("to") or "").strip()
            custom_subject = resolve_text(settings_doc.get("confirmation_subject"), lang)
            subject = custom_subject or (
                f"تم استلام إجابتك — {form_title}"
                if lang == "ar"
                else f"Confirmation — {form_title}"
            )
            custom_body = resolve_text(settings_doc.get("confirmation_body"), lang) or (
                "شكرًا لك على تعبئة النموذج. نرفق لك نسخة من إجابتك."
                if lang == "ar"
                else "Thank you for your submission. Here is a summary of your response."
            )
            body = (
                f'<div dir="{dir_attr}" style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1a0f26;">'
                f'<h2 style="margin:0 0 8px;">{html.escape(form_title)}</h2>'
                f'<p style="margin:0 0 12px;font-size:14px;line-height:1.6;">{html.escape(custom_body).replace(chr(10), "<br/>")}</p>'
                f"{_build_answers_html(schema_snapshot, submission, lang)}"
                f"</div>"
            )
            attachments: list[tuple[str, bytes, str]] | None = None
            if bool(settings_doc.get("enable_pdf_receipt")):
                pdf_bytes = generate_submission_receipt_pdf(form, schema_snapshot, submission, lang)
                attachments = [(f"{form.slug}-receipt.pdf", pdf_bytes, "pdf")]
            await adapter.send_email(
                to=to_addr,
                subject=subject,
                html_body=body,
                attachments=attachments,
            )

        elif job.job_type == "webhook":
            target_url = str(payload.get("url") or "").strip()
            wh_body = _build_webhook_payload(form, schema_snapshot, submission, lang)
            raw_bytes = json.dumps(wh_body, default=str).encode("utf-8")
            headers = {
                "Content-Type": "application/json",
                "X-SpacePoint-Event": "form.submission.created",
            }
            secret = str(settings_doc.get("webhook_secret") or "").strip()
            if secret:
                sig = hmac.new(secret.encode("utf-8"), raw_bytes, hashlib.sha256).hexdigest()
                headers["X-SpacePoint-Signature"] = f"sha256={sig}"
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(target_url, content=raw_bytes, headers=headers)
                if resp.status_code >= 400:
                    raise RuntimeError(f"Webhook returned HTTP {resp.status_code}")
        else:
            raise ValueError(f"Unsupported job type: {job.job_type}")

        job.status = "sent"
        job.last_error = None
        job.completed_at = datetime.now(timezone.utc)
    except Exception as exc:  # noqa: BLE001
        job.status = "failed"
        job.last_error = str(exc)[:500]
        logger.warning("Forms delivery job %s (%s) failed: %s", job.id, job.job_type, exc)

    await db.commit()
    await db.refresh(job)
    return job


async def dispatch_jobs_background(
    job_ids: list[UUID],
    adapter: FormsHostAdapter,
) -> None:
    """FastAPI BackgroundTasks entrypoint using a fresh DB session."""
    if not job_ids:
        return
    try:
        async with AsyncSessionLocal() as db:
            jobs = (
                await db.execute(select(FormDeliveryJob).where(FormDeliveryJob.id.in_(job_ids)))
            ).scalars().all()
            for job in jobs:
                form = await db.get(Form, job.form_id)
                submission = await db.get(FormSubmission, job.submission_id)
                version = await db.get(FormVersion, submission.form_version_id) if submission else None
                if not form or not submission or not version:
                    continue
                await dispatch_delivery_job(db, adapter, job, form, version, submission)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Background delivery dispatch failed: %s", exc)
