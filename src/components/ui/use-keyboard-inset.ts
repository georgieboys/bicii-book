"use client";

import { useEffect, type RefObject } from "react";

import { isTyped } from "./return-moves-on";

/** How much of the layout viewport's bottom is covered, in px; zooming in with two fingers is no keyboard. */
const covered = (vv: VisualViewport) =>
  vv.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop);

/** An iPad with a real keyboard still shows a bar of shortcuts, lower than this. */
const KEYBOARD_FROM = 100;

/**
 * How much of the screen an on-screen keyboard covers, as CSS variables on
 * the element: `--keyboard-inset` (px of the layout viewport's bottom) and
 * `--visual-height` (what is left to see). iOS and Android lay the keyboard
 * over the page, so whatever sits at the bottom (a sheet's Save, the
 * intake's Next) is under it unless it is lifted by that much (U1-5).
 * Zooming in with two fingers shrinks the same viewport and is no keyboard.
 * When the keyboard comes up, the field being typed in is brought back into
 * the shorter element. Does nothing in a browser without `visualViewport`.
 */
export function useKeyboardInset(ref: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = ref.current;
    if (!active || !vv || !el) return;
    const update = () => {
      el.style.setProperty("--keyboard-inset", `${Math.round(covered(vv))}px`);
      el.style.setProperty(
        "--visual-height",
        `${Math.round(vv.scale > 1.01 ? window.innerHeight : vv.height)}px`,
      );
    };
    const onResize = () => {
      update();
      const field = document.activeElement;
      if (covered(vv) < KEYBOARD_FROM || !field || !isTyped(field) || !el.contains(field)) return;
      // Once the element has its new height.
      requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
    };
    update();
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", update);
    };
  }, [ref, active]);
}

/**
 * Closes the on-screen keyboard when typing in `field` is done (a search was
 * sent, a result chosen), so that what it covered can be read. With a real
 * keyboard, or a scanner that types, the field keeps the focus.
 */
export function putKeyboardAway(field: Element | null): void {
  const vv = window.visualViewport;
  if (!vv || covered(vv) < KEYBOARD_FROM) return;
  if (field instanceof HTMLElement && field === document.activeElement) field.blur();
}
