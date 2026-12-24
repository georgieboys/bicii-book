import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { ActivityList } from "@/components/domain/today/activity-list";
import { AdjustmentList } from "@/components/domain/today/adjustment-list";
import { AppointmentsSection, TodayArrivals } from "@/components/domain/today/appointments-section";
import { CounterReviewList } from "@/components/domain/today/counter-review-list";
import { DayNavigator } from "@/components/domain/today/day-navigator";
import { ExceptionList } from "@/components/domain/today/exception-list";
import { FinancialEntries } from "@/components/domain/today/financial-entries";
import { LowStockList } from "@/components/domain/today/low-stock-list";
import { PayOwners } from "@/components/domain/today/pay-owners";
import { MyPayCard } from "@/components/domain/today/my-pay";
import { ToPay } from "@/components/domain/today/to-pay";
import { RefreshButton } from "@/components/domain/today/refresh-button";
import { SectionPart, SectionSkeleton } from "@/components/domain/today/section-loader";
import {
  MoneyTile,
  StatTile,
  TileGrid,
  TodaySection,
  longestAmount,
} from "@/components/domain/today/stat-tile";
import { WeekStrip } from "@/components/domain/today/week-strip";
import { EmptyState } from "@/components/ui/empty-state";
import { TapLink } from "@/components/ui/tap-link";
import { canVoidCounterPayment, hasPermission } from "@/lib/auth/permissions";
import { early, requireStaff } from "@/lib/auth/session";
import {
  EARLIEST_SHOP_DAY,
  formatShopDay,
  formatShopDayLong,
  formatShopDayShort,
  formatTime,
  greetingFor,
  parseShopDay,
  shiftShopDay,
  shopToday,
} from "@/lib/dates";
import { DbError } from "@/lib/db-errors";
import { getTodayDashboard } from "@/lib/domain/reports";
import { getTodayLists, type TodayLists } from "@/lib/domain/today";
import { logger } from "@/lib/logger";
import {
  ACTIVITY_FLOWS,
  TILE_LINKS,
  lossNote,
  afterFeesLabel,
  feesLessHint,
  provisionalNote,
  shopifyFeePendingNote,
  stripeFeePendingNote,
  weekStrip,
  type TodayDashboard,
} from "@/lib/reports";
import { toDecimal } from "@/lib/money";
import { plural } from "@/lib/plural";
import { createClient } from "@/lib/supabase/server";
import { OVERDUE_AFTER_DAYS } from "@/lib/workshop";

export const metadata: Metadata = { title: "Today" };

const isRangeInvalid = (err: unknown) =>
  err instanceof DbError && err.code === "P0001" && err.message === "report_range_invalid";

/**
 * A read of Today for `asked`: of the database's today when nothing (or
 * today or later, by this server's clock) is asked. If the database refuses
 * an explicit day as in its future (clocks either side of Singapore
 * midnight), it reads its today instead: a day choice never errors (D35).
 */
async function forDay<T>(
  asked: string | null,
  read: (day: string | null) => Promise<T>,
): Promise<T> {
  if (asked === null || asked >= shopToday()) return read(null);
  try {
    return await read(asked);
  } catch (err) {
    if (isRangeInvalid(err)) return read(null);
    throw err;
  }
}

/** The page's two reads, already running. */
type Reading = {
  dash: Promise<TodayDashboard>;
  /** Null when the lists could not be read: the figures show without them. */
  lists: Promise<TodayLists | null>;
};

/**
 * Today (SPEC §19.1; PLAN D30-D35, D41): the shop's day on one screen. Two
 * reads, started together beside the session check, since the database
 * checks the caller itself: the figures (today_dashboard), and every list
 * under them (today_lists; ADR-031), which stream in after the figures. The
 * database decides which day is today. `?day=YYYY-MM-DD` shows an earlier
 * day, from EARLIEST_SHOP_DAY (flows, money, stock and activity; no
 * snapshot, no exceptions, no arrivals list); `?entries=open` opens "What
 * makes up these figures".
 *
 * No loading.tsx at the group root (DESIGN "Loading"): it would commit a
 * 200 before child pages' 403s.
 */
