"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { ErrorScreen } from "@/components/shell/error-screen";
import { StatusLink } from "@/components/shell/status-link";
import { Button, buttonClasses } from "@/components/ui/button";

/**
 * A staff page that failed unexpectedly, shown inside the shell: the
 * header, the menus and the photos still uploading (PhotoUploadsProvider)
 * stay. error.js does not cover the layout beside it, so an error in the
 * shell itself still reaches src/app/error.tsx.
 */
export default function StaffError({
  error,
  retry,
  reset,
}: {
  error: Error & { digest?: string };
  retry: () => void;
  reset: () => void;
}) {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const [pending, startTransition] = useTransition();

  // Next takes this screen away when the path changes, but not when only the
  // query does: a menu tap from /jobs?view=mine to /jobs would leave it up.
  const shownFor = useRef(query);
  useEffect(() => {
    if (shownFor.current === query) return;
    shownFor.current = query;
    startTransition(() => reset());
  }, [query, reset]);

  // Nor does it when nothing changes: this page's own menu entry, tapped
  // again, would load the page and still leave the screen up.
  useEffect(() => {
    const onClick = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("a")?.href === window.location.href) {
        startTransition(() => retry());
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [retry]);

  return (
    <ErrorScreen
      digest={error.digest}
      actions={
        <>
          <Button pending={pending} onClick={() => startTransition(() => retry())}>
            Try again
          </Button>
          {pathname === "/" && !query ? null : (
            <StatusLink href="/" className={buttonClasses({ variant: "outline" })}>
              Go to Today
            </StatusLink>
          )}
        </>
      }
    />
  );
}
