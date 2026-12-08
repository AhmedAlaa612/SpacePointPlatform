"""Shared server-side pagination primitives for list endpoints."""

from __future__ import annotations

import math
from typing import Generic, TypeVar

from pydantic import BaseModel

T = TypeVar("T")

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


class PaginatedResponse(BaseModel, Generic[T]):
    """Standard paginated envelope returned by `/paged` list endpoints."""

    items: list[T]
    total: int
    page: int
    page_size: int
    total_pages: int


def clamp_pagination(
    page: int = 1,
    page_size: int = DEFAULT_PAGE_SIZE,
    *,
    max_page_size: int = MAX_PAGE_SIZE,
) -> tuple[int, int, int]:
    """Return `(safe_page, safe_page_size, offset)` with strict bounds."""
    safe_page = max(1, int(page or 1))
    safe_size = max(1, min(int(page_size or DEFAULT_PAGE_SIZE), max_page_size))
    offset = (safe_page - 1) * safe_size
    return safe_page, safe_size, offset


def total_pages_for(total: int, page_size: int) -> int:
    if total <= 0 or page_size <= 0:
        return 1
    return max(1, math.ceil(total / page_size))


def build_page(
    items: list[T],
    *,
    total: int,
    page: int,
    page_size: int,
) -> dict:
    """Build a standard paginated payload matching `PaginatedResponse[T]`."""
    safe_page = max(1, int(page or 1))
    safe_size = max(1, int(page_size or DEFAULT_PAGE_SIZE))
    safe_total = max(0, int(total or 0))
    return {
        "items": items,
        "total": safe_total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages_for(safe_total, safe_size),
    }


def slice_page(
    rows: list[T],
    *,
    page: int = 1,
    page_size: int = DEFAULT_PAGE_SIZE,
    max_page_size: int = MAX_PAGE_SIZE,
) -> dict:
    """Slice an already-filtered list into a standard paginated payload."""
    safe_page, safe_size, offset = clamp_pagination(
        page, page_size, max_page_size=max_page_size
    )
    total = len(rows)
    return build_page(
        rows[offset : offset + safe_size],
        total=total,
        page=safe_page,
        page_size=safe_size,
    )
