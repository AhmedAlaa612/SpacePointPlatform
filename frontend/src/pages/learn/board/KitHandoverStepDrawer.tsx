import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, Camera, Check, Loader2, Package, QrCode, X } from "lucide-react"
import { isAxiosError } from "axios"
import {
  getProgramKitApi,
  lookupProgramKitApi,
  submitKitHandoverApi,
  uploadKitHandoverPhotoApi,
  type KitLookupResult,
  type UploadedKitPhoto,
} from "@/api/kitHandover"
import type { LmsProgramChecklistItem } from "@/api/lms"
import { resizeImageForUpload } from "@/lib/imageResize"
import { cn } from "@/lib/utils"
import { KitQrScannerModal } from "./KitQrScannerModal"
import { KitReferenceSection } from "./KitReferenceSection"

function extractError(err: unknown, fallback: string): string {
  if (isAxiosError(err) && typeof err.response?.data?.detail === "string") {
    return err.response.data.detail
  }
  return fallback
}

export function KitHandoverStepDrawer({
  item,
  assignmentId,
  teamFinalLocked,
  onClose,
  onChanged,
}: {
  item: LmsProgramChecklistItem
  assignmentId: string
  teamFinalLocked: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const qc = useQueryClient()
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [kitQuery, setKitQuery] = useState("")
  const [scannerOpen, setScannerOpen] = useState(false)
  const [changingKit, setChangingKit] = useState(false)
  const [lookupResult, setLookupResult] = useState<KitLookupResult | null>(null)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [lookingUp, setLookingUp] = useState(false)

  const [reportStatus, setReportStatus] = useState<"ok" | "issue">("ok")
  const [comment, setComment] = useState("")
  const [photos, setPhotos] = useState<UploadedKitPhoto[]>([])
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const { data: state, isLoading } = useQuery({
    queryKey: ["program-kit", assignmentId, item.id],
    queryFn: () => getProgramKitApi(assignmentId, item.id),
  })

  const activeKitId = lookupResult?.kit_id ?? state?.allocation?.kit_id ?? null
  const activeKitLabel = lookupResult?.label ?? state?.allocation?.kit_label ?? null
  const activeDuplicateHolders = lookupResult
    ? lookupResult.duplicate_holders
    : state?.duplicate_holders ?? []
  const activeTemplate = lookupResult?.template ?? state?.template ?? null
  const activeBom = lookupResult?.bom_items ?? state?.bom_items ?? []
  const allowDatasheets = state?.allow_datasheets ?? item.kit_allow_datasheets ?? true
  const stepLogs = (state?.logs ?? []).filter((lg) => lg.program_item_id === item.id)
  const latestStepLog = stepLogs[0] ?? null
  const frozen = teamFinalLocked && item.scope === "team"

  const runLookup = async (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return
    setLookingUp(true)
    setLookupError(null)
    try {
      const res = await lookupProgramKitApi(assignmentId, trimmed)
      setLookupResult(res)
      setChangingKit(false)
    } catch (err) {
      setLookupError(extractError(err, "Kit not found"))
    } finally {
      setLookingUp(false)
    }
  }

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploadingPhoto(true)
    setSubmitError(null)
    try {
      for (const file of Array.from(files)) {
        const resized = await resizeImageForUpload(file)
        const uploaded = await uploadKitHandoverPhotoApi(assignmentId, resized)
        setPhotos((prev) => [...prev, uploaded])
      }
    } catch (err) {
      setSubmitError(extractError(err, "Could not upload photo"))
    } finally {
      setUploadingPhoto(false)
      if (photoInputRef.current) photoInputRef.current.value = ""
    }
  }

  const submitMutation = useMutation({
    mutationFn: () =>
      submitKitHandoverApi(assignmentId, item.id, {
        kit_id: activeKitId,
        kit_query: !activeKitId ? kitQuery.trim() || undefined : undefined,
        status: reportStatus,
        comment: comment.trim() || undefined,
        photos: photos.map((p) => ({ bucket: p.bucket, path: p.path })),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["program-kit", assignmentId] })
      onChanged()
      onClose()
    },
    onError: (err) => setSubmitError(extractError(err, "Could not submit handover")),
  })

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative z-10 w-full max-w-2xl h-full bg-background border-l border-border flex flex-col">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-border shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2">
              <Package className="size-4 text-primary shrink-0" />
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Kit Handover
              </span>
              {item.status === "done" && (
                <span className="px-2 py-0.5 rounded-[10px] border border-green-600 text-green-600 text-xs font-semibold">
                  Done
                </span>
              )}
            </div>
            <h2 className="font-display text-xl font-bold text-foreground break-words">
              {item.title}
            </h2>
            {item.description && (
              <p className="text-sm text-muted-foreground break-words">{item.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[10px] text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-6">
          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
              <Loader2 className="size-4 animate-spin" />
              <span>Loading...</span>
            </div>
          ) : state?.needs_team ? (
            <div className="p-4 rounded-[10px] border border-border text-sm text-foreground">
              Join or create a team first.
            </div>
          ) : (
            <>
              {/* Kit selection */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">Kit</span>
                  {activeKitLabel && !changingKit && !frozen && (
                    <button
                      type="button"
                      onClick={() => setChangingKit(true)}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer"
                    >
                      Change kit
                    </button>
                  )}
                </div>

                {activeKitLabel && !changingKit ? (
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] border border-border bg-card">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {activeKitLabel}
                    </span>
                    {activeTemplate && (
                      <span className="text-xs text-muted-foreground">{activeTemplate.name}</span>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={kitQuery}
                      onChange={(e) => setKitQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault()
                          void runLookup(kitQuery)
                        }
                      }}
                      placeholder="SP-SATKIT-0001"
                      className="flex-1 h-10 px-3 rounded-[10px] border border-border bg-card text-foreground text-sm font-mono focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={lookingUp || !kitQuery.trim()}
                      onClick={() => void runLookup(kitQuery)}
                      className="h-10 px-4 rounded-[10px] border border-sp-control bg-transparent hover:bg-secondary text-sm font-semibold text-foreground disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {lookingUp ? "Finding..." : "Find"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] bg-affair text-white text-sm font-semibold hover:opacity-90 cursor-pointer shrink-0"
                    >
                      <QrCode className="size-4" />
                      <span>Scan QR</span>
                    </button>
                  </div>
                )}

                {lookupError && <p className="text-xs text-rose-500">{lookupError}</p>}

                {activeDuplicateHolders.length > 0 && (
                  <div className="flex items-start gap-2.5 p-3 rounded-[10px] border border-rose-500 bg-rose-500/10 text-sm text-foreground">
                    <AlertTriangle className="size-4 text-rose-500 shrink-0 mt-0.5" />
                    <span className="break-words">
                      Already logged by <strong>{activeDuplicateHolders.join(", ")}</strong>. Check your box label or continue.
                    </span>
                  </div>
                )}
              </div>

              {/* Reference photos & BOM */}
              <KitReferenceSection
                assignmentId={assignmentId}
                templateName={activeTemplate?.name}
                referencePhotos={activeTemplate?.reference_photos ?? []}
                bomItems={activeBom}
                allowDatasheets={allowDatasheets}
              />

              {/* Previous submission on this step */}
              {latestStepLog && (
                <div className="flex flex-col gap-2.5 pt-4 border-t border-border">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground">Last Logged</span>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-[10px] border text-xs font-semibold",
                        latestStepLog.status === "issue"
                          ? "border-rose-500 text-rose-500"
                          : "border-green-600 text-green-600",
                      )}
                    >
                      {latestStepLog.status === "issue" ? "Issue" : "OK"}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {latestStepLog.logged_by_name && <span>{latestStepLog.logged_by_name} </span>}
                    {latestStepLog.created_at && (
                      <span>{new Date(latestStepLog.created_at).toLocaleString()}</span>
                    )}
                  </div>
                  {latestStepLog.comment && (
                    <p className="text-sm text-foreground break-words">{latestStepLog.comment}</p>
                  )}
                  {latestStepLog.photo_urls.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {latestStepLog.photo_urls.map((u, idx) => (
                        <a key={idx} href={u} target="_blank" rel="noreferrer">
                          <img
                            src={u}
                            alt="Handover"
                            className="w-24 h-24 rounded-[10px] object-cover border border-border"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Direct-on-background submission form */}
              {!frozen && (
                <div className="flex flex-col gap-4 pt-4 border-t border-border">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setReportStatus("ok")}
                      className={cn(
                        "flex items-center justify-center gap-2 h-11 rounded-[10px] border text-sm font-semibold cursor-pointer transition-colors",
                        reportStatus === "ok"
                          ? "border-[2px] border-green-600 text-green-600 bg-green-500/15"
                          : "border-border text-foreground bg-transparent hover:bg-secondary",
                      )}
                    >
                      <Check className="size-4" />
                      <span>Everything OK</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportStatus("issue")}
                      className={cn(
                        "flex items-center justify-center gap-2 h-11 rounded-[10px] border text-sm font-semibold cursor-pointer transition-colors",
                        reportStatus === "issue"
                          ? "border-[2px] border-rose-500 text-rose-500 bg-rose-500/10"
                          : "border-border text-foreground bg-transparent hover:bg-secondary",
                      )}
                    >
                      <AlertTriangle className="size-4" />
                      <span>Report issue</span>
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      multiple
                      className="hidden"
                      onChange={(e) => void handlePhotoFiles(e.target.files)}
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-[10px] border border-sp-control bg-transparent hover:bg-secondary text-sm font-semibold text-foreground disabled:opacity-50 cursor-pointer w-fit"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Camera className="size-4" />
                      )}
                      <span>{uploadingPhoto ? "Uploading..." : "Add photo"}</span>
                    </button>

                    {photos.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {photos.map((p, idx) => (
                          <div key={p.path} className="relative">
                            {p.url && (
                              <img
                                src={p.url}
                                alt="Upload"
                                className="w-20 h-20 rounded-[10px] object-cover border border-border"
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-[10px] bg-rose-500 text-white flex items-center justify-center cursor-pointer"
                              aria-label="Remove photo"
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    rows={3}
                    placeholder={
                      reportStatus === "issue"
                        ? "Describe missing or damaged parts"
                        : "Comment"
                    }
                    className="w-full p-3 rounded-[10px] border border-border bg-card text-foreground text-sm focus:outline-none focus:border-primary resize-y"
                  />

                  {submitError && <p className="text-xs text-rose-500">{submitError}</p>}

                  <button
                    type="button"
                    disabled={submitMutation.isPending || uploadingPhoto || (!activeKitId && !kitQuery.trim())}
                    onClick={() => {
                      setSubmitError(null)
                      submitMutation.mutate()
                    }}
                    className="h-11 px-5 rounded-[10px] bg-affair text-white text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {submitMutation.isPending ? "Saving..." : "Confirm & Proceed"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <KitQrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(text) => {
          setKitQuery(text)
          void runLookup(text)
        }}
      />
    </div>
  )
}
