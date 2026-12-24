"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";
import { AlertIcon, CheckIcon, CloseIcon } from "./icons";

export type ToastTone = "neutral" | "success" | "error" | "info";

export type ToastOptions = {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** ms before auto-dismiss. Errors default to staying until dismissed. */
  duration?: number | null;
  /**
   * One follow-up button, e.g. "Retry" on a failed upload. Pressing it runs
   * `onAction` and dismisses the toast. Toasts with an action stay until
   * dismissed, so the button cannot vanish under a finger.
   */
  action?: { label: string; onAction: () => void };
  /**
   * A stable key: a toast with the same key replaces the one on screen in
   * place instead of stacking another (e.g. one "3 photos not saved" per
   * record rather than one toast per photo).
   */
  key?: string;
};

export type ToastItem = Required<Pick<ToastOptions, "title" | "tone">> &
  Pick<ToastOptions, "description" | "action" | "key"> & {
    id: number;
    duration: number | null;
  };

type ToastApi = {
  toast: (options: ToastOptions) => number;
  /** Dismiss by the id toast() returned, or by key. */
  dismiss: (idOrKey: number | string) => void;
};

/** At most this many toasts on screen; only plain ones make way for new ones. */
const MAX_TOASTS = 4;

/**
 * Adds or replaces `next` in `list`. Over MAX_TOASTS, the oldest toasts
 * without an action go first: a toast with an action (Retry) may be the
 * only way back to what failed, so it stays until dismissed.
 */
export function placeToast(list: readonly ToastItem[], next: ToastItem): ToastItem[] {
  const at = next.key === undefined ? -1 : list.findIndex((t) => t.key === next.key);
  if (at >= 0) return list.map((t, i) => (i === at ? next : t));
  const out = [...list, next];
  let excess = out.length - MAX_TOASTS;
  return out.filter((t) => {
    if (excess > 0 && t !== next && !t.action) {
      excess--;
      return false;
    }
    return true;
  });
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast() must be used inside <ToastProvider>.");
  return ctx;
}

const tones: Record<ToastTone, { box: string; icon: ReactNode }> = {
  neutral: { box: "bg-ink text-paper on-ink", icon: null },
  success: { box: "bg-ink text-paper on-ink", icon: <CheckIcon className="size-5 text-green" /> },
  info: { box: "bg-ink text-paper on-ink", icon: null },
  error: { box: "bg-danger text-danger-fg on-ink", icon: <AlertIcon className="size-5" /> },
};

/** From here on a plain message counts as read, and the next tap puts it away. */
const READ_MS = 600;

const subscribeNoop = () => () => {};

/**
 * Holds the toasts above the buttons a page keeps at the bottom of the
 * screen (`data-sticky-footer`: ActionBar, the Book button), while any
 * toast is shown: a "Customer saved" must not lie on the Next it leads to.
 * Such a bar moves with the scrolling and with what the page shows, so its
 * place is measured. With room below it (a short form on an iPad), or no
 * bar, the toasts stay where they always are.
 */
function useClearOfActions(ref: RefObject<HTMLElement | null>, showing: boolean): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!showing || !el) return;
    const place = () => {
      el.style.removeProperty("--toast-bar-inset");
      const own = el.getBoundingClientRect();
      const over = [...document.querySelectorAll("[data-sticky-footer]")]
        .map((bar) => bar.getBoundingClientRect())
        .filter((bar) => bar.height > 0 && bar.bottom > own.top && bar.top < own.bottom);
      if (over.length === 0) return;
      const top = Math.min(...over.map((bar) => bar.top));
      el.style.setProperty("--toast-bar-inset", `${Math.round(window.innerHeight - top)}px`);
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    // What the page shows changed (the next step, a list that arrived), or
    // a sheet gave back its own inset (on the root element).
    const changes = new MutationObserver(place);
    changes.observe(document.body, { childList: true, subtree: true });
    changes.observe(document.documentElement, { attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      changes.disconnect();
    };
  }, [ref, showing]);
}

