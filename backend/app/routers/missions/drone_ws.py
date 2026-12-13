"""Real-time WebSocket endpoint (`/ws/drone-matches/{match_id}`) for live Drone Soccer."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_ws_user
from app.db.session import get_db
from app.models.missions.drone import DroneSoccerMatch
from app.models.user import User
from app.routers.missions.drone_matches import (
    drone_match_channel,
    publish_drone_match_event,
    register_local_socket,
    unregister_local_socket,
    user_can_access_cohort_match,
)
from app.services.games.realtime import get_realtime_redis

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ws/drone-matches", tags=["drone-matches-realtime"])


async def _forward_redis(pubsub, websocket: WebSocket, *, self_user_id: str) -> None:
    async for message in pubsub.listen():
        if message["type"] != "message":
            continue
        raw = message["data"]
        try:
            parsed = json.loads(raw)
            if (
                isinstance(parsed, dict)
                and parsed.get("type") in ("pose", "presence")
                and isinstance(parsed.get("payload"), dict)
                and parsed["payload"].get("user_id") == self_user_id
            ):
                continue
        except Exception:
            pass
        await websocket.send_text(raw)


async def _read_client_frames(
    websocket: WebSocket,
    *,
    redis_client,
    match_id: str,
    user_id: str,
) -> None:
    while True:
        raw = await websocket.receive_text()
        try:
            data = json.loads(raw)
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        msg_type = str(data.get("type") or "")
        payload = data.get("payload")
        if msg_type in ("pose", "presence") and isinstance(payload, dict):
            enriched = {**payload, "user_id": user_id}
            await publish_drone_match_event(
                redis_client, match_id, msg_type, enriched, skip_ws=websocket
            )


@router.websocket("/{match_id}")
async def drone_match_socket(
    websocket: WebSocket,
    match_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User | None = Depends(get_ws_user),
):
    if user is None:
        await websocket.close(code=1008)
        return

    match = await db.get(DroneSoccerMatch, match_id)
    if match is None or not await user_can_access_cohort_match(db, cohort_id=match.cohort_id, user=user):
        await websocket.close(code=1008)
        return

    await websocket.accept()
    mid = str(match_id)
    register_local_socket(mid, websocket)

    redis_client = None
    pubsub = None
    try:
        candidate = get_realtime_redis()
        pubsub = candidate.pubsub()
        await pubsub.subscribe(drone_match_channel(mid))
        redis_client = candidate
    except RedisError:
        logger.warning("Drone matches WS: Redis unavailable, using local fanout for %s", mid)
        if pubsub is not None:
            try:
                await pubsub.close()
            except Exception:
                pass
        pubsub = None
        redis_client = None

    forward_task = (
        asyncio.create_task(_forward_redis(pubsub, websocket, self_user_id=str(user.id)))
        if pubsub is not None
        else None
    )
    read_task = asyncio.create_task(
        _read_client_frames(
            websocket,
            redis_client=redis_client,
            match_id=mid,
            user_id=str(user.id),
        )
    )
    tasks = [t for t in (forward_task, read_task) if t is not None]
    try:
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        for task in done:
            exc = task.exception()
            if exc is not None and not isinstance(exc, WebSocketDisconnect):
                raise exc
    except WebSocketDisconnect:
        pass
    finally:
        unregister_local_socket(mid, websocket)
        await publish_drone_match_event(
            redis_client, mid, "peer_left", {"user_id": str(user.id)}, skip_ws=websocket
        )
        for task in tasks:
            if not task.done():
                task.cancel()
        if pubsub is not None:
            try:
                await pubsub.unsubscribe(drone_match_channel(mid))
                await pubsub.close()
            except Exception:
                pass
        if redis_client is not None:
            try:
                await redis_client.aclose()
            except Exception:
                pass
