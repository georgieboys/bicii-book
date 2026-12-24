"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentPropsWithRef } from "react";

import { cn } from "@/lib/cn";

/**
 * Inside the link: `data-pending` from the tap until the page it opens is
 * ready. It has no box, so it changes no layout and nothing is read out.
 */
function PendingMark() {
  const { pending } = useLinkStatus();
  return <span hidden data-pending={pending || undefined} />;
}

/**
 * A next/link that answers a tap at once: it dims until the page it opens
 * is ready (`pending-look`, globals.css). For links that are controls
 * (rows, chips, segments, arrows, link buttons, navigation), above all
 * where no loading.tsx takes over: a filter of the same page, or a page
 * that has none on purpose (DESIGN.md "Loading").
 */
export function TapLink({ className, children, ...props }: ComponentPropsWithRef<typeof Link>) {
  return (
    <Link className={cn("has-data-pending:pending-look", className)} {...props}>
      {children}
      <PendingMark />
    </Link>
  );
}
