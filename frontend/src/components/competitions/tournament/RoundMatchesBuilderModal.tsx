/** Interactive "+ Add Round Matches" Card Pairing Builder Modal using native
 * SpacePoint Tailwind tokens. Any team already placed on another card in this
 * round is automatically excluded from all other cards. */
import { useEffect, useMemo, useState } from "react"
import { Plus, Shuffle, Trash2, X } from "lucide-react"
import type { TournamentTeamOption } from "@/api/tournaments"

interface PairingCard {
  id: number
  teamA: string
  teamB: string
}

interface RoundMatchesBuilderModalProps {
  open: boolean
  nextRoundNumber: number
  teams: TournamentTeamOption[]
  playedPairs: [string, string][]
  isSaving: boolean
  onClose: () => void
  onSubmit: (payload: {
    round_number: number
    round_label: string
    pairings: { team_a_id: string; team_b_id: string }[]
  }) => void
}

export function RoundMatchesBuilderModal({
  open,
  nextRoundNumber,
  teams,
  playedPairs,
  isSaving,
  onClose,
  onSubmit,
}: RoundMatchesBuilderModalProps) {
  const [roundNumber, setRoundNumber] = useState(nextRoundNumber)
  const [roundLabel, setRoundLabel] = useState(`Round ${nextRoundNumber}`)
  const [cards, setCards] = useState<PairingCard[]>([])

  useEffect(() => {
    if (!open) return
    setRoundNumber(nextRoundNumber)
    setRoundLabel(`Round ${nextRoundNumber}`)
    const initialCount = Math.max(1, Math.floor(teams.length / 2))
    setCards(
      Array.from({ length: initialCount }, (_, idx) => ({
        id: idx + 1,
        teamA: "",
        teamB: "",
      })),
    )
  }, [open, nextRoundNumber, teams.length])

  const playedSet = useMemo(() => {
    const s = new Set<string>()
    for (const [a, b] of playedPairs) {
      s.add(a < b ? `${a}:${b}` : `${b}:${a}`)
    }
    return s
  }, [playedPairs])

  const selectedIds = useMemo(() => {
    const s = new Set<string>()
    for (const c of cards) {
      if (c.teamA) s.add(c.teamA)
      if (c.teamB) s.add(c.teamB)
    }
    return s
  }, [cards])

  if (!open) return null

  const availableForSlot = (currentVal: string) =>
    teams.filter((t) => t.id === currentVal || !selectedIds.has(t.id))

  const hasPlayedBefore = (a: string, b: string) => {
    if (!a || !b) return false
    return playedSet.has(a < b ? `${a}:${b}` : `${b}:${a}`)
  }

  const updateSlot = (cardId: number, side: "teamA" | "teamB", value: string) => {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, [side]: value } : c)),
    )
  }

  const addCard = () => {
    setCards((prev) => [...prev, { id: Date.now(), teamA: "", teamB: "" }])
  }

  const removeCard = (cardId: number) => {
    setCards((prev) => prev.filter((c) => c.id !== cardId))
  }

  const autoFillRemaining = () => {
    const used = new Set<string>()
    for (const c of cards) {
      if (c.teamA) used.add(c.teamA)
      if (c.teamB) used.add(c.teamB)
    }
    const pool = teams.map((t) => t.id).filter((id) => !used.has(id))
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }

    const takeBestOpponent = (firstId: string): string => {
      if (pool.length === 0) return ""
      const freshIdx = pool.findIndex((candidate) => !hasPlayedBefore(firstId, candidate))
      const pickIdx = freshIdx >= 0 ? freshIdx : 0
      return pool.splice(pickIdx, 1)[0] ?? ""
    }

    const updated = cards.map((c) => {
      let a = c.teamA
      let b = c.teamB
      if (!a && pool.length > 0) a = pool.shift() ?? ""
      if (!b && a && pool.length > 0) b = takeBestOpponent(a)
      return { ...c, teamA: a, teamB: b }
    })

    while (pool.length >= 2) {
      const a = pool.shift()!
      const b = takeBestOpponent(a)
      updated.push({ id: Date.now() + pool.length, teamA: a, teamB: b })
    }
    setCards(updated)
  }

  const validPairings = cards
    .filter((c) => c.teamA && c.teamB && c.teamA !== c.teamB)
    .map((c) => ({ team_a_id: c.teamA, team_b_id: c.teamB }))

  const remainingTeamsCount = teams.length - selectedIds.size

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-[10px] bg-card border border-border overflow-hidden">
        {/* Modal Header */}
        <div className="sp-wireframe-header px-5 py-4 flex items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-bold text-white">Add Round Matches</h3>
            <div className="text-xs text-white/75 tabular-nums">
              {selectedIds.size} of {teams.length} teams placed ({remainingTeamsCount} available)
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-[10px] border border-white/25 flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Round Number
                </label>
                <input
                  type="number"
                  min={1}
                  value={roundNumber}
                  onChange={(e) => {
                    const n = Math.max(1, Number(e.target.value) || 1)
                    setRoundNumber(n)
                    setRoundLabel(`Round ${n}`)
                  }}
                  className="w-24 h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Round Label
                </label>
                <input
                  type="text"
                  value={roundLabel}
                  onChange={(e) => setRoundLabel(e.target.value)}
                  className="w-48 h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={autoFillRemaining}
                disabled={remainingTeamsCount < 2}
                className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer disabled:opacity-40"
              >
                <Shuffle size={13} />
                <span>Auto-Fill Unpaired</span>
              </button>
              <button
                type="button"
                onClick={addCard}
                className="h-9 px-3.5 rounded-[10px] border border-border text-xs font-bold text-foreground inline-flex items-center gap-1.5 hover:bg-muted/30 cursor-pointer"
              >
                <Plus size={13} />
                <span>Add Card</span>
              </button>
            </div>
          </div>

          {/* Pairing Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {cards.map((card, index) => {
              const repeatWarn = hasPlayedBefore(card.teamA, card.teamB)
              const optionsA = availableForSlot(card.teamA)
              const optionsB = availableForSlot(card.teamB)

              return (
                <div
                  key={card.id}
                  className={`sp-subcard p-4 space-y-3 ${
                    repeatWarn ? "!border-rose-500" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="sp-wireframe-header px-2.5 py-0.5 text-xs font-bold rounded-[10px] tabular-nums">
                      Match {index + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      {repeatWarn && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded-[10px] bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          Repeat Matchup
                        </span>
                      )}
                      {cards.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeCard(card.id)}
                          className="p-1.5 rounded-[10px] text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          title="Remove match card"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <select
                      value={card.teamA}
                      onChange={(e) => updateSlot(card.id, "teamA", e.target.value)}
                      className="h-10 px-2.5 rounded-[10px] border border-border bg-background text-sm font-medium text-foreground"
                    >
                      <option value="">Select Team 1</option>
                      {optionsA.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>

                    <span className="px-2 py-1 text-xs font-bold rounded-[10px] bg-primary/15 text-primary">
                      VS
                    </span>

                    <select
                      value={card.teamB}
                      onChange={(e) => updateSlot(card.id, "teamB", e.target.value)}
                      className="h-10 px-2.5 rounded-[10px] border border-border bg-background text-sm font-medium text-foreground"
                    >
                      <option value="">Select Team 2</option>
                      {optionsB.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-border flex flex-wrap items-center justify-between gap-2 bg-card">
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            {validPairings.length} complete match{validPairings.length === 1 ? "" : "es"} ready
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-[10px] border border-border text-xs font-semibold text-foreground hover:bg-muted/30 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={validPairings.length === 0 || isSaving}
              onClick={() =>
                onSubmit({
                  round_number: roundNumber,
                  round_label: roundLabel.trim() || `Round ${roundNumber}`,
                  pairings: validPairings,
                })
              }
              className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-40"
            >
              {isSaving ? "Saving..." : `Add ${validPairings.length} Matches`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
