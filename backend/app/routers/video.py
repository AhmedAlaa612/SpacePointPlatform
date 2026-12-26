"""The standardized video service's own playback surface — one route for
every `hls_encrypted` video regardless of who owns it, replacing the
LMS-only `routers/lms/video.py` (kept, for now, only for its upload
endpoint; see that file's own note).

The mechanics here (decode token, load the `Video` row, fetch from
whichever backend it lives on, rewrite the playlist) are 100% owner-type-
agnostic — they always were, they just used to be duplicated inside the LMS
router because LMS was the only caller. The only thing that ever varies by
feature is the ACCESS CHECK: "enrolled in this course" vs "is an
instructor" vs "assigned this checklist item". `_ACCESS_CHECKS` is that one
point of variation — each entry is a small, self-contained predicate that
raises on denial, exactly the shape `_assert_enrolled` already had. Nothing
here imports another feature's access logic; each check only reads what it
needs off `(db, video, user)`.

Keyed by `video_id` throughout (the Video's own primary key), not by
whatever id the owning row happens to use — the one thing every owner_type
has in common."""

import logging
import math
import re
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Literal

from arq.connections import ArqRedis
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from jose import JWTError
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import (
    get_current_active_user,
    require_facilitator,
    require_instructor,
    require_lms_content,
)
from app.core.security import (
    create_video_token,
    create_video_upload_token,
    decode_video_token,
    decode_video_upload_token,
)
from app.db.session import get_db
from app.models.instructors.library import LibraryModule, LibraryResource
from app.models.instructors.training import TrainingVideo
from app.models.lms import Course, CourseModule, Enrollment, ModuleItem
from app.models.lms.program import LmsProgramAssignment, LmsProgramItem, LmsProgramItemProgress
from app.models.user import User
from app.models.videos import Video
from app.services import storage, storage_r2
from app.services.lms.author_access import check_item_access, is_course_author_or_staff
from app.services.lms.enrollment import enrollment_is_active
from app.services.video_service import (
    HLS_BUCKET,
    SOURCE_BUCKET,
    _content_type_for,
    _hls_backend,
    attach_uploaded_source,
    enqueue_transcode,
)
from app.workers.settings import get_arq_redis

logger = logging.getLogger("routers.video")

router = APIRouter(prefix="/videos", tags=["video"])

# Direct-to-R2 presigned upload constants — keeps raw video bytes completely off
# Cloudflare proxy (100 MB cap) and off spacepoint-api RAM.
MAX_VIDEO_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024  # 4 GB
MULTIPART_PART_SIZE = 16 * 1024 * 1024  # 16 MB -> max 256 parts for 4 GB
PRESIGN_EXPIRES_SECONDS = 2 * 3600  # 2h per part URL (refreshable via /part-urls)
UPLOAD_TOKEN_HOURS = 4
_SAFE_EXT_RE = re.compile(r"^\.[a-z0-9]{1,8}$")
_LIB_VIDEO_SENTINEL_PREFIX = "video-service:"

# Must cover the longest lecture plus a mid-lesson pause — see create_video_token.
# Passed explicitly rather than relying on its default: this constant is what
# the client is *told* the expiry is, so if the two drift the player's
# refresh timing silently disagrees with reality.
_VIDEO_TOKEN_MINUTES = 4 * 60
# `%03d` in video_service.py is a *minimum* width — segment 1000 writes as
# "segment_1000.ts". A fixed \d{3} 404s on anything past segment 999
# (66m36s at the old 4s segment length; ~4h10m at the current 10s), a hard
# mid-playback stop indistinguishable from a network failure.
_SEGMENT_NAME_RE = re.compile(r"^segment_\d{3,}\.ts$")
_KEY_URI_RE = re.compile(r'URI="[^"]*"')


