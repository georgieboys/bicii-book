import "server-only";

import { DbError, mapDbError, unwrap } from "@/lib/db-errors";
import type { Database } from "@/lib/database.types";
import type { UnitStatus } from "@/lib/inventory";
import { DEFAULT_CURRENCY, sumMoney, toMoneyString } from "@/lib/money";
import { customerLabel } from "@/lib/people";
import { REASON_MAX_LENGTH } from "@/lib/reasons";
import type { SaleStatus } from "@/lib/sales";
import type { ServerSupabase } from "@/lib/supabase/server";

import { DomainError, STALE_EDIT_CODE } from "./errors";
import { adjustStock, searchParts } from "./inventory";
import { currentCultCommonsRate } from "./services";
import { staffNames } from "@/lib/domain/staff-directory";

/**
 * In-store sales (SPEC §10, §13, §21, §23; DATA-MODEL §8, §15, §16; PLAN
 * D1, D7, D44–D49, D51, D53). A DTO mapper over the Phase 6 read RPCs and
 * the sale writes:
 *
 *   record_retail_sale(sale_id, lines, customer_id, recognized_at, notes)
 *     any active staff (D48); keyed by the sheet's sale id, so a retry has
 *     one effect (a replay with the same request returns the same sale);
 *   restock_unit(unit_id, sale_line_id, location_id, reason)
 *     adjust_stock, plus manage_consignments for a consigned unit (D46);
 *     keyed by the sale line (a restocked line is a no-op);
 *   adjust_stock, for the shop's own stock counted by quantity
 *     keyed by the sale line too, so a line goes back once (putBackLine);
 *     and before a sale, for what is there but not recorded (countIn);
 *   record_sale_refund(refund_id, sale_id, amount, reason)
 *     admins and managers (D94); financial only (D7).
 *
 * Money visibility (D48): sale headers, lines, quantities, prices, totals
 * and refunds reach every staff member; cost, yield, Cult Commons, rate
 * and the consignor payout come only from list_sales / sale_lines_detail,
 * which return them as NULL to staff without view_costs (the payout:
 * without manage_consignments or view_costs). The DTOs carry `null` for
 * hidden money and screens render nothing for it. sale_lines' cost
 * columns are not granted, so this module never selects them directly.
 *
 * Money arrives from PostgREST as JSON numbers and leaves as fixed-point
 * strings; amounts go to the database as strings.
 */

type Money = string;
type OwnershipType = Database["public"]["Enums"]["ownership_type"];

const money = (v: number | string | null | undefined): Money | null =>
  v === null || v === undefined ? null : toMoneyString(v);

const nameOf = (names: ReadonlyMap<string, string>, id: string | null) =>
  id ? (names.get(id) ?? "A former colleague") : null;

// ---------------------------------------------------------------------------
// D274: an online sale's Shopify Payments fees (view_costs only)
// ---------------------------------------------------------------------------

/**
 * An online sale's share of its order's Shopify Payments fees (less GST)
 * and its Cult Commons net of them, from public.sale_shopify_fees (the same
 * arithmetic as its reporting.financial_lines entry; view_costs only).
 * `pending`: Shopify has not reported the fee yet (provisional).
 * `buildOrderFees`: the share its build orders' jobs bear on completion.
 */
export type SaleShopifyFees = {
  shopifyFees: Money;
  shopifyFeesBorne: Money;
  ccAfterFees: Money;
  biciiAfterFees: Money;
  buildOrderFees: Money;
  pending: boolean;
};

/** PostgREST's "no such function" and Postgres' undefined_function. */
const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);