export default async function TodayPage({ searchParams }: PageProps<"/">) {
  const { day: raw, entries } = await searchParams;
  const parsed = parseShopDay(Array.isArray(raw) ? raw[0] : raw);
  // Before EARLIEST_SHOP_DAY is treated like garbage: today.
  const asked = parsed !== null && parsed >= EARLIEST_SHOP_DAY ? parsed : null;
  const supabase = await createClient();
  const dash = early(forDay(asked, (day) => getTodayDashboard(supabase, day)));
  const lists = early(forDay(asked, (day) => getTodayLists(supabase, day)));
  const staff = await requireStaff();
  const reading: Reading = {
    dash,
    lists: lists.catch((err) => {
      logger.error({ err }, "today lists failed to load");
      return null;
    }),
  };
  const firstName = staff.displayName.split(/\s+/)[0];
  // U1-2: the greeting and placeholders at once, after the session check
  // (so its redirect and 403 keep their status), while the dashboard loads.
  // No key for the day: stepping to another one leaves this one on screen
  // until the new one is complete, so no figure stands under another day,
  // and the focus and whatever was opened stay where they are.
  return (
    <Suspense fallback={<TodayLoading asked={asked} firstName={firstName} />}>
      <TodayContent staff={staff} reading={reading} entries={entries} />
    </Suspense>
  );
}

/** Today's header and section placeholders while the dashboard RPC runs. */
function TodayLoading({ asked, firstName }: { asked: string | null; firstName: string }) {
  const today = asked === null || asked >= shopToday();
  return (
    <>
      <header className="flex flex-col gap-2 pt-4 sm:pt-6">
        <p className="flex min-h-8 items-center text-dust-500">
          <span className="eyebrow">{today ? formatShopDay(shopToday()) : "Past day"}</span>
        </p>
        <h1 className="text-3xl sm:text-5xl">
          {today ? `${greetingFor(new Date())}, ${firstName}` : formatShopDayLong(asked)}
        </h1>
      </header>
      <div role="status" className="sr-only">
        Loading the day…
      </div>
      <div className="mt-6 flex flex-col gap-6">
        <SectionSkeleton rows={2} />
        <SectionSkeleton rows={4} />
        <SectionSkeleton rows={3} />
      </div>
    </>
  );
}

