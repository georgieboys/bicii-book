/**
 * What is being typed as a note or diagnosis on a job, kept until it is added
 * or cancelled: Back and the edge swipe leave the job together with its sheet,
 * and a phone may drop the page while staff look something up. In
 * sessionStorage, so it is gone with the tab, and removed at sign-out
 * (src/lib/device-data.ts). Every access is wrapped: storage can be missing,
 * full, or throw.
 */

const PREFIX = "bicii.note-draft.v1:";
const keyOf = (workOrderId: string, kind: string) => `${PREFIX}${workOrderId}:${kind}`;

export function readNoteDraft(workOrderId: string, kind: string): string {
  try {
    return window.sessionStorage.getItem(keyOf(workOrderId, kind)) ?? "";
  } catch {
    return "";
  }
}

/** Keeps `text`; nothing but spaces removes what was kept. */
export function keepNoteDraft(workOrderId: string, kind: string, text: string): void {
  try {
    if (text.trim()) window.sessionStorage.setItem(keyOf(workOrderId, kind), text);
    else window.sessionStorage.removeItem(keyOf(workOrderId, kind));
  } catch {
    // Not kept: the note is still in the open sheet.
  }
}

export function clearNoteDrafts(): void {
  try {
    for (const key of Object.keys(window.sessionStorage)) {
      if (key.startsWith(PREFIX)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Nothing was kept either.
  }
}
