"""Hardware Warranty & SpacePoint Care+ Coverage service (M5)."""

from __future__ import annotations

import json
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.coverage import CoverageIncident, HardwareCoverage
from app.models.inventory.kit import Kit
from app.models.inventory.shop_order import ShopOrder, ShopOrderItem
from app.models.spine.contact import Contact
from app.models.spine.organization import Organization
from app.schemas.inventory.coverage import (
    CoverageIncidentOut,
    CoverageProductPrice,
    CoverageTierConfig,
    CoverageTiersConfigOut,
    HardwareCoverageDetailOut,
    HardwareCoverageOut,
)
from app.services.inventory.commercial_docs import create_commercial_document
from app.services.settings import get_portal_setting, set_portal_setting

SETTING_COVERAGE_TIERS = "coverage_tiers_config"


def default_coverage_tiers() -> list[CoverageTierConfig]:
    """Seed defaults matching the official SpacePoint Hardware Warranty & Care+ Policy."""
    return [
        CoverageTierConfig(
            id="warranty_only",
            name="Standard Warranty",
            tagline="Included free with eligible hardware purchases",
            description="Complimentary 12-month limited manufacturing warranty covering qualifying defects in materials, components, and workmanship.",
            duration_months=12,
            verification_days=30,
            max_incidents=0,
            default_annual_price_aed=0.0,
            default_service_fee_aed=0.0,
            annual_inspection_included=False,
            is_paid_addon=False,
            is_active=True,
            is_system=True,
            benefits=[
                "12-month limited manufacturing warranty",
                "Initial 30-day functional verification period",
                "Coverage for qualifying manufacturing defects in electronic and mechanical components",
                "Repair or replacement of defective components at no extra charge",
            ],
            product_prices=[],
        ),
        CoverageTierConfig(
            id="care_plus",
            name="SpacePoint Care+",
            tagline="Additional accidental-damage protection for hands-on learning",
            description="12 months of accidental-damage protection with up to two approved service incidents per registered kit, subject to a fixed service fee.",
            duration_months=12,
            verification_days=30,
            max_incidents=2,
            default_annual_price_aed=1500.0,
            default_service_fee_aed=150.0,
            annual_inspection_included=False,
            is_paid_addon=True,
            is_active=True,
            is_system=True,
            benefits=[
                "Includes standard manufacturing warranty benefits",
                "Up to 2 approved accidental-damage incidents per registered kit",
                "Covers accidental wiring errors, short circuits, component and mechanical damage (up to 5 distinct components/modules)",
                "Fixed service fee per approved accidental-damage incident",
                "Complete-kit replacement where component repair is impractical or unsafe",
            ],
            product_prices=[
                CoverageProductPrice(
                    product_name="SatKit",
                    hardware_price_aed=7500.0,
                    annual_price_aed=1500.0,
                    service_fee_aed=150.0,
                ),
                CoverageProductPrice(
                    product_name="MPKit",
                    hardware_price_aed=2000.0,
                    annual_price_aed=400.0,
                    service_fee_aed=75.0,
                ),
                CoverageProductPrice(
                    product_name="KidsKit",
                    hardware_price_aed=None,
                    annual_price_aed=None,
                    service_fee_aed=None,
                    notes="TBD",
                ),
                CoverageProductPrice(
                    product_name="CanSat",
                    hardware_price_aed=None,
                    annual_price_aed=None,
                    service_fee_aed=None,
                    notes="TBD",
                ),
                CoverageProductPrice(
                    product_name="FlatSat Board",
                    hardware_price_aed=None,
                    annual_price_aed=None,
                    service_fee_aed=None,
                    notes="TBD",
                ),
                CoverageProductPrice(
                    product_name="Other Products",
                    hardware_price_aed=None,
                    annual_price_aed=None,
                    service_fee_aed=None,
                    notes="TBD",
                ),
            ],
        ),
        CoverageTierConfig(
            id="institutional_maintenance",
            name="Institutional Maintenance",
            tagline="Extended warranty and maintenance support for institutions",
            description="Annual maintenance and extended warranty package for schools, universities, and labs without accidental-damage protection.",
            duration_months=12,
            verification_days=30,
            max_incidents=0,
            default_annual_price_aed=1000.0,
            default_service_fee_aed=0.0,
            annual_inspection_included=False,
            is_paid_addon=True,
            is_active=True,
            is_system=True,
            benefits=[
                "12-month extended warranty and technical maintenance support",
                "Hardware assessment, remote troubleshooting, and diagnostics",
                "Repair or replacement of components covered by warranty",
                "Maintenance-only package (excludes accidental damage)",
            ],
            product_prices=[
                CoverageProductPrice(
                    product_name="SatKit",
                    hardware_price_aed=7500.0,
                    annual_price_aed=1000.0,
                    service_fee_aed=0.0,
                ),
            ],
        ),
        CoverageTierConfig(
            id="institutional_care_plus",
            name="SpacePoint Institutional Care+",
            tagline="Accidental-damage protection and maintenance for classrooms and labs",
            description="Combines institutional maintenance, priority support, annual preventive remote inspection, and up to 2 accidental-damage incidents per registered kit.",
            duration_months=12,
            verification_days=30,
            max_incidents=2,
            default_annual_price_aed=1500.0,
            default_service_fee_aed=150.0,
            annual_inspection_included=True,
            is_paid_addon=True,
            is_active=True,
            is_system=True,
            benefits=[
                "Manufacturing warranty plus 12 months accidental-damage protection (2 incidents per kit)",
                "One scheduled annual remote preventive hardware inspection per registered kit",
                "Priority technical support and guidance for instructors and lab staff",
                "Individual kit registration and fleet incident tracking",
            ],
            product_prices=[
                CoverageProductPrice(
                    product_name="SatKit",
                    hardware_price_aed=7500.0,
                    annual_price_aed=1500.0,
                    service_fee_aed=150.0,
                ),
            ],
        ),
    ]


