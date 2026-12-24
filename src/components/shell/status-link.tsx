"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/**
 * A link on a screen that shows inside the staff shell: no access, not
 * found, a page that failed. A plain <a>, not next/link (see StatusScreen),
 * but the router takes the tap: a full page load would drop the photos the
 * shell is still uploading (PhotoUploadsProvider).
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
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        // A tap that asks for a new tab or window stays the browser's.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        router.push(href);
      }}
    >
      {children}
    </a>
  );
}
