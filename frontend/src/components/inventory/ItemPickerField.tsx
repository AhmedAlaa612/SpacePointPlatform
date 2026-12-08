import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Plus, Search, X } from "lucide-react"
import { getItemsApi } from "@/api/inventory"
import { ItemModal } from "@/pages/operations/inventory/Catalog"
import type { Item } from "@/types/inventory"

interface ItemPickerFieldProps {
  label?: string
  value: string
  onChange: (itemId: string, item: Item | null) => void
  allowNone?: boolean
  noneLabel?: string
}

export function ItemPickerField({
  label = "Linked Catalogue Item",
  value,
  onChange,
  allowNone = true,
  noneLabel = "None (no inventory ledger link)",
}: ItemPickerFieldProps) {
  const { data: items = [] } = useQuery({
    queryKey: ["inv-items"],
    queryFn: () => getItemsApi(),
  })

  const [query, setQuery] = useState("")
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [addItemOpen, setAddItemOpen] = useState(false)

  const selectedItem = useMemo(
    () => items.find((i) => i.id === value) ?? null,
    [items, value],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items.slice(0, 30)
    return items
      .filter((i) =>
        `${i.name} ${i.category} ${i.subcategory ?? ""}`.toLowerCase().includes(q),
      )
      .slice(0, 30)
  }, [items, query])

  return (
    <div className="flex flex-col gap-1.5 relative">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {label}
        </span>
        <button
          type="button"
          onClick={() => setAddItemOpen(true)}
          className="h-7 px-2.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus size={12} /> Add Item
        </button>
      </div>

      {/* Selected pill or search box */}
      {selectedItem ? (
        <div className="h-10 px-3 bg-background border border-primary/60 rounded-[10px] flex items-center justify-between gap-2 text-sm">
          <span className="text-foreground font-medium">
            {selectedItem.name}{" "}
            <span className="text-xs text-muted-foreground capitalize">
              ({selectedItem.category}
              {selectedItem.subcategory ? ` / ${selectedItem.subcategory}` : ""})
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              onChange("", null)
              setQuery("")
            }}
            aria-label="Clear selected item"
            className="text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
          />
          <input
            type="text"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value)
              setDropdownOpen(true)
            }}
            placeholder="Search inventory items..."
            className="w-full h-10 pl-8 pr-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
          {dropdownOpen && (
            <div className="absolute z-30 mt-1 w-full max-h-52 overflow-y-auto rounded-[10px] border border-border bg-card shadow-lg p-1 flex flex-col gap-0.5">
              {allowNone && (
                <button
                  type="button"
                  onClick={() => {
                    onChange("", null)
                    setDropdownOpen(false)
                    setQuery("")
                  }}
                  className="text-left px-2.5 py-2 rounded-[8px] text-xs text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  {noneLabel}
                </button>
              )}
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onChange(item.id, item)
                    setDropdownOpen(false)
                    setQuery("")
                  }}
                  className="text-left px-2.5 py-2 rounded-[8px] text-xs text-foreground hover:bg-muted flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-medium">{item.name}</span>
                  <span className="text-muted-foreground capitalize">
                    {item.category}
                    {item.subcategory ? ` / ${item.subcategory}` : ""}
                  </span>
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  No matching items. Click "+ Add Item" above to create one.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {addItemOpen && (
        <ItemModal
          onClose={() => setAddItemOpen(false)}
          onCreated={(created) => {
            onChange(created.id, created)
            setDropdownOpen(false)
            setQuery("")
          }}
        />
      )}
    </div>
  )
}
