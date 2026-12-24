import "server-only";

import type { Database } from "@/lib/database.types";
import { DbError, mapDbError, unwrap } from "@/lib/db-errors";
import { toMoneyString } from "@/lib/money";
import type { ServerSupabase } from "@/lib/supabase/server";

import { DomainError } from "./errors";

/**
 * A job's lines and totals (SPEC §9, §10, §22; DATA-MODEL §5; PLAN D1, D14,
 * D15). Lines are immutable except voiding; their economics are the
 * database's generated columns, snapshotted when the line is added.
 *
 * Cost visibility: lines and totals are read by the job_page RPC as the
 * caller (src/lib/domain/job-page.ts), so the cost figures of a line and the
 * job's yield row come from Postgres to a view_costs holder only. A DTO for
 * someone without view_costs never has a `costs` key at all.
 *
 * Money arrives from PostgREST as JSON numbers and leaves here as
 * fixed-point strings ("70.00"); amounts go to the RPCs as strings too.
 */

export type LineType = Database["public"]["Enums"]["line_type"];

export type LineCosts = {
  unitDirectCost: string;
  costTotal: string;
  yieldTotal: string;
  /** The Cult Commons rate snapshotted on the line, as a fraction ("0.3000"). */
  ccRate: string;
  ccShare: string;
};

export type Line = {
  id: string;
  type: LineType;
  description: string;
  /** "2.00" */
  quantity: string;
  unitSalePrice: string;
  saleTotal: string;
  currency: string;
  createdAt: string;
  /** Null when added outside the app. */
  createdByName: string | null;
  voided: { at: string; byName: string | null; reason: string | null } | null;
  /**
   * A manual line added without a unit cost (D14): its cost 0 is a
   * placeholder, so its yield and Cult Commons count the whole sale until a
   * view_costs holder voids it and adds it again with the cost. Not a cost
   * figure: every staff member sees it.
   */
  costPending: boolean;
  /**
   * Inventory lines (Phase 4): the part's P- or U- record and the stock it
   * took. `onHandAtLocation` is the current ledger on-hand where the part
   * was taken from (reporting.stock_levels), for everyone; never a cost.
   */
  part?: LinePart;
  /** Only for view_costs holders. */
  costs?: LineCosts;
};

export type LinePart = {
  productId: string;
  /** Set for a unique unit. */
  unitId: string | null;
  /** P-###### or U-######. */
  shortId: string;
  /** Whole units (parts are counted in whole numbers). */
  quantity: number;
  /** Where its job_consumption movement took the stock from; null if none (an owner backfill). */
  locationId: string | null;
  locationName: string | null;
  /** Ledger on-hand at that location now; null when there is no location. */
  onHandAtLocation: number | null;
  /** A consigned part (D44): its consignment and consignor. Never a payout figure. */
  consigned?: { itemId: string; shortId: string; consignorName: string };
};

export type Totals = {
  currency: string;
  /** Live (not voided) lines. */
  lineCount: number;
  saleTotal: string;
  /** Only for view_costs holders. */
  costs?: {
    costTotal: string;
    yieldTotal: string;
    /** Sum of the lines' Cult Commons shares (D1). */
    ccShare: string;
    /** BICII yield after Cult Commons. */
    yieldAfterCc: string;
    /** Live lines with no cost entered (D14): while > 0 the figures above are provisional. */
    costPendingCount: number;
    /**
     * D273: Stripe's fees (less GST) on the job's paid Stripe payments, what
     * Cult Commons bears of them (never more than ccShare; none once
     * cancelled), Cult Commons after them and BICII's yield after both.
     * Reports deduct them when the job is completed.
     */
    stripeFees: string;
    stripeFeesBorne: string;
    ccAfterFees: string;
    yieldAfterFees: string;
    /** Paid Stripe payments whose fee is not read yet: the after-fees figures are provisional. */
    stripeFeePendingCount: number;
    /**
     * D274: the job's build order share of its Shopify order's Payments
     * fees (less GST), what Cult Commons bears of it after the Stripe fees,
     * and whether it is not read yet. ccAfterFees and yieldAfterFees are
     * net of both fees.
     */
    shopifyFees: string;
    shopifyFeesBorne: string;
    shopifyFeePendingCount: number;
  };
};

type LineColumns = Pick<
  Database["public"]["Tables"]["work_order_line_items"]["Row"],
  | "id"
  | "line_type"
  | "description_snapshot"
  | "quantity"
  | "unit_sale_price_snapshot"
  | "sale_total"
  | "currency"
  | "cost_pending"
  | "created_by"
  | "created_at"
  | "voided_at"
  | "voided_by"
  | "void_reason"
>;