def _slugify_tier_id(raw: str) -> str:
    slug = re.sub(r"[^a-z0-9_]+", "_", raw.strip().lower()).strip("_")
    return (slug or f"tier_{uuid.uuid4().hex[:6]}")[:64]


async def get_coverage_tiers_config(db: AsyncSession) -> CoverageTiersConfigOut:
    raw = await get_portal_setting(db, SETTING_COVERAGE_TIERS, "")
    if not raw.strip():
        return CoverageTiersConfigOut(tiers=default_coverage_tiers())
    try:
        data = json.loads(raw)
        cfg = CoverageTiersConfigOut.model_validate(data)
        if not cfg.tiers:
            return CoverageTiersConfigOut(tiers=default_coverage_tiers())
        return cfg
    except Exception:
        return CoverageTiersConfigOut(tiers=default_coverage_tiers())


async def update_coverage_tiers_config(
    db: AsyncSession, *, tiers: list[CoverageTierConfig]
) -> CoverageTiersConfigOut:
    if not tiers:
        raise HTTPException(400, detail="At least one coverage tier is required")
    seen: set[str] = set()
    cleaned: list[CoverageTierConfig] = []
    for t in tiers:
        tid = _slugify_tier_id(t.id or t.name)
        if tid in seen:
            raise HTTPException(400, detail=f"Duplicate tier ID '{tid}'")
        seen.add(tid)
        cleaned.append(t.model_copy(update={"id": tid}))
    cfg = CoverageTiersConfigOut(tiers=cleaned)
    await set_portal_setting(db, SETTING_COVERAGE_TIERS, json.dumps(cfg.model_dump()))
    await db.commit()
    return cfg


