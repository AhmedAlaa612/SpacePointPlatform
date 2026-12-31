import { Fragment, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, X, GripVertical, ImagePlus, Users, ExternalLink, Copy, Rocket, Target } from "lucide-react"
import { EmptyState, Spinner } from "@/components/ui/primitives"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import { ImageCropModal } from "@/components/ui/ImageCropModal"
import { ObserverTeamModal } from "@/components/lms/ObserverTeamModal"
import { ImportChecklistModal } from "./ImportChecklistModal"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { VideoPlayer } from "@/components/video/VideoPlayer"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { ensureAbsoluteUrl } from "@/lib/utils"
import { isFinePointer } from "@/lib/visualViewport"
import { getSessionsApi, getCohortApi } from "@/api/sessions/cohorts"
import { listCoursesApi } from "@/api/lms_admin"
import { listMissionsAdminFullApi } from "@/api/missions_admin"
import { instructorStepSelectionApi } from "@/api/missionsInstructor"
import { listCohortQuizTemplatesApi } from "@/api/cohort_quiz"
import { fetchArcadeGamesApi } from "@/api/arcade"
import { listLmsKitTemplatesApi } from "@/api/kitHandover"
import { adminCreateBookEditionApi, adminListBooksApi } from "@/api/lms_books"
import type { LmsTableColumn } from "@/api/lms"
import { MediaPreviewModal } from "@/components/media/MediaPreviewModal"
import { Modal } from "@/pages/admin/components/common"
import LmsCohortQuizAdmin from "@/pages/lms-authoring/LmsCohortQuizAdmin"
import {
  updateLmsProgramApi, uploadLmsProgramImageApi,
  addLmsProgramItemApi, updateLmsProgramItemApi, deleteLmsProgramItemApi, reorderLmsProgramItemsApi,
  getCohortProgramOverrideApi, addCohortOverrideItemApi, updateCohortOverrideItemApi, deleteCohortOverrideItemApi,
  reorderCohortOverrideItemsApi, getCohortProgramOverrideInstructorApi, resyncCohortProgramAssignmentsApi,
  addCohortOverrideItemInstructorApi, updateCohortOverrideItemInstructorApi, deleteCohortOverrideItemInstructorApi,
  reorderCohortOverrideItemsInstructorApi,
  uploadLmsProgramItemPdfApi, deleteLmsProgramItemPdfApi,
  uploadLmsProgramItemGuidelineVideoApi, deleteLmsProgramItemGuidelineVideoApi,
  getLmsProgramItemGuidelineVideoUrlApi, getLmsProgramItemPdfUrlApi,
  stepLabelForAnyKind, stepOptionsForMissionKind, MULTI_STEP_MISSION_KINDS,
  type LmsProgram, type LmsProgramItem, type LmsProgramItemInput, type LmsProgramItemType,
  type LmsProgramItemLinkLabel,
} from "@/api/lms_admin"
import { ALWAYS_TEAM_TYPES, errorDetail, toDatetimeLocalValue, ITEM_TYPES, TEAM_SCOPABLE_TYPES, ITEM_TYPE_META } from "./LmsChecklistShared"
import { getUploadErrorMessage, isDirectUploadCanceled, type VideoUploadPhase } from "@/lib/directVideoUpload"

/** Authoring-side preview for an uploaded guideline video — the same
 * resolve-fresh-on-open posture the Library/training players already use.
 * Polls while the upload is still transcoding, since a facilitator can open
 * this right after uploading, well before the encode finishes. */
export function GuidelineVideoPreview({ itemId, title }: { itemId: string; title: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["lms-admin-guideline-video", itemId],
    queryFn: () => getLmsProgramItemGuidelineVideoUrlApi(itemId),
    refetchInterval: (q) => {
      const status = q.state.data?.video_info?.status
      return status && status !== "ready" && status !== "failed" ? 4000 : false
    },
  })

  if (isLoading) return <p className="text-sm text-muted-foreground py-6">Loading video…</p>
  if (isError || !data?.video_info) return <p className="text-sm text-destructive py-6">Couldn't load this video.</p>
  return <VideoPlayer info={data.video_info} title={title} autoPlay className="w-full aspect-video rounded-lg bg-black" />
}

export function CreateChecklistPrompt({ onCreate, pending }: { onCreate: (name: string) => void; pending: boolean }) {
  const [name, setName] = useState("")
  return (
    <div className="flex flex-col gap-3 max-w-sm">
      <EmptyState title="This program has no LMS checklist yet" hint="Give it a name to create one." />
      <input
        value={name} onChange={(e) => setName(e.target.value)} placeholder="Checklist name"
        className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
      />
      <button
        onClick={() => name.trim() && onCreate(name.trim())}
        disabled={!name.trim() || pending}
        className="flex items-center justify-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-xl hover:opacity-90 transition-colors disabled:opacity-50"
      >
        <Plus size={14} /> Create checklist
      </button>
    </div>
  )
}

export function ProgramTemplateEditor({
  program, variationId, onChanged, readOnly, hideKitHandover = false,
}: { program: LmsProgram; variationId?: string | null; onChanged: () => void; readOnly: boolean; hideKitHandover?: boolean }) {
  const toast = useToast()
  const [titleValue, setTitleValue] = useState(program.name)

  useEffect(() => {
    setTitleValue(program.name)
  }, [program.name])

  const updateTitleMutation = useMutation({
    mutationFn: (name: string) => updateLmsProgramApi(program.id, { name }),
    onSuccess: () => {
      toast.success("Program title updated")
      onChanged()
    },
    onError: (e: unknown) => toast.error(errorDetail(e, "Failed to update title")),
  })

  const [imageError, setImageError] = useState("")
  const [cropModalOpen, setCropModalOpen] = useState(false)
  const [selectedImageForCrop, setSelectedImageForCrop] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const imageMutation = useMutation({
    mutationFn: (file: File) => uploadLmsProgramImageApi(program.id, file),
    onSuccess: () => {
      setImageError("")
      setCropModalOpen(false)
      setSelectedImageForCrop(null)
      onChanged()
    },
    onError: (e: unknown) => setImageError(errorDetail(e, "Failed to upload image")),
  })

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSelectedImageForCrop(reader.result)
        setCropModalOpen(true)
      }
    }
    reader.readAsDataURL(file)
    e.target.value = ""
  }

  const handleCropConfirmed = async (croppedFile: File) => {
    await imageMutation.mutateAsync(croppedFile)
  }

  const updatePosterTemplate = useMutation({
    mutationFn: (url: string | null) => updateLmsProgramApi(program.id, { poster_template_url: url }),
    onSuccess: onChanged,
  })

  return (
    <div className="flex flex-col gap-5">
      <div className="w-full">
        <button
          type="button"
          onClick={() => !readOnly && fileInputRef.current?.click()}
          disabled={readOnly}
          className="group relative w-full h-40 rounded-[10px] bg-card overflow-hidden border-2 border-[#D7D2CB] disabled:cursor-not-allowed cursor-pointer block"
          title="Upload LMS banner"
        >
          {program.image_url ? (
            <img src={program.image_url} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
              <ImagePlus size={18} />
              <span className="text-sm font-medium">LMS banner</span>
            </div>
          )}
          {!readOnly && (
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-medium">
              {imageMutation.isPending ? "Uploading..." : "Change"}
            </div>
          )}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFilePicked}
        />
        {imageError && <p className="text-xs text-red-500 mt-1">{imageError}</p>}
      </div>

      <ImageCropModal
        isOpen={cropModalOpen}
        onClose={() => {
          if (!imageMutation.isPending) {
            setCropModalOpen(false)
            setSelectedImageForCrop(null)
          }
        }}
        imageSrc={selectedImageForCrop}
        programName={program.name}
        onCropComplete={handleCropConfirmed}
        isUploading={imageMutation.isPending}
      />

      {(!readOnly || program.poster_template_url) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-card border border-border rounded-xl items-end">
          {!readOnly && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                LMS Program Title
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={titleValue}
                  onChange={(e) => setTitleValue(e.target.value)}
                  disabled={updateTitleMutation.isPending}
                  placeholder="e.g. Ru'ya Space Race"
                  className="flex-1 h-10 px-3 border border-border bg-background text-foreground rounded-lg text-sm font-medium focus:outline-none focus:border-primary transition-colors disabled:opacity-50"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      const val = titleValue.trim()
                      if (val && val !== program.name) {
                        updateTitleMutation.mutate(val)
                      }
                    }
                  }}
                  onBlur={() => {
                    const val = titleValue.trim()
                    if (val && val !== program.name) {
                      updateTitleMutation.mutate(val)
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const val = titleValue.trim()
                    if (val && val !== program.name) {
                      updateTitleMutation.mutate(val)
                    }
                  }}
                  disabled={updateTitleMutation.isPending || !titleValue.trim() || titleValue.trim() === program.name}
                  className="h-10 px-4 bg-primary text-primary-foreground text-sm font-medium rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {updateTitleMutation.isPending ? "Saving..." : "Save Title"}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Mission Poster Template URL
              </label>
              {program.poster_template_url && (
                <a
                  href={ensureAbsoluteUrl(program.poster_template_url)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-primary hover:underline flex items-center gap-1 shrink-0"
                >
                  Open template <ExternalLink size={12} />
                </a>
              )}
            </div>
            {!readOnly && (
              <input
                type="url"
                defaultValue={program.poster_template_url ?? ""}
                key={program.poster_template_url ?? ""}
                placeholder="https://canva.com/design/..."
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-lg text-sm focus:outline-none focus:border-primary transition-colors"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    const val = (e.target as HTMLInputElement).value.trim()
                    updatePosterTemplate.mutate(val || null)
                  }
                }}
                onBlur={(e) => {
                  const val = e.target.value.trim()
                  if (val !== (program.poster_template_url ?? "")) {
                    updatePosterTemplate.mutate(val || null)
                  }
                }}
              />
            )}
          </div>
        </div>
      )}

      <ChecklistItemsEditor
        items={program.items}
        readOnly={readOnly}
        hideKitHandover={hideKitHandover}
        onAdd={(data) => addLmsProgramItemApi(program.id, data, variationId).then(onChanged)}
        onUpdate={(itemId, data) => updateLmsProgramItemApi(program.id, itemId, data, variationId).then(onChanged)}
        onDelete={(itemId) => deleteLmsProgramItemApi(program.id, itemId, variationId).then(onChanged)}
        onUploadPdf={(itemId, file) => uploadLmsProgramItemPdfApi(itemId, file).then(onChanged)}
        onRemovePdf={(itemId) => deleteLmsProgramItemPdfApi(itemId).then(onChanged)}
        onUploadGuidelineVideo={(itemId, file, opts) => uploadLmsProgramItemGuidelineVideoApi(itemId, file, opts).then(onChanged)}
        onRemoveGuidelineVideo={(itemId) => deleteLmsProgramItemGuidelineVideoApi(itemId).then(onChanged)}
        onReorder={(itemIds) => reorderLmsProgramItemsApi(program.id, itemIds, variationId).then(onChanged)}
      />
    </div>
  )
}

