"use client";

import { useEffect, type RefObject } from "react";

/**
 * How much of the screen an on-screen keyboard covers, as CSS variables on
 * the element: `--keyboard-inset` (px of the layout viewport's bottom) and
 * `--visual-height` (what is left to see). iOS and Android lay the keyboard
 * over the page, so whatever sits at the bottom (a sheet's Save, the
 * intake's Next) is under it unless it is lifted by that much (U1-5).
 * Zooming in with two fingers shrinks the same viewport and is no keyboard.
 * Does nothing in a browser without `visualViewport`.
 */
export function useKeyboardInset(ref: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = ref.current;
    if (!active || !vv || !el) return;
    const update = () => {
      const zoomed = vv.scale > 1.01;
      const inset = zoomed ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
      el.style.setProperty(
        "--visual-height",
        `${Math.round(zoomed ? window.innerHeight : vv.height)}px`,
      );
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [ref, active]);
}
