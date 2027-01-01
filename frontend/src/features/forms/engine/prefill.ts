import type { FormBlock } from "../schema/types";

export interface AttributionParams {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  referrer?: string;
}

export function extractPrefillAndAttribution(
  blocks: FormBlock[],
  search: string,
  allowPrefill = true
): { answers: Record<string, unknown>; attribution: AttributionParams } {
  const params = new URLSearchParams(search);
  const attribution: AttributionParams = {
    utm_source: params.get("utm_source") || undefined,
    utm_medium: params.get("utm_medium") || undefined,
    utm_campaign: params.get("utm_campaign") || undefined,
    referrer: typeof document !== "undefined" && document.referrer ? document.referrer : undefined,
  };

  const answers: Record<string, unknown> = {};
  if (!allowPrefill) return { answers, attribution };

  for (const block of blocks) {
    const candidateKeys = [block.prefill_param, block.key].filter(Boolean) as string[];
    for (const key of candidateKeys) {
      const val = params.get(key);
      if (val !== null && val !== "") {
        answers[block.id] = block.type === "multi_select" ? val.split(",") : val;
        break;
      }
    }
  }
  return { answers, attribution };
}

export function getOrCreateSessionKey(slug: string): string {
  const storageKey = `sp_form_sk_${slug}`;
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing && existing.length >= 8) return existing;
    const created = `sk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `sk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}
