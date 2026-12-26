"""Tests for direct-to-R2 presigned multipart video uploads (`/videos/uploads/*`)
and streaming transcode + automatic raw-source deletion after `ready`."""

import uuid

import pytest
from fastapi import status as http_status
from sqlalchemy import select

from app.core.security import create_access_token
from app.models.instructors.library import LibraryModule, LibraryResource
from app.models.instructors.training import TrainingModule, TrainingVideo
from app.models.lms import Course, CourseModule, ModuleItem
from app.models.lms.program import LmsProgram, LmsProgramItem
from app.models.user import User
from app.models.videos import Video
from app.services import storage, storage_r2
from app.services.video_service import (
    HLS_BUCKET,
    SOURCE_BUCKET,
    EncodeResult,
    run_encrypted_transcode,
)


async def _user(db, *, roles=None) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name="Direct Video User",
        email=f"direct-video-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="not-a-real-hash",
        roles=list(roles) if roles else ["operations"],
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


async def _course_video_item(db, *, author: User) -> ModuleItem:
    course = Course(id=uuid.uuid4(), title="C", created_by=author.id, is_published=True)
    db.add(course)
    await db.flush()
    module = CourseModule(id=uuid.uuid4(), course_id=course.id, title="M1", position=1)
    db.add(module)
    await db.flush()
    item = ModuleItem(id=uuid.uuid4(), module_id=module.id, position=1, kind="video", content={})
    db.add(item)
    await db.flush()
    return item


@pytest.fixture
def fake_r2(monkeypatch):
    """In-memory mock of storage_r2 multipart/object primitives so tests run
    completely offline without Cloudflare credentials."""
    state = {
        "multipart": {},  # upload_id -> {bucket, key, content_type}
        "completed": [],
        "aborted": [],
        "objects": {},  # (bucket, key) -> {size, content_type}
    }

    async def presign_put_object(bucket, path, content_type, expires_in=7200, r2_bucket=None):
        state["objects"][(bucket, path)] = {"size": 1024, "content_type": content_type}
        return f"https://r2.test/put/{bucket}/{path}"

    async def create_multipart_upload(bucket, path, content_type, r2_bucket=None):
        uid = f"mpu-{uuid.uuid4().hex[:8]}"
        state["multipart"][uid] = {"bucket": bucket, "key": path, "content_type": content_type}
        return uid

    async def presign_upload_part(bucket, path, upload_id, part_number, expires_in=7200, r2_bucket=None):
        return f"https://r2.test/part/{upload_id}/{part_number}"

    async def complete_multipart_upload(bucket, path, upload_id, parts, r2_bucket=None):
        assert upload_id in state["multipart"]
        state["completed"].append({"bucket": bucket, "path": path, "upload_id": upload_id, "parts": parts})
        state["objects"][(bucket, path)] = {"size": 40 * 1024 * 1024, "content_type": "video/quicktime"}

    async def abort_multipart_upload(bucket, path, upload_id, r2_bucket=None):
        state["aborted"].append({"bucket": bucket, "path": path, "upload_id": upload_id})

    async def head_object(bucket, path, r2_bucket=None):
        obj = state["objects"].get((bucket, path))
        if obj is None:
            raise FileNotFoundError(f"{bucket}/{path}")
        return {"size": obj["size"], "content_type": obj["content_type"], "etag": '"etag-final"'}

    async def delete_file(bucket, path, r2_bucket=None):
        state["objects"].pop((bucket, path), None)

    monkeypatch.setattr(storage_r2, "presign_put_object", presign_put_object)
    monkeypatch.setattr(storage_r2, "create_multipart_upload", create_multipart_upload)
    monkeypatch.setattr(storage_r2, "presign_upload_part", presign_upload_part)
    monkeypatch.setattr(storage_r2, "complete_multipart_upload", complete_multipart_upload)
    monkeypatch.setattr(storage_r2, "abort_multipart_upload", abort_multipart_upload)
    monkeypatch.setattr(storage_r2, "head_object", head_object)
    monkeypatch.setattr(storage_r2, "delete_file", delete_file)
    return state


