"""Modular Independent Contractor Agreement (SP-ICA-YYYY-NNN) DOCX -> PDF generator.

Template: app/static/templates/docx/independent_contractor_agreement.docx
Supports Schedule A (Business Development Consultant), Schedule B (Facilitator),
or both, slicing unused schedules cleanly by heading text while keeping the
entire legal agreement intact inside the template.
"""

from __future__ import annotations

import copy
import io
from datetime import date
from pathlib import Path
from typing import Any

from docx import Document
from docx.shared import Emu

from app.services.documents.contract import _libreoffice_to_pdf, format_contract_date
from app.services.documents.signature_block import decode_signature

_TEMPLATE = (
    Path(__file__).parent.parent.parent
    / "static"
    / "templates"
    / "docx"
    / "independent_contractor_agreement.docx"
)
_BRANDING_DIR = Path(__file__).parent.parent.parent / "static" / "branding"
_SIG_WIDTH = Emu(1_514_475)

# Row order of Table 3 ("Documents to collect before the Effective Date")
COMPLIANCE_TABLE_KEYS = [
    "passport_eid",
    "freelance_permit",
    "residence_proof",
    "vat_certificate",
    "good_conduct",
    "safeguarding_briefing",
]


def _load_ceo_signature_bytes() -> bytes | None:
    for fname in ("ceo_signature.png", "admin_signature.png"):
        p = _BRANDING_DIR / fname
        if p.exists():
            return p.read_bytes()
    return None


def _replace_in_paragraph(para, replacements: dict[str, str]) -> None:
    """Replace bracketed tokens across possibly split runs and strip yellow highlight."""
    if not para.runs:
        return
    for token, value in replacements.items():
        while True:
            full_text = "".join(r.text for r in para.runs)
            idx = full_text.find(token)
            if idx == -1:
                break
            end = idx + len(token)

            pos = 0
            first_hit = True
            for r in para.runs:
                r_len = len(r.text)
                r_start = pos
                r_end = pos + r_len
                pos = r_end
                if r_end <= idx or r_start >= end:
                    continue

                local_start = max(0, idx - r_start)
                local_end = min(r_len, end - r_start)
                prefix = r.text[:local_start]
                suffix = r.text[local_end:]
                if first_hit:
                    r.text = prefix + value + suffix
                    first_hit = False
                else:
                    r.text = prefix + suffix
                r.font.highlight_color = None

    # Ensure no leftover highlight color on runs inside filled lines
    for r in para.runs:
        if r.font.highlight_color is not None:
            r.font.highlight_color = None


def _replace_all_text(doc: Document, replacements: dict[str, str]) -> None:
    for p in doc.paragraphs:
        if any(k in p.text for k in replacements):
            _replace_in_paragraph(p, replacements)
    for tbl in doc.tables:
        for row in tbl.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    if any(k in p.text for k in replacements):
                        _replace_in_paragraph(p, replacements)


def _set_cell_text_preserving_style(cell, new_text: str) -> None:
    if not cell.paragraphs:
        cell.text = new_text
        return
    p = cell.paragraphs[0]
    if p.runs:
        p.runs[0].text = new_text
        p.runs[0].font.highlight_color = None
        for r in p.runs[1:]:
            r.text = ""
            r.font.highlight_color = None
    else:
        p.text = new_text
    for extra in cell.paragraphs[1:]:
        extra.text = ""


def _inject_signature_into_cell(
    cell,
    *,
    signature_bytes: bytes | None,
    date_str: str | None,
) -> None:
    for p in cell.paragraphs:
        txt = p.text
        if txt.strip().startswith("Signature:") and signature_bytes:
            if p.runs:
                p.runs[0].text = "Signature: "
                for r in p.runs[1:]:
                    r.text = ""
            else:
                p.text = "Signature: "
            pic_run = p.add_run()
            pic_run.add_picture(io.BytesIO(signature_bytes), width=_SIG_WIDTH)
        elif txt.strip().startswith("Date:") and date_str:
            _set_paragraph_line(p, f"Date: {date_str}")


def _set_paragraph_line(p, new_text: str) -> None:
    if p.runs:
        p.runs[0].text = new_text
        p.runs[0].font.highlight_color = None
        for r in p.runs[1:]:
            r.text = ""
            r.font.highlight_color = None
    else:
        p.text = new_text


def _has_page_break(el) -> bool:
    xml = el.xml
    return ("pageBreakBefore" in xml) or ('w:type="page"' in xml)


def _slice_unused_schedules(doc: Document, active_schedules: set[str]) -> None:
    """Remove Schedule A and/or Schedule B XML sections when not ticked."""
    body = doc.element.body
    children = list(body)

    def _find_schedule_start(prefix: str) -> int | None:
        for idx, el in enumerate(children):
            if el.tag.endswith("}p"):
                txt = "".join(el.itertext()).strip()
                if txt.startswith(prefix):
                    # Include an empty page-break paragraph immediately preceding it
                    if idx > 0 and children[idx - 1].tag.endswith("}p"):
                        prev_txt = "".join(children[idx - 1].itertext()).strip()
                        if not prev_txt and _has_page_break(children[idx - 1]):
                            return idx - 1
                    return idx
        return None

    idx_a = _find_schedule_start("Schedule A:")
    idx_b = _find_schedule_start("Schedule B:")
    sect_idx = next(
        (i for i, el in enumerate(children) if el.tag.endswith("}sectPr")),
        len(children),
    )

    to_remove: list[Any] = []
    if "B" not in active_schedules and idx_b is not None:
        to_remove.extend(children[idx_b:sect_idx])
    if "A" not in active_schedules and idx_a is not None:
        end_a = idx_b if idx_b is not None else sect_idx
        to_remove.extend(children[idx_a:end_a])

    for el in to_remove:
        if el.getparent() is body:
            body.remove(el)


