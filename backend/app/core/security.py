from datetime import datetime, timedelta, timezone
from typing import Any

from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def _encode(subject: Any, roles: list[str], token_type: str, expires: timedelta) -> str:
    # `roles` carries the full array — the active role is a client-side concept only.
    payload = {
        "sub": str(subject),
        "roles": roles,
        "exp": datetime.now(timezone.utc) + expires,
        "type": token_type,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def create_access_token(subject: Any, roles: list[str], expires_delta: timedelta | None = None) -> str:
    return _encode(
        subject,
        roles,
        "access",
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )


def create_refresh_token(subject: Any, roles: list[str], expires_delta: timedelta | None = None) -> str:
    # The "type" claim keeps access tokens from being replayed as refresh tokens.
    return _encode(
        subject,
        roles,
        "refresh",
        expires_delta or timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )


def create_video_token(user_id: Any, video_id: Any, expires_delta: timedelta | None = None) -> str:
    """Short-lived token scoping one user to one `Video` row (originally LMS
    D2, generalized 2026-09 for the standardized video service — every
    feature that hosts a video reuses this, not just LMS). Never a static
    URL. Deliberately its own "type" so it can't be replayed as an
    access/refresh token, and carries no roles claim — it authorizes nothing
    beyond this one video; the caller's own feature-specific access check
    (enrollment, role, etc.) still runs per request, this token only proves
    "I was cleared a few minutes ago."

    The default must outlast the longest lecture *plus* any pause a student
    takes mid-way. It was 15 minutes, which silently broke every video longer
    than that: hls.js keeps fetching segments for the whole runtime, so the
    token aged out mid-playback, segments started 403-ing, and the student
    got a flat "playback failed" an hour into a course. Callers that want a
    tighter window still pass expires_delta."""
    payload = {
        "sub": str(user_id),
        "video_id": str(video_id),
        "exp": datetime.now(timezone.utc) + (expires_delta or timedelta(hours=4)),
        "type": "video",
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_video_token(token: str) -> tuple[str, str]:
    """Returns (user_id, video_id) as strings. Raises JWTError if invalid,
    expired, or not actually a video token."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("type") != "video":
        raise JWTError("Not a video token")
    return payload["sub"], payload["video_id"]


def create_video_upload_token(
    user_id: Any,
    claims: dict[str, Any],
    expires_delta: timedelta | None = None,
) -> str:
    """Short-lived signed session token binding a browser's direct-to-R2
    upload (key, upload_id, owner_type, owner_id, size) to the authenticated
    user who initiated it, so /part-urls, /complete, and /abort cannot be
    tampered with or pointed at another object/owner."""
    payload: dict[str, Any] = {
        **claims,
        "sub": str(user_id),
        "exp": datetime.now(timezone.utc) + (expires_delta or timedelta(hours=4)),
        "type": "video_upload",
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_video_upload_token(token: str) -> dict[str, Any]:
    """Validates and returns a direct-to-R2 video upload session payload."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("type") != "video_upload":
        raise JWTError("Not a video upload token")
    if not payload.get("sub") or not payload.get("key") or not payload.get("owner_type"):
        raise JWTError("Malformed video upload token")
    return payload


def create_book_token(
    user_id: Any,
    book_id: Any,
    version: int,
    can_teacher: bool,
    expires_delta: timedelta | None = None,
    edition_id: Any | None = None,
    allowed_chapters: list[str] | None = None,
) -> str:
    """Short-lived token scoping one user to one LmsBook bundle version (and optional chapter slice)."""
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "book_id": str(book_id),
        "version": int(version),
        "can_teacher": bool(can_teacher),
        "exp": datetime.now(timezone.utc) + (expires_delta or timedelta(hours=6)),
        "type": "book_reader",
    }
    if edition_id is not None:
        payload["edition_id"] = str(edition_id)
    if allowed_chapters is not None:
        payload["allowed_chapters"] = [str(c) for c in allowed_chapters]
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_book_token(token: str) -> dict[str, Any]:
    """Validates and decodes a book reader bundle token."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("type") != "book_reader":
        raise JWTError("Not a book reader token")
    if "sub" not in payload or "book_id" not in payload or "version" not in payload:
        raise JWTError("Malformed book reader token")
    return payload


def create_password_set_token(user_id: Any, expires_delta: timedelta | None = None) -> str:
    """LM1-7 / §8 Q5: the "invite sent" email link for ops-created LMS
    accounts (must_change_password=True). Defaults to 24h — long enough for
    someone to open an email later the same day without leaving a permanent
    credential lying around in an inbox. Senders whose audience reads mail
    less promptly pass a longer `expires_delta` (students get 7 days, interns get 3
    days); whatever they pick has to match what their email copy claims."""
    payload = {
        "sub": str(user_id),
        "exp": datetime.now(timezone.utc) + (expires_delta or timedelta(hours=24)),
        "type": "password_set",
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_password_set_token(token: str) -> str:
    """Returns the user_id. Raises JWTError if invalid, expired, or not
    actually a password-set token."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    if payload.get("type") != "password_set":
        raise JWTError("Not a password-set token")
    return payload["sub"]
