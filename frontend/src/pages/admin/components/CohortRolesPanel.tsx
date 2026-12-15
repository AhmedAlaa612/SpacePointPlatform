/** Cohort Roles & Delivery Checklists (V2 Upgrade)
 *
 *  - Box Day Selector: sleek horizontal cards for Pre-Workshop (Cohort Default) + each session day.
 *  - Delivery Checklists: reorderable checklist items with GripVertical drag-and-drop, OrderNumberInput,
 *    and up/down controls (matching LMS checklist authoring).
 *  - Role Customization: filter/customize checklists per role (Lead Facilitator, Facilitator, etc.) or General.
 *  - Batch Actions: fill default for all sessions, or copy default into a single session.
 *  - Minimal text, SpacePoint brand colors (heliotrope primary, card borders, no hardcoded blues).
 */
import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GripVertical,
  ImageIcon,
  Link2,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
} from "lucide-react"
import type { Cohort, ChecklistItem, ChecklistAttachment, ChecklistSubItem, Session } from "@/types/sessions"
import {
  getDeliveryRolesApi,
  getCohortOpeningsApi,
  setCohortOpeningsApi,
  getMaterialsApi,
  type DeliveryRole,
  type Material,
  type MaterialOwner,
} from "@/api/sessions/openings"
import { getSessionsApi } from "@/api/sessions/cohorts"
import { getProgramTemplateApi } from "@/api/sessions/programs"
import {
  getCohortChecklistsSummaryApi,
  listChecklistItemsApi,
  setChecklistItemsApi,
  type ChecklistScope,
  type CohortChecklistsSummary,
} from "@/api/sessions/day"
import { useToast } from "@/components/ui/toast"
import { cn, ensureAbsoluteUrl, getErrorMessage } from "@/lib/utils"
import { isFinePointer } from "@/lib/visualViewport"
import { MediaPreviewModal } from "@/components/media/MediaPreviewModal"
import { ChecklistAttachmentPicker } from "./ChecklistAttachmentPicker"
import { ImportInstructorChecklistModal } from "./ImportInstructorChecklistModal"
import { ImportCohortDefaultModal } from "./ImportCohortDefaultModal"
import { SwitchCohortDaysModal } from "./SwitchCohortDaysModal"
import { OrderNumberInput } from "./OrderNumberInput"

export { OrderNumberInput }

export type ChecklistDraftLine = {
  id?: string
  key: string
  title: string
  description?: string | null
  requires_proof: boolean
  is_required: boolean
  material_id?: string | null
  link_url?: string | null
  attachments?: ChecklistAttachment[]
  sub_items?: ChecklistSubItem[]
}

export function toDraftLines(items: ChecklistItem[]): ChecklistDraftLine[] {
  return items.map((i) => {
    let attachments: ChecklistAttachment[] = i.attachments ? [...i.attachments] : []
    if (attachments.length === 0) {
      if (i.material_id) {
        attachments.push({
          id: `mat-${i.material_id}`,
          type: "material",
          material_id: i.material_id,
          title: "Material Reference",
        })
      }
      if (i.link_url) {
        attachments.push({
          id: `link-${Date.now()}`,
          type: "link",
          title: i.link_url,
          url: i.link_url,
        })
      }
    }
    const sub_items: ChecklistSubItem[] = (i.sub_items ?? []).map((s) => ({
      id: s.id || `sub-${Math.random().toString(36).substring(2, 9)}`,
      title: s.title,
      is_required: s.is_required !== false,
      requires_proof: Boolean(s.requires_proof),
    }))
    return {
      id: i.id,
      key: i.id || `item-${Math.random().toString(36).substring(2, 9)}`,
      title: i.title,
      description: i.description,
      requires_proof: i.requires_proof,
      is_required: i.is_required,
      material_id: i.material_id,
      link_url: i.link_url,
      attachments,
      sub_items,
    }
  })
}

/** Chronological session ordering matching backend `_cohort_sessions_chronological`. */
export function compareSessionsChronologically(a: Session, b: Session) {
  const d = a.meeting_date.localeCompare(b.meeting_date)
  if (d !== 0) return d
  const s = (a.starts_at || "").localeCompare(b.starts_at || "")
  if (s !== 0) return s
  return (a.created_at || "").localeCompare(b.created_at || "")
}

/** Fallback resolution ladder:
 *  1. If scope is session and explicitly overridden to empty -> [].
 *  2. If scope is session and cohort inherits defaults -> check program template day.
 *  3. If scope is session -> check cohort for role, then cohort general.
 *  4. If roleId is set -> check same level general.
 *  5. Program level (only if cohort inherits defaults) -> program for role, then program general.
 */
async function fetchFallbackChecklistItems(
  scope: ChecklistScope,
  ownerId: string,
  programId?: string,
  roleId?: string | null,
  cohortId?: string,
  targetAudience: "instructor" | "internal" = "instructor",
  allSessions?: Session[],
  options?: { cohortInheritDefaults?: boolean; isExplicitlyOverridden?: boolean },
): Promise<ChecklistItem[]> {
  if (scope === "sessions" && options?.isExplicitlyOverridden) {
    return []
  }
  const inheritDefaults = options?.cohortInheritDefaults ?? true

  let templateSessionId: string | undefined
  if (inheritDefaults && scope === "sessions" && programId && allSessions && allSessions.length > 0) {
    const dayIdx = allSessions.findIndex((s) => s.id === ownerId)
    if (dayIdx >= 0) {
      try {
        const tpl = await getProgramTemplateApi(programId)
        templateSessionId = tpl.sessions[dayIdx]?.id
      } catch { }
    }
  }

  if (targetAudience === "internal") {
    if (templateSessionId) {
      try {
        const tplInternal = await listChecklistItemsApi("sessions", templateSessionId, null, "internal")
        if (tplInternal.length > 0) return tplInternal
      } catch { }
    }
    if (scope === "sessions" && cohortId) {
      try {
        const cohortInternal = await listChecklistItemsApi("cohorts", cohortId, null, "internal")
        if (cohortInternal.length > 0) return cohortInternal
      } catch { }
    }
    if (inheritDefaults && programId) {
      try {
        const progInternal = await listChecklistItemsApi("programs", programId, null, "internal")
        if (progInternal.length > 0) return progInternal
      } catch { }
    }
    return []
  }

  if (templateSessionId) {
    if (roleId) {
      try {
        const tplRole = await listChecklistItemsApi("sessions", templateSessionId, roleId)
        if (tplRole.length > 0) return tplRole
      } catch { }
    }
    try {
      const tplGen = await listChecklistItemsApi("sessions", templateSessionId, null)
      if (tplGen.length > 0) return tplGen
    } catch { }
  }

  if (scope === "sessions" && cohortId) {
    if (roleId) {
      try {
        const cohortRole = await listChecklistItemsApi("cohorts", cohortId, roleId)
        if (cohortRole.length > 0) return cohortRole
      } catch { }
    }
    try {
      const cohortGen = await listChecklistItemsApi("cohorts", cohortId, null)
      if (cohortGen.length > 0) return cohortGen
    } catch { }
  }

  if (roleId) {
    try {
      const sameLevelGeneral = await listChecklistItemsApi(scope, ownerId, null)
      if (sameLevelGeneral.length > 0) return sameLevelGeneral
    } catch { }
  }

  if (inheritDefaults && programId) {
    if (roleId) {
      try {
        const progRole = await listChecklistItemsApi("programs", programId, roleId)
        if (progRole.length > 0) return progRole
      } catch { }
    }
    try {
      const progGeneral = await listChecklistItemsApi("programs", programId, null)
      if (progGeneral.length > 0) return progGeneral
    } catch { }
  }
  return []
}

