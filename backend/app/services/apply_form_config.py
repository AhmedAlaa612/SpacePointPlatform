"""Configurable application form fields, source rules, conditions, and answer snapshots.

Provides per-role standard field visibility/requiredness stored in PortalSetting
(under ``apply_field_config_{role}``), per-source custom question rules
(``hidden | optional | required``), conditional visibility (including
``applicant_age``), validation & question-label snapshotting on submission, and
helper functions to resolve stored answers for admin review.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import date
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.apply_config import (
    APPLY_TEMPLATES_BUCKET,
    APPLY_UPLOADS_BUCKET,
    CONDITION_BUILT_IN_SOURCES,
    CONFIGURABLE_APPLY_ROLES,
    DEFAULT_FILE_UPLOAD_CONFIG,
    QUESTION_OPERATORS_BY_TYPE,
    QUESTION_TYPE_META,
    RESERVED_ANSWER_KEYS,
    ROLE_SOURCES,
    SIGNUP_ONLY_ROLES,
    SOURCE_RULE_STATES,
)
from app.models.application_question import ApplicationQuestion
from app.services.countries import resolve_country_code
from app.services import storage
from app.services.settings import get_portal_setting, set_portal_setting


def _f(
    key: str,
    label: str,
    *,
    enabled: bool = True,
    required: bool = False,
    locked: bool = False,
    section: str = "Profile",
) -> dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "enabled": enabled,
        "required": required,
        "locked": locked,
        "section": section,
    }


def _public_core_fields(*, invite_required: bool = False) -> list[dict[str, Any]]:
    return [
        _f("full_name", "Full Name", required=True, locked=True, section="Account"),
        _f("email", "Email Address", required=True, locked=True, section="Account"),
        _f("password", "Password", required=True, locked=True, section="Account"),
        _f("phone", "Phone Number", required=False, section="Contact"),
        _f("birthdate", "Date of Birth", required=False, section="Profile"),
        _f("country", "Country", required=True, section="Location"),
        _f("city", "City", required=True, section="Location"),
        _f("invite_code", "Invite / Referral Code", required=invite_required, section="Referral"),
        _f("cv", "CV / Resume Upload", required=True, section="Documents"),
    ]


DEFAULT_ROLE_FIELDS: dict[str, list[dict[str, Any]]] = {
    "ambassador": _public_core_fields(invite_required=False),
    "teacher": _public_core_fields(invite_required=True),
    "facilitator": _public_core_fields(invite_required=False),
    "bd_partner": _public_core_fields(invite_required=False)
    + [
        _f("nationality", "Nationality", required=False, section="Profile"),
    ],
    "intern": _public_core_fields(invite_required=False)
    + [
        _f("nationality", "Nationality", required=True, section="Profile"),
        _f("university", "School / University", required=False, section="Academic"),
        _f("major", "Major / Field of Study", required=False, section="Academic"),
        _f("university_id_number", "Student / University ID Number", required=False, section="Internship"),
        _f("preferred_city_id", "Preferred Training City", required=False, section="Internship"),
        _f("requested_start_date", "Preferred Start Date", required=False, section="Internship"),
        _f("requested_duration_weeks", "Requested Duration (Weeks)", required=False, section="Internship"),
    ],
    "instructor": [
        _f("full_name", "Full Name", required=True, locked=True, section="Account"),
        _f("email", "Email Address", required=True, locked=True, section="Account"),
        _f("password", "Password", required=True, locked=True, section="Account"),
        _f("phone", "Phone Number", required=True, section="Contact"),
        _f("birthdate", "Date of Birth", required=True, section="Profile"),
        _f("nationality", "Nationality", required=True, section="Profile"),
        _f("work_status", "Work Status", required=True, section="Profile"),
        _f("fluent_languages", "Fluent Languages", required=True, section="Profile"),
        _f("graduated_university", "Graduated From University", required=True, section="Academic"),
        _f("university", "Other / Unlisted University", required=False, section="Academic"),
        _f("highest_degree", "Highest Degree", required=True, section="Academic"),
        _f("country", "Country of Residence", required=True, section="Location"),
        _f("city_of_residence_id", "City of Residence", required=True, section="Location"),
        _f("deliver_city_ids", "Delivery Cities", required=True, section="Teaching"),
        _f("background_areas", "Background Areas", required=True, section="Teaching"),
        _f("has_own_transportation", "Has Own Transportation", required=False, section="Logistics"),
        _f("invite_code", "Invite / Referral Code", required=False, section="Referral"),
        _f("cv", "CV / Resume Upload", required=False, section="Documents"),
    ],
    "organization": [
        _f("org_name_latin", "Organization Name (English)", required=True, locked=True, section="Organization"),
        _f("org_name_arabic", "Organization Name (Arabic)", required=False, section="Organization"),
        _f("org_type", "Organization Type", required=True, section="Organization"),
        _f("country", "Country", required=True, section="Location"),
        _f("city", "City", required=False, section="Location"),
        _f("full_name", "Contact Person Name", required=True, locked=True, section="Contact"),
        _f("email", "Work Email", required=True, locked=True, section="Account"),
        _f("phone", "Phone Number", required=True, section="Contact"),
        _f("password", "Password", required=True, locked=True, section="Account"),
    ],
    "student": [
        _f("full_name", "Full Name", required=True, locked=True, section="Account"),
        _f("email", "Email", required=True, locked=True, section="Account"),
        _f("password", "Password", required=True, locked=True, section="Account"),
        _f("phone", "Phone Number", required=True, section="Contact"),
        _f("nationality", "Nationality", required=True, section="Profile"),
        _f("date_of_birth", "Date of Birth", required=False, section="Profile"),
        _f("country", "Country", required=False, section="Location"),
        _f("city", "City", required=False, section="Location"),
        _f("invite_code", "Invite / Referral Code", required=False, section="Referral"),
        _f("parent_info", "Parent / Guardian Details", required=False, section="Guardian"),
    ],
}


def _config_key(role: str) -> str:
    return f"apply_field_config_{role}"


def _custom_answers_key(user_id: uuid.UUID | str) -> str:
    return f"applicant_custom_answers_{user_id}"


def _validate_role(role: str) -> None:
    if role not in CONFIGURABLE_APPLY_ROLES:
        raise HTTPException(status_code=404, detail=f"Unknown application role: {role}")


def valid_sources_for_role(role: str) -> list[dict[str, str]]:
    return ROLE_SOURCES.get(role, [{"key": "public", "label": "Public applicants"}])


def valid_source_keys_for_role(role: str) -> list[str]:
    return [s["key"] for s in valid_sources_for_role(role)]


def normalize_source_rules(
    raw_rules: dict[str, Any] | None,
    role: str,
    *,
    fallback_required: bool = True,
    is_hidden_legacy: bool = False,
) -> dict[str, str]:
    """Return a clean {source_key: hidden|optional|required} dict for every valid source of `role`."""
    sources = valid_source_keys_for_role(role)
    if raw_rules and isinstance(raw_rules, dict) and len(raw_rules) > 0:
        out: dict[str, str] = {}
        for src in sources:
            val = raw_rules.get(src)
            if val in SOURCE_RULE_STATES:
                out[src] = val
            else:
                out[src] = "required" if fallback_required else "optional"
        return out
    default_state = "hidden" if is_hidden_legacy else ("required" if fallback_required else "optional")
    return {src: default_state for src in sources}


def normalize_file_config(raw_config: dict[str, Any] | None) -> dict[str, Any]:
    cfg = dict(DEFAULT_FILE_UPLOAD_CONFIG)
    if isinstance(raw_config, dict):
        for key in (
            "accepted_extensions",
            "max_size_mb",
            "template_path",
            "template_filename",
            "template_content_type",
            "template_button_label",
            "upload_button_label",
        ):
            if key in raw_config and raw_config[key] is not None:
                cfg[key] = raw_config[key]
    # An explicitly empty list means "any format"; a missing/invalid value falls back to PDF only.
    if not isinstance(cfg.get("accepted_extensions"), list):
        cfg["accepted_extensions"] = list(DEFAULT_FILE_UPLOAD_CONFIG["accepted_extensions"])
    cfg["accepted_extensions"] = [
        (ext if str(ext).startswith(".") else f".{ext}").lower()
        for ext in cfg["accepted_extensions"]
        if str(ext).strip()
    ]
    try:
        cfg["max_size_mb"] = max(1, min(50, int(cfg.get("max_size_mb", 10))))
    except (ValueError, TypeError):
        cfg["max_size_mb"] = 10
    cfg["template_button_label"] = str(cfg.get("template_button_label") or "Download template").strip() or "Download template"
    cfg["upload_button_label"] = str(cfg.get("upload_button_label") or "Upload file").strip() or "Upload file"
    return cfg


# Built-in fields that make no sense as condition sources.
_NON_CONDITION_FIELD_KEYS = {"password", "cv", "full_name", "email", "parent_info"}


def derive_field_rules(base: dict[str, Any], override: dict[str, Any] | None, role: str) -> dict[str, str]:
    """Per-source hidden/optional/required for a built-in field (legacy enabled/required as fallback)."""
    sources = valid_source_keys_for_role(role)
    if base["locked"]:
        return {s: "required" for s in sources}
    raw = override.get("source_rules") if isinstance(override, dict) else None
    if isinstance(raw, dict) and raw:
        return {s: (raw[s] if raw.get(s) in SOURCE_RULE_STATES else "optional") for s in sources}
    enabled = bool(override.get("enabled", base["enabled"])) if override else base["enabled"]
    required = bool(override.get("required", base["required"])) if override else base["required"]
    state = "hidden" if not enabled else ("required" if required else "optional")
    return {s: state for s in sources}


def clean_condition(cond: Any, self_key: str | None = None) -> dict[str, Any] | None:
    if not isinstance(cond, dict):
        return None
    rules: list[dict[str, Any]] = []
    for r in cond.get("rules") or []:
        if not isinstance(r, dict):
            continue
        src = r.get("source")
        if src not in {"applicant_age", "question", "field"}:
            continue
        if src == "field" and (not r.get("field_key") or r.get("field_key") == self_key):
            continue
        if src == "question" and not r.get("question_id"):
            continue
        rules.append(r)
    if not rules:
        return None
    return {"match": "any" if cond.get("match") == "any" else "all", "rules": rules}


def compute_age_years(birthdate_val: date | str | None) -> int | None:
    if not birthdate_val:
        return None
    if isinstance(birthdate_val, str):
        try:
            birthdate_val = date.fromisoformat(birthdate_val[:10])
        except ValueError:
            return None
    today = date.today()
    return today.year - birthdate_val.year - ((today.month, today.day) < (birthdate_val.month, birthdate_val.day))


async def _read_role_config_blob(db: AsyncSession, role: str) -> dict[str, Any]:
    raw = await get_portal_setting(db, _config_key(role), default="")
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except (ValueError, TypeError):
        return {}


async def get_hidden_question_ids(db: AsyncSession, role: str) -> set[str]:
    parsed = await _read_role_config_blob(db, role)
    return {str(x) for x in (parsed.get("hidden_question_ids") or []) if x}


async def set_question_visibility(db: AsyncSession, role: str, qid: str, enabled: bool) -> None:
    _validate_role(role)
    parsed = await _read_role_config_blob(db, role)
    hidden_ids = {str(x) for x in (parsed.get("hidden_question_ids") or []) if x}
    if enabled:
        hidden_ids.discard(str(qid))
    else:
        hidden_ids.add(str(qid))
    payload = json.dumps({
        "has_custom_override": bool(parsed.get("has_custom_override", False)),
        "fields": parsed.get("fields") or [],
        "hidden_question_ids": sorted(hidden_ids),
    })
    await set_portal_setting(db, _config_key(role), payload)


async def serialize_questions(
    questions: list[ApplicationQuestion],
    role: str,
    hidden_ids: set[str],
    *,
    source: str | None = None,
) -> list[dict[str, Any]]:
    """Serialize questions with source_rules, config, condition, and resolved template URLs."""
    # Batch-resolve any template URLs concurrently (zero N+1 / sequential await)
    template_paths: list[tuple[int, str]] = []
    for idx, q in enumerate(questions):
        if q.question_type == "file_upload":
            t_path = (q.config or {}).get("template_path")
            if t_path:
                template_paths.append((idx, str(t_path)))

    template_urls: dict[int, str | None] = {}
    if template_paths:
        urls = await asyncio.gather(
            *(storage.resolve_url(APPLY_TEMPLATES_BUCKET, path) for _, path in template_paths),
            return_exceptions=True,
        )
        for (idx, _), url in zip(template_paths, urls):
            template_urls[idx] = url if isinstance(url, str) else None

    items: list[dict[str, Any]] = []
    for idx, q in enumerate(questions):
        qid = str(q.id)
        rules = normalize_source_rules(
            q.source_rules,
            role,
            fallback_required=bool(q.required),
            is_hidden_legacy=qid in hidden_ids,
        )
        if source is not None and rules.get(source) == "hidden":
            continue

        effective_required = (
            rules.get(source) == "required"
            if source is not None
            else any(v == "required" for v in rules.values())
        )
        effective_enabled = (
            rules.get(source, "optional") != "hidden"
            if source is not None
            else any(v != "hidden" for v in rules.values())
        )
        cfg = normalize_file_config(q.config) if q.question_type == "file_upload" else (q.config or {})
        if q.question_type == "file_upload":
            cfg["template_url"] = template_urls.get(idx)

        items.append({
            "id": qid,
            "question_text": q.question_text,
            "question_type": q.question_type,
            "required": effective_required,
            "enabled": effective_enabled,
            "order": q.sort_order,
            "options": q.options or [],
            "source_rules": rules,
            "config": cfg,
            "condition": q.condition,
        })
    return items


async def get_role_form_config(
    db: AsyncSession,
    role: str,
    *,
    source: str | None = None,
) -> dict[str, Any]:
    """Return merged standard-field config + active custom questions + backend metadata for a role."""
    _validate_role(role)
    if source is not None and source not in valid_source_keys_for_role(role):
        raise HTTPException(status_code=400, detail=f"Invalid applicant source '{source}' for role '{role}'")

    defaults = DEFAULT_ROLE_FIELDS[role]
    parsed = await _read_role_config_blob(db, role)
    saved_by_key: dict[str, dict[str, Any]] = {}
    has_custom_override = False
    if parsed:
        has_custom_override = bool(parsed.get("has_custom_override", True))
        for item in parsed.get("fields", []):
            if isinstance(item, dict) and item.get("key"):
                saved_by_key[item["key"]] = item
    hidden_ids = {str(x) for x in (parsed.get("hidden_question_ids") or []) if x}

    merged_fields: list[dict[str, Any]] = []
    for base in defaults:
        override = saved_by_key.get(base["key"])
        if base["locked"]:
            merged_fields.append({**base, "source_rules": derive_field_rules(base, None, role), "condition": None})
            continue
        rules = derive_field_rules(base, override, role)
        cond = clean_condition(override.get("condition"), base["key"]) if override else None
        if source is not None:
            state = rules.get(source, "optional")
            enabled = state != "hidden"
            required = state == "required"
        else:
            enabled = any(v != "hidden" for v in rules.values())
            required = any(v == "required" for v in rules.values())
        merged_fields.append({
            **base,
            "enabled": enabled,
            "required": required,
            "source_rules": rules,
            "condition": cond,
        })

    questions = (
        await db.execute(
            select(ApplicationQuestion)
            .where(ApplicationQuestion.audience == role, ApplicationQuestion.is_active.is_(True))
            .order_by(ApplicationQuestion.sort_order, ApplicationQuestion.created_at)
        )
    ).scalars().all()

    serialized_questions = await serialize_questions(questions, role, hidden_ids, source=source)

    return {
        "role": role,
        "source": source,
        "has_custom_override": has_custom_override,
        "fields": merged_fields,
        "questions": serialized_questions,
        "available_sources": valid_sources_for_role(role),
        "available_question_types": [
            t for t in QUESTION_TYPE_META
            if t["signup_allowed"] or role not in SIGNUP_ONLY_ROLES
        ],
        "condition_built_in_sources": CONDITION_BUILT_IN_SOURCES,
        "condition_field_sources": [
            {"key": f["key"], "label": f["label"]}
            for f in defaults
            if f["key"] not in _NON_CONDITION_FIELD_KEYS
        ],
        "field_operators": QUESTION_OPERATORS_BY_TYPE["text"],
        "question_operators_by_type": QUESTION_OPERATORS_BY_TYPE,
        "default_file_config": DEFAULT_FILE_UPLOAD_CONFIG,
    }


async def set_role_form_config(
    db: AsyncSession,
    role: str,
    fields: list[dict[str, Any]],
) -> dict[str, Any]:
    """Persist admin toggles for built-in fields of a role."""
    _validate_role(role)
    defaults = {item["key"]: item for item in DEFAULT_ROLE_FIELDS[role]}
    incoming_by_key = {item["key"]: item for item in fields if isinstance(item, dict) and item.get("key") in defaults}

    sanitized: list[dict[str, Any]] = []
    for base in DEFAULT_ROLE_FIELDS[role]:
        inc = incoming_by_key.get(base["key"])
        if base["locked"]:
            sanitized.append({"key": base["key"], "enabled": True, "required": True})
            continue
        rules = derive_field_rules(base, inc, role)
        sanitized.append({
            "key": base["key"],
            "enabled": any(v != "hidden" for v in rules.values()),
            "required": any(v == "required" for v in rules.values()),
            "source_rules": rules,
            "condition": clean_condition(inc.get("condition"), base["key"]) if inc else None,
        })

    existing = await _read_role_config_blob(db, role)
    hidden_ids = sorted({str(x) for x in (existing.get("hidden_question_ids") or []) if x})
    payload = json.dumps({
        "has_custom_override": True,
        "fields": sanitized,
        "hidden_question_ids": hidden_ids,
    })
    await set_portal_setting(db, _config_key(role), payload)
    await db.commit()
    return await get_role_form_config(db, role)


def is_value_present(val: Any) -> bool:
    if val is None:
        return False
    if isinstance(val, bool):
        return True
    if isinstance(val, str):
        return bool(val.strip())
    if isinstance(val, dict):
        return bool(val.get("path") or val.get("filename") or len(val) > 0)
    if isinstance(val, (list, tuple, set)):
        return len(val) > 0
    return True


def enforce_standard_field_requirements(
    config: dict[str, Any],
    values: dict[str, Any],
    *,
    applicant_age: int | None = None,
    answers: dict[str, Any] | None = None,
) -> None:
    """Validate required built-in fields when admin has customized role field settings.

    `config` must be resolved for the submitting source (get_role_form_config(..., source=...)).
    A field whose condition is not met is not enforced.
    """
    if not config.get("has_custom_override"):
        return
    missing: list[str] = []
    for field in config.get("fields", []):
        if field.get("locked") or not field.get("enabled") or not field.get("required"):
            continue
        key = field["key"]
        if key not in values:
            continue
        cond = field.get("condition")
        if cond and not evaluate_condition(
            cond, applicant_age=applicant_age, answers=answers or {}, field_values=values
        ):
            continue
        if not is_value_present(values[key]):
            missing.append(field["label"])
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Missing required field(s): {', '.join(missing)}",
        )


# ── Condition Evaluator & Dependency Guards ──────────────────────────────────

def _compare_numeric(actual: float, op: str, expected: Any) -> bool:
    try:
        target = float(expected)
    except (ValueError, TypeError):
        return False
    if op == "lt":
        return actual < target
    if op == "lte":
        return actual <= target
    if op == "gt":
        return actual > target
    if op == "gte":
        return actual >= target
    if op == "eq":
        return actual == target
    if op == "neq":
        return actual != target
    return False


def _evaluate_rule(
    rule: dict[str, Any],
    *,
    applicant_age: int | None,
    visible_answers: dict[str, Any],
    field_values: dict[str, Any] | None = None,
) -> bool:
    src = rule.get("source")
    op = str(rule.get("op") or "eq")
    expected = rule.get("value")

    if src == "applicant_age":
        if applicant_age is None:
            return False
        return _compare_numeric(float(applicant_age), op, expected)

    if src in ("question", "field"):
        if src == "question":
            ref_id = str(rule.get("question_id") or "")
            if not ref_id:
                return False
            actual = visible_answers.get(ref_id)
        else:
            field_key = str(rule.get("field_key") or "")
            if not field_key:
                return False
            actual = (field_values or {}).get(field_key)
        if op == "empty":
            return not is_value_present(actual)
        if op == "not_empty":
            return is_value_present(actual)

        if not is_value_present(actual):
            return False

        # Number comparison
        if op in {"lt", "lte", "gt", "gte"}:
            try:
                return _compare_numeric(float(actual), op, expected)
            except (ValueError, TypeError):
                return False

        # Multi-choice list or comma-separated string
        if op in {"includes", "not_includes"}:
            if isinstance(actual, list):
                items = [str(x).strip() for x in actual if str(x).strip()]
            else:
                items = [x.strip() for x in str(actual).split(",") if x.strip()]
            target_str = str(expected or "").strip()
            has = target_str in items
            return has if op == "includes" else not has

        actual_str = str(actual).strip()
        expected_str = str(expected or "").strip()
        if src == "field" and field_key == "country":
            actual_country = resolve_country_code(actual_str) or actual_str.casefold()
            expected_country = resolve_country_code(expected_str) or expected_str.casefold()
            if op == "eq":
                return actual_country == expected_country
            if op == "neq":
                return actual_country != expected_country
            if op == "contains" and actual_country == expected_country:
                return True
        if op == "eq":
            return actual_str == expected_str
        if op == "neq":
            return actual_str != expected_str
        if op == "contains":
            return expected_str.lower() in actual_str.lower()
        return False

    return False


def evaluate_condition(
    cond: dict[str, Any],
    *,
    applicant_age: int | None,
    answers: dict[str, Any],
    field_values: dict[str, Any] | None = None,
) -> bool:
    results = [
        _evaluate_rule(r, applicant_age=applicant_age, visible_answers=answers, field_values=field_values)
        for r in (cond.get("rules") or [])
        if isinstance(r, dict)
    ]
    if not results:
        return True
    return any(results) if cond.get("match") == "any" else all(results)


def evaluate_questions_for_source(
    questions: list[dict[str, Any]],
    *,
    source: str,
    applicant_age: int | None,
    raw_answers: dict[str, Any],
    field_values: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any], bool]:
    """Evaluate per-source visibility, conditions, and requiredness.

    Returns ``(visible_questions, pruned_answers, age_required)``.
    Hidden or condition-unmet questions are excluded and their answers pruned
    so a hidden question can never trigger a downstream dependent question.
    """
    by_id = {str(q["id"]): q for q in questions}
    memo_visible: dict[str, bool] = {}
    visiting: set[str] = set()
    age_required = False

    def is_visible(qid: str) -> bool:
        nonlocal age_required
        if qid in memo_visible:
            return memo_visible[qid]
        if qid in visiting:
            return False
        q = by_id.get(qid)
        if not q:
            return False
        visiting.add(qid)

        rules = q.get("source_rules") or {}
        rule_state = rules.get(source, "optional")
        if rule_state == "hidden":
            visiting.remove(qid)
            memo_visible[qid] = False
            return False

        cond = q.get("condition")
        if not isinstance(cond, dict) or not cond.get("rules"):
            visiting.remove(qid)
            memo_visible[qid] = True
            return True

        cond_rules = cond.get("rules") or []
        for r in cond_rules:
            if isinstance(r, dict) and r.get("source") == "applicant_age":
                age_required = True

        # Ensure parent questions are evaluated first so hidden answers are pruned
        parent_answers: dict[str, Any] = {}
        for r in cond_rules:
            if isinstance(r, dict) and r.get("source") == "question":
                ref_id = str(r.get("question_id") or "")
                if ref_id and is_visible(ref_id) and ref_id in raw_answers:
                    parent_answers[ref_id] = raw_answers[ref_id]

        results = [
            _evaluate_rule(
                r, applicant_age=applicant_age, visible_answers=parent_answers, field_values=field_values
            )
            for r in cond_rules
            if isinstance(r, dict)
        ]
        match_mode = cond.get("match", "all")
        passed = any(results) if match_mode == "any" else all(results)

        visiting.remove(qid)
        memo_visible[qid] = passed
        return passed

    visible_questions: list[dict[str, Any]] = []
    pruned_answers: dict[str, Any] = {}
    for q in questions:
        qid = str(q["id"])
        if not is_visible(qid):
            continue
        rules = q.get("source_rules") or {}
        rule_state = rules.get(source, "optional")
        q_copy = dict(q)
        q_copy["required"] = rule_state == "required"
        visible_questions.append(q_copy)
        if qid in raw_answers:
            pruned_answers[qid] = raw_answers[qid]

    return visible_questions, pruned_answers, age_required


def _extract_referenced_qids(condition: dict[str, Any] | None) -> set[str]:
    if not isinstance(condition, dict):
        return set()
    out: set[str] = set()
    for r in condition.get("rules") or []:
        if isinstance(r, dict) and r.get("source") == "question" and r.get("question_id"):
            out.add(str(r["question_id"]))
    return out


async def validate_condition_no_cycles(
    db: AsyncSession,
    audience: str,
    target_qid: str | None,
    condition: dict[str, Any] | None,
) -> None:
    """Reject self-references and dependency cycles on save."""
    if not isinstance(condition, dict) or not condition.get("rules"):
        return

    refs = _extract_referenced_qids(condition)
    if target_qid and target_qid in refs:
        raise HTTPException(status_code=400, detail="A question cannot depend on itself.")

    rows = (
        await db.execute(
            select(ApplicationQuestion).where(
                ApplicationQuestion.audience == audience,
                ApplicationQuestion.is_active.is_(True),
            )
        )
    ).scalars().all()

    graph: dict[str, set[str]] = {str(q.id): _extract_referenced_qids(q.condition) for q in rows}
    if target_qid:
        graph[target_qid] = refs

    # Verify all referenced question IDs exist in this audience
    for ref_id in refs:
        if ref_id not in graph:
            raise HTTPException(status_code=400, detail=f"Referenced condition question '{ref_id}' does not exist in this form.")

    if not target_qid:
        return

    # DFS from refs to see if target_qid is reachable (which would create a cycle)
    visited: set[str] = set()
    stack = list(refs)
    while stack:
        curr = stack.pop()
        if curr == target_qid:
            raise HTTPException(status_code=400, detail="Circular condition detected: this dependency would create a cycle.")
        if curr in visited:
            continue
        visited.add(curr)
        stack.extend(graph.get(curr, set()))


async def find_blocking_dependents(
    db: AsyncSession,
    audience: str,
    target_qid: str,
    *,
    hidden_sources: set[str] | None = None,
    removed_options: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Return active questions in `audience` whose conditions reference `target_qid`."""
    rows = (
        await db.execute(
            select(ApplicationQuestion).where(
                ApplicationQuestion.audience == audience,
                ApplicationQuestion.is_active.is_(True),
                ApplicationQuestion.id != uuid.UUID(target_qid),
            )
        )
    ).scalars().all()
    hidden_ids = await get_hidden_question_ids(db, audience)
    source_label_map = {s["key"]: s["label"] for s in valid_sources_for_role(audience)}

    blockers: list[dict[str, Any]] = []
    for dep in rows:
        cond = dep.condition
        if not isinstance(cond, dict) or not cond.get("rules"):
            continue
        matching_rules = [
            r for r in cond["rules"]
            if isinstance(r, dict) and r.get("source") == "question" and str(r.get("question_id")) == target_qid
        ]
        if not matching_rules:
            continue

        if removed_options is not None:
            # Only block if any rule specifically compares against one of the removed options
            option_hit = any(
                str(r.get("value") or "").strip() in removed_options
                and r.get("op") in {"eq", "neq", "includes", "not_includes"}
                for r in matching_rules
            )
            if not option_hit:
                continue

        dep_rules = normalize_source_rules(
            dep.source_rules,
            audience,
            fallback_required=bool(dep.required),
            is_hidden_legacy=str(dep.id) in hidden_ids,
        )
        active_sources = [k for k, v in dep_rules.items() if v != "hidden"]
        if hidden_sources is not None:
            relevant_sources = [k for k in active_sources if k in hidden_sources]
            if not relevant_sources:
                continue
        else:
            relevant_sources = active_sources

        blockers.append({
            "id": str(dep.id),
            "question_text": dep.question_text,
            "sources": relevant_sources,
            "source_labels": [source_label_map.get(s, s) for s in relevant_sources],
        })

    # Built-in fields whose conditions reference this question
    blob = await _read_role_config_blob(db, audience)
    base_by_key = {f["key"]: f for f in DEFAULT_ROLE_FIELDS.get(audience, [])}
    for item in blob.get("fields") or []:
        cond = item.get("condition") if isinstance(item, dict) else None
        base = base_by_key.get(item.get("key")) if isinstance(item, dict) else None
        if not base or not isinstance(cond, dict):
            continue
        hits = [
            r for r in cond.get("rules") or []
            if isinstance(r, dict) and r.get("source") == "question" and str(r.get("question_id")) == target_qid
        ]
        if not hits:
            continue
        if removed_options is not None and not any(
            str(r.get("value") or "").strip() in removed_options
            and r.get("op") in {"eq", "neq", "includes", "not_includes"}
            for r in hits
        ):
            continue
        f_rules = derive_field_rules(base, item, audience)
        active = [k for k, v in f_rules.items() if v != "hidden"]
        relevant = [k for k in active if hidden_sources is None or k in hidden_sources]
        if not relevant:
            continue
        blockers.append({
            "id": f"field:{base['key']}",
            "question_text": base["label"],
            "sources": relevant,
            "source_labels": [source_label_map.get(s, s) for s in relevant],
        })
    return blockers


