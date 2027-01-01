"""Pure deterministic logic for the Forms & Survey module.

Includes bilingual text resolution, conditional visibility/required evaluation,
schema sanitization, and server-side submission validation. Keep semantics
aligned 1:1 with ``frontend/src/features/forms/engine/``.
"""

from __future__ import annotations

import copy
import re
import uuid
from datetime import date, datetime
from typing import Any

from app.modules.forms.registry import BLOCKS_REGISTRY, INPUT_BLOCK_TYPES, OPTION_BLOCK_TYPES

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_DANGEROUS_URL_RE = re.compile(r"^\s*(javascript|vbscript|data\s*:\s*text/html)\s*:", re.IGNORECASE)
_SCRIPT_TAG_RE = re.compile(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", re.IGNORECASE | re.DOTALL)
_SLUG_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
OTHER_OPTION_PREFIX = "__other__"
_OTHER_COLON_PREFIX = "__other__:"


def _is_other_val(s: str) -> bool:
    return s == OTHER_OPTION_PREFIX or s.startswith(_OTHER_COLON_PREFIX)


def _clean_other_val(s: str) -> str:
    raw = s[len(_OTHER_COLON_PREFIX):] if s.startswith(_OTHER_COLON_PREFIX) else ""
    text = _SCRIPT_TAG_RE.sub("", raw).strip()
    return f"{_OTHER_COLON_PREFIX}{text}" if text else OTHER_OPTION_PREFIX


def resolve_text(val: Any, lang: str = "en", fallback: str = "en") -> str:
    """Resolve a ``LocalizedText`` value (``str | {en, ar}``) to a single string."""
    if val is None:
        return ""
    if isinstance(val, str):
        return val
    if isinstance(val, dict):
        primary = val.get(lang)
        if isinstance(primary, str) and primary.strip():
            return primary
        secondary = val.get(fallback)
        if isinstance(secondary, str) and secondary.strip():
            return secondary
        other_key = "ar" if lang == "en" else "en"
        other = val.get(other_key)
        if isinstance(other, str) and other.strip():
            return other
        for candidate in val.values():
            if isinstance(candidate, str) and candidate.strip():
                return candidate
    return ""


def resolve_effective_language(
    language_mode: str,
    default_language: str,
    requested_lang: str | None,
) -> str:
    """Resolve the active language for rendering/submission respecting form mode."""
    mode = (language_mode or "both").lower()
    default_lang = "ar" if (default_language or "en").lower() == "ar" else "en"
    if mode == "en":
        return "en"
    if mode == "ar":
        return "ar"
    if requested_lang and requested_lang.lower() in ("en", "ar"):
        return requested_lang.lower()
    return default_lang


def slugify_form_title(title: Any) -> str:
    raw = resolve_text(title, "en", "ar").strip().lower()
    slug = _SLUG_NON_ALNUM_RE.sub("-", raw).strip("-")
    if not slug:
        slug = f"form-{uuid.uuid4().hex[:8]}"
    return slug[:96]


def _is_empty(val: Any) -> bool:
    if val is None:
        return True
    if isinstance(val, str):
        return val.strip() == ""
    if isinstance(val, (list, tuple, set, dict)):
        return len(val) == 0
    return False


def _to_number(val: Any) -> float | None:
    if isinstance(val, bool) or val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str) and val.strip():
        try:
            return float(val.strip())
        except ValueError:
            return None
    return None


