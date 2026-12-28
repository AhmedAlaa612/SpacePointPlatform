import { useEffect, useId, useRef, useState } from "react"
import { Html5Qrcode } from "html5-qrcode"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function KitQrScannerModal({
  open,
  onClose,
  onScan,
}: {
  open: boolean
  onClose: () => void
  onScan: (rawText: string) => void
}) {
  const reactId = useId().replace(/:/g, "")
  const containerId = `kit-qr-scanner-${reactId}`
  const [error, setError] = useState<string | null>(null)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const stoppedRef = useRef(false)

  useEffect(() => {
    if (!open) return
    stoppedRef.current = false
    setError(null)
    let cancelled = false

    const start = async () => {
      try {
        await new Promise((r) => setTimeout(r, 80))
        if (cancelled) return
        const scanner = new Html5Qrcode(containerId)
        scannerRef.current = scanner
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (stoppedRef.current) return
            stoppedRef.current = true
            void scanner.stop().catch(() => undefined).finally(() => {
              onScan(decodedText)
              onClose()
            })
          },
          () => undefined,
        )
      } catch {
        if (!cancelled) {
          setError("Camera unavailable. Enter the kit ID manually instead.")
        }
      }
    }
    void start()

    return () => {
      cancelled = true
      const s = scannerRef.current
      scannerRef.current = null
      if (s && !stoppedRef.current) {
        stoppedRef.current = true
        void s.stop().catch(() => undefined)
      }
    }
  }, [open, containerId, onScan, onClose])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-md rounded-[10px]">
        <DialogHeader>
          <DialogTitle>Scan Kit QR</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div
            id={containerId}
            className="w-full min-h-[260px] rounded-[10px] overflow-hidden border border-border bg-secondary"
          />
          {error && (
            <p className="text-xs text-rose-500">{error}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
