"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { onCloseRequest } from "./close-request";
import { IconButton } from "./icon-button";
import { CloseIcon } from "./icons";
import { hintReturn, isTyped, returnMovesOn } from "./return-moves-on";
import { SheetBodyContext } from "./sheet-context";
import { useDragAway } from "./use-drag-away";
import { showRefusal } from "./use-focus-invalid";
import { useKeyboardInset } from "./use-keyboard-inset";

/** CSS variable the toast viewport (toast.tsx) uses as its bottom inset while a sheet is open. */
export const TOAST_INSET_VAR = "--toast-inset-bottom";

/** The open sheets' toast insets, by sheet id; the last opened one counts. */
const toastInsets = new Map<string, string>();

function setToastInset(id: string, inset: string | null) {
  if (inset === null) toastInsets.delete(id);
  else toastInsets.set(id, inset);
  const top = [...toastInsets.values()].at(-1);
  if (top) document.documentElement.style.setProperty(TOAST_INSET_VAR, top);
  else document.documentElement.style.removeProperty(TOAST_INSET_VAR);
}

const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute("inert") && el.getAttribute("aria-hidden") !== "true",
  );
}

/** What a tap in a sheet changes besides typing: a choice, a switch, a number's − and +. */
const CHOICES =
  '[role="option"], [role="radio"], [role="switch"], [role="checkbox"], [aria-pressed], [data-step]';

/** Whether an event put something into the sheet that closing it would lose. */
function edits(e: Event): boolean {
  const at = e.target;
  if (!(at instanceof Element)) return false;
  // Kept already (a photo's visibility), or only looked for (a picker's text).
  const kept = at.closest("[data-saved-at-once]") !== null;
  const picker = at.getAttribute("role") === "combobox";
  if (e.type === "input") return !kept && !picker;
  if (e.type === "click") return !kept && at.closest(CHOICES) !== null;
  return picker && at.hasAttribute("aria-activedescendant") && (e as KeyboardEvent).key === "Enter";
}

/**
 * Whether opening the sheet in this field would only be in the way: it is
 * filled in (something is being edited), and on a phone its keyboard covers
 * half of what staff came to look at.
 */
function lookFirst(el: HTMLElement): boolean {
  return (
    isTyped(el) &&
    (el as HTMLInputElement | HTMLTextAreaElement).value !== "" &&
    Boolean(window.matchMedia?.("(pointer: coarse)").matches)
  );
}

/** Says that a tap beside the sheet was seen, and that the sheet stays. */
function nod(panel: HTMLElement) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const by = window.matchMedia?.("(min-width: 48rem)").matches ? "-8px 0" : "0 -8px";
  panel.animate?.([{ translate: "0 0" }, { translate: by }, { translate: "0 0" }], {
    duration: 200,
    easing: "ease-out",
  });
}

const noSubscribe = () => () => {};

/** How long a save may take before the sheet says that it is still at it. */
const SLOW_MS = 8000;

/** "Still saving", once a save takes long: on a weak connection nothing else moves. */
function SlowSave() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p
      role="status"
      className={slow ? "border-t border-hairline px-5 py-2 text-sm text-dust-700 md:px-6" : ""}
    >
      {slow ? "Still saving. The connection is slow; keep this open." : null}
    </p>
  );
}

export type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Sticky action row (Cancel / Save). */
  footer?: ReactNode;
  /**
   * Element to focus on open; defaults to the first focusable in the body,
   * or on a touch screen to the sheet itself when that is a filled-in field.
   */
  initialFocus?: RefObject<HTMLElement | null>;
  /**
   * False while a commit is pending: nothing closes the sheet, and the close
   * button is disabled. When it is true again (the commit was refused), the
   * focus goes back to where it was.
   */
  dismissible?: boolean;
  /**
   * Closing it would lose something from the start (a link that is shown
   * only now, a kept draft), before anything is typed or chosen in it.
   */
  guarded?: boolean;
  className?: string;
};

