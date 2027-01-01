"""Full-dataset CSV and XLSX submission exporters for the Forms module."""

from __future__ import annotations

import csv
import io
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from app.modules.forms.engine import resolve_text
from app.modules.forms.models import Form, FormSubmission
from app.modules.forms.registry import INPUT_BLOCK_TYPES, OPTION_BLOCK_TYPES


def _format_option_value(raw: str, option_labels: dict[str, str], lang: str) -> str:
    if raw == "__other__" or raw.startswith("__other__:"):
        custom = raw[len("__other__:"):].strip() if raw.startswith("__other__:") else ""
        other_label = "أخرى" if lang == "ar" else "Other"
        return f"{other_label}: {custom}" if custom else other_label
    return option_labels.get(raw, raw)


def _format_cell_value(block: dict[str, Any], value: Any, lang: str) -> str:
    if value is None or value == "":
        return ""
    b_type = block.get("type")
    if b_type in OPTION_BLOCK_TYPES:
        option_labels = {
            opt["id"]: resolve_text(opt.get("label"), lang)
            for opt in (block.get("options") or [])
            if isinstance(opt, dict) and opt.get("id")
        }
        if isinstance(value, list):
            return ", ".join(_format_option_value(str(v), option_labels, lang) for v in value)
        return _format_option_value(str(value), option_labels, lang)
    if b_type == "toggle":
        if lang == "ar":
            return "نعم" if bool(value) else "لا"
        return "Yes" if bool(value) else "No"
    if b_type == "file_upload":
        if isinstance(value, dict):
            return str(value.get("name") or value.get("url") or value.get("path") or "")
        if isinstance(value, list):
            return ", ".join(str(v.get("name") or v.get("url") or "") for v in value if isinstance(v, dict))
    if b_type == "signature":
        return "[Signature]" if value else ""
    if isinstance(value, list):
        return ", ".join(str(v) for v in value)
    return str(value)


def _format_payment_status(raw: Any, lang: str) -> str:
    s = str(raw or "").lower().strip()
    if lang == "ar":
        if s == "paid":
            return "مدفوع"
        if s == "pending":
            return "بانتظار الدفع"
        if s == "expired":
            return "منتهي الصلاحية"
        if s == "refunded":
            return "مسترد"
        return s
    if s == "paid":
        return "Paid"
    if s == "pending":
        return "Pending"
    if s == "expired":
        return "Expired"
    if s == "refunded":
        return "Refunded"
    return s


def _build_rows(
    schema_snapshot: dict[str, Any],
    submissions: list[FormSubmission],
    lang: str,
) -> tuple[list[str], list[list[str]]]:
    blocks = [
        b
        for b in ((schema_snapshot or {}).get("blocks") or [])
        if isinstance(b, dict) and b.get("type") in INPUT_BLOCK_TYPES
    ]
    has_quiz = any(
        isinstance((sub.computed or {}).get("quiz"), dict)
        for sub in submissions
    )
    has_payment = any(
        isinstance((sub.computed or {}).get("payment"), dict)
        for sub in submissions
    )
    has_payment_tax = any(
        isinstance((sub.computed or {}).get("payment"), dict)
        and float((sub.computed or {})["payment"].get("tax_amount") or 0) > 0
        for sub in submissions
    )
    if lang == "ar":
        headers = ["معرف الإجابة", "تاريخ الإرسال", "اللغة", "المصدر"]
        if has_quiz:
            headers.extend(["الدرجة", "الدرجة الكاملة", "النسبة %", "النتيجة"])
        if has_payment:
            headers.extend(["حالة الدفع", "المبلغ", "العملة"])
            if has_payment_tax:
                headers.append("الضريبة")
    else:
        headers = ["Submission ID", "Submitted At", "Language", "UTM Source"]
        if has_quiz:
            headers.extend(["Score", "Max Score", "Score %", "Result"])
        if has_payment:
            headers.extend(["Payment Status", "Amount", "Currency"])
            if has_payment_tax:
                headers.append("VAT")
    for block in blocks:
        label = resolve_text(block.get("label"), lang) or block.get("key") or block.get("id")
        headers.append(label)

    rows: list[list[str]] = []
    for sub in submissions:
        meta = sub.metadata_json or {}
        row = [
            str(sub.id),
            sub.submitted_at.isoformat() if sub.submitted_at else "",
            sub.submitted_language or "",
            str(meta.get("utm_source") or ""),
        ]
        if has_quiz:
            quiz = (sub.computed or {}).get("quiz") if isinstance(sub.computed, dict) else None
            if isinstance(quiz, dict):
                passed = quiz.get("passed")
                res_label = (
                    ("ناجح" if lang == "ar" else "Passed")
                    if passed is True
                    else ("لم يجتز" if lang == "ar" else "Not Passed")
                    if passed is False
                    else ""
                )
                row.extend(
                    [
                        str(quiz.get("score", "")),
                        str(quiz.get("max_score", "")),
                        str(quiz.get("percentage", "")),
                        res_label,
                    ]
                )
            else:
                row.extend(["", "", "", ""])
        if has_payment:
            pay = (sub.computed or {}).get("payment") if isinstance(sub.computed, dict) else None
            if isinstance(pay, dict):
                row.extend(
                    [
                        _format_payment_status(pay.get("status"), lang),
                        str(pay.get("amount", "")),
                        str(pay.get("currency", "")),
                    ]
                )
                if has_payment_tax:
                    row.append(str(pay.get("tax_amount", "")))
            else:
                row.extend(["", "", ""])
                if has_payment_tax:
                    row.append("")
        answers = sub.answers or {}
        for block in blocks:
            row.append(_format_cell_value(block, answers.get(block["id"]), lang))
        rows.append(row)
    return headers, rows


def export_submissions_csv(
    form: Form,
    schema_snapshot: dict[str, Any],
    submissions: list[FormSubmission],
    lang: str = "en",
) -> bytes:
    """Export all matching submissions as UTF-8 BOM CSV for clean Arabic display in Excel."""
    del form
    headers, rows = _build_rows(schema_snapshot, submissions, lang)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue().encode("utf-8-sig")


def export_submissions_xlsx(
    form: Form,
    schema_snapshot: dict[str, Any],
    submissions: list[FormSubmission],
    lang: str = "en",
) -> bytes:
    """Export all matching submissions as a styled Excel workbook."""
    headers, rows = _build_rows(schema_snapshot, submissions, lang)
    wb = Workbook()
    ws = wb.active
    sheet_title = resolve_text(form.title, lang) or "Submissions"
    ws.title = sheet_title[:31].replace("/", "-").replace("\\", "-").replace("*", "").replace("?", "").replace(":", "").replace("[", "").replace("]", "") or "Submissions"
    if lang == "ar":
        ws.views.sheetView[0].rightToLeft = True

    header_fill = PatternFill(start_color="2D203C", end_color="2D203C", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)

    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="right" if lang == "ar" else "left", vertical="center")

    for row in rows:
        ws.append(row)

    for col_idx, header in enumerate(headers, start=1):
        max_len = len(str(header))
        for row in rows[:200]:
            if col_idx - 1 < len(row):
                max_len = max(max_len, len(str(row[col_idx - 1])))
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 14), 48)

    ws.freeze_panes = "A2"
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
