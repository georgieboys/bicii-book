import type { ReactNode } from "react";

import { MoneyTile, moneySizeClass, StatTile } from "@/components/domain/today/stat-tile";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { GroupChips } from "@/components/ui/link-segments";
import { RowLink, RowList } from "@/components/ui/row-list";
import { TapLink } from "@/components/ui/tap-link";
import { cn } from "@/lib/cn";
import { formatShopDay, toShopLocal } from "@/lib/dates";
import { formatQuantity, toDecimal } from "@/lib/money";
import {
  DIMENSIONS,
  DIMENSION_VALUES,
  OWNERSHIP_LABELS,
  formatBucketLabel,
  formatDuration,
  reportHref,
  type BreakdownRow,
  type MechanicActivity,
  type PeriodActivity,
  type PeriodSummary,
  type ReportDimension,
  type ReportGrain,
  type ReportLine,
  type SeriesBucket,
  type StockValueRow,
} from "@/lib/period-reports";
import { plural } from "@/lib/plural";
import {
  afterFeesLabel,
  feesLessHint,
  formatSignedMoney,
  provisionalNote,
  shopifyFeePendingNote,
  stripeFeePendingNote,
} from "@/lib/reports";

/**
 * The server-rendered parts of /reports and /reports/lines (Phase 9; SPEC
 * §19.2, §21, §22; DESIGN "Reports"). Every amount arrives as a fixed-2
 * string computed by Postgres; nothing here adds money up. A cost-derived
 * figure the database withheld (D30) is null: its tile or column is not
 * rendered at all, never shown as 0. `showCosts` (hasPermission
 * view_costs) only chooses the layout.
 */

const isNegative = (amount: string | null) => amount !== null && toDecimal(amount).isNegative();

export { ExportLink } from "./export-link";

