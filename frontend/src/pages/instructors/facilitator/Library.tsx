import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ExternalLink, FileText, Globe, Link2, Lock, Pencil, Plus, Trash2, Upload, Video } from "lucide-react"
import {
  addLibraryLinkApi, addLibraryVideoEmbedApi, createLibraryModuleApi, deleteLibraryModuleApi,
  deleteLibraryResourceApi, facilitatorListLibraryApi, replaceLibraryFileApi, updateLibraryResourceApi,
  uploadLibraryResourceApi, updateLibraryModuleApi,
} from "@/api/instructors/facilitator"
import type { LibraryModule, LibraryResource } from "@/types/instructors"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState, PageHeader, Spinner } from "@/pages/instructors/components/common"
import { PdfViewer } from "@/components/documents/PdfViewer"
import { VideoPlayer } from "@/components/video/VideoPlayer"
import { UploadProgressBar } from "@/components/ui/UploadProgressBar"
import { getUploadErrorMessage, isDirectUploadCanceled, type VideoUploadPhase } from "@/lib/directVideoUpload"
import { cn, isVideoFormat } from "@/lib/utils"

const isPdf = (r: LibraryResource) => r.resource_type === "file" && r.format.toUpperCase() === "PDF"
// A video resource is either an upload (format is a real video extension,
// isVideoFormat) or a pasted embed link (format === "EMBED", set by
// add_library_video_embed) — both render through the same <VideoPlayer>,
// driven entirely by r.video_info.
const isVideoResource = (r: LibraryResource) =>
  r.resource_type === "file" && (isVideoFormat(r.format) || r.format === "EMBED")

