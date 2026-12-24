"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Button } from "@/components/ui/button";

/** Beside a part of the page that could not be read: reads the page again in place. */
export function RefreshPageButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      pending={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      Refresh
    </Button>
  );
}