def _evaluate_rule(rule: dict[str, Any], answers: dict[str, Any]) -> bool:
    field_id = rule.get("field_id")
    op = rule.get("operator")
    target = rule.get("value")
    if not field_id or not op:
        return True

    actual = answers.get(field_id)

    if op == "is_empty":
        return _is_empty(actual)
    if op == "is_not_empty":
        return not _is_empty(actual)
    if op == "eq":
        if isinstance(actual, list):
            return target in actual
        if isinstance(target, bool):
            return bool(actual) is target if isinstance(actual, bool) else str(actual).lower() == str(target).lower()
        return str(actual if actual is not None else "") == str(target if target is not None else "")
    if op == "neq":
        return not _evaluate_rule({**rule, "operator": "eq"}, answers)
    if op == "contains":
        if isinstance(actual, list):
            return target in actual or any(str(target) == str(item) for item in actual)
        if actual is None or target is None:
            return False
        return str(target).lower() in str(actual).lower()
    if op == "not_contains":
        return not _evaluate_rule({**rule, "operator": "contains"}, answers)
    if op == "in":
        if not isinstance(target, list):
            return False
        if isinstance(actual, list):
            return any(a in target for a in actual)
        return actual in target or str(actual if actual is not None else "") in [str(t) for t in target]
    if op in ("gt", "gte", "lt", "lte"):
        num_actual = _to_number(actual)
        num_target = _to_number(target)
        if num_actual is None or num_target is None:
            return False
        if op == "gt":
            return num_actual > num_target
        if op == "gte":
            return num_actual >= num_target
        if op == "lt":
            return num_actual < num_target
        return num_actual <= num_target
    return False


def evaluate_condition(group: dict[str, Any] | None, answers: dict[str, Any]) -> bool:
    """Evaluate a ``ConditionGroup`` ({match: 'all'|'any', rules: [...]}) against answers."""
    if not group or not isinstance(group, dict):
        return True
    rules = group.get("rules") or []
    if not rules:
        return True
    match = (group.get("match") or "all").lower()
    results = [_evaluate_rule(rule, answers) for rule in rules if isinstance(rule, dict)]
    if not results:
        return True
    return all(results) if match == "all" else any(results)


def get_visible_blocks(blocks: list[dict[str, Any]], answers: dict[str, Any]) -> list[dict[str, Any]]:
    visible: list[dict[str, Any]] = []
    for block in blocks:
        show_if = block.get("show_if")
        if show_if and not evaluate_condition(show_if, answers):
            continue
        visible.append(block)
    return visible


def is_block_required(block: dict[str, Any], answers: dict[str, Any]) -> bool:
    if block.get("type") not in INPUT_BLOCK_TYPES:
        return False
    if bool(block.get("required")):
        return True
    require_if = block.get("require_if")
    if require_if and isinstance(require_if, dict) and (require_if.get("rules") or []):
        return evaluate_condition(require_if, answers)
    return False


def _sanitize_text_value(val: Any) -> Any:
    if isinstance(val, str):
        return _SCRIPT_TAG_RE.sub("", val)
    if isinstance(val, dict):
        return {str(k): _sanitize_text_value(v) for k, v in val.items() if k in ("en", "ar") or isinstance(v, str)}
    return ""


def _sanitize_url(url: Any) -> str | None:
    if not isinstance(url, str):
        return None
    stripped = url.strip()
    if not stripped:
        return None
    if _DANGEROUS_URL_RE.match(stripped):
        return None
    return stripped


