"""Nebula Studio M3 live audience polling — join codes, Redis pub/sub fan-out,
audience redaction, and real-time result aggregation for all 8 question kinds.
"""

from __future__ import annotations

import json
import logging
import secrets
import statistics
from collections import Counter
from typing import Any

import redis.asyncio as redis

from app.models.nebula.deck import NebulaPollVote

logger = logging.getLogger(__name__)

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_join_code(length: int = 6) -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))


def poll_channel(join_code: str) -> str:
    return f"nebula:poll:{join_code.strip().upper()}"


async def safe_publish_poll(
    client: redis.Redis | None,
    join_code: str,
    msg_type: str,
    payload: dict[str, Any],
) -> None:
    """Publish a poll update over Redis pub/sub without ever failing the HTTP request."""
    if client is None:
        return
    try:
        await client.publish(
            poll_channel(join_code),
            json.dumps({"type": msg_type, "payload": payload}),
        )
    except Exception:
        logger.warning("Nebula poll broadcast failed for code %s", join_code, exc_info=True)


def redact_question_for_audience(question_json: dict[str, Any], status: str) -> dict[str, Any]:
    """Strip correct answers & explanations while the poll has not yet been revealed."""
    revealed = status == "revealed"
    kind = str(question_json.get("kind") or "choice")
    raw_opts = question_json.get("options") or []

    opts_out: list[dict[str, Any]] = []
    pairs_pool: list[str] = []
    for o in raw_opts:
        if not isinstance(o, dict):
            continue
        item: dict[str, Any] = {"text": str(o.get("text") or "")}
        if revealed and "correct" in o:
            item["correct"] = bool(o.get("correct"))
        if kind == "match" and o.get("pair") is not None:
            pair_str = str(o.get("pair"))
            pairs_pool.append(pair_str)
            if revealed:
                item["pair"] = pair_str
        opts_out.append(item)

    out: dict[str, Any] = {
        "kind": kind,
        "badge": str(question_json.get("badge") or "QUICK CHECK"),
        "title": str(question_json.get("title") or "Question"),
        "options": opts_out,
        "unit": question_json.get("unit"),
        "tolerance": question_json.get("tolerance"),
    }
    if kind == "match":
        out["pair_choices"] = sorted(set(pairs_pool))
    if revealed:
        out["answer"] = question_json.get("answer")
        out["explain"] = question_json.get("explain")
    return out


