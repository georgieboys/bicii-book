"use client";

import { ErrorScreen } from "@/components/shell/error-screen";
import { Button, buttonClasses } from "@/components/ui/button";

/**
 * Unexpected errors below the root layout: the pages outside the staff
 * area, and the staff layout itself. A staff page that fails keeps the
 * shell around it ((staff)/error.tsx).
 */
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <ErrorScreen
      digest={error.digest}
      actions={
        <>
          <Button onClick={() => retry()}>Reload this page</Button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- see StatusScreen */}
          <a href="/" className={buttonClasses({ variant: "outline" })}>
            Go to Today
          </a>
        </>
      }
    />
  );
}
