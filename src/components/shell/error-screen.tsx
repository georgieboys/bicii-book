import type { ReactNode } from "react";

import { StatusScreen } from "./status-screen";

/**
 * What staff read when a page fails unexpectedly: inside the shell from
 * src/app/(staff)/error.tsx, on its own from src/app/error.tsx. Server
 * errors arrive with only a digest (no message, so nothing internal leaks);
 * the same digest is logged by instrumentation.ts onRequestError, so staff
 * can quote it.
 *
 * Neither screen can know whether anything was saved: they also catch the
 * re-render AFTER a Server Action committed (refresh()), so the copy makes
 * no claim about persistence and tells staff to check before repeating a
 * change (a repeated stock, payment or settlement commit is the risk).
 * Retrying only re-renders the page; it never resubmits an action.
 */
export function ErrorScreen({ digest, actions }: { digest?: string; actions: ReactNode }) {
  return (
    <StatusScreen code="500 · Error" title="Something went wrong" actions={actions}>
      <p>
        This page could not be shown. If you had just saved a change, it may or may not have gone
        through: check the record before you repeat it. If this keeps happening, tell an admin.
      </p>
      {digest ? (
        <p className="mt-3 text-sm text-dust-500">
          Reference: <code className="font-mono">{digest}</code>
        </p>
      ) : null}
    </StatusScreen>
  );
}