/** A Reports section: an h2, a description and actions on the right. */
export function ReportSection({
  id,
  title,
  description,
  actions,
  children,
  className,
}: {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("flex scroll-mt-32 flex-col gap-3", className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={id} className="text-2xl leading-tight">
            {title}
          </h2>
          {description ? <p className="text-sm text-dust-500">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** Beside the sidebar an iPad has room for three; six in a row need a wide screen. */
const tileGrid = "grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6";

/** The period's figures (report_period_summary): gross and counts for all, costs with view_costs. */
export function SummaryTiles({
  summary,
  showCosts,
}: {
  summary: PeriodSummary;
  showCosts: boolean;
}) {
  const c = summary.currency;
  const costs = showCosts && summary.costTotal !== null;
  const provisional = provisionalNote(summary.costPendingLines);
  const feePending = costs ? stripeFeePendingNote(summary.stripeFeePendingJobs) : null;
  const fees =
    costs && summary.stripeFees !== null && !toDecimal(summary.stripeFees).isZero()
      ? summary.stripeFees
      : null;
  // D274: the sales' and jobs' shares of their orders' Shopify fees.
  const shopify =
    costs && summary.shopifyFees !== null && !toDecimal(summary.shopifyFees).isZero()
      ? summary.shopifyFees
      : null;
  const shopifyPending = costs
    ? shopifyFeePendingNote(summary.shopifyFeePendingSales, summary.shopifyFeePendingJobs)
    : null;
  const counts = `${summary.jobCount} · ${summary.saleCount} · ${summary.lineCount}`;
  // One size for the block: sized each on its own, the largest sum is the smallest print.
  const chars = Math.max(
    ...[
      summary.saleTotal,
      summary.costTotal,
      summary.yieldTotal,
      summary.cultCommons,
      fees,
      shopify,
      summary.afterCc,
    ].map((amount) => (amount === null ? 0 : formatSignedMoney(amount, c).length)),
  );
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Period figures" className={tileGrid}>
        <MoneyTile label="Gross sales" amount={summary.saleTotal} currency={c} chars={chars} />
        <StatTile
          label="Jobs · sales · lines"
          value={
            <span className={cn("whitespace-nowrap", moneySizeClass(counts.length))}>{counts}</span>
          }
        />
        {costs ? (
          <>
            <MoneyTile
              label="Direct costs"
              amount={summary.costTotal!}
              currency={c}
              chars={chars}
            />
            <MoneyTile
              label="Yield"
              amount={summary.yieldTotal!}
              currency={c}
              chars={chars}
              tone={isNegative(summary.yieldTotal) ? "danger" : "neutral"}
              hint={
                isNegative(summary.yieldTotal) ? (
                  <span className="font-semibold text-danger-deep">Loss</span>
                ) : undefined
              }
            />
            <MoneyTile
              label="Cult Commons"
              amount={summary.cultCommons!}
              currency={c}
              chars={chars}
              hint={
                fees || shopify
                  ? feesLessHint(
                      "30% of each line's positive yield",
                      fees ? (summary.stripeFeesBorne ?? "0") : null,
                      shopify ? (summary.shopifyFeesBorne ?? "0") : null,
                      c,
                    )
                  : "Sum of 30% of each line's positive yield"
              }
            />
            {fees ? (
              <MoneyTile
                label="Stripe fees"
                amount={fees}
                currency={c}
                chars={chars}
                hint="Less GST; borne by Cult Commons up to each job's share"
              />
            ) : null}
            {shopify ? (
              <MoneyTile
                label="Shopify fees"
                amount={shopify}
                currency={c}
                chars={chars}
                hint="Less GST; borne by Cult Commons up to each sale's or job's share"
              />
            ) : null}
            <MoneyTile
              label={afterFeesLabel(Boolean(fees), Boolean(shopify))}
              amount={summary.afterCc!}
              currency={c}
              chars={chars}
            />
          </>
        ) : null}
      </div>
      {costs ? null : (
        <p className="text-sm text-dust-700">
          Costs, yield and Cult Commons need the View costs permission.
        </p>
      )}
      {provisional ? (
        <p role="note" className="text-sm font-medium text-waiting-deep">
          {provisional}
        </p>
      ) : null}
      {feePending ? (
        <p role="note" className="text-sm font-medium text-waiting-deep">
          {feePending}
        </p>
      ) : null}
      {shopifyPending ? (
        <p role="note" className="text-sm font-medium text-waiting-deep">
          {shopifyPending}
        </p>
      ) : null}
    </div>
  );
}

/** One compact figure in the sale-basis row. */
function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-2xl border border-hairline bg-card px-4 py-3">
      <dt className="eyebrow text-dust-500">{label}</dt>
      <dd className="font-display text-xl font-extrabold tabular-nums">{value}</dd>
      {hint ? <dd className="text-sm text-dust-500">{hint}</dd> : null}
    </div>
  );
}

/**
 * The sale basis's second row (SPEC §19.1 over the period): consignment
 * sales; with view_costs new consignor liability, settlements paid and
 * purchases received (D105); refunds as their own line, never netted
 * (D102); and the foreign-currency exclusions (D104).
 */
export function SaleBasisFigures({
  summary,
  showCosts,
}: {
  summary: PeriodSummary;
  showCosts: boolean;
}) {
  const c = summary.currency;
  const m = (v: string) => formatSignedMoney(v, c);
  const count = summary.consignmentSales ?? 0;
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summary.consignmentSalesTotal !== null ? (
          <Figure
            label="Consignment sales"
            value={m(summary.consignmentSalesTotal)}
            hint={count === 1 ? "1 sale or job" : `${count} sales or jobs`}
          />
        ) : null}
        {showCosts && summary.newConsignorLiability !== null ? (
          <Figure label="New consignor liability" value={m(summary.newConsignorLiability)} />
        ) : null}
        {showCosts && summary.settlementsPaid !== null ? (
          <Figure label="Settlements paid" value={m(summary.settlementsPaid)} />
        ) : null}
        {showCosts && summary.purchasesReceived !== null ? (
          <Figure label="Received from suppliers" value={m(summary.purchasesReceived)} />
        ) : null}
      </dl>
      {summary.refundCount !== null && summary.refundCount > 0 && summary.refundsTotal !== null ? (
        <p role="note" className="text-sm font-medium">
          Refunds recorded: {m(summary.refundsTotal)} ({summary.refundCount}) — not deducted from
          the figures above
        </p>
      ) : null}
    </div>
  );
}

/** D104: lines in another currency are left out of every total, and said so. */
export function ForeignCurrencyNote({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <p role="note" className="text-sm font-medium text-waiting-deep">
      {count === 1
        ? "1 line in another currency is left out of these totals."
        : `${count} lines in another currency are left out of these totals.`}{" "}
      <TapLink href="/reports/exceptions" className="inline-flex min-h-tap items-center underline">
        See exceptions
      </TapLink>
    </p>
  );
}

