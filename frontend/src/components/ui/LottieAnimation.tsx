/** Shared Lottie animation primitive powered by @lottiefiles/dotlottie-react.
 * Store `.lottie` / `.json` assets in `frontend/public/animations/` and reference
 * them by path, e.g. `<LottieAnimation src="/animations/trophy.lottie" className="w-20 h-20" />`. */
import { DotLottieReact } from "@lottiefiles/dotlottie-react"

export interface LottieAnimationProps {
  src: string
  loop?: boolean
  autoplay?: boolean
  speed?: number
  className?: string
  ariaLabel?: string
}

export function LottieAnimation({
  src,
  loop = true,
  autoplay = true,
  speed = 1,
  className = "w-16 h-16",
  ariaLabel,
}: LottieAnimationProps) {
  return (
    <div
      className={`inline-flex items-center justify-center shrink-0 ${className}`.trim()}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    >
      <DotLottieReact
        src={src}
        loop={loop}
        autoplay={autoplay}
        speed={speed}
        className="w-full h-full"
      />
    </div>
  )
}
