"use client";

import { useSyncExternalStore } from "react";

import { connectionLost, onConnectionChange } from "@/lib/connection";

/**
 * One line under the header while there is no connection: the device says so
 * itself, or a page that was tapped is still waiting for its data. The page
 * on screen stays, and what was tapped opens when the connection is back.
 */
export function ConnectionNote() {
  const lost = useSyncExternalStore(onConnectionChange, connectionLost, () => false);
  return (
    <p
      role="status"
      className={lost ? "gutter bg-waiting-soft py-2 text-sm font-medium text-waiting-deep" : ""}
    >
      {lost ? "No connection. You can read this screen; opening and saving have to wait." : null}
    </p>
  );
}
