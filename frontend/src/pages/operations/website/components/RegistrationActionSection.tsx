import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, ExternalLink, Info, Link2 } from "lucide-react"
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/SearchableSelect"
import { useFormDetail, useFormsPaged } from "@/features/forms/api/formsApi"
import type { FormListItem, LocalizedText } from "@/features/forms/schema/types"
import type { WebsiteFormConnection } from "@/api/websiteEvents"
import { cn } from "@/lib/utils"

export type FormDisplayMode = "link" | "popup" | "inline"

function toTitleRecord(title: LocalizedText | undefined | null): Record<string, string> {
  if (!title) return {}
  if (typeof title === "string") {
    const trimmed = title.trim()
    return trimmed ? { en: trimmed } : {}
  }
  const out: Record<string, string> = {}
  if (title.en) out.en = title.en
  if (title.ar) out.ar = title.ar
  return out
}

function formatFormTitle(title: LocalizedText | undefined | null): string {
  const rec = toTitleRecord(title)
  const en = (rec.en || "").trim()
  const ar = (rec.ar || "").trim()
  if (en && ar && en !== ar) return `${en} / ${ar}`
  return en || ar || "Untitled form"
}

function formatLanguageModeLabel(mode: string | undefined): string {
  if (mode === "en") return "English only"
  if (mode === "ar") return "Arabic only"
  return "Follows page language (EN / AR)"
}

function formatLanguageTag(mode: string | undefined): string {
  if (mode === "en") return "EN"
  if (mode === "ar") return "AR"
  return "EN / AR"
}

function buildResolvedUrls(
  portalBase: string,
  slug: string,
  languageMode: string,
  defaultLanguage: string,
) {
  if (!slug) return { default: "", en: "", ar: "" }
  const en = `${portalBase}/f/${slug}/en`
  const ar = `${portalBase}/f/${slug}/ar`
  if (languageMode === "en") return { default: en, en, ar: en }
  if (languageMode === "ar") return { default: ar, en: ar, ar }
  return {
    default: defaultLanguage === "ar" ? ar : en,
    en,
    ar,
  }
}

function hasPaymentBlock(blocks: unknown): boolean {
  if (!Array.isArray(blocks)) return false
  return blocks.some(
    (b) => typeof b === "object" && b !== null && (b as { type?: string }).type === "payment",
  )
}

