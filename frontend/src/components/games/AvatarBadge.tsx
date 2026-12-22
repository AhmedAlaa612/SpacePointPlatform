import { cn } from "@/lib/utils"
import { AVATAR_ICON_BY_KEY, MASCOT_BY_KEY } from "./avatarPresets"

/** One shared avatar visual, everywhere a participant's avatar shows up —
 * lobby roster, instructor roster grid, leaderboard rows, podium, the
 * picker grid itself. Mascots render cleanly floating with NO circle border
 * or background fill; legacy icon/initial fallbacks retain the circle. */

const SIZE_CLASS: Record<number, string> = {
  32: "w-8 h-8",
  44: "w-11 h-11",
  56: "w-14 h-14",
  64: "w-16 h-16",
  96: "w-24 h-24",
  132: "w-[132px] h-[132px]",
}
const ICON_SIZE: Record<number, number> = { 32: 16, 44: 22, 56: 26, 64: 30, 96: 46, 132: 64 }
const TEXT_SIZE: Record<number, string> = {
  32: "text-xs",
  44: "text-sm",
  56: "text-lg",
  64: "text-xl",
  96: "text-2xl",
  132: "text-4xl",
}

export function MascotPortrait({
  directions,
  label,
  scale = 1,
  className,
}: {
  directions: string
  label: string
  scale?: number
  className?: string
}) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("block w-full h-full bg-no-repeat", className)}
      style={{
        backgroundImage: `url(${directions})`,
        backgroundSize: "300% 300%",
        backgroundPosition: "50% 50%",
        transform: scale !== 1 ? `scale(${scale})` : undefined,
        transformOrigin: "center center",
      }}
    />
  )
}

export function AvatarBadge({
  avatar,
  nickname,
  size = 44,
}: {
  avatar: string | null | undefined
  nickname: string
  size?: 32 | 44 | 56 | 64 | 96 | 132
}) {
  const mascot = avatar ? MASCOT_BY_KEY[avatar] : undefined
  if (mascot) {
    return (
      <div className={cn("flex-none flex items-center justify-center", SIZE_CLASS[size])}>
        <MascotPortrait directions={mascot.directions} label={mascot.label} scale={mascot.scale} />
      </div>
    )
  }

  const Icon = avatar ? AVATAR_ICON_BY_KEY[avatar] : undefined
  return (
    <div
      className={cn(
        "flex-none rounded-full flex items-center justify-center border border-primary/30 bg-primary/10 text-primary font-display font-bold overflow-hidden",
        SIZE_CLASS[size],
      )}
    >
      {Icon ? (
        <Icon size={ICON_SIZE[size]} />
      ) : (
        <span className={TEXT_SIZE[size]}>{(nickname[0] ?? "?").toUpperCase()}</span>
      )}
    </div>
  )
}
