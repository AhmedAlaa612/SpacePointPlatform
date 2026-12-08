import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from "@/types/pagination"

interface PaginationBarProps {
  page: number
  pageSize: number
  total: number
  totalPages?: number
  onPageChange: (nextPage: number) => void
  onPageSizeChange?: (nextSize: number) => void
  pageSizeOptions?: readonly number[]
  itemLabel?: string
  isFetching?: boolean
  alwaysShow?: boolean
  className?: string
}

function buildPageNumbers(current: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1)
  }
  const pages: Array<number | "ellipsis"> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(totalPages - 1, current + 1)

  if (start > 2) pages.push("ellipsis")
  for (let p = start; p <= end; p++) pages.push(p)
  if (end < totalPages - 1) pages.push("ellipsis")
  pages.push(totalPages)
  return pages
}

export function PaginationBar({
  page,
  pageSize,
  total,
  totalPages: totalPagesProp,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  itemLabel = "items",
  isFetching = false,
  alwaysShow = false,
  className,
}: PaginationBarProps) {
  const safeSize = Math.max(1, pageSize || DEFAULT_PAGE_SIZE)
  const totalPages = Math.max(1, totalPagesProp ?? Math.ceil(total / safeSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const minOption = Math.min(...pageSizeOptions)

  if (!alwaysShow && total <= minOption && safePage === 1 && safeSize === minOption) {
    return null
  }
  if (total === 0 && !alwaysShow) {
    return null
  }

  const from = total === 0 ? 0 : (safePage - 1) * safeSize + 1
  const to = Math.min(safePage * safeSize, total)
  const pageNumbers = buildPageNumbers(safePage, totalPages)

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 flex-wrap pt-2 text-xs text-muted-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span className="tabular-nums">
          {total === 0
            ? `No ${itemLabel}`
            : `Showing ${from}–${to} of ${total} ${itemLabel}`}
        </span>
        {isFetching && (
          <span className="text-[11px] font-semibold text-primary">Updating...</span>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Rows</span>
            <select
              value={safeSize}
              onChange={(e) => {
                const next = Number(e.target.value) || DEFAULT_PAGE_SIZE
                onPageSizeChange(next)
                onPageChange(1)
              }}
              aria-label="Rows per page"
              className="h-8 px-2 rounded-[10px] border border-border bg-card text-foreground text-xs font-semibold tabular-nums focus:outline-none focus:border-primary cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1 || isFetching}
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] border border-border bg-card text-foreground font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft size={14} /> Prev
          </button>

          {pageNumbers.map((entry, idx) =>
            entry === "ellipsis" ? (
              <span
                key={`e-${idx}`}
                className="px-1.5 text-muted-foreground select-none"
              >
                ...
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                disabled={isFetching}
                onClick={() => onPageChange(entry)}
                className={cn(
                  "h-8 min-w-8 px-2 rounded-[10px] text-xs font-semibold tabular-nums cursor-pointer transition-colors",
                  entry === safePage
                    ? "border-[3px] border-primary bg-transparent text-primary"
                    : "border border-border bg-card text-foreground hover:bg-muted",
                )}
              >
                {entry}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= totalPages || isFetching}
            onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] border border-border bg-card text-foreground font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Next <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
