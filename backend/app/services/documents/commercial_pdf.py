"""ReportLab PDF renderer matching SpacePoint FZC's official Word (.docx)
Quotation, Tax Invoice, and Payment Receipt templates.

Uses SpacePoint's official LetterheadCanvas (#231134 top banner, SPACE. logo,
footer with copyright / https://www.spacepoint.ae / "Page X of Y"), crisp
Word TableGrid styling, authentic CEO signature, and authentic Arabic+English
SpacePoint FZC round company stamp.
"""

from __future__ import annotations

import io
import re
from datetime import date
from decimal import Decimal
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image as RLImage,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.models.inventory.commercial_document import CommercialDocument
from app.services.documents.letterhead import BOTTOM_MARGIN, TOP_MARGIN, LetterheadCanvas

BLACK = colors.black
GRID_BLACK = colors.HexColor("#222222")

_ONES = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]
_SCALES = [(1_000_000_000, "Billion"), (1_000_000, "Million"), (1_000, "Thousand")]


def _int_to_words(n: int) -> str:
    if n == 0:
        return "Zero"
    parts: list[str] = []
    for factor, label in _SCALES:
        if n >= factor:
            chunk, n = divmod(n, factor)
            parts.append(f"{_under_thousand(chunk)} {label}")
    if n > 0:
        parts.append(_under_thousand(n))
    return " ".join(parts)


def _under_thousand(n: int) -> str:
    words: list[str] = []
    hundreds, rem = divmod(n, 100)
    if hundreds:
        words.append(f"{_ONES[hundreds]} Hundred")
        if rem:
            words.append("and")
    if rem >= 20:
        tens, ones = divmod(rem, 10)
        words.append(_TENS[tens])
        if ones:
            words.append(_ONES[ones])
    elif rem > 0:
        words.append(_ONES[rem])
    return " ".join(words)


def aed_to_words(amount: Decimal | float | int) -> str:
    """Convert a monetary AED amount into UAE Dirhams/Fils English words."""
    q = Decimal(str(amount or 0)).quantize(Decimal("0.01"))
    if q < 0:
        q = abs(q)
    whole = int(q)
    fils = int((q - whole) * 100)
    dirham_label = "Dirham" if whole == 1 else "Dirhams"
    whole_words = f"{_int_to_words(whole)} {dirham_label}"
    if fils > 0:
        fils_label = "Fil" if fils == 1 else "Fils"
        return f"{whole_words} and {_int_to_words(fils)} {fils_label} Only."
    return f"{whole_words} Only."


def _fmt_date(d: date | None) -> str:
    if d is None:
        return "—"
    return f"{d.day} {d.strftime('%B %Y')}"


def _fmt_amount(v: Decimal | float | int | None) -> str:
    """Match official Word templates: whole numbers without .00, decimals when non-zero."""
    num = Decimal(str(v or 0)).quantize(Decimal("0.01"))
    if num == int(num):
        return f"{int(num):,}"
    return f"{num:,.2f}"


def _fmt_qty(v: Decimal | float | int | None) -> str:
    num = Decimal(str(v or 0))
    if num == int(num):
        return str(int(num))
    return f"{num.normalize():f}"


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    safe = escape(text or "").replace("\n", "<br/>")
    return Paragraph(safe, style)


def _scaled_image(raw: bytes | None, *, max_w: float, max_h: float) -> RLImage | None:
    if not raw:
        return None
    try:
        from PIL import Image as PILImage

        im = PILImage.open(io.BytesIO(raw))
        iw, ih = im.size
        if iw <= 0 or ih <= 0:
            return None
        scale = min(max_w / float(iw), max_h / float(ih))
        return RLImage(io.BytesIO(raw), width=iw * scale, height=ih * scale)
    except Exception:
        return None


def _doc_heading_meta(doc_type: str) -> tuple[str, str, str, str]:
    if doc_type == "invoice":
        return "Tax Invoice", "Invoice No.", "Valid Until", "Bill To"
    if doc_type == "receipt":
        return "Payment Receipt", "Receipt No.", "Payment Date", "Received From"
    return "QUOTATION", "Quotation Ref:", "Valid Until", "To"


