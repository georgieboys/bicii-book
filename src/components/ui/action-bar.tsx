"use client";

import { useRef, type ComponentPropsWithoutRef } from "react";

import { cn } from "@/lib/cn";

import { useKeyboardInset } from "./use-keyboard-inset";

/**
 * A page's main buttons, in reach while the page scrolls: above the tab bar
 * on a phone, near the bottom edge from md, and above an on-screen keyboard
 * on both. `data-sticky-footer` keeps two things off it: a focused control
 * (scroll-padding, globals.css) and the toasts (toast.tsx).
 *
 * The caller adds the layout and the shape (`rounded-full p-1` around
 * buttons alone, a bordered box with words beside them), and `md:static`
 * where it need not follow on an iPad.
 */
export function ActionBar({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  useKeyboardInset(ref);
  return (
    <div
      ref={ref}
      data-sticky-footer
      className={cn(
        "sticky bottom-[max(calc(5.5rem+env(safe-area-inset-bottom)),calc(var(--keyboard-inset,0px)+0.5rem))] z-20 bg-paper/95 backdrop-blur md:bottom-[calc(var(--keyboard-inset,0px)+1rem)]",
        className,
      )}
      {...props}
    />
  );
}
