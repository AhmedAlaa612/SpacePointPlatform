import { resolveText } from "../../engine/bilingual";
import type { BlockRenderProps } from "./types";

/**
 * Gold-standard reference block: Heading & Rich Text.
 * Provides clean editorial rhythm and clear section hierarchy with zero clutter.
 */
export function HeadingTextBlock({ block, lang, mode }: BlockRenderProps) {
  const level = String(block.config?.level || "h2");
  const title = resolveText(block.label, lang);
  const body = resolveText(block.description, lang);

  const headingClass =
    level === "h1"
      ? "text-3xl font-bold tracking-tight"
      : level === "h3"
        ? "text-lg font-semibold tracking-tight"
        : mode === "focused"
          ? "text-2xl font-bold tracking-tight"
          : "text-xl font-semibold tracking-tight";

  return (
    <div className="space-y-2 py-1">
      {title && (
        <div style={{ color: "var(--sp-form-text)" }} className={headingClass}>
          {title}
        </div>
      )}
      {body && (
        <p
          style={{ color: "var(--sp-form-muted)" }}
          className="text-sm leading-relaxed whitespace-pre-line"
        >
          {body}
        </p>
      )}
    </div>
  );
}
