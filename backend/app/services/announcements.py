"""Admin Email Announcements service: deterministic 1:1 renderer, leak-proof
audience resolver, and resilient batch-committed bulk dispatch.
"""

from __future__ import annotations

import asyncio
import html
import logging
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.announcement import Announcement, AnnouncementRecipient
from app.models.enums import UserRole
from app.models.lms.program import LmsProgramAssignment
from app.models.user import User
from app.schemas.announcement import (
    AnnouncementRecipientCounts,
    AudienceFilterIn,
    RecipientPreviewItem,
    RecipientPreviewOut,
    RoleBreakdownItem,
)
from app.services import email as email_service

logger = logging.getLogger("announcements")

_VALID_ROLES = {r.value for r in UserRole}
_ROLE_ORDER = [r.value for r in UserRole]
_PLACEHOLDER_FULL_NAME = "{full_name}"
_PLACEHOLDER_FIRST_NAME = "{first_name}"

_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^\s)]+)\)")
_BOLD_RE = re.compile(r"\*\*([^*]+)\*\*")
_ITALIC_RE = re.compile(r"\*([^*]+)\*")


def _parse_uuid_set(values: list[str] | None) -> set[uuid.UUID]:
    out: set[uuid.UUID] = set()
    for val in values or []:
        try:
            out.add(uuid.UUID(str(val)))
        except (ValueError, TypeError):
            continue
    return out


def _resolve_public_url(url: str | None) -> str:
    if not url:
        return ""
    cleaned = url.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("/"):
        return f"{settings.BASE_URL.rstrip('/')}{cleaned}"
    return cleaned


def _format_inline_markdown(raw: str, link_color: str) -> str:
    escaped = html.escape(raw)
    escaped = _LINK_RE.sub(
        lambda m: (
            f'<a href="{m.group(2)}" target="_blank" '
            f'style="color: {link_color}; text-decoration: underline; font-weight: 600;">'
            f"{m.group(1)}</a>"
        ),
        escaped,
    )
    escaped = _BOLD_RE.sub(r'<strong style="font-weight: 700;">\1</strong>', escaped)
    escaped = _ITALIC_RE.sub(r'<em style="font-style: italic;">\1</em>', escaped)
    return escaped.replace("\n", "<br />")


def personalize_rendered_email(
    subject: str,
    rendered_html: str,
    rendered_text: str,
    recipient_name: str | None,
) -> tuple[str, str, str]:
    """Substitutes `{first_name}` and `{full_name}` safely into subject, HTML, and text."""
    safe_full = (recipient_name or "").strip() or "SpacePoint Member"
    parts = safe_full.split()
    safe_first = parts[0] if parts else safe_full
    escaped_full = html.escape(safe_full)
    escaped_first = html.escape(safe_first)
    return (
        subject.replace(_PLACEHOLDER_FULL_NAME, safe_full).replace(_PLACEHOLDER_FIRST_NAME, safe_first),
        rendered_html.replace(_PLACEHOLDER_FULL_NAME, escaped_full).replace(_PLACEHOLDER_FIRST_NAME, escaped_first),
        rendered_text.replace(_PLACEHOLDER_FULL_NAME, safe_full).replace(_PLACEHOLDER_FIRST_NAME, safe_first),
    )