@pytest.mark.asyncio
async def test_direct_upload_init_single_vs_multipart_and_limits(db, client, fake_r2):
    ops = await _user(db, roles=["operations"])
    student = await _user(db, roles=["student"])
    item = await _course_video_item(db, author=ops)
    await db.commit()

    # Student denied
    denied = await client.post(
        "/videos/uploads/init",
        headers=_headers(student),
        json={"owner_type": "module_item", "owner_id": str(item.id), "filename": "clip.mov", "size_bytes": 1000},
    )
    assert denied.status_code == http_status.HTTP_403_FORBIDDEN

    # Oversized > 4GB rejected
    too_big = await client.post(
        "/videos/uploads/init",
        headers=_headers(ops),
        json={
            "owner_type": "module_item",
            "owner_id": str(item.id),
            "filename": "huge.mov",
            "size_bytes": 4 * 1024 * 1024 * 1024 + 1,
        },
    )
    assert too_big.status_code == http_status.HTTP_413_REQUEST_ENTITY_TOO_LARGE

    # Small file -> single-shot PUT
    small = await client.post(
        "/videos/uploads/init",
        headers=_headers(ops),
        json={"owner_type": "module_item", "owner_id": str(item.id), "filename": "short.mov", "size_bytes": 5 * 1024 * 1024},
    )
    assert small.status_code == 200
    sbody = small.json()
    assert sbody["mode"] == "single"
    assert sbody["total_parts"] == 1
    assert sbody["content_type"] == "video/quicktime"
    assert len(sbody["parts"]) == 1

    # Large file (40 MB) -> multipart (3 parts at 16 MB each)
    large = await client.post(
        "/videos/uploads/init",
        headers=_headers(ops),
        json={"owner_type": "module_item", "owner_id": str(item.id), "filename": "edited.MOV", "size_bytes": 40 * 1024 * 1024},
    )
    assert large.status_code == 200
    lbody = large.json()
    assert lbody["mode"] == "multipart"
    assert lbody["total_parts"] == 3
    assert [p["part_number"] for p in lbody["parts"]] == [1, 2, 3]

    # Refresh part URLs works for same user, denied for different user
    refreshed = await client.post(
        "/videos/uploads/part-urls",
        headers=_headers(ops),
        json={"upload_token": lbody["upload_token"], "part_numbers": [2]},
    )
    assert refreshed.status_code == 200
    assert refreshed.json()["parts"][0]["part_number"] == 2

    other_user = await client.post(
        "/videos/uploads/part-urls",
        headers=_headers(student),
        json={"upload_token": lbody["upload_token"], "part_numbers": [2]},
    )
    assert other_user.status_code == http_status.HTTP_403_FORBIDDEN


