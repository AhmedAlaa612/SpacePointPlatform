import { createContext, useContext } from "react";

/**
 * Optional mount point for portalled overlays (popovers, dropdowns, dialogs)
 * so they inherit scoped theme tokens from their surrounding container.
 */
export const PortalContainerContext = createContext<HTMLElement | null>(null);

export function usePortalContainer(): HTMLElement | null {
  return useContext(PortalContainerContext);
}
