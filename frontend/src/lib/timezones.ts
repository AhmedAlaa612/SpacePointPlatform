/** Event timeline timezone helpers.
 *
 * Events are authored in one timezone (UAE by default) and visitors see that
 * timezone called out underneath the timeline. The picker prefers the full
 * IANA list exposed by `Intl.supportedValuesOf`, with a curated fallback for
 * engines that don't implement it.
 */

export const DEFAULT_EVENT_TIMEZONE = "Asia/Dubai"

const FALLBACK_TIMEZONES = [
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Muscat",
  "Asia/Qatar",
  "Asia/Kuwait",
  "Asia/Bahrain",
  "Africa/Cairo",
  "Asia/Amman",
  "Africa/Casablanca",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Asia/Kolkata",
  "Asia/Karachi",
  "Asia/Dhaka",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
]

function getOffsetLabel(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "shortOffset",
    }).formatToParts(new Date())
    return parts.find((part) => part.type === "timeZoneName")?.value || ""
  } catch {
    return ""
  }
}

let cachedOptions: { value: string; label: string }[] | null = null

export function getEventTimezoneOptions(): { value: string; label: string }[] {
  if (cachedOptions) return cachedOptions

  let supported: string[] = []
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    supported = intl.supportedValuesOf?.("timeZone") || []
  } catch {
    supported = []
  }

  const all = Array.from(
    new Set([DEFAULT_EVENT_TIMEZONE, ...FALLBACK_TIMEZONES, ...supported]),
  )
  const rest = all.filter((zone) => zone !== DEFAULT_EVENT_TIMEZONE).sort()

  cachedOptions = [DEFAULT_EVENT_TIMEZONE, ...rest].map((value) => {
    const offset = getOffsetLabel(value)
    if (value === DEFAULT_EVENT_TIMEZONE) {
      return { value, label: `Asia/Dubai — UAE (${offset || "GMT+4"})` }
    }
    return { value, label: offset ? `${value} (${offset})` : value }
  })
  return cachedOptions
}