async def _check_module_item(db: AsyncSession, video: Video, user: User) -> None:
    """`owner_type="module_item"` — enrolled in the owning course, or course author/staff previewing. Same
    flat-404-for-both rule `_assert_enrolled` always used: "not enrolled"
    and "unknown course" must read identically, so neither leaks whether a
    course exists at all.

    One joined query instead of three sequential round trips (was: get
    ModuleItem, get CourseModule, select Enrollment) — found under a
    competition-day load test (400 concurrent `/token` calls) that this
    endpoint's real bottleneck wasn't Postgres (confirmed idle, waiting on
    the client) but per-request Python/ORM overhead stacking up across three
    round trips inside uvicorn's single-threaded event loop. A missing
    ModuleItem/CourseModule or a non-matching/inactive Enrollment all land
    on the same empty-result 404 as before, so the flat-404 behavior is
    unchanged — only the round-trip count is."""
    exists = await db.scalar(
        select(Enrollment.id)
        .join(CourseModule, CourseModule.course_id == Enrollment.course_id)
        .join(ModuleItem, ModuleItem.module_id == CourseModule.id)
        .where(
            ModuleItem.id == video.owner_id,
            Enrollment.user_id == user.id,
            *enrollment_is_active(),
        )
        .limit(1)
    )
    if exists is not None:
        return

    # Fall back to author/staff preview access
    item = await db.get(ModuleItem, video.owner_id)
    if item is not None:
        module = await db.get(CourseModule, item.module_id)
        if module is not None:
            course = await db.get(Course, module.course_id)
            if course is not None and await is_course_author_or_staff(db, user, course):
                return

    raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video not found")


async def _check_program_item_guideline(db: AsyncSession, video: Video, user: User) -> None:
    """`owner_type="program_item_guideline"` — the student has a progress row
    for this checklist item on some assignment of their own. Deliberately
    not scoped to one particular assignment_id: the same checklist item (and
    so the same guideline video) can be shared across many students'
    assignments, and all any of them need to prove is "this item is on a
    checklist actually assigned to me", not which specific assignment.

    Falls back to "can author checklist items at all" (same role gate
    `upload_program_item_guideline_video` itself uses) for whoever isn't a
    student with a progress row — the authoring UI's own "Preview" button on
    an uploaded guideline video hits this exact endpoint, and its facilitator/
    operations caller was never assigned the checklist item as a student."""
    exists = await db.scalar(
        select(LmsProgramItemProgress.id)
        .join(LmsProgramAssignment, LmsProgramItemProgress.assignment_id == LmsProgramAssignment.id)
        .where(LmsProgramItemProgress.item_id == video.owner_id, LmsProgramAssignment.user_id == user.id)
        .limit(1)
    )
    if exists is not None:
        return
    try:
        await require_lms_content(current_user=user)
    except HTTPException:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video not found")


async def _check_any_instructor(db: AsyncSession, video: Video, user: User) -> None:
    """`owner_type="library_resource"` and `"training_video"` — both are
    "any authenticated instructor", no ownership/enrollment concept at all.
    Calling `require_instructor` directly (outside of FastAPI's DI, with the
    already-resolved `user` passed by keyword) reuses its exact rule —
    including "admin always passes" — instead of restating it here."""
    await require_instructor(current_user=user)


# owner_type -> async (db, video, user) -> None, raises on denial. Adding a
# new owner_type (a future Guides feature, say) means adding one entry here,
# never touching the routes below.
_ACCESS_CHECKS = {
    "module_item": _check_module_item,
    "program_item_guideline": _check_program_item_guideline,
    "library_resource": _check_any_instructor,
    "training_video": _check_any_instructor,
}


async def _load_and_check(db: AsyncSession, video_id: uuid.UUID, user: User) -> Video:
    video = await db.get(Video, video_id)
    if video is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video not found")
    check = _ACCESS_CHECKS.get(video.owner_type)
    if check is None:
        # An owner_type with no registered check is a bug in this module,
        # not a client error — refuse rather than silently allow.
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video not found")
    await check(db, video, user)
    return video


