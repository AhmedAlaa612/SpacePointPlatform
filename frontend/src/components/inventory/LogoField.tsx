import { useEffect, useRef, useState } from "react"
import { Image as ImageIcon, Loader2, Upload, X } from "lucide-react"
import { apiBaseUrl } from "@/api/client"
import { uploadWebsiteAsset } from "@/api/websiteConfig"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

export function resolveLogoUrl(url: string | null | undefined): string {
  const raw = (url ?? "").trim()
  if (!raw) return ""
  const apiPrefix = apiBaseUrl.replace(/\/$/, "")
  if (raw.startsWith("https://portal.spacepoint.ae/public/website/uploads/")) {
    return raw.replace(
      "https://portal.spacepoint.ae/public/website/uploads/",
      `${apiPrefix}/public/website/uploads/`,
    )
  }
  if (raw.startsWith("https://portal.spacepoint.ae/public/website/logos/")) {
    return raw.replace(
      "https://portal.spacepoint.ae/public/website/logos/",
      `${apiPrefix}/public/website/logos/`,
    )
  }
  if (
    raw.startsWith("/public/website/uploads/") ||
    raw.startsWith("/public/website/logos/") ||
    raw.startsWith("/files/")
  ) {
    return `${apiPrefix}${raw}`
  }
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw
  return raw
}

export function LogoAvatar({
  url,
  name,
  size = "md",
  className,
}: {
  url: string | null | undefined
  name: string
  size?: "xs" | "sm" | "md" | "lg"
  className?: string
}) {
  const resolved = resolveLogoUrl(url)
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    setBroken(false)
  }, [resolved])

  if (!resolved || broken) return null

  const dims =
    size === "xs"
      ? "w-5 h-5 rounded-[6px]"
      : size === "sm"
        ? "w-7 h-7 rounded-[8px]"
        : size === "lg"
          ? "w-12 h-12 rounded-[10px]"
          : "w-10 h-10 rounded-[10px]"

  return (
    <div
      className={cn(
        "shrink-0 border border-border bg-white overflow-hidden flex items-center justify-center",
        dims,
        className,
      )}
    >
      <img
        src={resolved}
        alt={`${name} logo`}
        onError={() => setBroken(true)}
        className="w-full h-full object-contain"
      />
    </div>
  )
}

export function LogoField({
  label = "Logo",
  value,
  onChange,
  compact = false,
}: {
  label?: string
  value: string
  onChange: (next: string) => void
  compact?: boolean
}) {
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)
  const [broken, setBroken] = useState(false)

  const resolved = resolveLogoUrl(value)

  useEffect(() => {
    setBroken(false)
  }, [resolved])

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    setUploading(true)
    try {
      const res = await uploadWebsiteAsset(file)
      onChange(res.url)
      toast.success("Logo uploaded")
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
      toast.error(typeof detail === "string" && detail ? detail : "Could not upload logo")
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label className="block text-xs font-semibold text-muted-foreground">{label}</label>
      )}
      <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
        <div
          className={cn(
            "shrink-0 rounded-[10px] border border-border overflow-hidden flex items-center justify-center",
            resolved && !broken ? "bg-white" : "bg-muted/40",
            compact ? "w-9 h-9" : "w-10 h-10",
          )}
        >
          {resolved && !broken ? (
            <img
              src={resolved}
              alt="Logo preview"
              onError={() => setBroken(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <ImageIcon size={16} className="text-muted-foreground" />
          )}
        </div>

        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Paste logo link (https://...) or upload"
          className={cn(
            "flex-1 min-w-0 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground focus:outline-none focus:border-primary",
            compact ? "h-9" : "h-10",
          )}
        />

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
          onChange={handleFile}
          className="hidden"
        />

        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "shrink-0 px-3 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-primary/10 disabled:opacity-50",
            compact ? "h-9" : "h-10",
          )}
        >
          {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
          {uploading ? "Uploading..." : "Upload"}
        </button>

        {value.trim() && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Remove logo"
            title="Remove logo"
            className={cn(
              "shrink-0 px-2 rounded-[10px] border-[3px] border-rose-500/50 bg-transparent text-rose-600 dark:text-rose-400 inline-flex items-center justify-center cursor-pointer hover:bg-rose-500/10",
              compact ? "h-9" : "h-10",
            )}
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