export function CohortOverrideEditor({
  cohortId,
  isStaff,
  readOnly,
  hideResync = false,
  hideKitHandover = false,
}: {
  cohortId: string
  isStaff: boolean
  readOnly: boolean
  hideResync?: boolean
  hideKitHandover?: boolean
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { data: override, isLoading } = useQuery({
    queryKey: ["lms-cohort-override", cohortId],
    queryFn: () => (isStaff ? getCohortProgramOverrideApi(cohortId) : getCohortProgramOverrideInstructorApi(cohortId)),
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["lms-cohort-override", cohortId] })

  const resyncMutation = useMutation({
    mutationFn: () => resyncCohortProgramAssignmentsApi(cohortId),
    onSuccess: (r) => toast.success(
      r.items_added === 0 ? "Every assigned student is already caught up." : `Caught up ${r.items_added} missing checklist item${r.items_added === 1 ? "" : "s"} for already-assigned students.`,
    ),
    onError: () => toast.error("Couldn't resync students — try again."),
  })

  const { data: cohortData } = useQuery({
    queryKey: ["cohort-detail", cohortId],
    queryFn: () => getCohortApi(cohortId),
  })
  const [showObserverModal, setShowObserverModal] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)

  if (isLoading) return <Spinner />
  if (!override) return <EmptyState title="This cohort's program has no checklist yet" />

  return (
    <div className="flex flex-col gap-3">
      {override.is_inherited && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground bg-muted/50 border border-border rounded-xl px-3 py-2">
          <span>
            Showing the program's own checklist — {readOnly ? "nothing has been overridden for this cohort yet." : "edit anything below to start this cohort's own override."}
          </span>
          {!readOnly && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="text-xs font-semibold text-primary hover:underline shrink-0 inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Import items from another cohort
            </button>
          )}
        </div>
      )}
      <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto">
        <button
          type="button"
          onClick={() => setShowObserverModal(true)}
          className="h-8 px-2.5 rounded-[10px] border border-border text-xs font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          title="Try this cohort's checklist as an observer"
        >
          Try as Observer
        </button>
        {!readOnly && (
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="h-8 px-2.5 rounded-[10px] border border-border text-xs font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title="Import items from another cohort or program template"
          >
            Import Items
          </button>
        )}
        {isStaff && !readOnly && !hideResync && (
          <button
            type="button"
            onClick={() => resyncMutation.mutate()}
            disabled={resyncMutation.isPending}
            className="h-8 px-2.5 rounded-[10px] border border-border text-xs font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {resyncMutation.isPending ? "Resyncing…" : "Resync students"}
          </button>
        )}
      </div>
      <ObserverTeamModal
        cohortId={cohortId}
        cohortName={cohortData?.name}
        open={showObserverModal}
        onClose={() => setShowObserverModal(false)}
      />
      <ImportChecklistModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        targetCohortId={cohortId}
        targetProgramId={cohortData?.program_id}
        onSuccess={invalidate}
      />
      <ChecklistItemsEditor
        items={override.items}
        readOnly={readOnly}
        cohortId={cohortId}
        hideKitHandover={hideKitHandover}
        onImportItems={() => setShowImportModal(true)}
        onAdd={(data) => (isStaff ? addCohortOverrideItemApi : addCohortOverrideItemInstructorApi)(cohortId, data).then(invalidate)}
        onUpdate={(itemId, data) => (isStaff ? updateCohortOverrideItemApi : updateCohortOverrideItemInstructorApi)(cohortId, itemId, data).then(invalidate)}
        onDelete={(itemId) => (isStaff ? deleteCohortOverrideItemApi : deleteCohortOverrideItemInstructorApi)(cohortId, itemId).then(invalidate)}
        onUploadPdf={(itemId, file) => uploadLmsProgramItemPdfApi(itemId, file).then(invalidate)}
        onRemovePdf={(itemId) => deleteLmsProgramItemPdfApi(itemId).then(invalidate)}
        onUploadGuidelineVideo={(itemId, file, opts) => uploadLmsProgramItemGuidelineVideoApi(itemId, file, opts).then(invalidate)}
        onRemoveGuidelineVideo={(itemId) => deleteLmsProgramItemGuidelineVideoApi(itemId).then(invalidate)}
        onReorder={(itemIds) => (isStaff ? reorderCohortOverrideItemsApi : reorderCohortOverrideItemsInstructorApi)(cohortId, itemIds).then(invalidate)}
      />
    </div>
  )
}

