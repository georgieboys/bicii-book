"use client";

import { useSyncExternalStore } from "react";

/** The service worker is asking again for a page (public/sw.js). */
let waiting = false;

function subscribe(changed: () => void): () => void {
  const onMessage = ({ data }: MessageEvent) => {
    if (data?.type !== "bicii-connection") return;
    waiting = data.waiting === true;
    changed();
  };
  const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  worker?.addEventListener("message", onMessage);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
    worker?.removeEventListener("message", onMessage);
  };
}

const isLost = () => waiting || !navigator.onLine;

/**
 * One line under the header while there is no connection: the device says so
 * itself, or a page that was tapped is still waiting for its data. The page
 * on screen stays, and what was tapped opens when the connection is back.
 */
export function ConnectionNote() {
  const lost = useSyncExternalStore(subscribe, isLost, () => false);
  return (
    <p
      role="status"
      className={lost ? "gutter bg-waiting-soft py-2 text-sm font-medium text-waiting-deep" : ""}
    >
      {lost ? "No connection. You can read this screen; opening and saving have to wait." : null}
    </p>
  );
}