def _resolve_tier_from_config(
    tiers: list[CoverageTierConfig], plan_tier: str, product_name: str | None = None
) -> tuple[int, Decimal, bool, int, int, Decimal | None, str]:
    """Return (max_incidents, service_fee_aed, annual_insp, duration_months, verification_days, annual_price_aed, tier_name)."""
    tier_obj = next((t for t in tiers if t.id == plan_tier), None)
    if tier_obj is None:
        if plan_tier == "institutional_care_plus":
            return 2, Decimal("150.00"), True, 12, 30, Decimal("1500.00"), "SpacePoint Institutional Care+"
        if plan_tier == "care_plus":
            return 2, Decimal("150.00"), False, 12, 30, Decimal("1500.00"), "SpacePoint Care+"
        if plan_tier == "institutional_maintenance":
            return 0, Decimal("0.00"), False, 12, 30, Decimal("1000.00"), "Institutional Maintenance"
        return 0, Decimal("0.00"), False, 12, 30, Decimal("0.00"), plan_tier.replace("_", " ").title()

    fee = Decimal(str(tier_obj.default_service_fee_aed or 0))
    annual_price = (
        Decimal(str(tier_obj.default_annual_price_aed))
        if tier_obj.default_annual_price_aed is not None
        else None
    )

    # Match per-product pricing override if product_name matches (e.g. MPKit -> AED 75 fee / AED 400 plan)
    if product_name and tier_obj.product_prices:
        pname_l = product_name.strip().lower()
        matched = None
        for pp in tier_obj.product_prices:
            key = pp.product_name.strip().lower()
            if key and (key == pname_l or key in pname_l or pname_l in key):
                matched = pp
                break
        if matched is not None:
            if matched.service_fee_aed is not None:
                fee = Decimal(str(matched.service_fee_aed))
            if matched.annual_price_aed is not None:
                annual_price = Decimal(str(matched.annual_price_aed))

    return (
        int(tier_obj.max_incidents or 0),
        _q2(fee),
        bool(tier_obj.annual_inspection_included),
        int(tier_obj.duration_months or 12),
        int(tier_obj.verification_days or 30),
        _q2(annual_price) if annual_price is not None else None,
        tier_obj.name,
    )


def _q2(val: Decimal | float | int | str | None) -> Decimal:
    return Decimal(str(val or 0)).quantize(Decimal("0.01"))


async def _next_coverage_number(db: AsyncSession) -> str:
    prefix = "SP-COV-"
    rows = (
        await db.execute(
            select(HardwareCoverage.coverage_number).where(
                HardwareCoverage.coverage_number.like(f"{prefix}%")
            )
        )
    ).scalars().all()
    max_seq = 0
    for code in rows:
        tail = code.rsplit("-", 1)[-1]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1:04d}"


async def serialize_coverage_out(
    db: AsyncSession, cov: HardwareCoverage
) -> HardwareCoverageOut:
    contact_name = None
    contact_email = None
    org_name = None
    order_number = None
    if cov.contact_id:
        c = await db.get(Contact, cov.contact_id)
        if c:
            contact_name = c.full_name
            contact_email = c.email
    if cov.organization_id:
        o = await db.get(Organization, cov.organization_id)
        if o:
            org_name = o.name_latin
    if cov.shop_order_id:
        so = await db.get(ShopOrder, cov.shop_order_id)
        if so:
            order_number = so.order_number

    remaining = max(0, int(cov.max_incidents or 0) - int(cov.incidents_used or 0))
    return HardwareCoverageOut(
        id=cov.id,
        coverage_number=cov.coverage_number,
        kit_id=cov.kit_id,
        serial_number=cov.serial_number,
        product_name=cov.product_name,
        shop_order_id=cov.shop_order_id,
        contact_id=cov.contact_id,
        organization_id=cov.organization_id,
        contact_name=contact_name,
        contact_email=contact_email,
        organization_name=org_name,
        order_number=order_number,
        plan_tier=cov.plan_tier,
        status=cov.status,
        purchase_date=cov.purchase_date,
        warranty_expires_at=cov.warranty_expires_at,
        verification_deadline=cov.verification_deadline,
        care_plus_expires_at=cov.care_plus_expires_at,
        max_incidents=int(cov.max_incidents or 0),
        incidents_used=int(cov.incidents_used or 0),
        incidents_remaining=remaining,
        service_fee_aed=round(float(cov.service_fee_aed or 0), 2),
        annual_inspection_included=bool(cov.annual_inspection_included),
        last_inspection_at=cov.last_inspection_at,
        renewed_count=int(cov.renewed_count or 0),
        notes=cov.notes,
        created_at=cov.created_at,
        updated_at=cov.updated_at,
    )