def sanitize_schema(raw_schema: dict[str, Any] | None) -> dict[str, Any]:
    """Validate and normalize a form JSON schema.

    Ensures every block belongs to ``BLOCKS_REGISTRY``, guarantees stable IDs
    for blocks and options, merges registry defaults, and strips unsafe URLs or
    ``<script>`` tags.
    """
    if not raw_schema or not isinstance(raw_schema, dict):
        return {"schema_version": 1, "blocks": []}

    raw_blocks = raw_schema.get("blocks")
    if not isinstance(raw_blocks, list):
        raise ValueError("Schema 'blocks' must be a list")

    cleaned_blocks: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, raw_block in enumerate(raw_blocks):
        if not isinstance(raw_block, dict):
            raise ValueError(f"Block at index {idx} must be an object")
        b_type = str(raw_block.get("type") or "").strip()
        if b_type not in BLOCKS_REGISTRY:
            raise ValueError(f"Unknown block type '{b_type}' at index {idx}")

        reg = BLOCKS_REGISTRY[b_type]
        raw_id = str(raw_block.get("id") or "").strip()
        block_id = raw_id if raw_id and raw_id not in seen_ids else f"blk_{uuid.uuid4().hex[:12]}"
        seen_ids.add(block_id)

        block: dict[str, Any] = {
            "id": block_id,
            "type": b_type,
            "key": (str(raw_block["key"]).strip()[:64] if raw_block.get("key") else None),
            "label": _sanitize_text_value(raw_block.get("label")),
            "description": _sanitize_text_value(raw_block.get("description")) if raw_block.get("description") is not None else None,
            "placeholder": _sanitize_text_value(raw_block.get("placeholder")) if raw_block.get("placeholder") is not None else None,
            "required": bool(raw_block.get("required", False)),
            "options": [],
            "validation": copy.deepcopy(raw_block.get("validation") or {}),
            "config": {**copy.deepcopy(reg["default_config"]), **copy.deepcopy(raw_block.get("config") or {})},
            "media": None,
            "show_if": copy.deepcopy(raw_block.get("show_if")) if raw_block.get("show_if") else None,
            "require_if": copy.deepcopy(raw_block.get("require_if")) if raw_block.get("require_if") else None,
            "prefill_param": (str(raw_block["prefill_param"]).strip()[:64] if raw_block.get("prefill_param") else None),
        }

        if b_type in OPTION_BLOCK_TYPES:
            raw_opts = raw_block.get("options") or []
            seen_opt_ids: set[str] = set()
            clean_opts: list[dict[str, Any]] = []
            for o_idx, opt in enumerate(raw_opts):
                if isinstance(opt, str):
                    opt = {"label": opt}
                if not isinstance(opt, dict):
                    continue
                raw_oid = str(opt.get("id") or "").strip()
                oid = raw_oid if raw_oid and raw_oid not in seen_opt_ids else f"opt_{uuid.uuid4().hex[:8]}"
                seen_opt_ids.add(oid)
                raw_cap = opt.get("max_capacity")
                max_capacity: int | None = None
                if raw_cap is not None and raw_cap != "" and not isinstance(raw_cap, bool):
                    try:
                        parsed_cap = int(raw_cap)
                        if parsed_cap >= 1:
                            max_capacity = parsed_cap
                    except (TypeError, ValueError):
                        max_capacity = None
                clean_opt: dict[str, Any] = {
                    "id": oid,
                    "label": _sanitize_text_value(opt.get("label") or f"Option {o_idx + 1}"),
                    "image_url": _sanitize_url(opt.get("image_url")),
                }
                if max_capacity is not None:
                    clean_opt["max_capacity"] = max_capacity
                raw_pts = opt.get("points")
                if raw_pts is not None and raw_pts != "" and not isinstance(raw_pts, bool):
                    try:
                        clean_opt["points"] = float(raw_pts)
                    except (TypeError, ValueError):
                        pass
                if opt.get("is_correct"):
                    clean_opt["is_correct"] = True
                raw_price = opt.get("price")
                if raw_price is not None and raw_price != "" and not isinstance(raw_price, bool):
                    try:
                        parsed_price = round(float(raw_price), 2)
                        if parsed_price >= 0:
                            clean_opt["price"] = parsed_price
                    except (TypeError, ValueError):
                        pass
                clean_opts.append(clean_opt)
            block["options"] = clean_opts

        if isinstance(block["config"].get("url"), str):
            block["config"]["url"] = _sanitize_url(block["config"]["url"]) or ""

        raw_media = raw_block.get("media")
        if isinstance(raw_media, dict) and raw_media.get("url"):
            safe_media_url = _sanitize_url(raw_media.get("url"))
            if safe_media_url:
                layout = str(raw_media.get("layout") or "between")
                if layout not in ("between", "left-small", "right-small", "left-split", "right-split", "background"):
                    layout = "between"
                fit = str(raw_media.get("fit") or "cover")
                if fit not in ("cover", "contain"):
                    fit = "cover"
                block["media"] = {
                    "url": safe_media_url,
                    "layout": layout,
                    "fit": fit,
                    "focal_x": max(0, min(100, int(raw_media.get("focal_x", 50)))),
                    "focal_y": max(0, min(100, int(raw_media.get("focal_y", 50)))),
                    "brightness": max(10, min(150, int(raw_media.get("brightness", 100)))),
                    "alt": _sanitize_text_value(raw_media.get("alt")) if raw_media.get("alt") is not None else None,
                }

        cleaned_blocks.append(block)

    return {
        "schema_version": int(raw_schema.get("schema_version") or 1),
        "blocks": cleaned_blocks,
    }


