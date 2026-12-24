"use client";

import { usePathname } from "next/navigation";

import { LinkSegments } from "@/components/ui/link-segments";

/**
 * The Purchasing section's own links (in (browse)/layout.tsx): Orders and
 * Suppliers, plus Reorder (/purchasing/reorder, D66) for manage_purchasing
 * holders (`canReorder`), aria-current on the active one.
 */
const LINKS = [
  {
    href: "/purchasing",
    label: "Orders",
    active: (p: string) => p === "/purchasing" || p.startsWith("/purchasing/orders"),
  },
  {
    href: "/purchasing/suppliers",
    label: "Suppliers",
    active: (p: string) => p.startsWith("/purchasing/suppliers"),
  },
  {
    href: "/purchasing/reorder",
    label: "Reorder",
    active: (p: string) => p.startsWith("/purchasing/reorder"),
    manageOnly: true,
    prefetch: false, // no loading.tsx: a real 403 (as in shell/nav.ts)
  },
] as const;

export function PurchasingNav({ canReorder = false }: { canReorder?: boolean }) {
  const pathname = usePathname() ?? "";
  return (
    <div className="pt-4">
      <LinkSegments
        label="Purchasing"
        pages
        options={LINKS.filter((l) => !("manageOnly" in l) || canReorder).map((l) => ({
          key: l.href,
          text: l.label,
          href: l.href,
          current: l.active(pathname),
          prefetch: "prefetch" in l ? l.prefetch : undefined,
        }))}
      />
    </div>
  );
}