export function RegistrationActionSection({
  formId,
  onFormIdChange,
  formDisplayMode,
  onFormDisplayModeChange,
  formHideHeader,
  onFormHideHeaderChange,
  registrationUrl,
  onRegistrationUrlChange,
  ctaLabel,
  onCtaLabelChange,
  existingConnection,
  onResolvedFormChange,
  readOnly = false,
}: {
  formId: string | null
  onFormIdChange: (id: string | null) => void
  formDisplayMode: FormDisplayMode
  onFormDisplayModeChange: (mode: FormDisplayMode) => void
  formHideHeader: boolean
  onFormHideHeaderChange: (hide: boolean) => void
  registrationUrl: string
  onRegistrationUrlChange: (url: string) => void
  ctaLabel: string
  onCtaLabelChange: (label: string) => void
  existingConnection?: WebsiteFormConnection | null
  onResolvedFormChange?: (conn: WebsiteFormConnection | null) => void
  readOnly?: boolean
}) {
  const [actionMode, setActionMode] = useState<"external" | "form">(() =>
    formId ? "form" : "external",
  )

  useEffect(() => {
    if (formId) setActionMode("form")
  }, [formId])

  const formsQuery = useFormsPaged({ page: 1, page_size: 100 })
  const forms: FormListItem[] = formsQuery.data?.items ?? []

  const formDetailQuery = useFormDetail(actionMode === "form" && formId ? formId : undefined)

  const selectedFormFromList = useMemo(
    () => (formId ? forms.find((f) => f.id === formId) ?? null : null),
    [forms, formId],
  )

  const resolvedConnection = useMemo<WebsiteFormConnection | null>(() => {
    if (actionMode !== "form" || !formId) return null
    const portalBase =
      (typeof window !== "undefined" ? window.location.origin : "") ||
      existingConnection?.portal_base_url ||
      ""
    const detail = formDetailQuery.data
    if (detail && detail.id === formId) {
      const langMode = detail.language_mode || "both"
      const defLang = detail.default_language || "en"
      const isPublished = detail.status === "published" && Boolean(detail.published_version_id)
      const existingSame = existingConnection?.form_id === formId ? existingConnection : null
      const availability = isPublished
        ? existingSame?.is_published
          ? existingSame.availability
          : "open"
        : detail.status === "draft"
          ? "draft"
          : "unavailable"
      const payment =
        hasPaymentBlock(detail.draft_schema?.blocks) || Boolean(existingSame?.has_payment)
      return {
        form_id: detail.id,
        slug: detail.slug,
        title: toTitleRecord(detail.title),
        language_mode: langMode,
        default_language: defLang,
        display_mode: formDisplayMode,
        hide_header: formHideHeader,
        status: detail.status,
        is_published: isPublished,
        availability,
        has_payment: payment,
        portal_base_url: portalBase,
        urls: buildResolvedUrls(portalBase, detail.slug, langMode, defLang),
      }
    }
    if (selectedFormFromList) {
      const langMode = selectedFormFromList.language_mode || "both"
      const defLang = selectedFormFromList.default_language || "en"
      const isPublished =
        selectedFormFromList.status === "published" &&
        Boolean(selectedFormFromList.published_version_id)
      const existingSame = existingConnection?.form_id === formId ? existingConnection : null
      return {
        form_id: selectedFormFromList.id,
        slug: selectedFormFromList.slug,
        title: toTitleRecord(selectedFormFromList.title),
        language_mode: langMode,
        default_language: defLang,
        display_mode: formDisplayMode,
        hide_header: formHideHeader,
        status: selectedFormFromList.status,
        is_published: isPublished,
        availability: isPublished
          ? existingSame?.availability || "open"
          : selectedFormFromList.status === "draft"
            ? "draft"
            : "unavailable",
        has_payment: Boolean(existingSame?.has_payment),
        portal_base_url: portalBase,
        urls: buildResolvedUrls(portalBase, selectedFormFromList.slug, langMode, defLang),
      }
    }
    if (existingConnection && existingConnection.form_id === formId) {
      return {
        ...existingConnection,
        display_mode: formDisplayMode,
        hide_header: formHideHeader,
      }
    }
    return null
  }, [
    actionMode,
    formId,
    formDisplayMode,
    formHideHeader,
    formDetailQuery.data,
    selectedFormFromList,
    existingConnection,
  ])

  useEffect(() => {
    onResolvedFormChange?.(resolvedConnection)
  }, [resolvedConnection, onResolvedFormChange])

  const options = useMemo<SearchableSelectOption[]>(() => {
    const mapped: SearchableSelectOption[] = forms.map((f) => {
      const statusLabel =
        f.status === "published"
          ? "Published"
          : f.status === "archived"
            ? "Archived"
            : f.status === "closed"
              ? "Closed"
              : "Draft"
      const titleRec = toTitleRecord(f.title)
      return {
        value: f.id,
        label: formatFormTitle(f.title),
        sublabel: `${formatLanguageTag(f.language_mode)}  |  ${statusLabel}`,
        keywords: `${f.slug} ${titleRec.en || ""} ${titleRec.ar || ""} ${statusLabel}`,
      }
    })
    if (
      formId &&
      existingConnection?.form_id === formId &&
      !mapped.some((o) => o.value === formId)
    ) {
      mapped.unshift({
        value: formId,
        label:
          existingConnection.status === "deleted"
            ? "Deleted form"
            : formatFormTitle(existingConnection.title),
        sublabel: `${formatLanguageTag(existingConnection.language_mode)}  |  ${existingConnection.status}`,
        keywords: existingConnection.slug,
      })
    }
    return mapped
  }, [forms, formId, existingConnection])

  const handleModeSwitch = (next: "external" | "form") => {
    setActionMode(next)
    if (next === "external") {
      onFormIdChange(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground">Registration Action</span>
        <div className="inline-flex w-fit rounded-[10px] border border-border bg-background p-0.5">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => handleModeSwitch("external")}
            className={cn(
              "h-8 rounded-[8px] px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50",
              actionMode === "external"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            External link
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => handleModeSwitch("form")}
            className={cn(
              "h-8 rounded-[8px] px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50",
              actionMode === "form"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            SpacePoint Form
          </button>
        </div>
      </div>

      {actionMode === "external" ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-muted-foreground">Registration URL</span>
          <input
            type="url"
            disabled={readOnly}
            value={registrationUrl}
            onChange={(e) => onRegistrationUrlChange(e.target.value)}
            placeholder="https://..."
            className="h-9 rounded-[10px] border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </label>
      ) : (
        <div className="space-y-3 rounded-[10px] border border-border bg-background p-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Form</span>
              {formId && (
                <a
                  href={`/forms/${formId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                >
                  Open in Studio <ExternalLink size={11} />
                </a>
              )}
            </div>
            <SearchableSelect
              value={formId || ""}
              onChange={(val) => onFormIdChange(val || null)}
              options={options}
              placeholder={formsQuery.isLoading ? "Loading forms..." : "Select a SpacePoint form"}
              searchPlaceholder="Search forms..."
              emptyText="No accessible forms found"
              disabled={readOnly || formsQuery.isLoading}
              size="sm"
              ariaLabel="Select a SpacePoint form"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground">Display as</span>
            <div className="grid grid-cols-3 gap-1 rounded-[10px] border border-border bg-muted/20 p-0.5">
              {(
                [
                  { id: "link", label: "Link" },
                  { id: "popup", label: "Popup" },
                  { id: "inline", label: "Inline" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={readOnly}
                  onClick={() => onFormDisplayModeChange(opt.id)}
                  className={cn(
                    "h-8 rounded-[8px] px-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50",
                    formDisplayMode === opt.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {formDisplayMode === "inline" && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={formHideHeader}
                onChange={(e) => onFormHideHeaderChange(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border accent-primary"
              />
              Hide form header
            </label>
          )}

          {resolvedConnection && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="inline-flex items-center gap-1 rounded-[10px] border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                <Link2 size={11} />
                {formatLanguageModeLabel(resolvedConnection.language_mode)}
              </span>
              {resolvedConnection.is_published ? (
                <span className="inline-flex items-center rounded-[10px] bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  {resolvedConnection.availability === "open"
                    ? "Published"
                    : resolvedConnection.availability}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-[10px] bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {resolvedConnection.status === "deleted"
                    ? "Deleted"
                    : resolvedConnection.status === "draft"
                      ? "Draft"
                      : "Unavailable"}
                </span>
              )}
            </div>
          )}

          {resolvedConnection && !resolvedConnection.is_published && (
            <div className="flex items-start gap-2 rounded-[10px] border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                {resolvedConnection.status === "deleted"
                  ? "This form was deleted. Choose another form so visitors see the Apply button."
                  : "Draft form. Publish it in Forms Studio before visitors can submit."}
              </span>
            </div>
          )}

          {resolvedConnection &&
            resolvedConnection.has_payment &&
            (formDisplayMode === "popup" || formDisplayMode === "inline") && (
              <div className="flex items-start gap-2 rounded-[10px] border border-primary/30 bg-primary/10 px-3 py-2 text-[11px] font-medium text-foreground">
                <Info size={13} className="mt-0.5 shrink-0 text-primary" />
                <span>
                  Link mode is recommended for payment forms so Stripe Checkout and 3-D Secure run on a full page.
                </span>
              </div>
            )}
        </div>
      )}

      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-muted-foreground">CTA Label (optional)</span>
        <input
          type="text"
          disabled={readOnly}
          value={ctaLabel}
          onChange={(e) => onCtaLabelChange(e.target.value)}
          placeholder="Apply now"
          className="h-9 rounded-[10px] border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
      </label>
    </div>
  )
}