/** Fee figures per online sale of `ids`; the database gives none for a retail sale or without view_costs. */
export async function saleShopifyFees(
  supabase: ServerSupabase,
  ids: readonly string[],
): Promise<Map<string, SaleShopifyFees>> {
  const out = new Map<string, SaleShopifyFees>();
  if (ids.length === 0) return out;
  const result = await supabase.rpc("sale_shopify_fees", { p_sale_ids: [...ids].slice(0, 200) });
  // The app may run before its migration is applied (RUNBOOK §5): with no
  // such function yet the sale shows its Cult Commons without the fee lines.
  if (result.error && MISSING_FUNCTION.has(result.error.code ?? "")) return out;
  const rows = unwrap(result) ?? [];
  for (const r of rows) {
    out.set(r.sale_id, {
      shopifyFees: toMoneyString(r.shopify_fees ?? 0),
      shopifyFeesBorne: toMoneyString(r.shopify_fees_borne ?? 0),
      ccAfterFees: toMoneyString(r.cult_commons_after_fees ?? 0),
      biciiAfterFees: toMoneyString(r.bicii_yield_after_fees ?? 0),
      buildOrderFees: toMoneyString(r.build_order_fees ?? 0),
      pending: r.shopify_fee_pending === true,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The Sales list
// ---------------------------------------------------------------------------

export type SaleListItem = {
  id: string;
  saleNumber: string;
  status: SaleStatus;
  recognizedAt: string;
  customer: { id: string; label: string } | null;
  lineCount: number;
  firstDescription: string;
  hasConsignment: boolean;
  restockedLines: number;
  saleTotal: Money;
  refundedTotal: Money;
  /** view_costs only (D48); null otherwise. */
  costTotal: Money | null;
  yieldTotal: Money | null;
  cultCommons: Money | null;
  /** D274: an online sale's Shopify fees and net Cult Commons (view_costs only); null otherwise. */
  shopifyFees: SaleShopifyFees | null;
};

/**
 * Sales recognised in [from, to) (either bound may be null), newest first,
 * matching `q` (S- number, customer or line words); list_sales.
 */
export async function listSales(
  supabase: ServerSupabase,
  {
    from,
    to,
    q,
    limit = 100,
  }: { from: string | null; to: string | null; q: string; limit?: number },
): Promise<{ items: SaleListItem[]; more: boolean }> {
  const rows =
    unwrap(
      await supabase.rpc("list_sales", {
        from_at: from ?? undefined,
        to_at: to ?? undefined,
        q: q || undefined,
        max_rows: limit + 1,
      }),
    ) ?? [];
  const shown = rows.slice(0, limit);
  // D274: an online sale's Shopify fees.
  const fees = await saleShopifyFees(
    supabase,
    shown.filter((r) => r.source === "online_shopify").map((r) => r.id),
  );
  return {
    items: shown.map((r) => ({
      id: r.id,
      saleNumber: r.sale_number,
      status: r.status,
      recognizedAt: r.recognized_at,
      customer: r.customer_id ? { id: r.customer_id, label: r.customer_label ?? "Customer" } : null,
      lineCount: r.line_count ?? 0,
      firstDescription: r.first_description ?? "",
      hasConsignment: r.has_consignment === true,
      restockedLines: r.restocked_lines ?? 0,
      saleTotal: toMoneyString(r.sale_total ?? 0),
      refundedTotal: toMoneyString(r.refunded_total ?? 0),
      costTotal: money(r.cost_total),
      yieldTotal: money(r.yield_total),
      cultCommons: money(r.cult_commons_share),
      shopifyFees: fees.get(r.id) ?? null,
    })),
    more: rows.length > limit,
  };
}

// ---------------------------------------------------------------------------
// One sale
// ---------------------------------------------------------------------------

export type SaleLine = {
  id: string;
  lineNumber: number;
  description: string;
  quantity: number;
  unitPrice: Money;
  total: Money;
  /** A unit put back into stock (restock_unit). */
  restocked: { at: string; byName: string | null } | null;
  /** Counted stock put back, all of it or some (putBackLine). */
  putBack: { quantity: number; at: string; byName: string | null } | null;
  /** Where counted stock was sold from (a unit: see `unit.locationId`). */
  soldFrom: string | null;
  product: { id: string; shortId: string };
  unit: {
    id: string;
    shortId: string;
    status: UnitStatus;
    ownership: OwnershipType;
    /** The unit's live sale line (null once restocked, D46). */
    soldOnLineId: string | null;
    /** Where the unit is now (the restock's default location). */
    locationId: string | null;
  } | null;
  bike: { id: string; shortId: string } | null;
  consignment: {
    itemId: string;
    shortId: string;
    consignorId: string;
    consignorName: string;
  } | null;
  /** view_costs only (D48); null otherwise. */
  unitCost: Money | null;
  costTotal: Money | null;
  yieldTotal: Money | null;
  rate: string | null;
  cultCommons: Money | null;
  /** Per unit; manage_consignments or view_costs (D48); null otherwise or when not consigned. */
  payout: Money | null;
};

export type SaleRefund = {
  id: string;
  amount: Money;
  currency: string;
  reason: string;
  byName: string | null;
  at: string;
};

export type SaleDetail = {
  id: string;
  saleNumber: string;
  source: Database["public"]["Enums"]["sale_source"];
  status: SaleStatus;
  recognizedAt: string;
  createdAt: string;
  currency: string;
  notes: string | null;
  customer: { id: string; label: string } | null;
  /**
   * An online sale recorded before its Shopify customer was linked (D86):
   * the sale stays without a customer (sales are immutable), and the
   * customer now linked to its Shopify customer id is shown beside it.
   * `linked` null: that Shopify customer is not linked yet.
   */
  shopifyCustomer: { linked: { id: string; label: string } | null } | null;
  recordedByName: string | null;
  lines: SaleLine[];
  refunds: SaleRefund[];
  total: Money;
  refundedTotal: Money;
  /** D274: an online sale's Shopify fees and net Cult Commons (view_costs only); null otherwise. */
  shopifyFees: SaleShopifyFees | null;
};

/**
 * How the reason of stock put back from a sale starts: "Back from S-000012:
 * Wrong item". It also keeps a product's other movements out of the sale's
 * read; the sale line's id says whose it is.
 */
const BACK_FROM = "Back from ";

/**
 * The sale with its refunds, where each of its unique items is now, where
 * its lines were sold from and what was put back of their products.
 */
const SALE_COLUMNS =
  "id, sale_number, source, status, recognized_at, created_at, currency, notes, created_by, shopify_customer_id, customer:customers(id, first_name, last_name, display_name, email, phone), refunds:sale_refunds(id, amount, currency, reason, recorded_by, created_at), lines:sale_lines(id, unit:inventory_units!sale_lines_inventory_unit_id_fkey(id, location_id), sold:inventory_movements(location_id), product:products(back:inventory_movements(request_id, quantity_delta, created_by, created_at)))";

/**
 * One sale with its lines (sale_lines_detail) and refunds, or null if
 * unknown: one round of reads for a sale made in the shop, a second for
 * what only an online one has (its Shopify fees and customer).
 */
export async function getSale(supabase: ServerSupabase, id: string): Promise<SaleDetail | null> {
  const [headerResult, linesResult, names] = await Promise.all([
    supabase
      .from("sales")
      .select(SALE_COLUMNS)
      .eq("id", id)
      .like("lines.product.back.reason", `${BACK_FROM}S-%`)
      .order("created_at", { referencedTable: "refunds", ascending: true })
      .maybeSingle(),
    supabase.rpc("sale_lines_detail", { sale_id: id }),
    staffNames(supabase),
  ]);
  const header = unwrap(headerResult);
  if (!header) return null;
  const rows = unwrap(linesResult) ?? [];
  const goods = new Map(header.lines.map((l) => [l.id, l]));
  const [fees, shopifyCustomer] = await Promise.all([
    // D274: only an online sale has Shopify fees.
    header.source === "online_shopify"
      ? saleShopifyFees(supabase, [id])
      : new Map<string, SaleShopifyFees>(),
    !header.customer && header.shopify_customer_id
      ? linkedShopifyCustomer(supabase, header.shopify_customer_id)
      : null,
  ]);
  const lines: SaleLine[] = rows.map((r) => {
    const line = goods.get(r.id);
    const back = line?.product.back.find((m) => m.request_id === r.id);
    return {
      id: r.id,
      lineNumber: r.line_number,
      description: r.description_snapshot,
      quantity: Number(r.quantity ?? 0),
      unitPrice: toMoneyString(r.unit_sale_price_snapshot ?? 0),
      total: toMoneyString(r.sale_total ?? 0),
      restocked: r.restocked_at
        ? { at: r.restocked_at, byName: r.restocked_by_name ?? null }
        : null,
      putBack: back
        ? {
            quantity: back.quantity_delta,
            at: back.created_at,
            byName: nameOf(names, back.created_by),
          }
        : null,
      soldFrom: r.inventory_unit_id ? null : (line?.sold[0]?.location_id ?? null),
      product: { id: r.product_id, shortId: r.product_short_id },
      unit: r.inventory_unit_id
        ? {
            id: r.inventory_unit_id,
            shortId: r.unit_short_id,
            status: r.unit_status,
            ownership: r.unit_ownership_type,
            soldOnLineId: r.unit_sold_sale_line_id ?? null,
            locationId: line?.unit?.location_id ?? null,
          }
        : null,
      bike: r.bike_id ? { id: r.bike_id, shortId: r.bike_short_id } : null,
      consignment: r.consignment_item_id
        ? {
            itemId: r.consignment_item_id,
            shortId: r.consignment_short_id,
            consignorId: r.consignor_id,
            consignorName: r.consignor_name,
          }
        : null,
      unitCost: money(r.unit_direct_cost_snapshot),
      costTotal: money(r.cost_total),
      yieldTotal: money(r.yield_total),
      rate: r.cult_commons_rate_snapshot === null ? null : String(r.cult_commons_rate_snapshot),
      cultCommons: money(r.cult_commons_share),
      payout: money(r.consignor_payout_snapshot),
    };
  });
  const refunds: SaleRefund[] = header.refunds.map((r) => ({
    id: r.id,
    amount: toMoneyString(r.amount),
    currency: r.currency,
    reason: r.reason,
    byName: nameOf(names, r.recorded_by),
    at: r.created_at,
  }));
  const c = header.customer;
  return {
    id: header.id,
    saleNumber: header.sale_number,
    source: header.source,
    status: header.status,
    recognizedAt: header.recognized_at,
    createdAt: header.created_at,
    currency: header.currency ?? DEFAULT_CURRENCY,
    notes: header.notes,
    customer: c
      ? {
          id: c.id,
          label: customerLabel({
            firstName: c.first_name,
            lastName: c.last_name,
            displayName: c.display_name,
            email: c.email,
            phone: c.phone,
          }),
        }
      : null,
    shopifyCustomer,
    recordedByName: nameOf(names, header.created_by),
    lines,
    refunds,
    total: toMoneyString(sumMoney(lines.map((l) => l.total))),
    refundedTotal: toMoneyString(sumMoney(refunds.map((r) => r.amount))),
    shopifyFees: fees.get(id) ?? null,
  };
}

/** The customer record an online buyer without one on the sale is linked to, if any. */
async function linkedShopifyCustomer(
  supabase: ServerSupabase,
  shopifyCustomerId: string,
): Promise<SaleDetail["shopifyCustomer"]> {
  const linked = unwrap(
    await supabase
      .from("customers")
      .select("id, first_name, last_name, display_name, email, phone")
      .eq("shopify_customer_id", shopifyCustomerId)
      .maybeSingle(),
  );
  return {
    linked: linked && {
      id: linked.id,
      label: customerLabel({
        firstName: linked.first_name,
        lastName: linked.last_name,
        displayName: linked.display_name,
        email: linked.email,
        phone: linked.phone,
      }),
    },
  };
}

/**
 * The live sale of a unit (its sold_sale_line_id), for the unit page:
 * "Sold on S-…" and the Restock control. Null when no sale holds it (in
 * stock, on a job, or restocked).
 */
export type UnitSale = { saleId: string; saleNumber: string; lineId: string };

export type UnitSaleRow = { sale_id: string; sale_number: string; line_id: string };

export const toUnitSale = (r: UnitSaleRow): UnitSale => ({
  saleId: r.sale_id,
  saleNumber: r.sale_number,
  lineId: r.line_id,
});

// ---------------------------------------------------------------------------
// The sale sheet's picker
// ---------------------------------------------------------------------------

export type SaleableRow = {
  /** Stable per row: a unit, or a product at a location (and consignment). */
  key: string;
  kind: "unit" | "product";
  productId: string;
  productShortId: string;
  unitId: string | null;
  unitShortId: string | null;
  title: string;
  subtitle: string;
  locationId: string;
  locationName: string;
  /** A unit: 1; a product: what this row can sell at this location. */
  onHand: number;
  /** The database selling price (D45: a consigned row's own asking price); null: none set. */
  unitPrice: Money | null;
  ownership: OwnershipType;
  consignment: { itemId: string; shortId: string; consignorName: string } | null;
  /**
   * What a sale would snapshot as the unit cost, for the "Below cost"
   * warning and the preview; view_costs only (absent otherwise; null: no
   * cost set). Consigned: the agreed amount, plus shop-paid charges on a
   * unit (D44, D45).
   */
  cost?: Money | null;
  /**
   * Staff who hold more of it than `onHand` may count that in here: the
   * shop's own counted stock, for adjust_stock holders (countIn).
   */
  mayCountIn: boolean;
};

/** The same stock has the same key in every search: found again, it joins its line. */
const productKey = (productId: string, locationId: string, itemId: string | null) =>
  `product:${productId}:${locationId}:${itemId ?? "shop"}`;

/**
 * What the sale sheet can sell for `q` (saleable_stock), with, for
 * view_costs holders, each row's cost and the Cult Commons rate in force
 * now (for the labelled preview; the sale snapshots the rate at its own
 * recognized_at). `atZero`, when that is nothing: the shop's own counted
 * products that do match but have nothing recorded anywhere, at the default
 * location, so that the sheet can name them.
 */
export async function searchSaleable(
  supabase: ServerSupabase,
  q: string,
  { viewCosts, mayCountIn }: { viewCosts: boolean; mayCountIn: boolean },
): Promise<{ rows: SaleableRow[]; atZero: SaleableRow[]; rate: string | null }> {
  const [found, rate] = await Promise.all([
    supabase.rpc("saleable_stock", { q, max_results: 20 }),
    viewCosts ? currentCultCommonsRate(supabase) : null,
  ]);
  const rows = (unwrap(found) ?? []).map((r): SaleableRow => ({
    key:
      r.kind === "unit"
        ? `unit:${r.inventory_unit_id}`
        : productKey(r.product_id, r.location_id, r.consignment_item_id),
    kind: r.kind === "unit" ? "unit" : "product",
    productId: r.product_id,
    productShortId: r.product_short_id,
    unitId: r.inventory_unit_id ?? null,
    unitShortId: r.unit_short_id ?? null,
    title: r.title,
    subtitle: r.subtitle ?? "",
    locationId: r.location_id,
    locationName: r.location_name,
    onHand: r.on_hand ?? 0,
    unitPrice: money(r.unit_price),
    ownership: r.ownership_type,
    consignment: r.consignment_item_id
      ? {
          itemId: r.consignment_item_id,
          shortId: r.consignment_short_id,
          consignorName: r.consignor_name ?? "",
        }
      : null,
    ...(viewCosts ? { cost: money(r.unit_cost) } : {}),
    mayCountIn: mayCountIn && r.kind !== "unit" && r.ownership_type === "shop_owned",
  }));
  const others = rows.length > 0 ? [] : await searchParts(supabase, q, { viewCosts });
  const atZero = others.flatMap((p): SaleableRow[] => {
    const home = p.byLocation.find((l) => l.locationId === p.defaultLocationId);
    const own = p.kind === "product" && !p.consigned && !p.consignedEmpty;
    if (!own || !home || p.byLocation.some((l) => l.onHand > 0)) return [];
    return [
      {
        key: productKey(p.productId, home.locationId, null),
        kind: "product",
        productId: p.productId,
        productShortId: p.shortId,
        unitId: null,
        unitShortId: null,
        title: p.title,
        subtitle: "",
        locationId: home.locationId,
        locationName: home.name,
        onHand: home.onHand,
        unitPrice: p.salePrice,
        ownership: "shop_owned",
        consignment: null,
        ...(viewCosts ? { cost: p.cost ?? null } : {}),
        mayCountIn,
      },
    ];
  });
  return { rows, atZero, rate };
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export type CountInInput = {
  requestId: string;
  productId: string;
  locationId: string;
  /** How many a sale is to take from there. */
  quantity: number;
};

/**
 * Staff hold more of the shop's own counted stock than the record says:
 * raises the count at that place to `quantity`, with a reason, so that the
 * sale can take it (adjust_stock; a sale never takes stock below zero, D23).
 * Adds only what is missing by now, so a retry whose first answer was lost,
 * or a delivery booked meanwhile, adds nothing.
 */
export async function countIn(
  supabase: ServerSupabase,
  { quantity, ...stock }: CountInInput,
): Promise<{ onHand: number }> {
  const level = unwrap(
    await supabase
      .schema("reporting")
      .from("stock_levels")
      .select("on_hand")
      .eq("product_id", stock.productId)
      .eq("location_id", stock.locationId)
      .maybeSingle(),
  );
  const onHand = level?.on_hand ?? 0;
  if (onHand >= quantity) return { onHand };
  const counted = await adjustStock(supabase, {
    ...stock,
    delta: quantity - onHand,
    type: "stock_adjustment",
    reason: "Counted in for a sale",
    unitCost: null,
  });
  return { onHand: counted.onHand };
}

export type SaleLineInput =
  | { kind: "unit"; key: string; unitId: string; unitSalePrice: string | null }
  | {
      kind: "product";
      key: string;
      productId: string;
      locationId: string;
      quantity: number;
      consignmentItemId: string | null;
      unitSalePrice: string | null;
    };

export type RecordSaleInput = {
  saleId: string;
  lines: SaleLineInput[];
  customerId: string | null;
  /** Null: now (the database stamps it). */
  recognizedAt: string | null;
  notes: string | null;
};

/** The RPC's line JSON: ids, the quantity and the price as a decimal string; nothing else. */
export function toSaleLinesJson(lines: readonly SaleLineInput[]): Record<string, unknown>[] {
  return lines.map((l) => {
    const price = l.unitSalePrice !== null ? { unit_sale_price: l.unitSalePrice } : {};
    if (l.kind === "unit") return { inventory_unit_id: l.unitId, ...price };
    return {
      product_id: l.productId,
      location_id: l.locationId,
      quantity: l.quantity,
      ...(l.consignmentItemId ? { consignment_item_id: l.consignmentItemId } : {}),
      ...price,
    };
  });
}

/** Refusals that are about one unit: the sheet marks its line. */
const STALE_UNIT = new Set([
  "unit_already_sold",
  "unit_not_available",
  "sale_lines_unit_sells_once",
]);

/** Refusals about when the sale happened: the sheet marks Sold at (D55). */
const SALE_DATE = new Set(["sale_recognized_in_future", "sale_before_stock"]);

/**
 * Records an in-store sale (record_retail_sale). A replay of the same
 * request returns the sale it already recorded. When a unit has been sold
 * (or taken) since it was picked, the refusal names its line in
 * `fieldErrors["line:<key>"]`, so the sheet can mark it and keep the rest.
 */
export async function recordRetailSale(
  supabase: ServerSupabase,
  input: RecordSaleInput,
): Promise<{ saleId: string; saleNumber: string; replayed: boolean }> {
  const { data, error } = await supabase.rpc("record_retail_sale", {
    sale_id: input.saleId,
    lines: toSaleLinesJson(
      input.lines,
    ) as Database["public"]["Functions"]["record_retail_sale"]["Args"]["lines"],
    customer_id: input.customerId ?? undefined,
    recognized_at: input.recognizedAt ?? undefined,
    notes: input.notes ?? undefined,
  });
  if (error) {
    const mapped = mapDbError(error);
    if (mapped.reason && STALE_UNIT.has(mapped.reason)) {
      const unitIds = input.lines.flatMap((l) => (l.kind === "unit" ? [l.unitId] : []));
      const units =
        unitIds.length > 0
          ? (unwrap(
              await supabase.from("inventory_units").select("id, status").in("id", unitIds),
            ) ?? [])
          : [];
      const gone = new Set(units.filter((u) => u.status !== "available").map((u) => u.id));
      const fieldErrors: Record<string, string[]> = {};
      for (const l of input.lines) {
        if (l.kind === "unit" && gone.has(l.unitId)) {
          fieldErrors[`line:${l.key}`] = ["Already sold or taken. Remove this line."];
        }
      }
      throw new DomainError(mapped.message, fieldErrors);
    }
    if (mapped.reason && SALE_DATE.has(mapped.reason)) {
      throw new DomainError(mapped.message, { recognizedAt: [mapped.message] });
    }
    throw new DbError(error);
  }
  return {
    saleId: data.sale_id ?? input.saleId,
    saleNumber: data.sale_number ?? "",
    replayed: data.replayed === true,
  };
}

export type RestockInput = {
  unitId: string;
  saleLineId: string;
  /** Null: where the unit was sold. */
  locationId: string | null;
  reason: string;
};

/** Puts a sold unit back into stock with a reason (restock_unit; D7, D46). */
export async function restockUnit(supabase: ServerSupabase, input: RestockInput): Promise<void> {
  try {
    unwrap(
      await supabase.rpc("restock_unit", {
        unit_id: input.unitId,
        sale_line_id: input.saleLineId,
        location_id: input.locationId ?? undefined,
        reason: input.reason,
      }),
    );
  } catch (err) {
    const mapped = mapDbError(err);
    if (mapped.reason === "reason_required" || mapped.reason === "reason_too_long") {
      throw new DomainError(mapped.message, { reason: [mapped.message] });
    }
    throw err;
  }
}

export type PutBackInput = {
  saleLineId: string;
  quantity: number;
  /** Null: where it was sold from. */
  locationId: string | null;
  reason: string;
};

/**
 * Puts the shop's own counted stock of a sale line back (adjust_stock): a
 * stock movement of its own, as a refund is a fact of its own (D7). Its
 * request id is the line's, so a line goes back once: the same quantity and
 * place again change nothing and keep the first reason, anything else is
 * refused, and the refusal reads the page again to show what was put back.
 * A single item goes back with restockUnit; consigned counted stock cannot
 * (D50).
 */
export async function putBackLine(supabase: ServerSupabase, input: PutBackInput): Promise<void> {
  const line = unwrap(
    await supabase
      .from("sale_lines")
      .select(
        "product_id, quantity, inventory_unit_id, consignment_item_id, sale:sales(sale_number), sold:inventory_movements(location_id)",
      )
      .eq("id", input.saleLineId)
      .maybeSingle(),
  );
  const soldFrom = line?.sold[0]?.location_id;
  if (!line || !soldFrom || line.inventory_unit_id || line.consignment_item_id) {
    throw new DomainError("This item can't be put back from its sale.");
  }
  if (input.quantity > line.quantity) {
    throw new DomainError(`Put back between 1 and ${line.quantity}.`);
  }
  try {
    await adjustStock(supabase, {
      requestId: input.saleLineId,
      productId: line.product_id,
      locationId: input.locationId ?? soldFrom,
      delta: input.quantity,
      type: "stock_adjustment",
      reason: `${BACK_FROM}${line.sale.sale_number}: ${input.reason}`.slice(0, REASON_MAX_LENGTH),
      unitCost: null,
    });
  } catch (err) {
    if (err instanceof DbError && mapDbError(err).reason === "request_conflict") {
      throw new DomainError(
        "This was put back already: the sale says how many, by whom and when. Put more back with Adjust stock.",
        undefined,
        STALE_EDIT_CODE,
      );
    }
    throw err;
  }
}

export type RefundInput = { refundId: string; saleId: string; amount: string; reason: string };

/** Records a refund (record_sale_refund; admins and managers, D94; money only, D7). */
export async function recordSaleRefund(
  supabase: ServerSupabase,
  input: RefundInput,
): Promise<void> {
  try {
    unwrap(
      await supabase.rpc("record_sale_refund", {
        refund_id: input.refundId,
        sale_id: input.saleId,
        amount: input.amount,
        reason: input.reason,
      }),
    );
  } catch (err) {
    const mapped = mapDbError(err);
    if (mapped.reason === "refund_exceeds_sale" || mapped.reason === "sale_refunds_amount_check") {
      throw new DomainError(mapped.message, { amount: [mapped.message] });
    }
    if (mapped.reason === "reason_required" || mapped.reason === "reason_too_long") {
      throw new DomainError(mapped.message, { reason: [mapped.message] });
    }
    throw err;
  }
}
