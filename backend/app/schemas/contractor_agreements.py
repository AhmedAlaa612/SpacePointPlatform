"""Pydantic schemas for Unified Independent Contractor Agreements (SP-ICA-YYYY-NNN)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class ComplianceRequirementItemOut(BaseModel):
    key: str
    label: str
    required_for: str
    received: bool = False
    verified_by_name: str | None = None
    verified_at: datetime | None = None


class PartnerDocumentRequirementOut(BaseModel):
    key: str
    doc_type: str
    label: str
    requirement: Literal["required", "optional"]
    schedule: Literal["all", "A", "B"] = "all"
    audience: Literal["all", "uae", "international"]
    uploaded: bool = False
    verified: bool = False


class ContractorAgreementOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    ref_number: str
    schedules: list[str]
    status: str
    effective_date: date
    full_legal_name: str
    nationality: str | None = None
    id_type: Literal["passport", "emirates_id"] | None = None
    id_number: str | None = None
    residential_address: str | None = None
    country: str | None = None
    email: str
    mobile: str | None = None
    photo_consent: bool | None = None
    details_complete: bool = False
    is_uae_resident: bool = False
    document_requirements: list[PartnerDocumentRequirementOut] = Field(default_factory=list)
    required_docs_complete: bool = True
    missing_required_docs: list[str] = Field(default_factory=list)
    unsigned_pdf_url: str | None = None
    signed_pdf_url: str | None = None
    signed_at: datetime | None = None
    superseded_by_id: uuid.UUID | None = None
    compliance_items: list[ComplianceRequirementItemOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ContractorAgreementDetailsIn(BaseModel):
    full_legal_name: str = Field(min_length=2, max_length=255)
    nationality: str = Field(min_length=2, max_length=120)
    id_type: Literal["passport", "emirates_id"]
    id_number: str = Field(min_length=3, max_length=120)
    residential_address: str = Field(min_length=2, max_length=300)
    country: str = Field(min_length=2, max_length=120)
    mobile: str = Field(min_length=4, max_length=80)
    photo_consent: bool


class ContractorAgreementSignIn(BaseModel):
    signature_data: str = Field(min_length=20)


class ContractorAgreementIssueIn(BaseModel):
    schedules: list[Literal["A", "B"]] = Field(min_length=1)
    effective_date: date | None = None


class ContractorComplianceCheckPatch(BaseModel):
    key: str
    received: bool


class ContractorComplianceUpdateIn(BaseModel):
    checks: list[ContractorComplianceCheckPatch] = Field(min_length=1)


class VaultDocumentOut(BaseModel):
    id: uuid.UUID
    document_type: str
    file_url: str
    uploaded_at: datetime


class AdminContractorAgreementBundleOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    roles: list[str]
    active_agreement: ContractorAgreementOut | None = None
    history: list[ContractorAgreementOut] = Field(default_factory=list)
    vault_documents: list[VaultDocumentOut] = Field(default_factory=list)
