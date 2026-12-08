import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Eye, Plus, Trash2 } from "lucide-react"
import {
  createCommercialDocApi,
  getClientIndividualsApi,
  getClientOrganizationsApi,
  getCommercialSettingsApi,
  getItemsApi,
  previewCommercialDocPdfApi,
  updateCommercialDocApi,
} from "@/api/inventory"
import { Field, Modal } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import type {
  CommercialDocLineInput,
  CommercialDocStatus,
  CommercialDocType,
  CommercialDocumentDetail,
} from "@/types/inventory"
import { cn } from "@/lib/utils"

interface DraftDocLine {
  key: string
  item_id: string
  title: string
  description: string
  quantity: string
  unit_price_aed: string
  discount_aed: string
  vat_rate_pct: string
}

const PAYMENT_TERM_PRESETS = [
  {
    label: "50% Upfront + 50% Net 30",
    text: "A 50% upfront payment is due by the due date specified on this invoice, with the remaining 50% payable within 30 days of delivery.",
  },
  {
    label: "Full Net 30",
    text: "Full payment within 30 days after delivery.",
  },
  {
    label: "Full Before Delivery",
    text: "Full payment before the delivery.",
  },
] as const

function addOneMonthIso(startIso: string): string {
  const parts = startIso.split("-").map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ""
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString().slice(0, 10)
}

function emptyLine(defaultVat = "5"): DraftDocLine {
  return {
    key: Math.random().toString(36).slice(2),
    item_id: "",
    title: "",
    description: "",
    quantity: "1",
    unit_price_aed: "",
    discount_aed: "0",
    vat_rate_pct: defaultVat,
  }
}