async function TodayContent({
  staff,
  reading,
  entries,
}: {
  staff: Awaited<ReturnType<typeof requireStaff>>;
  reading: Reading;
  entries: string | string[] | undefined;
}) {
  const dash = await reading.dash;
  const { day, isToday } = dash;
  const list = <K extends keyof TodayLists>(key: K): Promise<TodayLists[K] | null> =>
    reading.lists.then((lists) => lists && lists[key]);

  const canSeeEntries = dash.money !== null && hasPermission(staff, "view_financial_reports");
  const showCosts = dash.money?.costs != null;
  const firstName = staff.displayName.split(/\s+/)[0];
  const generated = new Date(dash.generatedAt);
  const nextDay = shiftShopDay(day, 1);
  const flowsTitle = isToday ? "Today" : `On ${formatShopDayShort(day)}`;
  const w = dash.workshop;
  const flowHref = (count: number, anchor: string) => (count > 0 ? `#${anchor}` : null);
  const anchorOf = (flow: (typeof ACTIVITY_FLOWS)[number]["flow"]) =>
    ACTIVITY_FLOWS.find((f) => f.flow === flow)!.anchor;

  return (
    <>
      <header className="flex flex-col gap-2 pt-4 sm:pt-6">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <p className="eyebrow text-dust-500">{isToday ? formatShopDay(day) : "Past day"}</p>
          <RefreshButton generatedAt={dash.generatedAt} label={formatTime(generated)} />
        </div>
        <h1 className="text-3xl sm:text-5xl">
          {isToday ? `${greetingFor(generated)}, ${firstName}` : formatShopDayLong(day)}
        </h1>
        <DayNavigator
          day={day}
          isToday={isToday}
          min={EARLIEST_SHOP_DAY}
          max={isToday ? day : shopToday()}
          previousHref={day > EARLIEST_SHOP_DAY ? `/?day=${shiftShopDay(day, -1)}` : null}
          nextHref={isToday ? null : nextDay >= shopToday() ? "/" : `/?day=${nextDay}`}
        />
      </header>

      {dash.now ? (
        <TodaySection
          id="today-now"
          title="Right now"
          description="Jobs in the workshop at this moment."
        >
          <TileGrid columns={3}>
            <StatTile label="Received" value={dash.now.received} href={TILE_LINKS.received} />
            <StatTile label="Waiting" value={dash.now.waiting} href={TILE_LINKS.waiting} />
            <StatTile
              label="Ready to start"
              value={dash.now.readyToStart}
              href={TILE_LINKS.ready_to_start}
            />
            <StatTile
              label="In progress"
              value={dash.now.inProgress}
              href={TILE_LINKS.in_progress}
            />
            <StatTile
              label="Awaiting collection"
              value={dash.now.awaitingCollection}
              hint="Completed, not yet collected"
              href={TILE_LINKS.awaiting_collection}
            />
            <StatTile
              label="Overdue"
              value={dash.now.overdue}
              tone={dash.now.overdue > 0 ? "danger" : "neutral"}
              hint={`Open more than ${OVERDUE_AFTER_DAYS} days`}
              href={TILE_LINKS.overdue}
            />
          </TileGrid>
        </TodaySection>
      ) : null}

      <AppointmentsSection appointments={dash.appointments}>
        {isToday ? (
          <Suspense fallback={<SectionSkeleton rows={3} />}>
            <SectionPart part={list("arrivals")}>
              {(summary) => <TodayArrivals summary={summary} />}
            </SectionPart>
          </Suspense>
        ) : null}
      </AppointmentsSection>

      {/* What someone must do stands before what the day adds up to. */}
      {dash.now ? (
        <TodaySection
          id="today-attention"
          title="Needs attention"
          actions={
            <>
              <Suspense fallback={null}>
                <SectionPart part={list("exceptions")} failed={null}>
                  {({ total }) => (
                    <span className="text-sm text-dust-500 tabular-nums">
                      {plural(total, "item", "items")}
                    </span>
                  )}
                </SectionPart>
              </Suspense>
              {/* Phase 9: the full list, grouped, on /reports/exceptions. */}
              <TapLink
                href="/reports/exceptions"
                className="inline-flex min-h-tap items-center text-sm font-semibold underline"
              >
                See all<span className="sr-only"> exceptions</span>
              </TapLink>
            </>
          }
        >
          {/* As high as three rows, a usual day: the page stays put when they arrive. */}
          <Suspense fallback={<SectionSkeleton rows={11} />}>
            <SectionPart part={list("exceptions")}>
              {({ rows, total }) => (
                <ExceptionList rows={rows} total={total} first={5} moreHref="/reports/exceptions" />
              )}
            </SectionPart>
          </Suspense>
        </TodaySection>
      ) : null}

      {/* D270, D272: counter payments a mechanic recorded, for an admin or manager. */}
      {isToday && canVoidCounterPayment(staff) ? (
        <Suspense fallback={<SectionSkeleton rows={1} />}>
          <SectionPart part={list("counterReview")}>
            {(review) => <CounterReviewList rows={review.rows} total={review.total} />}
          </SectionPart>
        </Suspense>
      ) : null}

      <TodaySection
        id="today-flows"
        title={flowsTitle}
        description="Jobs whose check-in, start, completion or collection falls on this day."
      >
        <TileGrid columns={3}>
          <StatTile
            label="Checked in"
            value={w.checkedIn}
            href={flowHref(w.checkedIn, anchorOf("checkedIn"))}
          />
          <StatTile
            label="Started"
            value={w.started}
            href={flowHref(w.started, anchorOf("started"))}
          />
          <StatTile
            label="Completed"
            value={w.completed}
            href={flowHref(w.completed, anchorOf("completed"))}
          />
          <StatTile
            label="Ready for collection"
            value={w.readyForCollection}
            href={flowHref(w.readyForCollection, anchorOf("readyForCollection"))}
          />
          <StatTile
            label="Collected"
            value={w.collected}
            href={flowHref(w.collected, anchorOf("collected"))}
          />
          {w.cancelled > 0 ? (
            <StatTile
              label="Cancelled"
              value={w.cancelled}
              href={flowHref(w.cancelled, anchorOf("cancelled"))}
            />
          ) : null}
        </TileGrid>
      </TodaySection>

      {dash.money ? (
        <MoneySection dash={dash}>
          {canSeeEntries ? (
            <Suspense fallback={<SectionSkeleton rows={2} />}>
              <SectionPart part={list("entries")}>
                {(rows) => <FinancialEntries entries={rows} open={entries === "open"} />}
              </SectionPart>
            </Suspense>
          ) : null}
        </MoneySection>
      ) : null}

      <TodaySection id="today-stock" title="Stock">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            <StatTile
              label="Parts used"
              value={dash.stock.partsConsumedQty}
              hint={
                <>
                  {dash.stock.partsConsumedLines === 1
                    ? "on 1 job line"
                    : `on ${dash.stock.partsConsumedLines} job lines`}
                  {dash.stock.partsReturnedQty > 0
                    ? ` · ${dash.stock.partsReturnedQty} returned`
                    : ""}
                </>
              }
            />
            <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-card px-4 py-3">
              <dl className="flex flex-col gap-1">
                <dt className="eyebrow text-dust-500">Stock adjustments</dt>
                <dd className="font-display text-3xl leading-none font-extrabold tabular-nums sm:text-4xl">
                  {dash.stock.adjustments}
                </dd>
              </dl>
              {dash.stock.significantAdjustments > 0 ? (
                <p className="text-sm font-medium text-waiting-deep">
                  {dash.stock.significantAdjustments} significant
                </p>
              ) : null}
              {dash.stock.adjustments > 0 ? (
                <Suspense fallback={<SectionSkeleton rows={2} />}>
                  <SectionPart part={list("adjustments")}>
                    {(rows) => <AdjustmentList rows={rows} />}
                  </SectionPart>
                </Suspense>
              ) : null}
            </div>
          </div>
          {dash.now ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-hairline bg-card px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <dl className="flex flex-col gap-1">
                  <dt className="eyebrow text-dust-500">Low stock</dt>
                  <dd
                    className={
                      dash.now.lowStock > 0
                        ? "font-display text-3xl leading-none font-extrabold text-waiting-deep tabular-nums sm:text-4xl"
                        : "font-display text-3xl leading-none font-extrabold tabular-nums sm:text-4xl"
                    }
                  >
                    {dash.now.lowStock}
                  </dd>
                </dl>
                <div className="flex flex-wrap items-center justify-end gap-x-4">
                  {/* Purchasing (Phase 7): a draft order from what is low (D66), when a
                      shop-owned product is (D62): consigned products count as low stock
                      too, but are restocked by intake. */}
                  <Suspense fallback={null}>
                    <SectionPart part={list("lowStock")} failed={null}>
                      {({ reorder }) =>
                        reorder ? (
                          <TapLink
                            href="/purchasing/reorder"
                            className="inline-flex min-h-tap items-center text-sm font-semibold underline"
                          >
                            Reorder
                          </TapLink>
                        ) : null
                      }
                    </SectionPart>
                  </Suspense>
                  <TapLink
                    href="/inventory?filter=low"
                    className="inline-flex min-h-tap items-center text-sm font-semibold underline"
                  >
                    See all<span className="sr-only"> low stock</span>
                  </TapLink>
                </div>
              </div>
              {dash.now.lowStock > 0 ? (
                <Suspense fallback={<SectionSkeleton rows={3} />}>
                  <SectionPart part={list("lowStock")}>
                    {({ items }) => <LowStockList items={items} />}
                  </SectionPart>
                </Suspense>
              ) : (
                <p className="text-sm text-dust-500">Nothing is at or below its reorder point.</p>
              )}
            </div>
          ) : null}
        </div>
      </TodaySection>

      {/* D276: what the owner transfers at month end (admins only). A failed
          read only hides the card (Payouts shows the error). */}
      {isToday && staff.role === "admin" ? (
        <Suspense fallback={null}>
          <SectionPart part={list("toPay")} failed={null}>
            {(toPay) => <ToPay {...toPay} />}
          </SectionPart>
        </Suspense>
      ) : null}

      {/* D277: a staff member's own service pay (hidden without it, or when it cannot be read). */}
      {isToday ? (
        <Suspense fallback={null}>
          <SectionPart part={list("myPay")} failed={null}>
            {(mine) => <MyPayCard pay={mine} />}
          </SectionPart>
        </Suspense>
      ) : null}

      {/* Who is owed for consigned items that sold (manage_consignments); hidden when nobody is. */}
      {isToday && hasPermission(staff, "manage_consignments") ? (
        <Suspense fallback={null}>
          <SectionPart part={list("owners")}>
            {(owed) => (owed.consignors.length > 0 ? <PayOwners owed={owed} /> : null)}
          </SectionPart>
        </Suspense>
      ) : null}

      <TodaySection id="today-activity" title="Activity">
        <Suspense fallback={<SectionSkeleton rows={4} />}>
          <SectionPart part={list("activity")}>
            {(rows) =>
              rows.length === 0 ? (
                <EmptyState
                  title="Nothing happened on this day"
                  description="No job was checked in, started, completed, collected or cancelled."
                />
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {ACTIVITY_FLOWS.map(({ flow, label, anchor }) => {
                    const list = rows.filter((r) => r.on[flow]);
                    const always =
                      flow === "checkedIn" || flow === "completed" || flow === "collected";
                    return always || list.length > 0 ? (
                      <ActivityList key={flow} label={label} anchor={anchor} rows={list} />
                    ) : null;
                  })}
                </div>
              )
            }
          </SectionPart>
        </Suspense>
      </TodaySection>

      <TodaySection id="today-week" title="Last 7 days" className="mb-4">
        <Suspense fallback={<SectionSkeleton rows={7} />}>
          <SectionPart part={list("week")}>
            {(rows) => (
              <WeekStrip
                days={weekStrip(rows, day)}
                selected={day}
                showMoney={dash.money !== null}
                showCosts={showCosts}
              />
            )}
          </SectionPart>
        </Suspense>
      </TodaySection>
    </>
  );
}

