"""Configurable Sales & BD Partner policy engine (zero hardcoding)."""

from __future__ import annotations

import json
import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.shop_item import ShopItem
from app.models.sales.config import SalesPipelineStage, SalesResource
from app.models.sales.lead import SalesLead
from app.models.sales.partner import SalesOnboardingItem, SalesOnboardingStage
from app.models.website_estimator import WebsiteEstimatorProgram
from app.schemas.sales import (
    BdDocumentRequirementConfig,
    OfferingOut,
    OnboardingItemCreate,
    OnboardingItemOut,
    OnboardingItemUpdate,
    OnboardingStageCreate,
    OnboardingStageOut,
    OnboardingStageUpdate,
    PipelineStageCreate,
    PipelineStageOut,
    PipelineStageUpdate,
    SalesFullConfigOut,
    SalesResourceCreate,
    SalesResourceOut,
    SalesResourceUpdate,
    SalesRulesConfig,
    SalesTimeLimitsConfig,
    ShopProductOfferingOut,
    ShopProductSalesUpdate,
    TrackConfig,
)
from app.services import storage
from app.services.settings import get_portal_setting, set_portal_setting

SALES_RESOURCES_BUCKET = "sales-resources"
SALES_ONBOARDING_ASSETS_BUCKET = "sales-onboarding-assets"
_TIME_LIMITS_KEY = "sales_time_limits"
_RULES_KEY = "sales_rules"
_DOCUMENT_REQUIREMENTS_KEY = "sales_document_requirements"
_HIDDEN_SHOP_ITEMS_KEY = "sales_hidden_shop_item_ids"

DEFAULT_DOCUMENT_REQUIREMENTS: list[BdDocumentRequirementConfig] = [
    BdDocumentRequirementConfig(
        key="passport_eid",
        doc_type="Passport / Emirates ID",
        label="Copy of passport (and Emirates ID if UAE-based).",
        requirement="required",
        schedule="all",
        audience="all",
    ),
    BdDocumentRequirementConfig(
        key="freelance_permit",
        doc_type="Freelance Permit / Trade License",
        label="Valid freelance permit or trade license.",
        requirement="required",
        schedule="all",
        audience="all",
    ),
    BdDocumentRequirementConfig(
        key="residence_proof",
        doc_type="Proof of Non-SpacePoint Residence",
        label="Proof that UAE residence status is not sponsored by SpacePoint.",
        requirement="required",
        schedule="all",
        audience="uae",
    ),
    BdDocumentRequirementConfig(
        key="vat_certificate",
        doc_type="VAT Registration Certificate",
        label="VAT registration certificate, if registered.",
        requirement="optional",
        schedule="all",
        audience="all",
    ),
    BdDocumentRequirementConfig(
        key="good_conduct",
        doc_type="Good Conduct Certificate",
        label="Good conduct certificate (police clearance).",
        requirement="required",
        schedule="B",
        audience="all",
    ),
    BdDocumentRequirementConfig(
        key="safeguarding_briefing",
        doc_type="Safeguarding & Kit Safety Briefing",
        label="Safeguarding and kit safety briefing completed.",
        requirement="required",
        schedule="B",
        audience="all",
    ),
]

DEFAULT_TIME_LIMITS = SalesTimeLimitsConfig(
    review_sla_business_days=2,
    first_outreach_days=7,
    update_interval_days=14,
    initial_protection_days=60,
    default_extension_days=30,
    max_extensions=2,
    expiry_warning_days=7,
    onboarding_deadline_days=7,
    onboarding_extension_days=1,
)

DEFAULT_RULES = SalesRulesConfig(
    default_active_cap=5,
    default_commission_rate_pct=10.0,
    tracks=[
        TrackConfig(key="referral", label="Qualified Referral"),
        TrackConfig(key="active_bd", label="Active BD"),
    ],
    lead_sources=["Team", "BD Partner", "Website", "Referral"],
)

_DEFAULT_STAGES = [
    ("target_id", "Target Identification", 1, False, False),
    ("initial_outreach", "Initial Outreach", 2, True, False),
    ("discovery_call", "Discovery Call", 3, True, False),
    ("proposal", "Proposal", 4, True, False),
    ("agreement", "Agreement", 5, False, True),
]