def render_announcement_email(
    *,
    subject: str,
    theme: str = "dark",
    eyebrow: str = "SPACEPOINT ANNOUNCEMENT",
    headline: str = "",
    intro_text: str = "",
    banner_url: str | None = None,
    banner_alt: str | None = None,
    sections: list[dict[str, Any]] | None = None,
    cta_label: str | None = None,
    cta_url: str | None = None,
    footer_note: str = "",
    recipient_name: str | None = "SpacePoint Member",
) -> tuple[str, str, str]:
    """Deterministic, email-client-safe table + inline-CSS renderer.

    When `recipient_name` is `None`, `{full_name}` tokens are preserved verbatim
    for publish-time snapshotting and substituted per recipient during dispatch.
    """
    is_dark = theme != "light"
    palette = (
        {
            "outer_bg": "#0b0f19",
            "card_bg": "#0c071e",
            "card_border": "#3b2363",
            "header_bg": "#231134",
            "header_border": "#3b2363",
            "eyebrow": "#A77DFF",
            "headline": "#FFFFFF",
            "intro": "#D8CCE8",
            "body_text": "#E2E8F0",
            "muted_text": "#A196B8",
            "link_color": "#A77DFF",
            "cta_bg": "#653F84",
            "cta_text": "#FFFFFF",
            "footer_bg": "#080516",
            "footer_border": "#24163D",
        }
        if is_dark
        else {
            "outer_bg": "#F4F4F5",
            "card_bg": "#FFFFFF",
            "card_border": "#E4E4E7",
            "header_bg": "#231134",
            "header_border": "#653F84",
            "eyebrow": "#A77DFF",
            "headline": "#FFFFFF",
            "intro": "#E9D5FF",
            "body_text": "#18181B",
            "muted_text": "#52525B",
            "link_color": "#6D28D9",
            "cta_bg": "#653F84",
            "cta_text": "#FFFFFF",
            "footer_bg": "#FAFAFA",
            "footer_border": "#E4E4E7",
        }
    )

    callout_colors = (
        {
            "purple": {"bg": "#1A0F33", "border": "#7C3AED", "title": "#DDD6FE", "body": "#E2E8F0"},
            "green": {"bg": "#092216", "border": "#16A34A", "title": "#BBF7D0", "body": "#DCFCE7"},
            "rose": {"bg": "#290D16", "border": "#E11D48", "title": "#FECDD3", "body": "#FFE4E6"},
        }
        if is_dark
        else {
            "purple": {"bg": "#F5F3FF", "border": "#6D28D9", "title": "#4C1D95", "body": "#27272A"},
            "green": {"bg": "#DCFCE7", "border": "#16A34A", "title": "#15803D", "body": "#18181B"},
            "rose": {"bg": "#FFE4E6", "border": "#E11D48", "title": "#BE123C", "body": "#18181B"},
        }
    )

    resolved_banner = _resolve_public_url(banner_url)
    banner_html = ""
    if resolved_banner:
        alt_text = html.escape((banner_alt or headline or "Announcement Banner").strip())
        banner_html = (
            f'<tr><td style="padding: 0; border-bottom: 1px solid {palette["header_border"]};">'
            f'<img src="{html.escape(resolved_banner)}" alt="{alt_text}" width="600" '
            f'style="display: block; width: 100%; max-width: 600px; height: auto; border: 0;" />'
            f"</td></tr>"
        )

    blocks_html_parts: list[str] = []
    text_block_parts: list[str] = []
    for block in sections or []:
        btype = block.get("type")
        if btype == "paragraph":
            raw_text = str(block.get("text") or "")
            blocks_html_parts.append(
                f'<tr><td style="padding: 0 32px 18px 32px; font-size: 15px; line-height: 1.65; '
                f'color: {palette["body_text"]};">'
                f'{_format_inline_markdown(raw_text, palette["link_color"])}'
                f"</td></tr>"
            )
            if raw_text.strip():
                text_block_parts.append(raw_text.strip())
        elif btype == "callout":
            tone = str(block.get("tone") or "purple")
            c = callout_colors.get(tone, callout_colors["purple"])
            title_val = str(block.get("title") or "")
            body_val = str(block.get("body") or "")
            blocks_html_parts.append(
                '<tr><td style="padding: 4px 32px 20px 32px;">'
                f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
                f'style="background-color: {c["bg"]}; border-left: 4px solid {c["border"]}; border-radius: 10px;">'
                '<tr><td style="padding: 16px 18px;">'
                f'<div style="font-size: 14px; font-weight: 700; color: {c["title"]}; margin: 0 0 6px 0;">'
                f"{html.escape(title_val)}</div>"
                f'<div style="font-size: 14px; line-height: 1.55; color: {c["body"]}; margin: 0;">'
                f'{_format_inline_markdown(body_val, palette["link_color"])}</div>'
                "</td></tr></table></td></tr>"
            )
            text_block_parts.append(f"[{title_val}]\n{body_val}".strip())
        elif btype == "bullets":
            heading_val = str(block.get("heading") or "")
            items = [str(it).strip() for it in (block.get("items") or []) if str(it).strip()]
            heading_html = (
                f'<div style="font-size: 14px; font-weight: 700; color: {palette["body_text"]}; '
                f'margin: 0 0 10px 0;">{html.escape(heading_val)}</div>'
                if heading_val.strip()
                else ""
            )
            rows_html = "".join(
                '<tr><td valign="top" width="18" style="padding: 0 0 8px 0; font-size: 15px; '
                'line-height: 1.55; color: #A77DFF; font-weight: 700;">&#8226;</td>'
                f'<td valign="top" style="padding: 0 0 8px 0; font-size: 14.5px; line-height: 1.55; '
                f'color: {palette["body_text"]};">{_format_inline_markdown(it, palette["link_color"])}</td></tr>'
                for it in items
            )
            blocks_html_parts.append(
                '<tr><td style="padding: 4px 32px 20px 32px;">'
                f"{heading_html}"
                f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0">{rows_html}</table>'
                "</td></tr>"
            )
            bullet_lines = "\n".join(f"- {it}" for it in items)
            text_block_parts.append(f"{heading_val}\n{bullet_lines}".strip() if heading_val.strip() else bullet_lines)

    resolved_cta_url = _resolve_public_url(cta_url)
    cta_html = ""
    if (cta_label or "").strip() and resolved_cta_url:
        cta_html = (
            '<tr><td align="left" style="padding: 8px 32px 28px 32px;">'
            '<table role="presentation" cellspacing="0" cellpadding="0"><tr>'
            f'<td align="center" bgcolor="{palette["cta_bg"]}" style="border-radius: 10px;">'
            f'<a href="{html.escape(resolved_cta_url)}" target="_blank" '
            f'style="display: inline-block; padding: 13px 24px; font-size: 14px; font-weight: 700; '
            f'color: {palette["cta_text"]}; text-decoration: none; border-radius: 10px;">'
            f"{html.escape(cta_label.strip())}</a></td></tr></table></td></tr>"
        )

    eyebrow_html = (
        f'<div style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; '
        f'font-size: 11px; font-weight: 700; letter-spacing: 1.8px; color: {palette["eyebrow"]}; '
        f'text-transform: uppercase; margin: 0 0 10px 0;">{html.escape(eyebrow.strip())}</div>'
        if (eyebrow or "").strip()
        else ""
    )
    intro_html = (
        f'<p style="margin: 0; font-size: 14.5px; line-height: 1.55; color: {palette["intro"]};">'
        f"{html.escape(intro_text.strip())}</p>"
        if (intro_text or "").strip()
        else ""
    )

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: {palette['outer_bg']}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: {palette['outer_bg']}; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: {palette['card_bg']}; border: 1px solid {palette['card_border']}; border-radius: 10px; overflow: hidden;">
          <tr>
            <td style="background-color: {palette['header_bg']}; padding: 28px 32px 24px 32px; border-bottom: 1px solid {palette['header_border']};">
              {eyebrow_html}
              <h1 style="margin: 0 0 10px 0; font-size: 22px; line-height: 1.3; font-weight: 800; color: {palette['headline']}; letter-spacing: -0.3px;">
                {html.escape(headline)}
              </h1>
              {intro_html}
            </td>
          </tr>
          {banner_html}
          <tr>
            <td style="padding-top: 26px;"></td>
          </tr>
          {''.join(blocks_html_parts)}
          {cta_html}
          <tr>
            <td style="background-color: {palette['footer_bg']}; border-top: 1px solid {palette['footer_border']}; padding: 18px 32px;">
              <p style="margin: 0; font-size: 12px; line-height: 1.55; color: {palette['muted_text']};">
                {html.escape(footer_note or '')}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

    text_lines = [
        f"[{eyebrow.strip()}]" if (eyebrow or "").strip() else "",
        headline.strip(),
        "",
        intro_text.strip() if (intro_text or "").strip() else "",
        "",
        *text_block_parts,
        "",
        f"{cta_label.strip()}: {resolved_cta_url}" if (cta_label or "").strip() and resolved_cta_url else "",
        "",
        (footer_note or "").strip(),
    ]
    plain_text = "\n".join(line for line in text_lines if line != "")

    if recipient_name is None:
        return subject, html_doc, plain_text

    return personalize_rendered_email(subject, html_doc, plain_text, recipient_name)


