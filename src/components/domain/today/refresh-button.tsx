"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { RefreshIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";

/** Coming back to the tab refreshes Today when the figures are at least this old. */
const STALE_AFTER_MS = 60_000;

/**
 * "Updated 10:42 am" and Refresh (client): `router.refresh()` in a
 * transition re-reads every figure on the server while the page stays
 * usable, with a spinner meanwhile. Returning to the tab (visibilitychange)
 * refreshes too, once the figures are a minute old; without a connection it
 * waits for one, as a phone does that wakes before its Wi-Fi.
 */
export function RefreshButton({ generatedAt, label }: { generatedAt: string; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const loadedAt = useRef(Date.parse(generatedAt) || 0);

  useEffect(() => {
    loadedAt.current = Date.parse(generatedAt) || Date.now();
  }, [generatedAt]);

  useEffect(() => {
    const refreshIfOld = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - loadedAt.current < STALE_AFTER_MS) return;
      loadedAt.current = Date.now();
      startTransition(() => router.refresh());
    };
    document.addEventListener("visibilitychange", refreshIfOld);
    window.addEventListener("online", refreshIfOld);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfOld);
      window.removeEventListener("online", refreshIfOld);
    };
  }, [router]);

  return (
    <div className="flex shrink-0 items-center gap-1 text-sm text-dust-500">
      <span aria-live="polite">{pending ? "Updating…" : `Updated ${label}`}</span>
      <button
        type="button"
        onClick={() => {
          loadedAt.current = Date.now();
          startTransition(() => router.refresh());
        }}
        disabled={pending}
        aria-busy={pending || undefined}
        aria-label="Refresh"
        className="tap-area inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-ink hover:bg-dust-100 disabled:opacity-60"
      >
        {pending ? <Spinner className="size-4" /> : <RefreshIcon className="size-5" />}
      </button>
    </div>
  );
}
