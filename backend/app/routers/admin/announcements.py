"""Operations & Admin Email Announcements & 1:1 Live Email Designer router."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from arq.connections import ArqRedis
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.dependencies import require_operations
from app.db.session import get_db
from app.models.announcement import Announcement, AnnouncementRecipient
from app.models.enums import UserRole
from app.models.lms.program import LmsProgramAssignment
from app.models.sessions.cohort import Cohort
from app.models.sessions.program import Program
from app.models.user import User
from app.schemas.announcement import (
    AnnouncementCreate,
    AnnouncementOut,
    AnnouncementRecipientCounts,
    AnnouncementRecipientLogOut,
    AnnouncementRecipientsPageOut,
    AnnouncementUpdate,
    AudienceFilterIn,
    PublishOut,
    RecipientPreviewOut,
    RenderPreviewIn,
    RenderPreviewOut,
    TargetingCohortOption,
    TargetingOptionsOut,
    TargetingUserOption,
    TestSendIn,
    TestSendOut,
)
from app.schemas.pagination import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PaginatedResponse,
    build_page,
    clamp_pagination,
)
from app.schemas.sessions.registration_desk import CcRecipientOut
from app.services import email as email_service
from app.services import storage
from app.services.announcements import (
    get_recipient_counts_map,
    render_announcement_email,
    resolve_announcement_recipients,
)
from app.services.email_cc import list_cc_recipients, resolve_cc_emails
from app.workers.settings import get_arq_redis, safe_enqueue

router = APIRouter(prefix="/announcements", tags=["admin-announcements"])

_ALLOWED_BANNER_TYPES = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
}
_MAX_BANNER_BYTES = 5 * 1024 * 1024  # 5 MB


def _to_out(row: Announcement, counts: AnnouncementRecipientCounts | None = None) -> AnnouncementOut:
    out = AnnouncementOut.model_validate(row)
    out.counts = counts or AnnouncementRecipientCounts()
    return out


async def _get_or_404(db: AsyncSession, announcement_id: uuid.UUID) -> Announcement:
    row = await db.get(Announcement, announcement_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found")
    return row


@router.get("/paged", response_model=PaginatedResponse[AnnouncementOut])
async def list_announcements_paged(
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    safe_page, safe_size, offset = clamp_pagination(page, page_size)
    stmt = select(Announcement)
    if status_filter and status_filter != "all":
        stmt = stmt.where(Announcement.status == status_filter.strip().lower())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(or_(Announcement.title.ilike(q), Announcement.subject.ilike(q)))

    total = int((await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0)
    rows = (
        await db.execute(
            stmt.order_by(Announcement.updated_at.desc(), Announcement.created_at.desc())
            .offset(offset)
            .limit(safe_size)
        )
    ).scalars().all()
    counts_map = await get_recipient_counts_map(db, [r.id for r in rows])
    items = [_to_out(r, counts_map.get(r.id)) for r in rows]
    return build_page(items, total=total, page=safe_page, page_size=safe_size)


@router.get("", response_model=list[AnnouncementOut])
async def list_announcements(
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    stmt = select(Announcement).order_by(Announcement.updated_at.desc(), Announcement.created_at.desc())
    if status_filter and status_filter != "all":
        stmt = stmt.where(Announcement.status == status_filter.strip().lower())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(or_(Announcement.title.ilike(q), Announcement.subject.ilike(q)))

    rows = (await db.execute(stmt)).scalars().all()
    counts_map = await get_recipient_counts_map(db, [r.id for r in rows])
    return [_to_out(r, counts_map.get(r.id)) for r in rows]


@router.post("", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
async def create_announcement(
    body: AnnouncementCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    row = Announcement(
        title=body.title.strip(),
        subject=body.subject.strip(),
        theme=body.theme,
        eyebrow=body.eyebrow.strip(),
        headline=body.headline.strip(),
        intro_text=body.intro_text,
        banner_url=body.banner_url,
        banner_alt=body.banner_alt,
        sections=[b.model_dump() for b in body.sections],
        cta_label=body.cta_label,
        cta_url=body.cta_url,
        footer_note=body.footer_note,
        audience_filter=body.audience_filter.model_dump(),
        status="draft",
        created_by_user_id=current_user.id,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _to_out(row)


@router.get("/cc-recipients", response_model=list[CcRecipientOut])
async def get_announcement_cc_recipients(
    q: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    """List active team members (holding a non-student, non-applicant role) eligible for CC."""
    return await list_cc_recipients(db, current_user, q=q)


@router.get("/targeting-options", response_model=TargetingOptionsOut)
async def get_targeting_options(
    q: Optional[str] = Query(None),
    role: Optional[str] = Query(None),
    cohort_ids: Optional[list[str]] = Query(None),
    limit: int = Query(500, ge=1, le=2000),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    cohort_rows = (
        await db.execute(
            select(Cohort, Program.name)
            .outerjoin(Program, Cohort.program_id == Program.id)
            .where(Cohort.status != "cancelled")
            .order_by(Cohort.created_at.desc())
        )
    ).all()

    enrollment_counts_rows = (
        await db.execute(
            select(LmsProgramAssignment.cohort_id, func.count(func.distinct(LmsProgramAssignment.user_id)))
            .where(LmsProgramAssignment.cohort_id.isnot(None))
            .group_by(LmsProgramAssignment.cohort_id)
        )
    ).all()
    enrolled_map = {cid: int(cnt) for cid, cnt in enrollment_counts_rows if cid is not None}

    cohorts = [
        TargetingCohortOption(
            id=c.id,
            name=c.name,
            program_name=program_name,
            status=c.status,
            enrolled_count=enrolled_map.get(c.id, 0),
        )
        for c, program_name in cohort_rows
    ]

    active_email_filter = (
        User.status == "active",
        User.email.isnot(None),
        func.trim(User.email) != "",
    )

    # Single lightweight query for per-role active recipient counts
    role_rows = (
        await db.execute(select(User.roles).where(*active_email_filter))
    ).scalars().all()
    role_counts: dict[str, int] = {}
    for roles_arr in role_rows:
        for r in roles_arr or []:
            rv = r.value if hasattr(r, "value") else str(r)
            role_counts[rv] = role_counts.get(rv, 0) + 1

    user_stmt = select(User).where(*active_email_filter)
    valid_roles = {r.value for r in UserRole}
    if role and role.strip():
        clean_role = role.strip()
        if clean_role not in valid_roles:
            return TargetingOptionsOut(
                cohorts=cohorts,
                users=[],
                role_counts=role_counts,
                total_matching_users=0,
            )
        user_stmt = user_stmt.where(User.roles.any(clean_role))
    if cohort_ids:
        parsed_cids: list[uuid.UUID] = []
        for raw_cid in cohort_ids:
            try:
                parsed_cids.append(uuid.UUID(str(raw_cid)))
            except (ValueError, TypeError):
                continue
        if parsed_cids:
            enrolled_subq = select(LmsProgramAssignment.user_id).where(
                LmsProgramAssignment.cohort_id.in_(parsed_cids)
            )
            user_stmt = user_stmt.where(User.id.in_(enrolled_subq))
    if q and q.strip():
        like = f"%{q.strip()}%"
        user_stmt = user_stmt.where(or_(User.full_name.ilike(like), User.email.ilike(like)))

    total_matching = int(
        (await db.execute(select(func.count()).select_from(user_stmt.subquery()))).scalar() or 0
    )
    users_rows = (
        await db.execute(user_stmt.order_by(func.lower(User.full_name).asc(), User.created_at.asc()).limit(limit))
    ).scalars().all()

    user_ids = [u.id for u in users_rows]
    user_cohort_map: dict[uuid.UUID, list[str]] = {uid: [] for uid in user_ids}
    if user_ids:
        assigns = (
            await db.execute(
                select(LmsProgramAssignment.user_id, LmsProgramAssignment.cohort_id).where(
                    LmsProgramAssignment.user_id.in_(user_ids),
                    LmsProgramAssignment.cohort_id.isnot(None),
                )
            )
        ).all()
        for uid, cid in assigns:
            if cid is not None:
                user_cohort_map.setdefault(uid, []).append(str(cid))

    users = [
        TargetingUserOption(
            id=u.id,
            full_name=u.full_name,
            email=u.email,
            roles=u.role_values,
            cohort_ids=user_cohort_map.get(u.id, []),
        )
        for u in users_rows
    ]

    return TargetingOptionsOut(
        cohorts=cohorts,
        users=users,
        role_counts=role_counts,
        total_matching_users=total_matching,
    )


@router.post("/render-preview", response_model=RenderPreviewOut)
async def render_preview(
    body: RenderPreviewIn,
    current_user: User = Depends(require_operations),
):
    subj, html_out, text_out = render_announcement_email(
        subject=body.subject,
        theme=body.theme,
        eyebrow=body.eyebrow,
        headline=body.headline,
        intro_text=body.intro_text,
        banner_url=body.banner_url,
        banner_alt=body.banner_alt,
        sections=[b.model_dump() for b in body.sections],
        cta_label=body.cta_label,
        cta_url=body.cta_url,
        footer_note=body.footer_note,
        recipient_name=body.preview_name,
    )
    return RenderPreviewOut(subject=subj, html=html_out, text=text_out)


@router.post("/preview-recipients", response_model=RecipientPreviewOut)
async def preview_recipients(
    body: AudienceFilterIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    return await resolve_announcement_recipients(db, body)


@router.post("/upload-banner")
async def upload_banner(
    file: UploadFile,
    current_user: User = Depends(require_operations),
):
    content_type = (file.content_type or "").lower()
    ext = _ALLOWED_BANNER_TYPES.get(content_type)
    if ext is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Banner must be a PNG, JPEG, WebP, or GIF image.",
        )
    data = await file.read()
    if len(data) == 0 or len(data) > _MAX_BANNER_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Banner image must be between 1 byte and 5 MB.",
        )
    path = f"announcements/{uuid.uuid4().hex}.{ext}"
    url = await storage.upload_file("website-assets", path, data, content_type)
    return {"url": url, "path": path}


@router.get("/{announcement_id}", response_model=AnnouncementOut)
async def get_announcement(
    announcement_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    row = await _get_or_404(db, announcement_id)
    counts_map = await get_recipient_counts_map(db, [row.id])
    return _to_out(row, counts_map.get(row.id))


@router.patch("/{announcement_id}", response_model=AnnouncementOut)
async def update_announcement(
    announcement_id: uuid.UUID,
    body: AnnouncementUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    row = await _get_or_404(db, announcement_id)
    if row.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only draft announcements can be edited. Duplicate it to create a new draft.",
        )

    payload = body.model_dump(exclude_unset=True)
    if "sections" in payload and body.sections is not None:
        payload["sections"] = [b.model_dump() for b in body.sections]
    if "audience_filter" in payload and body.audience_filter is not None:
        payload["audience_filter"] = body.audience_filter.model_dump()

    for key, val in payload.items():
        if isinstance(val, str) and key in ("title", "subject", "eyebrow", "headline"):
            val = val.strip()
        setattr(row, key, val)

    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return _to_out(row)


@router.delete("/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_announcement(
    announcement_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    row = await _get_or_404(db, announcement_id)
    if row.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only unsent draft announcements can be deleted.",
        )
    await db.delete(row)
    await db.commit()
    return None


@router.post("/{announcement_id}/duplicate", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
async def duplicate_announcement(
    announcement_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    src = await _get_or_404(db, announcement_id)
    clone = Announcement(
        title=f"{src.title} (Copy)"[:255],
        subject=src.subject,
        theme=src.theme,
        eyebrow=src.eyebrow,
        headline=src.headline,
        intro_text=src.intro_text,
        banner_url=src.banner_url,
        banner_alt=src.banner_alt,
        sections=list(src.sections or []),
        cta_label=src.cta_label,
        cta_url=src.cta_url,
        footer_note=src.footer_note,
        audience_filter=dict(src.audience_filter or {}),
        status="draft",
        created_by_user_id=current_user.id,
    )
    db.add(clone)
    await db.commit()
    await db.refresh(clone)
    return _to_out(clone)


@router.post("/{announcement_id}/test-send", response_model=TestSendOut)
async def test_send_announcement(
    announcement_id: uuid.UUID,
    body: TestSendIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    row = await _get_or_404(db, announcement_id)
    target_email = str(body.email or current_user.email).strip().lower()
    if not target_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A valid test email is required")

    preview_name = (body.preview_name or current_user.full_name or "SpacePoint Member").strip()
    if body.draft_override is not None:
        ov = body.draft_override
        subj, html_body, _ = render_announcement_email(
            subject=ov.subject,
            theme=ov.theme,
            eyebrow=ov.eyebrow,
            headline=ov.headline,
            intro_text=ov.intro_text,
            banner_url=ov.banner_url,
            banner_alt=ov.banner_alt,
            sections=[b.model_dump() for b in ov.sections],
            cta_label=ov.cta_label,
            cta_url=ov.cta_url,
            footer_note=ov.footer_note,
            recipient_name=preview_name,
        )
    else:
        subj, html_body, _ = render_announcement_email(
            subject=row.subject,
            theme=row.theme,
            eyebrow=row.eyebrow,
            headline=row.headline,
            intro_text=row.intro_text,
            banner_url=row.banner_url,
            banner_alt=row.banner_alt,
            sections=row.sections or [],
            cta_label=row.cta_label,
            cta_url=row.cta_url,
            footer_note=row.footer_note,
            recipient_name=preview_name,
        )

    ok = await email_service.try_send_email(
        to=target_email,
        subject=f"[TEST] {subj}",
        body=html_body,
        html=True,
    )
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to dispatch test email to {target_email}",
        )
    return TestSendOut(sent=True, email=target_email, message=f"Test email sent to {target_email}")


@router.post("/{announcement_id}/publish", response_model=PublishOut)
async def publish_announcement(
    announcement_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    row = await _get_or_404(db, announcement_id)
    if row.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This announcement has already been published.",
        )
    if not row.subject.strip() or not row.headline.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Subject and headline are required before publishing.",
        )

    audience = AudienceFilterIn.model_validate(row.audience_filter or {})
    parsed_cc_ids: list[uuid.UUID] = []
    for raw_id in audience.cc_user_ids:
        try:
            parsed_cc_ids.append(uuid.UUID(str(raw_id)))
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid CC user ID: {raw_id}",
            ) from exc
    cc_emails = await resolve_cc_emails(db, current_user, parsed_cc_ids) if parsed_cc_ids else []

    resolved = await resolve_announcement_recipients(db, audience)
    if resolved.total_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Audience resolved to 0 active recipients. Adjust targeting before publishing.",
        )

    af_payload = dict(row.audience_filter or {})
    af_payload["cc_mode"] = audience.cc_mode
    af_payload["cc_user_ids"] = [str(uid) for uid in parsed_cc_ids]
    if cc_emails:
        af_payload["cc_emails_snapshot"] = cc_emails
        af_payload["cc_actor_name"] = current_user.full_name
        af_payload["cc_summary_sent"] = False
    else:
        af_payload.pop("cc_emails_snapshot", None)
        af_payload.pop("cc_actor_name", None)
        af_payload.pop("cc_summary_sent", None)
    row.audience_filter = af_payload
    flag_modified(row, "audience_filter")

    _, html_snapshot, text_snapshot = render_announcement_email(
        subject=row.subject,
        theme=row.theme,
        eyebrow=row.eyebrow,
        headline=row.headline,
        intro_text=row.intro_text,
        banner_url=row.banner_url,
        banner_alt=row.banner_alt,
        sections=row.sections or [],
        cta_label=row.cta_label,
        cta_url=row.cta_url,
        footer_note=row.footer_note,
        recipient_name=None,
    )

    now = datetime.now(timezone.utc)
    row.rendered_html = html_snapshot
    row.rendered_text = text_snapshot
    row.status = "sending"
    row.published_by_user_id = current_user.id
    row.published_at = now
    row.updated_at = now

    for item in resolved.recipients:
        db.add(
            AnnouncementRecipient(
                announcement_id=row.id,
                user_id=item.id,
                email=item.email,
                full_name=item.full_name,
                roles=list(item.roles),
                status="pending",
            )
        )

    await db.commit()
    await db.refresh(row)

    dispatch_mode = await safe_enqueue(arq_redis, "send_announcement_job", str(row.id))
    counts = AnnouncementRecipientCounts(
        total=resolved.total_count,
        pending=resolved.total_count,
        sent=0,
        failed=0,
    )
    return PublishOut(
        announcement=_to_out(row, counts),
        total_queued=resolved.total_count,
        dispatch_mode=dispatch_mode,
    )


@router.get("/{announcement_id}/recipients", response_model=AnnouncementRecipientsPageOut)
async def get_announcement_recipients(
    announcement_id: uuid.UUID,
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
):
    await _get_or_404(db, announcement_id)
    counts_map = await get_recipient_counts_map(db, [announcement_id])
    counts = counts_map.get(announcement_id, AnnouncementRecipientCounts())

    base_stmt = select(AnnouncementRecipient).where(
        AnnouncementRecipient.announcement_id == announcement_id
    )
    count_stmt = select(func.count(AnnouncementRecipient.id)).where(
        AnnouncementRecipient.announcement_id == announcement_id
    )

    if status_filter and status_filter != "all":
        st = status_filter.strip().lower()
        base_stmt = base_stmt.where(AnnouncementRecipient.status == st)
        count_stmt = count_stmt.where(AnnouncementRecipient.status == st)

    if search and search.strip():
        q = f"%{search.strip()}%"
        cond = or_(
            AnnouncementRecipient.full_name.ilike(q),
            AnnouncementRecipient.email.ilike(q),
        )
        base_stmt = base_stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    total_filtered = int((await db.execute(count_stmt)).scalar() or 0)
    rows = (
        await db.execute(
            base_stmt.order_by(
                AnnouncementRecipient.created_at.asc(),
                AnnouncementRecipient.full_name.asc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).scalars().all()

    total_pages = max(1, (total_filtered + page_size - 1) // page_size)
    return AnnouncementRecipientsPageOut(
        items=[AnnouncementRecipientLogOut.model_validate(r) for r in rows],
        counts=counts,
        total_filtered=total_filtered,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.post("/{announcement_id}/retry-failed", response_model=PublishOut)
async def retry_failed_recipients(
    announcement_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_operations),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
):
    row = await _get_or_404(db, announcement_id)
    if row.status == "draft":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Draft announcements have not been published yet.",
        )

    failed_rows = (
        await db.execute(
            select(AnnouncementRecipient).where(
                AnnouncementRecipient.announcement_id == announcement_id,
                AnnouncementRecipient.status == "failed",
            )
        )
    ).scalars().all()

    if not failed_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No failed recipients to retry.",
        )

    for rec in failed_rows:
        rec.status = "pending"
        rec.error_message = None

    row.status = "sending"
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)

    dispatch_mode = await safe_enqueue(arq_redis, "send_announcement_job", str(row.id))
    counts_map = await get_recipient_counts_map(db, [row.id])
    return PublishOut(
        announcement=_to_out(row, counts_map.get(row.id)),
        total_queued=len(failed_rows),
        dispatch_mode=dispatch_mode,
    )