# ── Direct-to-R2 presigned multipart uploads ──────────────────────────────
# Registered BEFORE `/{video_id}/*` so literal `/uploads/*` paths can never be
# shadowed. Only tiny JSON metadata hits the API; raw video bytes go straight
# from the browser to Cloudflare R2 (`spacepoint-videos`).

UploadOwnerType = Literal[
    "module_item",
    "program_item_guideline",
    "library_resource",
    "training_video",
]


class VideoUploadInitIn(BaseModel):
    owner_type: UploadOwnerType
    owner_id: uuid.UUID | None = None
    library_module_id: uuid.UUID | None = None
    filename: str = Field(min_length=1, max_length=255)
    size_bytes: int = Field(gt=0)
    content_type: str | None = None


class VideoUploadPartUrlsIn(BaseModel):
    upload_token: str = Field(min_length=1)
    part_numbers: list[int] = Field(min_length=1, max_length=256)


class CompletedPartIn(BaseModel):
    part_number: int = Field(ge=1)
    etag: str = Field(min_length=1)


class LibraryMetaIn(BaseModel):
    title: str | None = None
    description: str | None = None
    is_published: bool | None = None


class VideoUploadCompleteIn(BaseModel):
    upload_token: str = Field(min_length=1)
    parts: list[CompletedPartIn] | None = None
    library_meta: LibraryMetaIn | None = None


class VideoUploadAbortIn(BaseModel):
    upload_token: str = Field(min_length=1)


def _safe_video_ext(filename: str) -> str:
    raw = Path(filename or "video.mp4").suffix.lower()
    if raw and _SAFE_EXT_RE.match(raw):
        return raw
    return ".mp4"


async def _authorize_upload_target(
    db: AsyncSession,
    *,
    owner_type: UploadOwnerType,
    owner_id: uuid.UUID | None,
    library_module_id: uuid.UUID | None,
    user: User,
) -> None:
    """Enforce the exact same write permission each legacy upload route uses."""
    if owner_type == "module_item":
        await require_lms_content(current_user=user)
        if owner_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="owner_id is required")
        item = await db.get(ModuleItem, owner_id)
        if item is None or item.kind != "video":
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video item not found")
        await check_item_access(db, user, item)
        return

    if owner_type == "program_item_guideline":
        if owner_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="owner_id is required")
        item = await db.get(LmsProgramItem, owner_id)
        if item is None or item.guideline_kind != "video":
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video guideline item not found")
        from app.routers.lms.admin import _assert_lms_program_item_access

        await _assert_lms_program_item_access(db, item, user, read_only=False)
        return

    if owner_type == "training_video":
        await require_facilitator(current_user=user)
        if owner_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="owner_id is required")
        tv = await db.get(TrainingVideo, owner_id)
        if tv is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video not found")
        return

    if owner_type == "library_resource":
        await require_facilitator(current_user=user)
        if owner_id is not None:
            res = await db.get(LibraryResource, owner_id)
            if res is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Resource not found")
            if res.resource_type != "file":
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Resource is not a file")
            return
        if library_module_id is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="owner_id or library_module_id is required for library_resource uploads",
            )
        mod = await db.get(LibraryModule, library_module_id)
        if mod is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Library module not found")
        return

    raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unsupported owner_type")