function extractError(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export function CommercialDocModal({
  doc,
  initialType = "quotation",
  initialContactId,
  initialOrganizationId,
  initialClientName,
  initialClientOrganizationName,
  initialClientTrn,
  initialClientEmail,
  initialClientPhone,
  initialClientAddress,
  initialTitle,
  initialNotes,
  initialPaymentReference,
  initialLines,
  shopOrderId,
  websiteLeadId,
  onClose,
  onSaved,
}: {
  doc?: CommercialDocumentDetail | null
  initialType?: CommercialDocType
  initialContactId?: string | null
  initialOrganizationId?: string | null
  initialClientName?: string | null
  initialClientOrganizationName?: string | null
  initialClientTrn?: string | null
  initialClientEmail?: string | null
  initialClientPhone?: string | null
  initialClientAddress?: string | null
  initialTitle?: string | null
  initialNotes?: string | null
  initialPaymentReference?: string | null
  initialLines?: Array<{
    item_id?: string | null
    title: string
    description?: string | null
    quantity: number
    unit_price_aed: number
    discount_aed?: number
    vat_rate_pct?: number
  }>
  shopOrderId?: string | null
  websiteLeadId?: string | null
  onClose: () => void
  onSaved?: (saved: CommercialDocumentDetail) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const isEdit = !!doc

  const { data: individuals = [] } = useQuery({
    queryKey: ["inv-client-individuals", "", false],
    queryFn: () => getClientIndividualsApi({ clients_only: false }),
  })
  const { data: organizations = [] } = useQuery({
    queryKey: ["inv-client-organizations", ""],
    queryFn: () => getClientOrganizationsApi(),
  })
  const { data: items = [] } = useQuery({
    queryKey: ["inv-items"],
    queryFn: () => getItemsApi(),
  })
  const { data: commSettings } = useQuery({
    queryKey: ["inv-commercial-docs", "settings"],
    queryFn: getCommercialSettingsApi,
  })

  const [docType, setDocType] = useState<CommercialDocType>(doc?.doc_type ?? initialType)
  const [docNumber, setDocNumber] = useState(doc?.doc_number ?? "")
  const [status, setStatus] = useState<CommercialDocStatus>(
    doc?.status ?? (initialType === "receipt" ? "paid" : "draft"),
  )
  const [title, setTitle] = useState(doc?.title ?? initialTitle ?? "")
  const [contactId, setContactId] = useState(doc?.contact_id ?? initialContactId ?? "")
  const [organizationId, setOrganizationId] = useState(
    doc?.organization_id ?? initialOrganizationId ?? "",
  )
  const [clientName, setClientName] = useState(doc?.client_name ?? initialClientName ?? "")
  const [clientOrgName, setClientOrgName] = useState(
    doc?.client_organization_name ?? initialClientOrganizationName ?? "",
  )
  const [clientTrn, setClientTrn] = useState(doc?.client_trn ?? initialClientTrn ?? "")
  const [clientEmail, setClientEmail] = useState(doc?.client_email ?? initialClientEmail ?? "")
  const [clientPhone, setClientPhone] = useState(doc?.client_phone ?? initialClientPhone ?? "")
  const [clientAddress, setClientAddress] = useState(
    doc?.client_address ?? initialClientAddress ?? "",
  )
  const initialIssueDate = doc?.issue_date ?? new Date().toISOString().slice(0, 10)
  const [issueDate, setIssueDate] = useState(initialIssueDate)
  const [dueOrValidDate, setDueOrValidDate] = useState(
    doc?.due_or_valid_date ?? (initialType === "receipt" ? "" : addOneMonthIso(initialIssueDate)),
  )
  const [dueManuallyEdited, setDueManuallyEdited] = useState(Boolean(doc?.due_or_valid_date))
  const [includeVat, setIncludeVat] = useState<boolean>(() => {
    if (doc) return Number(doc.vat_rate_pct ?? 5) > 0 || doc.lines.some((l) => Number(l.vat_rate_pct) > 0)
    if (initialLines && initialLines.length > 0) {
      return initialLines.some((l) => Number(l.vat_rate_pct ?? 5) > 0)
    }
    return true
  })
  const [paymentMethod, setPaymentMethod] = useState(doc?.payment_method ?? "")
  const [paymentReference, setPaymentReference] = useState(
    doc?.payment_reference ?? initialPaymentReference ?? "",
  )
  const [introText, setIntroText] = useState(doc?.intro_text ?? "")
  const [paymentTerms, setPaymentTerms] = useState(doc?.payment_terms ?? "")
  const [termsConditions, setTermsConditions] = useState(doc?.terms_conditions ?? "")
  const [notes, setNotes] = useState(doc?.notes ?? initialNotes ?? "")
  const [includeStamp, setIncludeStamp] = useState(doc?.include_stamp ?? true)
  const [includeSignature, setIncludeSignature] = useState(doc?.include_signature ?? true)
  const [includeBankDetails, setIncludeBankDetails] = useState(
    doc?.include_bank_details ?? initialType !== "receipt",
  )
  const [defaultsApplied, setDefaultsApplied] = useState(isEdit)
  const [error, setError] = useState("")

  const [lines, setLines] = useState<DraftDocLine[]>(() => {
    if (doc && doc.lines.length > 0) {
      return doc.lines.map((ln) => ({
        key: ln.id,
        item_id: ln.item_id ?? "",
        title: ln.title,
        description: ln.description ?? "",
        quantity: String(ln.quantity),
        unit_price_aed: String(ln.unit_price_aed),
        discount_aed: String(ln.discount_aed),
        vat_rate_pct: String(ln.vat_rate_pct),
      }))
    }
    if (initialLines && initialLines.length > 0) {
      return initialLines.map((ln, idx) => ({
        key: `init-${idx}`,
        item_id: ln.item_id ?? "",
        title: ln.title,
        description: ln.description ?? "",
        quantity: String(ln.quantity),
        unit_price_aed: String(ln.unit_price_aed),
        discount_aed: String(ln.discount_aed ?? 0),
        vat_rate_pct: String(ln.vat_rate_pct ?? 5),
      }))
    }
    return [emptyLine("5")]
  })

  useEffect(() => {
    if (defaultsApplied || !commSettings) return
    if (docType === "quotation") {
      setIntroText(commSettings.default_quotation_intro)
      setPaymentTerms(commSettings.default_quotation_payment_terms)
      setTermsConditions(commSettings.default_quotation_terms)
    } else if (docType === "invoice") {
      setIntroText(commSettings.default_invoice_intro)
      setPaymentTerms(commSettings.default_invoice_payment_terms)
      setTermsConditions(commSettings.default_invoice_terms)
    } else {
      setIntroText(commSettings.default_receipt_intro)
      setPaymentTerms("")
      setTermsConditions("")
    }
    setDefaultsApplied(true)
  }, [commSettings, docType, defaultsApplied])

  const handleSelectIndividual = (cid: string) => {
    setContactId(cid)
    const found = individuals.find((c) => c.id === cid)
    if (!found) return
    setClientName(found.full_name)
    if (found.trn) setClientTrn(found.trn)
    if (found.email) setClientEmail(found.email)
    if (found.primary_phone_e164) setClientPhone(found.primary_phone_e164)
    if (found.billing_address) setClientAddress(found.billing_address)
    if (found.organization_id && !organizationId) {
      setOrganizationId(found.organization_id)
    }
    if (found.organization_name && !clientOrgName) {
      setClientOrgName(found.organization_name)
    }
  }

  const handleSelectOrganization = (oid: string) => {
    setOrganizationId(oid)
    const org = organizations.find((o) => o.id === oid)
    if (!org) return
    setClientOrgName(org.name_latin)
    if (!clientName) setClientName(org.primary_contact_name || org.name_latin)
    if (org.trn) setClientTrn(org.trn)
    if (org.billing_email && !clientEmail) setClientEmail(org.billing_email)
    if (org.billing_phone && !clientPhone) setClientPhone(org.billing_phone)
    if (org.billing_address && !clientAddress) setClientAddress(org.billing_address)
  }

  const parsedLines: CommercialDocLineInput[] = useMemo(() => {
    const out: CommercialDocLineInput[] = []
    for (const ln of lines) {
      const t = ln.title.trim()
      const q = Number(ln.quantity)
      const p = Number(ln.unit_price_aed)
      if (!t || !Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0) continue
      const d = Number(ln.discount_aed || 0)
      const v = Number(ln.vat_rate_pct === "" ? 5 : ln.vat_rate_pct)
      out.push({
        item_id: ln.item_id || null,
        title: t,
        description: ln.description.trim() || null,
        quantity: q,
        unit_price_aed: p,
        discount_aed: Number.isFinite(d) && d >= 0 ? d : 0,
        vat_rate_pct: Number.isFinite(v) && v >= 0 ? v : 5,
      })
    }
    return out
  }, [lines])

  const totals = useMemo(() => {
    let sub = 0
    let vat = 0
    for (const ln of parsedLines) {
      const lineSub = Math.max(0, ln.quantity * ln.unit_price_aed - (ln.discount_aed ?? 0))
      const lineVat = lineSub * ((ln.vat_rate_pct ?? 5) / 100)
      sub += lineSub
      vat += lineVat
    }
    return {
      sub: Math.round(sub * 100) / 100,
      vat: Math.round(vat * 100) / 100,
      grand: Math.round((sub + vat) * 100) / 100,
    }
  }, [parsedLines])

  const buildCommonPayload = () => {
    if (!clientName.trim()) throw new Error("Client name is required")
    if (parsedLines.length === 0) throw new Error("Add at least one valid line item")

    return {
      doc_number: docNumber.trim() || undefined,
      status,
      title: title.trim() || null,
      contact_id: contactId || null,
      organization_id: organizationId || null,
      client_name: clientName.trim(),
      client_organization_name: clientOrgName.trim() || null,
      client_trn: clientTrn.trim() || null,
      client_email: clientEmail.trim() || null,
      client_phone: clientPhone.trim() || null,
      client_address: clientAddress.trim() || null,
      issue_date: issueDate || null,
      due_or_valid_date: dueOrValidDate || null,
      vat_rate_pct: includeVat ? 5 : 0,
      payment_method: paymentMethod.trim() || null,
      payment_reference: paymentReference.trim() || null,
      intro_text: introText.trim() || null,
      payment_terms: paymentTerms.trim() || null,
      terms_conditions: termsConditions.trim() || null,
      notes: notes.trim() || null,
      include_stamp: includeStamp,
      include_signature: includeSignature,
      include_bank_details: includeBankDetails,
      lines: parsedLines,
    }
  }

  const previewMut = useMutation({
    mutationFn: () => {
      const common = buildCommonPayload()
      return previewCommercialDocPdfApi({
        doc_type: docType,
        shop_order_id: shopOrderId ?? null,
        ...common,
      })
    },
    onError: (err) => setError(extractError(err, "Could not generate preview PDF")),
  })

  const saveMut = useMutation({
    mutationFn: () => {
      const common = buildCommonPayload()

      if (isEdit && doc) {
        return updateCommercialDocApi({
          id: doc.id,
          ...common,
          issue_date: issueDate,
        })
      }
      return createCommercialDocApi({
        doc_type: docType,
        shop_order_id: shopOrderId ?? null,
        website_lead_id: websiteLeadId ?? null,
        ...common,
      })
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs"] })
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      qc.invalidateQueries({ queryKey: ["inv-client-organizations"] })
      qc.invalidateQueries({ queryKey: ["estimator-requests"] })
      if (saved.contact_id) {
        qc.invalidateQueries({ queryKey: ["inv-client-individual", saved.contact_id] })
      }
      if (saved.organization_id) {
        qc.invalidateQueries({ queryKey: ["inv-client-organization", saved.organization_id] })
      }
      toast.success(isEdit ? `${saved.doc_number} updated` : `${saved.doc_number} created`)
      onSaved?.(saved)
      onClose()
    },
    onError: (err) => setError(extractError(err, "Could not save document")),
  })

  const typeLabel =
    docType === "quotation" ? "Quotation" : docType === "receipt" ? "Payment Receipt" : "Tax Invoice"
  const dateLabel =
    docType === "quotation" ? "Valid Until" : docType === "receipt" ? "Payment Date" : "Due Date"

  return (
    <Modal
      title={isEdit ? `Edit ${doc?.doc_number}` : `New ${typeLabel}`}
      onClose={onClose}
      maxWidth="sm:max-w-5xl max-w-5xl"
    >
      <div className="flex flex-col gap-5">
        {!isEdit && (
          <div className="grid grid-cols-3 gap-2">
            {(["quotation", "invoice", "receipt"] as CommercialDocType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setDocType(t)
                  setStatus(t === "receipt" ? "paid" : "draft")
                  setIncludeBankDetails(t !== "receipt")
                  setDefaultsApplied(false)
                }}
                className={cn(
                  "h-10 rounded-[10px] border-[3px] text-xs font-semibold capitalize cursor-pointer bg-transparent",
                  docType === t
                    ? "border-primary text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {t === "quotation" ? "Quotation" : t === "invoice" ? "Tax Invoice" : "Payment Receipt"}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Subject / Title" className="sm:col-span-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="SatKit Workshop / Hardware Supply"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Document Number">
            <input
              value={docNumber}
              onChange={(e) => setDocNumber(e.target.value)}
              placeholder="Auto-generated"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Status *">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as CommercialDocStatus)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm capitalize focus:outline-none focus:border-primary"
            >
              <option value="draft">Draft</option>
              <option value="issued">Issued</option>
              <option value="accepted">Accepted</option>
              <option value="paid">Paid</option>
              <option value="void">Void</option>
            </select>
          </Field>
        </div>

        {/* Client selector + snapshot */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Link Individual Client">
            <select
              value={contactId}
              onChange={(e) => handleSelectIndividual(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="">Select individual...</option>
              {individuals.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} {c.email ? `(${c.email})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Link Organization Client">
            <select
              value={organizationId}
              onChange={(e) => handleSelectOrganization(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="">Select organization...</option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name_latin} {o.trn ? `(${o.trn})` : ""}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <Field label="Client Name *">
            <input
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Organization Name">
            <input
              value={clientOrgName}
              onChange={(e) => setClientOrgName(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Client TRN">
            <input
              value={clientTrn}
              onChange={(e) => setClientTrn(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Client Email">
            <input
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Client Phone">
            <input
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Issue Date *">
            <input
              type="date"
              value={issueDate}
              onChange={(e) => {
                const next = e.target.value
                setIssueDate(next)
                if (!dueManuallyEdited && docType !== "receipt" && next) {
                  setDueOrValidDate(addOneMonthIso(next))
                }
              }}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label={dateLabel}>
            <input
              type="date"
              value={dueOrValidDate}
              onChange={(e) => {
                setDueOrValidDate(e.target.value)
                setDueManuallyEdited(true)
              }}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Payment Method">
            <input
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              placeholder="Bank Transfer / Stripe / Cash"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Payment Reference">
            <input
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        <Field label="Billing / License Address (supports multiple lines)">
          <textarea
            rows={2}
            value={clientAddress}
            onChange={(e) => setClientAddress(e.target.value)}
            placeholder={"Premises / Building, Street\nArea\nCity, Country"}
            className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>

        {/* Line Items Table */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Line Items
              </span>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeVat}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setIncludeVat(checked)
                    setLines((prev) =>
                      prev.map((r) => ({ ...r, vat_rate_pct: checked ? "5" : "0" })),
                    )
                  }}
                  className="w-4 h-4 accent-primary"
                />
                <span>Include 5% VAT</span>
              </label>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold tabular-nums">
              <span className="text-muted-foreground">Sub Total: AED {totals.sub.toFixed(2)}</span>
              {includeVat && (
                <span className="text-muted-foreground">VAT: AED {totals.vat.toFixed(2)}</span>
              )}
              <span className="text-sm font-bold text-primary">Total: AED {totals.grand.toFixed(2)}</span>
            </div>
          </div>

          <div className="overflow-x-auto border border-border rounded-[10px]">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Item *</th>
                  <th className="px-3 py-2 font-semibold">Description</th>
                  <th className="px-3 py-2 font-semibold text-right">Qty *</th>
                  <th className="px-3 py-2 font-semibold text-right">Rate AED *</th>
                  <th className="px-3 py-2 font-semibold text-right">Disc.</th>
                  <th className="px-3 py-2 font-semibold text-right">VAT %</th>
                  <th className="px-3 py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((ln) => (
                  <tr key={ln.key} className="align-top">
                    <td className="px-3 py-2 min-w-[200px]">
                      <div className="flex flex-col gap-1">
                        <select
                          value={ln.item_id}
                          onChange={(e) => {
                            const id = e.target.value
                            const found = items.find((i) => i.id === id)
                            setLines((prev) =>
                              prev.map((r) =>
                                r.key === ln.key
                                  ? {
                                      ...r,
                                      item_id: id,
                                      title: found ? found.name : r.title,
                                      description:
                                        found && !r.description
                                          ? found.description ?? ""
                                          : r.description,
                                    }
                                  : r,
                              ),
                            )
                          }}
                          className="w-full h-8 px-2 border border-border bg-background text-muted-foreground rounded-[10px] text-xs"
                        >
                          <option value="">Catalogue link...</option>
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}
                            </option>
                          ))}
                        </select>
                        <input
                          value={ln.title}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((r) => (r.key === ln.key ? { ...r, title: e.target.value } : r)),
                            )
                          }
                          placeholder="Line title *"
                          className="w-full h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2 min-w-[180px]">
                      <textarea
                        rows={2}
                        value={ln.description}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.key === ln.key ? { ...r, description: e.target.value } : r,
                            ),
                          )
                        }
                        className="w-full p-2 border border-border bg-background text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        value={ln.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.key === ln.key ? { ...r, quantity: e.target.value } : r,
                            ),
                          )
                        }
                        className="w-20 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={ln.unit_price_aed}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.key === ln.key ? { ...r, unit_price_aed: e.target.value } : r,
                            ),
                          )
                        }
                        placeholder="0.00"
                        className="w-24 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={ln.discount_aed}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.key === ln.key ? { ...r, discount_aed: e.target.value } : r,
                            ),
                          )
                        }
                        className="w-20 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        value={ln.vat_rate_pct}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r) =>
                              r.key === ln.key ? { ...r, vat_rate_pct: e.target.value } : r,
                            ),
                          )
                        }
                        className="w-16 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={lines.length <= 1}
                        onClick={() =>
                          setLines((prev) => prev.filter((r) => r.key !== ln.key))
                        }
                        className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 hover:bg-rose-600/10 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, emptyLine(includeVat ? "5" : "0")])}
            className="self-start inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
          >
            <Plus size={14} /> Add Line Item
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Introduction">
            <textarea
              rows={3}
              value={introText}
              onChange={(e) => setIntroText(e.target.value)}
              className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Payment Terms">
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {PAYMENT_TERM_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setPaymentTerms(preset.text)}
                  className="px-2 py-1 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-semibold text-muted-foreground hover:border-primary hover:text-primary cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value)}
              className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Terms & Conditions">
            <textarea
              rows={3}
              value={termsConditions}
              onChange={(e) => setTermsConditions(e.target.value)}
              className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Internal Notes">
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        <div className="flex items-center gap-6 flex-wrap text-sm text-foreground">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeStamp}
              onChange={(e) => setIncludeStamp(e.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            <span>Include SpacePoint Stamp</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeSignature}
              onChange={(e) => setIncludeSignature(e.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            <span>Include Signature</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeBankDetails}
              onChange={(e) => setIncludeBankDetails(e.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            <span>Include WIO Bank Details</span>
          </label>
        </div>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-border">
          <button
            type="button"
            disabled={previewMut.isPending || saveMut.isPending}
            onClick={() => {
              setError("")
              previewMut.mutate()
            }}
            className="h-10 px-4 rounded-[10px] border-[3px] border-primary bg-transparent text-primary hover:bg-primary/10 text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Eye size={15} />
            {previewMut.isPending ? "Rendering Preview..." : "Preview PDF"}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-[10px] border border-border bg-transparent text-foreground hover:bg-muted text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saveMut.isPending}
              onClick={() => {
                setError("")
                saveMut.mutate()
              }}
              className="h-10 px-4 rounded-[10px] bg-primary text-primary-foreground hover:opacity-90 text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saveMut.isPending ? "Saving..." : isEdit ? "Save Changes" : `Create ${typeLabel}`}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
