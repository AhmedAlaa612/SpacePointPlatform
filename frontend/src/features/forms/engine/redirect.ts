/**
 * Normalizes a user-entered redirect URL so bare domains such as "facebook.com"
 * redirect externally instead of resolving relative to the current form URL.
 * Only http(s) URLs are allowed.
 */
export function normalizeRedirectUrl(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;

  let candidate: string;
  if (/^https?:\/\//i.test(raw)) {
    candidate = raw;
  } else if (raw.startsWith("//")) {
    candidate = `https:${raw}`;
  } else {
    // Reject explicit non-http(s) schemes (javascript:, data:, mailto:, etc.),
    // while allowing bare host:port values such as localhost:3000.
    if (
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) &&
      !/^[a-zA-Z0-9.-]+:\d+/.test(raw)
    ) {
      return null;
    }
    candidate = `https://${raw}`;
  }

  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}