def _decode_upload_session(token: str, user: User) -> dict:
    try:
        claims = decode_video_upload_token(token)
    except JWTError:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Invalid or expired upload session")
    if claims.get("sub") != str(user.id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Upload session belongs to another user")
    return claims


@router.post("/uploads/init")
async def init_direct_video_upload(
    body: VideoUploadInitIn,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(get_current_active_user),
):
    if body.size_bytes > MAX_VIDEO_UPLOAD_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Video exceeds the 4GB limit",
        )

    await _authorize_upload_target(
        db,
        owner_type=body.owner_type,
        owner_id=body.owner_id,
        library_module_id=body.library_module_id,
        user=current,
    )

    ext = _safe_video_ext(body.filename)
    key = f"uploads/{uuid.uuid4()}/source{ext}"
    content_type = _content_type_for(key)

    if body.size_bytes <= MULTIPART_PART_SIZE:
        mode = "single"
        upload_id = None
        total_parts = 1
        put_url = await storage_r2.presign_put_object(
            SOURCE_BUCKET, key, content_type, expires_in=PRESIGN_EXPIRES_SECONDS,
        )
        parts = [{"part_number": 1, "url": put_url}]
    else:
        mode = "multipart"
        total_parts = math.ceil(body.size_bytes / MULTIPART_PART_SIZE)
        upload_id = await storage_r2.create_multipart_upload(SOURCE_BUCKET, key, content_type)
        parts = [
            {
                "part_number": part_num,
                "url": await storage_r2.presign_upload_part(
                    SOURCE_BUCKET, key, upload_id, part_num, expires_in=PRESIGN_EXPIRES_SECONDS,
                ),
            }
            for part_num in range(1, total_parts + 1)
        ]

    upload_token = create_video_upload_token(
        current.id,
        {
            "owner_type": body.owner_type,
            "owner_id": str(body.owner_id) if body.owner_id else None,
            "library_module_id": str(body.library_module_id) if body.library_module_id else None,
            "key": key,
            "ext": ext,
            "content_type": content_type,
            "mode": mode,
            "upload_id": upload_id,
            "expected_size": body.size_bytes,
            "part_size": MULTIPART_PART_SIZE,
            "total_parts": total_parts,
        },
        expires_delta=timedelta(hours=UPLOAD_TOKEN_HOURS),
    )

    return {
        "upload_token": upload_token,
        "mode": mode,
        "content_type": content_type,
        "part_size": MULTIPART_PART_SIZE,
        "total_parts": total_parts,
        "parts": parts,
        "expires_in_seconds": PRESIGN_EXPIRES_SECONDS,
    }


@router.post("/uploads/part-urls")
async def refresh_direct_video_upload_part_urls(
    body: VideoUploadPartUrlsIn,
    current: User = Depends(get_current_active_user),
):
    claims = _decode_upload_session(body.upload_token, current)
    key = claims["key"]
    mode = claims.get("mode", "multipart")
    total_parts = int(claims.get("total_parts", 1))

    if mode == "single":
        put_url = await storage_r2.presign_put_object(
            SOURCE_BUCKET, key, claims["content_type"], expires_in=PRESIGN_EXPIRES_SECONDS,
        )
        return {"parts": [{"part_number": 1, "url": put_url}]}

    upload_id = claims.get("upload_id")
    if not upload_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Missing upload_id in session")

    parts = []
    for part_num in body.part_numbers:
        if part_num < 1 or part_num > total_parts:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid part_number {part_num} (expected 1..{total_parts})",
            )
        parts.append({
            "part_number": part_num,
            "url": await storage_r2.presign_upload_part(
                SOURCE_BUCKET, key, upload_id, part_num, expires_in=PRESIGN_EXPIRES_SECONDS,
            ),
        })
    return {"parts": parts}


