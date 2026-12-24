/**
 * Whether costs and margins stand open on this device (CostDetails). They
 * start closed, because the screen at the counter is read by customers too;
 * whoever opens them at a desk finds them open the next time. Kept in
 * localStorage, cleared with the rest at sign-out (src/lib/device-data.ts).
 * Every access is wrapped: storage can be missing, full, or throw.
 */

export const COSTS_OPEN_KEY = "bicii.costs-open.v1";
/** Fired on window when this tab changes it (the `storage` event covers other tabs). */
const CHANGED = "bicii:costs-open";

export function readCostsOpen(): boolean {
  try {
    return window.localStorage.getItem(COSTS_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCostsOpen(open: boolean): void {
  if (readCostsOpen() === open) return;
  try {
    if (open) window.localStorage.setItem(COSTS_OPEN_KEY, "1");
    else window.localStorage.removeItem(COSTS_OPEN_KEY);
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    // Not kept: it opens for this visit only.
  }
}

export function subscribeCostsOpen(changed: () => void): () => void {
  window.addEventListener(CHANGED, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener("storage", changed);
  };
}
