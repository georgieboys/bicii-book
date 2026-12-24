import "server-only";

import { owedToConsignors, type OwedToConsignors } from "@/lib/consignment";
import { DbError, unwrap } from "@/lib/db-errors";
import { logger } from "@/lib/logger";
import { toMoneyString } from "@/lib/money";
import { monthOf, type MyServicePay } from "@/lib/payouts";
import type {
  ActivityRow,
  AdjustmentRow,
  DailySummary,
  FinancialEntry,
  LowStockItem,
  OperationalException,
} from "@/lib/reports";
import type { ServerSupabase } from "@/lib/supabase/server";

import { toTodayArrivals, type ArrivalRows, type TodayArrivals } from "./appointments";
import { toCounterReview, type CounterPaymentToReview, type CounterReviewRow } from "./payments";
import { toMyServicePay, type MyServicePayRow } from "./payouts";
import {
  toActivityRow,
  toAdjustmentRow,
  toDailySummary,
  toFinancialEntries,
  toLowStockItem,
  toOperationalException,
  type ActivityOnRow,
  type AdjustmentOnRow,
  type DailySummaryRow,
  type ExceptionRow,
  type FinancialLineRow,
  type LowStockRow,
} from "./reports";

/**
 * The lists on Today in one read (ADR-031): public.today_lists returns each
 * list as its own part of one document, through the function that checks
 * what the signed-in staff member may see of it, and the module that owns a
 * list turns its rows into the page's DTO.
 */
type ListRows = {
  entries: FinancialLineRow[];
  adjustments: AdjustmentOnRow[];
  activity: ActivityOnRow[];
  week: DailySummaryRow[];
  arrivals: ArrivalRows;
  low_stock: { rows: LowStockRow[]; reorder: boolean };
  counter_review: { rows: CounterReviewRow[]; total: number };
  to_pay: { month: string; total: number; currency: string };
  my_pay: MyServicePayRow[];
  owners: { id: string; name: string; outstanding: number; items: number }[];
  exceptions: { rows: ExceptionRow[]; total: number };
};

/** Null: a list that could not be read, or that the caller or the day does not have. */
export type TodayLists = {
  /** What makes up the day's money (view_financial_reports). */
  entries: FinancialEntry[] | null;
  adjustments: AdjustmentRow[] | null;
  activity: ActivityRow[] | null;
  /** The seven days up to the day shown. */
  week: DailySummary[] | null;
  // Today only, from here on.
  arrivals: TodayArrivals | null;
  /** The largest shortfalls; `reorder`: whether Reorder has anything to offer (D62). */
  lowStock: { items: LowStockItem[]; reorder: boolean } | null;
  /** Admins and managers (D272). */
  counterReview: { rows: CounterPaymentToReview[]; total: number } | null;
  /** What the owner transfers for the month Payouts opens on (admins, D276). */
  toPay: { month: string; total: string; currency: string } | null;
  /** The caller's own service pay (D277). */
  myPay: MyServicePay | null;
  /** The consignors still owed (manage_consignments). */
  owners: OwedToConsignors | null;
  exceptions: { rows: OperationalException[]; total: number } | null;
};

/** Every list for `day`; the database's today without one. A future day raises report_range_invalid. */
export async function getTodayLists(
  supabase: ServerSupabase,
  day: string | null,
): Promise<TodayLists> {
  const read = unwrap(await supabase.rpc("today_lists", day ? { on_day: day } : {})) as {
    day: string;
  } & Partial<{ [K in keyof ListRows]: ListRows[K] | { error: string } | null }>;

  // A list that failed in the database comes as its error code. That, or rows
  // its module cannot read, takes only that list off the page.
  const part = <K extends keyof ListRows, T>(key: K, map: (rows: ListRows[K]) => T): T | null => {
    const rows = read[key];
    if (!rows) return null;
    try {
      if ("error" in rows) throw new DbError({ code: rows.error, message: "part of today_lists" });
      return map(rows as ListRows[K]);
    } catch (err) {
      logger.error({ err, section: key }, "today section failed to load");
      return null;
    }
  };

  return {
    entries: part("entries", toFinancialEntries),
    adjustments: part("adjustments", (rows) => rows.map(toAdjustmentRow)),
    activity: part("activity", (rows) => rows.map(toActivityRow)),
    week: part("week", (rows) => rows.map(toDailySummary)),
    arrivals: part("arrivals", (rows) => toTodayArrivals(read.day, rows)),
    lowStock: part("low_stock", ({ rows, reorder }) => ({
      items: rows.map(toLowStockItem),
      reorder,
    })),
    counterReview: part("counter_review", toCounterReview),
    toPay: part("to_pay", ({ month, total, currency }) => ({
      month: monthOf(month),
      total: toMoneyString(total, currency),
      currency,
    })),
    myPay: part("my_pay", toMyServicePay),
    owners: part("owners", (rows) =>
      owedToConsignors(rows.map((o) => ({ ...o, outstanding: toMoneyString(o.outstanding) }))),
    ),
    exceptions: part("exceptions", ({ rows, total }) => ({
      rows: rows.map(toOperationalException),
      total,
    })),
  };
}