/** One of job_page's `lines`. */
export type LineRow = LineColumns & {
  /** Null without view_costs. */
  costs: {
    unit_direct_cost: number;
    cost_total: number;
    yield_total: number;
    cult_commons_rate: number;
    cult_commons_share: number;
  } | null;
  /** Inventory lines only. */
  part: {
    product_id: string;
    unit_id: string | null;
    short_id: string | null;
    location_id: string | null;
    location_name: string | null;
    on_hand: number | null;
    consigned: { item_id: string; short_id: string; consignor_name: string | null } | null;
  } | null;
};

const money = (v: number | string | null | undefined) => toMoneyString(v ?? 0);

/** A job_page line; `names` maps staff ids to display names (staff_directory). */
export function toLine(r: LineRow, names: ReadonlyMap<string, string>): Line {
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? "A former colleague") : null);
  const { part, costs } = r;
  return {
    id: r.id,
    type: r.line_type,
    description: r.description_snapshot,
    quantity: money(r.quantity),
    unitSalePrice: money(r.unit_sale_price_snapshot),
    saleTotal: money(r.sale_total),
    currency: r.currency,
    createdAt: r.created_at,
    createdByName: nameOf(r.created_by),
    voided: r.voided_at
      ? { at: r.voided_at, byName: nameOf(r.voided_by), reason: r.void_reason }
      : null,
    costPending: r.cost_pending,
    ...(part
      ? {
          part: {
            ...(part.consigned
              ? {
                  consigned: {
                    itemId: part.consigned.item_id,
                    shortId: part.consigned.short_id,
                    consignorName: part.consigned.consignor_name ?? "",
                  },
                }
              : {}),
            productId: part.product_id,
            unitId: part.unit_id,
            shortId: part.short_id ?? "",
            quantity: Number(r.quantity),
            locationId: part.location_id,
            locationName: part.location_name,
            onHandAtLocation: part.on_hand,
          },
        }
      : {}),
    ...(costs
      ? {
          costs: {
            unitDirectCost: money(costs.unit_direct_cost),
            costTotal: money(costs.cost_total),
            yieldTotal: money(costs.yield_total),
            ccRate: String(costs.cult_commons_rate),
            ccShare: money(costs.cult_commons_share),
          },
        }
      : {}),
  };
}

/** job_page's `totals`: public.work_order_totals. */
export type TotalsRow = { currency: string; line_count: number; sale_total: number };
/** job_page's `yield`: the job's public.work_order_yield row. */
export type YieldRow = Database["public"]["Functions"]["work_order_yield"]["Returns"][number];

/** A job's running totals over its live lines; the costs come from its yield row (view_costs only). */
export function toTotals(totals: TotalsRow, y: YieldRow | null): Totals {
  return {
    currency: totals.currency,
    lineCount: totals.line_count,
    saleTotal: money(totals.sale_total),
    ...(y
      ? {
          costs: {
            costTotal: money(y.cost_total),
            yieldTotal: money(y.yield_total),
            ccShare: money(y.cult_commons_share),
            yieldAfterCc: money(y.bicii_yield_after_cc),
            costPendingCount: y.cost_pending_count,
            stripeFees: money(y.stripe_fees),
            stripeFeesBorne: money(y.stripe_fees_borne),
            ccAfterFees: money(y.cult_commons_after_fees),
            yieldAfterFees: money(y.bicii_yield_after_fees),
            stripeFeePendingCount: y.stripe_fee_pending_count,
            shopifyFees: money(y.shopify_fees),
            shopifyFeesBorne: money(y.shopify_fees_borne),
            shopifyFeePendingCount: y.shopify_fee_pending_count,
          },
        }
      : {}),
  };
}

/**
 * Refusals that belong to one field of a form (a rule, a name already
 * taken): rethrown as a DomainError on that field (the message is the
 * mapped, safe one).
 */
export function rethrowOnField(err: unknown, fields: Record<string, string>): never {
  if (err instanceof DbError) {
    const mapped = mapDbError(err);
    const field = mapped.reason ? fields[mapped.reason] : undefined;
    if (field && mapped.kind !== "unknown" && mapped.kind !== "unavailable") {
      throw new DomainError(mapped.message, { [field]: [mapped.message] });
    }
  }
  throw err;
}

const LINE_FIELDS = {
  service_unavailable: "serviceId",
  reason_required: "reason",
  reason_too_long: "reason",
};

export type ServiceLineInput = {
  lineId: string;
  workOrderId: string;
  serviceId: string;
  /** Fixed-point strings. */
  quantity: string;
  /** Null: the service's default. */
  unitSalePrice: string | null;
  /** Null: the service's default. Requires view_costs (the RPC refuses otherwise). */
  unitDirectCost: string | null;
  /** Null: the service's name. */
  description: string | null;
  /** D269: the job is completed, so add_service_after_complete places it. */
  afterComplete?: boolean;
};

/**
 * D269: where a line added after completion went. `followUp` is set when
 * it went on a follow-up job (completed on an earlier day); `recompleted`
 * when the job was reopened for it and completed again (the same day).
 */
export type LinePlacement = {
  followUp: { id: string; jobNumber: string } | null;
  recompleted: boolean;
};