@pytest.mark.asyncio
async def test_direct_upload_multipart_complete_replaces_and_abort_preserves_live(db, client, fake_r2):
    ops = await _user(db, roles=["operations"])
    item = await _course_video_item(db, author=ops)

    # Seed an existing live video
    old_video = Video(
        id=uuid.uuid4(),
        owner_type="module_item",
        owner_id=item.id,
        provider="upload",
        upload_mode="hls_encrypted",
        storage_backend="r2",
        source_bucket=SOURCE_BUCKET,
        source_path=f"{item.id}/source.mp4",
        playlist_path=f"{item.id}/playlist.m3u8",
        key_path=f"{item.id}/key.bin",
        status="ready",
        duration_seconds=99,
    )
    db.add(old_video)
    await db.commit()
    await storage.upload_to_path(HLS_BUCKET, old_video.playlist_path, b"#EXTM3U\n", "application/vnd.apple.mpegurl", backend="r2")

    # Start a replacement upload, then ABORT it -> live video must stay untouched!
    init_abort = await client.post(
        "/videos/uploads/init",
        headers=_headers(ops),
        json={"owner_type": "module_item", "owner_id": str(item.id), "filename": "cancel.mov", "size_bytes": 40 * 1024 * 1024},
    )
    assert init_abort.status_code == 200
    abort_resp = await client.post(
        "/videos/uploads/abort",
        headers=_headers(ops),
        json={"upload_token": init_abort.json()["upload_token"]},
    )
    assert abort_resp.status_code == 200
    assert len(fake_r2["aborted"]) == 1

    await db.refresh(old_video)
    assert old_video.status == "ready"
    assert old_video.playlist_path == f"{item.id}/playlist.m3u8"

    # Now perform a real replacement upload and COMPLETE it
    init_ok = await client.post(
        "/videos/uploads/init",
        headers=_headers(ops),
        json={"owner_type": "module_item", "owner_id": str(item.id), "filename": "final.mov", "size_bytes": 40 * 1024 * 1024},
    )
    token = init_ok.json()["upload_token"]
    complete = await client.post(
        "/videos/uploads/complete",
        headers=_headers(ops),
        json={
            "upload_token": token,
            "parts": [
                {"part_number": 1, "etag": '"e1"'},
                {"part_number": 2, "etag": '"e2"'},
                {"part_number": 3, "etag": '"e3"'},
            ],
        },
    )
    assert complete.status_code == http_status.HTTP_202_ACCEPTED
    cbody = complete.json()
    assert cbody["transcode_status"] == "pending"
    assert cbody["owner_id"] == str(item.id)

    await db.refresh(old_video)
    assert old_video.status == "pending"
    assert old_video.source_storage_backend == "r2"
    assert old_video.source_path.endswith("/source.mov")
    assert old_video.playlist_path is None
    assert await storage.list_files(HLS_BUCKET, f"{item.id}/", backend="r2") == []


@pytest.mark.asyncio
async def test_direct_upload_library_training_and_guideline(db, client, fake_r2):
    fac = await _user(db, roles=["facilitator", "operations"])
    lib_mod = LibraryModule(id=uuid.uuid4(), name="Lib Mod")
    tr_mod = TrainingModule(id=uuid.uuid4(), title="Tr Mod")
    prog = LmsProgram(id=uuid.uuid4(), name="Prog")
    db.add_all([lib_mod, tr_mod, prog])
    await db.flush()

    tr_vid = TrainingVideo(id=uuid.uuid4(), module_id=tr_mod.id, title="Train 1", video_path="https://old.example/v")
    prog_item = LmsProgramItem(
        id=uuid.uuid4(),
        owner_type="program",
        owner_id=prog.id,
        position=1,
        item_type="manual",
        title="Step 1",
        guideline_kind="video",
    )
    db.add_all([tr_vid, prog_item])
    await db.commit()

    # 1. Library create-on-complete
    lib_init = await client.post(
        "/videos/uploads/init",
        headers=_headers(fac),
        json={
            "owner_type": "library_resource",
            "library_module_id": str(lib_mod.id),
            "filename": "workshop.mov",
            "size_bytes": 1024,
        },
    )
    assert lib_init.status_code == 200
    lib_done = await client.post(
        "/videos/uploads/complete",
        headers=_headers(fac),
        json={
            "upload_token": lib_init.json()["upload_token"],
            "library_meta": {"title": "Workshop Recording", "is_published": True},
        },
    )
    assert lib_done.status_code == http_status.HTTP_202_ACCEPTED
    res_id = uuid.UUID(lib_done.json()["owner_id"])
    res_row = await db.get(LibraryResource, res_id)
    assert res_row is not None
    assert res_row.title == "Workshop Recording"
    assert res_row.format == "MOV"
    assert res_row.file_url == f"video-service:{lib_done.json()['video_id']}"

    # 2. Training video upload clears legacy video_path
    tr_init = await client.post(
        "/videos/uploads/init",
        headers=_headers(fac),
        json={"owner_type": "training_video", "owner_id": str(tr_vid.id), "filename": "walkthrough.mp4", "size_bytes": 2048},
    )
    assert tr_init.status_code == 200
    tr_done = await client.post(
        "/videos/uploads/complete",
        headers=_headers(fac),
        json={"upload_token": tr_init.json()["upload_token"]},
    )
    assert tr_done.status_code == http_status.HTTP_202_ACCEPTED
    await db.refresh(tr_vid)
    assert tr_vid.video_path is None

    # 3. Guideline video upload
    g_init = await client.post(
        "/videos/uploads/init",
        headers=_headers(fac),
        json={"owner_type": "program_item_guideline", "owner_id": str(prog_item.id), "filename": "guide.mov", "size_bytes": 2048},
    )
    assert g_init.status_code == 200
    g_done = await client.post(
        "/videos/uploads/complete",
        headers=_headers(fac),
        json={"upload_token": g_init.json()["upload_token"]},
    )
    assert g_done.status_code == http_status.HTTP_202_ACCEPTED
    g_vid = (await db.execute(
        select(Video).where(Video.owner_type == "program_item_guideline", Video.owner_id == prog_item.id)
    )).scalars().first()
    assert g_vid is not None
    assert g_vid.source_storage_backend == "r2"