async def serialize_coverage_detail(
    db: AsyncSession, cov: HardwareCoverage
) -> HardwareCoverageDetailOut:
    base = await serialize_coverage_out(db, cov)
    incidents = [
        CoverageIncidentOut(
            id=inc.id,
            coverage_id=inc.coverage_id,
            ticket_id=inc.ticket_id,
            incident_type=inc.incident_type,
            counts_toward_allowance=inc.counts_toward_allowance,
            service_fee_aed=round(float(inc.service_fee_aed or 0), 2),
            summary=inc.summary,
            resolution_notes=inc.resolution_notes,
            replacement_kit_id=inc.replacement_kit_id,
            recorded_by=inc.recorded_by,
            created_at=inc.created_at,
        )
        for inc in (cov.incidents or [])
    ]
    return HardwareCoverageDetailOut(**base.model_dump(), incidents=incidents)


def _map_order_line_tier(raw_tier: str | None) -> str:
    clean = (raw_tier or "").strip().lower()
    if not clean or clean == "none":
        return "warranty_only"
    if clean == "institutional":
        return "institutional_care_plus"
    if clean == "standard":
        return "care_plus"
    return clean[:64]


async def ensure_coverage_for_sold_kit(
    db: AsyncSession,
    *,
    kit: Kit,
    order: ShopOrder,
    order_line: ShopOrderItem,
) -> HardwareCoverage:
    """Idempotently register 12m Standard Warranty (+ Care+ if purchased) for a sold kit."""
    existing = (
        await db.execute(
            select(HardwareCoverage).where(
                HardwareCoverage.kit_id == kit.id,
                HardwareCoverage.shop_order_id == order.id,
            )
        )
    ).scalars().first()
    if existing is not None:
        return existing

    tier = _map_order_line_tier(order_line.care_plus_tier)
    tiers_cfg = await get_coverage_tiers_config(db)
    max_inc, fee_aed, annual_insp, dur_months, verif_days, _, _ = _resolve_tier_from_config(
        tiers_cfg.tiers, tier, order_line.item_name
    )
    today = datetime.now(timezone.utc).date()
    warranty_end = today + timedelta(days=365 if dur_months == 12 else 30 * dur_months)

    cov = HardwareCoverage(
        id=uuid.uuid4(),
        coverage_number=await _next_coverage_number(db),
        kit_id=kit.id,
        serial_number=kit.label,
        product_name=order_line.item_name,
        shop_order_id=order.id,
        contact_id=order.contact_id,
        organization_id=order.organization_id,
        plan_tier=tier,
        status="active",
        purchase_date=today,
        warranty_expires_at=warranty_end,
        verification_deadline=today + timedelta(days=verif_days),
        care_plus_expires_at=warranty_end if tier != "warranty_only" else None,
        max_incidents=max_inc,
        incidents_used=0,
        service_fee_aed=fee_aed,
        annual_inspection_included=annual_insp,
    )
    db.add(cov)
    await db.flush()
    return cov