def generate_contractor_agreement_pdf(
    *,
    ref_number: str,
    effective_date: date,
    schedules: list[str],
    full_legal_name: str,
    nationality: str | None = None,
    id_type: str | None = None,
    id_number: str | None = None,
    residential_address: str | None = None,
    country: str | None = None,
    email: str,
    mobile: str | None = None,
    photo_consent: bool | None = None,
    compliance_checks: dict[str, Any] | None = None,
    table_documents: list[dict[str, Any]] | None = None,
    contractor_signature_b64: str | None = None,
) -> bytes:
    """Render Independent Contractor Agreement DOCX for active schedules -> PDF."""
    doc = Document(str(_TEMPLATE))
    active = {s.upper() for s in schedules if s.upper() in ("A", "B")} or {"A"}
    eff_str = format_contract_date(effective_date)

    if active == {"A", "B"}:
        schedules_label = "Schedule A and Schedule B"
    elif active == {"B"}:
        schedules_label = "Schedule B"
    else:
        schedules_label = "Schedule A"

    id_type_label = "Emirates ID" if id_type == "emirates_id" else "Passport"
    addr_parts = [p.strip() for p in (residential_address, country) if p and p.strip()]
    addr_country = ", ".join(addr_parts) if addr_parts else "—"

    replacements = {
        "[SP-ICA-YYYY-NNN]": ref_number,
        "[DD Month YYYY]": eff_str,
        "[Contractor full legal name]": full_legal_name,
        "[Full legal name]": full_legal_name,
        "[nationality]": (nationality or "—").strip() or "—",
        "[Nationality]": (nationality or "—").strip() or "—",
        "[passport / Emirates ID]": id_type_label,
        "[number]": (id_number or "—").strip() or "—",
        "[address, country]": addr_country,
        "[Country]": (country or "—").strip() or "—",
        "[Email]": email,
        "[mobile]": (mobile or "—").strip() or "—",
        "[Schedule A / Schedule B / both]": schedules_label,
    }
    _replace_all_text(doc, replacements)

    # Table 0: Role schedules applicability checkboxes
    if len(doc.tables) >= 1 and len(doc.tables[0].rows) >= 3:
        t0 = doc.tables[0]
        _set_cell_text_preserving_style(t0.rows[1].cells[0], "☑" if "A" in active else "☐")
        _set_cell_text_preserving_style(t0.rows[2].cells[0], "☑" if "B" in active else "☐")

    # Table 1: Signatures block
    if len(doc.tables) >= 2 and len(doc.tables[1].rows) >= 1:
        t1 = doc.tables[1]
        ceo_sig = _load_ceo_signature_bytes()
        _inject_signature_into_cell(
            t1.rows[0].cells[0], signature_bytes=ceo_sig, date_str=eff_str
        )
        contractor_sig = decode_signature(contractor_signature_b64)
        _inject_signature_into_cell(
            t1.rows[0].cells[1],
            signature_bytes=contractor_sig,
            date_str=eff_str if contractor_sig else None,
        )

    # Table 2: Photo consent (row 8)
    if len(doc.tables) >= 3 and len(doc.tables[2].rows) >= 9:
        consent_cell = doc.tables[2].rows[8].cells[1]
        if photo_consent is True:
            _set_cell_text_preserving_style(consent_cell, "☑ Yes   ☐ No")
        elif photo_consent is False:
            _set_cell_text_preserving_style(consent_cell, "☐ Yes   ☑ No")
        else:
            _set_cell_text_preserving_style(consent_cell, "☐ Yes   ☐ No")

    # Table 3: Documents to collect before the Effective Date (dynamic rows from admin config)
    checks = compliance_checks or {}
    if len(doc.tables) >= 4 and len(doc.tables[3].rows) >= 2:
        t3 = doc.tables[3]
        if table_documents is not None:
            tbl_el = t3._tbl
            template_rows = [copy.deepcopy(r._tr) for r in t3.rows[1:3]]
            if not template_rows:
                template_rows = [copy.deepcopy(t3.rows[1]._tr)]
            for existing_row in list(t3.rows[1:]):
                tbl_el.remove(existing_row._tr)
            for idx, item in enumerate(table_documents):
                new_tr = copy.deepcopy(template_rows[idx % len(template_rows)])
                tbl_el.append(new_tr)
                row_obj = t3.rows[-1]
                _set_cell_text_preserving_style(row_obj.cells[0], str(item.get("document") or ""))
                _set_cell_text_preserving_style(row_obj.cells[1], str(item.get("required_for") or ""))
                _set_cell_text_preserving_style(
                    row_obj.cells[2], "☑" if item.get("received") else "☐"
                )
        elif len(t3.rows) >= 7:
            for idx, key in enumerate(COMPLIANCE_TABLE_KEYS, start=1):
                received = bool((checks.get(key) or {}).get("received"))
                _set_cell_text_preserving_style(t3.rows[idx].cells[2], "☑" if received else "☐")

    _slice_unused_schedules(doc, active)

    buf = io.BytesIO()
    doc.save(buf)
    return _libreoffice_to_pdf(buf.getvalue())
