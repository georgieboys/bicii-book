"use client";

import { useSyncExternalStore, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { readCostsOpen, setCostsOpen, subscribeCostsOpen } from "@/lib/costs-open";

/**
 * What the shop paid and what it earns, for staff who may see costs: closed
 * until they open it, because the screen at the counter faces the customer.
 * Open or closed is one setting of the device (src/lib/costs-open.ts), so a
 * manager at a desk opens it once for every sale, product and unit.
 */
export function CostDetails({ children, className }: { children: ReactNode; className?: string }) {
  const open = useSyncExternalStore(subscribeCostsOpen, readCostsOpen, () => false);
  return (
    <details
      open={open}
      onToggle={(e) => setCostsOpen(e.currentTarget.open)}
      className={cn("rounded-xl bg-sunken", className)}
    >
      <summary className="flex min-h-tap cursor-pointer items-center rounded-xl px-4 text-sm font-semibold text-dust-700 focus-inset">
        Cost and yield
      </summary>
      <div className="px-4 pt-1 pb-3">{children}</div>
    </details>
  );
}
