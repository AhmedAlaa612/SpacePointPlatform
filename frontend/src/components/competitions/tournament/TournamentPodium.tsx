/** Concept 1 Architectural Podium Banner using SpacePoint's native .sp-wireframe-header
 * token (--sp-header-bg) + /space-logo-white.png watermark.
 * 1st, 2nd, and 3rd Place all render cleanly floating with animated Lottie awards
 * (trophy, silver coin, bronze coin) and no outer rectangles or rubric point badges. */
import { Trophy } from "lucide-react"
import type { TournamentFormat, TournamentPodium } from "@/api/tournaments"
import { LottieAnimation } from "@/components/ui/LottieAnimation"

interface TournamentPodiumProps {
  podium: TournamentPodium
  format: TournamentFormat
}

export function TournamentPodiumBanner({ podium, format }: TournamentPodiumProps) {
  if (podium.mode === "none" || !podium.first) return null

  return (
    <div className="sp-wireframe-header relative overflow-hidden rounded-[10px] p-5 sm:p-6 space-y-5">
      <img
        src="/space-logo-white.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none absolute bottom-0 right-6 w-48 sm:w-60 opacity-10"
      />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/80">
          <Trophy size={15} className="text-white" />
          <span>{podium.mode === "full" ? "Tournament Podium" : "Tournament Champion"}</span>
        </div>
        <span className="px-2.5 py-1 text-xs font-bold rounded-[10px] bg-white/15 text-white">
          {format === "cup"
            ? podium.mode === "full"
              ? "Top 3 Finalized"
              : "Winner Decided"
            : "Live Standings Top 3"}
        </span>
      </div>

      {podium.mode === "winner_only" ? (
        <div className="relative z-10 py-2 flex flex-col items-center text-center gap-1.5">
          <LottieAnimation
            src="/animations/trophy.lottie"
            className="w-24 h-24"
            ariaLabel="First place trophy"
          />
          <div className="text-xs font-bold uppercase tracking-widest text-white/70">
            1st Place
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {podium.first.team_name}
          </div>
        </div>
      ) : (
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-6 items-end py-2">
          {/* 2nd Place */}
          {podium.second && (
            <div className="order-2 sm:order-1 flex flex-col items-center text-center gap-1.5">
              <LottieAnimation
                src="/animations/silver-coin.lottie"
                className="w-20 h-20"
                ariaLabel="Second place silver coin"
              />
              <div className="text-xs font-bold uppercase tracking-widest text-white/70">
                2nd Place
              </div>
              <div className="text-lg font-bold leading-snug text-white">
                {podium.second.team_name}
              </div>
            </div>
          )}

          {/* 1st Place */}
          <div className="order-1 sm:order-2 flex flex-col items-center text-center gap-1.5 sm:pb-2">
            <LottieAnimation
              src="/animations/trophy.lottie"
              className="w-24 h-24"
              ariaLabel="First place trophy"
            />
            <div className="text-xs font-bold uppercase tracking-widest text-white/75">
              1st Place
            </div>
            <div className="text-2xl font-bold tracking-tight leading-snug text-white">
              {podium.first.team_name}
            </div>
          </div>

          {/* 3rd Place */}
          {podium.third && (
            <div className="order-3 flex flex-col items-center text-center gap-1.5">
              <LottieAnimation
                src="/animations/bronze-coin.lottie"
                className="w-20 h-20"
                ariaLabel="Third place bronze coin"
              />
              <div className="text-xs font-bold uppercase tracking-widest text-white/70">
                3rd Place
              </div>
              <div className="text-lg font-bold leading-snug text-white">
                {podium.third.team_name}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
