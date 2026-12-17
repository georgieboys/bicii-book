"use client";

import { useTransition } from "react";

import { reviewShopSuggestionAction } from "@/app/(staff)/shop-suggestions/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/call-action";
import type { ShopSuggestionStatus } from "@/lib/shop-suggestions";

/**
 * Done and Dismiss on one shop suggestion (D127). Done: the directory was
 * changed (or already said so). Dismiss: nothing to change. Either can be
 * swapped for the other later; nothing is published from here.
 */
export function ShopSuggestionActions({
  id,
  shopName,
  status,
}: {
  id: string;
  shopName: string;
  status: ShopSuggestionStatus;
}) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const mark = (next: "done" | "dismissed") =>
    start(async () => {
      const r = await callAction(() => reviewShopSuggestionAction({ id, status: next }));
      if (!r.ok) toast({ title: "Not saved", description: r.error, tone: "error" });
    });
  return (
    <span className="flex flex-wrap gap-2">
      {status !== "done" ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => mark("done")}
          pending={pending}
          pendingLabel="Saving…"
          aria-label={`Mark ${shopName} done`}
        >
          Done
        </Button>
      ) : null}
      {status !== "dismissed" ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => mark("dismissed")}
          disabled={pending}
          aria-label={`Dismiss ${shopName}`}
        >
          Dismiss
        </Button>
      ) : null}
    </span>
  );
}