async def strip_dependency_references(
    db: AsyncSession,
    audience: str,
    target_qid: str,
    *,
    removed_options: set[str] | None = None,
) -> int:
    """Remove condition rules referencing `target_qid` from dependents; null empty conditions."""
    rows = (
        await db.execute(
            select(ApplicationQuestion).where(
                ApplicationQuestion.audience == audience,
                ApplicationQuestion.is_active.is_(True),
            )
        )
    ).scalars().all()
    updated = 0
    for dep in rows:
        cond = dep.condition
        if not isinstance(cond, dict) or not cond.get("rules"):
            continue
        next_rules: list[dict[str, Any]] = []
        changed = False
        for r in cond["rules"]:
            if not isinstance(r, dict):
                continue
            is_target = r.get("source") == "question" and str(r.get("question_id")) == target_qid
            if is_target and removed_options is not None:
                is_target = (
                    str(r.get("value") or "").strip() in removed_options
                    and r.get("op") in {"eq", "neq", "includes", "not_includes"}
                )
            if is_target:
                changed = True
                continue
            next_rules.append(r)
        if changed:
            dep.condition = {"match": cond.get("match", "all"), "rules": next_rules} if next_rules else None
            updated += 1

    # Built-in field conditions referencing the same question
    blob = await _read_role_config_blob(db, audience)
    fields_changed = False
    for item in blob.get("fields") or []:
        cond = item.get("condition") if isinstance(item, dict) else None
        if not isinstance(cond, dict):
            continue
        kept: list[dict[str, Any]] = []
        for r in cond.get("rules") or []:
            is_target = isinstance(r, dict) and r.get("source") == "question" and str(r.get("question_id")) == target_qid
            if is_target and removed_options is not None:
                is_target = (
                    str(r.get("value") or "").strip() in removed_options
                    and r.get("op") in {"eq", "neq", "includes", "not_includes"}
                )
            if is_target:
                fields_changed = True
                continue
            kept.append(r)
        if len(kept) != len(cond.get("rules") or []):
            item["condition"] = {"match": cond.get("match", "all"), "rules": kept} if kept else None
    if fields_changed:
        await set_portal_setting(db, _config_key(audience), json.dumps(blob))
        updated += 1
    return updated


