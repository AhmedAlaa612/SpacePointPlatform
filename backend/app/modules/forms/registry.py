"""Authoritative block type registry for the Forms & Survey module.

Mirrors ``frontend/src/features/forms/schema/registry.ts`` so both sides agree
on valid block types, categories, and Classic/Focused presentation compatibility.
"""

from __future__ import annotations

from typing import Any

BLOCKS_REGISTRY: dict[str, dict[str, Any]] = {
    # --- Inputs ---
    "short_text": {
        "type": "short_text",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {"max_length": 255},
    },
    "long_text": {
        "type": "long_text",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {"rows": 4, "max_length": 4000},
    },
    "email": {
        "type": "email",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {},
    },
    "phone": {
        "type": "phone",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {},
    },
    "number": {
        "type": "number",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {"step": 1},
    },
    "url": {
        "type": "url",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {},
    },
    "date": {
        "type": "date",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {"include_time": False},
    },
    "rating": {
        "type": "rating",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {"max_stars": 5},
    },
    "scale": {
        "type": "scale",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {"min": 1, "max": 10},
    },
    "toggle": {
        "type": "toggle",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {},
    },
    "hidden": {
        "type": "hidden",
        "category": "input",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {},
    },
    # --- Choices ---
    "dropdown": {
        "type": "dropdown",
        "category": "choice",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": True,
        "default_config": {"searchable": True},
    },
    "single_choice": {
        "type": "single_choice",
        "category": "choice",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": True,
        "default_config": {"layout": "stack"},
    },
    "multi_select": {
        "type": "multi_select",
        "category": "choice",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": True,
        "default_config": {"min_selected": 0, "max_selected": None},
    },
    "picture_choice": {
        "type": "picture_choice",
        "category": "choice",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": True,
        "default_config": {"multiple": False, "columns": 2},
    },
    # --- Capture ---
    "file_upload": {
        "type": "file_upload",
        "category": "capture",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {
            "max_size_mb": 10,
            "allowed_extensions": ["pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "csv", "txt"],
            "multiple": False,
        },
    },
    "signature": {
        "type": "signature",
        "category": "capture",
        "available_in": ["classic", "focused"],
        "is_input": True,
        "has_options": False,
        "default_config": {},
    },
    "payment": {
        "type": "payment",
        "category": "capture",
        "available_in": ["classic", "focused"],
        "is_input": False,
        "has_options": False,
        "default_config": {},
    },
    # --- Media ---
    "image": {
        "type": "image",
        "category": "media",
        "available_in": ["classic", "focused"],
        "is_input": False,
        "has_options": False,
        "default_config": {"url": "", "alt": "", "caption": ""},
    },
    "video": {
        "type": "video",
        "category": "media",
        "available_in": ["classic", "focused"],
        "is_input": False,
        "has_options": False,
        "default_config": {"url": ""},
    },
    "pdf": {
        "type": "pdf",
        "category": "media",
        "available_in": ["classic", "focused"],
        "is_input": False,
        "has_options": False,
        "default_config": {"url": "", "title": "", "embed_preview": True, "allow_download": False},
    },
    # --- Layout ---
    "heading_text": {
        "type": "heading_text",
        "category": "layout",
        "available_in": ["classic", "focused"],
        "is_input": False,
        "has_options": False,
        "default_config": {"level": "h2"},
    },
    "divider": {
        "type": "divider",
        "category": "layout",
        "available_in": ["classic"],
        "is_input": False,
        "has_options": False,
        "default_config": {},
    },
    "page_break": {
        "type": "page_break",
        "category": "layout",
        "available_in": ["classic"],
        "is_input": False,
        "has_options": False,
        "default_config": {"next_label": {"en": "Continue", "ar": "متابعة"}},
    },
}

VALID_BLOCK_TYPES: frozenset[str] = frozenset(BLOCKS_REGISTRY.keys())
INPUT_BLOCK_TYPES: frozenset[str] = frozenset(
    k for k, v in BLOCKS_REGISTRY.items() if v["is_input"]
)
OPTION_BLOCK_TYPES: frozenset[str] = frozenset(
    k for k, v in BLOCKS_REGISTRY.items() if v["has_options"]
)


def list_block_registry() -> list[dict[str, Any]]:
    return list(BLOCKS_REGISTRY.values())
