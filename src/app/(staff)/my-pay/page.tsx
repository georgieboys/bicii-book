import type { Metadata } from "next";

import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TapLink } from "@/components/ui/tap-link";
import { requireStaffWith } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { getMyServicePay } from "@/lib/domain/payouts";
import { formatMoney } from "@/lib/money";
import {
  EARLIEST_PAYOUT_MONTH,
  carryOverMonth,
  carryOverWords,
  formatMonth,
  outstandingWords,
  parseMonth,
  shiftMonth,
  thisMonth,
} from "@/lib/payouts";
import { formatSignedMoney } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My pay" };

const navLink =
  "inline-flex min-h-tap items-center rounded-full px-3 font-display text-xs font-bold tracking-wide uppercase";

/**
 * My pay (D277; any active staff member): your own service pay for a month
 * and the payments recorded to you, read-only. Every figure is
 * my_service_pay's, which is your row of payout_summary; nothing about Cult
 * Commons, consignors, the services reserve or anyone else. Staff without
 * service pay see "You don't have service pay set up". No loading.tsx, so
 * the session check runs before anything streams.
 */
export default async function MyPayPage({ searchParams }: PageProps<"/my-pay">) {
  const [{ month: asked }, supabase] = await Promise.all([searchParams, createClient()]);
  const [, mine] = await requireStaffWith(
    getMyServicePay(supabase, parseMonth(Array.isArray(asked) ? asked[0] : asked)),
  );

  if (!mine) {
    return (
      <>
        <PageHeader title="My pay" description="Your service pay at month end." />
        <Card title="You don't have service pay set up">
          <p className="text-sm text-dust-700">
            Service pay is set up by the owner on Payouts. Ask them if you think you should have it.
          </p>
        </Card>
      </>
    );
  }

  const { month, currency: c, figures: f, payments } = mine;
  const label = formatMonth(month);
  const previous = month > EARLIEST_PAYOUT_MONTH ? shiftMonth(month, -1) : null;
  const next = month < thisMonth() ? shiftMonth(month, 1) : null;
  const carryWords = f ? carryOverWords(f.carryOver, c) : null;
  const carryMonth = f ? carryOverMonth(f.carryOver, f.carryFrom) : null;

  return (
    <>
      <PageHeader
        title="My pay"
        description="Your service pay at month end, and what has been paid to you."
      />

      <nav aria-label="Months" className="flex flex-wrap items-center gap-1">
        {previous ? (
          <TapLink
            href={`/my-pay?month=${previous}`}
            prefetch={false}
            className={cn(navLink, "hover:bg-dust-100")}
          >
            <span aria-hidden="true">‹&nbsp;</span>Previous month
          </TapLink>
        ) : null}
        <span aria-current="page" className={cn(navLink, "bg-ink text-paper")}>
          {label}
        </span>
        {next ? (
          <TapLink
            href={`/my-pay?month=${next}`}
            prefetch={false}
            className={cn(navLink, "hover:bg-dust-100")}
          >
            Next month<span aria-hidden="true">&nbsp;›</span>
          </TapLink>
        ) : null}
      </nav>

      {!f ? (
        <Card title={`No service pay for ${label}`}>
          <p className="text-sm text-dust-700">It is before your service pay starts.</p>
        </Card>
      ) : (
        <Card title="Your service pay" eyebrow={label}>
          {mine.settled ? (
            <p className="mb-3 text-sm text-dust-700">
              {label} counts as settled: it was paid before Payouts started counting
              {mine.trackedFrom ? ` in ${formatMonth(mine.trackedFrom)}` : ""}.
            </p>
          ) : null}
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm tabular-nums">
            <dt className="text-dust-700">Service on your jobs</dt>
            <dd className="text-right">{formatMoney(f.serviceRevenue, c)}</dd>
            <dt className="text-dust-700">After Cult Commons</dt>
            <dd className="text-right">{formatSignedMoney(f.serviceAfterCc, c)}</dd>
            <dt className="text-dust-700">Top-up from other service</dt>
            <dd className="text-right">{formatMoney(f.topUp, c)}</dd>
            <dt className="text-dust-700">
              Your pay{" "}
              {f.monthlyCap ? `(cap ${formatMoney(f.monthlyCap, c)})` : "(no cap this month)"}
            </dt>
            <dd className="text-right">{formatMoney(f.pay, c)}</dd>
            <dt className="text-dust-700">Paid</dt>
            <dd className="text-right">{formatMoney(f.paid, c)}</dd>
            <dt className="font-semibold">Still to be paid</dt>
            <dd className="text-right font-semibold">{outstandingWords(f.outstanding, c)}</dd>
          </dl>
          {carryWords ? (
            <p className="mt-3 text-sm font-medium">
              {carryWords}
              {carryMonth ? (
                <>
                  {" "}
                  <TapLink
                    href={`/my-pay?month=${carryMonth}`}
                    prefetch={false}
                    className="underline underline-offset-2"
                  >
                    See {formatMonth(carryMonth)}
                  </TapLink>
                </>
              ) : null}
            </p>
          ) : null}
          <p className="mt-3 text-sm text-dust-700">
            Your pay is the service on jobs you led, after Cult Commons, up to your monthly cap.
            Service on jobs with nobody on service pay, after ad hoc labour, tops you up to the cap.
          </p>
        </Card>
      )}

      <Card title="Payments to you" eyebrow={label} flush={payments.length > 0}>
        {payments.length === 0 ? (
          <p className="text-sm text-dust-700">No payments recorded to you for {label} yet.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start gap-3 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className={cn("font-medium", p.reversed && "line-through")}>
                    Paid {formatDate(p.paidAt)}
                  </p>
                  {p.reference ? <p className="text-sm text-dust-500">{p.reference}</p> : null}
                  {p.reversed ? (
                    <p className="text-sm text-danger-deep">Reversed: {p.reversalReason}</p>
                  ) : null}
                </div>
                <span
                  className={cn(
                    "shrink-0 font-semibold tabular-nums",
                    p.reversed && "line-through",
                  )}
                >
                  {formatMoney(p.amount, c)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