/** Today's Money (view_financial_reports; costs with view_costs, D30). */
function MoneySection({ dash, children }: { dash: TodayDashboard; children: ReactNode }) {
  const money = dash.money!;
  const costs = money.costs;
  const c = money.currency;
  const loss = costs ? lossNote(costs.lossLines, costs.lossTotal, c) : null;
  const provisional = costs ? provisionalNote(money.costPendingLines) : null;
  // D273: Cult Commons and BICII after it are net of the day's Stripe fees.
  const fees = costs && !toDecimal(costs.stripeFees).isZero() ? costs : null;
  const feePending = costs ? stripeFeePendingNote(costs.stripeFeePendingJobs) : null;
  // D274: and net of the day's sales' and jobs' shares of Shopify fees.
  const shopify = costs && !toDecimal(costs.shopifyFees).isZero() ? costs : null;
  const shopifyPending = costs
    ? shopifyFeePendingNote(costs.shopifyFeePendingSales, costs.shopifyFeePendingJobs)
    : null;
  const chars = costs
    ? longestAmount(c, [
        costs.cogs,
        costs.yield,
        costs.cultCommons,
        fees?.stripeFees,
        shopify?.shopifyFees,
        costs.biciiAfterCc,
      ])
    : 0;
  return (
    <TodaySection
      id="today-money"
      title="Money"
      description="Jobs completed and sales recorded on this day, from each line's prices and costs when it was added or sold."
    >
      <MoneyTile label="Gross sales" amount={money.grossSales} currency={c} large />
      {costs ? (
        <TileGrid>
          <MoneyTile label="Direct costs (COGS)" amount={costs.cogs} currency={c} chars={chars} />
          <MoneyTile label="Yield" amount={costs.yield} currency={c} chars={chars} />
          <MoneyTile
            label="Cult Commons"
            amount={costs.cultCommons}
            currency={c}
            chars={chars}
            hint={
              fees || shopify
                ? feesLessHint(
                    "Each line's share of its positive yield",
                    fees?.stripeFeesBorne ?? null,
                    shopify?.shopifyFeesBorne ?? null,
                    c,
                  )
                : "Each line's share of its positive yield, at the rate it was added with"
            }
          />
          {fees ? (
            <MoneyTile
              label="Stripe fees"
              amount={fees.stripeFees}
              currency={c}
              chars={chars}
              hint="Less GST; borne by Cult Commons up to each job's share"
            />
          ) : null}
          {shopify ? (
            <MoneyTile
              label="Shopify fees"
              amount={shopify.shopifyFees}
              currency={c}
              chars={chars}
              hint="Less GST; borne by Cult Commons up to each sale's or job's share"
            />
          ) : null}
          <MoneyTile
            label={afterFeesLabel(Boolean(fees), Boolean(shopify))}
            amount={costs.biciiAfterCc}
            currency={c}
            chars={chars}
          />
        </TileGrid>
      ) : (
        <p className="text-sm text-dust-700">
          Costs, yield and Cult Commons need the View costs permission.
        </p>
      )}
      {loss ? (
        <p role="note" className="text-sm font-medium text-danger-deep">
          {loss}
        </p>
      ) : null}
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
      {dash.isToday ? null : (
        <p className="text-sm text-dust-500">
          Counts jobs completed and sales recorded on this day. If a job is reopened, it moves to
          the day it is completed again.
        </p>
      )}
      <TileGrid>
        <MoneyTile
          label="Consignment sales"
          amount={money.consignmentSales.total}
          currency={c}
          href={`/sales?day=${dash.day}`}
          hint={
            // Sales and completed jobs that used consigned stock (D44): the
            // link opens that day's sales; jobs are under Jobs completed.
            money.consignmentSales.count === 1
              ? "1 sale or job with consigned items"
              : `${money.consignmentSales.count} sales or jobs with consigned items`
          }
        />
        {costs ? (
          <MoneyTile
            label="New consignor liability"
            amount={costs.newConsignorLiability}
            currency={c}
            href="/consignment"
            hint="Owed to consignors for what sold on this day"
          />
        ) : null}
      </TileGrid>
      {children}
    </TodaySection>
  );
}
