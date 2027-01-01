"""Branded bilingual (EN/AR) PDF receipt generator for Form submissions."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.modules.forms.engine import resolve_text
from app.modules.forms.export import _format_cell_value
from app.modules.forms.models import Form, FormSubmission
from app.modules.forms.registry import INPUT_BLOCK_TYPES

_STATIC_DIR = Path(__file__).resolve().parents[2] / "static"
_FONTS_DIR = _STATIC_DIR / "fonts"
_LOGO_PATH = _STATIC_DIR / "branding" / "space_logo_purple.png"
_BRAND_PURPLE = colors.HexColor("#653F84")
_BRAND_DARK = colors.HexColor("#1A0F26")
_MUTED = colors.HexColor("#5E5569")
_BORDER = colors.HexColor("#D7D2CB")
_SURFACE = colors.HexColor("#F6F4F0")

_FONTS_REGISTERED = False
_ARABIC_FONT = "Helvetica"
_ARABIC_FONT_BOLD = "Helvetica-Bold"


def _ensure_fonts() -> tuple[str, str]:
    global _FONTS_REGISTERED, _ARABIC_FONT, _ARABIC_FONT_BOLD
    if _FONTS_REGISTERED:
        return _ARABIC_FONT, _ARABIC_FONT_BOLD
    _FONTS_REGISTERED = True

    reg_path = _FONTS_DIR / "Amiri-Regular.ttf"
    bold_path = _FONTS_DIR / "Amiri-Bold.ttf"
    if reg_path.is_file():
        try:
            pdfmetrics.registerFont(TTFont("FormsAmiri", str(reg_path)))
            _ARABIC_FONT = "FormsAmiri"
            if bold_path.is_file():
                pdfmetrics.registerFont(TTFont("FormsAmiri-Bold", str(bold_path)))
                _ARABIC_FONT_BOLD = "FormsAmiri-Bold"
            else:
                _ARABIC_FONT_BOLD = "FormsAmiri"
        except Exception:
            pass
    return _ARABIC_FONT, _ARABIC_FONT_BOLD


def _shape(text: str) -> str:
    if not text:
        return ""
    if not any("\u0600" <= ch <= "\u06FF" or "\u0750" <= ch <= "\u077F" for ch in text):
        return text
    try:
        import arabic_reshaper
        from bidi.algorithm import get_display

        return get_display(arabic_reshaper.reshape(text))
    except Exception:
        return text


def _esc(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def generate_submission_receipt_pdf(
    form: Form,
    schema_snapshot: dict[str, Any],
    submission: FormSubmission,
    lang: str = "en",
) -> bytes:
    """Render a crisp, branded PDF confirmation receipt for a single submission."""
    is_ar = lang == "ar"
    font_reg, font_bold = _ensure_fonts()
    align = TA_RIGHT if is_ar else TA_LEFT

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=resolve_text(form.title, lang) or "Form Receipt",
    )

    title_style = ParagraphStyle(
        "ReceiptTitle",
        fontName=font_bold,
        fontSize=18,
        leading=24,
        textColor=_BRAND_DARK,
        alignment=align,
    )
    sub_style = ParagraphStyle(
        "ReceiptSub",
        fontName=font_reg,
        fontSize=9.5,
        leading=14,
        textColor=_MUTED,
        alignment=align,
    )
    label_style = ParagraphStyle(
        "ReceiptLabel",
        fontName=font_bold,
        fontSize=9,
        leading=13,
        textColor=_MUTED,
        alignment=align,
    )
    val_style = ParagraphStyle(
        "ReceiptVal",
        fontName=font_reg,
        fontSize=10.5,
        leading=15,
        textColor=_BRAND_DARK,
        alignment=align,
    )

    story: list[Any] = []

    if _LOGO_PATH.is_file():
        try:
            logo = Image(str(_LOGO_PATH), width=38 * mm, height=11 * mm, kind="proportional")
            logo.hAlign = "RIGHT" if is_ar else "LEFT"
            story.append(logo)
            story.append(Spacer(1, 5 * mm))
        except Exception:
            pass

    heading = _shape(
        "إيصال استلام النموذج" if is_ar else "Submission Receipt"
    )
    story.append(Paragraph(_esc(heading), title_style))
    form_title = resolve_text(form.title, lang) or form.slug
    story.append(Paragraph(_esc(_shape(form_title)), sub_style))
    story.append(Spacer(1, 4 * mm))
    story.append(HRFlowable(width="100%", thickness=1, color=_BRAND_PURPLE))
    story.append(Spacer(1, 5 * mm))

    submitted_at_str = (
        submission.submitted_at.strftime("%Y-%m-%d %H:%M UTC")
        if submission.submitted_at
        else ""
    )
    meta_rows = [
        [
            Paragraph(_esc(_shape("معرف الإجابة" if is_ar else "Submission ID")), label_style),
            Paragraph(_esc(str(submission.id)), val_style),
        ],
        [
            Paragraph(_esc(_shape("تاريخ الإرسال" if is_ar else "Submitted At")), label_style),
            Paragraph(_esc(submitted_at_str), val_style),
        ],
        [
            Paragraph(_esc(_shape("اللغة" if is_ar else "Language")), label_style),
            Paragraph(_esc((submission.submitted_language or lang).upper()), val_style),
        ],
    ]
    if is_ar:
        meta_rows = [list(reversed(r)) for r in meta_rows]
    meta_tbl = Table(meta_rows, colWidths=[125 * mm, 49 * mm] if is_ar else [49 * mm, 125 * mm])
    meta_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), _SURFACE),
                ("BOX", (0, 0), (-1, -1), 0.6, _BORDER),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, _BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(meta_tbl)
    story.append(Spacer(1, 5 * mm))

    # Optional Payment Summary card
    payment = (submission.computed or {}).get("payment") if isinstance(submission.computed, dict) else None
    if isinstance(payment, dict):
        pay_status_raw = str(payment.get("status") or "").lower()
        status_map_ar = {
            "paid": "مدفوع",
            "pending": "بانتظار الدفع",
            "expired": "منتهي الصلاحية",
            "refunded": "مسترد",
        }
        status_map_en = {
            "paid": "Paid",
            "pending": "Pending",
            "expired": "Expired",
            "refunded": "Refunded",
        }
        pay_status_label = (status_map_ar if is_ar else status_map_en).get(pay_status_raw, pay_status_raw)
        cur_str = str(payment.get("currency") or "AED").upper()
        is_3dec = cur_str in ("KWD", "BHD", "OMR")

        def _fmt_amt(raw_v: Any) -> str:
            try:
                num = float(raw_v)
                if num.is_integer():
                    return str(int(num))
                return f"{num:.3f}" if is_3dec else f"{num:.2f}"
            except (TypeError, ValueError):
                return str(raw_v)

        amt_str = _fmt_amt(payment.get("amount", 0))
        pay_rows = [
            [
                Paragraph(_esc(_shape("المبلغ" if is_ar else "Payment Amount")), label_style),
                Paragraph(
                    _esc(f"{amt_str} {cur_str}"),
                    ParagraphStyle(
                        "PayAmtVal",
                        fontName=font_bold,
                        fontSize=11,
                        leading=15,
                        textColor=_BRAND_PURPLE,
                        alignment=align,
                    ),
                ),
            ],
            [
                Paragraph(_esc(_shape("حالة الدفع" if is_ar else "Payment Status")), label_style),
                Paragraph(_esc(_shape(pay_status_label)), val_style),
            ],
        ]
        tax_amt_raw = payment.get("tax_amount")
        tax_mode_raw = str(payment.get("tax_mode") or "none")
        if tax_amt_raw and float(tax_amt_raw) > 0 and tax_mode_raw in ("exclusive", "inclusive"):
            t_lbl = str(payment.get("tax_label") or ("ضريبة القيمة المضافة" if is_ar else "VAT"))
            t_rate = payment.get("tax_rate")
            rate_part = f" ({float(t_rate):g}%)" if t_rate is not None else ""
            row_title = (
                (f"يشمل {t_lbl}{rate_part}" if is_ar else f"Includes {t_lbl}{rate_part}")
                if tax_mode_raw == "inclusive"
                else f"{t_lbl}{rate_part}"
            )
            pay_rows.insert(
                1,
                [
                    Paragraph(_esc(_shape(row_title)), label_style),
                    Paragraph(_esc(f"{_fmt_amt(tax_amt_raw)} {cur_str}"), val_style),
                ],
            )
        pi_id = payment.get("payment_intent_id")
        if pi_id:
            pay_rows.append(
                [
                    Paragraph(_esc(_shape("مرجع الدفع" if is_ar else "Payment Reference")), label_style),
                    Paragraph(_esc(str(pi_id)), val_style),
                ]
            )
        if is_ar:
            pay_rows = [list(reversed(r)) for r in pay_rows]
        pay_tbl = Table(pay_rows, colWidths=[125 * mm, 49 * mm] if is_ar else [49 * mm, 125 * mm])
        pay_tbl.setStyle(
            TableStyle(
                [
                    ("BOX", (0, 0), (-1, -1), 0.9, _BRAND_PURPLE),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, _BORDER),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story.append(pay_tbl)
        story.append(Spacer(1, 5 * mm))

    # Optional Quiz Score card
    quiz = (submission.computed or {}).get("quiz") if isinstance(submission.computed, dict) else None
    if isinstance(quiz, dict):
        score_text = f"{quiz.get('score', 0)} / {quiz.get('max_score', 0)} ({quiz.get('percentage', 0)}%)"
        passed = quiz.get("passed")
        status_label = ""
        if passed is True:
            status_label = "ناجح" if is_ar else "Passed"
        elif passed is False:
            status_label = "لم يجتز" if is_ar else "Not Passed"
        score_row = [
            Paragraph(_esc(_shape("النتيجة" if is_ar else "Score")), label_style),
            Paragraph(
                _esc(_shape(f"{score_text}  {status_label}".strip())),
                ParagraphStyle(
                    "ScoreVal",
                    fontName=font_bold,
                    fontSize=12,
                    leading=16,
                    textColor=_BRAND_PURPLE,
                    alignment=align,
                ),
            ),
        ]
        if is_ar:
            score_row = list(reversed(score_row))
        score_tbl = Table([score_row], colWidths=[125 * mm, 49 * mm] if is_ar else [49 * mm, 125 * mm])
        score_tbl.setStyle(
            TableStyle(
                [
                    ("BOX", (0, 0), (-1, -1), 0.9, _BRAND_PURPLE),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                    ("TOPPADDING", (0, 0), (-1, -1), 7),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        story.append(score_tbl)
        story.append(Spacer(1, 5 * mm))

    # Formatted answers table
    blocks = [
        b
        for b in ((schema_snapshot or {}).get("blocks") or [])
        if isinstance(b, dict) and b.get("type") in INPUT_BLOCK_TYPES and b.get("type") != "hidden"
    ]
    answers = submission.answers or {}
    answer_rows: list[list[Any]] = []
    for block in blocks:
        q_label = resolve_text(block.get("label"), lang) or block.get("key") or block["id"]
        formatted = _format_cell_value(block, answers.get(block["id"]), lang) or "—"
        formatted_html = _esc(_shape(formatted)).replace("\n", "<br/>")
        pair = [
            Paragraph(_esc(_shape(q_label)), label_style),
            Paragraph(formatted_html, val_style),
        ]
        answer_rows.append(list(reversed(pair)) if is_ar else pair)

    if answer_rows:
        ans_tbl = Table(answer_rows, colWidths=[116 * mm, 58 * mm] if is_ar else [58 * mm, 116 * mm])
        ans_tbl.setStyle(
            TableStyle(
                [
                    ("LINEBELOW", (0, 0), (-1, -1), 0.5, _BORDER),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story.append(ans_tbl)

    doc.build(story)
    return buf.getvalue()