_DEFAULT_ONBOARDING_ITEMS = [
    {
        "stage_index": 0,
        "sort_order": 1,
        "item_type": "video",
        "title": "SpacePoint Programs & Playbook Overview",
        "duration_label": "12 min",
        "description": "Overview of SatKit programs, Journey Program Teacher-of-Trainers model, and centralized closing.",
        "config": {"video_url": ""},
        "is_required": True,
    },
    {
        "stage_index": 0,
        "sort_order": 2,
        "item_type": "text",
        "title": "Partner Playbook & Commission Policy",
        "duration_label": "4 min read",
        "description": "Lead protection window rules, SLA update cadence, Qualified Referral vs Active BD tracks, and collections-based commissions.",
        "config": {
            "body_markdown": (
                "## How BD Partnering Works at SpacePoint\n\n"
                "Before approaching any school, university, or corporate partner, review these core operating rules:\n\n"
                "### 1. Opportunity-Specific Protection\n"
                "- Approved leads lock a **specific opportunity** (program track + cohort/proposal) under your name for the configured protection window.\n"
                "- Keep activity notes up to date on your active opportunities so SpacePoint Ops can support you and avoid expiry warnings.\n\n"
                "### 2. Contribution Tracks & Centralized Closing\n"
                "- **Qualified Referral:** You introduce the decision-maker and hand the relationship off to SpacePoint.\n"
                "- **Active BD:** You manage discovery and follow-ups alongside SpacePoint.\n"
                "- SpacePoint validates all final pricing, scope, proposals, and contracts centrally.\n\n"
                "### 3. Collections-Based Commissions\n"
                "- Commissions become eligible only upon **eligible customer cash collected (excluding VAT and refunds)** — never upon signing an MOU alone.\n"
            ),
        },
        "is_required": True,
    },
    {
        "stage_index": 0,
        "sort_order": 3,
        "item_type": "quiz",
        "title": "Offerings & Qualification Check",
        "duration_label": "3 questions",
        "description": "Confirm understanding of SpacePoint offerings and centralized closing rules.",
        "config": {
            "pass_score": 100,
            "questions": [
                {
                    "id": "q1",
                    "prompt": "Which program trains internal teachers for long-term institutional delivery?",
                    "options": [
                        "Quick Flight Workshop",
                        "Journey Program (ToT)",
                        "Madar Online Live Course",
                    ],
                    "correct": 1,
                    "explanation": "The Journey Program follows our Teacher-of-Trainers (ToT) model so institutions build internal delivery capacity.",
                },
                {
                    "id": "q2",
                    "prompt": "When does a partner commission become eligible for payout?",
                    "options": [
                        "Upon MOU signing",
                        "Upon eligible customer cash collected (ex. VAT)",
                        "Upon lead approval",
                    ],
                    "correct": 1,
                    "explanation": "Commissions are calculated from verified receipts of eligible customer cash collected, excluding VAT.",
                },
                {
                    "id": "q3",
                    "prompt": "Who validates pricing, proposals, and final contracts?",
                    "options": [
                        "The BD Partner independently",
                        "SpacePoint centrally",
                        "Either party",
                    ],
                    "correct": 1,
                    "explanation": "Partners introduce and nurture opportunities while SpacePoint centrally approves pricing, scope, and contracts.",
                },
            ],
        },
        "is_required": True,
    },
    {
        "stage_index": 1,
        "sort_order": 1,
        "item_type": "upload",
        "title": "2-Minute Pitch Video Link or File",
        "duration_label": "Required submission",
        "description": "Share an unlisted video link or recording introducing SpacePoint to an education decision-maker.",
        "config": {"accept_url": True, "accept_file": True},
        "is_required": True,
    },
]

