/**
 * What the Admin keeps on a device for the person signed in: the intake
 * draft (src/lib/intake-draft.ts), the recent searches
 * (src/lib/recent-searches.ts), whether costs stand open
 * (src/lib/costs-open.ts) and notes not yet added to their job
 * (src/lib/note-draft.ts). All are removed when someone signs out
 * (SignOutButton) and whenever the login page opens, which also covers a
 * session that expired or was revoked, so the next person on a shared
 * device never sees them. Never throws: each helper wraps its storage.
 */
import { setCostsOpen } from "@/lib/costs-open";
import { clearDraft } from "@/lib/intake-draft";
import { clearNoteDrafts } from "@/lib/note-draft";
import { clearRecentSearches } from "@/lib/recent-searches";

export function clearSignedInDeviceData(): void {
  clearDraft();
  clearRecentSearches();
  setCostsOpen(false);
  clearNoteDrafts();
}
