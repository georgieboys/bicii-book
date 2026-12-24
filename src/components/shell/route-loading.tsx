import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Instant fallbacks for a staff section while its server work runs (SPEC
 * §22 "useful loading states"). Staff pages are dynamic (they await
 * requireStaff()), so without a loading.tsx Next keeps the old screen up
 * until the new one has rendered and a tap on shop Wi-Fi looks ignored;
 * with one, the fallback is prefetched and shown at once.
 *
 * Used by `loading.tsx` files of sections whose pages need nothing beyond
 * requireStaff(). A loading boundary makes the response stream, which
 * commits it to HTTP 200 before the page runs (Next docs, loading.js
 * "Status Codes"): a permission page under it would answer forbidden()
 * with a 200. So permission-gated subtrees (/settings/staff,
 * /reports) and the group root have no loading.tsx; the link's pending
 * state (TapLink, LinkPending) answers the tap there. DESIGN.md "Loading".
 *
 * Two shapes, drawn like the page to come so that little moves when it
 * arrives: `ListLoading` for a list (PageHeader, search box, rows) and
 * `RouteLoading` for a record or a form (RecordHeader, cards).
 */
function Loading({ children }: { children: ReactNode }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4 pt-4 sm:pt-6">
      <p role="status" className="sr-only">
        Loading…
      </p>
      {children}
    </div>
  );
}

export function RouteLoading() {
  return (
    <Loading>
      <Skeleton className="h-10 w-36" />
      <Skeleton className="h-8 w-2/3 max-w-md sm:h-10" />
      <div className="flex gap-2">
        <Skeleton className="h-11 w-28 rounded-full" />
        <Skeleton className="h-11 w-28 rounded-full" />
      </div>
      <div className="grid gap-4 pt-2 lg:grid-cols-2">
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    </Loading>
  );
}

export function ListLoading() {
  return (
    <Loading>
      <Skeleton className="h-9 w-1/2 max-w-xs sm:h-12" />
      <Skeleton className="h-12 rounded-full" />
      <div className="divide-y divide-hairline rounded-2xl border border-hairline bg-card">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex min-h-16 flex-col justify-center gap-2 px-4 py-3">
            <Skeleton className="h-4 w-2/3 max-w-sm" />
            <Skeleton className="h-3 w-1/3 max-w-40" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