_DEFAULT_ONBOARDING_STAGES = [
    {
        "sort_order": 1,
        "title": "Stage 1: Foundations & Playbook",
        "description": "Watch the introduction, read the partner playbook, and pass the qualification quiz.",
        "requires_approval": False,
        "deadline_days": 5,
    },
    {
        "sort_order": 2,
        "title": "Stage 2: Pitch Submission & Review",
        "description": "Submit your 2-minute pitch video for SpacePoint team review.",
        "requires_approval": True,
        "deadline_days": 3,
    },
]


async def get_time_limits(db: AsyncSession) -> SalesTimeLimitsConfig:
    raw = await get_portal_setting(db, _TIME_LIMITS_KEY, "")
    if not raw:
        return DEFAULT_TIME_LIMITS.model_copy()
    try:
        return SalesTimeLimitsConfig.model_validate(json.loads(raw))
    except Exception:
        return DEFAULT_TIME_LIMITS.model_copy()


async def update_time_limits(db: AsyncSession, body: SalesTimeLimitsConfig) -> SalesTimeLimitsConfig:
    await set_portal_setting(db, _TIME_LIMITS_KEY, body.model_dump_json())
    await db.commit()
    return body


async def get_rules(db: AsyncSession) -> SalesRulesConfig:
    raw = await get_portal_setting(db, _RULES_KEY, "")
    if not raw:
        return DEFAULT_RULES.model_copy(deep=True)
    try:
        return SalesRulesConfig.model_validate(json.loads(raw))
    except Exception:
        return DEFAULT_RULES.model_copy(deep=True)


async def update_rules(db: AsyncSession, body: SalesRulesConfig) -> SalesRulesConfig:
    await set_portal_setting(db, _RULES_KEY, body.model_dump_json())
    await db.commit()
    return body


async def ensure_sales_defaults_seeded(db: AsyncSession) -> None:
    """Idempotently seed starter pipeline stages and staged onboarding curriculum."""
    changed = False

    stage_exists = (await db.execute(select(SalesPipelineStage.id).limit(1))).first()
    if not stage_exists:
        for key, label, order, partner_set, terminal in _DEFAULT_STAGES:
            db.add(
                SalesPipelineStage(
                    key=key,
                    label=label,
                    sort_order=order,
                    partner_can_set=partner_set,
                    is_terminal=terminal,
                    is_active=True,
                )
            )
        changed = True

    ob_stages = (
        (
            await db.execute(
                select(SalesOnboardingStage).order_by(SalesOnboardingStage.sort_order.asc())
            )
        )
        .scalars()
        .all()
    )
    if not ob_stages:
        created_stages: list[SalesOnboardingStage] = []
        for s_def in _DEFAULT_ONBOARDING_STAGES:
            st = SalesOnboardingStage(id=uuid.uuid4(), **s_def)
            db.add(st)
            created_stages.append(st)
        await db.flush()
        ob_stages = created_stages
        changed = True

    ob_exists = (await db.execute(select(SalesOnboardingItem.id).limit(1))).first()
    if not ob_exists:
        for raw_item in _DEFAULT_ONBOARDING_ITEMS:
            item_data = {k: v for k, v in raw_item.items() if k != "stage_index"}
            s_idx = min(int(raw_item.get("stage_index", 0)), len(ob_stages) - 1)
            db.add(SalesOnboardingItem(stage_id=ob_stages[s_idx].id, **item_data))
        changed = True
    else:
        orphans = (
            (
                await db.execute(
                    select(SalesOnboardingItem).where(SalesOnboardingItem.stage_id.is_(None))
                )
            )
            .scalars()
            .all()
        )
        if orphans and ob_stages:
            for orphan in orphans:
                target_stage = (
                    ob_stages[1]
                    if orphan.item_type == "upload" and len(ob_stages) > 1
                    else ob_stages[0]
                )
                orphan.stage_id = target_stage.id
            changed = True

    if changed:
        await db.commit()