/**
 * Modal dialog: a bottom sheet on phones, a side panel from md up.
 *
 * Accessibility, following the public site's nav sheet: everything outside
 * the sheet is made `inert` (not focusable, not read), Tab cycles within the
 * sheet, Escape closes (the topmost sheet, unless a control inside it used
 * the key), page scroll is locked, and focus returns to whatever opened it
 * when it closes.
 *
 * Nothing typed is lost by accident: once something was typed or chosen, a
 * tap beside the sheet, a swipe down and Android's Back only make it nod;
 * its cross, Cancel and Escape close it. Return goes on to the next field and
 * never saves (return-moves-on.ts).
 */
export function Sheet({
  open: wanted,
  onOpenChange,
  title,
  description,
  children,
  footer,
  initialFocus,
  dismissible = true,
  guarded = false,
  className,
}: SheetProps) {
  // A sheet the address opens (?job=…) waits until React has taken over the
  // server's page: that cannot hold one, and React would draw it all again.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const open = wanted && hydrated;
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const dismissibleRef = useRef(dismissible);
  // Closing it would lose something, typed or chosen since it opened if not `guarded`.
  const edited = useRef(false);
  const lastFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
    dismissibleRef.current = dismissible;
  });

  /** The ways out that a thumb can take by accident: only while nothing would be lost. */
  const mayLeave = () => dismissible && !edited.current;
  const leave = () => {
    if (mayLeave()) {
      onOpenChange(false);
      return;
    }
    // An on-screen keyboard goes away, so the buttons that do close it show.
    panelRef.current?.focus({ preventScroll: true });
    if (panelRef.current) nod(panelRef.current);
  };
  const drag = useDragAway(panelRef, { mayLeave, leave });

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const portal = portalRef.current;
    if (!panel || !portal) return;

    const opener = document.activeElement as HTMLElement | null;
    edited.current = guarded;
    lastFocus.current = null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Inert every sibling of the portal; leave anything already inert alone
    // so nested sheets restore correctly. The toast region opts out so a
    // result announced while the sheet is open is still heard.
    const outside = [...document.body.children].filter(
      (el) => el !== portal && !el.hasAttribute("inert") && !el.hasAttribute("data-sheet-exempt"),
    );
    outside.forEach((el) => el.setAttribute("inert", ""));

    const first =
      focusables(panel).find((el) => !el.dataset.sheetClose) ?? focusables(panel)[0] ?? panel;
    const target = initialFocus?.current ?? (lookFirst(first) ? panel : first);
    const onEdit = (e: Event) => {
      if (edits(e)) edited.current = true;
    };
    const onFocusIn = (e: FocusEvent) => {
      lastFocus.current = e.target as HTMLElement;
      hintReturn(e.target, panel);
    };
    const onPointerDown = (e: Event) => hintReturn(e.target, panel);
    panel.addEventListener("input", onEdit);
    panel.addEventListener("click", onEdit);
    panel.addEventListener("keydown", onEdit);
    panel.addEventListener("focusin", onFocusIn);
    panel.addEventListener("pointerdown", onPointerDown);
    const stopWatching = onCloseRequest(
      () => {
        if (dismissibleRef.current && !edited.current) return false;
        nod(panel);
        return true;
      },
      () => {
        if (dismissibleRef.current) onOpenChangeRef.current(false);
      },
    );

    target.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      // A sheet over this one, or a control inside it (a picker closing its
      // list), has taken the key.
      if (e.defaultPrevented || portal.hasAttribute("inert")) return;
      if (e.key === "Enter") {
        returnMovesOn(e, panel, () =>
          [...(footerRef.current?.querySelectorAll<HTMLElement>("button") ?? [])].at(-1),
        );
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (dismissibleRef.current) onOpenChangeRef.current(false);
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables(panel);
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      stopWatching();
      panel.removeEventListener("input", onEdit);
      panel.removeEventListener("click", onEdit);
      panel.removeEventListener("keydown", onEdit);
      panel.removeEventListener("focusin", onFocusIn);
      panel.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      outside.forEach((el) => el.removeAttribute("inert"));
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open, initialFocus, guarded]);

  // The button that saves is disabled while it does, which drops the focus
  // on the page. After a refusal the field marked wrong takes it; without one
  // it goes back where it was, and the refusal comes into view.
  const wasSaving = useRef(false);
  useEffect(() => {
    if (!open || !dismissible) {
      wasSaving.current = open;
      return;
    }
    if (!wasSaving.current) return;
    wasSaving.current = false;
    showRefusal(panelRef.current);
    if (document.activeElement && document.activeElement !== document.body) return;
    const last = lastFocus.current;
    const back = last?.isConnected && !last.hasAttribute("disabled") ? last : panelRef.current;
    back?.focus({ preventScroll: true });
  }, [open, dismissible]);

  // Toasts confirm what a sheet just did; keep them above its action row
  // instead of on top of Save/Cancel. When a sheet opened over another (Fit
  // from the settle checklist) closes, the outer one's inset is back, so the
  // toast it raises stays clear of the outer footer.
  const hasFooter = Boolean(footer);
  useEffect(() => {
    if (!open) return;
    const footerEl = hasFooter ? footerRef.current : null;
    const update = () =>
      setToastInset(
        id,
        footerEl ? `${footerEl.getBoundingClientRect().height}px` : "env(safe-area-inset-bottom)",
      );
    update();
    const observer =
      footerEl && typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (footerEl) observer?.observe(footerEl);
    return () => {
      observer?.disconnect();
      setToastInset(id, null);
    };
  }, [open, hasFooter, id]);

  // U1-5: the panel's lower edge rises by what an on-screen keyboard covers,
  // on a phone and as a side panel, so its footer (Save, Record) stays in
  // view; on a phone it is also no taller than what is left.
  useKeyboardInset(panelRef, open);

  if (!open) return null;

  return createPortal(
    <div
      ref={portalRef}
      className="fixed inset-0 z-50"
      // React events bubble through portals: a sheet opened from a picker
      // inside another sheet's form (New customer, New supplier) must not
      // submit that form too when its own form is submitted.
      onSubmit={(e) => e.stopPropagation()}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 animate-[fade-in_200ms_var(--ease-glide)] bg-ink/40"
        onClick={leave}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-desc` : undefined}
        tabIndex={-1}
        className={cn(
          "absolute flex flex-col bg-paper shadow-[0_-8px_40px_rgb(5_7_7/0.18)] outline-none",
          // Phone: bottom sheet, rounded top, never taller than the viewport
          // and above an on-screen keyboard (--keyboard-inset, --visual-height).
          "inset-x-0 bottom-[var(--keyboard-inset,0px)] max-h-[min(92dvh,calc(var(--visual-height,100dvh)*0.92))] animate-[sheet-up_var(--duration-soft)_var(--ease-soft)] rounded-t-3xl",
          // md+: side panel
          "md:top-0 md:left-auto md:max-h-none md:w-[30rem] md:animate-[sheet-in-right_var(--duration-soft)_var(--ease-soft)] md:rounded-none md:rounded-l-3xl",
          className,
        )}
      >
        <header className="touch-none md:touch-auto" {...drag}>
          <div
            aria-hidden="true"
            className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-dust-300 md:hidden"
          />
          <div className="flex items-start justify-between gap-3 px-5 pt-3 pb-2 md:px-6 md:pt-6">
            <div className="flex min-w-0 flex-col gap-1 pt-2">
              <h2 id={`${id}-title`} className="text-2xl leading-tight">
                {title}
              </h2>
              {description ? (
                <p id={`${id}-desc`} className="text-sm text-dust-500">
                  {description}
                </p>
              ) : null}
            </div>
            <IconButton
              aria-label="Close"
              data-sheet-close="true"
              icon={<CloseIcon />}
              disabled={!dismissible}
              onClick={() => onOpenChange(false)}
              className="-mr-2"
            />
          </div>
        </header>
        <div
          ref={bodyRef}
          className={cn(
            "min-h-0 flex-1 scroll-py-4 overflow-y-auto overscroll-contain px-5 md:px-6",
            // Without a footer the body is the bottom edge: clear the iPhone
            // home indicator (viewport-fit=cover), as the footer does.
            footer ? "pb-5" : "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
          )}
        >
          <SheetBodyContext value={bodyRef}>{children}</SheetBodyContext>
        </div>
        {dismissible ? null : <SlowSave />}
        {footer ? (
          <footer
            ref={footerRef}
            className="flex flex-wrap justify-end gap-2 border-t border-hairline bg-paper px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6"
          >
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
