"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/cn";

/** A button here was just answered with "not any more", and the page is read again. */
let moving = false;

/** Called before the page is read again: the button pressed, and the focus it held, will be gone. */
export function pageMovesOn() {
  moving = true;
}

/**
 * What a customer's page says in place of the form or the Pay button that
 * led to it: it takes the focus they held, so a screen reader reads it and
 * keyboard users go on from it rather than from the top of the page.
 */
export function MovedOn({
  role,
  className,
  children,
}: {
  role?: "status";
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moving) return;
    moving = false;
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      role={role}
      tabIndex={-1}
      className={cn(
        "focus:outline-none focus-visible:outline-2 focus-visible:outline-ink",
        className,
      )}
    >
      {children}
    </div>
  );
}
