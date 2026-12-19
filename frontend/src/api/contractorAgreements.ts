import { api } from "@/api/client";

export interface ComplianceRequirementItem {
  key: string;
  label: string;
  required_for: string;
  received: boolean;
  verified_by_name?: string | null;
  verified_at?: string | null;
}

export interface PartnerDocumentRequirement {
  key: string;
  doc_type: string;
  label: string;
  requirement: "required" | "optional";
  schedule: "all" | "A" | "B";
  audience: "all" | "uae" | "international";
  uploaded: boolean;
  verified: boolean;
}

export interface ContractorAgreement {
  id: string;
  user_id: string;
  ref_number: string;
  schedules: string[];
  status: "pending_signature" | "signed" | "superseded" | "voided";
  effective_date: string;
  full_legal_name: string;
  nationality?: string | null;
  id_type?: "passport" | "emirates_id" | null;
  id_number?: string | null;
  residential_address?: string | null;
  country?: string | null;
  email: string;
  mobile?: string | null;
  photo_consent?: boolean | null;
  details_complete: boolean;
  is_uae_resident: boolean;
  document_requirements: PartnerDocumentRequirement[];
  required_docs_complete: boolean;
  missing_required_docs: string[];
  unsigned_pdf_url?: string | null;
  signed_pdf_url?: string | null;
  signed_at?: string | null;
  superseded_by_id?: string | null;
  compliance_items: ComplianceRequirementItem[];
  created_at: string;
  updated_at: string;
}

export interface VaultDocumentItem {
  id: string;
  document_type: string;
  file_url: string;
  uploaded_at: string;
}

export interface AdminContractorAgreementBundle {
  user_id: string;
  full_name: string;
  email: string;
  roles: string[];
  active_agreement?: ContractorAgreement | null;
  history: ContractorAgreement[];
  vault_documents: VaultDocumentItem[];
}

export async function getMyContractorAgreementApi() {
  const { data } = await api.get<ContractorAgreement | null>("/contractor-agreements/me");
  return data;
}

export async function updateMyContractorAgreementDetailsApi(body: {
  full_legal_name: string;
  nationality: string;
  id_type: "passport" | "emirates_id";
  id_number: string;
  residential_address: string;
  country: string;
  mobile: string;
  photo_consent: boolean;
}) {
  const { data } = await api.put<ContractorAgreement>("/contractor-agreements/me/details", body);
  return data;
}

export async function signMyContractorAgreementApi(signature_data: string) {
  const { data } = await api.post<ContractorAgreement>("/contractor-agreements/me/sign", {
    signature_data,
  });
  return data;
}

export async function getAdminUserAgreementBundleApi(userId: string) {
  const { data } = await api.get<AdminContractorAgreementBundle>(
    `/contractor-agreements/admin/user/${userId}`,
  );
  return data;
}

export async function issueAdminContractorAgreementApi(
  userId: string,
  body: { schedules: ("A" | "B")[]; effective_date?: string },
) {
  const { data } = await api.post<ContractorAgreement>(
    `/contractor-agreements/admin/user/${userId}/issue`,
    body,
  );
  return data;
}

export async function updateAdminComplianceChecksApi(
  agreementId: string,
  checks: { key: string; received: boolean }[],
) {
  const { data } = await api.patch<ContractorAgreement>(
    `/contractor-agreements/admin/${agreementId}/compliance`,
    { checks },
  );
  return data;
}