async def ensure_coverage_for_fulfilled_units(
    db: AsyncSession,
    *,
    order: ShopOrder,
    order_line: ShopOrderItem,
    qty: int,
    serial_labels: list[str] | None = None,
) -> list[HardwareCoverage]:
    """Register coverage records for fulfilled non-kit items (e.g. MPKit) or direct/external fills."""
    if qty <= 0:
        return []

    tier = _map_order_line_tier(order_line.care_plus_tier)
    tiers_cfg = await get_coverage_tiers_config(db)
    max_inc, fee_aed, annual_insp, dur_months, verif_days, _, _ = _resolve_tier_from_config(
        tiers_cfg.tiers, tier, order_line.item_name
    )
    today = datetime.now(timezone.utc).date()
    warranty_end = today + timedelta(days=365 if dur_months == 12 else 30 * dur_months)

    existing_rows = (
        await db.execute(
            select(HardwareCoverage).where(
                HardwareCoverage.shop_order_id == order.id,
                HardwareCoverage.product_name == order_line.item_name,
            )
        )
    ).scalars().all()
    existing_serials = {r.serial_number.lower() for r in existing_rows}
    next_idx = len(existing_rows) + 1

    clean_labels = [str(s).strip() for s in (serial_labels or []) if str(s).strip()]
    created: list[HardwareCoverage] = []

    for i in range(qty):
        if i < len(clean_labels):
            serial = clean_labels[i][:64]
        else:
            serial = f"{order.order_number}-{next_idx:02d}"[:64]
            while serial.lower() in existing_serials:
                next_idx += 1
                serial = f"{order.order_number}-{next_idx:02d}"[:64]
            next_idx += 1

        if serial.lower() in existing_serials:
            continue

        cov = HardwareCoverage(
            id=uuid.uuid4(),
            coverage_number=await _next_coverage_number(db),
            kit_id=None,
            serial_number=serial,
            product_name=order_line.item_name,
            shop_order_id=order.id,
            contact_id=order.contact_id,
            organization_id=order.organization_id,
            plan_tier=tier,
            status="active",
            purchase_date=today,
            warranty_expires_at=warranty_end,
            verification_deadline=today + timedelta(days=verif_days),
            care_plus_expires_at=warranty_end if tier != "warranty_only" else None,
            max_incidents=max_inc,
            incidents_used=0,
            service_fee_aed=fee_aed,
            annual_inspection_included=annual_insp,
        )
        db.add(cov)
        await db.flush()
        existing_serials.add(serial.lower())
        created.append(cov)

    return created


async def list_coverages(
    db: AsyncSession,
    *,
    plan_tier: str | None = None,
    status: str | None = None,
    expiring_days: int | None = None,
    q: str | None = None,
) -> list[HardwareCoverageOut]:
    stmt = select(HardwareCoverage).order_by(HardwareCoverage.created_at.desc())
    if plan_tier:
        stmt = stmt.where(HardwareCoverage.plan_tier == plan_tier)
    if status:
        stmt = stmt.where(HardwareCoverage.status == status)
    if expiring_days is not None:
        cutoff = date.today() + timedelta(days=expiring_days)
        stmt = stmt.where(
            HardwareCoverage.status == "active",
            or_(
                HardwareCoverage.care_plus_expires_at <= cutoff,
                HardwareCoverage.warranty_expires_at <= cutoff,
            ),
        )
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                HardwareCoverage.coverage_number.ilike(pat),
                HardwareCoverage.serial_number.ilike(pat),
                HardwareCoverage.product_name.ilike(pat),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    return [await serialize_coverage_out(db, r) for r in rows]


async def get_coverage_detail(db: AsyncSession, coverage_id: uuid.UUID) -> HardwareCoverageDetailOut:
    cov = await db.get(HardwareCoverage, coverage_id)
    if cov is None:
        raise HTTPException(404, detail="Hardware coverage record not found")
    return await serialize_coverage_detail(db, cov)