def _msg(lang: str, en: str, ar: str) -> str:
    return ar if lang == "ar" else en


def validate_submission_answers(
    schema_doc: dict[str, Any],
    answers: dict[str, Any],
    lang: str = "en",
) -> tuple[dict[str, Any], dict[str, str]]:
    """Validate respondent answers against a published form schema snapshot.

    Returns ``(cleaned_answers, errors_by_block_id)``.
    """
    blocks = (schema_doc or {}).get("blocks") or []
    visible_blocks = get_visible_blocks(blocks, answers or {})
    cleaned: dict[str, Any] = {}
    errors: dict[str, str] = {}

    for block in visible_blocks:
        b_type = block.get("type")
        if b_type not in INPUT_BLOCK_TYPES:
            continue

        bid = block["id"]
        val = (answers or {}).get(bid)
        required = is_block_required(block, answers or {})
        rules = block.get("validation") or {}
        config = block.get("config") or {}

        if _is_empty(val):
            if required and b_type != "hidden":
                errors[bid] = _msg(lang, "This field is required.", "هذا الحقل مطلوب.")
            continue

        if b_type in ("short_text", "long_text", "phone", "hidden"):
            s = str(val).strip() if b_type != "long_text" else str(val)
            min_len = rules.get("min_length")
            max_len = rules.get("max_length") or config.get("max_length")
            if min_len is not None and len(s) < int(min_len):
                errors[bid] = _msg(
                    lang,
                    f"Must be at least {min_len} characters.",
                    f"يجب ألا يقل عن {min_len} أحرف.",
                )
                continue
            if max_len is not None and len(s) > int(max_len):
                errors[bid] = _msg(
                    lang,
                    f"Must be at most {max_len} characters.",
                    f"يجب ألا يتجاوز {max_len} حرفًا.",
                )
                continue
            pattern = rules.get("pattern")
            if pattern:
                try:
                    if not re.search(str(pattern), s):
                        custom_msg = resolve_text(rules.get("pattern_message"), lang)
                        errors[bid] = custom_msg or _msg(
                            lang, "Invalid format.", "صيغة الإدخال غير صحيحة."
                        )
                        continue
                except re.error:
                    pass
            cleaned[bid] = s

        elif b_type == "email":
            s = str(val).strip().lower()
            if not _EMAIL_RE.match(s):
                errors[bid] = _msg(lang, "Enter a valid email address.", "أدخل بريدًا إلكترونيًا صحيحًا.")
                continue
            cleaned[bid] = s

        elif b_type == "url":
            s = str(val).strip()
            if _DANGEROUS_URL_RE.match(s) or not re.match(r"^https?://", s, re.IGNORECASE):
                errors[bid] = _msg(lang, "Enter a valid URL starting with https:// or http://.", "أدخل رابطًا صحيحًا يبدأ بـ https:// أو http://.")
                continue
            cleaned[bid] = s

        elif b_type in ("number", "rating", "scale"):
            num = _to_number(val)
            if num is None:
                errors[bid] = _msg(lang, "Enter a valid number.", "أدخل رقمًا صحيحًا.")
                continue
            min_v = rules.get("min")
            max_v = rules.get("max")
            if b_type == "rating":
                min_v = 1 if min_v is None else min_v
                max_v = int(config.get("max_stars") or 5) if max_v is None else max_v
            elif b_type == "scale":
                min_v = int(config.get("min") if config.get("min") is not None else 1) if min_v is None else min_v
                max_v = int(config.get("max") if config.get("max") is not None else 10) if max_v is None else max_v
            if min_v is not None and num < float(min_v):
                errors[bid] = _msg(lang, f"Must be at least {min_v}.", f"يجب أن تكون القيمة {min_v} على الأقل.")
                continue
            if max_v is not None and num > float(max_v):
                errors[bid] = _msg(lang, f"Must be at most {max_v}.", f"يجب ألا تتجاوز القيمة {max_v}.")
                continue
            cleaned[bid] = int(num) if num.is_integer() else num

        elif b_type == "date":
            s = str(val).strip()
            try:
                if "T" in s:
                    datetime.fromisoformat(s.replace("Z", "+00:00"))
                else:
                    date.fromisoformat(s[:10])
            except ValueError:
                errors[bid] = _msg(lang, "Enter a valid date.", "أدخل تاريخًا صحيحًا.")
                continue
            cleaned[bid] = s

        elif b_type == "toggle":
            if isinstance(val, bool):
                cleaned[bid] = val
            elif str(val).lower() in ("true", "1", "yes"):
                cleaned[bid] = True
            elif str(val).lower() in ("false", "0", "no"):
                cleaned[bid] = False
            else:
                errors[bid] = _msg(lang, "Invalid toggle value.", "قيمة غير صحيحة.")

        elif b_type in ("dropdown", "single_choice"):
            opt_ids = {o["id"] for o in (block.get("options") or [])}
            allow_other = bool(config.get("allow_other"))
            s = str(val)
            if allow_other and _is_other_val(s):
                cleaned_other = _clean_other_val(s)
                if cleaned_other == OTHER_OPTION_PREFIX:
                    errors[bid] = _msg(lang, "Please specify your answer.", "يرجى تحديد إجابتك.")
                    continue
                cleaned[bid] = cleaned_other
            elif opt_ids and s not in opt_ids:
                errors[bid] = _msg(lang, "Select a valid option.", "اختر خيارًا صحيحًا.")
                continue
            else:
                cleaned[bid] = s

        elif b_type == "multi_select" or (b_type == "picture_choice" and config.get("multiple")):
            vals = val if isinstance(val, list) else [val]
            opt_ids = {o["id"] for o in (block.get("options") or [])}
            allow_other = bool(config.get("allow_other"))
            str_vals = [str(v) for v in vals if not _is_empty(v)]
            cleaned_vals: list[str] = []
            invalid = False
            empty_other = False
            for v in str_vals:
                if allow_other and _is_other_val(v):
                    co = _clean_other_val(v)
                    if co == OTHER_OPTION_PREFIX:
                        empty_other = True
                        break
                    cleaned_vals.append(co)
                elif opt_ids and v not in opt_ids:
                    invalid = True
                    break
                else:
                    cleaned_vals.append(v)
            if empty_other:
                errors[bid] = _msg(lang, "Please specify your answer.", "يرجى تحديد إجابتك.")
                continue
            if invalid:
                errors[bid] = _msg(lang, "One or more selected options are invalid.", "أحد الخيارات المحددة غير صحيح.")
                continue
            min_sel = config.get("min_selected") or 0
            max_sel = config.get("max_selected")
            if min_sel and len(cleaned_vals) < int(min_sel):
                errors[bid] = _msg(lang, f"Select at least {min_sel} options.", f"اختر {min_sel} خيارات على الأقل.")
                continue
            if max_sel and len(cleaned_vals) > int(max_sel):
                errors[bid] = _msg(lang, f"Select at most {max_sel} options.", f"اختر بحد أقصى {max_sel} خيارات.")
                continue
            cleaned[bid] = cleaned_vals

        elif b_type == "picture_choice":
            opt_ids = {o["id"] for o in (block.get("options") or [])}
            allow_other = bool(config.get("allow_other"))
            s = str(val)
            if allow_other and _is_other_val(s):
                cleaned_other = _clean_other_val(s)
                if cleaned_other == OTHER_OPTION_PREFIX:
                    errors[bid] = _msg(lang, "Please specify your answer.", "يرجى تحديد إجابتك.")
                    continue
                cleaned[bid] = cleaned_other
            elif opt_ids and s not in opt_ids:
                errors[bid] = _msg(lang, "Select a valid option.", "اختر خيارًا صحيحًا.")
                continue
            else:
                cleaned[bid] = s

        elif b_type == "file_upload":
            if isinstance(val, dict) and (val.get("path") or val.get("url")):
                cleaned[bid] = val
            elif isinstance(val, list):
                cleaned[bid] = [f for f in val if isinstance(f, dict) and (f.get("path") or f.get("url"))]
            elif isinstance(val, str):
                safe = _sanitize_url(val)
                if not safe:
                    errors[bid] = _msg(lang, "Invalid file reference.", "مرجع الملف غير صحيح.")
                    continue
                cleaned[bid] = {"url": safe, "name": safe.split("/")[-1]}
            else:
                errors[bid] = _msg(lang, "Invalid file upload.", "بيانات الملف غير صحيحة.")

        elif b_type == "signature":
            s = str(val).strip()
            if not (s.startswith("data:image/") or s.startswith("http://") or s.startswith("https://") or s.startswith("/")):
                errors[bid] = _msg(lang, "Invalid signature data.", "بيانات التوقيع غير صحيحة.")
                continue
            cleaned[bid] = s

    return cleaned, errors