def _render_terms_flowables(
    terms_text: str,
    *,
    client_display: str,
    doc_number: str,
    doc_type: str,
    s_body: ParagraphStyle,
    s_bold: ParagraphStyle,
    s_clause_hdr: ParagraphStyle,
    s_clause_body: ParagraphStyle,
) -> list:
    """Render Terms & Conditions matching the official Word numbered clause format."""
    filled = (terms_text or "").replace("{client_name}", client_display).replace(
        "{doc_number}", doc_number
    )
    flowables: list = []

    if doc_type == "invoice":
        flowables.append(Paragraph(f"<b>Applicable to Invoice No. {escape(doc_number)}</b>", s_bold))
        flowables.append(Spacer(1, 5))

    blocks = [b.strip() for b in re.split(r"\n\s*\n", filled) if b.strip()]
    numbered_re = re.compile(r"^(\d+\.\s+.+?)(?:\n(.*))?$", re.DOTALL)

    for block in blocks:
        m = numbered_re.match(block)
        if m:
            hdr_line = m.group(1).strip()
            body_lines = (m.group(2) or "").strip()
            clause_parts: list = [Paragraph(f"<b>{escape(hdr_line)}</b>", s_clause_hdr)]
            if body_lines:
                clause_parts.append(_p(body_lines, s_clause_body))
            clause_parts.append(Spacer(1, 4))
            flowables.append(KeepTogether(clause_parts))
        else:
            flowables.append(_p(block, s_body))
            flowables.append(Spacer(1, 5))
    return flowables