function ResourceRow({ r, onEdit, onDelete, onPreviewPdf, onTogglePublish, isToggling }: {
  r: LibraryResource
  onEdit: () => void
  onDelete: () => void
  onPreviewPdf: () => void
  onTogglePublish: (next: boolean) => void
  isToggling?: boolean
}) {
  const isVideo = isVideoResource(r)
  const isPublished = r.is_published !== false

  return (
    <div className="flex flex-col gap-2 p-3 rounded-lg border bg-background">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {isVideo ? <Video className="text-primary shrink-0" size={18} /> : <FileText className="text-primary shrink-0" size={18} />}
          {isPdf(r) ? (
            <button
              type="button"
              onClick={onPreviewPdf}
              className="text-sm flex-1 truncate hover:text-primary flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
            >
              <span className="truncate">{r.title}</span>
              <span className="text-muted-foreground shrink-0 text-xs">({r.format})</span>
            </button>
          ) : (
            <a
              href={r.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm flex-1 truncate hover:text-primary flex items-center gap-1.5 min-w-0"
            >
              <span className="truncate">{r.title}</span>
              {r.resource_type !== "link" && (
                <span className="text-muted-foreground shrink-0 text-xs">({r.format})</span>
              )}
              <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
            </a>
          )}
        </div>
        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-border/40">
          <button
            type="button"
            onClick={() => onTogglePublish(!isPublished)}
            disabled={isToggling}
            className={cn(
              "flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border transition-colors shrink-0 font-medium",
              isPublished
                ? "border-emerald-500/40 text-emerald-600 bg-emerald-500/10 hover:bg-emerald-500/20"
                : "border-amber-500/40 text-amber-600 bg-amber-500/10 hover:bg-amber-500/20",
            )}
            title={isPublished ? "Published to instructors — click to make internal only" : "Internal only — click to publish to instructors"}
          >
            {isPublished ? <Globe size={11} /> : <Lock size={11} />}
            <span>{isPublished ? "Published" : "Internal only"}</span>
          </button>
          <div className="flex items-center gap-1">
            <button onClick={onEdit} className="p-1.5 text-muted-foreground hover:text-primary" title="Edit resource">
              <Pencil size={14} />
            </button>
            <button onClick={onDelete} className="p-1.5 text-muted-foreground hover:text-destructive" title="Delete resource">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      </div>
      {isVideo && (
        <VideoPlayer
          info={r.video_info ?? { provider: "upload", mode: "direct", status: "ready", url: r.file_url }}
          title={r.title}
          className="w-full max-h-64 rounded-lg bg-black"
        />
      )}
    </div>
  )
}

export default function FacilitatorLibrary() {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const editFileRef = useRef<HTMLInputElement>(null)

  const [newModuleOpen, setNewModuleOpen] = useState(false)
  const [newModuleName, setNewModuleName] = useState("")

  const [addResourceModuleId, setAddResourceModuleId] = useState<string | null>(null)
  const [addMode, setAddMode] = useState<"link" | "file" | "video">("link")
  // Only meaningful when addMode === "video" — a facilitator either uploads a
  // file (transcode-free "direct" playback, same as any other video upload)
  // or pastes a YouTube/Vimeo link (embedded, no bytes of ours to host).
  const [videoSource, setVideoSource] = useState<"upload" | "embed">("upload")
  const [resourceTitle, setResourceTitle] = useState("")
  const [linkUrl, setLinkUrl] = useState("")
  const [resourcePublished, setResourcePublished] = useState(true)

  const [editResource, setEditResource] = useState<LibraryResource | null>(null)
  const [editTitle, setEditTitle] = useState("")
  const [editUrl, setEditUrl] = useState("")
  const [editPublished, setEditPublished] = useState(true)

  const [previewResource, setPreviewResource] = useState<LibraryResource | null>(null)

  const [editModule, setEditModule] = useState<LibraryModule | null>(null)
  const [editModuleName, setEditModuleName] = useState("")
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadPhase, setUploadPhase] = useState<VideoUploadPhase>("preparing")
  const [uploadError, setUploadError] = useState<string | null>(null)
  const uploadAbortRef = useRef<AbortController | null>(null)

  const { data: modules, isLoading } = useQuery({
    queryKey: ["facilitator-library"],
    queryFn: facilitatorListLibraryApi,
    // Poll while any resource in the list is still transcoding (hls_encrypted
    // upload) — this used to be a non-issue when uploads flipped straight to
    // "ready", but now there is a real async gap to bridge without a manual
    // refresh. Whole-list refetch, not per-resource: video_info arrives
    // bundled in this same list response, there is no per-resource detail
    // query on this page to poll instead.
    refetchInterval: (q) => {
      const stillProcessing = (q.state.data ?? []).some((m) =>
        m.resources.some((r) => {
          const status = r.video_info?.status
          return status && status !== "ready" && status !== "failed"
        }),
      )
      return stillProcessing ? 4000 : false
    },
  })

  const createModule = useMutation({
    mutationFn: () => createLibraryModuleApi({ name: newModuleName }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["facilitator-library"] })
      setNewModuleOpen(false)
      setNewModuleName("")
    },
  })

  const deleteModule = useMutation({
    mutationFn: (id: string) => deleteLibraryModuleApi(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["facilitator-library"] }),
  })

  const updateModule = useMutation({
    mutationFn: () => updateLibraryModuleApi(editModule!.id, { name: editModuleName }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["facilitator-library"] })
      setEditModule(null)
    },
  })

  const addLink = useMutation({
    mutationFn: () => addLibraryLinkApi({
      moduleId: addResourceModuleId!,
      title: resourceTitle,
      url: linkUrl,
      is_published: resourcePublished,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["facilitator-library"] }); closeAddDialog() },
  })

  const uploadFile = useMutation({
    mutationFn: (file: File) => {
      const controller = new AbortController()
      uploadAbortRef.current = controller
      setUploadError(null)
      setUploadProgress(0)
      setUploadPhase("preparing")
      return uploadLibraryResourceApi({
        moduleId: addResourceModuleId!,
        title: resourceTitle,
        file,
        is_published: resourcePublished,
        onProgress: setUploadProgress,
        onPhase: setUploadPhase,
        signal: controller.signal,
      })
    },
    onSuccess: () => {
      uploadAbortRef.current = null
      qc.invalidateQueries({ queryKey: ["facilitator-library"] })
      closeAddDialog()
    },
    onError: (err: unknown) => {
      uploadAbortRef.current = null
      if (isDirectUploadCanceled(err)) { setUploadError(null); return }
      setUploadError(getUploadErrorMessage(err, "Upload failed"))
    },
  })

  const addVideoEmbed = useMutation({
    mutationFn: () => addLibraryVideoEmbedApi({
      moduleId: addResourceModuleId!,
      title: resourceTitle,
      url: linkUrl,
      is_published: resourcePublished,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["facilitator-library"] }); closeAddDialog() },
  })

  const updateResource = useMutation({
    mutationFn: () => {
      // format === "EMBED" before resource_type === "file": an embedded
      // video IS resource_type "file" (it's video-service-backed, same as an
      // upload), but there's no bytes to replace, only a URL to re-paste.
      if (editResource!.format === "EMBED") {
        return updateLibraryResourceApi(editResource!.id, { title: editTitle, url: editUrl, is_published: editPublished })
      }
      if (editResource!.resource_type === "file") {
        const newFile = editFileRef.current?.files?.[0]
        if (newFile) {
          const controller = new AbortController()
          uploadAbortRef.current = controller
          setUploadError(null)
          setUploadProgress(0)
          setUploadPhase("preparing")
          return replaceLibraryFileApi(editResource!.id, newFile, editTitle, editPublished, {
            onProgress: setUploadProgress,
            onPhase: setUploadPhase,
            signal: controller.signal,
          })
        }
        return updateLibraryResourceApi(editResource!.id, { title: editTitle, is_published: editPublished })
      }
      return updateLibraryResourceApi(editResource!.id, { title: editTitle, url: editUrl, is_published: editPublished })
    },
    onSuccess: () => {
      uploadAbortRef.current = null
      qc.invalidateQueries({ queryKey: ["facilitator-library"] })
      setEditResource(null)
    },
    onError: (err: unknown) => {
      uploadAbortRef.current = null
      if (isDirectUploadCanceled(err)) { setUploadError(null); return }
      setUploadError(getUploadErrorMessage(err, "Failed to update resource"))
    },
  })

  const togglePublish = useMutation({
    mutationFn: ({ id, is_published }: { id: string; is_published: boolean }) =>
      updateLibraryResourceApi(id, { is_published }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["facilitator-library"] }),
  })

  const deleteResource = useMutation({
    mutationFn: (id: string) => deleteLibraryResourceApi(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["facilitator-library"] }),
  })

  function openAddDialog(moduleId: string) {
    setAddResourceModuleId(moduleId)
    setAddMode("link")
    setVideoSource("upload")
    setResourceTitle("")
    setLinkUrl("")
    setResourcePublished(true)
  }

  function closeAddDialog() {
    uploadAbortRef.current?.abort()
    uploadAbortRef.current = null
    setUploadError(null)
    setAddResourceModuleId(null)
    setVideoSource("upload")
    setResourceTitle("")
    setLinkUrl("")
    setResourcePublished(true)
  }

  function openEditDialog(r: LibraryResource) {
    setUploadError(null)
    setEditResource(r)
    setEditTitle(r.title)
    setEditUrl(r.file_url)
    setEditPublished(r.is_published !== false)
  }

  function openEditModule(m: LibraryModule) {
    setEditModule(m)
    setEditModuleName(m.name)
  }

  const isPending = addLink.isPending || uploadFile.isPending || addVideoEmbed.isPending

  if (isLoading) return <Spinner />

  return (
    <div>
      <PageHeader
        title="Manage Library"
        subtitle="Upload shared workshop materials for instructors."
        action={<Button onClick={() => setNewModuleOpen(true)}><Plus size={16} className="mr-1.5" /> New module</Button>}
      />

      {(modules ?? []).length === 0 ? (
        <EmptyState title="No library modules yet" />
      ) : (
        <div className="space-y-4">
          {modules!.map((m) => (
            <Card key={m.id}>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>{m.name}</CardTitle>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => openAddDialog(m.id)}>
                    <Plus size={14} className="mr-1" /> Resource
                  </Button>
                  <button onClick={() => openEditModule(m)} className="p-2 text-muted-foreground hover:text-primary">
                    <Pencil size={16} />
                  </button>
                  <button onClick={() => deleteModule.mutate(m.id)} className="p-2 text-muted-foreground hover:text-destructive">
                    <Trash2 size={16} />
                  </button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {m.resources.map((r) => (
                  <ResourceRow
                    key={r.id}
                    r={r}
                    onEdit={() => openEditDialog(r)}
                    onDelete={() => deleteResource.mutate(r.id)}
                    onPreviewPdf={() => setPreviewResource(r)}
                    onTogglePublish={(next) => togglePublish.mutate({ id: r.id, is_published: next })}
                    isToggling={togglePublish.isPending && (togglePublish.variables as { id: string } | undefined)?.id === r.id}
                  />
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* New module dialog */}
      <Dialog open={newModuleOpen} onOpenChange={setNewModuleOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New library module</DialogTitle></DialogHeader>
          <input className="input mb-3" placeholder="Module name" value={newModuleName} onChange={(e) => setNewModuleName(e.target.value)} />
          <Button onClick={() => createModule.mutate()} disabled={!newModuleName || createModule.isPending}>
            {createModule.isPending ? "Creating…" : "Create"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Edit module dialog */}
      <Dialog open={!!editModule} onOpenChange={(open) => !open && setEditModule(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit library module</DialogTitle></DialogHeader>
          <input className="input mb-3" placeholder="Module name" value={editModuleName} onChange={(e) => setEditModuleName(e.target.value)} />
          <Button onClick={() => updateModule.mutate()} disabled={!editModuleName || updateModule.isPending}>
            {updateModule.isPending ? "Saving…" : "Save changes"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Add resource dialog */}
      <Dialog open={!!addResourceModuleId} onOpenChange={(open) => !open && closeAddDialog()}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add resource</DialogTitle></DialogHeader>

          <div className="flex gap-2 mb-1">
            <button
              onClick={() => setAddMode("link")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                addMode === "link"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              <Link2 size={14} /> Link
            </button>
            <button
              onClick={() => setAddMode("file")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                addMode === "file"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              <Upload size={14} /> File upload
            </button>
            <button
              onClick={() => setAddMode("video")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                addMode === "video"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              <Video size={14} /> Video
            </button>
          </div>

          <input
            className="input mb-3"
            placeholder="Title"
            value={resourceTitle}
            onChange={(e) => setResourceTitle(e.target.value)}
          />

          {addMode === "video" && (
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => setVideoSource("upload")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  videoSource === "upload"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                <Upload size={12} /> Upload file
              </button>
              <button
                onClick={() => setVideoSource("embed")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  videoSource === "embed"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                <Link2 size={12} /> Embed link
              </button>
            </div>
          )}

          {addMode === "link" || (addMode === "video" && videoSource === "embed") ? (
            <input
              key="url-input"
              className="input mb-3"
              placeholder={addMode === "video" ? "YouTube or Vimeo URL" : "URL (https://…)"}
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
            />
          ) : (
            <input key="file-input" ref={fileRef} type="file" accept={addMode === "video" ? "video/*" : undefined} className="input mb-3" />
          )}

          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none mb-4 p-2 rounded-lg border bg-muted/30">
            <input
              type="checkbox"
              checked={resourcePublished}
              onChange={(e) => setResourcePublished(e.target.checked)}
              className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
            />
            <span className="flex items-center gap-1.5 font-medium">
              {resourcePublished ? <Globe size={14} className="text-emerald-500" /> : <Lock size={14} className="text-amber-500" />}
              Publish to instructors
            </span>
            <span className="text-xs text-muted-foreground">({resourcePublished ? "Visible to instructors" : "Internal only"})</span>
          </label>

          {uploadFile.isPending && addMode === "video" && (
            <div className="mb-3">
              <UploadProgressBar
                label={uploadPhase === "preparing" ? "Preparing direct upload…" : uploadPhase === "finalizing" ? "Finalizing upload…" : "Uploading video"}
                percent={uploadProgress}
                onCancel={() => uploadAbortRef.current?.abort()}
              />
            </div>
          )}
          {uploadError && <p className="text-xs text-red-500 mb-3">{uploadError}</p>}

          <Button
            onClick={() => {
              if (addMode === "link") { addLink.mutate() }
              else if (addMode === "video" && videoSource === "embed") { addVideoEmbed.mutate() }
              else { const f = fileRef.current?.files?.[0]; if (f) uploadFile.mutate(f) }
            }}
            disabled={
              !resourceTitle
              || (addMode === "link" || (addMode === "video" && videoSource === "embed") ? !linkUrl : false)
              || isPending
            }
          >
            {isPending
              ? "Adding…"
              : addMode === "link"
              ? "Add link"
              : addMode === "video"
              ? (videoSource === "embed" ? "Add embedded video" : "Upload video")
              : "Upload file"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Edit resource dialog */}
      <Dialog open={!!editResource} onOpenChange={(open) => { if (!open) { uploadAbortRef.current?.abort(); setUploadError(null); setEditResource(null) } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit resource</DialogTitle></DialogHeader>

          <input
            className="input mb-3"
            placeholder="Title"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
          />

          {editResource?.resource_type === "link" || editResource?.format === "EMBED" ? (
            <input
              className="input mb-3"
              placeholder={editResource?.format === "EMBED" ? "YouTube or Vimeo URL" : "URL (https://…)"}
              value={editUrl}
              onChange={(e) => setEditUrl(e.target.value)}
            />
          ) : (
            <div className="mb-3">
              <p className="text-xs text-muted-foreground mb-1.5">Replace file (leave empty to keep current)</p>
              <input
                ref={editFileRef} type="file" className="input"
                accept={editResource && isVideoFormat(editResource.format) ? "video/*" : undefined}
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none mb-4 p-2 rounded-lg border bg-muted/30">
            <input
              type="checkbox"
              checked={editPublished}
              onChange={(e) => setEditPublished(e.target.checked)}
              className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
            />
            <span className="flex items-center gap-1.5 font-medium">
              {editPublished ? <Globe size={14} className="text-emerald-500" /> : <Lock size={14} className="text-amber-500" />}
              Publish to instructors
            </span>
            <span className="text-xs text-muted-foreground">({editPublished ? "Visible to instructors" : "Internal only"})</span>
          </label>

          {updateResource.isPending && editFileRef.current?.files?.[0] && (
            <div className="mb-3">
              <UploadProgressBar
                label={uploadPhase === "preparing" ? "Preparing direct upload…" : uploadPhase === "finalizing" ? "Finalizing upload…" : "Uploading video"}
                percent={uploadProgress}
                onCancel={() => uploadAbortRef.current?.abort()}
              />
            </div>
          )}
          {uploadError && <p className="text-xs text-red-500 mb-3">{uploadError}</p>}

          <Button
            onClick={() => updateResource.mutate()}
            disabled={!editTitle || updateResource.isPending}
          >
            {updateResource.isPending ? "Saving…" : "Save changes"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* PDF preview — file_url is already a resolved signed URL in this
          list (unlike the read-only instructor Curriculum Library, this
          management page doesn't blank it out), so no extra fetch needed. */}
      <Dialog open={!!previewResource} onOpenChange={(open) => !open && setPreviewResource(null)}>
        <DialogContent className="sm:max-w-[95vw] max-w-[95vw] w-[95vw] h-[92vh] max-h-[92vh] flex flex-col">
          <DialogHeader><DialogTitle>{previewResource?.title}</DialogTitle></DialogHeader>
          {previewResource && <PdfViewer url={previewResource.file_url} className="flex flex-col gap-3 flex-1 min-h-0" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
