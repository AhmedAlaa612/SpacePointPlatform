import { getMascotById } from "@/lib/mascots";
import { cn } from "@/lib/utils";

/**
 * Static center-frame crop of a mascot's `-bust` sheet (or full-body sheet
 * if no `-bust` exists). Renders directly with no circle, border, or box.
 */
export function MascotAvatar({
  mascotId,
  size = 36,
  className,
  alt,
}: {
  mascotId?: string | null;
  size?: number;
  className?: string;
  alt?: string;
}) {
  const mascot = getMascotById(mascotId);
  if (!mascot) return null;

  return (
    <span
      role={alt ? "img" : undefined}
      aria-label={alt}
      aria-hidden={alt ? undefined : true}
      className={cn("inline-block shrink-0 select-none", className)}
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${mascot.bustDirections})`,
        backgroundSize: "300% 300%",
        backgroundPosition: "50% 50%",
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}
