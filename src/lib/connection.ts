/**
 * Whether the app can reach the server, from the two that know: the device
 * (`navigator.onLine`), and the service worker, which says so while it asks
 * again for a page that was tapped (public/sw.js). A phone on Wi-Fi without
 * internet believes it is online, so the worker's word counts too.
 */

/** The service worker is asking again for a page. */
let waiting = false;

export const connectionLost = () => waiting || !navigator.onLine;

/** Calls `changed` whenever the answer may be another one. Returns how to stop. */
export function onConnectionChange(changed: () => void): () => void {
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

/** Calls `back` each time the connection returns after it was lost. */
export function onConnectionBack(back: () => void): () => void {
  let lost = connectionLost();
  return onConnectionChange(() => {
    const was = lost;
    lost = connectionLost();
    if (was && !lost) back();
  });
}
