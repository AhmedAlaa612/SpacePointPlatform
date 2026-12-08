import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Plus, Search, User as UserIcon, X } from "lucide-react"
import { getClientIndividualsApi } from "@/api/inventory"
import { ClientFormModal } from "@/components/inventory/ClientFormModal"

export interface ClientPickerSelection {
  kind: "individual"
  contact_id: string | null
  organization_id: string | null
  name: string
  email: string | null
  phone: string | null
  organization_name: string | null
  trn: string | null
}

interface ClientPickerFieldProps {
  label?: string
  selected: ClientPickerSelection | null
  onSelect: (client: ClientPickerSelection | null) => void
}

export function ClientPickerField({
  label = "Client",
  selected,
  onSelect,
}: ClientPickerFieldProps) {
  const { data: clients = [] } = useQuery({
    queryKey: ["inv-clients-individuals", "clients-only"],
    queryFn: () => getClientIndividualsApi({ clients_only: true }),
  })

  const [query, setQuery] = useState("")
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [createModalOpen, setCreateModalOpen] = useState(false)

  const options = useMemo<ClientPickerSelection[]>(
    () =>
      clients.map((p) => ({
        kind: "individual",
        contact_id: p.id,
        organization_id: p.organization_id ?? null,
        name: p.full_name,
        email: p.email ?? null,
        phone: p.primary_phone_e164 ?? p.whatsapp_e164 ?? null,
        organization_name: p.organization_name ?? null,
        trn: p.trn ?? null,
      })),
    [clients],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options.slice(0, 25)
    return options
      .filter((c) =>
        `${c.name} ${c.email ?? ""} ${c.phone ?? ""} ${c.organization_name ?? ""} ${c.trn ?? ""}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 25)
  }, [options, query])

  return (
    <div className="flex flex-col gap-1.5 relative">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {label}
        </span>
        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="h-7 px-2.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-[11px] font-bold inline-flex items-center gap-1 hover:bg-primary/10 cursor-pointer"
        >
          <Plus size={12} /> Client
        </button>
      </div>

      {selected ? (
        <div className="min-h-10 px-3 py-2 bg-background border border-primary/60 rounded-[10px] flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <UserIcon size={14} className="text-primary shrink-0" />
            <span className="font-semibold text-foreground">{selected.name}</span>
            {selected.email && <span className="text-muted-foreground">{selected.email}</span>}
          </div>
          <button
            type="button"
            onClick={() => {
              onSelect(null)
              setQuery("")
            }}
            aria-label="Clear selected client"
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
            onBlur={() => setTimeout(() => setDropdownOpen(false), 160)}
            onChange={(e) => {
              setQuery(e.target.value)
              setDropdownOpen(true)
            }}
            placeholder="Search clients..."
            className="w-full h-10 pl-8 pr-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
          />
          {dropdownOpen && (
            <div className="absolute z-30 mt-1 w-full max-h-52 overflow-y-auto rounded-[10px] border border-border bg-card shadow-lg p-1 flex flex-col gap-0.5">
              {filtered.map((c) => (
                <button
                  key={c.contact_id ?? c.name}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelect(c)
                    setDropdownOpen(false)
                    setQuery("")
                  }}
                  className="text-left px-2.5 py-2 rounded-[8px] text-xs text-foreground hover:bg-muted flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <UserIcon size={12} className="text-primary shrink-0" />
                    {c.name}
                  </span>
                  <span className="text-muted-foreground">{c.email || c.phone || "Client"}</span>
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  No matching clients. Click &quot;+ Client&quot; above to add one.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {createModalOpen && (
        <ClientFormModal
          client={null}
          onClose={() => setCreateModalOpen(false)}
          onSaved={(_id, created) => {
            onSelect({
              kind: "individual",
              contact_id: created.id,
              organization_id: created.organization_id ?? null,
              name: created.full_name,
              email: created.email ?? null,
              phone: created.primary_phone_e164 ?? created.whatsapp_e164 ?? null,
              organization_name: created.organization_name ?? null,
              trn: created.trn ?? null,
            })
            setDropdownOpen(false)
            setQuery("")
          }}
        />
      )}
    </div>
  )
}
