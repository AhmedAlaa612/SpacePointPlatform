"""Nebula Studio M3 WebSocket endpoint (`/ws/nebula/polls/{join_code}`).

Public audience voting streams subscribe to Redis pub/sub channel
`nebula:poll:{join_code}`. Follows the exact dual-task forward/drain pattern
used by `app/routers/games/realtime.py`.
"""

import asyncio
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from redis.exceptions import RedisError

from app.services.games.realtime import get_realtime_redis
from app.services.nebula_polls import poll_channel

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ws/nebula", tags=["nebula-realtime"])


async def _forward_redis_to_ws(pubsub, websocket: WebSocket) -> None:
    async for message in pubsub.listen():
        if message["type"] != "message":
            continue
        await websocket.send_text(message["data"])


async def _drain_client_messages(websocket: WebSocket) -> None:
    while True:
        await websocket.receive_text()


@router.websocket("/polls/{join_code}")
async def nebula_poll_socket(websocket: WebSocket, join_code: str):
    redis_client = get_realtime_redis()
    pubsub = redis_client.pubsub()
    try:
        await pubsub.subscribe(poll_channel(join_code))
    except RedisError:
        logger.warning("Nebula polls: Redis unreachable for %s", join_code, exc_info=True)
        await websocket.close(code=1011)
        await redis_client.aclose()
        return

    await websocket.accept()
    forward_task = asyncio.create_task(_forward_redis_to_ws(pubsub, websocket))
    drain_task = asyncio.create_task(_drain_client_messages(websocket))
    try:
        await asyncio.wait([forward_task, drain_task], return_when=asyncio.FIRST_COMPLETED)
    except WebSocketDisconnect:
        pass
    finally:
        forward_task.cancel()
        drain_task.cancel()
        try:
            await pubsub.unsubscribe()
            await pubsub.aclose()
            await redis_client.aclose()
        except Exception:
            pass