def compute_submission_score(
    schema_doc: dict[str, Any] | None,
    settings_doc: dict[str, Any] | None,
    cleaned_answers: dict[str, Any] | None,
) -> dict[str, Any]:
    """Compute quiz/scoring summary when ``settings.quiz_enabled`` is true."""
    settings = settings_doc or {}
    if not bool(settings.get("quiz_enabled")):
        return {}

    blocks = (schema_doc or {}).get("blocks") or []
    answers = cleaned_answers or {}

    total_score = 0.0
    max_score = 0.0
    correct_count = 0
    graded_count = 0

    for block in blocks:
        if block.get("type") not in OPTION_BLOCK_TYPES:
            continue
        options = [o for o in (block.get("options") or []) if isinstance(o, dict)]
        if not options:
            continue

        has_points = any(
            isinstance(o.get("points"), (int, float)) and not isinstance(o.get("points"), bool)
            for o in options
        )
        has_correct = any(bool(o.get("is_correct")) for o in options)
        if not has_points and not has_correct:
            continue

        graded_count += 1
        is_multi = block.get("type") == "multi_select" or (
            block.get("type") == "picture_choice" and bool((block.get("config") or {}).get("multiple"))
        )

        # Compute max possible points for this block
        if is_multi:
            block_max = sum(
                float(o["points"])
                if isinstance(o.get("points"), (int, float)) and not isinstance(o.get("points"), bool)
                else (1.0 if o.get("is_correct") else 0.0)
                for o in options
                if (
                    float(o["points"])
                    if isinstance(o.get("points"), (int, float)) and not isinstance(o.get("points"), bool)
                    else (1.0 if o.get("is_correct") else 0.0)
                )
                > 0
            )
        else:
            candidates = [
                float(o["points"])
                if isinstance(o.get("points"), (int, float)) and not isinstance(o.get("points"), bool)
                else (1.0 if o.get("is_correct") else 0.0)
                for o in options
            ]
            block_max = max(candidates, default=0.0)
        max_score += max(0.0, block_max)

        raw_ans = answers.get(block.get("id"))
        if raw_ans is None or raw_ans == "" or raw_ans == []:
            continue
        selected_ids = (
            {str(v) for v in raw_ans if v is not None}
            if isinstance(raw_ans, list)
            else {str(raw_ans)}
        )

        opt_map = {str(o.get("id")): o for o in options if o.get("id")}
        block_score = 0.0
        for oid in selected_ids:
            opt = opt_map.get(oid)
            if not opt:
                continue
            if isinstance(opt.get("points"), (int, float)) and not isinstance(opt.get("points"), bool):
                block_score += float(opt["points"])
            elif opt.get("is_correct"):
                block_score += 1.0
        total_score += block_score

        if has_correct:
            correct_ids = {str(o.get("id")) for o in options if o.get("is_correct") and o.get("id")}
            if is_multi:
                if selected_ids == correct_ids:
                    correct_count += 1
            elif len(selected_ids) == 1 and next(iter(selected_ids)) in correct_ids:
                correct_count += 1

    if graded_count == 0:
        return {}

    pct = round((total_score / max_score) * 100, 1) if max_score > 0 else 0.0
    pass_score_raw = settings.get("pass_score")
    passed: bool | None = None
    if pass_score_raw is not None and not isinstance(pass_score_raw, bool):
        try:
            passed = total_score >= float(pass_score_raw)
        except (TypeError, ValueError):
            passed = None

    def _clean_num(n: float) -> int | float:
        r = round(n, 2)
        return int(r) if r.is_integer() else r

    return {
        "quiz": {
            "score": _clean_num(total_score),
            "max_score": _clean_num(max_score),
            "percentage": pct,
            "correct_count": correct_count,
            "graded_count": graded_count,
            "passed": passed,
        }
    }