async def create_coverage(db: AsyncSession, *, data: dict) -> HardwareCoverageDetailOut:
    tier = (data.get("plan_tier") or "warranty_only").strip()
    tiers_cfg = await get_coverage_tiers_config(db)
    def_inc, def_fee, def_insp, dur_months, verif_days, _, _ = _resolve_tier_from_config(
        tiers_cfg.tiers, tier, data.get("product_name")
    )

    purchase_dt = data.get("purchase_date") or datetime.now(timezone.utc).date()
    warranty_end = data.get("warranty_expires_at") or (
        purchase_dt + timedelta(days=365 if dur_months == 12 else 30 * dur_months)
    )
    verif_end = data.get("verification_deadline") or (purchase_dt + timedelta(days=verif_days))

    cov = HardwareCoverage(
        id=uuid.uuid4(),
        coverage_number=await _next_coverage_number(db),
        kit_id=data.get("kit_id"),
        serial_number=data["serial_number"].strip(),
        product_name=data["product_name"].strip(),
        shop_order_id=data.get("shop_order_id"),
        contact_id=data.get("contact_id"),
        organization_id=data.get("organization_id"),
        plan_tier=tier,
        status="active",
        purchase_date=purchase_dt,
        warranty_expires_at=warranty_end,
        verification_deadline=verif_end,
        care_plus_expires_at=(
            data.get("care_plus_expires_at")
            or (warranty_end if tier != "warranty_only" else None)
        ),
        max_incidents=data["max_incidents"] if data.get("max_incidents") is not None else def_inc,
        incidents_used=0,
        service_fee_aed=(
            _q2(data["service_fee_aed"]) if data.get("service_fee_aed") is not None else def_fee
        ),
        annual_inspection_included=(
            bool(data["annual_inspection_included"])
            if data.get("annual_inspection_included") is not None
            else def_insp
        ),
        notes=(data.get("notes") or "").strip() or None,
    )
    db.add(cov)
    await db.commit()
    await db.refresh(cov)
    return await serialize_coverage_detail(db, cov)


async def update_coverage(
    db: AsyncSession, *, coverage_id: uuid.UUID, data: dict
) -> HardwareCoverageDetailOut:
    cov = await db.get(HardwareCoverage, coverage_id)
    if cov is None:
        raise HTTPException(404, detail="Hardware coverage record not found")

    nullable_fields = {"contact_id", "organization_id", "care_plus_expires_at", "last_inspection_at", "notes"}
    for k, v in data.items():
        if k in nullable_fields:
            if k == "notes" and isinstance(v, str):
                setattr(cov, k, v.strip() or None)
            else:
                setattr(cov, k, v)
        elif v is not None:
            if k in ("serial_number", "product_name", "plan_tier") and isinstance(v, str):
                setattr(cov, k, v.strip())
            elif k == "service_fee_aed":
                setattr(cov, k, _q2(v))
            else:
                setattr(cov, k, v)

    cov.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(cov)
    return await serialize_coverage_detail(db, cov)


async def delete_coverage(db: AsyncSession, *, coverage_id: uuid.UUID) -> None:
    cov = await db.get(HardwareCoverage, coverage_id)
    if cov is None:
        raise HTTPException(404, detail="Hardware coverage record not found")
    await db.delete(cov)
    await db.commit()


async def record_coverage_incident(
    db: AsyncSession,
    *,
    coverage_id: uuid.UUID,
    data: dict,
    actor_user_id: uuid.UUID | None,
    commit: bool = True,
) -> HardwareCoverageDetailOut:
    cov = await db.get(HardwareCoverage, coverage_id)
    if cov is None:
        raise HTTPException(404, detail="Hardware coverage record not found")

    inc_type = data["incident_type"]
    counts = bool(data.get("counts_toward_allowance")) or inc_type == "accidental_damage"

    if counts:
        if int(cov.max_incidents or 0) <= 0:
            raise HTTPException(
                409,
                detail=f"This unit's plan ({cov.plan_tier}) has 0 accidental-damage incident allowance",
            )
        if cov.status != "active":
            raise HTTPException(409, detail=f"Coverage is not active (status: {cov.status})")
        today = datetime.now(timezone.utc).date()
        if cov.care_plus_expires_at and cov.care_plus_expires_at < today:
            raise HTTPException(409, detail="Care+ coverage has expired; renew before claiming")
        if int(cov.incidents_used or 0) >= int(cov.max_incidents or 0):
            raise HTTPException(
                409,
                detail=f"Care+ incident allowance exhausted ({cov.incidents_used}/{cov.max_incidents})",
            )
        cov.incidents_used = int(cov.incidents_used or 0) + 1

    if inc_type == "annual_inspection":
        cov.last_inspection_at = datetime.now(timezone.utc).date()

    fee = (
        _q2(data["service_fee_aed"])
        if data.get("service_fee_aed") is not None
        else (_q2(cov.service_fee_aed) if counts else Decimal("0.00"))
    )
    inc = CoverageIncident(
        id=uuid.uuid4(),
        coverage_id=cov.id,
        ticket_id=data.get("ticket_id"),
        incident_type=inc_type,
        counts_toward_allowance=counts,
        service_fee_aed=fee,
        summary=data["summary"].strip(),
        resolution_notes=(data.get("resolution_notes") or "").strip() or None,
        replacement_kit_id=data.get("replacement_kit_id"),
        recorded_by=actor_user_id,
    )
    db.add(inc)
    cov.updated_at = datetime.now(timezone.utc)
    if commit:
        await db.commit()
        await db.refresh(cov)
    else:
        await db.flush()
    return await serialize_coverage_detail(db, cov)


