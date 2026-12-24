"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Wraps part of a <Link>'s content and marks only that part while the
 * navigation is pending: the tab bar's icons. Every other link dims as a
 * whole (TapLink). Must be rendered inside the <Link>. Styling only changes
 * colour/opacity, never layout.
 */
export function LinkPending({
  className,
  pendingClassName,
  children,
}: {
  className?: string;
  pendingClassName: string;
  children: ReactNode;
}) {
  const { pending } = useLinkStatus();
  return (
    <span
      data-pending={pending || undefined}
      className={cn(className, pending && pendingClassName)}
    >
      {children}
    </span>
  );
}