/**
 * Toasts confirm what just happened ("Part added, stock 4 → 3") without
 * blocking the next action. Two live regions exist from first render so
 * screen readers announce reliably: polite for confirmations, assertive
 * (role="alert") for errors. Never use a toast as the only record of a
 * failure that needs action; errors also belong inline next to the field.
 * A plain message goes after 5 seconds, or with the next tap once it has
 * been there long enough to read; a pointer moved over it holds it. One
 * with an action, and an error, stay.
 * At most four show; a new one pushes out the oldest plain one, never one
 * with an action. A toast with a `key` updates in place.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  const dismiss = useCallback((idOrKey: number | string) => {
    setItems((list) =>
      list.filter((t) => (typeof idOrKey === "number" ? t.id !== idOrKey : t.key !== idOrKey)),
    );
  }, []);

  const toast = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    const tone = options.tone ?? "neutral";
    const duration =
      options.duration !== undefined
        ? options.duration
        : tone === "error" || options.action
          ? null
          : 5000;
    setItems((list) =>
      placeToast(list, {
        id,
        key: options.key,
        title: options.title,
        description: options.description,
        action: options.action,
        tone,
        duration,
      }),
    );
    return id;
  }, []);

  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  const polite = items.filter((t) => t.tone !== "error");
  const assertive = items.filter((t) => t.tone === "error");
  const viewportRef = useRef<HTMLDivElement>(null);
  useClearOfActions(viewportRef, items.length > 0);

  const viewport = (
    <div
      ref={viewportRef}
      data-sheet-exempt=""
      className={cn(
        // print:hidden: a printed page (label sheets) never carries a toast.
        "pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4 pb-4 md:items-end md:px-6 md:pb-6 print:hidden",
        // Phones: above the tab bar (4rem + the raised Scan disc), so a toast
        // never covers Scan. md+: the rail is on the left, so the corner is
        // free. An open Sheet moves both above its footer (--toast-inset-bottom),
        // a page's own buttons above those (--toast-bar-inset).
        "bottom-[var(--toast-inset-bottom,var(--toast-bar-inset,calc(5.25rem+env(safe-area-inset-bottom))))] md:bottom-[var(--toast-inset-bottom,var(--toast-bar-inset,0px))]",
      )}
    >
      <ol
        aria-live="polite"
        aria-label="Notifications"
        className="flex w-full max-w-sm flex-col gap-2"
      >
        {polite.map((t) => (
          <ToastCard key={t.id} item={t} onDismiss={dismiss} />
        ))}
      </ol>
      <div role="alert" aria-label="Errors" className="w-full max-w-sm">
        <ol className="flex flex-col gap-2">
          {assertive.map((t) => (
            <ToastCard key={t.id} item={t} onDismiss={dismiss} />
          ))}
        </ol>
      </div>
    </div>
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {mounted ? createPortal(viewport, document.body) : null}
    </ToastContext.Provider>
  );
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  /** Where the pointer was last seen on it. */
  const pointer = useRef<string | null>(null);

  useEffect(() => {
    if (item.duration === null || paused) return;
    const timer = window.setTimeout(() => onDismiss(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration, paused, onDismiss]);

  // Whoever taps on has read it: a plain message leaves with that tap, on it
  // or anywhere else, and does not lie on what is wanted next.
  useEffect(() => {
    if (item.duration === null) return;
    const leave = () => onDismiss(item.id);
    const timer = window.setTimeout(() => document.addEventListener("click", leave, true), READ_MS);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", leave, true);
    };
  }, [item.id, item.duration, onDismiss]);

  const tone = tones[item.tone];
  return (
    <li
      className={cn(
        "pointer-events-auto flex animate-[rise_var(--duration-spring)_var(--ease-spring)] items-start gap-3 rounded-2xl py-2 pr-2 pl-4 shadow-[0_8px_30px_rgb(5_7_7/0.25)]",
        tone.box,
      )}
      // Held by a pointer that moves on it. One that was resting where the
      // message came up reports a place too, but the same one, and would
      // hold it for good.
      onPointerMove={(e) => {
        const here = `${e.clientX},${e.clientY}`;
        if (pointer.current !== null && pointer.current !== here) setPaused(true);
        pointer.current = here;
      }}
      onPointerLeave={() => {
        pointer.current = null;
        setPaused(false);
      }}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {tone.icon ? <span className="mt-2.5 shrink-0">{tone.icon}</span> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-2">
        <p className="font-display text-sm font-bold tracking-wide uppercase">{item.title}</p>
        {item.description ? <p className="text-sm opacity-90">{item.description}</p> : null}
      </div>
      {item.action ? (
        <button
          type="button"
          className="mt-0.5 inline-flex min-h-tap shrink-0 cursor-pointer items-center rounded-full border-2 border-current px-4 font-display text-xs font-bold tracking-wide uppercase transition-colors hover:bg-current/10"
          onClick={() => {
            onDismiss(item.id);
            item.action?.onAction();
          }}
        >
          {item.action.label}
        </button>
      ) : null}
      <IconButton
        aria-label="Dismiss notification"
        icon={<CloseIcon className="size-4" />}
        variant="inherit"
        onClick={() => onDismiss(item.id)}
      />
    </li>
  );
}
