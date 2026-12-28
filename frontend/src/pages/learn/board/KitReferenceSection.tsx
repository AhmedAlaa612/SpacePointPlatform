import { useState } from "react"
import { FileText, Package, X } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PdfViewer } from "@/components/documents/PdfViewer"
import {
  getKitItemDatasheetUrlApi,
  type KitBomItem,
  type KitReferencePhoto,
} from "@/api/kitHandover"

export function KitReferenceSection({
  assignmentId,
  templateName,
  referencePhotos,
  bomItems,
  allowDatasheets,
}: {
  assignmentId: string
  templateName?: string | null
  referencePhotos: KitReferencePhoto[]
  bomItems: KitBomItem[]
  allowDatasheets: boolean
}) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [lightboxCaption, setLightboxCaption] = useState<string | null>(null)
  const [datasheet, setDatasheet] = useState<{ url: string; title: string } | null>(null)
  const [datasheetError, setDatasheetError] = useState<string | null>(null)
  const [loadingItemId, setLoadingItemId] = useState<string | null>(null)

  const openDatasheet = async (item: KitBomItem) => {
    setLoadingItemId(item.item_id)
    setDatasheetError(null)
    try {
      const res = await getKitItemDatasheetUrlApi(assignmentId, item.item_id)
      setDatasheet({ url: res.url, title: res.item_name || item.name })
    } catch {
      setDatasheetError(`Could not open datasheet for ${item.name}.`)
    } finally {
      setLoadingItemId(null)
    }
  }

  if (referencePhotos.length === 0 && bomItems.length === 0) return null

  return (
    <div className="flex flex-col gap-5">
      {referencePhotos.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              {templateName ? `${templateName} Reference` : "Expected Kit"}
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {referencePhotos.length} photos
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {referencePhotos.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  if (!p.url) return
                  setLightboxUrl(p.url)
                  setLightboxCaption(p.caption)
                }}
                className="text-left rounded-[10px] border border-border bg-card overflow-hidden hover:border-primary transition-colors cursor-pointer"
              >
                {p.url && (
                  <img
                    src={p.url}
                    alt={p.caption || "Reference"}
                    className="w-full h-32 object-cover block"
                  />
                )}
                {p.caption && (
                  <div className="px-2.5 py-1.5 text-xs font-medium text-foreground break-words">
                    {p.caption}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {bomItems.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">Items Included</h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {bomItems.length}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {bomItems.map((item) => (
              <div
                key={item.item_id}
                className="flex items-center gap-3 p-2.5 rounded-[10px] border border-border bg-card"
              >
                {item.image_url ? (
                  <img
                    src={item.image_url}
                    alt={item.name}
                    className="w-12 h-12 rounded-[10px] object-cover shrink-0 border border-border"
                  />
                ) : (
                  <Package className="size-5 text-muted-foreground shrink-0 ml-1" />
                )}
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="text-sm font-medium text-foreground break-words leading-snug">
                    {item.name}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      x{item.required_qty}
                    </span>
                    {allowDatasheets && item.has_datasheet && (
                      <button
                        type="button"
                        disabled={loadingItemId === item.item_id}
                        onClick={() => void openDatasheet(item)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer disabled:opacity-50"
                      >
                        <FileText className="size-3" />
                        <span>{loadingItemId === item.item_id ? "Opening..." : "Datasheet"}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {datasheetError && <p className="text-xs text-rose-500">{datasheetError}</p>}
        </div>
      )}

      {lightboxUrl && (
        <Dialog open onOpenChange={(next) => { if (!next) setLightboxUrl(null) }}>
          <DialogContent className="sm:max-w-3xl rounded-[10px]">
            <DialogHeader>
              <DialogTitle>{lightboxCaption || "Reference Photo"}</DialogTitle>
            </DialogHeader>
            <img
              src={lightboxUrl}
              alt={lightboxCaption || "Reference"}
              className="w-full max-h-[75vh] object-contain rounded-[10px]"
            />
          </DialogContent>
        </Dialog>
      )}

      {datasheet && (
        <Dialog open onOpenChange={(next) => { if (!next) setDatasheet(null) }}>
          <DialogContent className="sm:max-w-4xl h-[85vh] flex flex-col rounded-[10px]">
            <DialogHeader className="flex flex-row items-center justify-between gap-2 shrink-0">
              <DialogTitle className="break-words">{datasheet.title}</DialogTitle>
              <button
                type="button"
                onClick={() => setDatasheet(null)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Close datasheet"
              >
                <X className="size-4" />
              </button>
            </DialogHeader>
            <div className="flex-1 min-h-0 overflow-hidden">
              <PdfViewer url={datasheet.url} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
