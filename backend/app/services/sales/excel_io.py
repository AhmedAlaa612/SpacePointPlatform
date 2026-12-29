"""Excel (.xlsx) import preview/commit and export for the SpacePoint BD Lead Library."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from io import BytesIO
from typing import Any

from fastapi import HTTPException
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.lead import SalesLead, SalesLeadActivity
from app.models.spine.organization import Organization
from app.models.user import User
from app.schemas.sales import (
    ExcelImportCommitIn,
    ExcelImportCommitOut,
    ExcelImportPreviewOut,
    ExcelImportRowPreview,
)
from app.services.sales.duplicates import normalize_domain
from app.services.sales.leads import (
    _notify_sales_admins_in_app,
    _stage_label_map,
    build_admin_lead_filters,
    normalize_labels,
)
from app.services.spine.identity import resolve_or_create_contact

_HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    "org_name": (
        "organization",
        "organisation",
        "org name",
        "org",
        "institution",
        "school",
        "university",
        "company",
        "account",
        "account name",
        "institution name",
        "school name",
        "name",
    ),
    "org_type": ("segment", "org type", "type", "category", "sector"),
    "country": ("country", "location", "region", "emirate", "market"),
    "website_url": ("website", "website url", "url", "domain", "site"),
    "contact_name": ("contact", "contact name", "poc", "decision maker", "person", "full name"),
    "contact_email": ("email", "contact email", "mail", "e-mail"),
    "contact_phone": ("phone", "mobile", "whatsapp", "telephone", "tel", "contact phone"),
    "estimated_value_aed": (
        "value",
        "est value",
        "estimated value",
        "estimated value aed",
        "value aed",
        "amount",
        "budget",
        "deal value",
    ),
    "labels": ("labels", "label", "tags", "tag", "campaign"),
    "business_case": ("notes", "note", "description", "summary", "context", "comments", "details"),
    "next_action_at": ("next action", "next action date", "follow up", "followup", "due date"),
}


def _norm_header(raw: Any) -> str:
    txt = str(raw or "").strip().lower()
    txt = re.sub(r"[^a-z0-9]+", " ", txt).strip()
    return txt


def _map_columns(headers: list[str]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    used_indices: set[int] = set()
    normed = [_norm_header(h) for h in headers]

    # Exact alias match first
    for field, aliases in _HEADER_ALIASES.items():
        for idx, h in enumerate(normed):
            if idx in used_indices or not h:
                continue
            if h in aliases:
                mapping[field] = idx
                used_indices.add(idx)
                break

    # Substring fallback for remaining fields
    for field, aliases in _HEADER_ALIASES.items():
        if field in mapping:
            continue
        for idx, h in enumerate(normed):
            if idx in used_indices or not h:
                continue
            if any(alias in h for alias in aliases if len(alias) >= 4):
                mapping[field] = idx
                used_indices.add(idx)
                break
    return mapping


def _parse_float(raw: Any) -> float:
    if raw is None or raw == "":
        return 0.0
    if isinstance(raw, (int, float)):
        return max(0.0, float(raw))
    cleaned = re.sub(r"[^0-9.\-]", "", str(raw))
    try:
        return max(0.0, float(cleaned))
    except ValueError:
        return 0.0


def _parse_labels(raw: Any) -> list[str]:
    if raw is None:
        return []
    txt = str(raw).strip()
    if not txt:
        return []
    parts = re.split(r"[,;/|]+", txt)
    return normalize_labels(parts)


def _parse_date_iso(raw: Any) -> str | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, datetime):
        dt = raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
        return dt.isoformat()
    txt = str(raw).strip()
    if not txt:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(txt, fmt).replace(tzinfo=timezone.utc).isoformat()
        except ValueError:
            continue
    try:
        dt = datetime.fromisoformat(txt.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat()
    except ValueError:
        return None


def _cell_str(row_vals: tuple[Any, ...], idx: int | None) -> str | None:
    if idx is None or idx >= len(row_vals):
        return None
    v = row_vals[idx]
    if v is None:
        return None
    txt = str(v).strip()
    return txt or None


async def preview_excel_import(
    db: AsyncSession,
    file_bytes: bytes,
    *,
    sheet_name: str | None = None,
) -> ExcelImportPreviewOut:
    try:
        wb = load_workbook(BytesIO(file_bytes), data_only=True, read_only=True)
    except Exception:
        raise HTTPException(status_code=422, detail="Could not read Excel file (.xlsx required)")

    try:
        sheet_names = list(wb.sheetnames)
        if not sheet_names:
            raise HTTPException(status_code=422, detail="Workbook contains no sheets")
        selected = sheet_name if (sheet_name and sheet_name in sheet_names) else sheet_names[0]
        ws = wb[selected]

        all_rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()

    if not all_rows:
        return ExcelImportPreviewOut(
            sheet_names=sheet_names,
            selected_sheet=selected,
            column_mapping={},
            total_rows=0,
            duplicate_count=0,
            rows=[],
        )

    header_row_idx = 0
    for i, r in enumerate(all_rows[:10]):
        if any(str(c or "").strip() for c in r):
            header_row_idx = i
            break

    headers = [str(c or "").strip() for c in all_rows[header_row_idx]]
    idx_map = _map_columns(headers)
    display_map = {field: headers[col_idx] for field, col_idx in idx_map.items()}

    # Preload existing domains & org names in memory for O(1) duplicate checks.
    existing_org_domains: dict[str, str] = {}
    existing_org_names: dict[str, str] = {}
    for name_latin, domain in (
        await db.execute(select(Organization.name_latin, Organization.website_domain))
    ).all():
        if domain:
            existing_org_domains[domain.strip().lower()] = name_latin
        if name_latin:
            existing_org_names[name_latin.strip().lower()] = name_latin

    existing_lead_domains: dict[str, str] = {}
    existing_lead_names: dict[str, str] = {}
    for org_name, domain in (
        await db.execute(
            select(SalesLead.org_name, SalesLead.website_domain).where(
                SalesLead.pool_status != "rejected"
            )
        )
    ).all():
        if domain:
            existing_lead_domains[domain.strip().lower()] = org_name
        if org_name:
            existing_lead_names[org_name.strip().lower()] = org_name

    seen_in_sheet: set[str] = set()
    preview_rows: list[ExcelImportRowPreview] = []
    duplicate_count = 0

    for offset, r in enumerate(all_rows[header_row_idx + 1 :], start=header_row_idx + 2):
        if not r or not any(str(c or "").strip() for c in r):
            continue
        org_name = _cell_str(r, idx_map.get("org_name")) or ""
        if not org_name:
            continue

        website_url = _cell_str(r, idx_map.get("website_url"))
        domain = normalize_domain(website_url)
        low_name = org_name.strip().lower()

        dup_warning: str | None = None
        if domain and domain in existing_lead_domains:
            dup_warning = f"Matches lead domain ({existing_lead_domains[domain]})"
        elif domain and domain in existing_org_domains:
            dup_warning = f"Matches org domain ({existing_org_domains[domain]})"
        elif low_name in existing_lead_names:
            dup_warning = f"Matches existing lead ({existing_lead_names[low_name]})"
        elif low_name in existing_org_names:
            dup_warning = f"Matches existing org ({existing_org_names[low_name]})"
        elif low_name in seen_in_sheet:
            dup_warning = "Duplicate row in sheet"

        seen_in_sheet.add(low_name)
        if dup_warning:
            duplicate_count += 1

        preview_rows.append(
            ExcelImportRowPreview(
                row_index=offset,
                org_name=org_name[:255],
                org_type=(_cell_str(r, idx_map.get("org_type")) or "School / School Group")[:64],
                country=(_cell_str(r, idx_map.get("country")) or "UAE")[:100],
                website_url=website_url[:512] if website_url else None,
                contact_name=_cell_str(r, idx_map.get("contact_name")),
                contact_email=_cell_str(r, idx_map.get("contact_email")),
                contact_phone=_cell_str(r, idx_map.get("contact_phone")),
                estimated_value_aed=_parse_float(
                    r[idx_map["estimated_value_aed"]]
                    if "estimated_value_aed" in idx_map and idx_map["estimated_value_aed"] < len(r)
                    else 0
                ),
                labels=_parse_labels(
                    r[idx_map["labels"]]
                    if "labels" in idx_map and idx_map["labels"] < len(r)
                    else None
                ),
                business_case=_cell_str(r, idx_map.get("business_case")),
                next_action_at=_parse_date_iso(
                    r[idx_map["next_action_at"]]
                    if "next_action_at" in idx_map and idx_map["next_action_at"] < len(r)
                    else None
                ),
                duplicate_warning=dup_warning,
                valid=bool(org_name.strip()),
            )
        )
        if len(preview_rows) >= 500:
            break

    return ExcelImportPreviewOut(
        sheet_names=sheet_names,
        selected_sheet=selected,
        column_mapping=display_map,
        total_rows=len(preview_rows),
        duplicate_count=duplicate_count,
        rows=preview_rows,
    )


async def commit_excel_import(
    db: AsyncSession, admin_user: User, body: ExcelImportCommitIn
) -> ExcelImportCommitOut:
    owner_id = body.default_owner_user_id or admin_user.id
    default_labels = normalize_labels(body.default_labels)

    org_by_domain: dict[str, Organization] = {}
    for o in (
        await db.execute(
            select(Organization).where(Organization.website_domain.is_not(None))
        )
    ).scalars().all():
        if o.website_domain:
            org_by_domain[o.website_domain.strip().lower()] = o

    created_ids: list[uuid.UUID] = []
    skipped = 0

    for item in body.rows:
        org_name = item.org_name.strip()
        if not org_name:
            skipped += 1
            continue

        domain = normalize_domain(item.website_url)
        org = org_by_domain.get(domain.lower()) if domain else None
        if org is None:
            org = Organization(
                name_latin=org_name[:255],
                org_type=(item.org_type or "School / School Group")[:24],
                country=(item.country or "UAE")[:64],
                website_url=item.website_url.strip()[:512] if item.website_url else None,
                website_domain=domain,
                source="Team",
            )
            db.add(org)
            await db.flush()
            if domain:
                org_by_domain[domain.lower()] = org

        contact_id: uuid.UUID | None = None
        if item.contact_name and (item.contact_email or item.contact_phone):
            try:
                contact, _ = await resolve_or_create_contact(
                    db,
                    full_name=item.contact_name.strip(),
                    email=item.contact_email.strip().lower() if item.contact_email else None,
                    phone=item.contact_phone.strip() if item.contact_phone else None,
                    contact_roles=["other"],
                    country=item.country or "UAE",
                    lifecycle_stage="lead",
                    role_event_source="sales_excel_import",
                    organization_id=org.id,
                )
                contact_id = contact.id
            except Exception:
                contact_id = None

        next_action_dt: datetime | None = None
        if item.next_action_at:
            parsed = _parse_date_iso(item.next_action_at)
            if parsed:
                next_action_dt = datetime.fromisoformat(parsed)

        merged_labels = normalize_labels([*(item.labels or []), *default_labels])
        lead = SalesLead(
            title=f"{org_name} Opportunity"[:255],
            source="Team",
            organization_id=org.id,
            primary_contact_id=contact_id,
            submitted_by_user_id=admin_user.id,
            internal_owner_user_id=owner_id,
            org_name=org_name[:255],
            org_type=(item.org_type or "School / School Group").strip()[:64],
            country=(item.country or "UAE").strip()[:100],
            website_url=item.website_url.strip()[:512] if item.website_url else None,
            website_domain=domain,
            contact_name=item.contact_name.strip() if item.contact_name else None,
            contact_email=item.contact_email.strip().lower() if item.contact_email else None,
            contact_phone=item.contact_phone.strip() if item.contact_phone else None,
            visibility="internal",
            pool_status="internal",
            stage_key="target_id",
            priority="B",
            estimated_value_aed=max(0.0, float(item.estimated_value_aed or 0)),
            business_case=item.business_case.strip() if item.business_case else None,
            labels=merged_labels,
            next_action_at=next_action_dt,
            is_anonymized_in_pool=True,
            pool_label=f"{(item.org_type or 'School / School Group').strip()} ({(item.country or 'UAE').strip()})",
        )
        db.add(lead)
        await db.flush()
        db.add(
            SalesLeadActivity(
                lead_id=lead.id,
                actor_user_id=admin_user.id,
                actor_name=admin_user.full_name,
                event_type="submitted",
                body="Imported via Excel into internal lead library.",
                is_internal=True,
            )
        )
        created_ids.append(lead.id)

    if created_ids:
        # In-app notification ONLY (no email).
        await _notify_sales_admins_in_app(
            db,
            title=f"Excel import completed ({len(created_ids)} leads)",
            body=f"{admin_user.full_name} imported {len(created_ids)} internal leads from Excel.",
            notif_type="sales_lead_imported",
            link="/bd/leads",
            exclude_user_id=admin_user.id,
        )

    await db.commit()
    return ExcelImportCommitOut(
        created_count=len(created_ids),
        skipped_count=skipped,
        lead_ids=created_ids,
    )


async def export_leads_excel(
    db: AsyncSession,
    *,
    view: str | None = None,
    pool_status: str | None = None,
    q: str | None = None,
    owner_user_id: uuid.UUID | None = None,
    label: str | None = None,
    segment: str | None = None,
    country: str | None = None,
    stage_key: str | None = None,
    category: str | None = None,
) -> bytes:
    filters = build_admin_lead_filters(
        view=view,
        pool_status=pool_status,
        q=q,
        owner_user_id=owner_user_id,
        label=label,
        segment=segment,
        country=country,
        stage_key=stage_key,
        category=category,
    )
    rows = (
        (
            await db.execute(
                select(SalesLead)
                .where(*filters)
                .order_by(SalesLead.created_at.desc())
                .limit(5000)
            )
        )
        .scalars()
        .all()
    )
    stage_labels = await _stage_label_map(db)
    owner_ids = list({r.internal_owner_user_id for r in rows if r.internal_owner_user_id})
    owner_names: dict[uuid.UUID, str] = {}
    if owner_ids:
        owner_names = {
            uid: name
            for uid, name in (
                await db.execute(select(User.id, User.full_name).where(User.id.in_(owner_ids)))
            ).all()
        }

    wb = Workbook()
    ws = wb.active
    ws.title = "Leads"

    headers = [
        "Organization",
        "Segment",
        "Country",
        "Visibility",
        "Status",
        "Stage",
        "Owner",
        "Est. Value (AED)",
        "Labels",
        "Next Action Date",
        "Next Action Note",
        "Parked Until",
        "Contact Name",
        "Contact Email",
        "Contact Phone",
        "Website",
        "Source",
        "Notes",
        "Created At",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="231134", end_color="231134", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for l in rows:
        ws.append(
            [
                l.org_name,
                l.org_type,
                l.country,
                l.visibility or "internal",
                l.pool_status,
                stage_labels.get(l.stage_key, l.stage_key),
                owner_names.get(l.internal_owner_user_id, "") if l.internal_owner_user_id else "",
                float(l.estimated_value_aed or 0),
                ", ".join(l.labels or []),
                l.next_action_at.strftime("%Y-%m-%d") if l.next_action_at else "",
                l.next_action_note or "",
                l.parked_until.strftime("%Y-%m-%d") if l.parked_until else "",
                l.contact_name or "",
                l.contact_email or "",
                l.contact_phone or "",
                l.website_url or "",
                l.source,
                l.business_case or "",
                l.created_at.strftime("%Y-%m-%d") if l.created_at else "",
            ]
        )

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_excel_import_template() -> bytes:
    """Generate a ready-to-fill .xlsx template matching the column auto-mapper."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Leads"

    headers = [
        "Organization",
        "Segment",
        "Country",
        "Website",
        "Contact Name",
        "Contact Email",
        "Contact Phone",
        "Est. Value (AED)",
        "Labels",
        "Next Action Date",
        "Notes",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="231134", end_color="231134", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    # One example row so users immediately see the expected format.
    ws.append(
        [
            "Example STEM Academy",
            "School / School Group",
            "UAE",
            "https://example-academy.ae",
            "Dr. Amina Hassan",
            "a.hassan@example-academy.ae",
            "+971501234567",
            35000,
            "Priority, Warm Intro",
            "2026-02-15",
            "Interested in SatKit workshop for Grade 10.",
        ]
    )

    widths = [28, 22, 16, 28, 22, 28, 18, 18, 24, 18, 42]
    for col_idx, w in enumerate(widths, start=1):
        ws.column_dimensions[ws.cell(row=1, column=col_idx).column_letter].width = w

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
