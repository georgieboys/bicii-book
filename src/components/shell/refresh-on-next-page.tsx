"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * In the header while the read of who is signed in has failed (ProfileChip).
 * Opening another page does not render the layout again, so the profile
 * circle would stay empty and the admin's menu entries away until a reload:
 * the next page asks for the shell again too.
 */
export function RefreshOnNextPage() {
  const router = useRouter();
  const pathname = usePathname();
  const failedOn = useRef(pathname);
  useEffect(() => {
    if (pathname === failedOn.current) return;
    failedOn.current = pathname;
    router.refresh();
  }, [pathname, router]);
  return null;
}
