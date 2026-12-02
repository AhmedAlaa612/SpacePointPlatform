"""ARQ background task for bulk admin email announcements."""

from __future__ import annotations

import logging
import uuid
from typing import Any

from app.db.session import AsyncSessionLocal
from app.services.announcements import process_announcement_dispatch

logger = logging.getLogger("workers.announcements")


async def send_announcement_job(
    ctx: dict[str, Any] | None,
    announcement_id: str,
) -> dict[str, Any]:
    """ARQ task that sends pending announcement recipients in resumable batches."""
    try:
        aid = uuid.UUID(str(announcement_id))
    except (ValueError, TypeError):
        logger.error("Invalid announcement_id passed to send_announcement_job: %r", announcement_id)
        return {"announcement_id": str(announcement_id), "status": "invalid_id", "sent": 0, "failed": 0}

    try:
        async with AsyncSessionLocal() as db:
            return await process_announcement_dispatch(db, aid, commit_per_batch=True)
    except Exception as exc:
        logger.exception("Unhandled error in send_announcement_job for %s: %s", announcement_id, exc)
        return {"announcement_id": str(announcement_id), "status": "error", "error": str(exc)}