async def resolve_announcement_recipients(
    db: AsyncSession,
    audience_filter: AudienceFilterIn,
) -> RecipientPreviewOut:
    """Resolves active, email-valid, case-insensitively deduplicated recipients.

    Zero-leak targeting rules:
    - Always requires `User.status == "active"` and non-empty email.
    - `mode == "all_active"`: includes all active users except those holding any
      role in `exclude_roles` or explicitly in `exclude_user_ids`.
    - `mode == "filtered"`:
      - Non-student selected roles match active users holding any of those roles.
      - `"student"` role: if `cohort_ids` is non-empty, scopes strictly to active
        students who hold an `LmsProgramAssignment` in one of `cohort_ids` (never
        leaking all students). If `cohort_ids` is empty, matches all active students.
      - If `cohort_ids` is non-empty and `roles` is empty, matches active users
        enrolled in those cohorts.
      - Excludes users matching `exclude_roles` or `exclude_user_ids`.
      - Adds explicit `user_ids` (unless in `exclude_user_ids`).
    """
    selected_roles = {r for r in audience_filter.roles if r in _VALID_ROLES}
    exclude_roles = {r for r in audience_filter.exclude_roles if r in _VALID_ROLES}
    selected_cohorts = _parse_uuid_set(audience_filter.cohort_ids)
    include_user_ids = _parse_uuid_set(audience_filter.user_ids)
    exclude_user_ids = _parse_uuid_set(audience_filter.exclude_user_ids)

    cohort_user_ids: set[uuid.UUID] = set()
    if audience_filter.mode == "filtered" and selected_cohorts:
        rows = (
            await db.execute(
                select(LmsProgramAssignment.user_id).where(
                    LmsProgramAssignment.cohort_id.in_(selected_cohorts)
                )
            )
        ).scalars().all()
        cohort_user_ids = set(rows)

    users = (
        await db.execute(
            select(User).order_by(User.full_name.asc(), User.created_at.asc())
        )
    ).scalars().all()

    seen_emails: set[str] = set()
    recipients: list[RecipientPreviewItem] = []
    role_counter: Counter[str] = Counter()
    excluded_inactive = 0
    deduped = 0

    for user in users:
        raw_email = (user.email or "").strip()
        if not raw_email:
            continue

        user_roles = set(user.role_values)
        matched_by: list[str] = []

        if audience_filter.mode == "all_active":
            if user.id in exclude_user_ids or (user_roles & exclude_roles):
                continue
            matched_by.append("all_active")
        else:
            if user.id in exclude_user_ids:
                continue

            non_student_roles = selected_roles - {"student"}
            role_hits = sorted(non_student_roles & user_roles)
            for rh in role_hits:
                matched_by.append(f"role:{rh}")

            if "student" in selected_roles and "student" in user_roles:
                if not selected_cohorts:
                    matched_by.append("role:student")
                elif user.id in cohort_user_ids:
                    matched_by.append("cohort")

            if not selected_roles and selected_cohorts and user.id in cohort_user_ids:
                matched_by.append("cohort")

            if matched_by and (user_roles & exclude_roles):
                matched_by = []

            if user.id in include_user_ids and "direct" not in matched_by:
                matched_by.append("direct")

            if not matched_by:
                continue

        if user.status != "active":
            excluded_inactive += 1
            continue

        norm_email = raw_email.lower()
        if norm_email in seen_emails:
            deduped += 1
            continue
        seen_emails.add(norm_email)

        role_list = user.role_values
        for role_val in role_list:
            role_counter[role_val] += 1

        recipients.append(
            RecipientPreviewItem(
                id=user.id,
                full_name=user.full_name,
                email=norm_email,
                roles=role_list,
                matched_by=matched_by,
            )
        )

    ordered_breakdown: list[RoleBreakdownItem] = []
    seen_roles: set[str] = set()
    for r in _ROLE_ORDER:
        if role_counter.get(r, 0) > 0:
            ordered_breakdown.append(RoleBreakdownItem(role=r, count=role_counter[r]))
            seen_roles.add(r)
    for r, cnt in role_counter.items():
        if r not in seen_roles and cnt > 0:
            ordered_breakdown.append(RoleBreakdownItem(role=r, count=cnt))

    return RecipientPreviewOut(
        total_count=len(recipients),
        excluded_inactive_count=excluded_inactive,
        deduped_count=deduped,
        role_breakdown=ordered_breakdown,
        recipients=recipients,
    )


