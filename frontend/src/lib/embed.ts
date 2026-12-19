/** YouTube/Vimeo URL → embeddable iframe src. Extracted out of
 * `pages/instructors/TrainingPlayer.tsx` (2026-09) so the Roadmap board's
 * task drawer can render a `video`-kind guideline the same way instructor
 * training videos already render — same "paste a URL, no upload" posture
 * (see docs/HANDOFF_LMS.md §11's video-upload decision). Falls back to the
 * original URL for a host this doesn't recognize; the caller decides
 * whether to iframe that anyway or offer it as a plain outbound link. */
// `modestbranding` drops the large YouTube logo watermark that otherwise
// sits over the paused/playing video; `rel=0` keeps the end-of-video
// screen to the same channel instead of unrelated recommendations.
// YouTube's embed terms don't allow removing the small logo in the
// control bar itself — this is as minimal as their API allows.
const YT_PARAMS = "modestbranding=1&rel=0";

export function toEmbedUrl(url: string): string {
  if (!url) return "";
  try {
    if (url.includes("youtu.be/")) {
      const id = url.split("youtu.be/")[1].split(/[?&/]/)[0];
      return `https://www.youtube.com/embed/${id}?${YT_PARAMS}`;
    }
    const ytMatch = url.match(/[?&]v=([^&]+)/);
    if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}?${YT_PARAMS}`;
    const ytShortOrLive = url.match(/youtube\.com\/(?:shorts|live)\/([^?&/]+)/i);
    if (ytShortOrLive) return `https://www.youtube.com/embed/${ytShortOrLive[1]}?${YT_PARAMS}`;
    if (url.includes("youtube.com/embed/")) {
      return `${url}${url.includes("?") ? "&" : "?"}${YT_PARAMS}`;
    }
    if (url.includes("player.vimeo.com/video/")) return url;
    const vimeoMatch = url.match(/vimeo\.com\/(?:manage\/videos\/)?(\d+)/i);
    if (vimeoMatch) return `https://player.vimeo.com/video/${vimeoMatch[1]}`;
    const loomMatch = url.match(/loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/i);
    if (loomMatch) return `https://www.loom.com/embed/${loomMatch[1]}`;
    const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([^/?&]+)/i);
    if (driveFileMatch) return `https://drive.google.com/file/d/${driveFileMatch[1]}/preview`;
    const driveOpenMatch = url.match(/drive\.google\.com\/open\?[^#]*id=([^&]+)/i);
    if (driveOpenMatch) return `https://drive.google.com/file/d/${driveOpenMatch[1]}/preview`;
    const wistiaMatch = url.match(/wistia\.com\/medias\/([a-zA-Z0-9]+)/i);
    if (wistiaMatch) return `https://fast.wistia.net/embed/iframe/${wistiaMatch[1]}`;
    const streamableMatch = url.match(/streamable\.com\/(?:e\/)?([a-zA-Z0-9]+)/i);
    if (streamableMatch) return `https://streamable.com/e/${streamableMatch[1]}`;
  } catch {
    /* ignore */
  }
  return url;
}

/** Whether `toEmbedUrl` recognized this as an embeddable host — the drawer
 * shows an iframe when true, a plain "open in new tab" link otherwise. */
export function isKnownEmbedHost(url: string): boolean {
  return /youtu\.be|youtube\.com|vimeo\.com|loom\.com|drive\.google\.com|wistia\.com|wistia\.net|streamable\.com/i.test(
    url,
  );
}
