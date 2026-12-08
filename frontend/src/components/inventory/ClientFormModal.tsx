import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  createClientIndividualApi,
  updateClientIndividualApi,
} from "@/api/inventory"
import { useToast } from "@/components/ui/toast"
import { CountrySelect } from "@/components/ui/CountrySelect"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"
import type { ClientIndividual, ClientIndividualDetail } from "@/types/inventory"

function errMsg(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export function ClientFormModal({
  client,
  onClose,
  onSaved,
}: {
  client: ClientIndividual | null
  onClose: () => void
  onSaved: (id: string, saved: ClientIndividualDetail) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const isEdit = Boolean(client)

  const [fullName, setFullName] = useState(client?.full_name ?? "")
  const [organizationName, setOrganizationName] = useState(client?.organization_name ?? "")
  const [email, setEmail] = useState(client?.email ?? "")
  const [phone, setPhone] = useState(client?.primary_phone_e164 ?? "")
  const [whatsapp, setWhatsapp] = useState(client?.whatsapp_e164 ?? "")
  const [country, setCountry] = useState(client?.country ?? "United Arab Emirates")
  const [city, setCity] = useState(client?.city ?? "")
  const [trn, setTrn] = useState(client?.trn ?? "")
  const [billingAddress, setBillingAddress] = useState(client?.billing_address ?? "")
  const [notes, setNotes] = useState(client?.notes ?? "")
  const [clientStage, setClientStage] = useState<"lead" | "client">(
    client?.is_lead ? "lead" : "client",
  )
  const [error, setError] = useState("")

  const mut = useMutation({
    mutationFn: () => {
      if (fullName.trim().length < 2) {
        throw new Error("Client name must be at least 2 characters")
      }
      if (isEdit && client) {
        return updateClientIndividualApi({
          id: client.id,
          full_name: fullName.trim(),
          organization_name: organizationName.trim() || null,
          email: email.trim() || null,
          primary_phone_e164: phone.trim() || null,
          whatsapp_e164: whatsapp.trim() || null,
          country: country.trim() || null,
          city: city.trim() || null,
          trn: trn.trim() || null,
          billing_address: billingAddress.trim() || null,
          notes: notes.trim() || null,
          client_stage: clientStage,
        })
      }
      return createClientIndividualApi({
        full_name: fullName.trim(),
        organization_name: organizationName.trim() || null,
        email: email.trim() || null,
        primary_phone_e164: phone.trim() || null,
        whatsapp_e164: whatsapp.trim() || null,
        country: country.trim() || null,
        city: city.trim() || null,
        trn: trn.trim() || null,
        billing_address: billingAddress.trim() || null,
        notes: notes.trim() || null,
        client_stage: clientStage,
      })
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      qc.invalidateQueries({ queryKey: ["inv-clients-individuals"] })
      qc.invalidateQueries({ queryKey: ["inv-client-individual", saved.id] })
      toast.success(isEdit ? "Client updated" : "Client added")
      onSaved(saved.id, saved)
      onClose()
    },
    onError: (e) => setError(errMsg(e, "Could not save client")),
  })

  return (
    <Modal
      title={isEdit ? `Edit Client — ${client?.full_name}` : "Add Client"}
      onClose={onClose}
      maxWidth="sm:max-w-2xl max-w-2xl"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Account Label
          </span>
          <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5">
            {(["client", "lead"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setClientStage(st)}
                className={`h-7 px-3 rounded-[8px] text-xs font-semibold capitalize cursor-pointer ${
                  clientStage === st
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Client Name *">
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name or company name"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Organization / Company">
            <input
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              placeholder="Organization name"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Phone">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+971 50 000 0000"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="WhatsApp">
            <input
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="+971 50 000 0000"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="UAE TRN">
            <input
              value={trn}
              onChange={(e) => setTrn(e.target.value)}
              placeholder="100XXXXXXXXX003"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Country">
            <CountrySelect value={country} onChange={setCountry} />
          </Field>
          <Field label="City">
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Sharjah / Dubai"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        <Field label="Billing Address">
          <textarea
            rows={2}
            value={billingAddress}
            onChange={(e) => setBillingAddress(e.target.value)}
            placeholder="Street, building, emirate, country"
            className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>

        <Field label="Notes">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Commercial terms, preferences, or notes"
            className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mut.mutate()
          }}
          loading={mut.isPending}
          label={isEdit ? "Save Changes" : "Add Client"}
        />
      </div>
    </Modal>
  )
}