const IN_PLACE: LinePlacement = { followUp: null, recompleted: false };

type AfterCompleteRow = Database["public"]["CompositeTypes"]["add_after_complete_result"];

/**
 * D269: the plain line RPC refused because the job was completed after the
 * sheet opened (a stale page). The caller then places the line through the
 * add_*_after_complete RPC instead of refusing.
 */
export function completedMeanwhile(err: unknown): boolean {
  return err instanceof DbError && err.code === "P0001" && err.message === "work_order_locked";
}

/** D269: the placement an add_*_after_complete RPC reports. */
export function placementOf(row: AfterCompleteRow | null | undefined): LinePlacement {
  if (!row) return IN_PLACE;
  return {
    followUp:
      row.follow_up && row.work_order_id
        ? { id: row.work_order_id, jobNumber: row.job_number ?? "" }
        : null,
    recompleted: row.recompleted === true,
  };
}

/**
 * Adds a service to an open job (RPC add_service_line: snapshots price,
 * cost and rate), or after completion (D269, add_service_after_complete:
 * completed today, the job is completed again; an earlier day, a
 * follow-up job). The line id is the idempotency key: a replay returns
 * the line it already added.
 */
export async function addServiceLine(
  supabase: ServerSupabase,
  input: ServiceLineInput,
): Promise<{ id: string } & LinePlacement> {
  const args = {
    line_id: input.lineId,
    work_order_id: input.workOrderId,
    service_id: input.serviceId,
    quantity: input.quantity,
    unit_sale_price: input.unitSalePrice ?? undefined,
    unit_direct_cost: input.unitDirectCost ?? undefined,
    description: input.description ?? undefined,
  };
  try {
    if (!input.afterComplete) {
      try {
        const id = unwrap(await supabase.rpc("add_service_line", args));
        return { id: id ?? input.lineId, ...IN_PLACE };
      } catch (err) {
        if (!completedMeanwhile(err)) throw err;
      }
    }
    const row = unwrap(await supabase.rpc("add_service_after_complete", args));
    return { id: row?.line_id ?? input.lineId, ...placementOf(row) };
  } catch (err) {
    rethrowOnField(err, LINE_FIELDS);
  }
}

export type ManualLineInput = {
  lineId: string;
  workOrderId: string;
  description: string;
  quantity: string;
  unitSalePrice: string;
  /** Null: no direct cost. Requires view_costs. */
  unitDirectCost: string | null;
  /** D269: the job is completed, so add_manual_after_complete places it. */
  afterComplete?: boolean;
};

/**
 * Adds a free-text line (labour, a sundry) to an open job, or after
 * completion (D269, add_manual_after_complete); replay-safe by line id.
 */
export async function addManualLine(
  supabase: ServerSupabase,
  input: ManualLineInput,
): Promise<{ id: string } & LinePlacement> {
  const args = {
    line_id: input.lineId,
    work_order_id: input.workOrderId,
    description: input.description,
    unit_sale_price: input.unitSalePrice,
    quantity: input.quantity,
    unit_direct_cost: input.unitDirectCost ?? undefined,
  };
  try {
    if (!input.afterComplete) {
      try {
        const id = unwrap(await supabase.rpc("add_manual_line", args));
        return { id: id ?? input.lineId, ...IN_PLACE };
      } catch (err) {
        if (!completedMeanwhile(err)) throw err;
      }
    }
    const row = unwrap(await supabase.rpc("add_manual_after_complete", args));
    return { id: row?.line_id ?? input.lineId, ...placementOf(row) };
  } catch (err) {
    rethrowOnField(err, LINE_FIELDS);
  }
}

/**
 * Puts a line's quantity right (RPC change_line_quantity): the line is
 * voided with "Quantity 1 to 2" as its reason and added again at the same
 * price, both or neither. `newLineId` is the replay key.
 */
export async function changeLineQuantity(
  supabase: ServerSupabase,
  input: { lineId: string; newLineId: string; quantity: string },
): Promise<void> {
  try {
    unwrap(
      await supabase.rpc("change_line_quantity", {
        line_id: input.lineId,
        new_line_id: input.newLineId,
        quantity: input.quantity,
      }),
    );
  } catch (err) {
    rethrowOnField(err, { quantity_invalid: "quantity" });
  }
}

/**
 * Voids a line with a reason (RPC void_line; only while the job is open,
 * D15). The line stays, struck through, with who, when and why; voiding
 * again changes nothing.
 */
export async function voidLine(
  supabase: ServerSupabase,
  input: { lineId: string; reason: string },
): Promise<void> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainError("Say why the line is being voided.", {
      reason: ["Say why the line is being voided."],
    });
  }
  try {
    unwrap(await supabase.rpc("void_line", { line_id: input.lineId, reason }));
  } catch (err) {
    rethrowOnField(err, LINE_FIELDS);
  }
}
