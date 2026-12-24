import { TapLink } from "@/components/ui/tap-link";
import { formatMoney } from "@/lib/money";
import { formatMonth, type MyServicePay } from "@/lib/payouts";

import { TodaySection } from "./stat-tile";

/**
 * "Your service pay for <month>" on Today (server; D277): for a staff
 * member with service pay, their pay and what has been paid, for the month
 * My pay opens on. Hidden without service pay, or before it starts.
 */
export function MyPayCard({ pay }: { pay: MyServicePay }) {
  if (!pay.figures) return null;
  return (
    <TodaySection
      id="today-my-pay"
      title={`Your service pay for ${formatMonth(pay.month)}: ${formatMoney(pay.figures.pay, pay.currency)}, ${formatMoney(pay.figures.paid, pay.currency)} paid`}
      actions={
        <TapLink
          href={`/my-pay?month=${pay.month}`}
          className="inline-flex min-h-tap items-center text-sm font-semibold underline"
        >
          Open My pay
        </TapLink>
      }
    >
      {null}
    </TodaySection>
  );
}
