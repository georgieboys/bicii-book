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
 * buttons alone, a bordered box with words beside them), and
 * `md:static md:before:hidden` where it need not follow on an iPad. One that
 * scrolls itself also needs `before:hidden after:hidden`.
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
        // What scrolls under it fades out instead of being cut off, and does
        // not show again between the bar and a phone's tabs.
        "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-linear-to-t before:from-paper before:to-paper/0",
        "after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-paper md:after:hidden",
        className,
      )}
      {...props}
    />
  );
}
