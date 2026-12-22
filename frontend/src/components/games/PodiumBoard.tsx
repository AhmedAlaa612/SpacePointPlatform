import { Trophy } from "lucide-react"
import { cn } from "@/lib/utils"
import { LottieAnimation } from "@/components/ui/LottieAnimation"
import { AvatarBadge } from "./AvatarBadge"

/** Final standings — podium blocks for the top 3 with tournament Lottie awards
 * (trophy, silver coin, bronze coin), plus a ranked list for everyone else.
 * Shared between the instructor's projected screen, Nebula embedded live game
 * slide, and each student's own phone. Left-to-right visual order: 2nd, 1st, 3rd. */

export interface PodiumEntry {
  participant_id: string
  nickname: string
  avatar: string | null
  score: number
}

// Indexed by rank (0 = 1st, 1 = 2nd, 2 = 3rd)
const PODIUM_HEIGHTS = ["h-36", "h-28", "h-20"]
const PODIUM_AWARDS = [
  { src: "/animations/trophy.lottie", size: "w-16 h-16", label: "First place trophy" },
  { src: "/animations/silver-coin.lottie", size: "w-12 h-12", label: "Second place silver coin" },
  { src: "/animations/bronze-coin.lottie", size: "w-12 h-12", label: "Third place bronze coin" },
]
const PODIUM_ORDER = [1, 0, 2] // visual left-to-right: 2nd, 1st, 3rd

export function PodiumBoard({
  entries,
  ownParticipantId,
  revealedNames,
}: {
  entries: PodiumEntry[]
  ownParticipantId?: string
  revealedNames?: Record<string, string>
}) {
  const top3 = entries.slice(0, 3)
  const rest = entries.slice(3)

  const label = (e: PodiumEntry) => revealedNames?.[e.participant_id] ?? e.nickname

  return (
    <div className="flex flex-col gap-6">
      {top3.length > 0 && (
        <div className="flex items-end justify-center gap-3">
          {PODIUM_ORDER.filter((i) => top3[i]).map((i) => {
            const entry = top3[i]
            const isMe = entry.participant_id === ownParticipantId
            const award = PODIUM_AWARDS[i]
            return (
              <div key={entry.participant_id} className="flex flex-col items-center gap-2 w-28">
                <LottieAnimation
                  src={award.src}
                  className={award.size}
                  ariaLabel={award.label}
                />
                <AvatarBadge
                  avatar={entry.avatar}
                  nickname={label(entry)}
                  size={i === 0 ? 64 : 56}
                />
                <p className={cn("text-xs font-semibold w-full text-center leading-snug break-words", isMe && "text-primary")}>
                  {label(entry)}{isMe && " (you)"}
                </p>
                <p className="font-display text-sm font-bold tabular-nums">{entry.score}</p>
                <div
                  className={cn(
                    "w-full rounded-t-[10px] border-2 flex items-start justify-center pt-2",
                    PODIUM_HEIGHTS[i],
                    isMe
                      ? "border-primary bg-primary/10"
                      : i === 0
                        ? "border-primary/70 bg-card"
                        : "border-border bg-card",
                  )}
                >
                  <span className="font-display text-lg font-extrabold text-muted-foreground tabular-nums">
                    {i + 1}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {rest.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {rest.map((entry, i) => {
            const isMe = entry.participant_id === ownParticipantId
            return (
              <div
                key={entry.participant_id}
                className={cn(
                  "flex items-center gap-3 rounded-[10px] border p-3",
                  isMe ? "border-primary/40 bg-primary/5" : "border-border bg-card",
                )}
              >
                <span className="w-6 text-center text-sm font-bold text-muted-foreground tabular-nums">
                  {i + 4}
                </span>
                <AvatarBadge avatar={entry.avatar} nickname={label(entry)} size={32} />
                <span className="flex-1 text-sm font-medium">
                  {label(entry)}
                  {isMe && <span className="ml-1.5 font-normal text-muted-foreground">(you)</span>}
                </span>
                <span className="font-display font-bold text-sm tabular-nums">{entry.score}</span>
              </div>
            )
          })}
        </div>
      )}

      {entries.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <Trophy className="size-8" /> No one scored any points.
        </div>
      )}
    </div>
  )
}