@router.post("/uploads/complete", status_code=status.HTTP_202_ACCEPTED)
async def complete_direct_video_upload(
    body: VideoUploadCompleteIn,
    db: AsyncSession = Depends(get_db),
    arq_redis: ArqRedis | None = Depends(get_arq_redis),
    current: User = Depends(get_current_active_user),
):
    claims = _decode_upload_session(body.upload_token, current)
    owner_type: UploadOwnerType = claims["owner_type"]
    owner_id = uuid.UUID(claims["owner_id"]) if claims.get("owner_id") else None
    library_module_id = (
        uuid.UUID(claims["library_module_id"]) if claims.get("library_module_id") else None
    )
    key: str = claims["key"]
    ext: str = claims.get("ext") or ".mp4"
    mode: str = claims.get("mode", "multipart")
    total_parts = int(claims.get("total_parts", 1))

    await _authorize_upload_target(
        db,
        owner_type=owner_type,
        owner_id=owner_id,
        library_module_id=library_module_id,
        user=current,
    )

    if owner_type == "library_resource" and owner_id is None:
        new_lib_title = (body.library_meta.title or "").strip() if body.library_meta else ""
        if not new_lib_title:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Title is required for new library video",
            )

    if mode == "multipart":
        upload_id = claims.get("upload_id")
        if not upload_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Missing upload_id in session")
        if not body.parts or len(body.parts) != total_parts:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Expected {total_parts} uploaded parts",
            )
        part_nums = {p.part_number for p in body.parts}
        if part_nums != set(range(1, total_parts + 1)):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Part numbers must cover 1..total_parts with no duplicates",
            )
        try:
            await storage_r2.complete_multipart_upload(
                SOURCE_BUCKET,
                key,
                upload_id,
                [{"part_number": p.part_number, "etag": p.etag} for p in body.parts],
            )
        except Exception as exc:
            logger.exception("R2 complete_multipart_upload failed for %s", key)
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Could not finalize uploaded parts in storage: {exc}",
            )

    try:
        meta = await storage_r2.head_object(SOURCE_BUCKET, key)
    except FileNotFoundError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Uploaded file not found in storage")

    if meta["size"] <= 0:
        await storage_r2.delete_file(SOURCE_BUCKET, key)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Empty upload")
    if meta["size"] > MAX_VIDEO_UPLOAD_BYTES:
        await storage_r2.delete_file(SOURCE_BUCKET, key)
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Video exceeds the 4GB limit")

    # Owner-specific pre/post bookkeeping so all 4 features behave identically
    # to their legacy multipart routes.
    fmt = ext.lstrip(".").upper() or "MP4"
    created_lib_resource: LibraryResource | None = None
    target_owner_id = owner_id

    if owner_type == "library_resource":
        if owner_id is None:
            title = (body.library_meta.title or "").strip() if body.library_meta else ""
            if not title:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Title is required for new library video")
            created_lib_resource = LibraryResource(
                title=title,
                description=body.library_meta.description if body.library_meta else None,
                format=fmt,
                file_url="",
                module_id=library_module_id,
                resource_type="file",
                is_published=True if (body.library_meta is None or body.library_meta.is_published is None) else body.library_meta.is_published,
            )
            db.add(created_lib_resource)
            await db.flush()
            target_owner_id = created_lib_resource.id
        else:
            existing_res = await db.get(LibraryResource, owner_id)
            if existing_res and not (existing_res.file_url or "").startswith(_LIB_VIDEO_SENTINEL_PREFIX):
                old_url = existing_res.file_url or ""
                old_path = (
                    old_url.split("library-resources/")[-1].split("?")[0]
                    if old_url.startswith("http") else old_url
                )
                if old_path and not old_path.startswith("http"):
                    try:
                        await storage.delete_file("library-resources", old_path)
                    except Exception:
                        logger.exception("Failed deleting previous library file %s", old_path)

    assert target_owner_id is not None
    video = await attach_uploaded_source(
        db,
        owner_type=owner_type,
        owner_id=target_owner_id,
        source_bucket=SOURCE_BUCKET,
        source_path=key,
        source_backend="r2",
        mode="hls_encrypted",
        created_by=current.id,
    )

    if owner_type == "library_resource":
        res_row = created_lib_resource or await db.get(LibraryResource, target_owner_id)
        if res_row is not None:
            res_row.file_url = f"{_LIB_VIDEO_SENTINEL_PREFIX}{video.id}"
            res_row.format = fmt
            if body.library_meta is not None:
                if body.library_meta.title is not None:
                    res_row.title = body.library_meta.title
                if body.library_meta.description is not None:
                    res_row.description = body.library_meta.description
                if body.library_meta.is_published is not None:
                    res_row.is_published = body.library_meta.is_published
            await db.commit()
    elif owner_type == "training_video":
        tv = await db.get(TrainingVideo, target_owner_id)
        if tv is not None:
            if tv.file_path:
                try:
                    await storage.delete_file("library-resources", tv.file_path)
                except Exception:
                    logger.exception("Failed deleting previous training file %s", tv.file_path)
            tv.format = None
            tv.file_path = None
            tv.video_path = None
            await db.commit()

    dispatch = await enqueue_transcode(arq_redis, video.id)
    return {
        "video_id": str(video.id),
        "owner_type": owner_type,
        "owner_id": str(target_owner_id),
        "item_id": str(target_owner_id),
        "transcode_status": video.status,
        "dispatch": dispatch,
    }


