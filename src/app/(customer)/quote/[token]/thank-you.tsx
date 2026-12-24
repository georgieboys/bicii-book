"use client";

import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { MovedOn, pageMovesOn } from "../../moved-on";

/** The items this tab's answer approved, once the quote has an answer. */
let sent: string[] | null = null;

/**
 * Called by the quote form when the quote is answered, by what it just
 * sent or by an earlier answer: the page is read again, and shows the
 * answer that stands.
 */
export function answered(approved: string[]) {
  sent = approved;
  pageMovesOn();
}

/**
 * The answered quote's thank-you (U2-4). A quote is answered once (D142):
 * when this tab sent another answer than the one that stands, it says so
 * first. The same answer sent twice (its reply was lost) is the one that
 * stands.
 */
export function ThankYou({ approved, children }: { approved: string[]; children: ReactNode }) {
  const [late] = useState(
    () =>
      sent !== null &&
      (sent.length !== approved.length || sent.some((item) => !approved.includes(item))),
  );
  return (
    <MovedOn
      role="status"
      className={cn(
        "flex flex-col gap-2 rounded-xl p-4",
        late ? "bg-waiting-soft text-waiting-deep" : "bg-done-soft text-done-deep",
      )}
    >
      {late ? (
        <p className="font-semibold">
          This quote was already answered, so the answer you just sent doesn&apos;t count. Message
          the shop to change it.
        </p>
      ) : null}
      <p>{children}</p>
    </MovedOn>
  );
}