export function ChecklistItemsEditor({
  items, onAdd, onUpdate, onDelete, onUploadPdf, onRemovePdf, onUploadGuidelineVideo, onRemoveGuidelineVideo,
  onReorder, readOnly, cohortId, onImportItems, hideKitHandover = false,
}: {
  items: LmsProgramItem[]
  onAdd: (data: LmsProgramItemInput) => Promise<unknown>
  onUpdate: (itemId: string, data: LmsProgramItemInput) => Promise<unknown>
  onDelete: (itemId: string) => Promise<unknown>
  onUploadPdf: (itemId: string, file: File) => Promise<unknown>
  onRemovePdf: (itemId: string) => Promise<unknown>
  onUploadGuidelineVideo: (itemId: string, file: File, opts?: { onProgress?: (pct: number) => void; onPhase?: (phase: VideoUploadPhase) => void; signal?: AbortSignal }) => Promise<unknown>
  onRemoveGuidelineVideo: (itemId: string) => Promise<unknown>
  onReorder: (itemIds: string[]) => Promise<unknown>
  readOnly: boolean
  // Present only when this editor is scoped to one concrete cohort (the
  // cohort-override editor) — lets ItemForm offer a "prefill from an
  // existing session" picker for a `session` item. A program template can
  // span many cohorts with different session dates, so it's omitted there.
  cohortId?: string
  onImportItems?: () => void
  hideKitHandover?: boolean
}) {
  const { activeRole } = useAuth()
  const kitHandoverHidden = hideKitHandover || activeRole === "organization"
  const [addingType, setAddingType] = useState<LmsProgramItemType | null>(null)
  const [addingInitial, setAddingInitial] = useState<Partial<LmsProgramItem> | null>(null)
  // Individual vs. team is picked here, at add time, not toggled afterward —
  // a submission item's scope is locked server-side once created (flipping
  // it later silently orphans anything already submitted, since the two
  // scopes read/write completely different tables). Only matters when
  // addingType is "submission"; ItemForm ignores it for every other type.
  const [addingSubmissionScope, setAddingSubmissionScope] = useState<"individual" | "team">("individual")
  // Same reasoning, same pattern (Phase 3, 2026-09) — a mission_run's
  // scope is locked server-side too (guard_locked_submission_scope),
  // since team_mission_run_items reads whichever attempt id happens to
  // sit on a teammate's individual progress row: flipping scope after
  // students already have attempts would misattribute one student's
  // personal run as the team's shared one.
  const [addingMissionRunScope, setAddingMissionRunScope] = useState<"individual" | "team">("individual")
  const [dragId, setDragId] = useState<string | null>(null)
  // Optimistic id order while a drag is in flight (or just settled) so the
  // row doesn't visually snap back before the parent's refetch lands —
  // cleared once the reorder call resolves, at which point `items` itself
  // should already reflect the new order.
  const [order, setOrder] = useState<string[] | null>(null)
  const [reordering, setReordering] = useState(false)
  const displayItems = order
    ? order.map((id) => items.find((i) => i.id === id)).filter((i): i is LmsProgramItem => !!i)
    : items

  const applyNewOrder = (ids: string[]) => {
    setOrder(ids)
    setReordering(true)
    void onReorder(ids).then(() => setOrder(null)).catch(() => setOrder(null)).finally(() => setReordering(false))
  }

  const dropOnto = (targetId: string) => {
    if (!dragId || dragId === targetId) { setDragId(null); return }
    const ids = displayItems.map((i) => i.id)
    const from = ids.indexOf(dragId)
    const to = ids.indexOf(targetId)
    setDragId(null)
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ids.splice(from, 1)[0])
    applyNewOrder(ids)
  }

  // Order-number field (mobile-friendly alternative to drag-and-drop) —
  // computes the full id list for the typed 1-based position and reuses
  // the same single-transaction `onReorder` call, so no backend change is
  // needed. Out-of-range values clamp, same-position is a no-op.
  const moveToPosition = (itemId: string, targetPos: number) => {
    if (!Number.isFinite(targetPos)) return
    const ids = displayItems.map((i) => i.id)
    const from = ids.indexOf(itemId)
    if (from === -1) return
    const clamped = Math.min(Math.max(Math.round(targetPos), 1), ids.length)
    if (clamped - 1 === from) return
    ids.splice(clamped - 1, 0, ids.splice(from, 1)[0])
    applyNewOrder(ids)
  }

  const toast = useToast()
  const [previewPdf, setPreviewPdf] = useState<{ title: string; url: string } | null>(null)
  const [loadingPdfId, setLoadingPdfId] = useState<string | null>(null)

  const handlePreviewPdf = async (item: LmsProgramItem) => {
    setLoadingPdfId(item.id)
    try {
      const url = await getLmsProgramItemPdfUrlApi(item.id)
      setPreviewPdf({ title: item.title, url })
    } catch (err: any) {
      toast.error(err?.response?.data?.detail ?? "Failed to load PDF preview")
    } finally {
      setLoadingPdfId(null)
    }
  }

  const [previewItem, setPreviewItem] = useState<LmsProgramItem | null>(null)

  return (
    <div className="flex flex-col gap-2">
      {!readOnly && onImportItems && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onImportItems}
            className="h-7 px-3 rounded-full border border-border bg-card text-xs font-semibold text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
            title="Import items from another cohort or program template"
          >
            <Copy size={12} className="text-primary" />
            Import Items
          </button>
        </div>
      )}

      {displayItems.length === 0 && addingType === null && (
        <div className="flex flex-col items-center justify-center p-8 border border-dashed border-border rounded-xl bg-muted/10 gap-3 text-center">
          <EmptyState title="No steps yet" />
          {onImportItems && !readOnly && (
            <button
              type="button"
              onClick={onImportItems}
              className="h-8 px-4 rounded-xl border border-primary/30 bg-primary/10 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Copy className="w-3.5 h-3.5" />
              Import items from cohort or template
            </button>
          )}
        </div>
      )}

      {displayItems.map((item, index) => (
        <ItemRow
          key={item.id} item={item} index={index + 1} totalCount={displayItems.length}
          onUpdate={onUpdate} onDelete={onDelete}
          onUploadPdf={onUploadPdf} onRemovePdf={onRemovePdf}
          onUploadGuidelineVideo={onUploadGuidelineVideo} onRemoveGuidelineVideo={onRemoveGuidelineVideo}
          onPreviewGuidelineVideo={() => setPreviewItem(item)}
          onPreviewPdf={() => void handlePreviewPdf(item)}
          pdfLoading={loadingPdfId === item.id}
          readOnly={readOnly}
          cohortId={cohortId}
          draggable={!readOnly && isFinePointer()}
          isDragging={dragId === item.id}
          onDragStartRow={() => setDragId(item.id)}
          onDropRow={() => dropOnto(item.id)}
          onDragEndRow={() => setDragId(null)}
          onMoveToPosition={readOnly ? undefined : (pos) => moveToPosition(item.id, pos)}
          reorderBusy={reordering}
        />
      ))}

      <Dialog open={!!previewItem} onOpenChange={(open) => !open && setPreviewItem(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{previewItem?.title}</DialogTitle></DialogHeader>
          {previewItem && <GuidelineVideoPreview itemId={previewItem.id} title={previewItem.title} />}
        </DialogContent>
      </Dialog>

      <MediaPreviewModal
        open={!!previewPdf}
        onClose={() => setPreviewPdf(null)}
        title={previewPdf?.title ?? "Document preview"}
        type="pdf"
        url={previewPdf?.url}
      />

      {!readOnly && addingType && (
        <ItemForm
          itemType={addingType}
          initial={addingInitial as never}
          initialScope={
            addingType === "submission" ? addingSubmissionScope
            : addingType === "mission_run" ? addingMissionRunScope
            : undefined
          }
          cohortId={cohortId}
          onCancel={() => { setAddingType(null); setAddingInitial(null); }}
          onSave={async (data) => { await onAdd(data); setAddingType(null); setAddingInitial(null); }}
        />
      )}

      {!readOnly && (
        <div className="flex flex-col gap-2 pt-2">
          <div className="text-xs font-semibold text-muted-foreground">Add a step</div>
          <div className="flex flex-wrap gap-2">
            {ITEM_TYPES.filter(({ value }) => !(kitHandoverHidden && value === "kit_handover")).map(({ value, label, icon: Icon }) => {
              const addStepButtonCls = "flex items-center gap-1.5 h-8 px-3 rounded-full border border-dashed border-border text-xs font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer"
              // Individual vs. team submission/mission run are two distinct
              // buttons here (not one button + a scope checkbox in the
              // form) because the scope can't be changed once the item
              // exists — picking wrong and fixing it later isn't possible,
              // so the choice has to be explicit at this step.
              if (value === "submission") {
                return (
                  <Fragment key={value}>
                    <button
                      onClick={() => { setAddingSubmissionScope("individual"); setAddingInitial(null); setAddingType("submission") }}
                      className={addStepButtonCls}
                    >
                      <Icon size={13} /> Individual Submission
                    </button>
                    <button
                      onClick={() => { setAddingSubmissionScope("team"); setAddingInitial(null); setAddingType("submission") }}
                      className={addStepButtonCls}
                    >
                      <Users size={13} /> Team Submission
                    </button>
                  </Fragment>
                )
              }
              if (value === "mission_run") {
                return (
                  <Fragment key={value}>
                    <button
                      onClick={() => { setAddingMissionRunScope("individual"); setAddingInitial(null); setAddingType("mission_run") }}
                      className={addStepButtonCls}
                    >
                      <Icon size={13} /> Individual Mission Run
                    </button>
                    <button
                      onClick={() => { setAddingMissionRunScope("team"); setAddingInitial(null); setAddingType("mission_run") }}
                      className={addStepButtonCls}
                    >
                      <Users size={13} /> Team Mission Run
                    </button>
                  </Fragment>
                )
              }
              if (value === "arcade_game") {
                return (
                  <Fragment key={value}>
                    <button key={value} onClick={() => { setAddingInitial(null); setAddingType(value); }} className={addStepButtonCls}>
                      <Icon size={13} /> {label}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingInitial({
                          item_type: "external_link",
                          title: "RocketLab 3D Simulation",
                          description: "Interactive rocket design and 3D flight simulation.",
                          external_url: "/learn/rocket-lab",
                          scope: "individual",
                        })
                        setAddingType("external_link")
                      }}
                      className={addStepButtonCls}
                    >
                      <Rocket size={13} /> RocketLab
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingInitial({
                          item_type: "external_link",
                          title: "Drone Soccer",
                          description: "Design your soccer drone and play cohort Drone Soccer matches.",
                          external_url: "/learn/drone-soccer",
                          scope: "individual",
                        })
                        setAddingType("external_link")
                      }}
                      className={addStepButtonCls}
                    >
                      <Target size={13} /> Drone Soccer
                    </button>
                  </Fragment>
                )
              }
              return (
                <button key={value} onClick={() => { setAddingInitial(null); setAddingType(value); }} className={addStepButtonCls}>
                  <Icon size={13} /> {label}
                </button>
              )
            })}
            {onImportItems && (
              <button
                type="button"
                onClick={onImportItems}
                className="flex items-center gap-1.5 h-8 px-3 rounded-full border border-dashed border-primary/50 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors cursor-pointer"
                title="Import items from another cohort or program template"
              >
                <Copy size={13} /> Import Items
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** Editable 1-based order number — the mobile-friendly alternative to
 * drag-and-drop. Commits on blur/Enter, reverts on Escape or invalid input. */
function OrderNumberInput({
  value, totalCount, disabled, onCommit,
}: {
  value: number
  totalCount: number
  disabled?: boolean
  onCommit: (pos: number) => void
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText(String(value)) }, [value])
  const commit = () => {
    const parsed = Number.parseInt(text, 10)
    if (!Number.isFinite(parsed)) { setText(String(value)); return }
    if (parsed === value) { setText(String(value)); return }
    onCommit(parsed)
    setText(String(value))
  }
  return (
    <input
      type="number"
      aria-label="Step order number"
      title={`Step order (1–${totalCount}) — type a number to move this step`}
      value={text}
      min={1}
      max={totalCount}
      inputMode="numeric"
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur()
        if (e.key === "Escape") { setText(String(value)); (e.target as HTMLInputElement).blur() }
      }}
      onClick={(e) => e.stopPropagation()}
      className="w-11 h-7 px-1 border border-border bg-background text-foreground rounded-lg text-xs font-semibold text-center focus:outline-none focus:border-primary transition-colors disabled:opacity-50 shrink-0"
    />
  )
}

