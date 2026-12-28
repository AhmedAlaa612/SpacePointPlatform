import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, Camera, Check, Loader2, Package, QrCode, X } from "lucide-react"
import { isAxiosError } from "axios"
import {
  getProgramKitApi,
  lookupProgramKitApi,
  reportKitIssueApi,
  uploadKitHandoverPhotoApi,
  type KitLookupResult,
  type UploadedKitPhoto,
} from "@/api/kitHandover"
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

export function KitStatusDrawer({
  assignmentId,
  open,
  onClose,
  onChanged,
}: {
  assignmentId: string
  open: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const qc = useQueryClient()
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [kitQuery, setKitQuery] = useState("")
  const [scannerOpen, setScannerOpen] = useState(false)
  const [lookupResult, setLookupResult] = useState<KitLookupResult | null>(null)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [lookingUp, setLookingUp] = useState(false)

  const [reportStatus, setReportStatus] = useState<"ok" | "issue">("issue")
  const [comment, setComment] = useState("")
  const [photos, setPhotos] = useState<UploadedKitPhoto[]>([])
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: state, isLoading } = useQuery({
    queryKey: ["program-kit", assignmentId, "all"],
    queryFn: () => getProgramKitApi(assignmentId),
    enabled: open,
  })

  const activeKitId = lookupResult?.kit_id ?? state?.allocation?.kit_id ?? null
  const activeKitLabel = lookupResult?.label ?? state?.allocation?.kit_label ?? null
  const activeTemplate = lookupResult?.template ?? state?.template ?? null
  const activeBom = lookupResult?.bom_items ?? state?.bom_items ?? []
  const allowDatasheets = state?.allow_datasheets ?? true

  const runLookup = async (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return
    setLookingUp(true)
    setLookupError(null)
    try {
      const res = await lookupProgramKitApi(assignmentId, trimmed)
      setLookupResult(res)
    } catch (err) {
      setLookupError(extractError(err, "Kit not found"))
    } finally {
      setLookingUp(false)
    }
  }

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploadingPhoto(true)
    setError(null)
    try {
      for (const file of Array.from(files)) {
        const resized = await resizeImageForUpload(file)
        const uploaded = await uploadKitHandoverPhotoApi(assignmentId, resized)
        setPhotos((prev) => [...prev, uploaded])
      }
    } catch (err) {
      setError(extractError(err, "Could not upload photo"))
    } finally {
      setUploadingPhoto(false)
      if (photoInputRef.current) photoInputRef.current.value = ""
    }
  }

  const submitUpdate = useMutation({
    mutationFn: () =>
      reportKitIssueApi(assignmentId, {
        kit_id: activeKitId,
        kit_query: !activeKitId ? kitQuery.trim() || undefined : undefined,
        status: reportStatus,
        comment: comment.trim() || undefined,
        photos: photos.map((p) => ({ bucket: p.bucket, path: p.path })),
      }),
    onSuccess: async () => {
      setComment("")
      setPhotos([])
      setLookupResult(null)
      await qc.invalidateQueries({ queryKey: ["program-kit", assignmentId] })
      onChanged()
    },
    onError: (err) => setError(extractError(err, "Could not submit update")),
  })

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative z-10 w-full max-w-2xl h-full bg-background border-l border-border flex flex-col">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-border shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Package className="size-4 text-primary shrink-0" />
              <h2 className="font-display text-xl font-bold text-foreground font-mono">
                {activeKitLabel || "Kit"}
              </h2>
              {state?.allocation && (
                <span
                  className={cn(
                    "px-2 py-0.5 rounded-[10px] border text-xs font-semibold",
                    state.allocation.current_state === "issue"
                      ? "border-rose-500 text-rose-500"
                      : "border-green-600 text-green-600",
                  )}
                >
                  {state.allocation.current_state === "issue" ? "Issue" : "OK"}
                </span>
              )}
            </div>
            {state?.team_name && (
              <span className="text-xs text-muted-foreground">{state.team_name}</span>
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
              {!activeKitLabel && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={kitQuery}
                      onChange={(e) => setKitQuery(e.target.value)}
                      placeholder="SP-SATKIT-0001"
                      className="flex-1 h-10 px-3 rounded-[10px] border border-border bg-card text-foreground text-sm font-mono focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={lookingUp || !kitQuery.trim()}
                      onClick={() => void runLookup(kitQuery)}
                      className="h-10 px-4 rounded-[10px] border border-sp-control bg-transparent hover:bg-secondary text-sm font-semibold text-foreground disabled:opacity-50 cursor-pointer"
                    >
                      {lookingUp ? "Finding..." : "Find"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] bg-affair text-white text-sm font-semibold hover:opacity-90 cursor-pointer"
                    >
                      <QrCode className="size-4" />
                      <span>Scan QR</span>
                    </button>
                  </div>
                  {lookupError && <p className="text-xs text-rose-500">{lookupError}</p>}
                </div>
              )}

              {state?.duplicate_holders && state.duplicate_holders.length > 0 && (
                <div className="flex items-start gap-2.5 p-3 rounded-[10px] border border-rose-500 bg-rose-500/10 text-sm text-foreground">
                  <AlertTriangle className="size-4 text-rose-500 shrink-0 mt-0.5" />
                  <span className="break-words">
                    Already logged by <strong>{state.duplicate_holders.join(", ")}</strong>.
                  </span>
                </div>
              )}

              {/* Quick mid-program update */}
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-foreground">Log Update</h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setReportStatus("ok")}
                    className={cn(
                      "flex items-center justify-center gap-2 h-10 rounded-[10px] border text-sm font-semibold cursor-pointer",
                      reportStatus === "ok"
                        ? "border-[2px] border-green-600 text-green-600 bg-green-500/15"
                        : "border-border text-foreground bg-transparent hover:bg-secondary",
                    )}
                  >
                    <Check className="size-4" />
                    <span>OK</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportStatus("issue")}
                    className={cn(
                      "flex items-center justify-center gap-2 h-10 rounded-[10px] border text-sm font-semibold cursor-pointer",
                      reportStatus === "issue"
                        ? "border-[2px] border-rose-500 text-rose-500 bg-rose-500/10"
                        : "border-border text-foreground bg-transparent hover:bg-secondary",
                    )}
                  >
                    <AlertTriangle className="size-4" />
                    <span>Report issue</span>
                  </button>
                </div>

                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={2}
                  placeholder="Describe the update or issue"
                  className="w-full p-3 rounded-[10px] border border-border bg-card text-foreground text-sm focus:outline-none focus:border-primary resize-y"
                />

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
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
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-sp-control bg-transparent hover:bg-secondary text-xs font-semibold text-foreground disabled:opacity-50 cursor-pointer"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Camera className="size-3.5" />
                      )}
                      <span>{uploadingPhoto ? "Uploading..." : "Add photo"}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={submitUpdate.isPending || uploadingPhoto || (!comment.trim() && photos.length === 0)}
                    onClick={() => {
                      setError(null)
                      submitUpdate.mutate()
                    }}
                    className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {submitUpdate.isPending ? "Saving..." : "Post update"}
                  </button>
                </div>

                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {photos.map((p, idx) => (
                      <div key={p.path} className="relative">
                        {p.url && (
                          <img
                            src={p.url}
                            alt="Upload"
                            className="w-16 h-16 rounded-[10px] object-cover border border-border"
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
                {error && <p className="text-xs text-rose-500">{error}</p>}
              </div>

              {/* Reference photos & BOM */}
              <div className="pt-4 border-t border-border">
                <KitReferenceSection
                  assignmentId={assignmentId}
                  templateName={activeTemplate?.name}
                  referencePhotos={activeTemplate?.reference_photos ?? []}
                  bomItems={activeBom}
                  allowDatasheets={allowDatasheets}
                />
              </div>

              {/* History */}
              {state && state.logs.length > 0 && (
                <div className="flex flex-col gap-3 pt-4 border-t border-border">
                  <h3 className="text-sm font-semibold text-foreground">History</h3>
                  <div className="flex flex-col gap-3">
                    {state.logs.map((lg) => (
                      <div
                        key={lg.id}
                        className="p-3 rounded-[10px] border border-border bg-card flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-[10px] border text-xs font-semibold",
                                lg.status === "issue"
                                  ? "border-rose-500 text-rose-500"
                                  : "border-green-600 text-green-600",
                              )}
                            >
                              {lg.status === "issue" ? "Issue" : "OK"}
                            </span>
                            <span className="text-xs font-medium text-foreground">
                              {lg.program_item_title || (lg.event_type === "ops_confirm" ? "Ops confirmation" : "Update")}
                            </span>
                            {lg.ops_resolution && (
                              <span className="px-2 py-0.5 rounded-[10px] border border-border text-xs text-muted-foreground">
                                {lg.ops_resolution.replace("_", " ")}
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {lg.created_at ? new Date(lg.created_at).toLocaleString() : ""}
                          </span>
                        </div>
                        {lg.logged_by_name && (
                          <span className="text-xs text-muted-foreground">{lg.logged_by_name}</span>
                        )}
                        {lg.comment && (
                          <p className="text-sm text-foreground break-words">{lg.comment}</p>
                        )}
                        {lg.ops_note && (
                          <p className="text-xs text-muted-foreground break-words">
                            Ops: {lg.ops_note}
                          </p>
                        )}
                        {lg.photo_urls.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {lg.photo_urls.map((u, idx) => (
                              <a key={idx} href={u} target="_blank" rel="noreferrer">
                                <img
                                  src={u}
                                  alt="Kit log"
                                  className="w-20 h-20 rounded-[10px] object-cover border border-border"
                                />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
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