def aggregate_poll_results(question_json: dict[str, Any], votes: list[NebulaPollVote]) -> dict[str, Any]:
    kind = str(question_json.get("kind") or "choice")
    total = len(votes)
    options = [o for o in (question_json.get("options") or []) if isinstance(o, dict)]

    if kind in ("choice", "thisorthat"):
        counts = Counter()
        for v in votes:
            ans = v.answer_json or {}
            idx = ans.get("index")
            if isinstance(idx, int) and 0 <= idx < len(options):
                counts[idx] += 1
        items = [
            {
                "index": i,
                "text": str(opt.get("text") or f"Option {i + 1}"),
                "correct": bool(opt.get("correct")),
                "count": counts[i],
                "pct": round((counts[i] / total) * 100) if total else 0,
            }
            for i, opt in enumerate(options)
        ]
        return {"kind": kind, "total_votes": total, "options": items}

    if kind == "rating":
        counts = Counter()
        vals: list[int] = []
        for v in votes:
            raw = (v.answer_json or {}).get("value")
            if isinstance(raw, (int, float)):
                n = int(round(raw))
                if 1 <= n <= 5:
                    counts[n] += 1
                    vals.append(n)
        avg = round(sum(vals) / len(vals), 2) if vals else 0.0
        buckets = [
            {
                "value": n,
                "count": counts[n],
                "pct": round((counts[n] / total) * 100) if total else 0,
            }
            for n in range(1, 6)
        ]
        return {"kind": kind, "total_votes": total, "average": avg, "buckets": buckets}

    if kind == "words":
        counter = Counter()
        for v in votes:
            raw = str((v.answer_json or {}).get("text") or "").strip().lower()
            if not raw:
                continue
            counter[raw[:60]] += 1
        top = [{"word": w, "count": c} for w, c in counter.most_common(40)]
        return {"kind": kind, "total_votes": total, "words": top}

    if kind == "open":
        sorted_votes = sorted(votes, key=lambda x: x.updated_at or x.created_at, reverse=True)
        answers = []
        for v in sorted_votes[:100]:
            text = str((v.answer_json or {}).get("text") or "").strip()
            if not text:
                continue
            answers.append({
                "id": str(v.id),
                "voter_name": v.voter_name or "Participant",
                "text": text,
                "created_at": (v.updated_at or v.created_at).isoformat() if (v.updated_at or v.created_at) else None,
            })
        return {"kind": kind, "total_votes": total, "answers": answers}

    if kind == "number":
        vals_f: list[float] = []
        for v in votes:
            raw = (v.answer_json or {}).get("value")
            try:
                if raw is not None and str(raw).strip() != "":
                    vals_f.append(float(raw))
            except (TypeError, ValueError):
                continue
        target = question_json.get("answer")
        tol = float(question_json.get("tolerance") or 0)
        within = 0
        if target is not None:
            try:
                t_val = float(target)
                within = sum(1 for x in vals_f if abs(x - t_val) <= max(0.0, tol))
            except (TypeError, ValueError):
                within = 0
        hist: list[dict[str, Any]] = []
        if vals_f:
            lo, hi = min(vals_f), max(vals_f)
            if lo == hi:
                hist = [{"label": f"{lo:g}", "count": len(vals_f)}]
            else:
                bins = 8
                step = (hi - lo) / bins
                bucket_counts = [0] * bins
                for x in vals_f:
                    b = min(bins - 1, int((x - lo) / step))
                    bucket_counts[b] += 1
                hist = [
                    {"label": f"{lo + i * step:g}", "count": bucket_counts[i]}
                    for i in range(bins)
                ]
        return {
            "kind": kind,
            "total_votes": total,
            "count": len(vals_f),
            "min": round(min(vals_f), 2) if vals_f else None,
            "max": round(max(vals_f), 2) if vals_f else None,
            "average": round(sum(vals_f) / len(vals_f), 2) if vals_f else None,
            "median": round(statistics.median(vals_f), 2) if vals_f else None,
            "within_tolerance_count": within,
            "within_tolerance_pct": round((within / len(vals_f)) * 100) if vals_f else 0,
            "histogram": hist,
        }

    if kind == "match":
        expected_pairs = [str(o.get("pair") or "") for o in options]
        exact = 0
        pair_correct = [0] * len(options)
        for v in votes:
            submitted = (v.answer_json or {}).get("pairs")
            if not isinstance(submitted, list):
                continue
            all_ok = len(submitted) == len(options) and len(options) > 0
            for i, exp in enumerate(expected_pairs):
                got = str(submitted[i]) if i < len(submitted) else ""
                if got == exp:
                    pair_correct[i] += 1
                else:
                    all_ok = False
            if all_ok:
                exact += 1
        return {
            "kind": kind,
            "total_votes": total,
            "exact_count": exact,
            "exact_pct": round((exact / total) * 100) if total else 0,
            "pairs": [
                {
                    "prompt": str(o.get("text") or ""),
                    "expected": expected_pairs[i],
                    "correct_count": pair_correct[i],
                    "pct": round((pair_correct[i] / total) * 100) if total else 0,
                }
                for i, o in enumerate(options)
            ],
        }

    if kind == "order":
        expected = [str(o.get("text") or "") for o in options]
        exact = 0
        pos_correct = [0] * len(options)
        for v in votes:
            submitted = (v.answer_json or {}).get("order")
            if not isinstance(submitted, list):
                continue
            all_ok = len(submitted) == len(expected) and len(expected) > 0
            for i, exp in enumerate(expected):
                got = str(submitted[i]) if i < len(submitted) else ""
                if got == exp:
                    pos_correct[i] += 1
                else:
                    all_ok = False
            if all_ok:
                exact += 1
        return {
            "kind": kind,
            "total_votes": total,
            "exact_count": exact,
            "exact_pct": round((exact / total) * 100) if total else 0,
            "items": [
                {
                    "text": expected[i],
                    "expected_pos": i + 1,
                    "exact_count": pos_correct[i],
                    "pct": round((pos_correct[i] / total) * 100) if total else 0,
                }
                for i in range(len(expected))
            ],
        }

    return {"kind": kind, "total_votes": total}