/** Editable order number box imported from OrderNumberInput.tsx */

/** Reorderable checklist items list with drag-and-drop & order numbers */
function ReorderableChecklistList({
  rows,
  onChange,
  readOnly = false,
  availableMaterials = [],
  owner,
  onMaterialUploaded,
  focusRowKey,
  onFocusedRow,
}: {
  rows: ChecklistDraftLine[]
  onChange: (updated: ChecklistDraftLine[]) => void
  readOnly?: boolean
  availableMaterials?: Material[]
  owner?: MaterialOwner
  onMaterialUploaded?: (mat: Material) => void
  focusRowKey?: string | null
  onFocusedRow?: () => void
}) {
  const toast = useToast()
  const listRef = useRef<HTMLDivElement>(null)
  const onFocusedRowRef = useRef(onFocusedRow)
  onFocusedRowRef.current = onFocusedRow
  const canDrag = !readOnly && isFinePointer()
  const [dragKey, setDragKey] = useState<string | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set())
  const [previewMedia, setPreviewMedia] = useState<{
    title: string
    type: "pdf" | "video"
    url: string
  } | null>(null)

  useEffect(() => {
    if (!focusRowKey || !listRef.current) return
    const inputs = listRef.current.querySelectorAll<HTMLInputElement>("input[data-checklist-row-key]")
    const match = Array.from(inputs).find((el) => el.dataset.checklistRowKey === focusRowKey)
    if (!match) return
    match.scrollIntoView({ behavior: "smooth", block: "center" })
    match.focus({ preventScroll: true })
    onFocusedRowRef.current?.()
  }, [focusRowKey, rows.length])

  const toggleExpanded = (key: string, hasSubs: boolean, rowIndex: number) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
        if (!hasSubs) {
          const current = [...rows]
          const existingSubs = current[rowIndex].sub_items ?? []
          if (existingSubs.length === 0) {
            current[rowIndex] = {
              ...current[rowIndex],
              sub_items: [
                {
                  id: `sub-${Date.now()}-0`,
                  title: "",
                  is_required: true,
                  requires_proof: false,
                },
              ],
            }
            onChange(current)
          }
        }
      }
      return next
    })
  }

  const dropOnto = (targetKey: string) => {
    if (!dragKey || dragKey === targetKey) {
      setDragKey(null)
      return
    }
    const current = [...rows]
    const from = current.findIndex((x) => x.key === dragKey)
    const to = current.findIndex((x) => x.key === targetKey)
    setDragKey(null)
    if (from === -1 || to === -1) return
    const [moved] = current.splice(from, 1)
    current.splice(to, 0, moved)
    onChange(current)
  }

  const moveToPosition = (itemKey: string, targetPos: number) => {
    if (!Number.isFinite(targetPos)) return
    const current = [...rows]
    const from = current.findIndex((x) => x.key === itemKey)
    if (from === -1) return
    const clamped = Math.min(Math.max(Math.round(targetPos), 1), current.length)
    if (clamped - 1 === from) return
    const [moved] = current.splice(from, 1)
    current.splice(clamped - 1, 0, moved)
    onChange(current)
  }

  const moveUp = (index: number) => {
    if (index <= 0) return
    const current = [...rows]
    const [moved] = current.splice(index, 1)
    current.splice(index - 1, 0, moved)
    onChange(current)
  }

  const moveDown = (index: number) => {
    if (index >= rows.length - 1) return
    const current = [...rows]
    const [moved] = current.splice(index, 1)
    current.splice(index + 1, 0, moved)
    onChange(current)
  }

  if (rows.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
        {readOnly ? "No checklist items configured." : "No checklist items yet. Click \u201cAdd item\u201d below or copy from default."}
      </div>
    )
  }

  return (
    <div ref={listRef} className="flex flex-col gap-2">
      {rows.map((line, i) => (
        <div
          key={line.key}
          draggable={canDrag}
          onDragStart={canDrag ? () => setDragKey(line.key) : undefined}
          onDragOver={canDrag ? (e) => e.preventDefault() : undefined}
          onDrop={canDrag ? (e) => {
            e.preventDefault()
            dropOnto(line.key)
          } : undefined}
          onDragEnd={canDrag ? () => setDragKey(null) : undefined}
          className={`flex flex-col sm:flex-row sm:items-start gap-2 p-2.5 sm:p-2 bg-card border rounded-xl transition-all ${dragKey === line.key
            ? "opacity-40 border-primary ring-1 ring-primary/40"
            : "border-border hover:border-border/80"
            }`}
        >
          {/* Top bar on mobile / Reorder controls on desktop */}
          <div className="flex items-center justify-between sm:justify-start gap-1.5 shrink-0 sm:pt-1 flex-wrap">
            {readOnly ? (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-muted text-xs font-semibold text-muted-foreground tabular-nums">
                {i + 1}
              </span>
            ) : (
              <>
                <div className="flex items-center gap-1 shrink-0 text-muted-foreground" title="Drag to reorder">
                  <GripVertical
                    size={15}
                    className="cursor-grab active:cursor-grabbing hover:text-foreground shrink-0"
                  />
                  <OrderNumberInput
                    value={i + 1}
                    totalCount={rows.length}
                    onCommit={(pos) => moveToPosition(line.key, pos)}
                  />
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveUp(i)}
                    disabled={i === 0}
                    title="Move up"
                    className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-20 transition-colors cursor-pointer"
                  >
                    <ChevronUp size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveDown(i)}
                    disabled={i === rows.length - 1}
                    title="Move down"
                    className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-20 transition-colors cursor-pointer"
                  >
                    <ChevronDown size={13} />
                  </button>
                </div>
              </>
            )}

            {/* Mobile-only action buttons in top row */}
            {!readOnly && (
            <div className="flex items-center gap-1 sm:hidden flex-wrap">
              <button
                type="button"
                onClick={() => toggleExpanded(line.key, (line.sub_items?.length || 0) > 0, i)}
                className={cn(
                  "h-6 px-1.5 rounded text-[11px] font-medium border flex items-center gap-0.5 shrink-0 cursor-pointer",
                  (line.sub_items?.length || 0) > 0
                    ? "border-primary/40 text-primary bg-primary/10"
                    : "border-border text-muted-foreground"
                )}
                title={(line.sub_items?.length || 0) > 0 ? "Edit sub-topics" : "Add sub-topics"}
              >
                <span>{(line.sub_items?.length || 0) > 0 ? `Subs (${line.sub_items!.length})` : "+ Subs"}</span>
              </button>
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer select-none px-1.5 py-0.5 rounded-md hover:bg-muted/50">
                <input
                  type="checkbox"
                  checked={line.is_required}
                  onChange={(e) =>
                    onChange(rows.map((r, j) => (j === i ? { ...r, is_required: e.target.checked } : r)))
                  }
                  className="rounded border-border text-primary focus:ring-primary size-3"
                />
                <span>Req</span>
              </label>
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer select-none px-1.5 py-0.5 rounded-md hover:bg-muted/50">
                <input
                  type="checkbox"
                  checked={line.requires_proof}
                  onChange={(e) =>
                    onChange(rows.map((r, j) => (j === i ? { ...r, requires_proof: e.target.checked } : r)))
                  }
                  className="rounded border-border text-primary focus:ring-primary size-3"
                />
                <span>Photo</span>
              </label>
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
                className="p-1 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 rounded transition-colors shrink-0 cursor-pointer"
                aria-label="Remove item"
              >
                <Trash2 size={13} />
              </button>
            </div>
            )}
          </div>

          {/* Description input + Attached References tags + Picker + Sub-topics */}
          <div className="flex flex-col gap-1.5 flex-1 min-w-0 w-full">
            <input
              data-checklist-row-key={line.key}
              value={line.title}
              readOnly={readOnly}
              placeholder="Checklist item description… (supports [Links](url))"
              onChange={(e) =>
                onChange(rows.map((r, j) => (j === i ? { ...r, title: e.target.value } : r)))
              }
              className="w-full h-8 px-2.5 border border-border bg-background text-foreground rounded-lg text-xs sm:text-sm focus:outline-none focus:border-primary transition-colors read-only:opacity-80"
            />

            {/* Attached References Pills + Attach button */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {(line.attachments ?? []).map((att, attIdx) => {
                const targetMat = att.material_id ? availableMaterials.find((m) => m.id === att.material_id) : null
                const resolvedUrl = att.url || targetMat?.url
                const isPdf = Boolean(
                  (resolvedUrl && (resolvedUrl.toLowerCase().endsWith(".pdf") || resolvedUrl.toLowerCase().includes(".pdf"))) ||
                  (att.title && att.title.toLowerCase().endsWith(".pdf")) ||
                  (targetMat?.filename && targetMat.filename.toLowerCase().endsWith(".pdf"))
                )
                const isFile = Boolean(att.is_file || targetMat?.filename || isPdf)

                const handleView = (e: React.MouseEvent) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!resolvedUrl) {
                    toast.error("No link or file URL available for this reference")
                    return
                  }
                  if (isPdf) {
                    setPreviewMedia({
                      title: att.title || targetMat?.title || "Document Preview",
                      type: "pdf",
                      url: ensureAbsoluteUrl(resolvedUrl),
                    })
                  } else {
                    window.open(ensureAbsoluteUrl(resolvedUrl), "_blank", "noopener,noreferrer")
                  }
                }

                return (
                  <div
                    key={att.id || attIdx}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border transition-colors group max-w-full",
                      isFile
                        ? "bg-primary/10 text-primary border-primary/20"
                        : "bg-muted text-foreground border-border"
                    )}
                  >
                    {isFile ? (
                      <FileText size={11} className="shrink-0 text-primary" />
                    ) : (
                      <Link2 size={11} className="shrink-0 text-muted-foreground" />
                    )}

                    {/* Clickable title */}
                    <button
                      type="button"
                      onClick={handleView}
                      className="truncate max-w-[120px] sm:max-w-xs hover:underline cursor-pointer text-left font-medium"
                      title={resolvedUrl ? `View item: ${resolvedUrl}` : "View item"}
                    >
                      {att.title || att.url || "Reference"}
                    </button>

                    {/* Distinct View Item button */}
                    <button
                      type="button"
                      onClick={handleView}
                      className={cn(
                        "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer",
                        isFile
                          ? "bg-primary/20 hover:bg-primary/30 text-primary"
                          : "bg-background/90 hover:bg-background text-foreground/80 hover:text-foreground border border-border/60"
                      )}
                      title="View item"
                    >
                      <Eye size={10} className="shrink-0" />
                      <span>View</span>
                      <ExternalLink size={9} className="shrink-0 opacity-70" />
                    </button>

                    {/* Remove Reference */}
                    {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextAtts = (line.attachments ?? []).filter((_, idx) => idx !== attIdx)
                        onChange(rows.map((r, j) => (j === i ? { ...r, attachments: nextAtts } : r)))
                      }}
                      className="ml-0.5 text-muted-foreground hover:text-red-500 cursor-pointer p-0.5"
                      title="Remove reference"
                    >
                      <X size={11} />
                    </button>
                    )}
                  </div>
                )
              })}

              {!readOnly && (
              <ChecklistAttachmentPicker
                availableMaterials={availableMaterials}
                owner={owner}
                onMaterialUploaded={onMaterialUploaded}
                onAdd={(newAtt) => {
                  const nextAtts = [...(line.attachments ?? []), newAtt]
                  onChange(rows.map((r, j) => (j === i ? { ...r, attachments: nextAtts } : r)))
                }}
              />
              )}
            </div>

            {/* Sub-topics list (indented, matching Judging Criteria style) */}
            {(expandedKeys.has(line.key) || (readOnly && (line.sub_items?.length || 0) > 0)) && (
              <div className="w-full mt-1.5 pt-2 border-t border-border/60 flex flex-col gap-2 pl-1 sm:pl-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <span className="text-primary font-bold">↳</span> Sub-topics / Checklist steps
                  </span>
                  {(line.sub_items ?? []).length > 0 && (
                    <span className="text-[10px] text-muted-foreground">
                      {(line.sub_items ?? []).length} sub-topic{(line.sub_items ?? []).length === 1 ? "" : "s"}
                    </span>
                  )}
                </div>

                {(line.sub_items ?? []).map((sub, subIdx) => (
                  <div key={sub.id || subIdx} className="flex items-center gap-2 pl-1">
                    <span className="text-muted-foreground text-xs w-3 shrink-0">↳</span>
                    <input
                      value={sub.title}
                      readOnly={readOnly}
                      placeholder="Sub-topic description…"
                      onChange={(e) => {
                        const nextSubs = (line.sub_items ?? []).map((s, idx) =>
                          idx === subIdx ? { ...s, title: e.target.value } : s
                        )
                        onChange(rows.map((r, j) => (j === i ? { ...r, sub_items: nextSubs } : r)))
                      }}
                      className="flex-1 min-w-0 h-7 px-2.5 border border-border bg-background text-foreground rounded-lg text-xs focus:outline-none focus:border-primary transition-colors read-only:opacity-80"
                    />
                    <label className="flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer select-none px-1.5 py-0.5 rounded hover:bg-muted/50 shrink-0">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={sub.is_required !== false}
                        onChange={(e) => {
                          const nextSubs = (line.sub_items ?? []).map((s, idx) =>
                            idx === subIdx ? { ...s, is_required: e.target.checked } : s
                          )
                          onChange(rows.map((r, j) => (j === i ? { ...r, sub_items: nextSubs } : r)))
                        }}
                        className="rounded border-border text-primary focus:ring-primary size-3"
                      />
                      <span className="hidden sm:inline">Required</span>
                      <span className="sm:hidden">Req</span>
                    </label>
                    <label className="flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer select-none px-1.5 py-0.5 rounded hover:bg-muted/50 shrink-0">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={Boolean(sub.requires_proof)}
                        onChange={(e) => {
                          const nextSubs = (line.sub_items ?? []).map((s, idx) =>
                            idx === subIdx ? { ...s, requires_proof: e.target.checked } : s
                          )
                          onChange(rows.map((r, j) => (j === i ? { ...r, sub_items: nextSubs } : r)))
                        }}
                        className="rounded border-border text-primary focus:ring-primary size-3"
                      />
                      <ImageIcon size={11} />
                      <span>Photo</span>
                    </label>
                    {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextSubs = (line.sub_items ?? []).filter((_, idx) => idx !== subIdx)
                        onChange(rows.map((r, j) => (j === i ? { ...r, sub_items: nextSubs } : r)))
                      }}
                      className="p-1 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 rounded transition-colors shrink-0 cursor-pointer"
                      title="Remove sub-topic"
                    >
                      <Trash2 size={12} />
                    </button>
                    )}
                  </div>
                ))}

                {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    const nextSubs = [
                      ...(line.sub_items ?? []),
                      {
                        id: `sub-${Date.now()}-${(line.sub_items ?? []).length}`,
                        title: "",
                        is_required: true,
                        requires_proof: false,
                      },
                    ]
                    onChange(rows.map((r, j) => (j === i ? { ...r, sub_items: nextSubs } : r)))
                  }}
                  className="self-start flex items-center gap-1 text-xs font-medium text-primary hover:opacity-80 pl-4 py-0.5 cursor-pointer"
                >
                  <Plus size={12} /> Add sub-topic
                </button>
                )}
              </div>
            )}
          </div>

          {/* Desktop-only Right section: Subs, Required, Photo, and Delete */}
          {readOnly ? (
            <div className="hidden sm:flex items-center gap-1.5 shrink-0 sm:pt-1.5">
              {line.is_required && (
                <span className="px-2 py-0.5 rounded text-[11px] bg-muted text-muted-foreground">Required</span>
              )}
              {line.requires_proof && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-muted text-muted-foreground">
                  <ImageIcon size={11} /> Photo
                </span>
              )}
            </div>
          ) : (
          <div className="hidden sm:flex items-center justify-end gap-1.5 shrink-0 sm:pt-1">
            <button
              type="button"
              onClick={() => toggleExpanded(line.key, (line.sub_items?.length || 0) > 0, i)}
              title={(line.sub_items?.length || 0) > 0 ? "Edit sub-topics" : "Add sub-topics"}
              className={cn(
                "h-7 px-2 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1 shrink-0 cursor-pointer",
                (line.sub_items?.length || 0) > 0
                  ? "border-primary/40 text-primary bg-primary/10"
                  : "border-border text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              <Plus size={11} />
              <span>{(line.sub_items?.length || 0) > 0 ? `Subs (${line.sub_items!.length})` : "+ Subs"}</span>
            </button>

            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer whitespace-nowrap select-none px-1.5 py-1 rounded-md hover:bg-muted/50">
              <input
                type="checkbox"
                checked={line.is_required}
                onChange={(e) =>
                  onChange(rows.map((r, j) => (j === i ? { ...r, is_required: e.target.checked } : r)))
                }
                className="rounded border-border text-primary focus:ring-primary"
              />
              <span>Required</span>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer whitespace-nowrap select-none px-1.5 py-1 rounded-md hover:bg-muted/50">
              <input
                type="checkbox"
                checked={line.requires_proof}
                onChange={(e) =>
                  onChange(rows.map((r, j) => (j === i ? { ...r, requires_proof: e.target.checked } : r)))
                }
                className="rounded border-border text-primary focus:ring-primary"
              />
              <ImageIcon size={13} />
              <span>Photo</span>
            </label>

            <button
              type="button"
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
              className="p-1.5 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors shrink-0 cursor-pointer"
              aria-label="Remove item"
            >
              <Trash2 size={14} />
            </button>
          </div>
          )}
        </div>
      ))}

      <MediaPreviewModal
        open={!!previewMedia}
        onClose={() => setPreviewMedia(null)}
        title={previewMedia?.title ?? "Document preview"}
        type={previewMedia?.type ?? "pdf"}
        url={previewMedia?.url}
      />
    </div>
  )
}