def render_commercial_pdf(
    doc: CommercialDocument,
    issuer: dict,
    *,
    signature_bytes: bytes | None = None,
    stamp_bytes: bytes | None = None,
) -> bytes:
    """Render a Quotation, Tax Invoice, or Payment Receipt matching SpacePoint's official DOCX."""
    buf = io.BytesIO()
    page_w, _ = A4
    margin_x = 22 * mm
    # ReportLab SimpleDocTemplate frames apply 6pt left/right padding by default,
    # so matching content_w to (page_w - 2*margin_x - 12) aligns every Table edge
    # to the exact same x-coordinate as standalone Paragraphs.
    content_w = page_w - 2 * margin_x - 12

    pdf = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=TOP_MARGIN + 6,
        bottomMargin=BOTTOM_MARGIN + 6,
        title=f"{doc.doc_number} - {doc.client_name}",
    )

    styles = getSampleStyleSheet()
    s_doc_title = ParagraphStyle(
        "sp_doc_title",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=14,
        leading=19,
        alignment=1,
        textColor=BLACK,
    )
    s_body = ParagraphStyle(
        "sp_body",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=10.5,
        leading=16.5,
        textColor=BLACK,
    )
    s_meta_line = ParagraphStyle(
        "sp_meta_line",
        parent=s_body,
        leading=16,
        spaceAfter=4,
    )
    s_bold = ParagraphStyle(
        "sp_bold",
        parent=s_body,
        fontName="Helvetica-Bold",
    )
    s_meta_bold = ParagraphStyle(
        "sp_meta_bold",
        parent=s_bold,
        leading=16,
        spaceAfter=4,
    )
    s_italic = ParagraphStyle(
        "sp_italic",
        parent=s_body,
        fontName="Helvetica-Oblique",
        fontSize=9.5,
        leading=14,
    )
    s_doc_heading = ParagraphStyle(
        "sp_doc_heading",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=14.5,
        leading=18,
        spaceAfter=5,
        textColor=BLACK,
    )
    s_th = ParagraphStyle(
        "sp_th",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=9.5,
        leading=13,
        textColor=BLACK,
    )
    s_td = ParagraphStyle(
        "sp_td",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13.5,
        textColor=BLACK,
    )
    s_td_bold = ParagraphStyle(
        "sp_td_bold",
        parent=s_td,
        fontName="Helvetica-Bold",
    )
    s_section_hdr = ParagraphStyle(
        "sp_sec_hdr",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=11,
        leading=16,
        textColor=BLACK,
    )
    s_bullet = ParagraphStyle(
        "sp_bullet",
        parent=s_body,
        leftIndent=16,
        firstLineIndent=-11,
        leading=17,
        spaceAfter=3,
    )
    s_clause_hdr = ParagraphStyle(
        "sp_clause_hdr",
        parent=s_body,
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=15,
        leftIndent=8,
        spaceAfter=2,
    )
    s_clause_body = ParagraphStyle(
        "sp_clause_body",
        parent=s_body,
        fontSize=9.8,
        leading=14.8,
        leftIndent=20,
    )

    heading, ref_label, due_label, recipient_label = _doc_heading_meta(doc.doc_type)
    story: list = []

    # 1. Centered Document Title (Comment #0: Workshop or Program)
    if doc.title and doc.title.strip():
        story.append(Paragraph(escape(doc.title.strip()), s_doc_title))
        story.append(Spacer(1, 12))

    # 2. Top Issuer (Left) + Document Type & Reference (Right, left-aligned at exact same x)
    issuer_addr_lines = [
        ln.strip()
        for ln in (issuer.get("address") or "Block B -B45-111, SRTIP\nSharjah, United Arab Emirates").splitlines()
        if ln.strip()
    ]
    issuer_email = (issuer.get("email") or "info@spacepoint.ae").strip()
    issuer_trn = (issuer.get("trn") or "105112662900003").strip()

    left_issuer_flow: list = [
        Paragraph(f"<b>{escape(issuer.get('company_name') or 'SpacePoint FZC')}</b>", s_meta_bold),
    ]
    for addr_ln in issuer_addr_lines:
        left_issuer_flow.append(Paragraph(escape(addr_ln), s_meta_line))
    if issuer_email and doc.doc_type != "invoice":
        left_issuer_flow.append(
            Paragraph(
                f"Email: <font color='#0563C1'><u>{escape(issuer_email)}</u></font>",
                s_meta_line,
            )
        )
    if issuer_trn:
        left_issuer_flow.append(
            Paragraph(f"Tax Registration Number (TRN): {escape(issuer_trn)}", s_meta_line)
        )

    right_doc_lines = [
        Paragraph(escape(heading), s_doc_heading),
        Paragraph(f"<b>{escape(ref_label)} {escape(doc.doc_number)}</b>", s_meta_bold),
    ]

    col_left_w = content_w * 0.60
    col_right_w = content_w * 0.40

    top_tbl = Table(
        [[left_issuer_flow, right_doc_lines]],
        colWidths=[col_left_w, col_right_w],
        hAlign="LEFT",
    )
    top_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(top_tbl)
    story.append(Spacer(1, 16))

    # 3. Recipient ("Bill To" / "To") + Issue & Valid Until Dates (starting at exact client line & x)
    client_display = (doc.client_organization_name or doc.client_name or "").strip()
    left_client_flow: list = []
    if doc.client_organization_name:
        left_client_flow.append(Paragraph(f"<b>{escape(doc.client_organization_name)}</b>", s_meta_bold))
        if (
            doc.client_name
            and doc.client_name.strip().lower() != doc.client_organization_name.strip().lower()
        ):
            left_client_flow.append(Paragraph(f"Attn: {escape(doc.client_name)}", s_meta_line))
    elif doc.client_name:
        left_client_flow.append(Paragraph(f"<b>{escape(doc.client_name)}</b>", s_meta_bold))

    if doc.client_address:
        for addr_ln in [ln.strip() for ln in doc.client_address.splitlines() if ln.strip()]:
            left_client_flow.append(Paragraph(escape(addr_ln), s_meta_line))
    if doc.client_email:
        left_client_flow.append(Paragraph(escape(doc.client_email), s_meta_line))
    if doc.client_phone:
        left_client_flow.append(Paragraph(escape(doc.client_phone), s_meta_line))

    right_date_flow: list = [
        Paragraph(f"<b>Date Issued: {escape(_fmt_date(doc.issue_date))}</b>", s_meta_bold),
    ]
    if doc.due_or_valid_date is not None:
        right_date_flow.append(
            Paragraph(
                f"<b>{escape(due_label)}: {escape(_fmt_date(doc.due_or_valid_date))}</b>",
                s_meta_bold,
            )
        )
    if doc.doc_type == "receipt":
        if doc.payment_method:
            right_date_flow.append(
                Paragraph(f"<b>Payment Method:</b> {escape(doc.payment_method)}", s_meta_line)
            )
        if doc.payment_reference:
            right_date_flow.append(
                Paragraph(f"<b>Reference:</b> {escape(doc.payment_reference)}", s_meta_line)
            )

    story.append(Paragraph(f"<b>{escape(recipient_label)}</b>", s_meta_bold))
    story.append(Spacer(1, 2))

    client_tbl = Table(
        [[left_client_flow, right_date_flow]],
        colWidths=[col_left_w, col_right_w],
        hAlign="LEFT",
    )
    client_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(client_tbl)

    # Comment #7: "<Name of customer> Tax Registration Number (TRN): <TRN>"
    if doc.client_trn:
        story.append(Spacer(1, 4))
        trn_prefix = f"{escape(client_display)} " if client_display else ""
        story.append(
            Paragraph(
                f"{trn_prefix}Tax Registration Number (TRN): {escape(doc.client_trn)}",
                s_meta_line,
            )
        )

    story.append(Spacer(1, 14))

    # 4. Intro Sentence (Comment #8)
    if doc.intro_text:
        story.append(_p(doc.intro_text, s_body))
        story.append(Spacer(1, 12))

    # 5. Official 8-Column Word TableGrid (clean black grid, no colored fills)
    has_vat = Decimal(str(doc.vat_amount_aed or 0)) > 0 or any(
        Decimal(str(ln.vat_rate_pct or 0)) > 0 for ln in (doc.lines or [])
    )

    col_widths = [
        content_w * 0.13,  # Item
        content_w * 0.28,  # Description
        content_w * 0.06,  # Qty
        content_w * 0.11,  # Rate (AED)
        content_w * 0.11,  # Total Amount (AED)
        content_w * 0.07,  # Vat Rate
        content_w * 0.11,  # Vat Amount
        content_w * 0.13,  # Total Amount Including VAT
    ]

    table_data: list[list] = [
        [
            Paragraph("Item", s_th),
            Paragraph("Description", s_th),
            Paragraph("Qty", s_th),
            Paragraph("Rate (AED)", s_th),
            Paragraph("Total Amount (AED)", s_th),
            Paragraph("Vat Rate", s_th),
            Paragraph("Vat Amount", s_th),
            Paragraph("Total Amount Including VAT", s_th),
        ]
    ]

    for ln in doc.lines or []:
        qty = Decimal(str(ln.quantity or 1))
        unit = Decimal(str(ln.unit_price_aed or 0))
        disc = Decimal(str(ln.discount_aed or 0))
        vat_pct = Decimal(str(ln.vat_rate_pct or 0))

        # Match Bolt Consultancy quotation: strikethrough original rate if discounted
        if disc > 0 and qty > 0:
            net_unit = max(Decimal("0"), unit - (disc / qty))
            rate_html = (
                f"<strike>{escape(_fmt_amount(unit))}</strike><br/>{escape(_fmt_amount(net_unit))}"
            )
        else:
            rate_html = escape(_fmt_amount(unit))

        vat_rate_str = f"{_fmt_qty(vat_pct)}%"
        table_data.append(
            [
                _p(ln.title, s_td),
                _p(ln.description or "", s_td),
                Paragraph(escape(_fmt_qty(qty)), s_td),
                Paragraph(rate_html, s_td),
                Paragraph(escape(_fmt_amount(ln.line_subtotal_aed)), s_td),
                Paragraph(escape(vat_rate_str), s_td),
                Paragraph(escape(_fmt_amount(ln.line_vat_aed)), s_td),
                Paragraph(escape(_fmt_amount(ln.line_total_aed)), s_td),
            ]
        )

    line_end_idx = len(table_data) - 1

    # Summary rows inside the same official table grid
    subtotal_row_idx = len(table_data)
    table_data.append(
        [
            "",
            "",
            "",
            Paragraph("Sub Total", s_td_bold),
            Paragraph(escape(_fmt_amount(doc.subtotal_aed)), s_td_bold),
            "",
            "",
            "",
        ]
    )

    vat_row_idx: int | None = None
    if has_vat:
        vat_row_idx = len(table_data)
        vat_label = f"VAT {_fmt_qty(doc.vat_rate_pct or Decimal('5'))}%"
        table_data.append(
            [
                "",
                "",
                "",
                Paragraph(escape(vat_label), s_td_bold),
                "",
                "",
                Paragraph(escape(_fmt_amount(doc.vat_amount_aed)), s_td_bold),
                "",
            ]
        )

    words_row_idx = len(table_data)
    words_str = aed_to_words(doc.total_aed)
    table_data.append(
        [
            Paragraph(f"Total (AED): {escape(words_str)}", s_td_bold),
            "",
            "",
            "",
            "",
            "",
            "",
            Paragraph(escape(_fmt_amount(doc.total_aed)), s_td_bold),
        ]
    )

    tbl_style_cmds = [
        ("GRID", (0, 0), (-1, line_end_idx), 0.6, GRID_BLACK),
        ("GRID", (3, subtotal_row_idx), (-1, subtotal_row_idx), 0.6, GRID_BLACK),
        ("BOX", (0, words_row_idx), (-1, words_row_idx), 0.6, GRID_BLACK),
        ("LINEBEFORE", (7, words_row_idx), (7, words_row_idx), 0.6, GRID_BLACK),
        ("SPAN", (0, words_row_idx), (6, words_row_idx)),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]
    if vat_row_idx is not None:
        tbl_style_cmds.append(("GRID", (3, vat_row_idx), (-1, vat_row_idx), 0.6, GRID_BLACK))

    items_tbl = Table(table_data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
    items_tbl.setStyle(TableStyle(tbl_style_cmds))
    story.append(items_tbl)
    story.append(Spacer(1, 14))

    # 6. Grand Total Line (exact official wording)
    story.append(
        Paragraph(
            f"<b>Grand Total: {escape(doc.currency or 'AED')} {escape(_fmt_amount(doc.total_aed))}</b>",
            s_section_hdr,
        )
    )
    if has_vat:
        story.append(
            Paragraph(
                f"Including {_fmt_qty(doc.vat_rate_pct or Decimal('5'))}% VAT",
                s_italic,
            )
        )
    story.append(Spacer(1, 10))

    # 7. Payment Terms & WIO Bank Details ("To be paid to:")
    if doc.payment_terms:
        story.append(Paragraph("Payment Terms", s_section_hdr))
        story.append(Spacer(1, 3))
        story.append(_p(doc.payment_terms, s_body))
        story.append(Spacer(1, 8))

    if doc.include_bank_details and doc.doc_type != "receipt":
        story.append(Paragraph("To be paid to:", s_bold))
        story.append(Spacer(1, 3))
        bank_bullets = [
            f"•  Bank Name: {issuer.get('bank_name') or 'WIO Bank'}",
            f"•  Account holder: {issuer.get('bank_account_holder') or 'SPACEPOINT FZC'}",
            f"•  IBAN: {issuer.get('bank_iban') or 'AE080860000009500271494'}",
            f"•  Account Number: {issuer.get('bank_account_number') or '9500271494'}",
            f"•  BIC/SWIFT: {issuer.get('bank_swift') or 'WIOBAEADXXX'}",
        ]
        for b in bank_bullets:
            story.append(Paragraph(escape(b), s_bullet))
        story.append(Spacer(1, 10))

    # 8. Terms & Conditions (with auto-substituted client name + numbered headings)
    if doc.terms_conditions:
        story.append(Paragraph("Terms &amp; Conditions", s_section_hdr))
        story.append(Spacer(1, 4))
        story.extend(
            _render_terms_flowables(
                doc.terms_conditions,
                client_display=client_display or "the Client",
                doc_number=doc.doc_number,
                doc_type=doc.doc_type,
                s_body=s_body,
                s_bold=s_bold,
                s_clause_hdr=s_clause_hdr,
                s_clause_body=s_clause_body,
            )
        )
        story.append(Spacer(1, 8))

    # 9. Authentic Signatory & Official Stamp Block (matches quotation_p2.png exactly!)
    sig_img = _scaled_image(signature_bytes, max_w=42 * mm, max_h=13 * mm) if doc.include_signature else None
    stamp_img = _scaled_image(stamp_bytes, max_w=34 * mm, max_h=34 * mm) if doc.include_stamp else None

    sig_name = issuer.get("signatory_name") or "Abdullah Alsalmani"
    sig_title = issuer.get("signatory_title") or "CEO & Co-Founder"
    sig_company = issuer.get("company_name") or "SpacePoint FZC"

    left_sign_flowables: list = [
        Paragraph("<b>Issued By</b>", s_section_hdr),
        Spacer(1, 8),
        Paragraph(f"<b>{escape(sig_name)}</b>", s_meta_bold),
        Paragraph(escape(sig_title), s_meta_line),
        Paragraph(escape(sig_company), s_meta_line),
    ]

    if sig_img is not None:
        sig_row = Table(
            [[Paragraph("Signature:", s_body), sig_img]],
            colWidths=[22 * mm, 46 * mm],
            hAlign="LEFT",
        )
        sig_row.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                    ("TOPPADDING", (0, 0), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ]
            )
        )
        left_sign_flowables.append(Spacer(1, 4))
        left_sign_flowables.append(sig_row)
    else:
        left_sign_flowables.append(Paragraph("Signature:", s_meta_line))

    sign_block_tbl = Table(
        [[left_sign_flowables, stamp_img if stamp_img is not None else ""]],
        colWidths=[content_w * 0.50, content_w * 0.50],
        hAlign="LEFT",
    )
    sign_block_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ALIGN", (1, 0), (1, 0), "LEFT"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(KeepTogether([Spacer(1, 6), sign_block_tbl]))

    pdf.build(story, canvasmaker=LetterheadCanvas)
    return buf.getvalue()