async def create_renewal_quotation(
    db: AsyncSession,
    *,
    coverage_id: uuid.UUID,
    plan_tier: str,
    renewal_price_aed: Decimal,
    notes: str | None,
    actor_user_id: uuid.UUID,
):
    cov = await db.get(HardwareCoverage, coverage_id)
    if cov is None:
        raise HTTPException(404, detail="Hardware coverage record not found")

    client_name = "Hardware Client"
    if cov.contact_id:
        c = await db.get(Contact, cov.contact_id)
        if c:
            client_name = c.full_name

    tiers_cfg = await get_coverage_tiers_config(db)
    _, _, _, _, _, _, label = _resolve_tier_from_config(tiers_cfg.tiers, plan_tier, cov.product_name)
    return await create_commercial_document(
        db,
        actor_user_id=actor_user_id,
        data={
            "doc_type": "quotation",
            "status": "issued",
            "title": f"{label} Renewal — {cov.serial_number}",
            "contact_id": cov.contact_id,
            "organization_id": cov.organization_id,
            "shop_order_id": cov.shop_order_id,
            "client_name": client_name,
            "notes": (notes or "").strip() or f"12-month renewal quotation for {cov.coverage_number}",
            "lines": [
                {
                    "title": f"{label} 12-Month Renewal",
                    "description": f"Coverage {cov.coverage_number} | Serial {cov.serial_number}",
                    "quantity": Decimal("1"),
                    "unit_price_aed": _q2(renewal_price_aed),
                    "discount_aed": Decimal("0"),
                    "vat_rate_pct": Decimal("5"),
                }
            ],
        },
    )


async def renew_coverage(
    db: AsyncSession,
    *,
    coverage_id: uuid.UUID,
    plan_tier: str,
    months: int,
    notes: str | None,
) -> HardwareCoverageDetailOut:
    cov = await db.get(HardwareCoverage, coverage_id)
    if cov is None:
        raise HTTPException(404, detail="Hardware coverage record not found")

    today = datetime.now(timezone.utc).date()
    base_dt = cov.care_plus_expires_at if cov.care_plus_expires_at and cov.care_plus_expires_at > today else today
    new_end = base_dt + timedelta(days=30 * months if months != 12 else 365)

    tiers_cfg = await get_coverage_tiers_config(db)
    max_inc, fee_aed, annual_insp, _, _, _, _ = _resolve_tier_from_config(
        tiers_cfg.tiers, plan_tier, cov.product_name
    )
    cov.plan_tier = plan_tier
    cov.status = "active"
    cov.care_plus_expires_at = new_end if plan_tier != "warranty_only" else None
    if cov.warranty_expires_at < new_end:
        cov.warranty_expires_at = new_end
    cov.max_incidents = max_inc
    cov.incidents_used = 0
    cov.service_fee_aed = fee_aed
    cov.annual_inspection_included = annual_insp
    cov.renewed_count = int(cov.renewed_count or 0) + 1
    if notes and notes.strip():
        cov.notes = notes.strip()
    cov.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(cov)
    return await serialize_coverage_detail(db, cov)
