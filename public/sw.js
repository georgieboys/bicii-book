/*
 * BICII Admin service worker (ADR-001 A7). Deliberately small, GET only:
 *
 *   - cache-first for immutable build assets (/_next/static/*) and icons;
 *   - the data of a page is asked for again while the connection is away.
 *     Without that Next.js leaves the app at the first failure, for the
 *     browser's own error page, and photos waiting to be saved go with it;
 *   - a page that cannot be reached says so, and opens by itself once the
 *     connection is back;
 *   - everything else goes to the network untouched. Pages, Server Actions,
 *     API routes and Supabase calls are never cached, and nothing but a page
 *     being opened is asked for twice, so there are no offline mutations —
 *     stock and money need a live connection.
 *
 * Bump VERSION to drop every old cache on the next activation. Build assets
 * are content-hashed, so every deploy adds new names while this file (and
 * so its activate step) stays the same; the cache is therefore capped at
 * MAX_ENTRIES, dropping the oldest first (audit E3-5): what a previous
 * deploy left behind goes, the current one's assets stay.
 */
const VERSION = "v1";
const CACHE = `bicii-static-${VERSION}`;
/** More than one build's static files; older entries are dropped first. */
const MAX_ENTRIES = 400;
const ICONS = [
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-192.png",
  "/icons/maskable-512.png",
  "/apple-touch-icon.png",
  "/logo.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ICONS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("bicii-") && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Drops the oldest entries (Cache keys keep insertion order), never the icons. */
async function trim(cache) {
  const keys = await cache.keys();
  let excess = keys.length - MAX_ENTRIES;
  for (const request of keys) {
    if (excess <= 0) break;
    if (ICONS.includes(new URL(request.url).pathname)) continue;
    await cache.delete(request);
    excess -= 1;
  }
}

function isCacheable(pathname) {
  return pathname.startsWith("/_next/static/") || ICONS.includes(pathname);
}

/** The pauses before asking again; the last one repeats. */
const RETRY_AFTER_MS = [500, 1000, 2000, 3000];
/**
 * After this long Next.js opens the page the slow way, and NO_CONNECTION
 * shows. Browsers end a worker's request themselves soon after.
 */
const GIVE_UP_AFTER_MS = 240_000;

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Tells the app that asked whether its page is waiting for the connection (connection-note.tsx). */
function tell(client, waiting) {
  client?.postMessage({ type: "bicii-connection", waiting });
}

/** A page's data (an RSC request), asked for until the connection is back. */
async function pageData({ request, clientId }) {
  const since = Date.now();
  let client;
  for (let tries = 0; ; tries += 1) {
    try {
      const response = await fetch(request.clone());
      tell(client, false);
      return response;
    } catch (error) {
      const asked = await self.clients.get(clientId);
      const over = !asked || request.signal.aborted || Date.now() - since > GIVE_UP_AFTER_MS;
      if (over) {
        tell(client, false);
        throw error;
      }
      // Not a word about a gap of half a second.
      if (tries > 0) {
        client = asked;
        tell(client, true);
      }
      await pause(RETRY_AFTER_MS[Math.min(tries, RETRY_AFTER_MS.length - 1)]);
    }
  }
}

/**
 * What stands in for a page that cannot be reached. It holds nothing of the
 * app's: no name, no figure, no page kept from before. It asks for the logo
 * with HEAD, which this worker lets through, so an answer means the
 * connection is back.
 */
const NO_CONNECTION = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#fbfaf7">
<title>No connection · BICII</title>
<style>
body { margin: 0; min-height: 100dvh; display: grid; place-content: center; justify-items: center; gap: 1rem; padding: 1.5rem; box-sizing: border-box; background: #fbfaf7; color: #050707; font: 1rem/1.5 system-ui, sans-serif; text-align: center; }
img { height: 1.75rem; }
h1 { margin: 0.5rem 0 0; font-size: 1.75rem; line-height: 1.1; }
p { margin: 0; max-width: 22rem; }
button { min-height: 3.5rem; margin-top: 0.5rem; padding: 0 2rem; border: 0; border-radius: 99rem; background: #050707; color: #fbfaf7; font: 700 1rem system-ui, sans-serif; cursor: pointer; }
button:focus-visible { outline: 3px solid #2e318d; outline-offset: 3px; }
</style>
</head>
<body>
<img src="/logo.svg" alt="BICII">
<h1>No connection</h1>
<p>This page opens by itself when the connection is back.</p>
<button type="button" onclick="location.reload()">Try again</button>
<script>
const back = () => fetch("/logo.svg", { method: "HEAD", cache: "no-store" }).then(() => location.reload(), () => {});
addEventListener("online", back);
document.addEventListener("visibilitychange", back);
setInterval(() => { if (!document.hidden) back(); }, 3000);
</script>
</body>
</html>`;

/** A page opened by the browser itself: from the network, or a word that there is none. */
async function page(request) {
  try {
    return await fetch(request);
  } catch {
    return new Response(NO_CONNECTION, {
      status: 503,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

async function asset(event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok && response.type === "basic") {
    event.waitUntil(cache.put(event.request, response.clone()).then(() => trim(cache)));
  }
  return response;
}

/** What answers a request: one of the three above, or null for the network, untouched. */
function answer({ method, url, mode, headers }) {
  if (method !== "GET") return null;
  const { origin, pathname } = new URL(url);
  if (origin !== self.location.origin) return null;
  if (isCacheable(pathname)) return asset;
  // Files: an export, a label's PDF.
  if (pathname.startsWith("/api/") || pathname === "/reports/export") return null;
  // One fetched ahead may fail: opening the page asks again.
  const ahead = headers.has("next-router-prefetch") || headers.has("next-router-segment-prefetch");
  if (headers.has("rsc")) return ahead ? null : pageData;
  return mode === "navigate" ? (event) => page(event.request) : null;
}

self.addEventListener("fetch", (event) => {
  const from = answer(event.request);
  if (from) event.respondWith(from(event));
});