export function ItemRow({
  item, index, totalCount, onUpdate, onDelete, onUploadPdf, onRemovePdf, onUploadGuidelineVideo, onRemoveGuidelineVideo,
  onPreviewGuidelineVideo, onPreviewPdf, pdfLoading,
  readOnly, cohortId,
  draggable, isDragging, onDragStartRow, onDropRow, onDragEndRow,
  onMoveToPosition, reorderBusy,
}: {
  item: LmsProgramItem
  index?: number
  totalCount?: number
  onUpdate: (itemId: string, data: LmsProgramItemInput) => Promise<unknown>
  onDelete: (itemId: string) => Promise<unknown>
  // Optional — the mission-run-only list (ProgramMissionsPanel) never
  // renders a `pdf`/video-guideline item, so it has nothing to wire these to.
  onUploadPdf?: (itemId: string, file: File) => Promise<unknown>
  onRemovePdf?: (itemId: string) => Promise<unknown>
  onUploadGuidelineVideo?: (itemId: string, file: File, opts?: { onProgress?: (pct: number) => void; onPhase?: (phase: VideoUploadPhase) => void; signal?: AbortSignal }) => Promise<unknown>
  onRemoveGuidelineVideo?: (itemId: string) => Promise<unknown>
  onPreviewGuidelineVideo?: () => void
  onPreviewPdf?: () => void
  pdfLoading?: boolean
  readOnly: boolean
  cohortId?: string
  draggable?: boolean
  isDragging?: boolean
  onDragStartRow?: () => void
  onDropRow?: () => void
  onDragEndRow?: () => void
  onMoveToPosition?: (pos: number) => void
  reorderBusy?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const pdfInputRef = useRef<HTMLInputElement>(null)
  const [videoBusy, setVideoBusy] = useState(false)
  const [videoProgress, setVideoProgress] = useState(0)
  const [videoError, setVideoError] = useState<string | null>(null)
  const videoAbortRef = useRef<AbortController | null>(null)
  const videoInputRef = useRef<HTMLInputElement>(null)
  const meta = ITEM_TYPE_META[item.item_type]
  const Icon = meta.icon
  // A `pdf`-type item's own upload IS its guideline even when
  // guideline_kind isn't separately set — see services/lms/program.py's
  // note on this reuse (one file, one upload control either way).
  const showsPdfUpload = item.item_type === "pdf" || item.guideline_kind === "pdf"
  const showsVideoUpload = item.guideline_kind === "video"

  return (
    <>
    {editing && (
      <ItemForm
        itemType={item.item_type}
        initial={item}
        cohortId={cohortId}
        onCancel={() => setEditing(false)}
        onSave={async (data) => { await onUpdate(item.id, data); setEditing(false) }}
      />
    )}
    <div
      draggable={draggable}
      onDragStart={draggable ? () => onDragStartRow?.() : undefined}
      onDragOver={draggable ? (e) => e.preventDefault() : undefined}
      onDrop={draggable ? (e) => { e.preventDefault(); onDropRow?.() } : undefined}
      onDragEnd={draggable ? () => onDragEndRow?.() : undefined}
      className={`flex flex-col sm:flex-row sm:items-center gap-3 p-3 bg-card border rounded-xl transition-colors ${
        isDragging ? "opacity-40 border-primary" : "border-border"
      } ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <GripVertical size={14} className="text-muted-foreground shrink-0 hidden sm:block" />
        {onMoveToPosition && totalCount && totalCount > 1 ? (
          <OrderNumberInput
            value={index ?? item.position}
            totalCount={totalCount}
            disabled={reorderBusy}
            onCommit={onMoveToPosition}
          />
        ) : (
          <span className="text-xs font-semibold text-muted-foreground w-5 text-center shrink-0">{index ?? item.position}</span>
        )}
        <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0 text-primary">
          <Icon size={13} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-medium truncate">{item.title}</span>
            {item.scope === "team" && <span className="text-[10px] font-semibold uppercase text-primary border border-primary/30 bg-primary/5 rounded px-1.5 py-0.5">team</span>}
            {item.optional && <span className="text-[10px] font-semibold uppercase text-muted-foreground border border-border rounded px-1.5 py-0.5">optional</span>}
            {item.requires_confirmation && <span className="text-[10px] font-semibold uppercase text-primary border border-primary/30 rounded px-1.5 py-0.5">needs confirmation</span>}
            {item.gated && <span className="text-[10px] font-semibold uppercase text-primary border border-primary/30 bg-primary/5 rounded px-1.5 py-0.5">gated</span>}
            {item.mission_step_key && (
              <span className="text-[10px] font-semibold uppercase text-muted-foreground border border-border rounded px-1.5 py-0.5">
                {stepLabelForAnyKind(item.mission_step_key, item.mission_kind)}
              </span>
            )}
            {item.guideline_kind && (
              <span className="text-[10px] font-semibold uppercase text-muted-foreground border border-border rounded px-1.5 py-0.5">guideline: {item.guideline_kind}</span>
            )}
            {item.item_type === "pdf" && !item.has_pdf && (
              <span className="text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-500 border border-amber-500/30 rounded px-1.5 py-0.5">no PDF uploaded</span>
            )}
            {item.item_type === "quiz" && (
              item.cohort_quiz_question_count ? (
                <span className="text-[10px] font-semibold uppercase text-muted-foreground border border-border rounded px-1.5 py-0.5">
                  {item.cohort_quiz_question_count} question{item.cohort_quiz_question_count === 1 ? "" : "s"}
                </span>
              ) : (
                <span className="text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-500 border border-amber-500/30 rounded px-1.5 py-0.5">no questions</span>
              )
            )}
          </div>
          <div className="text-xs text-muted-foreground">{meta.label}</div>
        </div>
      </div>
      {!readOnly && (
        <div className="flex items-center gap-2 flex-wrap pl-8 sm:pl-0 sm:shrink-0">
          {showsPdfUpload && (
            <>
              <input
                ref={pdfInputRef} type="file" accept="application/pdf" className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ""
                  if (!file) return
                  setPdfBusy(true)
                  try { await onUploadPdf?.(item.id, file) } finally { setPdfBusy(false) }
                }}
              />
              {item.has_pdf && (
                <button
                  type="button"
                  onClick={() => onPreviewPdf?.()}
                  disabled={pdfBusy || pdfLoading}
                  className="text-xs font-medium text-primary hover:underline transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
                >
                  {pdfLoading ? "Loading PDF…" : "View PDF"}
                </button>
              )}
              <button
                onClick={() => pdfInputRef.current?.click()}
                disabled={pdfBusy || pdfLoading}
                className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
              >
                {pdfBusy ? "Uploading…" : item.has_pdf ? "Replace PDF" : "Upload PDF"}
              </button>
              {item.has_pdf && (
                <button
                  onClick={async () => { setPdfBusy(true); try { await onRemovePdf?.(item.id) } finally { setPdfBusy(false) } }}
                  disabled={pdfBusy || pdfLoading}
                  className="text-xs font-medium text-muted-foreground hover:text-red-600 transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
                >
                  Remove PDF
                </button>
              )}
            </>
          )}
          {showsVideoUpload && (
            <>
              <input
                ref={videoInputRef} type="file" accept="video/*" className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ""
                  if (!file) return
                  const controller = new AbortController()
                  videoAbortRef.current = controller
                  setVideoBusy(true)
                  setVideoProgress(0)
                  setVideoError(null)
                  try {
                    await onUploadGuidelineVideo?.(item.id, file, {
                      onProgress: setVideoProgress,
                      signal: controller.signal,
                    })
                  } catch (err) {
                    if (!isDirectUploadCanceled(err)) {
                      setVideoError(getUploadErrorMessage(err, "Video upload failed"))
                    }
                  } finally {
                    videoAbortRef.current = null
                    setVideoBusy(false)
                  }
                }}
              />
              {videoBusy ? (
                <div className="inline-flex items-center gap-2">
                  <span className="text-xs font-medium text-primary tabular-nums">
                    Uploading {videoProgress}%
                  </span>
                  <button
                    type="button"
                    onClick={() => videoAbortRef.current?.abort()}
                    className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => videoInputRef.current?.click()}
                  disabled={videoBusy}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
                >
                  {item.guideline_video_uploaded ? "Replace video" : "Upload video"}
                </button>
              )}
              {videoError && (
                <span className="text-xs text-red-500">{videoError}</span>
              )}
              {item.guideline_video_uploaded && (
                <>
                  <button
                    type="button"
                    onClick={() => onPreviewGuidelineVideo?.()}
                    className="text-xs font-medium text-primary hover:underline transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    Watch video
                  </button>
                  <button
                    onClick={async () => { setVideoBusy(true); try { await onRemoveGuidelineVideo?.(item.id) } finally { setVideoBusy(false) } }}
                    disabled={videoBusy}
                    className="text-xs font-medium text-muted-foreground hover:text-red-600 transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
                  >
                    Remove video
                  </button>
                </>
              )}
            </>
          )}
          <button onClick={() => setEditing(true)} className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0 whitespace-nowrap">
            Edit
          </button>
          <button
            onClick={() => onDelete(item.id)}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors shrink-0 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {readOnly && (showsPdfUpload || showsVideoUpload) && (
        <div className="flex items-center gap-2 flex-wrap pl-8 sm:pl-0 sm:shrink-0">
          {showsPdfUpload && item.has_pdf && (
            <button
              type="button"
              onClick={() => onPreviewPdf?.()}
              disabled={pdfLoading}
              className="text-xs font-medium text-primary hover:underline transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
            >
              {pdfLoading ? "Loading PDF…" : "View PDF"}
            </button>
          )}
          {showsVideoUpload && item.guideline_video_uploaded && (
            <button
              type="button"
              onClick={() => onPreviewGuidelineVideo?.()}
              className="text-xs font-medium text-primary hover:underline transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              Watch video
            </button>
          )}
        </div>
      )}
    </div>
    </>
  )
}

function ModalSwitch({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-[13px] font-medium text-foreground">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative w-9 h-5 rounded-[10px] border transition-colors cursor-pointer shrink-0 ${
          checked ? "bg-affair border-affair" : "bg-background border-border"
        }`}
      >
        <span
          className={`block w-3.5 h-3.5 rounded-[7px] transition-transform ${
            checked ? "translate-x-[18px] bg-white" : "translate-x-[2px] bg-muted-foreground"
          }`}
        />
      </button>
    </div>
  )
}

export function ItemForm({
  itemType, initial, initialScope, cohortId, onCancel, onSave,
}: {
  itemType: LmsProgramItemType
  initial?: LmsProgramItem
  // Only meaningful for a brand-new "submission" item (which button on the
  // "Add a step" row was clicked) — ignored once `initial` is set, since an
  // existing item's scope is locked and always comes from `initial.scope`.
  initialScope?: "individual" | "team"
  // Present only when authoring on one concrete cohort's checklist —
  // powers the "prefill from an existing session" picker for a `session`
  // item. See ChecklistItemsEditor's own comment on why a program
  // template never passes this.
  cohortId?: string
  onCancel: () => void
  onSave: (data: LmsProgramItemInput) => Promise<void>
}) {
  const [title, setTitle] = useState(initial?.title ?? "")
  const [description, setDescription] = useState(initial?.description ?? "")
  const [optional, setOptional] = useState(initial?.optional ?? false)
  const [requiresConfirmation, setRequiresConfirmation] = useState(initial?.requires_confirmation ?? false)
  const [teamScoped, setTeamScoped] = useState(initial ? initial.scope === "team" : initialScope === "team")
  // Submission and mission_run scope are both locked at creation
  // (server-side too — see guard_locked_submission_scope) so they never
  // show as an editable checkbox, only as a fixed label — the choice is
  // made one step up, via a separate Individual/Team button pair on the
  // "Add a step" picker (and the Missions tab's "Add mission run"
  // button), before ItemForm ever renders. Same reasoning as submission:
  // once created, scope can't be changed without orphaning/
  // misattributing whatever's already tracked against the item.
  const submissionScopeLocked = itemType === "submission"
  const missionRunScopeLocked = itemType === "mission_run"
  // A checkpoint is a pure team gate (title/description only) — always
  // team-scoped, never optional, no confirmation, no linked content.
  const isCheckpoint = itemType === "checkpoint"
  // Mission summary (2026-12) — a team's own presentation label + short
  // judge-facing brief. Always team-scoped (no individual variant), but
  // otherwise a normal gated step: it can be optional, confirmation-gated
  // and borrowed into a checkpoint section like any other deliverable.
  const isMissionSummary = itemType === "mission_summary"
  const isKitHandover = itemType === "kit_handover"
  const [courseId, setCourseId] = useState(initial?.course_id ?? "")
  const [missionId, setMissionId] = useState(initial?.mission_id ?? "")
  const [variantId, setVariantId] = useState(initial?.variant_id ?? "")
  const [externalUrl, setExternalUrl] = useState(initial?.external_url ?? "")
  const [submissionPrompt, setSubmissionPrompt] = useState(initial?.submission_prompt ?? "")
  // The plain (non-multi) submission's own type (2026-09-16) — ignored once
  // submissionMultiLink is on, where each field picks its own type instead.
  const [submissionFieldType, setSubmissionFieldType] = useState<"text" | "link">(
    initial?.submission_field_type ?? "link",
  )
  const [submissionFormat, setSubmissionFormat] = useState<"single" | "multi_field" | "tabular">(
    initial?.submission_table_config ? "tabular" : initial?.submission_multi_link ? "multi_field" : "single"
  )
  const [tagLabel, setTagLabel] = useState(initial?.submission_table_config?.tag_label ?? "Tag")
  const [presetTagsText, setPresetTagsText] = useState(
    initial?.submission_table_config?.tags?.join(", ") ?? ""
  )
  const [allowCustomTags, setAllowCustomTags] = useState(initial?.submission_table_config?.allow_custom_tags ?? true)
  const [tableColumns, setTableColumns] = useState<(LmsTableColumn & { options_text?: string })[]>(
    initial?.submission_table_config?.columns?.length
      ? initial.submission_table_config.columns.map((c) => ({
          ...c,
          options_text: c.options?.join(", ") ?? "",
        }))
      : [
          { key: "url", label: "Link", type: "link", required: false, options_text: "" },
        ]
  )
  // Ops's own fixed label set for a multi-link submission (2026-09-14) —
  // one row per label, each with its own required checkbox. Empty means
  // "leave it free-text" (students type their own labels), same as
  // before this existed.
  const [linkLabels, setLinkLabels] = useState<LmsProgramItemLinkLabel[]>(
    initial?.submission_link_labels ?? [],
  )
  const [deadlineAt, setDeadlineAt] = useState(toDatetimeLocalValue(initial?.deadline_at))
  const [sessionDate, setSessionDate] = useState(initial?.session_date ?? "")
  const [sessionStartsAt, setSessionStartsAt] = useState(initial?.session_starts_at?.slice(0, 5) ?? "")
  const [sessionLocation, setSessionLocation] = useState(initial?.session_location ?? "")
  const [sessionMeetingUrl, setSessionMeetingUrl] = useState(initial?.session_meeting_url ?? "")
  const [prefillSessionId, setPrefillSessionId] = useState("")
  // ── Roadmap board (2026-09) ──────────────────────────────────────────
  const [missionStepKey, setMissionStepKey] = useState(initial?.mission_step_key ?? "")
  const [gated, setGated] = useState(initial?.gated ?? false)
  const [guidelineKind, setGuidelineKind] = useState<"" | "pdf" | "link" | "video">(initial?.guideline_kind ?? "")
  const [guidelineUrl, setGuidelineUrl] = useState(initial?.guideline_url ?? "")
  // A `video` guideline supports the same two paths a course lesson video
  // does — self-host (upload, transcoded to HLS) or a plain embeddable
  // link (YouTube, Vimeo, anything else with a public embed URL) — but
  // used to only ever surface the link field here, with a label
  // ("Video (YouTube/Vimeo)") that read as embed-only even though the
  // "Upload video" button on the item's own row (after saving) always
  // worked too. This toggle makes both paths visible up front instead of
  // one being a hidden feature. Defaults to whichever this item already
  // has: an existing embed URL means "embed", anything else (including a
  // brand-new item) means "upload".
  const [videoMode, setVideoMode] = useState<"upload" | "embed">(
    initial?.guideline_kind === "video" && initial?.guideline_url ? "embed" : "upload",
  )
  const [cohortQuizTemplateId, setCohortQuizTemplateId] = useState(initial?.cohort_quiz_template_id ?? "")
  const [quizCreatorOpen, setQuizCreatorOpen] = useState(false)
  const [arcadeGameId, setArcadeGameId] = useState(initial?.arcade_game_id ?? "")
  const [arcadeGameMode, setArcadeGameMode] = useState<"explorer" | "engineer" | "either">(
    (initial?.arcade_game_mode as "explorer" | "engineer" | "either") ?? "explorer"
  )
  const [bookId, setBookId] = useState(initial?.book_id ?? "")
  const [bookEditionId, setBookEditionId] = useState(initial?.book_edition_id ?? "")
  const [bookChapters, setBookChapters] = useState<string[]>(
    initial?.book_chapters?.length
      ? initial.book_chapters
      : initial?.book_chapter
        ? [initial.book_chapter]
        : [],
  )
  const [bookScopeMode, setBookScopeMode] = useState<"full" | "edition" | "chapters">(
    initial?.book_edition_id
      ? "edition"
      : (initial?.book_chapters?.length || initial?.book_chapter)
        ? "chapters"
        : "full",
  )
  const [newEditionTitle, setNewEditionTitle] = useState("")
  const [savingEdition, setSavingEdition] = useState(false)
  const queryClient = useQueryClient()
  const [bookProfile, setBookProfile] = useState(initial?.book_profile ?? "all")
  const [bookMinCompletionPct, setBookMinCompletionPct] = useState(
    initial?.book_min_completion_pct != null ? String(initial.book_min_completion_pct) : "100",
  )
  const [maxTeamSize, setMaxTeamSize] = useState(initial?.max_team_size != null ? String(initial.max_team_size) : "")
  // mission_summary only — the hard word cap for the team's brief. Blank
  // means "use the server default" (100); the server bounds it to 10..1000.
  const [missionSummaryMaxWords, setMissionSummaryMaxWords] = useState(
    initial?.mission_summary_max_words != null ? String(initial.mission_summary_max_words) : "",
  )
  const [kitTemplateId, setKitTemplateId] = useState(initial?.kit_template_id ?? "")
  const [kitAllowDatasheets, setKitAllowDatasheets] = useState(initial?.kit_allow_datasheets ?? true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const { data: courses = [] } = useQuery({
    queryKey: ["lms-admin-courses", "picker"],
    queryFn: () => listCoursesApi({ for_picker: true }),
    enabled: itemType === "course",
  })
  const { data: kitTemplates = [] } = useQuery({
    queryKey: ["lms-admin-kit-templates"],
    queryFn: listLmsKitTemplatesApi,
    enabled: itemType === "kit_handover",
  })
  const { data: missions = [] } = useQuery({ queryKey: ["missions-admin-full"], queryFn: listMissionsAdminFullApi, enabled: itemType === "mission_run" })
  const { data: arcadeGames = [] } = useQuery({
    queryKey: ["arcade-games"],
    queryFn: fetchArcadeGamesApi,
    enabled: itemType === "arcade_game",
  })
  const { data: books = [] } = useQuery({
    queryKey: ["lms-admin-books"],
    queryFn: adminListBooksApi,
    enabled: itemType === "book",
    refetchOnMount: "always",
  })
  const selectedBook = books.find((b) => b.id === bookId)
  const { data: quizTemplates = [] } = useQuery({
    queryKey: ["cohort-quiz-templates"], queryFn: listCohortQuizTemplatesApi, enabled: itemType === "quiz",
  })
  const selectedMission = missions.find((m) => m.id === missionId)
  const { data: cohortSessions = [] } = useQuery({
    queryKey: ["cohort-sessions-for-prefill", cohortId],
    queryFn: () => getSessionsApi(cohortId as string),
    enabled: itemType === "session" && !!cohortId,
  })

  const applySessionPrefill = (sessionId: string) => {
    setPrefillSessionId(sessionId)
    const session = cohortSessions.find((s) => s.id === sessionId)
    if (!session) return
    if (!title.trim() && session.title) setTitle(session.title)
    setSessionDate(session.meeting_date)
    setSessionStartsAt(session.starts_at?.slice(0, 5) ?? "")
    setSessionLocation(session.effective_location_name ?? "")
  }

  const resolvedMissionKind = selectedMission
    ? selectedMission.kind
    : initial?.mission_id === missionId
      ? initial?.mission_kind ?? null
      : null
  const isMultiStepMission = itemType === "mission_run" && !!resolvedMissionKind && MULTI_STEP_MISSION_KINDS.has(resolvedMissionKind)
  const kindStepOptions = stepOptionsForMissionKind(resolvedMissionKind)

  const { data: stepSelection } = useQuery({
    queryKey: ["instructor-step-selection", cohortId, missionId],
    queryFn: () => instructorStepSelectionApi(cohortId as string, missionId),
    enabled: isMultiStepMission && !!cohortId && !!missionId,
  })
  const phaseOptions = (() => {
    if (!stepSelection) return kindStepOptions
    const included = new Set(stepSelection.steps.filter((s) => s.included).map((s) => s.step_key))
    const filtered = kindStepOptions.filter((s) =>
      s.value === "setup" || s.value === "report" || included.has(s.value),
    )
    if (missionStepKey && !filtered.some((s) => s.value === missionStepKey)) {
      const existing = kindStepOptions.find((s) => s.value === missionStepKey)
      if (existing) return [...filtered, existing]
    }
    return filtered
  })()

  const save = async () => {
    setError("")
    if (!title.trim()) { setError("Title is required"); return }
    if (itemType === "course" && !courseId) { setError("Pick a course"); return }
    if (itemType === "mission_run" && !missionId) { setError("Pick a mission"); return }
    if (itemType === "external_link" && !externalUrl.trim()) { setError("A link is required"); return }
    if (itemType === "submission" && !externalUrl.trim() && !submissionPrompt.trim() && submissionFormat !== "tabular") { setError("Add a link or a submission prompt"); return }
    if (itemType === "submission" && submissionFormat === "multi_field" && linkLabels.some((l) => !l.label.trim())) {
      setError("Every label needs text — remove any blank rows"); return
    }
    if (itemType === "submission" && submissionFormat === "multi_field") {
      const trimmedLabels = linkLabels.map((l) => l.label.trim().toLowerCase())
      if (new Set(trimmedLabels).size !== trimmedLabels.length) { setError("Labels must be unique"); return }
    }
    if (itemType === "quiz" && !cohortQuizTemplateId) { setError("Pick a quiz template"); return }
    if (itemType === "arcade_game" && !arcadeGameId) { setError("Pick an arcade game"); return }
    if (itemType === "book" && !bookId) { setError("Pick a book"); return }
    if (itemType === "book" && bookScopeMode === "edition" && !bookEditionId) {
      setError("Pick a book edition"); return
    }
    if (itemType === "book" && bookScopeMode === "chapters" && bookChapters.length === 0) {
      setError("Select at least one chapter"); return
    }
    const parsedBookPct = bookMinCompletionPct.trim() ? Number(bookMinCompletionPct.trim()) : 100
    if (itemType === "book" && (!Number.isInteger(parsedBookPct) || parsedBookPct < 1 || parsedBookPct > 100)) {
      setError("Completion % must be between 1 and 100")
      return
    }
    if (guidelineKind === "link" && !guidelineUrl.trim()) { setError("A link guideline needs a URL"); return }
    if (guidelineKind === "video" && videoMode === "embed" && !guidelineUrl.trim()) {
      setError("Add an embed link, or switch to Upload"); return
    }
    if (itemType === "team_setup" && maxTeamSize.trim()) {
      const n = Number(maxTeamSize.trim());
      if (!Number.isInteger(n) || n < 2) { setError("Max members must be at least 2 or blank for unlimited"); return }
    }
    if (isMissionSummary && missionSummaryMaxWords.trim()) {
      const n = Number(missionSummaryMaxWords.trim());
      if (!Number.isInteger(n) || n < 10 || n > 1000) {
        setError("Word limit must be between 10 and 1000, or blank for the default of 100"); return
      }
    }

    setSaving(true)
    try {
      await onSave({
        item_type: itemType,
        title: title.trim(),
        description: description.trim() || null,
        optional: isCheckpoint ? false : optional,
        requires_confirmation: isCheckpoint ? false : requiresConfirmation,
        scope: itemType === "team_setup" || isCheckpoint || isMissionSummary || (TEAM_SCOPABLE_TYPES.has(itemType) && teamScoped) ? "team" : "individual",
        course_id: itemType === "course" ? courseId : null,
        mission_id: itemType === "mission_run" ? missionId : null,
        variant_id: itemType === "mission_run" ? (variantId || null) : null,
        arcade_game_id: itemType === "arcade_game" ? (arcadeGameId || null) : null,
        arcade_game_mode: itemType === "arcade_game" ? arcadeGameMode : null,
        book_id: itemType === "book" ? (bookId || null) : null,
        book_edition_id: itemType === "book" && bookScopeMode === "edition" ? (bookEditionId || null) : null,
        book_profile: itemType === "book" && bookScopeMode === "full" ? (bookProfile || "all") : null,
        book_chapter:
          itemType === "book" && bookScopeMode === "chapters" && bookChapters.length === 1
            ? bookChapters[0]
            : null,
        book_chapters: itemType === "book" && bookScopeMode === "chapters" ? bookChapters : null,
        book_min_completion_pct: itemType === "book" ? parsedBookPct : null,
        external_url: (itemType === "external_link" || itemType === "submission") ? (externalUrl.trim() || null) : null,
        submission_prompt: itemType === "submission" ? (submissionPrompt.trim() || null) : null,
        submission_field_type: itemType === "submission" ? submissionFieldType : "link",
        submission_multi_link: itemType === "submission" ? (submissionFormat === "multi_field" || submissionFormat === "tabular") : false,
        submission_link_labels: itemType === "submission" && submissionFormat === "multi_field" && linkLabels.length > 0
          ? linkLabels.map((l) => ({ label: l.label.trim(), required: l.required, field_type: l.field_type }))
          : null,
        submission_table_config: itemType === "submission" && submissionFormat === "tabular"
          ? {
              tag_label: tagLabel.trim() || "Tag",
              tags: presetTagsText.split(",").map((t) => t.trim()).filter(Boolean),
              allow_custom_tags: allowCustomTags,
              columns: tableColumns.map((c) => ({
                key: c.key?.trim() || c.label.toLowerCase().replace(/[^a-z0-9]/g, "_") || "field",
                label: c.label.trim() || "Field",
                type: c.type,
                options: c.type === "select"
                  ? (c.options_text !== undefined ? c.options_text : (c.options?.join(", ") ?? ""))
                      .split(",")
                      .map((o) => o.trim())
                      .filter(Boolean)
                  : null,
                required: Boolean(c.required),
              })),
            }
          : null,
        deadline_at: itemType !== "session" && deadlineAt
          ? new Date(deadlineAt).toISOString() : null,
        session_date: itemType === "session" ? (sessionDate || null) : null,
        session_starts_at: itemType === "session" ? (sessionStartsAt || null) : null,
        session_location: itemType === "session" ? (sessionLocation.trim() || null) : null,
        session_meeting_url: itemType === "session" ? (sessionMeetingUrl.trim() || null) : null,
        cohort_quiz_template_id: itemType === "quiz" ? cohortQuizTemplateId : null,
        mission_step_key: isMultiStepMission && missionStepKey ? missionStepKey : null,
        gated: (isCheckpoint || itemType === "team_setup") ? false : gated,
        guideline_kind: isCheckpoint ? null : guidelineKind || null,
        guideline_url: isCheckpoint ? null : guidelineKind === "link" ? (guidelineUrl.trim() || null)
          : guidelineKind === "video" && videoMode === "embed" ? (guidelineUrl.trim() || null)
          : null,
        checkpoint_label: null,
        max_team_size: itemType === "team_setup" && maxTeamSize.trim() ? Number(maxTeamSize.trim()) : null,
        mission_summary_max_words:
          isMissionSummary && missionSummaryMaxWords.trim() ? Number(missionSummaryMaxWords.trim()) : null,
        kit_template_id: isKitHandover && kitTemplateId ? kitTemplateId : null,
        kit_allow_datasheets: isKitHandover ? kitAllowDatasheets : true,
      })
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
      setError(typeof detail === "string" ? detail : "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !quizCreatorOpen) onCancel()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onCancel, quizCreatorOpen])

  const inputCls = "w-full h-[38px] px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary transition-colors"
  const labelCls = "block text-xs font-semibold text-muted-foreground mb-1.5"
  const StepIcon = ITEM_TYPE_META[itemType].icon
  const modalTitle = submissionScopeLocked
    ? (teamScoped ? "Team Submission" : "Individual Submission")
    : missionRunScopeLocked
    ? (teamScoped ? "Team Mission Run" : "Individual Mission Run")
    : ITEM_TYPE_META[itemType].label
  const canEditScope =
    TEAM_SCOPABLE_TYPES.has(itemType) &&
    !submissionScopeLocked &&
    !missionRunScopeLocked &&
    !initial
  const fixedTeamScope = ALWAYS_TEAM_TYPES.has(itemType) || teamScoped

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/50"
          onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel() }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={modalTitle}
            className={`w-full ${isCheckpoint ? "max-w-xl" : "max-w-3xl"} max-h-[90vh] rounded-[10px] border border-border bg-card overflow-hidden flex flex-col`}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <StepIcon size={16} className="text-primary shrink-0" />
                <span className="text-[15px] font-bold text-foreground">{modalTitle}</span>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close"
                className="p-1.5 rounded-[10px] text-muted-foreground hover:text-foreground hover:bg-background transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Two-column body */}
            <div className="overflow-y-auto p-5 flex-1">
              <div className={isCheckpoint ? "flex flex-col gap-4" : "grid grid-cols-1 md:grid-cols-[1.45fr_1fr] gap-5"}>
                {/* Left column: Content */}
                <div className="flex flex-col gap-4 min-w-0">
                  <div>
                    <label className={labelCls}>Title *</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={ITEM_TYPE_META[itemType].label}
                      className={inputCls}
                      maxLength={255}
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Description</label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Student instructions"
                      rows={3}
                      className="w-full min-h-[76px] px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary transition-colors resize-y"
                    />
                  </div>

      {itemType === "course" && (
        <SearchableSelect
          value={courseId}
          onChange={setCourseId}
          placeholder="Select a course..."
          searchPlaceholder="Search course..."
          className="w-full"
          options={[
            { value: "", label: "Select a course..." },
            ...courses.map((c) => ({ value: c.id, label: c.title })),
          ]}
        />
      )}

      {itemType === "arcade_game" && (
        <>
          <SearchableSelect
            value={arcadeGameId}
            onChange={(val) => {
              setArcadeGameId(val)
              if (!title.trim() && val) {
                const g = arcadeGames.find((x) => x.id === val)
                if (g) setTitle(g.title)
              }
            }}
            placeholder="Select an arcade game..."
            searchPlaceholder="Search arcade game or module..."
            className="w-full"
            options={[
              { value: "", label: "Select an arcade game..." },
              ...[...arcadeGames]
                .sort((a, b) => parseFloat(a.module_no) - parseFloat(b.module_no) || a.title.localeCompare(b.title))
                .map((g) => ({
                  value: g.id,
                  label: g.title,
                  sublabel: `${g.kind}${g.is_3d ? " (3D)" : ""} — Module ${g.module_no}`,
                })),
            ]}
          />
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground">Difficulty / Track</label>
            <SearchableSelect
              value={arcadeGameMode}
              onChange={(val) => setArcadeGameMode(val as "explorer" | "engineer" | "either")}
              className="w-full"
              options={[
                { value: "explorer", label: "Explorer (Middle school)" },
                { value: "engineer", label: "Engineer (University / Pro)" },
                { value: "either", label: "Either mode" },
              ]}
            />
          </div>
        </>
      )}

      {itemType === "book" && (
        <div className="flex flex-col gap-2.5">
          <SearchableSelect
            value={bookId}
            onChange={(id) => {
              setBookId(id)
              const chosen = books.find((b) => b.id === id)
              if (chosen) {
                if (!title.trim()) setTitle(chosen.title)
                setBookProfile(chosen.default_profile || "all")
                setBookEditionId("")
                setBookChapters([])
              }
            }}
            placeholder="Select a book..."
            searchPlaceholder="Search book..."
            className="w-full"
            options={[
              { value: "", label: "Select a book..." },
              ...books.map((b) => ({
                value: b.id,
                label: b.is_published ? b.title : `${b.title} (Draft)`,
              })),
            ]}
          />

          {selectedBook && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "full", label: "Full Book" },
                    { id: "edition", label: `Saved Edition (${selectedBook.editions?.length ?? 0})` },
                    { id: "chapters", label: "Select Chapters" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setBookScopeMode(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      bookScopeMode === m.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {bookScopeMode === "edition" && (
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Book Edition</label>
                  <SearchableSelect
                    value={bookEditionId}
                    onChange={(nextId) => {
                      setBookEditionId(nextId)
                      const ed = (selectedBook.editions ?? []).find((x) => x.id === nextId)
                      if (ed && !initial) setTitle(`${selectedBook.title} — ${ed.title}`)
                    }}
                    placeholder="Choose an edition..."
                    searchPlaceholder="Search edition..."
                    className="w-full"
                    options={[
                      { value: "", label: "Choose an edition..." },
                      ...(selectedBook.editions ?? []).map((ed) => ({
                        value: ed.id,
                        label: ed.title,
                        sublabel: `${ed.chapter_keys.length} ch${ed.organization_id ? "" : " (SpacePoint)"}`,
                      })),
                    ]}
                  />
                </div>
              )}

              {bookScopeMode === "chapters" && (
                <div className="flex flex-col gap-2 p-2.5 rounded-lg border border-border bg-muted/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Included chapters ({bookChapters.length} / {selectedBook.outline.length})
                    </span>
                    <div className="flex gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setBookChapters(selectedBook.outline.map((c) => c.key))}
                        className="text-primary hover:underline cursor-pointer"
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => setBookChapters([])}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {selectedBook.outline.map((ch) => {
                      const checked = bookChapters.includes(ch.key)
                      return (
                        <label
                          key={ch.key}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                            checked
                              ? "border-primary/40 bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setBookChapters((prev) =>
                                prev.includes(ch.key)
                                  ? prev.filter((k) => k !== ch.key)
                                  : [...prev, ch.key],
                              )
                            }
                            className="h-3.5 w-3.5 rounded text-primary"
                          />
                          <span className="truncate">
                            {ch.code ? `${ch.code} · ` : ""}{ch.title_en}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                  {bookChapters.length > 0 && (
                    <div className="flex items-center gap-2 pt-1 border-t border-border/60">
                      <input
                        type="text"
                        value={newEditionTitle}
                        onChange={(e) => setNewEditionTitle(e.target.value)}
                        placeholder="Save selection as reusable edition name…"
                        className={`${inputCls} h-8 text-xs flex-1`}
                      />
                      <button
                        type="button"
                        disabled={savingEdition || !newEditionTitle.trim()}
                        onClick={async () => {
                          if (!selectedBook || !newEditionTitle.trim() || bookChapters.length === 0) return
                          setSavingEdition(true)
                          try {
                            const created = await adminCreateBookEditionApi(selectedBook.id, {
                              title: newEditionTitle.trim(),
                              chapter_keys: bookChapters,
                            })
                            setNewEditionTitle("")
                            setBookEditionId(created.id)
                            setBookScopeMode("edition")
                            await queryClient.invalidateQueries({ queryKey: ["lms-admin-books"] })
                          } catch (err) {
                            setError(errorDetail(err, "Could not save edition"))
                          } finally {
                            setSavingEdition(false)
                          }
                        }}
                        className="h-8 px-2.5 rounded-lg border border-primary/40 bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {savingEdition ? "Saving…" : "Save Edition"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Min Completion %</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={bookMinCompletionPct}
                    onChange={(e) => setBookMinCompletionPct(e.target.value)}
                    className={inputCls}
                    placeholder="100"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {itemType === "mission_run" && (
        <>
          <SearchableSelect
            value={missionId}
            onChange={(val) => { setMissionId(val); setVariantId(""); setMissionStepKey("") }}
            placeholder="Select a mission..."
            searchPlaceholder="Search mission..."
            className="w-full"
            options={[
              { value: "", label: "Select a mission..." },
              ...missions.map((m) => ({ value: m.id, label: m.title })),
            ]}
          />
          {selectedMission && selectedMission.variants.length > 0 && (
            <SearchableSelect
              value={variantId}
              onChange={setVariantId}
              searchPlaceholder="Search variant..."
              className="w-full"
              options={[
                { value: "", label: "Easiest variant (default)" },
                ...selectedMission.variants.map((v) => ({ value: v.id, label: v.label })),
              ]}
            />
          )}
          {isMultiStepMission && (
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Mission step</label>
              <SearchableSelect
                value={missionStepKey}
                onChange={setMissionStepKey}
                searchPlaceholder="Search mission step..."
                className="w-full"
                options={[
                  { value: "", label: "Whole mission" },
                  ...phaseOptions.map((s) => ({ value: s.value, label: s.label })),
                ]}
              />
            </div>
          )}
        </>
      )}

      {itemType === "external_link" && (
        <input value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} placeholder="https://…" className={inputCls} />
      )}

      {itemType === "pdf" && !initial && (
        <p className="text-xs text-muted-foreground">Upload the PDF after saving this step — see the "Upload PDF" button on its row.</p>
      )}

      {itemType === "session" && (
        <>
          {!!cohortId && cohortSessions.length > 0 && (
            <SearchableSelect
              value={prefillSessionId}
              onChange={applySessionPrefill}
              placeholder="Prefill from an existing session..."
              searchPlaceholder="Search session..."
              className="w-full"
              options={[
                { value: "", label: "Prefill from an existing session..." },
                ...cohortSessions.map((s) => ({
                  value: s.id,
                  label: s.title || "Untitled session",
                  sublabel: s.meeting_date,
                })),
              ]}
            />
          )}
          <div className="flex gap-2.5">
            <input
              type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)}
              className={inputCls}
            />
            <input
              type="time" value={sessionStartsAt} onChange={(e) => setSessionStartsAt(e.target.value)}
              className={inputCls}
            />
          </div>
          <input
            value={sessionLocation} onChange={(e) => setSessionLocation(e.target.value)}
            placeholder="Location" className={inputCls}
          />
          <input
            value={sessionMeetingUrl} onChange={(e) => setSessionMeetingUrl(e.target.value)}
            placeholder="Meeting link (optional) — https://…" className={inputCls}
          />
        </>
      )}

      {itemType === "submission" && (
        <>
          <input value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} placeholder="Reference link (optional)" className={inputCls} />
          <textarea
            value={submissionPrompt} onChange={(e) => setSubmissionPrompt(e.target.value)} placeholder="What should the student submit back?"
            rows={2} className={`${inputCls} h-auto py-2 resize-none`}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-muted-foreground">Submission Format</label>
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setSubmissionFormat("single")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  submissionFormat === "single"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                Single field
              </button>
              <button
                type="button"
                onClick={() => setSubmissionFormat("multi_field")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  submissionFormat === "multi_field"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                Multiple fields
              </button>
              <button
                type="button"
                onClick={() => setSubmissionFormat("tabular")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  submissionFormat === "tabular"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                Tabular grid
              </button>
            </div>
          </div>

          {submissionFormat === "single" && (
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">The student submits</label>
              <SearchableSelect
                value={submissionFieldType}
                onChange={(val) => setSubmissionFieldType(val as "text" | "link")}
                size="sm"
                className="w-auto shrink-0 self-start"
                options={[
                  { value: "link", label: "A link" },
                  { value: "text", label: "A text answer" },
                ]}
              />
            </div>
          )}

          {submissionFormat === "multi_field" && (
            <div className="flex flex-col gap-1.5 pl-1 border-l-2 border-border/60 ml-1">
              <span className="text-[11px] text-muted-foreground">
                Set the fields yourself — each one a link or a text area — and tick "required" for any that must be
                filled in before the student can submit. Leave this empty to let students type their own link labels
                instead.
              </span>
              {linkLabels.map((l, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={l.label}
                    onChange={(e) => setLinkLabels((prev) => prev.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                    placeholder="e.g. Member 1 link"
                    className={`${inputCls} flex-1`}
                  />
                  <SearchableSelect
                    value={l.field_type}
                    onChange={(val) => setLinkLabels((prev) => prev.map((x, j) => j === i ? { ...x, field_type: val as "text" | "link" } : x))}
                    size="sm"
                    className="w-auto shrink-0 text-xs"
                    options={[
                      { value: "link", label: "Link" },
                      { value: "text", label: "Text" },
                    ]}
                  />
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none shrink-0">
                    <input
                      type="checkbox" checked={l.required}
                      onChange={(e) => setLinkLabels((prev) => prev.map((x, j) => j === i ? { ...x, required: e.target.checked } : x))}
                    />
                    required
                  </label>
                  <button
                    type="button"
                    onClick={() => setLinkLabels((prev) => prev.filter((_, j) => j !== i))}
                    aria-label="Remove field"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setLinkLabels((prev) => [...prev, { label: "", required: false, field_type: "link" }])}
                className="self-start flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <Plus size={14} /> Add a field
              </button>
            </div>
          )}

          {submissionFormat === "tabular" && (
            <div className="flex flex-col gap-3 p-3 rounded-xl border border-primary/20 bg-primary/5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Tabular Submission Grid
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-foreground">Tag Column Title</label>
                  <input
                    value={tagLabel}
                    onChange={(e) => setTagLabel(e.target.value)}
                    placeholder="e.g. Tag, Category, Type"
                    className={inputCls}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-foreground">Preset Tags (comma-separated, optional)</label>
                  <input
                    value={presetTagsText}
                    onChange={(e) => setPresetTagsText(e.target.value)}
                    placeholder="e.g. Option A, Option B"
                    className={inputCls}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowCustomTags}
                  onChange={(e) => setAllowCustomTags(e.target.checked)}
                />
                Allow students to type custom tags (in addition to preset tags)
              </label>

              <div className="flex flex-col gap-2 pt-2 border-t border-border/60">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground">Columns for each row</label>
                  <button
                    type="button"
                    onClick={() =>
                      setTableColumns((prev) => [
                        ...prev,
                        {
                          key: `col_${Date.now()}`,
                          label: "",
                          type: "text",
                          required: false,
                          options_text: "",
                        },
                      ])
                    }
                    className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Plus size={13} /> Add Column
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  {tableColumns.map((col, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row items-start sm:items-center gap-2 p-2 rounded-lg bg-card border border-border/80"
                    >
                      <input
                        value={col.label}
                        onChange={(e) =>
                          setTableColumns((prev) =>
                            prev.map((c, j) =>
                              j === idx
                                ? {
                                    ...c,
                                    label: e.target.value,
                                    key: c.key || e.target.value.toLowerCase().replace(/[^a-z0-9]/g, "_"),
                                  }
                                : c
                            )
                          )
                        }
                        placeholder="Column Name (e.g. Link, Score, Notes)"
                        className={`${inputCls} ${col.type === "select" ? "w-full sm:w-48 shrink-0" : "flex-1"}`}
                      />
                      <SearchableSelect
                        value={col.type}
                        onChange={(val) =>
                          setTableColumns((prev) =>
                            prev.map((c, j) =>
                              j === idx
                                ? { ...c, type: val as "link" | "text" | "select" }
                                : c
                            )
                          )
                        }
                        size="sm"
                        className="w-auto shrink-0 bg-background text-xs"
                        options={[
                          { value: "link", label: "Link" },
                          { value: "text", label: "Text / Number" },
                          { value: "select", label: "Dropdown (Select)" },
                        ]}
                      />

                      {col.type === "select" && (
                        <input
                          value={col.options_text !== undefined ? col.options_text : (col.options?.join(", ") ?? "")}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTableColumns((prev) =>
                              prev.map((c, j) =>
                                j === idx
                                  ? {
                                      ...c,
                                      options_text: val,
                                    }
                                  : c
                              )
                            );
                          }}
                          placeholder="Options: Option A, Option B"
                          className={`${inputCls} flex-1 min-w-[160px]`}
                        />
                      )}

                      <label className="flex items-center gap-1 text-xs text-muted-foreground cursor-pointer select-none shrink-0">
                        <input
                          type="checkbox"
                          checked={col.required}
                          onChange={(e) =>
                            setTableColumns((prev) =>
                              prev.map((c, j) => (j === idx ? { ...c, required: e.target.checked } : c))
                            )
                          }
                        />
                        Required
                      </label>

                      <button
                        type="button"
                        onClick={() => setTableColumns((prev) => prev.filter((_, j) => j !== idx))}
                        disabled={tableColumns.length <= 1}
                        className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors disabled:opacity-30"
                        title="Remove column"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {itemType === "team_setup" && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">
            Students form teams here: create a team and get a code, or join with a code. Switching teams asks to confirm, one team per cohort, empty teams auto-delete.
          </p>
          <label className="text-[11px] font-medium text-muted-foreground">Max members per team (optional, blank = unlimited)</label>
          <input
            type="number" min={2} value={maxTeamSize} onChange={(e) => setMaxTeamSize(e.target.value)}
            placeholder="Unlimited" className={inputCls}
          />
        </div>
      )}

      {isCheckpoint && (
        <p className="text-xs text-muted-foreground">
          A team gate on the roadmap: everything below it stays locked until the team locks it.
          Always shared with the whole team and always required — just give it a title.
        </p>
      )}

      {isMissionSummary && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">
            The team writes its own mission name and a short brief for judges. Any teammate can edit it
            until the team locks its final submission; judges see the team name, then the mission name,
            then this summary, before their scoring fields.
          </p>
          <label className="text-[11px] font-medium text-muted-foreground">Word limit (optional, blank = 100)</label>
          <input
            type="number" min={10} max={1000} value={missionSummaryMaxWords}
            onChange={(e) => setMissionSummaryMaxWords(e.target.value)}
            placeholder="100" className={inputCls}
          />
          <span className="text-[11px] text-muted-foreground">
            The server rejects a summary over this many words; the student drawer's live counter mirrors it exactly.
          </span>
        </div>
      )}

      {isKitHandover && (
        <div className="flex flex-col gap-3">
          <div>
            <label className={labelCls}>Kit Template</label>
            <SearchableSelect
              value={kitTemplateId}
              onChange={setKitTemplateId}
              searchPlaceholder="Search kit template..."
              className="w-full"
              options={[
                { value: "", label: "Any template (resolved from kit)" },
                ...kitTemplates.map((kt) => ({
                  value: kt.id,
                  label: kt.name,
                  sublabel: kt.code,
                })),
              ]}
            />
          </div>
          <ModalSwitch
            label="Allow item datasheets"
            checked={kitAllowDatasheets}
            onChange={setKitAllowDatasheets}
          />
        </div>
      )}

      {itemType === "quiz" && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <SearchableSelect
              value={cohortQuizTemplateId}
              onChange={setCohortQuizTemplateId}
              placeholder="Select a quiz template..."
              searchPlaceholder="Search quiz template..."
              className="flex-1 min-w-0"
              options={[
                { value: "", label: "Select a quiz template..." },
                ...quizTemplates
                  .filter((t) => t.is_active || t.id === cohortQuizTemplateId)
                  .map((t) => ({
                    value: t.id,
                    label: t.is_active ? t.name : `${t.name} (retired)`,
                    sublabel: `${t.question_count} question${t.question_count === 1 ? "" : "s"}`,
                  })),
              ]}
            />
            <button
              type="button"
              onClick={() => setQuizCreatorOpen(true)}
              className="h-9 px-3 shrink-0 border border-border rounded-lg text-xs font-medium text-foreground hover:border-primary/40 hover:bg-muted transition-colors cursor-pointer whitespace-nowrap"
            >
              New quiz
            </button>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Every student on this checklist gets the exact same, fixed question set — build or edit templates
            right here without leaving this checklist.
          </span>
        </div>
      )}

      {!isCheckpoint && (
        <div className="pt-3 border-t border-border flex flex-col gap-2">
          <span className={labelCls} style={{ marginBottom: 0 }}>Guideline</span>
          <div className="flex gap-1 p-1 rounded-[10px] border border-border bg-background">
            {([
              ["", "None"],
              ["pdf", "PDF"],
              ["link", "Link"],
              ["video", "Video"],
            ] as const).map(([val, lbl]) => (
              <button
                key={val || "none"}
                type="button"
                onClick={() => setGuidelineKind(val)}
                className={`flex-1 h-[34px] px-2.5 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  guidelineKind === val
                    ? "bg-card text-foreground border-primary"
                    : "bg-transparent text-muted-foreground border-transparent hover:text-foreground"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {guidelineKind === "pdf" && (
            <p className="text-xs text-muted-foreground">
              {initial ? "Upload on row after saving." : "Upload PDF after saving."}
            </p>
          )}
          {guidelineKind === "link" && (
            <input
              value={guidelineUrl}
              onChange={(e) => setGuidelineUrl(e.target.value)}
              placeholder="https://…"
              className={inputCls}
            />
          )}
          {guidelineKind === "video" && (
            <div className="flex flex-col gap-2">
              <div className="flex gap-1.5">
                {(["upload", "embed"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setVideoMode(mode)}
                    className={`h-8 px-3 rounded-[10px] text-xs font-semibold border cursor-pointer transition-colors ${
                      videoMode === mode
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mode === "upload" ? "Upload file" : "Embed link"}
                  </button>
                ))}
              </div>
              {videoMode === "upload" ? (
                <p className="text-xs text-muted-foreground">
                  {initial ? "Upload on row after saving." : "Upload video after saving."}
                </p>
              ) : (
                <input
                  value={guidelineUrl}
                  onChange={(e) => setGuidelineUrl(e.target.value)}
                  placeholder="https://… (YouTube or Vimeo)"
                  className={inputCls}
                />
              )}
            </div>
          )}
        </div>
      )}

      {itemType === "mission_run" && teamScoped && selectedMission?.team_policy === "solo" && (
        <p className="text-xs text-rose-500">
          This mission is Solo-only.
        </p>
      )}
                </div>

                {/* Right column: Settings */}
                {!isCheckpoint && (
                  <div className="flex flex-col gap-4 md:border-l md:border-border md:pl-5 min-w-0">
                    <div>
                      <span className={labelCls}>Scope</span>
                      {canEditScope ? (
                        <div className="flex gap-1 p-1 rounded-[10px] border border-border bg-background">
                          {([
                            [false, "Individual"],
                            [true, "Team"],
                          ] as const).map(([val, lbl]) => (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => setTeamScoped(val)}
                              className={`flex-1 h-[34px] px-2.5 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                                teamScoped === val
                                  ? "bg-card text-foreground border-primary"
                                  : "bg-transparent text-muted-foreground border-transparent hover:text-foreground"
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="h-[38px] px-3 rounded-[10px] border border-border bg-background flex items-center text-xs font-medium text-muted-foreground">
                          {fixedTeamScope ? "Team" : "Individual"}
                        </div>
                      )}
                    </div>

                    {itemType !== "session" && (
                      <div>
                        <label className={labelCls}>Deadline</label>
                        <input
                          type="datetime-local"
                          value={deadlineAt}
                          onChange={(e) => setDeadlineAt(e.target.value)}
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                    )}

                    <div className="pt-3 border-t border-border flex flex-col">
                      <span className={labelCls}>Rules</span>
                      <div className="flex flex-col divide-y divide-border">
                        <ModalSwitch
                          label="Optional"
                          checked={optional}
                          onChange={setOptional}
                        />
                        {itemType !== "team_setup" && (
                          <ModalSwitch
                            label="Gate behind previous"
                            checked={gated}
                            onChange={setGated}
                          />
                        )}
                        <ModalSwitch
                          label="Needs confirmation"
                          checked={requiresConfirmation}
                          onChange={setRequiresConfirmation}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {error && <p className="mt-4 text-xs text-rose-500">{error}</p>}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-border shrink-0">
              <button
                type="button"
                onClick={onCancel}
                className="h-[38px] px-4 rounded-[10px] border border-border bg-transparent hover:bg-background text-[13px] font-semibold text-foreground transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="h-[38px] px-[18px] rounded-[10px] bg-affair text-white text-[13px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving…" : initial ? "Save Changes" : "Add Step"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {quizCreatorOpen && (
        <Modal
          title="Quiz Bank"
          onClose={() => setQuizCreatorOpen(false)}
          maxWidth="sm:max-w-6xl max-w-[calc(100vw-2rem)]"
        >
          <LmsCohortQuizAdmin
            embedded
            onUseTemplate={(templateId) => {
              setCohortQuizTemplateId(templateId)
              setQuizCreatorOpen(false)
            }}
          />
        </Modal>
      )}
    </>
  )
}
