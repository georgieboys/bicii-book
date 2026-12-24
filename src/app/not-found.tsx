import type { Metadata } from "next";

import { StatusLink } from "@/components/shell/status-link";
import { StatusScreen } from "@/components/shell/status-screen";
import { buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <StatusScreen
      code="404 · Not found"
      title="Nothing here"
      actions={
        <StatusLink href="/" className={buttonClasses()}>
          Go to Today
        </StatusLink>
      }
    >
      <p>
        This page doesn&apos;t exist, or the record was removed. If you scanned a label, check it
        belongs to BICII.
      </p>
    </StatusScreen>
  );
}