async def validate_and_snapshot_custom_questions(
    db: AsyncSession,
    role: str,
    raw_answers: dict[str, Any] | None,
    *,
    source: str = "public",
    applicant_age: int | None = None,
    field_values: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Validate active required custom questions for `(role, source, applicant_age)` and snapshot labels.

    Returns ``(clean_answers, snapshot_map)``.
    """
    _validate_role(role)
    if source not in valid_source_keys_for_role(role):
        source = valid_source_keys_for_role(role)[0]

    answers = dict(raw_answers) if isinstance(raw_answers, dict) else {}

    active_questions = (
        await db.execute(
            select(ApplicationQuestion)
            .where(ApplicationQuestion.audience == role, ApplicationQuestion.is_active.is_(True))
            .order_by(ApplicationQuestion.sort_order, ApplicationQuestion.created_at)
        )
    ).scalars().all()

    hidden_ids = await get_hidden_question_ids(db, role)
    serialized = await serialize_questions(active_questions, role, hidden_ids, source=source)

    visible_questions, pruned_question_answers, age_required = evaluate_questions_for_source(
        serialized,
        source=source,
        applicant_age=applicant_age,
        raw_answers={k: v for k, v in answers.items() if k not in RESERVED_ANSWER_KEYS},
        field_values=field_values,
    )

    if age_required and applicant_age is None:
        raise HTTPException(
            status_code=400,
            detail="Date of birth is required to determine eligibility for all form questions.",
        )

    missing: list[str] = []
    snapshots: dict[str, dict[str, Any]] = {}
    existing_snaps = answers.get("_question_snapshots")
    if isinstance(existing_snaps, dict):
        snapshots.update(existing_snaps)

    # Preserve non-question reserved keys; replace custom question keys with pruned answers
    clean_answers: dict[str, Any] = {k: v for k, v in answers.items() if k in RESERVED_ANSWER_KEYS}
    for q in visible_questions:
        qid = str(q["id"])
        val = pruned_question_answers.get(qid)
        if is_value_present(val):
            clean_answers[qid] = val
        if q["required"] and not is_value_present(val):
            missing.append(q["question_text"])
        if qid in pruned_question_answers or q["required"]:
            snapshots[qid] = {
                "question_text": q["question_text"],
                "question_type": q["question_type"],
                "options": q.get("options") or [],
                "required": q["required"],
                "source": source,
                "order": q.get("order", 0),
            }

    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Please answer all required question(s): {'; '.join(missing)}",
        )

    return clean_answers, snapshots


async def resolve_answers_with_questions(
    db: AsyncSession,
    raw_answers: dict[str, Any] | None,
    audience: str | None = None,
) -> list[dict[str, Any]]:
    """Resolve stored answers into human-readable question/answer pairs (with signed file URLs)."""
    if not isinstance(raw_answers, dict) or not raw_answers:
        return []

    candidate_answers: dict[str, Any] = {}
    snapshots: dict[str, dict[str, Any]] = {}
    if isinstance(raw_answers.get("_question_snapshots"), dict):
        snapshots.update(raw_answers["_question_snapshots"])
    if isinstance(raw_answers.get("answers"), dict):
        nested = raw_answers["answers"]
        if isinstance(nested.get("_question_snapshots"), dict):
            snapshots.update(nested["_question_snapshots"])
        for k, v in nested.items():
            if k not in RESERVED_ANSWER_KEYS:
                candidate_answers[k] = v

    for k, v in raw_answers.items():
        if k not in RESERVED_ANSWER_KEYS:
            candidate_answers[k] = v

    if not candidate_answers:
        return []

    uuid_keys: list[uuid.UUID] = []
    for k in candidate_answers:
        try:
            uuid_keys.append(uuid.UUID(str(k)))
        except ValueError:
            pass

    q_by_id: dict[str, ApplicationQuestion] = {}
    if uuid_keys:
        rows = (
            await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.id.in_(uuid_keys)))
        ).scalars().all()
        q_by_id = {str(q.id): q for q in rows}
    elif audience:
        rows = (
            await db.execute(select(ApplicationQuestion).where(ApplicationQuestion.audience == audience))
        ).scalars().all()
        q_by_id = {str(q.id): q for q in rows}

    resolved: list[dict[str, Any]] = []
    file_indices: list[tuple[int, str, str]] = []

    for raw_key, value in candidate_answers.items():
        key_str = str(raw_key)
        snap = snapshots.get(key_str) or {}
        q = q_by_id.get(key_str)
        is_uuid_key = False
        try:
            uuid.UUID(key_str)
            is_uuid_key = True
        except ValueError:
            pass

        if snap or q:
            label = snap.get("question_text") or (q.question_text if q else f"Removed Question ({key_str[:8]})")
            q_type = snap.get("question_type") or (q.question_type if q else "text")
            is_deleted = bool(q is None or not q.is_active) if is_uuid_key else False
            sort_order = snap.get("order", q.sort_order if q else 9999)
            is_legacy = False
        elif is_uuid_key:
            label = f"Removed Question ({key_str[:8]})"
            q_type = "text"
            is_deleted = True
            sort_order = 9999
            is_legacy = False
        else:
            if key_str.endswith("_id") or key_str.startswith("_"):
                continue
            label = key_str.replace("_", " ").strip().title()
            q_type = "text"
            is_deleted = False
            sort_order = 9998
            is_legacy = True

        item: dict[str, Any] = {
            "key": key_str,
            "label": label,
            "question_type": q_type,
            "value": value,
            "is_deleted": is_deleted,
            "is_legacy": is_legacy,
            "_sort": sort_order,
        }
        if isinstance(value, dict) and value.get("path"):
            bucket = str(value.get("bucket") or APPLY_UPLOADS_BUCKET)
            file_indices.append((len(resolved), bucket, str(value["path"])))
        resolved.append(item)

    if file_indices:
        signed_urls = await asyncio.gather(
            *(storage.resolve_url(bucket, path) for _, bucket, path in file_indices),
            return_exceptions=True,
        )
        for (idx, _, _), url in zip(file_indices, signed_urls):
            if isinstance(url, str):
                resolved[idx]["file_url"] = url

    resolved.sort(key=lambda item: (item["_sort"], item["label"]))
    for item in resolved:
        item.pop("_sort", None)
    return resolved


async def save_user_custom_answers(
    db: AsyncSession,
    user_id: uuid.UUID,
    answers: dict[str, Any],
    snapshots: dict[str, dict[str, Any]],
) -> None:
    """Persist custom answers for direct User-based applications (instructor / organization)."""
    payload = {k: v for k, v in answers.items() if k not in RESERVED_ANSWER_KEYS}
    if snapshots:
        payload["_question_snapshots"] = snapshots
    if not payload:
        return
    await set_portal_setting(db, _custom_answers_key(user_id), json.dumps(payload))


async def get_user_custom_answers(
    db: AsyncSession,
    user_id: uuid.UUID,
    audience: str | None = None,
) -> list[dict[str, Any]]:
    raw = await get_portal_setting(db, _custom_answers_key(user_id), default="")
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return []
    return await resolve_answers_with_questions(db, parsed, audience=audience)


async def upload_question_files_from_form(
    db: AsyncSession,
    *,
    role: str,
    source: str,
    entity_id: uuid.UUID | str,
    form_data: Any,
    raw_answers: dict[str, Any],
) -> dict[str, Any]:
    """Extract dynamic `file_<question_id>` UploadFile entries from multipart form data,
    validate extension and size against the question's `config`, upload to
    `apply-uploads/{role}/{source}/{entity_id}/...`, and store metadata in `raw_answers[qid]`.
    """
    import re
    rows = (
        await db.execute(
            select(ApplicationQuestion).where(
                ApplicationQuestion.audience == role,
                ApplicationQuestion.is_active.is_(True),
                ApplicationQuestion.question_type == "file_upload",
            )
        )
    ).scalars().all()
    if not rows:
        return raw_answers

    by_id = {str(q.id): q for q in rows}
    updated = dict(raw_answers)

    for key in form_data.keys():
        if not str(key).startswith("file_"):
            continue
        qid = str(key)[5:]
        q = by_id.get(qid)
        if not q:
            continue
        upload = form_data.get(key)
        if not upload or not getattr(upload, "filename", None):
            continue

        cfg = normalize_file_config(q.config)
        filename = str(upload.filename)
        ext = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
        allowed_exts = cfg["accepted_extensions"]
        if allowed_exts and ext not in allowed_exts:
            raise HTTPException(
                status_code=400,
                detail=f"{q.question_text}: unsupported file type '{ext or 'unknown'}'. Allowed: {', '.join(allowed_exts)}",
            )

        data = await upload.read()
        max_bytes = int(cfg["max_size_mb"]) * 1024 * 1024
        if len(data) > max_bytes:
            raise HTTPException(
                status_code=400,
                detail=f"{q.question_text}: file exceeds maximum size of {cfg['max_size_mb']} MB.",
            )

        safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", filename).strip("_") or f"upload{ext}"
        storage_path = f"{role}/{source}/{entity_id}/{qid}/{safe_name}"
        content_type = getattr(upload, "content_type", None) or "application/octet-stream"
        await storage.upload_to_path(APPLY_UPLOADS_BUCKET, storage_path, data, content_type)
        updated[qid] = {
            "bucket": APPLY_UPLOADS_BUCKET,
            "path": storage_path,
            "filename": filename,
            "size": len(data),
            "content_type": content_type,
        }

    return updated
