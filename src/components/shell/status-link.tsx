"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * A link on a screen that shows inside the staff shell: no access, not
 * found, a page that failed. A plain <a>, not next/link (see StatusScreen),
 * but the router takes the tap: a full page load would drop the photos the
 * shell is still uploading (PhotoUploadsProvider). It dims until the page
 * is there, as a TapLink does.
 *
 * Except to the address that is already open: Next keeps the 403 and 404
 * screens up until the path changes, so the router would load Today behind
 * the 403 that stands on it and show nothing. The browser loads it afresh.
 */
export function StatusLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <a
      href={href}
      className={cn(className, pending && "pending-look")}
      onClick={(e) => {
        // A tap that asks for a new tab or window stays the browser's.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (href === window.location.pathname + window.location.search) return;
        e.preventDefault();
        startTransition(() => router.push(href));
      }}
    >
      {children}
    </a>
  );
}