/** Active checklist bucket editor for a selected day and role */
function DayChecklistEditor({
  scope,
  ownerId,
  programId,
  cohortId,
  roleId,
  roleName,
  dayTitle,
  isDefaultScope,
  allSessions,
  targetAudience = "instructor",
  roles = [],
  refreshToken = 0,
  cohortInheritDefaults = true,
  isExplicitlyOverridden = false,
  readOnly = false,
}: {
  scope: ChecklistScope
  ownerId: string
  programId?: string
  cohortId: string
  roleId: string | null
  roleName: string
  dayTitle: string
  isDefaultScope: boolean
  allSessions: Session[]
  targetAudience?: "instructor" | "internal"
  roles?: DeliveryRole[]
  refreshToken?: number
  cohortInheritDefaults?: boolean
  isExplicitlyOverridden?: boolean
  readOnly?: boolean
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [draft, setDraft] = useState<ChecklistDraftLine[] | null>(null)
  const [isInherited, setIsInherited] = useState(false)
  const [isLoadingFallback, setIsLoadingFallback] = useState(false)
  const [error, setError] = useState("")
  const [isApplyingAll, setIsApplyingAll] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [focusRowKey, setFocusRowKey] = useState<string | null>(null)

  const audienceKey = targetAudience === "internal" ? "internal" : (roleId ?? "general")
  const queryKey = ["checklist-items", scope, ownerId, audienceKey]
  const { data: items = [], isLoading, isFetching } = useQuery({
    queryKey,
    queryFn: () => listChecklistItemsApi(scope, ownerId, roleId, targetAudience),
  })

  // Load materials available for attaching
  const { data: availableMaterials = [] } = useQuery({
    queryKey: ["materials-for-cohort-checklist", cohortId, programId],
    queryFn: async () => {
      const cohortMats = await getMaterialsApi({ cohort_id: cohortId }).catch(() => [])
      let progMats: Material[] = []
      if (programId) {
        progMats = await getMaterialsApi({ program_id: programId }).catch(() => [])
      }
      const map = new Map<string, Material>()
      for (const m of cohortMats) map.set(m.id, m)
      for (const m of progMats) if (!map.has(m.id)) map.set(m.id, m)
      return Array.from(map.values())
    },
  })

  // Reset draft on day/role switch or bulk refresh
  useEffect(() => {
    setDraft(null)
    setIsInherited(false)
    setError("")
    setFocusRowKey(null)
  }, [scope, ownerId, roleId, targetAudience, refreshToken])

  useEffect(() => {
    if (draft !== null || isLoading || isFetching) return

    let cancelled = false
    if (items.length > 0) {
      setDraft(toDraftLines(items))
      setIsInherited(false)
    } else {
      setIsLoadingFallback(true)
      fetchFallbackChecklistItems(scope, ownerId, programId, roleId, cohortId, targetAudience, allSessions, {
        cohortInheritDefaults,
        isExplicitlyOverridden,
      })
        .then((fb) => {
          if (cancelled) return
          setDraft(toDraftLines(fb))
          setIsInherited(fb.length > 0)
        })
        .catch(() => {
          if (cancelled) return
          setDraft([])
          setIsInherited(false)
        })
        .finally(() => {
          if (!cancelled) setIsLoadingFallback(false)
        })
    }
    return () => {
      cancelled = true
    }
  }, [
    isLoading,
    isFetching,
    items,
    draft,
    scope,
    ownerId,
    programId,
    roleId,
    cohortId,
    targetAudience,
    allSessions,
    cohortInheritDefaults,
    isExplicitlyOverridden,
  ])

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = (draft ?? []).map((l, i) => ({
        id: !isInherited ? l.id : undefined,
        title: l.title,
        description: l.description,
        requires_proof: l.requires_proof,
        is_required: l.is_required,
        material_id: l.material_id,
        link_url: l.link_url,
        attachments: l.attachments ?? [],
        sub_items: l.sub_items ?? [],
        sort_order: i + 1,
      }))
      return setChecklistItemsApi(scope, ownerId, payload, roleId, targetAudience)
    },
    onSuccess: (saved) => {
      toast.success(`${dayTitle} checklist saved`)
      setError("")
      setIsInherited(false)
      if (saved) {
        setDraft(toDraftLines(saved))
      }
      void qc.invalidateQueries({ queryKey })
      void qc.invalidateQueries({ queryKey: ["cohort-checklists-summary", cohortId] })
      void qc.invalidateQueries({ queryKey: ["sessions-sessions", cohortId] })
      void qc.invalidateQueries({ queryKey: ["wizard-sessions", cohortId] })
      void qc.invalidateQueries({ queryKey: ["session-internal-checklist"] })
    },
    onError: (e: any) => setError(getErrorMessage(e, "Could not save checklist")),
  })

  // Copy default checklist into this session
  const handleCopyFromDefault = async () => {
    try {
      const defaultItems = await listChecklistItemsApi("cohorts", cohortId, roleId, targetAudience)
      if (defaultItems.length > 0) {
        setDraft(toDraftLines(defaultItems))
        setIsInherited(false)
        toast.success("Copied default checklist items")
      } else {
        const progDefault = programId
          ? await listChecklistItemsApi("programs", programId, roleId, targetAudience)
          : []
        if (progDefault.length > 0) {
          setDraft(toDraftLines(progDefault))
          setIsInherited(false)
          toast.success("Copied program checklist items")
        } else {
          toast.error("No default checklist found to copy")
        }
      }
    } catch {
      toast.error("Failed to copy default items")
    }
  }

  // Revert session override back to template
  const handleRevertToTemplate = async () => {
    try {
      await setChecklistItemsApi(scope, ownerId, [], roleId, targetAudience)
      await Promise.all([
        qc.invalidateQueries({ queryKey }),
        qc.invalidateQueries({ queryKey: ["cohort-checklists-summary", cohortId] }),
        qc.invalidateQueries({ queryKey: ["sessions-sessions", cohortId] }),
        qc.invalidateQueries({ queryKey: ["wizard-sessions", cohortId] }),
        qc.invalidateQueries({ queryKey: ["session-internal-checklist"] }),
      ])
      setDraft(null)
      toast.success("Reverted to inherited template")
    } catch {
      toast.error("Failed to revert checklist")
    }
  }

  // Apply default list to all sessions
  const handleApplyToAllSessions = async () => {
    if (allSessions.length === 0) {
      toast.error("No sessions in this cohort to apply to")
      return
    }
    const currentRows = draft ?? []
    if (currentRows.length === 0) {
      toast.error("Add at least one item before applying to all")
      return
    }
    setIsApplyingAll(true)
    try {
      const payload = currentRows.map((l, i) => ({
        title: l.title,
        description: l.description,
        requires_proof: l.requires_proof,
        is_required: l.is_required,
        material_id: l.material_id,
        link_url: l.link_url,
        attachments: l.attachments ?? [],
        sub_items: l.sub_items ?? [],
        sort_order: i + 1,
      }))
      await Promise.all(
        allSessions.map((s) => setChecklistItemsApi("sessions", s.id, payload, roleId, targetAudience)),
      )
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["checklist-items"] }),
        qc.invalidateQueries({ queryKey: ["cohort-checklists-summary", cohortId] }),
        qc.invalidateQueries({ queryKey: ["sessions-sessions", cohortId] }),
        qc.invalidateQueries({ queryKey: ["wizard-sessions", cohortId] }),
        qc.invalidateQueries({ queryKey: ["session-internal-checklist"] }),
      ])
      toast.success(`Checklist applied to all ${allSessions.length} sessions`)
    } catch {
      toast.error("Failed to apply checklist to all sessions")
    } finally {
      setIsApplyingAll(false)
    }
  }

  const rows = draft ?? []
  const loading = isLoading || isLoadingFallback || draft === null

  return (
    <div className="flex flex-col gap-3">
      {/* Header bar with status badge & action buttons */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">{dayTitle}</span>
          <span className="text-xs text-muted-foreground">· {roleName}</span>
          <span
            className={cn(
              "px-2 py-0.5 rounded-full text-[11px] font-medium border shrink-0",
              isInherited || (items.length === 0 && rows.length > 0)
                ? "bg-muted text-muted-foreground border-border"
                : "bg-primary/10 text-primary border-primary/20",
            )}
          >
            {isInherited ? "Inherited" : rows.length > 0 ? `${rows.length} items` : "Empty"}
          </span>
        </div>

        {!readOnly && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {!isDefaultScope && (
            <>
              <button
                type="button"
                onClick={handleCopyFromDefault}
                className="flex items-center gap-1 h-8 px-2.5 border border-border rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
                title="Copy checklist items from cohort default"
              >
                <Copy size={13} /> Copy Default
              </button>
              {((!isInherited && items.length > 0) || (isExplicitlyOverridden && cohortInheritDefaults)) && (
                <button
                  type="button"
                  onClick={handleRevertToTemplate}
                  className="flex items-center gap-1 h-8 px-2.5 border border-border rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                  title="Clear override and revert to template inheritance"
                >
                  <RotateCcw size={13} /> Revert
                </button>
              )}
            </>
          )}

          {isDefaultScope && allSessions.length > 0 && (
            <button
              type="button"
              onClick={handleApplyToAllSessions}
              disabled={isApplyingAll || rows.length === 0}
              className="flex items-center gap-1 h-8 px-2.5 border border-border rounded-lg text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 transition-colors cursor-pointer"
              title="Apply this default checklist to all sessions in this cohort"
            >
              <Send size={13} /> {isApplyingAll ? "Applying…" : "Apply to All Days"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="flex items-center gap-1 h-8 px-2.5 border border-border bg-card rounded-lg text-xs font-semibold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer shadow-sm"
            title="Import items from another cohort or program template"
          >
            <Copy size={13} className="text-primary" /> Import Items
          </button>

          <button
            type="button"
            onClick={() => {
              const newKey = `new-${Date.now()}-${rows.length}`
              setDraft([
                ...rows,
                {
                  key: newKey,
                  title: "",
                  requires_proof: false,
                  is_required: true,
                },
              ])
              setFocusRowKey(newKey)
            }}
            className="flex items-center gap-1 h-8 px-2.5 border border-dashed border-border rounded-lg text-xs font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer"
          >
            <Plus size={13} /> Add item
          </button>

          <button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || loading}
            className="flex items-center gap-1 h-8 px-3.5 bg-primary text-primary-foreground rounded-lg text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shadow-sm"
          >
            {saveMutation.isPending ? "Saving…" : "Save checklist"}
          </button>
        </div>
        )}
      </div>

      {error && <p className="text-xs text-red-500 bg-red-500/10 p-2 rounded-lg">{error}</p>}

      {loading ? (
        <div className="py-8 text-center text-xs text-muted-foreground">Loading checklist…</div>
      ) : (
        <ReorderableChecklistList
          rows={rows}
          onChange={setDraft}
          readOnly={readOnly}
          availableMaterials={availableMaterials}
          owner={scope === "sessions" ? { session_id: ownerId } : { cohort_id: ownerId }}
          focusRowKey={focusRowKey}
          onFocusedRow={() => setFocusRowKey(null)}
          onMaterialUploaded={() => {
            qc.invalidateQueries({ queryKey: ["materials-for-cohort-checklist"] })
          }}
        />
      )}

      {!readOnly && (
      <ImportInstructorChecklistModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        targetScope={scope}
        targetOwnerId={ownerId}
        targetProgramId={programId}
        targetCohortId={cohortId}
        targetRoleId={roleId}
        targetAudience={targetAudience}
        roles={roles}
        onImportSuccess={(newItems) => {
          setDraft(toDraftLines(newItems))
          setIsInherited(false)
          void qc.invalidateQueries({ queryKey })
          void qc.invalidateQueries({ queryKey: ["cohort-checklists-summary", cohortId] })
          void qc.invalidateQueries({ queryKey: ["sessions-sessions", cohortId] })
          void qc.invalidateQueries({ queryKey: ["wizard-sessions", cohortId] })
          void qc.invalidateQueries({ queryKey: ["session-internal-checklist"] })
        }}
      />
      )}
    </div>
  )
}

/** Cohort Day Checklist Manager: Box Day Selector + Role Switcher + Checklist Editor */
export function CohortDayChecklistManager({
  cohort,
  sessions,
  roles,
  initialSessionId,
  isOrgScope = false,
  readOnly = false,
}: {
  cohort: Cohort
  sessions: Session[]
  roles: DeliveryRole[]
  initialSessionId?: string
  isOrgScope?: boolean
  readOnly?: boolean
}) {
  const sortedSessions = [...sessions].sort(compareSessionsChronologically)

  const [selectedDay, setSelectedDay] = useState<string>(initialSessionId || "default")
  const [activeRoleId, setActiveRoleId] = useState<string | null>(null)
  const [isInternalChecklist, setIsInternalChecklist] = useState(false)
  const [showImportDefaultModal, setShowImportDefaultModal] = useState(false)
  const [showSwitchDaysModal, setShowSwitchDaysModal] = useState(false)
  const [editorRefreshToken, setEditorRefreshToken] = useState(0)

  const { data: checklistSummary, isLoading: summaryLoading } = useQuery<CohortChecklistsSummary>({
    queryKey: ["cohort-checklists-summary", cohort.id],
    queryFn: () => getCohortChecklistsSummaryApi(cohort.id),
  })
  const summaryBySessionId = new Map(
    (checklistSummary?.sessions ?? []).map((s) => [s.session_id, s]),
  )

  const isDefaultScope = selectedDay === "default"
  const currentSession = !isDefaultScope ? sortedSessions.find((s) => s.id === selectedDay) : null
  const currentDayIndex = currentSession
    ? sortedSessions.findIndex((s) => s.id === currentSession.id)
    : -1

  const dayTitle = isDefaultScope
    ? "Pre-Workshop / Default"
    : currentSession?.title
      ? `Day ${currentDayIndex + 1}: ${currentSession.title}`
      : `Day ${currentDayIndex + 1}`

  const activeRoleName = isInternalChecklist
    ? (isOrgScope ? "Operational Checklist" : "Internal Checklist")
    : activeRoleId
      ? roles.find((r) => r.id === activeRoleId)?.name || "Role"
      : (isOrgScope ? "Instructor Checklist" : "All Roles (General)")

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Box Day Selector Cards */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Day Selector
            </span>
            {sortedSessions.length > 0 && (
              <span className="text-xs text-muted-foreground">
                · {sortedSessions.length} session{sortedSessions.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
          {!readOnly && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowImportDefaultModal(true)}
              className="flex items-center gap-1.5 h-8 px-2.5 border border-border bg-card rounded-lg text-xs font-semibold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer shadow-sm"
              title="Import full program or cohort defaults across all days and teams"
            >
              <Download size={13} className="text-primary" /> Import Default
            </button>
            {sortedSessions.length >= 2 && (
              <button
                type="button"
                onClick={() => setShowSwitchDaysModal(true)}
                className="flex items-center gap-1.5 h-8 px-2.5 border border-border bg-card rounded-lg text-xs font-semibold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer shadow-sm"
                title="Switch day checklists across fixed session dates"
              >
                <ArrowLeftRight size={13} className="text-primary" /> Switch Days
              </button>
            )}
          </div>
          )}
        </div>

        <div className="flex items-stretch gap-2 overflow-x-auto pb-1 scrollbar-none no-scrollbar">
          {/* Pre-Workshop / General Default Card */}
          <button
            type="button"
            onClick={() => setSelectedDay("default")}
            className={cn(
              "flex flex-col justify-between min-w-[130px] sm:min-w-[150px] p-2.5 rounded-xl border text-left transition-all shrink-0 cursor-pointer",
              selectedDay === "default"
                ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30"
                : "border-border bg-card hover:bg-muted/50 hover:border-border/80",
            )}
          >
            <div>
              <span
                className={cn(
                  "text-[10px] font-bold uppercase tracking-wider",
                  selectedDay === "default" ? "text-primary" : "text-muted-foreground",
                )}
              >
                Pre-Workshop
              </span>
              <p className="text-xs sm:text-sm font-semibold text-foreground truncate mt-0.5">
                Cohort Default
              </p>
            </div>
            <span className="text-[11px] text-muted-foreground mt-2 truncate">
              {checklistSummary
                ? `${checklistSummary.pre_workshop_instructor_count} inst · ${checklistSummary.pre_workshop_internal_count} ${isOrgScope ? "ops" : "int"}`
                : "Shared fallback"}
            </span>
          </button>

          {/* Session Day Cards */}
          {sortedSessions.map((session, idx) => {
            const isSelected = selectedDay === session.id
            const dayLabel = `Day ${idx + 1}`
            const dateFormatted = session.meeting_date
              ? new Date(session.meeting_date).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })
              : ""
            const daySum = summaryBySessionId.get(session.id)

            return (
              <button
                key={session.id}
                type="button"
                onClick={() => setSelectedDay(session.id)}
                className={cn(
                  "flex flex-col justify-between min-w-[130px] sm:min-w-[150px] p-2.5 rounded-xl border text-left transition-all shrink-0 cursor-pointer",
                  isSelected
                    ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30"
                    : "border-border bg-card hover:bg-muted/50 hover:border-border/80",
                )}
              >
                <div className="w-full">
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={cn(
                        "text-[10px] font-bold uppercase tracking-wider",
                        isSelected ? "text-primary" : "text-muted-foreground",
                      )}
                    >
                      {dayLabel}
                    </span>
                    {dateFormatted && (
                      <span className="text-[10px] text-muted-foreground">{dateFormatted}</span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-foreground truncate mt-0.5">
                    {session.title || dayLabel}
                  </p>
                </div>
                <span className="text-[11px] text-muted-foreground mt-2 truncate">
                  {daySum
                    ? `${daySum.effective_instructor_items_count} inst · ${daySum.effective_internal_items_count} ${isOrgScope ? "ops" : "int"}`
                    : session.title
                    ? dateFormatted || `Session ${idx + 1}`
                    : "Day checklist"}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 2. Checklist Audience & Role Selector Pills — Ops sees All Roles,
          individual freelance roles, and Internal Checklist. Orgs don't use
          SpacePoint freelance roles, so we hide only the per-role pills and
          keep the Instructor vs Operational checklist switcher visible. */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none no-scrollbar">
        <button
          type="button"
          onClick={() => {
            setIsInternalChecklist(false)
            setActiveRoleId(null)
          }}
          className={cn(
            "h-7 px-3 rounded-full text-xs font-medium transition-colors shrink-0 cursor-pointer",
            !isInternalChecklist && activeRoleId === null
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted",
          )}
        >
          {isOrgScope ? "Instructor Checklist" : "All Roles (General)"}
        </button>
        {roles
          .filter((r) => r.is_active)
          .map((role) => {
            const isRoleActive = !isInternalChecklist && activeRoleId === role.id
            return (
              <button
                key={role.id}
                type="button"
                onClick={() => {
                  setIsInternalChecklist(false)
                  setActiveRoleId(role.id)
                }}
                className={cn(
                  "h-7 px-3 rounded-full text-xs font-medium transition-colors shrink-0 cursor-pointer",
                  isRoleActive
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted",
                )}
              >
                {role.name}
              </button>
            )
          })}
        <button
          type="button"
          onClick={() => {
            setIsInternalChecklist(true)
            setActiveRoleId(null)
          }}
          className={cn(
            "h-7 px-3 rounded-full text-xs font-medium transition-colors shrink-0 cursor-pointer flex items-center gap-1.5 border border-dashed",
            isInternalChecklist
              ? "bg-primary text-primary-foreground border-transparent shadow-sm"
              : "border-border text-muted-foreground hover:text-foreground hover:bg-muted",
          )}
        >
          <ClipboardCheck size={12} />
          {isOrgScope ? "Operational Checklist" : "Internal Checklist"}
        </button>
      </div>

      {/* 3. Active Day & Role Checklist Editor */}
      <div className="p-3 sm:p-4 rounded-xl border border-border bg-card/60">
        <DayChecklistEditor
          scope={isDefaultScope ? "cohorts" : "sessions"}
          ownerId={isDefaultScope ? cohort.id : selectedDay}
          programId={cohort.program_id}
          cohortId={cohort.id}
          roleId={activeRoleId}
          roleName={activeRoleName}
          dayTitle={dayTitle}
          isDefaultScope={isDefaultScope}
          allSessions={sortedSessions}
          targetAudience={isInternalChecklist ? "internal" : "instructor"}
          roles={roles}
          refreshToken={editorRefreshToken}
          readOnly={readOnly}
          cohortInheritDefaults={cohort.inherit_default_checklists !== false}
          isExplicitlyOverridden={Boolean(
            !isDefaultScope &&
              currentSession &&
              (isInternalChecklist
                ? currentSession.internal_checklist_overridden
                : currentSession.instructor_checklist_overridden),
          )}
        />
      </div>

      {!readOnly && (
        <>
          <ImportCohortDefaultModal
            open={showImportDefaultModal}
            onClose={() => setShowImportDefaultModal(false)}
            cohort={cohort}
            sessions={sortedSessions}
            summary={checklistSummary}
            isOrgScope={isOrgScope}
            onSuccess={() => setEditorRefreshToken((t) => t + 1)}
          />

          <SwitchCohortDaysModal
            open={showSwitchDaysModal}
            onClose={() => setShowSwitchDaysModal(false)}
            cohort={cohort}
            summary={checklistSummary}
            summaryLoading={summaryLoading}
            isOrgScope={isOrgScope}
            onSuccess={() => setEditorRefreshToken((t) => t + 1)}
          />
        </>
      )}
    </div>
  )
}

/** Legacy ChecklistSection kept for ProgramRolesPanel and backward compatibility */
export function ChecklistSection({
  scope,
  ownerId,
  programId,
  roleId,
  label,
  hint,
  large: _large = false,
  forceOpen = false,
}: {
  scope: ChecklistScope
  ownerId: string
  programId?: string
  roleId: string | null
  label: string
  hint: string
  large?: boolean
  forceOpen?: boolean
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [manualOpen, setManualOpen] = useState(false)
  const open = forceOpen || manualOpen
  const [draft, setDraft] = useState<ChecklistDraftLine[] | null>(null)
  const [isInherited, setIsInherited] = useState(false)
  const [isLoadingFallback, setIsLoadingFallback] = useState(false)
  const [error, setError] = useState("")
  const [showImportModal, setShowImportModal] = useState(false)
  const [focusRowKey, setFocusRowKey] = useState<string | null>(null)

  const queryKey = ["checklist-items", scope, ownerId, roleId ?? "general"]
  const { data: items = [], isLoading } = useQuery({
    queryKey,
    queryFn: () => listChecklistItemsApi(scope, ownerId, roleId),
    enabled: open,
  })

  const { data: availableMaterials = [] } = useQuery({
    queryKey: ["materials-for-section-checklist", ownerId, programId],
    queryFn: async () => {
      const ownerParam = scope === "sessions" ? { session_id: ownerId } : { cohort_id: ownerId }
      const directMats = await getMaterialsApi(ownerParam).catch(() => [])
      let progMats: Material[] = []
      if (programId) {
        progMats = await getMaterialsApi({ program_id: programId }).catch(() => [])
      }
      const map = new Map<string, Material>()
      for (const m of directMats) map.set(m.id, m)
      for (const m of progMats) if (!map.has(m.id)) map.set(m.id, m)
      return Array.from(map.values())
    },
    enabled: open,
  })

  useEffect(() => {
    if (!open || draft !== null || isLoading) return

    if (items.length > 0) {
      setDraft(toDraftLines(items))
      setIsInherited(false)
    } else {
      setIsLoadingFallback(true)
      fetchFallbackChecklistItems(scope, ownerId, programId, roleId)
        .then((fb) => {
          setDraft(toDraftLines(fb))
          setIsInherited(fb.length > 0)
        })
        .catch(() => {
          setDraft([])
          setIsInherited(false)
        })
        .finally(() => setIsLoadingFallback(false))
    }
  }, [open, isLoading, items, draft, scope, ownerId, programId, roleId])

  const save = useMutation({
    mutationFn: () =>
      setChecklistItemsApi(
        scope,
        ownerId,
        (draft ?? []).map((l, i) => ({
          id: !isInherited ? l.id : undefined,
          title: l.title,
          description: l.description,
          requires_proof: l.requires_proof,
          is_required: l.is_required,
          material_id: l.material_id,
          link_url: l.link_url,
          attachments: l.attachments ?? [],
          sub_items: l.sub_items ?? [],
          sort_order: i + 1,
        })),
        roleId,
      ),
    onSuccess: (saved) => {
      toast.success(`${label} checklist saved`)
      setError("")
      setIsInherited(false)
      if (saved) {
        setDraft(toDraftLines(saved))
      }
      qc.invalidateQueries({ queryKey })
    },
    onError: (e: any) => setError(getErrorMessage(e, "Could not save this checklist")),
  })

  const rows = draft ?? []

  return (
    <div className="border border-border rounded-xl p-3 bg-card/40">
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={() => setManualOpen(!open)}
          className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-primary transition-colors cursor-pointer"
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{label}</span>
          <span className="text-muted-foreground font-normal">
            · {rows.length} item{rows.length === 1 ? "" : "s"}
          </span>
          {isInherited && (
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border">
              Inherited
            </span>
          )}
        </button>
        <span className="text-[11px] text-muted-foreground">{hint}</span>
      </div>

      {open && (
        <div className="pt-2 flex flex-col gap-2.5">
          {isLoading || isLoadingFallback || draft === null ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : (
            <>
              <ReorderableChecklistList
                rows={rows}
                onChange={setDraft}
                availableMaterials={availableMaterials}
                owner={scope === "sessions" ? { session_id: ownerId } : { cohort_id: ownerId }}
                focusRowKey={focusRowKey}
                onFocusedRow={() => setFocusRowKey(null)}
                onMaterialUploaded={() => {
                  qc.invalidateQueries({ queryKey: ["materials-for-section-checklist"] })
                }}
              />
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="h-8 px-2.5 flex items-center gap-1 text-xs font-semibold text-foreground hover:border-primary/50 hover:bg-primary/5 border border-border bg-card rounded-lg transition-colors cursor-pointer shadow-sm"
                  title="Import items from another cohort or program template"
                >
                  <Copy size={12} className="text-primary" /> Import Items
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const newKey = `new-${Date.now()}-${rows.length}`
                    setDraft([
                      ...rows,
                      {
                        key: newKey,
                        title: "",
                        requires_proof: false,
                        is_required: true,
                      },
                    ])
                    setFocusRowKey(newKey)
                  }}
                  className="h-8 px-2.5 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground border border-dashed border-border rounded-lg transition-colors cursor-pointer"
                >
                  <Plus size={12} /> Add item
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError("")
                    save.mutate()
                  }}
                  disabled={save.isPending}
                  className="h-8 px-3.5 bg-primary text-primary-foreground text-xs font-medium rounded-lg hover:opacity-90 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  {save.isPending ? "Saving…" : "Save checklist"}
                </button>
              </div>
              {error && <p className="text-xs text-red-500">{error}</p>}

              <ImportInstructorChecklistModal
                open={showImportModal}
                onClose={() => setShowImportModal(false)}
                targetScope={scope}
                targetOwnerId={ownerId}
                targetProgramId={programId}
                targetRoleId={roleId}
                onImportSuccess={(newItems) => {
                  setDraft(toDraftLines(newItems))
                  setIsInherited(false)
                  qc.invalidateQueries({ queryKey })
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface RoleDraft {
  role_id: string
  slots: number
  amount_aed: string
  notes: string
  responsibilities_override: string
  existing: boolean
}

/** Cohort rates & openings section */
function CohortRolesRatesSection({
  cohort,
  roles,
  openings,
  sessionId: _sessionId,
  showRates = true,
  canEdit = true,
}: {
  cohort: Cohort
  roles: DeliveryRole[]
  openings: any[]
  sessionId?: string
  showRates?: boolean
  canEdit?: boolean
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [error, setError] = useState("")
  const [draft, setDraft] = useState<RoleDraft[] | null>(null)

  const toDraft = () =>
    roles
      .filter((r) => r.is_active)
      .map((r) => {
        const o = openings.find((x) => x.role_id === r.id)
        return {
          role_id: r.id,
          slots: o?.slots ?? 1,
          amount_aed: o?.amount_aed != null ? String(o.amount_aed) : "",
          notes: o?.notes ?? "",
          responsibilities_override:
            o?.responsibilities_override ?? o?.role_description ?? r.description ?? "",
          existing: o != null,
        }
      })

  useEffect(() => {
    if (roles.length > 0) setDraft(toDraft())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roles, openings])

  const saveMutation = useMutation({
    mutationFn: () =>
      setCohortOpeningsApi({
        cohortId: cohort.id,
        openings: (draft ?? [])
          .filter(
            (d) =>
              d.existing ||
              d.amount_aed !== "" ||
              d.notes ||
              d.responsibilities_override ||
              d.slots !== 1,
          )
          .map((d) => ({
            role_id: d.role_id,
            slots: d.slots,
            amount_aed: !showRates ? null : (d.amount_aed === "" ? null : Number(d.amount_aed)),
            notes: d.notes || null,
            responsibilities_override: d.responsibilities_override || null,
          })),
      }),
    onSuccess: () => {
      toast.success(showRates ? "Role rates & slots saved" : "Role slots saved")
      setError("")
      qc.invalidateQueries({ queryKey: ["cohort-openings-defaults", cohort.id] })
    },
    onError: (e: any) => setError(getErrorMessage(e, "Could not save roles")),
  })

  const rows = draft ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {showRates ? "Role Rates & Staffing Slots" : "Staffing Slots & Role Responsibilities"}
          </p>
          <p className="text-xs text-muted-foreground">
            {showRates
              ? "Per-session pay rates and slot counts for this cohort."
              : "Per-session slot counts and responsibilities for this cohort."}
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="h-8 px-4 bg-primary text-primary-foreground text-xs font-semibold rounded-lg hover:opacity-90 disabled:opacity-40 transition-colors shadow-sm cursor-pointer"
          >
            {saveMutation.isPending ? "Saving…" : showRates ? "Save rates" : "Save slots"}
          </button>
        )}
      </div>

      {error && <p className="text-xs text-red-500 bg-red-500/10 p-2 rounded-lg">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {rows.map((d, i) => {
          const role = roles.find((r) => r.id === d.role_id)
          if (!role) return null

          return (
            <div key={d.role_id} className="border border-border rounded-xl p-3 bg-card flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-foreground">{role.name}</span>
                {showRates && (
                  <span className="text-xs text-muted-foreground">
                    Default: {role.default_rate_aed != null ? `${role.default_rate_aed} AED` : "None"}
                  </span>
                )}
              </div>

              <div className={cn("grid gap-2", showRates ? "grid-cols-2" : "grid-cols-1")}>
                {showRates && (
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                      Rate (AED)
                    </span>
                    <input
                      type="number"
                      min={0}
                      disabled={!canEdit}
                      placeholder={role.default_rate_aed != null ? String(role.default_rate_aed) : "0"}
                      value={d.amount_aed}
                      onChange={(e) =>
                        setDraft(
                          rows.map((x, j) => (j === i ? { ...x, amount_aed: e.target.value } : x)),
                        )
                      }
                      className="h-8 px-2 border border-border bg-background text-foreground rounded-lg text-xs tabular-nums focus:outline-none focus:border-primary transition-colors disabled:opacity-60"
                    />
                  </label>
                )}
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                    Slots
                  </span>
                  <input
                    type="number"
                    min={1}
                    disabled={!canEdit}
                    value={d.slots}
                    onChange={(e) =>
                      setDraft(
                        rows.map((x, j) =>
                          j === i ? { ...x, slots: Math.max(1, Number(e.target.value) || 1) } : x,
                        ),
                      )
                    }
                    className="h-8 px-2 border border-border bg-background text-foreground rounded-lg text-xs tabular-nums focus:outline-none focus:border-primary transition-colors disabled:opacity-60"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Responsibilities override
                </span>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  placeholder={role.description || "Role description…"}
                  value={d.responsibilities_override}
                  onChange={(e) =>
                    setDraft(
                      rows.map((x, j) =>
                        j === i ? { ...x, responsibilities_override: e.target.value } : x,
                      ),
                    )
                  }
                  className="px-2 py-1.5 border border-border bg-background text-foreground rounded-lg text-xs resize-y focus:outline-none focus:border-primary transition-colors disabled:opacity-60"
                />
              </label>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Main CohortRolesPanel export */
export function CohortRolesPanel({
  cohort,
  sessionId,
  sessions,
  large: _large = false,
  isOrgScope = false,
  showRates,
  canEditRoles,
  canEditChecklists,
}: {
  cohort: Cohort
  sessionId?: string
  sessions?: Session[]
  large?: boolean
  isOrgScope?: boolean
  showRates?: boolean
  canEditRoles?: boolean
  canEditChecklists?: boolean
}) {
  const effectiveShowRates = showRates ?? !isOrgScope
  const effectiveCanEditRoles = canEditRoles ?? !isOrgScope
  const effectiveCanEditChecklists = canEditChecklists ?? true
  const [activeTab, setActiveTab] = useState<"checklists" | "rates">("checklists")

  const { data: roles = [], isLoading: rolesLoading } = useQuery({
    queryKey: ["delivery-roles"],
    queryFn: () => getDeliveryRolesApi(),
  })

  const { data: openings = [], isLoading: openingsLoading } = useQuery({
    queryKey: ["cohort-openings-defaults", cohort.id],
    queryFn: () => getCohortOpeningsApi(cohort.id),
    enabled: true,
  })

  const { data: fetchedSessions = [], isLoading: sessionsLoading } = useQuery({
    queryKey: ["sessions-sessions", cohort.id],
    queryFn: () => getSessionsApi(cohort.id),
    enabled: !sessions,
  })

  const allSessions = sessions ?? fetchedSessions

  if (rolesLoading || openingsLoading || (sessionsLoading && !sessions)) {
    return <p className="text-xs text-muted-foreground py-2">Loading cohort checklists & roles…</p>
  }

  return (
    <div className="flex flex-col gap-4 py-1">
      <div className="flex items-center gap-1.5 border-b border-border pb-2.5">
        <button
          type="button"
          onClick={() => setActiveTab("checklists")}
          className={cn(
            "h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
            activeTab === "checklists"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-muted",
          )}
        >
          Delivery Checklists
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("rates")}
          className={cn(
            "h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
            activeTab === "rates"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-muted",
          )}
        >
          {effectiveShowRates ? "Role Rates & Slots" : "Role Slots"}
        </button>
      </div>

      {activeTab === "checklists" ? (
        <CohortDayChecklistManager
          cohort={cohort}
          sessions={allSessions}
          roles={roles}
          initialSessionId={sessionId}
          isOrgScope={isOrgScope}
          readOnly={!effectiveCanEditChecklists}
        />
      ) : (
        <CohortRolesRatesSection
          cohort={cohort}
          roles={roles}
          openings={openings}
          sessionId={sessionId}
          showRates={effectiveShowRates}
          canEdit={effectiveCanEditRoles}
        />
      )}
    </div>
  )
}
