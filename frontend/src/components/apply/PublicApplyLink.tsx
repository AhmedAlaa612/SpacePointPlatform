import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { getPublicWebsiteConfig } from "@/api/websiteConfig"

type ApplyTrack = "intern" | "instructor"

/**
 * Renders a CTA link to the intern or instructor application page, appending
 * the invite code configured in Website Management only when non-empty.
 */
export function PublicApplyLink({
  track,
  className,
  children,
}: {
  track: ApplyTrack
  className: string
  children: ReactNode
}) {
  const { data: config } = useQuery({
    queryKey: ["public-website-config"],
    queryFn: getPublicWebsiteConfig,
    staleTime: 60_000,
  })

  const rawCode =
    track === "intern" ? config?.intern_invite_code : config?.instructor_invite_code
  const code = rawCode?.trim() || undefined

  if (track === "intern") {
    return code ? (
      <Link to="/apply/intern/$code" params={{ code }} className={className}>
        {children}
      </Link>
    ) : (
      <Link to="/apply/intern" className={className}>
        {children}
      </Link>
    )
  }

  return code ? (
    <Link to="/apply/instructor/$code" params={{ code }} className={className}>
      {children}
    </Link>
  ) : (
    <Link to="/apply/instructor" className={className}>
      {children}
    </Link>
  )
}