async def list_stages(db: AsyncSession, *, active_only: bool = False) -> list[PipelineStageOut]:
    await ensure_sales_defaults_seeded(db)
    q = select(SalesPipelineStage).order_by(SalesPipelineStage.sort_order.asc())
    if active_only:
        q = q.where(SalesPipelineStage.is_active == True)  # noqa: E712
    rows = (await db.execute(q)).scalars().all()
    return [
        PipelineStageOut(
            id=r.id,
            key=r.key,
            label=r.label,
            sort_order=r.sort_order,
            partner_can_set=r.partner_can_set,
            is_terminal=r.is_terminal,
            is_active=r.is_active,
            exit_criteria=r.exit_criteria,
            playbook_hint=r.playbook_hint,
        )
        for r in rows
    ]


async def create_stage(db: AsyncSession, body: PipelineStageCreate) -> PipelineStageOut:
    existing = (
        await db.execute(select(SalesPipelineStage).where(SalesPipelineStage.key == body.key))
    ).scalars().first()
    if existing:
        raise HTTPException(status_code=409, detail="Stage key already exists")
    row = SalesPipelineStage(
        key=body.key.strip(),
        label=body.label.strip(),
        sort_order=body.sort_order,
        partner_can_set=body.partner_can_set,
        is_terminal=body.is_terminal,
        is_active=body.is_active,
        exit_criteria=body.exit_criteria.strip() if body.exit_criteria else None,
        playbook_hint=body.playbook_hint.strip() if body.playbook_hint else None,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return PipelineStageOut(
        id=row.id,
        key=row.key,
        label=row.label,
        sort_order=row.sort_order,
        partner_can_set=row.partner_can_set,
        is_terminal=row.is_terminal,
        is_active=row.is_active,
        exit_criteria=row.exit_criteria,
        playbook_hint=row.playbook_hint,
    )


async def update_stage(
    db: AsyncSession, stage_id: uuid.UUID, body: PipelineStageUpdate
) -> PipelineStageOut:
    row = await db.get(SalesPipelineStage, stage_id)
    if not row:
        raise HTTPException(status_code=404, detail="Stage not found")
    for field in ("label", "sort_order", "partner_can_set", "is_terminal", "is_active"):
        val = getattr(body, field)
        if val is not None:
            setattr(row, field, val)
    if body.exit_criteria is not None:
        row.exit_criteria = body.exit_criteria.strip() or None
    if body.playbook_hint is not None:
        row.playbook_hint = body.playbook_hint.strip() or None
    await db.commit()
    await db.refresh(row)
    return PipelineStageOut(
        id=row.id,
        key=row.key,
        label=row.label,
        sort_order=row.sort_order,
        partner_can_set=row.partner_can_set,
        is_terminal=row.is_terminal,
        is_active=row.is_active,
        exit_criteria=row.exit_criteria,
        playbook_hint=row.playbook_hint,
    )


async def delete_stage(db: AsyncSession, stage_id: uuid.UUID) -> None:
    row = await db.get(SalesPipelineStage, stage_id)
    if not row:
        raise HTTPException(status_code=404, detail="Stage not found")
    in_use = (
        await db.execute(select(SalesLead.id).where(SalesLead.stage_key == row.key).limit(1))
    ).first()
    if in_use:
        raise HTTPException(
            status_code=409,
            detail="Cannot delete a stage currently used by existing leads; deactivate it instead.",
        )
    await db.delete(row)
    await db.commit()


async def list_offerings(db: AsyncSession, *, sales_only: bool = False) -> list[OfferingOut]:
    q = (
        select(WebsiteEstimatorProgram)
        .where(~WebsiteEstimatorProgram.name.ilike("help me choose"))
        .order_by(
            WebsiteEstimatorProgram.display_order.asc(),
            WebsiteEstimatorProgram.name.asc(),
        )
    )
    if sales_only:
        q = q.where(WebsiteEstimatorProgram.show_in_sales == True)  # noqa: E712
    rows = (await db.execute(q)).scalars().all()
    return [
        OfferingOut(
            id=r.id,
            slug=r.slug,
            title=r.name,
            tagline=r.tagline or "",
            duration=r.duration or "",
            basis=r.basis or "Per cohort",
            pricing_mode=r.pricing_mode or "fixed_cohort",
            price_aed=int(r.base_price or 0),
            show_on_website=bool(r.is_active),
            show_in_sales=bool(r.show_in_sales),
        )
        for r in rows
    ]


async def update_offering_sales_config(
    db: AsyncSession, program_id: uuid.UUID, body: OfferingSalesUpdate
) -> OfferingOut:
    row = await db.get(WebsiteEstimatorProgram, program_id)
    if not row:
        raise HTTPException(status_code=404, detail="Offering not found")
    if body.show_on_website is not None:
        row.is_active = body.show_on_website
    if body.show_in_sales is not None:
        row.show_in_sales = body.show_in_sales
    await db.commit()
    await db.refresh(row)
    return OfferingOut(
        id=row.id,
        slug=row.slug,
        title=row.name,
        tagline=row.tagline or "",
        duration=row.duration or "",
        basis=row.basis or "Per cohort",
        pricing_mode=row.pricing_mode or "fixed_cohort",
        price_aed=int(row.base_price or 0),
        show_on_website=bool(row.is_active),
        show_in_sales=bool(row.show_in_sales),
    )


async def hydrate_onboarding_item(
    r: SalesOnboardingItem, *, strip_quiz: bool = False
) -> OnboardingItemOut:
    cfg = dict(r.config or {})
    asset_url: str | None = None
    if cfg.get("asset_bucket") and cfg.get("asset_path"):
        try:
            asset_url = await storage.get_signed_url(
                str(cfg["asset_bucket"]), str(cfg["asset_path"]), expires_in=3600
            )
        except Exception:
            asset_url = None
    if strip_quiz and r.item_type == "quiz" and isinstance(cfg.get("questions"), list):
        cleaned = []
        for q in cfg["questions"]:
            if isinstance(q, dict):
                cleaned.append({k: v for k, v in q.items() if k not in ("correct", "explanation")})
        cfg["questions"] = cleaned
    return OnboardingItemOut(
        id=r.id,
        stage_id=r.stage_id,
        sort_order=r.sort_order,
        item_type=r.item_type,
        title=r.title,
        description=r.description,
        duration_label=r.duration_label,
        config=cfg,
        asset_url=asset_url,
        is_required=r.is_required,
        is_active=r.is_active,
    )


async def list_onboarding_stages(
    db: AsyncSession, *, active_only: bool = False
) -> list[OnboardingStageOut]:
    await ensure_sales_defaults_seeded(db)
    sq = select(SalesOnboardingStage).order_by(SalesOnboardingStage.sort_order.asc())
    iq = select(SalesOnboardingItem).order_by(SalesOnboardingItem.sort_order.asc())
    if active_only:
        sq = sq.where(SalesOnboardingStage.is_active == True)  # noqa: E712
        iq = iq.where(SalesOnboardingItem.is_active == True)  # noqa: E712
    stages = (await db.execute(sq)).scalars().all()
    items = (await db.execute(iq)).scalars().all()

    by_stage: dict[uuid.UUID, list[OnboardingItemOut]] = {}
    for it in items:
        if it.stage_id:
            by_stage.setdefault(it.stage_id, []).append(await hydrate_onboarding_item(it))

    return [
        OnboardingStageOut(
            id=st.id,
            sort_order=st.sort_order,
            title=st.title,
            description=st.description,
            requires_approval=bool(st.requires_approval),
            deadline_days=st.deadline_days,
            is_active=st.is_active,
            items=by_stage.get(st.id, []),
        )
        for st in stages
    ]


async def create_onboarding_stage(
    db: AsyncSession, body: OnboardingStageCreate
) -> OnboardingStageOut:
    await ensure_sales_defaults_seeded(db)
    row = SalesOnboardingStage(
        sort_order=body.sort_order,
        title=body.title.strip(),
        description=body.description,
        requires_approval=body.requires_approval,
        deadline_days=body.deadline_days,
        is_active=body.is_active,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return OnboardingStageOut(
        id=row.id,
        sort_order=row.sort_order,
        title=row.title,
        description=row.description,
        requires_approval=bool(row.requires_approval),
        deadline_days=row.deadline_days,
        is_active=row.is_active,
        items=[],
    )


async def update_onboarding_stage(
    db: AsyncSession, stage_id: uuid.UUID, body: OnboardingStageUpdate
) -> OnboardingStageOut:
    row = await db.get(SalesOnboardingStage, stage_id)
    if not row:
        raise HTTPException(status_code=404, detail="Onboarding stage not found")
    for field in ("sort_order", "title", "description", "requires_approval", "is_active"):
        val = getattr(body, field)
        if val is not None:
            setattr(row, field, val.strip() if isinstance(val, str) and field == "title" else val)
    if body.clear_deadline_days:
        row.deadline_days = None
    elif body.deadline_days is not None:
        row.deadline_days = body.deadline_days
    await db.commit()
    await db.refresh(row)
    stages = await list_onboarding_stages(db, active_only=False)
    for st in stages:
        if st.id == stage_id:
            return st
    raise HTTPException(status_code=404, detail="Onboarding stage not found")


async def delete_onboarding_stage(db: AsyncSession, stage_id: uuid.UUID) -> None:
    row = await db.get(SalesOnboardingStage, stage_id)
    if not row:
        raise HTTPException(status_code=404, detail="Onboarding stage not found")
    await db.delete(row)
    await db.commit()


async def list_onboarding_items(
    db: AsyncSession, *, active_only: bool = False
) -> list[OnboardingItemOut]:
    await ensure_sales_defaults_seeded(db)
    q = select(SalesOnboardingItem).order_by(SalesOnboardingItem.sort_order.asc())
    if active_only:
        q = q.where(SalesOnboardingItem.is_active == True)  # noqa: E712
    rows = (await db.execute(q)).scalars().all()
    return [await hydrate_onboarding_item(r) for r in rows]


async def create_onboarding_item(
    db: AsyncSession, body: OnboardingItemCreate
) -> OnboardingItemOut:
    await ensure_sales_defaults_seeded(db)
    stage_id = body.stage_id
    if stage_id is None:
        first_stage = (
            await db.execute(
                select(SalesOnboardingStage.id)
                .order_by(SalesOnboardingStage.sort_order.asc())
                .limit(1)
            )
        ).scalar()
        stage_id = first_stage
    row = SalesOnboardingItem(
        stage_id=stage_id,
        sort_order=body.sort_order,
        item_type=body.item_type,
        title=body.title.strip(),
        description=body.description,
        duration_label=body.duration_label,
        config=body.config,
        is_required=body.is_required,
        is_active=body.is_active,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return await hydrate_onboarding_item(row)


async def update_onboarding_item(
    db: AsyncSession, item_id: uuid.UUID, body: OnboardingItemUpdate
) -> OnboardingItemOut:
    row = await db.get(SalesOnboardingItem, item_id)
    if not row:
        raise HTTPException(status_code=404, detail="Onboarding step not found")
    existing_cfg = dict(row.config or {})
    for field in ("stage_id", "sort_order", "item_type", "title", "description", "duration_label", "is_required", "is_active"):
        val = getattr(body, field)
        if val is not None:
            setattr(row, field, val.strip() if isinstance(val, str) and field == "title" else val)
    if body.config is not None:
        merged_cfg = dict(body.config)
        for asset_k in ("asset_bucket", "asset_path", "asset_filename", "asset_content_type"):
            if asset_k not in merged_cfg and asset_k in existing_cfg and not merged_cfg.get("clear_asset"):
                merged_cfg[asset_k] = existing_cfg[asset_k]
        merged_cfg.pop("clear_asset", None)
        row.config = merged_cfg
    await db.commit()
    await db.refresh(row)
    return await hydrate_onboarding_item(row)


async def upload_onboarding_item_asset(
    db: AsyncSession,
    item_id: uuid.UUID,
    file_bytes: bytes,
    filename: str,
    content_type: str | None,
) -> OnboardingItemOut:
    row = await db.get(SalesOnboardingItem, item_id)
    if not row:
        raise HTTPException(status_code=404, detail="Onboarding step not found")
    if not file_bytes or not filename:
        raise HTTPException(status_code=422, detail="File is required")
    safe_name = filename.replace("/", "_").replace("\\", "_")
    file_path = f"items/{row.id}/{safe_name}"
    await storage.upload_to_path(
        SALES_ONBOARDING_ASSETS_BUCKET,
        file_path,
        file_bytes,
        content_type or "application/octet-stream",
    )
    cfg = dict(row.config or {})
    cfg["asset_bucket"] = SALES_ONBOARDING_ASSETS_BUCKET
    cfg["asset_path"] = file_path
    cfg["asset_filename"] = safe_name
    cfg["asset_content_type"] = content_type or "application/octet-stream"
    row.config = cfg
    await db.commit()
    await db.refresh(row)
    return await hydrate_onboarding_item(row)


async def delete_onboarding_item(db: AsyncSession, item_id: uuid.UUID) -> None:
    row = await db.get(SalesOnboardingItem, item_id)
    if not row:
        raise HTTPException(status_code=404, detail="Onboarding step not found")
    await db.delete(row)
    await db.commit()


async def _serialize_resource(r: SalesResource) -> SalesResourceOut:
    download_url: str | None = None
    if r.bucket and r.file_path:
        try:
            download_url = await storage.get_signed_url(r.bucket, r.file_path, expires_in=3600)
        except Exception:
            download_url = None
    return SalesResourceOut(
        id=r.id,
        kind=r.kind,
        title=r.title,
        category=r.category,
        format_label=r.format_label,
        body_items=list(r.body_items or []),
        download_url=download_url,
        external_url=r.external_url,
        sort_order=r.sort_order,
        is_active=r.is_active,
        updated_at=r.updated_at,
    )


async def list_resources(
    db: AsyncSession, *, kind: str | None = None, active_only: bool = True
) -> list[SalesResourceOut]:
    await ensure_sales_defaults_seeded(db)
    q = select(SalesResource).order_by(SalesResource.sort_order.asc(), SalesResource.created_at.desc())
    if kind:
        q = q.where(SalesResource.kind == kind)
    if active_only:
        q = q.where(SalesResource.is_active == True)  # noqa: E712
    rows = (await db.execute(q)).scalars().all()
    return [await _serialize_resource(r) for r in rows]


async def create_resource(
    db: AsyncSession,
    actor_user_id: uuid.UUID,
    body: SalesResourceCreate,
    *,
    file_bytes: bytes | None = None,
    filename: str | None = None,
    content_type: str | None = None,
) -> SalesResourceOut:
    bucket: str | None = None
    file_path: str | None = None
    if file_bytes and filename:
        safe_name = filename.replace("/", "_").replace("\\", "_")
        file_path = f"{uuid.uuid4()}/{safe_name}"
        bucket = SALES_RESOURCES_BUCKET
        await storage.upload_to_path(
            bucket, file_path, file_bytes, content_type or "application/octet-stream"
        )
    row = SalesResource(
        kind=body.kind,
        title=body.title.strip(),
        category=body.category,
        format_label=body.format_label,
        body_items=body.body_items,
        bucket=bucket,
        file_path=file_path,
        external_url=body.external_url,
        sort_order=body.sort_order,
        is_active=body.is_active,
        created_by=actor_user_id,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return await _serialize_resource(row)


async def update_resource(
    db: AsyncSession, resource_id: uuid.UUID, body: SalesResourceUpdate
) -> SalesResourceOut:
    row = await db.get(SalesResource, resource_id)
    if not row:
        raise HTTPException(status_code=404, detail="Resource not found")
    for field in ("title", "category", "format_label", "body_items", "external_url", "sort_order", "is_active"):
        val = getattr(body, field)
        if val is not None:
            setattr(row, field, val)
    await db.commit()
    await db.refresh(row)
    return await _serialize_resource(row)


async def delete_resource(db: AsyncSession, resource_id: uuid.UUID) -> None:
    row = await db.get(SalesResource, resource_id)
    if not row:
        raise HTTPException(status_code=404, detail="Resource not found")
    if row.bucket and row.file_path:
        try:
            await storage.delete_file(row.bucket, row.file_path)
        except Exception:
            pass
    await db.delete(row)
    await db.commit()


async def get_document_requirements(
    db: AsyncSession,
) -> list[BdDocumentRequirementConfig]:
    raw = await get_portal_setting(db, _DOCUMENT_REQUIREMENTS_KEY)
    if not raw:
        return [item.model_copy() for item in DEFAULT_DOCUMENT_REQUIREMENTS]
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list) and parsed:
            return [BdDocumentRequirementConfig(**item) for item in parsed]
    except Exception:
        pass
    return [item.model_copy() for item in DEFAULT_DOCUMENT_REQUIREMENTS]


async def update_document_requirements(
    db: AsyncSession,
    items: list[BdDocumentRequirementConfig],
) -> list[BdDocumentRequirementConfig]:
    payload = [item.model_dump() for item in items]
    await set_portal_setting(db, _DOCUMENT_REQUIREMENTS_KEY, json.dumps(payload))
    await db.commit()
    return await get_document_requirements(db)


async def _get_hidden_shop_item_ids(db: AsyncSession) -> set[str]:
    raw = await get_portal_setting(db, _HIDDEN_SHOP_ITEMS_KEY)
    if not raw:
        return set()
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return {str(x) for x in parsed}
    except Exception:
        pass
    return set()


async def list_shop_products(
    db: AsyncSession, *, sales_only: bool = False
) -> list[ShopProductOfferingOut]:
    hidden_ids = await _get_hidden_shop_item_ids(db)
    rows = (
        await db.execute(
            select(ShopItem).order_by(
                ShopItem.display_order.asc(),
                ShopItem.display_name.asc(),
            )
        )
    ).scalars().all()
    out: list[ShopProductOfferingOut] = []
    for r in rows:
        show = bool(r.is_published) and (str(r.id) not in hidden_ids)
        if sales_only and not show:
            continue
        out.append(
            ShopProductOfferingOut(
                id=r.id,
                slug=r.slug,
                title=r.display_name,
                category=r.category,
                product_type=r.product_type or "item",
                price_aed=float(r.price_aed or 0),
                is_published=bool(r.is_published),
                show_in_sales=str(r.id) not in hidden_ids,
            )
        )
    return out


async def update_shop_product_sales_config(
    db: AsyncSession, shop_item_id: uuid.UUID, body: ShopProductSalesUpdate
) -> ShopProductOfferingOut:
    row = await db.get(ShopItem, shop_item_id)
    if not row:
        raise HTTPException(status_code=404, detail="Shop product not found")
    hidden_ids = await _get_hidden_shop_item_ids(db)
    if body.show_in_sales:
        hidden_ids.discard(str(shop_item_id))
    else:
        hidden_ids.add(str(shop_item_id))
    await set_portal_setting(db, _HIDDEN_SHOP_ITEMS_KEY, json.dumps(sorted(hidden_ids)))
    await db.commit()
    return ShopProductOfferingOut(
        id=row.id,
        slug=row.slug,
        title=row.display_name,
        category=row.category,
        product_type=row.product_type or "item",
        price_aed=float(row.price_aed or 0),
        is_published=bool(row.is_published),
        show_in_sales=body.show_in_sales,
    )


async def get_full_config(db: AsyncSession) -> SalesFullConfigOut:
    await ensure_sales_defaults_seeded(db)
    time_limits = await get_time_limits(db)
    rules = await get_rules(db)
    doc_reqs = await get_document_requirements(db)
    stages = await list_stages(db, active_only=False)
    offerings = await list_offerings(db, sales_only=False)
    shop_products = await list_shop_products(db, sales_only=False)
    ob_stages = await list_onboarding_stages(db, active_only=False)
    ob_items = await list_onboarding_items(db, active_only=False)
    materials = await list_resources(db, kind="material", active_only=False)
    return SalesFullConfigOut(
        time_limits=time_limits,
        rules=rules,
        document_requirements=doc_reqs,
        stages=stages,
        offerings=offerings,
        shop_products=shop_products,
        onboarding_stages=ob_stages,
        onboarding_items=ob_items,
        materials=materials,
    )


def resolve_commission_rate_pct(rules: SalesRulesConfig) -> float:
    return float(rules.default_commission_rate_pct)