@router.post("/uploads/abort")
async def abort_direct_video_upload(
    body: VideoUploadAbortIn,
    current: User = Depends(get_current_active_user),
):
    claims = _decode_upload_session(body.upload_token, current)
    key = claims["key"]
    mode = claims.get("mode", "multipart")
    try:
        if mode == "multipart" and claims.get("upload_id"):
            await storage_r2.abort_multipart_upload(SOURCE_BUCKET, key, claims["upload_id"])
        else:
            await storage_r2.delete_file(SOURCE_BUCKET, key)
    except Exception:
        logger.exception("Best-effort abort failed for %s", key)
    return {"aborted": True}


@router.get("/{video_id}/token")
async def issue_video_token(
    video_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: User = Depends(get_current_active_user),
):
    video = await _load_and_check(db, video_id, current)
    if video.upload_mode != "hls_encrypted":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="This video is not HLS-encrypted")
    if video.status != "ready":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Video is not ready yet")
    token = create_video_token(current.id, video.id, expires_delta=timedelta(minutes=_VIDEO_TOKEN_MINUTES))
    return {"token": token, "expires_in_seconds": _VIDEO_TOKEN_MINUTES * 60}


async def _video_from_token(db: AsyncSession, video_id: uuid.UUID, token: str) -> Video:
    """Playlist/segment/key all funnel through here — deliberately NOT
    through `_load_and_check`'s owner-type access check again. That check
    (the enrollment join, or the instructor/guideline checks) already ran
    once, at token-mint time (`issue_video_token`), and the token itself —
    signed with our own secret, bound to this exact user+video, short-lived —
    IS the proof it passed. Re-running the same check on every subsequent
    playlist/segment/key request tripled the real per-video-start DB/CPU
    cost under concurrent load: found via a competition-day load test where
    the realistic click->token->playlist->key sequence at 400 simulated
    users ran to a ~13s median, despite the token endpoint alone looking
    fine (~1.5s avg) in isolation.

    Trade-off, stated plainly: revoking a student's enrollment mid-session no
    longer cuts off an already-started playback instantly, only once the
    token itself expires (`_VIDEO_TOKEN_MINUTES`, 4 hours) — the same
    trade-off most short-lived signed-URL video systems make. Still checked
    here on every call: the token's signature and expiry (forgery/tampering),
    that it was minted for this exact video id (can't be replayed against a
    different one), that the user row still exists (catches a deleted
    account), and that the video is still `ready`."""
    try:
        user_id, token_video_id = decode_video_token(token)
    except JWTError:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Invalid or expired token")
    # A well-formed, unexpired token minted for a *different* video — distinct
    # from "no such video" (404) so a valid token never leaks which of the
    # two is actually true.
    if uuid.UUID(token_video_id) != video_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Token does not match this video")
    user = await db.get(User, uuid.UUID(user_id))
    if user is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Invalid or expired token")
    video = await db.get(Video, video_id)
    if video is None or video.status != "ready":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Video not found")
    return video


