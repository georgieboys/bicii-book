"use client";

import { useTransition } from "react";

import { reviewCounterPaymentAction } from "@/app/(staff)/jobs/payment-actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/call-action";

/** "Looks right" on a row of CounterReviewList (D270): the payment leaves the list. */
export function ReviewCounterPaymentButton({ counterPaymentId }: { counterPaymentId: string }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const review = () =>
    start(async () => {
      const r = await callAction(() => reviewCounterPaymentAction({ counterPaymentId }));
      if (!r.ok) toast({ title: "Not saved", description: r.error, tone: "error" });
    });
  return (
    <Button size="sm" variant="outline" onClick={review} pending={pending} pendingLabel="Saving…">
      Looks right
    </Button>
  );
}