_SUPPORTED_PAYMENT_CURRENCIES = frozenset({"AED", "SAR", "EGP", "KWD", "BHD", "OMR", "USD", "EUR", "NGN"})
_THREE_DECIMAL_CURRENCIES = frozenset({"KWD", "BHD", "OMR"})


def _to_stripe_minor_units(amount: float, currency: str) -> int:
    if currency in _THREE_DECIMAL_CURRENCIES:
        # Stripe requires 3-decimal currencies (KWD, BHD, OMR) in thousandths divisible by 10.
        return int(round(amount * 100)) * 10
    return int(round(amount * 100))


def _format_rate_str(rate: float) -> str:
    r = round(float(rate), 2)
    return str(int(r)) if r.is_integer() else f"{r:g}"


def compute_submission_payment(
    schema_doc: dict[str, Any] | None,
    settings_doc: dict[str, Any] | None,
    cleaned_answers: dict[str, Any] | None,
    form_title: Any = None,
    lang: str = "en",
) -> dict[str, Any] | None:
    """Compute Stripe payment breakdown (including VAT) when ``settings.payment_enabled`` is true."""
    settings = settings_doc or {}
    if not bool(settings.get("payment_enabled")):
        return None

    raw_cur = str(settings.get("payment_currency") or "AED").upper().strip()
    currency = raw_cur if raw_cur in _SUPPORTED_PAYMENT_CURRENCIES else "AED"
    answers = cleaned_answers or {}
    line_items: list[dict[str, Any]] = []

    raw_base = settings.get("payment_amount")
    if raw_base is not None and raw_base != "" and not isinstance(raw_base, bool):
        try:
            base_amt = round(float(raw_base), 3 if currency in _THREE_DECIMAL_CURRENCIES else 2)
        except (TypeError, ValueError):
            base_amt = 0.0
        if base_amt > 0:
            base_label = (
                resolve_text(settings.get("payment_label"), lang)
                or resolve_text(form_title, lang)
                or ("رسوم النموذج" if lang == "ar" else "Form Payment")
            )
            line_items.append(
                {
                    "label": base_label,
                    "amount": base_amt,
                    "unit_amount_minor": _to_stripe_minor_units(base_amt, currency),
                    "quantity": 1,
                }
            )

    blocks = (schema_doc or {}).get("blocks") or []
    visible_blocks = get_visible_blocks(blocks, answers)
    has_payment_block = any(b.get("type") == "payment" for b in blocks)
    if has_payment_block and not any(b.get("type") == "payment" for b in visible_blocks):
        return None
    for block in visible_blocks:
        if block.get("type") not in OPTION_BLOCK_TYPES:
            continue
        raw_ans = answers.get(block.get("id"))
        if raw_ans is None or raw_ans == "" or raw_ans == []:
            continue
        selected_ids = (
            [str(v) for v in raw_ans if v is not None]
            if isinstance(raw_ans, list)
            else [str(raw_ans)]
        )
        opt_map = {
            str(o.get("id")): o
            for o in (block.get("options") or [])
            if isinstance(o, dict) and o.get("id")
        }
        seen: set[str] = set()
        for oid in selected_ids:
            if oid in seen:
                continue
            seen.add(oid)
            opt = opt_map.get(oid)
            if not opt:
                continue
            raw_price = opt.get("price")
            if raw_price is None or raw_price == "" or isinstance(raw_price, bool):
                continue
            try:
                opt_amt = round(float(raw_price), 3 if currency in _THREE_DECIMAL_CURRENCIES else 2)
            except (TypeError, ValueError):
                continue
            if opt_amt > 0:
                opt_label = resolve_text(opt.get("label"), lang) or oid
                line_items.append(
                    {
                        "label": opt_label,
                        "amount": opt_amt,
                        "unit_amount_minor": _to_stripe_minor_units(opt_amt, currency),
                        "quantity": 1,
                    }
                )

    decimals = 3 if currency in _THREE_DECIMAL_CURRENCIES else 2
    subtotal = round(sum(float(item["amount"]) for item in line_items), decimals)

    raw_tax_mode = str(settings.get("payment_tax_mode") or "none").lower().strip()
    tax_mode = (
        raw_tax_mode
        if raw_tax_mode in ("none", "exclusive", "inclusive", "stripe_automatic")
        else "none"
    )
    tax_rate = 0.0
    raw_rate = settings.get("payment_tax_rate")
    if raw_rate is not None and raw_rate != "" and not isinstance(raw_rate, bool):
        try:
            tax_rate = max(0.0, min(100.0, float(raw_rate)))
        except (TypeError, ValueError):
            tax_rate = 0.0
    tax_label = resolve_text(settings.get("payment_tax_label"), lang) or (
        "ضريبة القيمة المضافة" if lang == "ar" else "VAT"
    )

    stripe_line_items = list(line_items)
    tax_amount = 0.0
    total_amount = subtotal

    if tax_mode == "exclusive" and tax_rate > 0 and subtotal > 0:
        tax_amount = round(subtotal * (tax_rate / 100.0), decimals)
        total_amount = round(subtotal + tax_amount, decimals)
        tax_minor = _to_stripe_minor_units(tax_amount, currency)
        if tax_minor > 0:
            stripe_line_items.append(
                {
                    "label": f"{tax_label} ({_format_rate_str(tax_rate)}%)",
                    "amount": tax_amount,
                    "unit_amount_minor": tax_minor,
                    "quantity": 1,
                }
            )
    elif tax_mode == "inclusive" and tax_rate > 0 and subtotal > 0:
        total_amount = subtotal
        tax_amount = round(total_amount - (total_amount / (1.0 + tax_rate / 100.0)), decimals)

    amount_minor = sum(int(item["unit_amount_minor"]) for item in stripe_line_items)
    return {
        "currency": currency,
        "subtotal": subtotal,
        "tax_mode": tax_mode,
        "tax_rate": tax_rate if tax_mode in ("exclusive", "inclusive") else None,
        "tax_label": tax_label if tax_mode in ("exclusive", "inclusive") else None,
        "tax_amount": tax_amount,
        "amount": total_amount,
        "amount_minor": amount_minor,
        "line_items": line_items,
        "stripe_line_items": stripe_line_items,
        "automatic_tax": tax_mode == "stripe_automatic",
    }