/**
 * The period in buckets (report_period_series): a date label, gross with
 * a thin bar proportional to the largest bucket's gross (presentation
 * only: the ratio of two database strings), and yield with view_costs.
 * Buckets cut by the range are marked partial; those still to come are left
 * out. The days of a month stand in two columns where there is room.
 */
export function SeriesList({
  buckets,
  grain,
  today,
  showCosts,
}: {
  buckets: readonly SeriesBucket[];
  grain: ReportGrain;
  /** The shop's today ('YYYY-MM-DD'). */
  today: string;
  showCosts: boolean;
}) {
  const shown = buckets.filter((b) => b.start <= today);
  const max = shown.reduce(
    (top, b) => (toDecimal(b.saleTotal).greaterThan(top) ? toDecimal(b.saleTotal) : top),
    toDecimal(0),
  );
  const width = (gross: string) => {
    if (max.isZero()) return "0%";
    const ratio = toDecimal(gross).dividedBy(max);
    const pct = Math.max(0, Math.min(1, ratio.toNumber())) * 100;
    return `${pct.toFixed(1)}%`;
  };
  return (
    <ol
      aria-label="By bucket"
      className={cn(
        "flex flex-col divide-y divide-hairline rounded-2xl border border-hairline bg-card",
        shown.length > 14 && "lg:block lg:columns-2 lg:gap-0",
      )}
    >
      {shown.map((b) => (
        <li key={b.start} className="flex break-inside-avoid flex-col gap-1 px-4 py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-semibold">
              {formatBucketLabel(grain, b.start, b.end)}
              {b.partial ? <Badge>partial</Badge> : null}
            </span>
            <span className="flex flex-wrap justify-end gap-x-3 text-sm tabular-nums">
              <span>{formatSignedMoney(b.saleTotal, b.currency)}</span>
              {showCosts && b.yieldTotal !== null ? (
                <span className={isNegative(b.yieldTotal) ? "text-danger-deep" : "text-dust-700"}>
                  Yield {formatSignedMoney(b.yieldTotal, b.currency)}
                </span>
              ) : null}
            </span>
          </div>
          <div aria-hidden="true" className="h-1.5 rounded-full bg-dust-100">
            <div className="h-full rounded-full bg-ink" style={{ width: width(b.saleTotal) }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The breakdown dimensions as a link strip (aria-current on the chosen one); a tap changes only `by`. */
export function DimensionStrip({
  params,
  by,
}: {
  params: Readonly<Record<string, string>>;
  by: ReportDimension;
}) {
  return (
    <GroupChips
      label="Break down by"
      options={DIMENSION_VALUES.map((d) => ({
        key: d,
        text: DIMENSIONS[d].label,
        href: reportHref("/reports", params, { by: d }),
        current: d === by,
      }))}
    />
  );
}

/** Yield and Cult Commons in one line, a loss in danger-deep. */
function YieldLine({
  row,
}: {
  row: Pick<BreakdownRow, "yieldTotal" | "cultCommons" | "currency">;
}) {
  if (row.yieldTotal === null || row.cultCommons === null) return null;
  return (
    <span
      className={cn(
        "text-sm tabular-nums",
        isNegative(row.yieldTotal) ? "text-danger-deep" : "text-dust-700",
      )}
    >
      Yield {formatSignedMoney(row.yieldTotal, row.currency)} · CC{" "}
      {formatSignedMoney(row.cultCommons, row.currency)}
    </span>
  );
}

/**
 * One page of the breakdown: rows on phones, a dense table from md. The
 * job dimension opens the job or sale; every other group opens its lines,
 * a page without a loading.tsx, so those are not fetched ahead. Where the
 * money needs the room (an iPad held upright), the counts and After CC go.
 */
export function BreakdownView({
  rows,
  dimension,
  showCosts,
  caption,
}: {
  rows: readonly BreakdownRow[];
  dimension: ReportDimension;
  showCosts: boolean;
  caption: string;
}) {
  const qty = dimension === "product";
  const prefetch = dimension === "job" ? undefined : false;
  const right = "px-2 py-2 text-right";
  const wide = showCosts ? "hidden @2xl:table-cell" : undefined;
  return (
    <div className="@container">
      <RowList label={caption} className="md:hidden">
        {rows.map((r) => (
          <RowLink key={r.key} href={r.href} prefetch={prefetch}>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate font-semibold">{r.label}</span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {formatSignedMoney(r.saleTotal, r.currency)}
                </span>
              </span>
              {r.detail ? <span className="truncate text-sm text-dust-500">{r.detail}</span> : null}
              {showCosts ? <YieldLine row={r} /> : null}
            </span>
          </RowLink>
        ))}
      </RowList>
      <div className="hidden max-h-[70dvh] overflow-auto rounded-2xl border border-hairline bg-card md:block">
        <table className="w-full text-sm tabular-nums [&_thead_th]:font-semibold [&_thead_th]:whitespace-nowrap">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-card text-left">
            <tr className="border-b border-hairline">
              <th scope="col" className="px-2 py-2">
                Name
              </th>
              <th scope="col" className={cn(right, wide)}>
                Lines
              </th>
              {qty ? (
                <th scope="col" className={cn(right, wide)}>
                  Qty
                </th>
              ) : null}
              <th scope="col" className={right}>
                Gross
              </th>
              {showCosts ? (
                <>
                  <th scope="col" className={right}>
                    Cost
                  </th>
                  <th scope="col" className={right}>
                    Yield
                  </th>
                  <th scope="col" className={right}>
                    <CultCommonsHeading />
                  </th>
                  <th scope="col" className={cn(right, wide)}>
                    After CC
                  </th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="min-w-24 px-2 py-2 text-left font-normal wrap-anywhere">
                  <TapLink
                    href={r.href}
                    prefetch={prefetch}
                    className="inline-flex min-h-tap flex-col justify-center underline-offset-2 hover:underline"
                  >
                    <span className="font-semibold">{r.label}</span>
                    {r.detail ? <span className="text-dust-500">{r.detail}</span> : null}
                  </TapLink>
                </th>
                <td className={cn(right, wide)}>{r.lineCount}</td>
                {qty ? (
                  <td className={cn(right, wide)}>
                    {r.quantity !== null ? formatQuantity(r.quantity) : "—"}
                  </td>
                ) : null}
                <MoneyCell value={r.saleTotal} currency={r.currency} />
                {showCosts ? (
                  <>
                    <MoneyCell value={r.costTotal} currency={r.currency} />
                    <MoneyCell value={r.yieldTotal} currency={r.currency} signed />
                    <MoneyCell value={r.cultCommons} currency={r.currency} />
                    <MoneyCell value={r.afterCc} currency={r.currency} signed className={wide} />
                  </>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "CC" over a narrow column, read out in full. */
export function CultCommonsHeading() {
  return (
    <>
      <span aria-hidden="true">CC</span>
      <span className="sr-only">Cult Commons</span>
    </>
  );
}

/** An amount in a dense table, on one line; "—" where there is none. */
export function MoneyCell({
  value,
  currency,
  signed = false,
  className,
}: {
  value: string | null;
  currency: string;
  /** A negative value (a loss) in danger-deep. */
  signed?: boolean;
  className?: string;
}) {
  return (
    <td
      className={cn(
        "px-2 py-2 text-right whitespace-nowrap",
        signed && isNegative(value) && "text-danger-deep",
        className,
      )}
    >
      {value === null ? "—" : formatSignedMoney(value, currency)}
    </td>
  );
}

/** The empty breakdown for a period with no lines on the basis. */
export function ReportEmpty({ copy }: { copy: string }) {
  const [first, ...rest] = copy.split(/(?<=\.) /);
  return <EmptyState title={first} description={rest.length > 0 ? rest.join(" ") : undefined} />;
}

/**
 * Stock at cost NOW (D105): quantity on hand and units per ownership, the
 * shop-owned items without a cost (not valued, D24 amended), and with
 * view_costs the shop-owned value at last cost. A figure for now, not for
 * the chosen period.
 */
export function StockValueCard({
  rows,
  showCosts,
}: {
  rows: readonly StockValueRow[];
  showCosts: boolean;
}) {
  return (
    <ul aria-label="Stock by ownership" className="grid gap-3 md:grid-cols-3">
      {rows.map((r) => (
        <li
          key={r.ownership}
          className="flex flex-col gap-1 rounded-2xl border border-hairline bg-card px-4 py-3"
        >
          <dl className="flex flex-col gap-1">
            <dt className="eyebrow text-dust-500">
              {OWNERSHIP_LABELS[r.ownership] ?? r.ownership}
            </dt>
            <dd className="tabular-nums">
              <span className="font-semibold">{r.quantityOnHand}</span> on hand ·{" "}
              <span className="font-semibold">{r.unitsInStock}</span>{" "}
              {r.unitsInStock === 1 ? "unit" : "units"} in stock
            </dd>
            {r.ownership === "shop_owned" ? (
              <>
                {showCosts && r.valueAtCost !== null ? (
                  <dd className="font-display text-2xl font-extrabold tabular-nums">
                    {formatSignedMoney(r.valueAtCost, r.currency)}{" "}
                    <span className="font-sans text-sm font-semibold text-dust-500">
                      {r.currency} at last cost
                    </span>
                  </dd>
                ) : null}
                {r.uncostedItems > 0 ? (
                  <dd className="text-sm font-medium text-waiting-deep">
                    {r.uncostedItems === 1
                      ? "1 item has no cost and is not valued"
                      : `${r.uncostedItems} items have no cost and are not valued`}
                  </dd>
                ) : null}
              </>
            ) : (
              <dd className="text-sm text-dust-500">
                Counted, not valued: not the shop&apos;s stock.
              </dd>
            )}
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** The period's activity (report_activity): each job counted on its own stamp (D31). */
export function ActivityFigures({ activity }: { activity: PeriodActivity }) {
  const a = activity;
  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label="Jobs"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7"
      >
        <StatTile label="Checked in" value={a.checkedIn} />
        <StatTile label="Started" value={a.started} />
        <StatTile label="Completed" value={a.completed} />
        <StatTile label="Ready for collection" value={a.readyForCollection} />
        <StatTile label="Collected" value={a.collected} />
        <StatTile label="Cancelled" value={a.cancelled} />
        <StatTile label="Open at end of period" value={a.openAtEnd} />
      </div>
      <p className="text-sm text-dust-500">Each counted on its own date.</p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        <Figure
          label="Check-in to completion"
          value={formatDuration(a.medianHoursToComplete)}
          hint="Median"
        />
        <Figure
          label="Completion to collection"
          value={formatDuration(a.medianHoursToCollect)}
          hint="Median"
        />
        <Figure
          label="Appointments"
          value={String(a.appointments.scheduled)}
          hint={`${a.appointments.arrived} arrived · ${plural(a.appointments.noShow, "no-show", "no-shows")} · ${a.appointments.cancelled} cancelled`}
        />
        <Figure
          label="Parts used"
          value={String(a.stock.partsConsumedQty)}
          hint={`${a.stock.partsReturnedQty} returned`}
        />
        <Figure
          label="Stock adjustments"
          value={String(a.stock.adjustments)}
          hint={
            a.stock.significantAdjustments > 0
              ? `${a.stock.significantAdjustments} significant`
              : undefined
          }
        />
        <Figure
          label="Deliveries received"
          value={String(a.stock.deliveries)}
          hint={a.stock.unitsReceived === 1 ? "1 unit" : `${a.stock.unitsReceived} units`}
        />
      </dl>
      <p className="text-sm text-dust-500">Appointments by the day they were booked for.</p>
    </div>
  );
}

/** Jobs per lead mechanic (D103): checked in, completed and collected in the period, open now. */
export function MechanicList({ rows }: { rows: readonly MechanicActivity[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-dust-500">No jobs had a lead mechanic in this period.</p>;
  }
  return (
    <ul
      aria-label="By mechanic"
      className="divide-y divide-hairline rounded-2xl border border-hairline bg-card"
    >
      {rows.map((r) => (
        <li
          key={r.staffId}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
        >
          <span className="font-semibold">
            {r.name}
            {r.active ? null : <Badge className="ml-2">Inactive</Badge>}
          </span>
          <span className="text-sm text-dust-700 tabular-nums">
            {r.checkedIn} checked in · {r.completed} completed · {r.collected} collected ·{" "}
            {r.openNow} open now
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A line's basis date as a shop-local day and time ("Mon, 5 Oct 2026 14:05"). */
export function lineDate(line: Pick<ReportLine, "basisAt">): string {
  const local = toShopLocal(line.basisAt);
  return `${formatShopDay(local.slice(0, 10))} ${local.slice(11, 16)}`;
}
