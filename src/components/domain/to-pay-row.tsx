import type { JobPayments } from "@/lib/domain/payments";
import { formatMoney } from "@/lib/money";
import { collectedNotes, paidHow, paidSummary } from "@/lib/payments";

import { RecordPaymentButton, type PaymentsCardJob } from "./payments-card";
import { RefreshPageButton } from "./refresh-page-button";

/**
 * What is left to pay on a completed or ready-for-collection job, where the
 * counter looks first: the amount, what was paid already, and Record payment
 * with that amount filled in. The button is outlined and nothing waits for
 * it: money taken as the bike leaves need not be recorded (D161e). A bill
 * that is paid says so instead, and so does one with no line on it: it may
 * only have been forgotten. While Stripe is still confirming a payment it
 * says what the Collected confirmation says, and leads to the card that has
 * Check with Stripe; when the payments could not be read it says that, with
 * Refresh. A fragment: the page puts Add service (on an empty bill) and Tell
 * the customer in the same row. Every figure is Postgres's.
 */
export function ToPayRow({
  job,
  payments,
  emptyBill,
  canRecord,
}: {
  job: PaymentsCardJob;
  /** Null when they could not be read. */
  payments: JobPayments | null;
  /** No live line: a bill of $0.00 that has one is free work, and is left alone. */
  emptyBill: boolean;
  canRecord: boolean;
}) {
  if (!payments) {
    return (
      <>
        <p className="grow basis-48 text-sm font-semibold text-waiting-deep">
          {collectedNotes(null)}
        </p>
        <RefreshPageButton />
      </>
    );
  }
  const { totals } = payments;
  // Outside SGD there is no balance to show.
  if (totals.balanceDue === null) return null;
  const paid = paidSummary(totals);
  const confirming = !emptyBill && Boolean(paid?.processing);
  const owed = Number(totals.balanceDue) > 0;
  const money = (amount: string) => formatMoney(amount, totals.currency);

  return (
    <>
      {confirming ? (
        <a
          href="#customer-payments"
          className="tap-area grow basis-48 text-sm font-semibold text-waiting-deep underline underline-offset-4"
        >
          {collectedNotes(totals).join(" ")}
        </a>
      ) : (
        <p className="flex grow basis-24 flex-col">
          {emptyBill ? (
            <span className="font-semibold text-waiting-deep">Nothing on the bill yet</span>
          ) : owed || Number(totals.jobTotal) === 0 ? (
            <>
              <span className="text-sm text-dust-700">To pay</span>
              <span className="text-2xl font-bold tabular-nums">{money(totals.balanceDue)}</span>
            </>
          ) : (
            <span className="font-semibold text-done-deep">
              Paid in full, {money(totals.jobTotal)}
            </span>
          )}
          {paid?.paid ? (
            <span className="text-sm">
              {paid.paid} paid {paidHow(paid)}
            </span>
          ) : null}
        </p>
      )}
      {canRecord ? (
        <RecordPaymentButton job={job} payments={payments} hidden={confirming || !owed}>
          Record payment
        </RecordPaymentButton>
      ) : null}
    </>
  );
}