async def get_recipient_counts_map(
    db: AsyncSession, announcement_ids: list[uuid.UUID]
) -> dict[uuid.UUID, AnnouncementRecipientCounts]:
    if not announcement_ids:
        return {}

    rows = (
        await db.execute(
            select(
                AnnouncementRecipient.announcement_id,
                AnnouncementRecipient.status,
                func.count(AnnouncementRecipient.id),
            )
            .where(AnnouncementRecipient.announcement_id.in_(announcement_ids))
            .group_by(AnnouncementRecipient.announcement_id, AnnouncementRecipient.status)
        )
    ).all()

    result: dict[uuid.UUID, AnnouncementRecipientCounts] = {
        aid: AnnouncementRecipientCounts() for aid in announcement_ids
    }
    for aid, st, cnt in rows:
        counts = result.setdefault(aid, AnnouncementRecipientCounts())
        if st == "pending":
            counts.pending += int(cnt)
        elif st == "sent":
            counts.sent += int(cnt)
        elif st == "failed":
            counts.failed += int(cnt)
        counts.total += int(cnt)
    return result


BATCH_SIZE = 50
SEND_PACING_SECONDS = 0.02


async def process_announcement_dispatch(
    db: AsyncSession,
    announcement_id: uuid.UUID,
    *,
    commit_per_batch: bool = True,
) -> dict[str, Any]:
    """Processes pending `announcement_recipients` rows in bounded batches.

    Commits each batch so long runs (thousands of recipients) stream live `x/y`
    progress to the admin UI and resume safely from the remaining `pending`
    rows if interrupted. Passing `commit_per_batch=False` keeps everything inside
    an outer test transaction when needed.
    """
    announcement = await db.get(Announcement, announcement_id)
    if announcement is None:
        logger.warning("Announcement %s not found; skipping dispatch", announcement_id)
        return {"announcement_id": str(announcement_id), "sent": 0, "failed": 0, "status": "missing"}

    if announcement.rendered_html is None or announcement.rendered_text is None:
        _, html_tpl, text_tpl = render_announcement_email(
            subject=announcement.subject,
            theme=announcement.theme,
            eyebrow=announcement.eyebrow,
            headline=announcement.headline,
            intro_text=announcement.intro_text,
            banner_url=announcement.banner_url,
            banner_alt=announcement.banner_alt,
            sections=announcement.sections or [],
            cta_label=announcement.cta_label,
            cta_url=announcement.cta_url,
            footer_note=announcement.footer_note,
            recipient_name=None,
        )
        announcement.rendered_html = html_tpl
        announcement.rendered_text = text_tpl
        if commit_per_batch:
            await db.commit()
        else:
            await db.flush()

    sent_total = 0
    failed_total = 0

    while True:
        batch = (
            await db.execute(
                select(AnnouncementRecipient)
                .where(
                    AnnouncementRecipient.announcement_id == announcement_id,
                    AnnouncementRecipient.status == "pending",
                )
                .order_by(AnnouncementRecipient.created_at.asc(), AnnouncementRecipient.id.asc())
                .limit(BATCH_SIZE)
            )
        ).scalars().all()

        if not batch:
            break

        for rec in batch:
            subj, html_body, _ = personalize_rendered_email(
                announcement.subject,
                announcement.rendered_html or "",
                announcement.rendered_text or "",
                rec.full_name,
            )
            error_msg: str | None = None
            ok = False
            try:
                ok = await email_service.try_send_email(
                    to=rec.email,
                    subject=subj,
                    body=html_body,
                    html=True,
                )
                if not ok:
                    error_msg = "SMTP delivery returned failure"
            except Exception as exc:
                logger.exception("Announcement send raised for %s", rec.email)
                error_msg = str(exc)[:1000]
                ok = False

            if ok:
                rec.status = "sent"
                rec.sent_at = datetime.now(timezone.utc)
                rec.error_message = None
                sent_total += 1
            else:
                rec.status = "failed"
                rec.error_message = error_msg or "SMTP delivery returned failure"
                failed_total += 1

            if SEND_PACING_SECONDS > 0:
                await asyncio.sleep(SEND_PACING_SECONDS)

        if commit_per_batch:
            await db.commit()
        else:
            await db.flush()

    counts_map = await get_recipient_counts_map(db, [announcement_id])
    counts = counts_map.get(announcement_id, AnnouncementRecipientCounts())

    if counts.pending > 0:
        final_status = "sending"
    elif counts.failed > 0:
        final_status = "partial_failed"
    else:
        final_status = "sent"

    announcement.status = final_status
    announcement.updated_at = datetime.now(timezone.utc)
    if commit_per_batch:
        await db.commit()
    else:
        await db.flush()

    logger.info(
        "Announcement %s dispatch finished: status=%s sent=%d failed=%d total=%d",
        announcement_id,
        final_status,
        counts.sent,
        counts.failed,
        counts.total,
    )
    return {
        "announcement_id": str(announcement_id),
        "status": final_status,
        "sent": sent_total,
        "failed": failed_total,
        "total": counts.total,
    }
