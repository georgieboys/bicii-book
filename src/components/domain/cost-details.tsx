"use client";

import { useSyncExternalStore, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { readCostsOpen, setCostsOpen, subscribeCostsOpen } from "@/lib/costs-open";

const useCostsOpen = () => useSyncExternalStore(subscribeCostsOpen, readCostsOpen, () => false);

/**
 * What the shop paid and what it earns, for staff who may see costs: closed
 * until they open it, because the screen at the counter faces the customer.
 * Open or closed is one setting of the device (src/lib/costs-open.ts), so a
 * manager at a desk opens it once for every sale, product and unit.
 */
export function CostDetails({
  label = "Cost and yield",
  children,
  className,
}: {
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details
      open={useCostsOpen()}
      onToggle={(e) => setCostsOpen(e.currentTarget.open)}
      className={cn("rounded-xl bg-sunken", className)}
    >
      <summary className="flex min-h-tap cursor-pointer items-center rounded-xl px-4 text-sm font-semibold text-dust-700 focus-inset">
        {label}
      </summary>
      <div className="px-4 pt-1 pb-3">{children}</div>
    </details>
  );
}

/**
 * The same figures within a row of a list, which has no room for a fold:
 * there only while costs stand open on this device.
 */
export function WhenCostsOpen({ children }: { children: ReactNode }) {
  return useCostsOpen() ? children : null;
}

/** Opens and closes them on a page of rows only, where no CostDetails stands. */
export function ShowCostsButton() {
  const open = useCostsOpen();
  return (
    <button
      type="button"
      onClick={() => setCostsOpen(!open)}
      className="tap-area cursor-pointer text-sm font-medium underline underline-offset-4"
    >
      {open ? "Hide costs" : "Show costs"}
    </button>
  );
}