def _storage_prefix(video: Video) -> str:
    """The storage directory this video's segments/key actually live under.

    Always derived from playlist_path, NEVER assumed to equal video.id — the
    unify_video_service migration backfilled every pre-existing video with a
    freshly generated id while copying playlist_path verbatim, so for every
    video that predates it the prefix is the old owner-row id, not this
    row's own. A re-encode (see video_service.run_encrypted_transcode) keeps
    reusing that same established prefix on purpose, so this must keep
    matching it exactly or it fetches objects that do not exist."""
    return video.playlist_path.rsplit("/", 1)[0]


async def _rewrite_playlist(raw: bytes, video: Video, token: str, *, expires_in: int) -> bytes:
    """Stored playlists carry plain relative filenames (token-agnostic — one
    file serves every viewer). Rewritten per-request so every segment/key
    reference is scoped to *this* request.

    Two shapes, chosen by where THIS video's HLS bytes actually live
    (per-row, not a global setting — see video.storage_backend):

    - Object store ("r2"): each segment line becomes an absolute presigned
      URL straight to the store, so segments never touch this API at all.
      Presigning is local HMAC: no network call, no billed operation.
    - Local/Supabase: relative `segment/{name}?token=` paths, resolved by
      this same router.

    The `#EXT-X-KEY` line stays relative and token-gated in BOTH shapes. The
    AES key never moves to the object store: segments sitting there are
    already AES-128 encrypted, so a leaked or expired segment URL yields
    ciphertext, and the key remains behind the same access check as before."""
    backend = _hls_backend(video)
    presign = backend == "r2"
    prefix = _storage_prefix(video) if presign else None

    out = []
    for line in raw.decode("utf-8").splitlines():
        if line.startswith("#EXT-X-KEY"):
            out.append(_KEY_URI_RE.sub(f'URI="key?token={token}"', line))
        elif line and not line.startswith("#"):
            if presign:
                out.append(await storage.get_signed_url(
                    HLS_BUCKET, f"{prefix}/{line}", expires_in, backend=backend,
                ))
            else:
                out.append(f"segment/{line}?token={token}")
        else:
            out.append(line)
    return ("\n".join(out) + "\n").encode("utf-8")


@router.get("/{video_id}/playlist")
async def get_playlist(video_id: uuid.UUID, token: str = Query(...), db: AsyncSession = Depends(get_db)):
    video = await _video_from_token(db, video_id, token)
    raw = await storage.download_file(HLS_BUCKET, video.playlist_path, backend=_hls_backend(video))
    # Presigned segment URLs expire alongside the token that fetched this
    # playlist, so there is one failure mode rather than two interleaved
    # ones — the player's existing one-retry-on-network-error path re-issues
    # the token AND refetches the playlist, minting fresh URLs.
    rewritten = await _rewrite_playlist(raw, video, token, expires_in=_VIDEO_TOKEN_MINUTES * 60)
    return Response(content=rewritten, media_type="application/vnd.apple.mpegurl")


@router.get("/{video_id}/segment/{segment_name}")
async def get_segment(
    video_id: uuid.UUID, segment_name: str, token: str = Query(...), db: AsyncSession = Depends(get_db),
):
    if not _SEGMENT_NAME_RE.match(segment_name):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Segment not found")
    video = await _video_from_token(db, video_id, token)
    # Only reachable when this video's segments are NOT on an object store —
    # an "r2" row's playlist already points hls.js straight at R2, so this
    # route never sees a request for one of those.
    data = await storage.download_file(
        HLS_BUCKET, f"{_storage_prefix(video)}/{segment_name}", backend=_hls_backend(video),
    )
    return Response(content=data, media_type="video/mp2t")


@router.get("/{video_id}/key")
async def get_key(video_id: uuid.UUID, token: str = Query(...), db: AsyncSession = Depends(get_db)):
    video = await _video_from_token(db, video_id, token)
    data = await storage.download_file(HLS_BUCKET, video.key_path, backend=_hls_backend(video))
    return Response(content=data, media_type="application/octet-stream")
