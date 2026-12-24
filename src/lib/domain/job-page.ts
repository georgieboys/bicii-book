import "server-only";

import { unwrap } from "@/lib/db-errors";
import { logger } from "@/lib/logger";
import type { WorkOrderYield } from "@/lib/reports";
import type { ServerSupabase } from "@/lib/supabase/server";

import { toPhotos, type Photo, type RecordPhotos } from "./attachments";
import {
  toBuildOrder,
  toJobBuild,
  toPackage,
  type BuildOrder,
  type BuildOrderRow,
  type BuildPackage,
  type JobBuild,
  type JobBuildRow,
  type PackageRow,
} from "./build-packages";
import {
  toIndentPanel,
  toUnfittedSummary,
  type IndentPanel,
  type PartRequestRow,
  type QuoteRow,
  type UnfittedRow,
  type UnfittedSummary,
} from "./indent";
import { toLocationList, type LocationList, type LocationRow } from "./inventory";
import { toLine, toTotals, type LineRow, type TotalsRow, type YieldRow } from "./lines";
import { toJobPayments, type JobPayments, type PaymentRows } from "./payments";
import { toWorkOrderYield } from "./reports";
import {
  TIMELINE_ROWS,
  toWorkOrderDetail,
  type WorkOrderDetail,
  type WorkOrderRows,
} from "./workshop";

/** A part that may fail alone, by its SQLSTATE: the page goes on without it. */
type PartError = { error: string };

/**
 * The job page in one read (ADR-031). public.job_page returns every part of
 * the page as one document, read as the signed-in staff member, so row
 * policies, column grants and permissions decide what is in it exactly as
 * they did when each part was its own request. The parts are turned into
 * the page's DTOs by the module that owns each of them.
 */
type JobPageRows = WorkOrderRows & {
  /** staff_directory(): everyone who ever worked here. */
  staff: { id: string; display_name: string; active: boolean }[];
  lines: LineRow[];
  totals: TotalsRow;
  /** Null without view_costs. */
  yield: YieldRow | null;
  photos: RecordPhotos;
  locations: LocationRow[];
  requests: PartRequestRow[];
  quote: QuoteRow | null;
  unfitted: UnfittedRow | PartError | null;
  payments: PaymentRows | PartError;
  build: JobBuildRow | null;
  packages: PackageRow[];
  build_orders: BuildOrderRow[];
  default_consignor: { id: string; label: string } | null;
};

export type JobPage = {
  job: WorkOrderDetail;
  photos: Photo[];
  activeStaff: { id: string; name: string }[];
  locations: LocationList;
  /** The yield panel's rates, losses and recognition (view_costs only, D30). */
  report: WorkOrderYield | null;
  /** Indent parts and the customer's quote (Phase 13, D140-D147). */
  indent: IndentPanel;
  /** Approved indent items not on the bill (R-082); null when there are none. */
  unfitted: UnfittedSummary | null;
  /** Deposits and payments (Phase 14, D151-D161); null when that part could not be read. */
  payments: JobPayments | null;
  /** The build package and its numbers (D247-D249); null without one. */
  build: JobBuild | null;
  packages: BuildPackage[];
  /** Online build orders (D253-D255): this job's, and those that may be waiting for it. */
  linkedOrder: BuildOrder | null;
  unlinkedOrders: BuildOrder[];
  /** D264: the consignor with the most items for sale; null without manage_consignments. */
  defaultConsignor: { id: string; label: string } | null;
};

/** Everything the job page shows; null when the caller sees no such job. */
export async function getJobPage(
  supabase: ServerSupabase,
  id: string,
  { timelineRows = TIMELINE_ROWS }: { timelineRows?: number } = {},
): Promise<JobPage | null> {
  const page = unwrap(
    await supabase.rpc("job_page", { work_order_id: id, timeline_rows: timelineRows }),
  ) as JobPageRows | null;
  if (!page) return null;

  const names = new Map(page.staff.map((s) => [s.id, s.display_name]));
  const orders = page.build_orders.map(toBuildOrder);
  // The page goes on without its payments, which it says in their place, or
  // the memo under the total: the database rules hold whatever it shows.
  const part = <T extends object>(value: T | PartError | null, name: string): T | null => {
    if (value === null || !("error" in value)) return value;
    logger.error({ workOrderId: id, code: value.error }, `${name} read failed`);
    return null;
  };
  const payments = part(page.payments, "job payments");

  return {
    job: toWorkOrderDetail(page, {
      names,
      lines: page.lines.map((l) => toLine(l, names)),
      totals: toTotals(page.totals, page.yield),
      timelineRows,
    }),
    photos: await toPhotos(supabase, page.photos),
    activeStaff: page.staff
      .filter((s) => s.active)
      .map((s) => ({ id: s.id, name: s.display_name })),
    locations: toLocationList(page.locations),
    report: page.yield ? toWorkOrderYield(page.yield) : null,
    indent: toIndentPanel(page.requests, page.quote),
    unfitted: toUnfittedSummary(part(page.unfitted, "unfitted indent")),
    payments: payments && toJobPayments(payments, names),
    build: page.build ? toJobBuild(page.build) : null,
    packages: page.packages.map(toPackage),
    linkedOrder: orders.find((o) => o.workOrderId === id) ?? null,
    unlinkedOrders: orders.filter((o) => o.workOrderId === null),
    defaultConsignor: page.default_consignor,
  };
}
