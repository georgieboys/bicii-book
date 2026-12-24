"use client";

import { useRef, type PointerEvent, type RefObject } from "react";

/** Pulled down this far (of the sheet's height), or this fast (px per ms), it goes. */
const FAR = 0.3;
const FAST = 0.6;

/**
 * The top edge of a sheet that came from the bottom of a phone's screen:
 * pulled down far or fast enough it goes away, as sheets on a phone do. While
 * `mayLeave` says no, it gives way only a little and comes back.
 */
export function useDragAway(
  panelRef: RefObject<HTMLElement | null>,
  { mayLeave, leave }: { mayLeave: () => boolean; leave: () => void },
) {
  const start = useRef<{ y: number; at: number } | null>(null);

  const moved = (e: PointerEvent) => Math.max(0, e.clientY - (start.current?.y ?? e.clientY));
  const settle = () => {
    start.current = null;
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.transition = "translate 200ms ease-out";
    panel.style.translate = "";
  };

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      // From md up the sheet is a side panel; its buttons are for tapping.
      if (window.matchMedia?.("(min-width: 48rem)").matches || e.button !== 0) return;
      if ((e.target as Element).closest("button, a")) return;
      start.current = { y: e.clientY, at: e.timeStamp };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const panel = panelRef.current;
      if (!start.current || !panel) return;
      panel.style.transition = "none";
      panel.style.translate = `0 ${Math.round(moved(e) * (mayLeave() ? 1 : 0.15))}px`;
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const panel = panelRef.current;
      if (!start.current || !panel) return;
      const by = moved(e);
      const speed = by / Math.max(1, e.timeStamp - start.current.at);
      settle();
      if (by > panel.offsetHeight * FAR || (by > 24 && speed > FAST)) leave();
    },
    onPointerCancel: settle,
  };
}