@pytest.mark.asyncio
async def test_transcode_deletes_source_on_ready_and_keeps_source_on_failure(db):
    ops = await _user(db, roles=["operations"])
    item_ok = await _course_video_item(db, author=ops)
    item_fail = await _course_video_item(db, author=ops)

    v_ok = Video(
        id=uuid.uuid4(),
        owner_type="module_item",
        owner_id=item_ok.id,
        provider="upload",
        upload_mode="hls_encrypted",
        storage_backend="r2",
        source_bucket=SOURCE_BUCKET,
        source_path=f"uploads/{uuid.uuid4()}/source.mov",
        source_storage_backend="r2",
        status="pending",
    )
    v_fail = Video(
        id=uuid.uuid4(),
        owner_type="module_item",
        owner_id=item_fail.id,
        provider="upload",
        upload_mode="hls_encrypted",
        storage_backend="r2",
        source_bucket=SOURCE_BUCKET,
        source_path=f"uploads/{uuid.uuid4()}/source.mov",
        source_storage_backend="r2",
        status="pending",
    )
    db.add_all([v_ok, v_fail])
    await db.commit()

    await storage.upload_to_path(SOURCE_BUCKET, v_ok.source_path, b"raw-mov-bytes", "video/quicktime", backend="r2")
    await storage.upload_to_path(SOURCE_BUCKET, v_fail.source_path, b"raw-bad-mov", "video/quicktime", backend="r2")
    ok_src_path = v_ok.source_path
    fail_src_path = v_fail.source_path

    async def _fake_encoder(source_path):
        assert source_path.suffix == ".mov"
        assert source_path.read_bytes() == b"raw-mov-bytes"
        return EncodeResult(
            playlist=b'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\nsegment_000.ts\n#EXT-X-ENDLIST\n',
            segments={"segment_000.ts": b"encrypted-ts"},
            key=b"0" * 16,
            duration_seconds=120,
        )

    async def _bad_encoder(source_path):
        raise RuntimeError("corrupt mov")

    await run_encrypted_transcode(db, v_ok.id, encoder=_fake_encoder)
    await db.refresh(v_ok)
    assert v_ok.status == "ready"
    assert v_ok.duration_seconds == 120
    assert v_ok.source_bucket is None
    assert v_ok.source_path is None
    assert v_ok.source_storage_backend is None
    with pytest.raises(FileNotFoundError):
        await storage.download_file(SOURCE_BUCKET, ok_src_path, backend="r2")

    await run_encrypted_transcode(db, v_fail.id, encoder=_bad_encoder)
    await db.refresh(v_fail)
    assert v_fail.status == "failed"
    assert v_fail.source_path == fail_src_path
    assert await storage.download_file(SOURCE_BUCKET, fail_src_path, backend="r2") == b"raw-bad-mov"
