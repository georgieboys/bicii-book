import "server-only";

import type { Logger } from "pino";

import { bikeTitle } from "@/lib/bikes";
import { DbError, constraintOf, mapDbError, unwrap } from "@/lib/db-errors";
import {
  countOvertaken,
  defaultLocation,
  type MovementType,
  type PublicationRequirements,
  type PublicationStatus,
  type TrackingType,
  type UnitStatus,
} from "@/lib/inventory";
import { toMoneyString } from "@/lib/money";
import type { Database } from "@/lib/database.types";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { WorkOrderStatus } from "@/lib/workshop";

import type { Photo } from "./attachments";
import { DomainError, STALE_EDIT_CODE, staleEdit } from "./errors";
import { completedMeanwhile, placementOf, type LinePlacement } from "./lines";
import type { ListPage } from "./list";
import { staffSearch } from "./search";
import { staffNames } from "@/lib/domain/staff-directory";

/**
 * Inventory (SPEC §11, §12, §21, §22, §23; DATA-MODEL §6, §7, §15, §16;
 * PLAN D23 NEG-CONSUMPTION, D24 PART-PRICE-COST, D25 SOLD-AT-COMPLETION,
 * D26 PUBLICATION-MACHINE, D27 SHOP-OWNED-ONLY).
 *
 * A DTO mapper over RLS reads and the Phase 4 RPCs. Stock is the sum of the
 * ledger (reporting.stock_levels / product_stock); it changes only through
 * adjust_stock, transfer_stock, create_unique_unit, write_off_unit and
 * add_inventory_line, each with a client request id so a retry never
 * records twice. Product and unit details are plain RLS writes
 * (manage_inventory), checked again by the tables' triggers.
 *
 * Cost visibility (SPEC §4.2) is decided in the database: products,
 * inventory_units and inventory_movements have no column grant on their cost
 * columns, so this module never selects `*` from them. product_page,
 * unit_page, stock_movements and part_options (ADR-031) read costs, expected
 * yield and Cult Commons from the *_costs views, for a view_costs holder
 * only; without it those keys are absent from the DTO (undefined, not null),
 * so there is nothing for a screen to hide.
 *
 * Displayed selling prices come from public.selling_prices (the single
 * private.selling_price source), never re-derived here, so Phase 6's
 * consignment asking price flows through with no app change. Edit forms
 * still edit products.default_sale_price and inventory_units.sale_price.
 *
 * Money arrives from PostgREST as JSON numbers and leaves as fixed-point
 * strings; amounts go to the database as strings.
 */

type Money = string;

const money = (v: number | string | null | undefined): Money | null =>
  v === null || v === undefined ? null : toMoneyString(v);

const PRODUCT_NOT_FOUND = "That product no longer exists. Refresh and try again.";
const UNIT_NOT_FOUND = "That unit no longer exists. Refresh and try again.";

/** Database refusals that belong to one field: rethrown as a DomainError on it. */
function rethrowFields(err: unknown, fields: Record<string, string>): never {
  if (err instanceof DbError) {
    const mapped = mapDbError(err);
    const field = mapped.reason ? fields[mapped.reason] : undefined;
    if (field && mapped.kind !== "unknown" && mapped.kind !== "unavailable") {
      throw new DomainError(mapped.message, { [field]: [mapped.message] });
    }
  }
  throw err;
}

const PRODUCT_FIELDS: Record<string, string> = {
  products_sku_key_unique: "sku",
  products_sku_check: "sku",
  products_name_check: "name",
  products_description_check: "description",
  products_brand_check: "brand",
  products_default_sale_price_check: "salePrice",
  products_default_direct_cost_check: "cost",
  products_reorder_point_check: "reorderPoint",
  category_kind_mismatch: "categoryId",
  products_frame_grade_fkey: "frameGrade",
};

const UNIT_FIELDS: Record<string, string> = {
  inventory_units_serial_number_check: "serialNumber",
  inventory_units_condition_check: "condition",
  inventory_units_internal_notes_check: "internalNotes",
  inventory_units_sale_price_check: "unitSalePrice",
  inventory_units_direct_cost_check: "unitCost",
  location_inactive: "locationId",
  location_required: "locationId",
  bike_has_owner: "bikeId",
  bike_already_linked: "bikeId",
  bike_archived: "bikeId",
  inventory_units_bike_id_key: "bikeId",
  reason_too_long: "reason",
};

const STOCK_FIELDS: Record<string, string> = {
  insufficient_stock: "quantity",
  consignment_quantity_unavailable: "quantity",
  quantity_invalid: "quantity",
  reason_required: "reason",
  reason_too_long: "reason",
  location_inactive: "locationId",
  transfer_same_location: "toLocationId",
  unit_location_mismatch: "fromLocationId",
};

const PART_FIELDS: Record<string, string> = {
  part_price_missing: "unitSalePrice",
  quantity_invalid: "quantity",
  location_inactive: "locationId",
  location_required: "locationId",
  unit_location_mismatch: "locationId",
};

const actorOf = (names: ReadonlyMap<string, string>, id: string | null) =>
  id ? (names.get(id) ?? "A former colleague") : null;

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

export type Location = {
  id: string;
  name: string;
  kind: LocationKind;
  active: boolean;
  sortOrder: number;
};

export type LocationList = {
  /** Active first (sort order, name), then inactive ones. */
  locations: Location[];
  /** The active location with the lowest (sort_order, name): add_inventory_line's default. */
  defaultLocationId: string | null;
};

export type LocationRow = Pick<
  Database["public"]["Tables"]["locations"]["Row"],
  "id" | "name" | "kind" | "active" | "sort_order"
>;

/** Location rows in list order (active first, then sort order and name), with the default one. */
export function toLocationList(rows: LocationRow[]): LocationList {
  const locations = rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    active: r.active,
    sortOrder: r.sort_order,
  }));
  return { locations, defaultLocationId: defaultLocation(locations)?.id ?? null };
}

/** Every location, active and inactive, with the default one (null: none active). */
export async function listLocations(supabase: ServerSupabase): Promise<LocationList> {
  const rows = unwrap(
    await supabase
      .from("locations")
      .select("id, name, kind, active, sort_order")
      .order("active", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  );
  return toLocationList(rows ?? []);
}

export type LocationKind = Database["public"]["Enums"]["location_kind"];

export type LocationInput = {
  /** The form's id: the idempotency key of a new location. */
  id: string;
  name: string;
  kind: LocationKind;
  sortOrder: number;
};

const LOCATION_FIELDS: Record<string, string> = {
  locations_name_key: "name",
  locations_name_check: "name",
};

const LOCATION_NOT_FOUND = "That location no longer exists. Refresh and try again.";

/**
 * Adds a stock location (a plain insert under RLS: manage_inventory). The
 * form's id is the idempotency key, like createProduct: a locations_pkey
 * conflict is the location a lost response already created.
 */
export async function createLocation(
  supabase: ServerSupabase,
  input: LocationInput,
): Promise<{ id: string }> {
  const { error } = await supabase.from("locations").insert({
    id: input.id,
    name: input.name,
    kind: input.kind,
    sort_order: input.sortOrder,
  });
  if (error) {
    if (error.code === "23505" && constraintOf(error) === "locations_pkey") return { id: input.id };
    rethrowFields(new DbError(error), LOCATION_FIELDS);
  }
  return { id: input.id };
}

/** Renames a location or changes its kind and sort order (RLS: manage_inventory). */
export async function updateLocation(
  supabase: ServerSupabase,
  input: LocationInput,
): Promise<void> {
  const { data, error } = await supabase
    .from("locations")
    .update({ name: input.name, kind: input.kind, sort_order: input.sortOrder })
    .eq("id", input.id)
    .select("id")
    .maybeSingle();
  if (error) rethrowFields(new DbError(error), LOCATION_FIELDS);
  if (!data) throw new DomainError(LOCATION_NOT_FOUND);
}

/**
 * Activates or deactivates a location. The locations trigger refuses to
 * deactivate one still holding stock (location_has_stock); replaying the
 * current state changes nothing.
 */
export async function setLocationActive(
  supabase: ServerSupabase,
  id: string,
  active: boolean,
): Promise<void> {
  const row = unwrap(
    await supabase.from("locations").update({ active }).eq("id", id).select("id").maybeSingle(),
  );
  if (!row) throw new DomainError(LOCATION_NOT_FOUND);
}

// ---------------------------------------------------------------------------
// Product list
// ---------------------------------------------------------------------------

export type ProductFilter = "all" | "low" | "archived";

export type ProductListItem = {
  id: string;
  shortId: string;
  name: string;
  sku: string | null;
  brand: string | null;
  trackingType: TrackingType;
  /** Consigned stock is restocked by intake, never reordered (D62). */
  ownershipType: OwnershipType;
  /** Ledger on-hand across every location (D23: may be below zero). */
  onHand: number;
  /** The same by location id; a location that never had any is missing. */
  onHandAt: ReadonlyMap<string, number>;
  /** Unique products: units available to sell. */
  availableUnits: number;
  reorderPoint: number | null;
  /** At or below the reorder point, or below zero anywhere (reporting.low_stock's rule). */
  low: boolean;
  publicationStatus: PublicationStatus;
  /**
   * public.selling_prices; null when none is set. A unique product's is the
   * price of its units, undefined when they differ.
   */
  salePrice: Money | null | undefined;
  currency: string;
  active: boolean;
  archived: boolean;
};

type OwnershipType = Database["public"]["Enums"]["ownership_type"];

const LIST_COLUMNS =
  "id, short_id, name, sku, brand, tracking_type, ownership_type, publication_status, currency, reorder_point, active, archived_at, updated_at, units:inventory_units!inventory_units_product_id_fkey(id, status)";

type ListRow = {
  id: string;
  short_id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  tracking_type: TrackingType;
  ownership_type: OwnershipType;
  publication_status: PublicationStatus;
  currency: string;
  reorder_point: number | null;
  active: boolean;
  archived_at: string | null;
  units: { id: string; status: UnitStatus }[];
};

/** Product rows (explicit columns), their stock and selling prices, in `ids` order. */
async function productItems(
  supabase: ServerSupabase,
  ids: readonly string[],
  preloaded?: readonly ListRow[],
): Promise<ProductListItem[]> {
  if (ids.length === 0) return [];
  const [rowsResult, stockResult, levelResult, priceResult] = await Promise.all([
    preloaded
      ? Promise.resolve({ data: [...preloaded], error: null })
      : supabase.from("products").select(LIST_COLUMNS).in("id", ids),
    supabase
      .schema("reporting")
      .from("product_stock")
      .select("product_id, on_hand, available_units, negative_locations, below_reorder")
      .in("product_id", ids),
    supabase
      .schema("reporting")
      .from("stock_levels")
      .select("product_id, location_id, on_hand")
      .in("product_id", ids),
    supabase
      .from("selling_prices")
      .select("product_id, inventory_unit_id, selling_price")
      .in("product_id", ids),
  ]);
  const rows = new Map((unwrap(rowsResult) ?? []).map((r) => [r.id, r as ListRow]));
  const stock = new Map((unwrap(stockResult) ?? []).map((s) => [s.product_id, s]));
  const levels = unwrap(levelResult) ?? [];
  const prices = unwrap(priceResult) ?? [];
  return ids.flatMap((id) => {
    const r = rows.get(id);
    if (!r) return [];
    const s = stock.get(id);
    const onHand = s?.on_hand ?? 0;
    const negativeLocations = s?.negative_locations ?? 0;
    // What its units sell for: those available, or all once none is left.
    const available = r.units.filter((u) => u.status === "available");
    const units = available.length > 0 ? available : r.units;
    const priced: (string | null)[] = units.length > 0 ? units.map((u) => u.id) : [null];
    const [price = null, ...others] = new Set(
      prices
        .filter((p) => p.product_id === id && priced.includes(p.inventory_unit_id))
        .map((p) => money(p.selling_price)),
    );
    return [
      {
        id: r.id,
        shortId: r.short_id,
        name: r.name,
        sku: r.sku,
        brand: r.brand,
        trackingType: r.tracking_type,
        ownershipType: r.ownership_type,
        onHand,
        onHandAt: new Map(
          levels
            .filter((l) => l.product_id === id)
            .map((l) => [l.location_id!, l.on_hand ?? 0] as const),
        ),
        availableUnits: s?.available_units ?? 0,
        reorderPoint: r.reorder_point,
        low:
          r.tracking_type === "quantity" &&
          (s?.below_reorder === true || onHand < 0 || negativeLocations > 0),
        publicationStatus: r.publication_status,
        salePrice: others.length > 0 ? undefined : price,
        currency: r.currency,
        active: r.active,
        archived: r.archived_at !== null,
      },
    ];
  });
}

/** Products on one page of the Inventory list. */
export const PRODUCTS_PER_PAGE = 30;

/** How the browsed Inventory list is ordered; "recent" is the default. */
export type ProductSort = "recent" | "name" | "name_desc" | "newest";
export const PRODUCT_SORTS: { key: ProductSort; text: string }[] = [
  { key: "recent", text: "Recently updated" },
  { key: "name", text: "Name A–Z" },
  { key: "name_desc", text: "Name Z–A" },
  { key: "newest", text: "Newest added" },
];

/**
 * The Inventory list. With `q`: staff_search over products (P- number and
 * SKU exact first; the Archived filter searches archived products the same
 * way), then their stock. Without: the most recently updated products
 * (archived ones only under Archived), a page at a time with their total,
 * so every product can be browsed. Low stock reads reporting.low_stock
 * (largest shortfall first; with `q`, the matches that are low).
 */
export async function listProducts(
  supabase: ServerSupabase,
  {
    q,
    filter = "all",
    limit = PRODUCTS_PER_PAGE,
    page = 1,
    sort = "recent",
  }: { q: string; filter?: ProductFilter; limit?: number; page?: number; sort?: ProductSort },
): Promise<ListPage<ProductListItem> & { total: number | null }> {
  const from = (Math.max(1, Math.floor(page)) - 1) * limit;
  if (q) {
    const hits = await staffSearch(supabase, q, {
      kinds: ["product"],
      limit: filter === "low" ? 100 : limit,
      archived: filter === "archived",
    });
    let ids = hits.items.map((h) => h.id);
    if (filter === "low") {
      const low = new Set(
        (
          unwrap(
            await supabase
              .schema("reporting")
              .from("low_stock")
              .select("product_id")
              .in("product_id", ids),
          ) ?? []
        ).map((r) => r.product_id),
      );
      ids = ids.filter((id) => low.has(id));
      return {
        items: await productItems(supabase, ids.slice(0, limit)),
        more: ids.length > limit,
        total: null,
      };
    }
    return { items: await productItems(supabase, ids), more: hits.more, total: null };
  }

  if (filter === "low") {
    const low = await supabase
      .schema("reporting")
      .from("low_stock")
      .select("product_id", { count: "exact" })
      .range(from, from + limit - 1);
    const rows = unwrap(low) ?? [];
    const total = low.count ?? rows.length;
    const ids = rows.map((r) => r.product_id).filter((v): v is string => !!v);
    return { items: await productItems(supabase, ids), more: from + rows.length < total, total };
  }

  let query = supabase.from("products").select(LIST_COLUMNS, { count: "exact" });
  query =
    filter === "archived" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  // "recent" under Archived means most recently archived.
  const [column, ascending] =
    sort === "name"
      ? (["name", true] as const)
      : sort === "name_desc"
        ? (["name", false] as const)
        : sort === "newest"
          ? (["created_at", false] as const)
          : ([filter === "archived" ? "archived_at" : "updated_at", false] as const);
  const result = await query
    .order(column, { ascending })
    .order("id", { ascending: true })
    .range(from, from + limit - 1);
  const shown = unwrap(result) ?? [];
  const total = result.count ?? shown.length;
  return {
    items: await productItems(
      supabase,
      shown.map((r) => r.id),
      shown,
    ),
    more: from + shown.length < total,
    total,
  };
}

// ---------------------------------------------------------------------------
// Movements
// ---------------------------------------------------------------------------

export type Movement = {
  id: number;
  at: string;
  type: MovementType;
  /** Signed: + in, − out. */
  quantity: number;
  product: { id: string; shortId: string; name: string };
  unit: { id: string; shortId: string } | null;
  location: { id: string; name: string };
  /** Null when recorded outside the app (seed, SQL editor). */
  actorName: string | null;
  reason: string | null;
  job: { id: string; jobNumber: string } | null;
  /** The sale that took it, or that it came back from. */
  sale: { id: string; saleNumber: string } | null;
  /** The purchase order it was delivered for. */
  order: { id: string; poNumber: string } | null;
  /** This row reverses movement #id. */
  reversesId: number | null;
  /** Movement #id reverses this row. */
  reversedById: number | null;
  currency: string;
  /** The unit cost snapshot; only for view_costs holders (absent otherwise). */
  unitCost?: Money | null;
};

export type MovementQuery = {
  productId?: string;
  unitId?: string;
  locationId?: string;
  types?: readonly MovementType[] | null;
  /** Keyset: only movements with a smaller id ("Load more"). */
  before?: number;
  limit?: number;
};

export type MovementPage = {
  items: Movement[];
  /** Pass as `before` for the next page; null when there are no more. */
  nextBefore: number | null;
};

/** One row of stock_movements. */
type MovementRow = {
  id: number;
  created_at: string;
  movement_type: MovementType;
  quantity_delta: number;
  reason: string | null;
  created_by: string | null;
  currency: string;
  reversal_of_id: number | null;
  reversed_by_id: number | null;
  /** Null without view_costs. */
  unit_cost: number | null;
  product: { id: string; short_id: string; name: string };
  unit: { id: string; short_id: string } | null;
  location: { id: string; name: string };
  job: { id: string; job_number: string } | null;
  /** Both missing until 20261225000200_movement_sources is applied. */
  sale?: { id: string; sale_number: string } | null;
  purchase_order?: { id: string; po_number: string } | null;
};

/** Movement rows with who recorded them; the unit cost only for view_costs holders. */
function toMovements(
  rows: MovementRow[],
  names: ReadonlyMap<string, string>,
  { viewCosts }: { viewCosts: boolean },
): Movement[] {
  return rows.map((r) => {
    const m: Movement = {
      id: r.id,
      at: r.created_at,
      type: r.movement_type,
      quantity: r.quantity_delta,
      product: { id: r.product.id, shortId: r.product.short_id, name: r.product.name },
      unit: r.unit ? { id: r.unit.id, shortId: r.unit.short_id } : null,
      location: r.location,
      actorName: actorOf(names, r.created_by),
      reason: r.reason,
      job: r.job ? { id: r.job.id, jobNumber: r.job.job_number } : null,
      sale: r.sale ? { id: r.sale.id, saleNumber: r.sale.sale_number } : null,
      order: r.purchase_order
        ? { id: r.purchase_order.id, poNumber: r.purchase_order.po_number }
        : null,
      reversesId: r.reversal_of_id,
      reversedById: r.reversed_by_id,
      currency: r.currency,
    };
    if (viewCosts) m.unitCost = money(r.unit_cost);
    return m;
  });
}

/**
 * Newest first (id desc), keyset by id; each row with its actor, its job,
 * sale or purchase order, and reversal links. Whether the reader may see
 * costs can be told later: the rows themselves do not wait for it.
 */
export async function listMovements(
  supabase: ServerSupabase,
  { productId, unitId, locationId, types, before, limit = 50 }: MovementQuery,
  { viewCosts: mayViewCosts }: { viewCosts: Promise<boolean> },
): Promise<MovementPage> {
  const [result, names, viewCosts] = await Promise.all([
    supabase.rpc("stock_movements", {
      product_id: productId,
      unit_id: unitId,
      location_id: locationId,
      types: types && types.length > 0 ? [...types] : undefined,
      before_id: before,
      // One more than is shown, to know whether there are more.
      max_rows: limit + 1,
    }),
    staffNames(supabase),
    mayViewCosts,
  ]);
  const rows = (unwrap(result) ?? []) as MovementRow[];
  const shown = rows.slice(0, limit);
  return {
    items: toMovements(shown, names, { viewCosts }),
    nextBefore: rows.length > limit ? shown[shown.length - 1].id : null,
  };
}

// ---------------------------------------------------------------------------
// Product detail
// ---------------------------------------------------------------------------

/**
 * What anonymous visitors see for one short ID: its reporting.public_items
 * row (the only anonymous inventory surface, D9/D26), or null when it is
 * not public. Read as staff through the same view, so the preview is the
 * row Phase 11's public /q page will render, not a re-derivation.
 */
export type PublicPreview = {
  kind: "product" | "unit";
  shortId: string;
  slug: string | null;
  name: string;
  salePrice: Money | null;
  currency: string;
  /** available, sold_out, sold or unavailable. */
  availability: string;
  /** Units only. */
  condition: string | null;
  photoCount: number;
};

/** The columns of a reporting.public_items row that the preview shows. */
type ListingRow = {
  short_id: string;
  slug: string | null;
  name: string | null;
  sale_price: number | null;
  currency: string | null;
  availability: string | null;
  condition: string | null;
  photo_count: number;
};

const toPublicPreview = (kind: "product" | "unit", row: ListingRow | null): PublicPreview | null =>
  row && {
    kind,
    shortId: row.short_id,
    slug: row.slug,
    name: row.name ?? "",
    salePrice: money(row.sale_price),
    currency: row.currency ?? "SGD",
    availability: row.availability ?? "unavailable",
    condition: row.condition,
    photoCount: row.photo_count,
  };

export type HistoryEntry = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  reason: string | null;
  actorName: string | null;
  at: string;
};

/** A product_events or inventory_unit_events row. */
type HistoryRow = {
  id: string;
  event_type: string;
  payload: unknown;
  reason: string | null;
  actor_staff_id: string | null;
  created_at: string;
};

const asPayload = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const toHistory = (rows: HistoryRow[], names: ReadonlyMap<string, string>): HistoryEntry[] =>
  rows.map((e) => ({
    id: e.id,
    type: e.event_type,
    payload: asPayload(e.payload),
    reason: e.reason,
    actorName: actorOf(names, e.actor_staff_id),
    at: e.created_at,
  }));

/** What a product_costs or inventory_unit_costs row says (view_costs only). */
type ItemCostRow = {
  cost: number | null;
  effective_cost: number | null;
  expected_yield: number | null;
  expected_cult_commons: number | null;
};

/** The cost keys of a detail DTO: absent, not null, without view_costs. */
const toCosts = (row: ItemCostRow | null) =>
  row
    ? {
        cost: money(row.cost),
        effectiveCost: money(row.effective_cost),
        expectedYield: money(row.expected_yield),
        expectedCultCommons: money(row.expected_cult_commons),
      }
    : {};

export type StockAtLocation = {
  locationId: string;
  name: string;
  active: boolean;
  onHand: number;
};

export type ProductUnit = {
  id: string;
  shortId: string;
  status: UnitStatus;
  location: { id: string; name: string };
  serialNumber: string | null;
  salePrice: Money | null;
  archived: boolean;
};

export type ProductDetail = {
  id: string;
  shortId: string;
  name: string;
  sku: string | null;
  brand: string | null;
  description: string | null;
  category: { id: string; name: string } | null;
  trackingType: TrackingType;
  ownershipType: string;
  publicationStatus: PublicationStatus;
  publicSlug: string | null;
  currency: string;
  /** The editable default (products.default_sale_price). */
  defaultSalePrice: Money | null;
  /** D260: the frame's grade (C ... S++), or null. */
  frameGrade: string | null;
  /** What it sells for (public.selling_prices). */
  salePrice: Money | null;
  reorderPoint: number | null;
  active: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Every active location (0 when none) plus inactive ones holding stock. */
  stock: StockAtLocation[];
  onHand: number;
  availableUnits: number;
  heldUnits: number;
  negativeLocations: number;
  low: boolean;
  /** Unique products only (empty otherwise), oldest first. */
  units: ProductUnit[];
  /** The latest 20. */
  movements: Movement[];
  moreMovements: boolean;
  /** Newest first. */
  history: HistoryEntry[];
  photos: Photo[];
  /** Its reporting.public_items row (kind 'product'); null while not public. */
  publicPreview: PublicPreview | null;
  /**
   * What publishing needs (D26), from the data loaded here; mirrors
   * private.publication_requirements_met, which stays the authority.
   */
  requirements: PublicationRequirements;
  /** view_costs only (absent otherwise). The product's own cost field. */
  cost?: Money | null;
  /**
   * view_costs only. What one sells at cost: shop stock, the product's
   * cost; consigned stock, the amount owed on the consignment that sells
   * next (D44), which Edit terms changes.
   */
  effectiveCost?: Money | null;
  expectedYield?: Money | null;
  expectedCultCommons?: Money | null;
};

/** The parts of product_page that make a ProductDetail. */
export type ProductDetailRows = {
  product: {
    id: string;
    short_id: string;
    sku: string | null;
    name: string;
    description: string | null;
    brand: string | null;
    tracking_type: TrackingType;
    ownership_type: string;
    publication_status: PublicationStatus;
    public_slug: string | null;
    default_sale_price: number | null;
    selling_price: number | null;
    frame_grade: string | null;
    currency: string;
    reorder_point: number | null;
    active: boolean;
    archived_at: string | null;
    created_at: string;
    updated_at: string;
    category: { id: string; name: string } | null;
  };
  levels: { location_id: string; on_hand: number | null }[];
  stock: {
    on_hand: number | null;
    available_units: number | null;
    held_units: number | null;
    negative_locations: number | null;
    below_reorder: boolean | null;
  } | null;
  /** Unique products only, oldest first. */
  units: {
    id: string;
    short_id: string;
    status: UnitStatus;
    serial_number: string | null;
    archived_at: string | null;
    selling_price: number | null;
    location: { id: string; name: string };
  }[];
  /** A unit of it, or the bike a unit is, has a public photo. */
  unit_photo_public: boolean;
  /** Null without view_costs. */
  costs: ItemCostRow | null;
  /** Newest first; one more than the page shows. */
  movements: MovementRow[];
  history: HistoryRow[];
  listing: ListingRow | null;
};

/** How many recent movements the product page shows. */
const PRODUCT_MOVEMENTS = 20;

/** One product with its stock, units, recent movements, history and photos. */
export function toProductDetail(
  rows: ProductDetailRows,
  {
    names,
    locations,
    photos,
  }: { names: ReadonlyMap<string, string>; locations: Location[]; photos: Photo[] },
): ProductDetail {
  const { product: row, stock: totals, units } = rows;
  const levels = new Map(rows.levels.map((l) => [l.location_id, l.on_hand ?? 0] as const));
  const onHand = totals?.on_hand ?? 0;
  const negativeLocations = totals?.negative_locations ?? 0;

  // The D26 requirements, as private.publication_requirements_met checks
  // them: a selling price (for a unique product, on every available unit),
  // a public photo on the product, one of its units or a linked bike, and
  // for a unique product an available unit. The name is always set (the
  // column is required).
  const unique = row.tracking_type === "unique";
  const available = units.filter((u) => u.status === "available" && u.archived_at === null);
  const requirements: PublicationRequirements = {
    name: row.name.trim() !== "",
    price:
      unique && available.length > 0
        ? available.every((u) => u.selling_price !== null)
        : row.selling_price !== null,
    publicPhoto: rows.unit_photo_public || photos.some((p) => p.visibility === "public"),
    ...(unique ? { availableUnit: available.length > 0 } : {}),
  };

  return {
    id: row.id,
    shortId: row.short_id,
    name: row.name,
    sku: row.sku,
    brand: row.brand,
    description: row.description,
    category: row.category,
    trackingType: row.tracking_type,
    ownershipType: row.ownership_type,
    publicationStatus: row.publication_status,
    publicSlug: row.public_slug,
    currency: row.currency,
    defaultSalePrice: money(row.default_sale_price),
    frameGrade: row.frame_grade,
    salePrice: money(row.selling_price),
    reorderPoint: row.reorder_point,
    active: row.active,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stock: locations
      .filter((l) => l.active || (levels.get(l.id) ?? 0) !== 0)
      .map((l) => ({
        locationId: l.id,
        name: l.name,
        active: l.active,
        onHand: levels.get(l.id) ?? 0,
      })),
    onHand,
    availableUnits: totals?.available_units ?? 0,
    heldUnits: totals?.held_units ?? 0,
    negativeLocations,
    low: !unique && (totals?.below_reorder === true || onHand < 0 || negativeLocations > 0),
    units: units.map((u) => ({
      id: u.id,
      shortId: u.short_id,
      status: u.status,
      location: u.location,
      serialNumber: u.serial_number,
      salePrice: money(u.selling_price),
      archived: u.archived_at !== null,
    })),
    movements: toMovements(rows.movements.slice(0, PRODUCT_MOVEMENTS), names, {
      viewCosts: rows.costs !== null,
    }),
    moreMovements: rows.movements.length > PRODUCT_MOVEMENTS,
    history: toHistory(rows.history, names),
    photos,
    publicPreview: toPublicPreview("product", rows.listing),
    requirements,
    ...toCosts(rows.costs),
  };
}

// ---------------------------------------------------------------------------
// Unit detail
// ---------------------------------------------------------------------------

export type UnitDetail = {
  id: string;
  shortId: string;
  status: UnitStatus;
  ownershipType: string;
  serialNumber: string | null;
  condition: string | null;
  internalNotes: string | null;
  /** The editable override (inventory_units.sale_price). */
  ownSalePrice: Money | null;
  /** What it sells for (public.selling_prices: the unit's price, else the product's). */
  salePrice: Money | null;
  soldAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  /** The edit sheet sends it back as expectedUpdatedAt (audit A-11). */
  updatedAt: string;
  product: {
    id: string;
    shortId: string;
    name: string;
    sku: string | null;
    currency: string;
    archived: boolean;
    /** A unit's public listing follows its product's publication. */
    publicationStatus: PublicationStatus;
  };
  location: { id: string; name: string; active: boolean };
  bike: { id: string; shortId: string; title: string } | null;
  /** The job its live line is on (held while open, sold once completed, D25). */
  job: { id: string; jobNumber: string; status: WorkOrderStatus } | null;
  movements: Movement[];
  history: HistoryEntry[];
  photos: Photo[];
  /** Its reporting.public_items row (kind 'unit'); null while its product is not public. */
  publicPreview: PublicPreview | null;
  /** view_costs only (absent otherwise). */
  cost?: Money | null;
  effectiveCost?: Money | null;
  expectedYield?: Money | null;
  expectedCultCommons?: Money | null;
};

/** The parts of unit_page that make a UnitDetail. */
export type UnitDetailRows = {
  unit: {
    id: string;
    short_id: string;
    status: UnitStatus;
    ownership_type: string;
    serial_number: string | null;
    condition: string | null;
    internal_notes: string | null;
    sale_price: number | null;
    selling_price: number | null;
    sold_at: string | null;
    archived_at: string | null;
    created_at: string;
    updated_at: string;
    product: {
      id: string;
      short_id: string;
      name: string;
      sku: string | null;
      currency: string;
      archived_at: string | null;
      publication_status: PublicationStatus;
    };
    location: { id: string; name: string; active: boolean };
    bike: {
      id: string;
      short_id: string;
      brand: string;
      model: string;
      variant: string | null;
    } | null;
  };
  job: { id: string; job_number: string; status: WorkOrderStatus } | null;
  /** Null without view_costs. */
  costs: ItemCostRow | null;
  movements: MovementRow[];
  history: HistoryRow[];
  listing: ListingRow | null;
};

/** One unit with its product, location, bike, job, movements, history and photos. */
export function toUnitDetail(
  rows: UnitDetailRows,
  { names, photos }: { names: ReadonlyMap<string, string>; photos: Photo[] },
): UnitDetail {
  const { unit: row, job } = rows;
  return {
    id: row.id,
    shortId: row.short_id,
    status: row.status,
    ownershipType: row.ownership_type,
    serialNumber: row.serial_number,
    condition: row.condition,
    internalNotes: row.internal_notes,
    ownSalePrice: money(row.sale_price),
    salePrice: money(row.selling_price),
    soldAt: row.sold_at,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    product: {
      id: row.product.id,
      shortId: row.product.short_id,
      name: row.product.name,
      sku: row.product.sku,
      currency: row.product.currency,
      archived: row.product.archived_at !== null,
      publicationStatus: row.product.publication_status,
    },
    location: row.location,
    bike: row.bike
      ? { id: row.bike.id, shortId: row.bike.short_id, title: bikeTitle(row.bike) }
      : null,
    job: job && { id: job.id, jobNumber: job.job_number, status: job.status },
    movements: toMovements(rows.movements, names, { viewCosts: rows.costs !== null }),
    history: toHistory(rows.history, names),
    photos,
    publicPreview: toPublicPreview("unit", rows.listing),
    ...toCosts(rows.costs),
  };
}

// ---------------------------------------------------------------------------
// Product categories (kind 'product')
// ---------------------------------------------------------------------------

export type ProductCategory = { id: string; name: string };

/** Active product categories by their order, then name (fewer than 15: a Select). */
export async function listProductCategories(supabase: ServerSupabase): Promise<ProductCategory[]> {
  const rows =
    unwrap(
      await supabase
        .from("categories")
        .select("id, name")
        .eq("kind", "product")
        .is("archived_at", null)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
    ) ?? [];
  return rows;
}

// ---------------------------------------------------------------------------
// Writes: products and units
// ---------------------------------------------------------------------------

export type ProductInput = {
  name: string;
  sku: string | null;
  brand: string | null;
  categoryId: string | null;
  description: string | null;
  /** products.default_sale_price; null: no default. */
  salePrice: Money | null;
  /** products.default_direct_cost; view_costs only. On edit, null keeps the current cost. */
  cost: Money | null;
  /** Quantity products only. */
  reorderPoint: number | null;
  active: boolean;
  /** D260: the frame's grade; null: none. */
  frameGrade: string | null;
};

const productRow = (input: ProductInput) => ({
  name: input.name,
  sku: input.sku,
  brand: input.brand,
  category_id: input.categoryId,
  description: input.description,
  default_sale_price: input.salePrice as unknown as number | null,
  reorder_point: input.reorderPoint,
  active: input.active,
  frame_grade: input.frameGrade,
});

/**
 * Creates a product (a plain insert under RLS: manage_inventory; the
 * database assigns its P- number and starts it as a draft, D26). The form's
 * id is the idempotency key, like createBike: a products_pkey conflict is
 * the product a lost response already created. `created` is false on that
 * replay, so a caller undoing its own write (A-87) leaves an earlier one be.
 */
export async function createProduct(
  supabase: ServerSupabase,
  id: string,
  input: ProductInput & { trackingType: TrackingType },
): Promise<{ id: string; created: boolean }> {
  const { error } = await supabase.from("products").insert({
    id,
    tracking_type: input.trackingType,
    ...productRow({
      ...input,
      reorderPoint: input.trackingType === "quantity" ? input.reorderPoint : null,
    }),
    ...(input.cost !== null ? { default_direct_cost: input.cost as unknown as number } : {}),
  });
  if (error) {
    if (error.code === "23505" && constraintOf(error) === "products_pkey")
      return { id, created: false };
    rethrowFields(new DbError(error), PRODUCT_FIELDS);
  }
  return { id, created: true };
}

/**
 * Edits a product's details; its tracking type, P- number and publication
 * never change here. The sheet sends every field, so the write applies only
 * while the row's updated_at is still the one the sheet opened with
 * (`expectedUpdatedAt`): a stale sheet is refused (STALE_EDIT) instead of
 * silently reverting a newer price or cost (audit A-11).
 */
export async function updateProduct(
  supabase: ServerSupabase,
  id: string,
  input: ProductInput,
  expectedUpdatedAt: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("products")
    .update({
      ...productRow(input),
      ...(input.cost !== null ? { default_direct_cost: input.cost as unknown as number } : {}),
    })
    .eq("id", id)
    .eq("updated_at", expectedUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error) rethrowFields(new DbError(error), PRODUCT_FIELDS);
  if (data) return;
  const exists = unwrap(await supabase.from("products").select("id").eq("id", id).maybeSingle());
  throw exists ? staleEdit() : new DomainError(PRODUCT_NOT_FOUND);
}

/**
 * Archive or unarchive; replaying the current state changes nothing. The
 * products trigger refuses archiving a published product
 * (product_published) or one still holding stock (product_has_stock).
 */
export async function setProductArchived(
  supabase: ServerSupabase,
  id: string,
  archived: boolean,
): Promise<void> {
  const update = supabase
    .from("products")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id);
  const row = unwrap(
    await (archived ? update.is("archived_at", null) : update.not("archived_at", "is", null))
      .select("id")
      .maybeSingle(),
  );
  if (row) return;
  const exists = unwrap(await supabase.from("products").select("id").eq("id", id).maybeSingle());
  if (!exists) throw new DomainError(PRODUCT_NOT_FOUND);
}

export type UnitInput = {
  locationId: string;
  serialNumber: string | null;
  /** Shown publicly once the product is published. */
  condition: string | null;
  /** inventory_units.sale_price; null: the product's price. */
  salePrice: Money | null;
  /** inventory_units.direct_cost; view_costs only; null: the product's default cost. */
  cost: Money | null;
  /** A shop bike (no owner, not yet in stock) this unit is. */
  bikeId: string | null;
};

/**
 * Registers a shop-owned unit of a unique product (create_unique_unit, D27)
 * with its +1 movement; the unit id from the form is its idempotency key.
 */
export async function addUnit(
  supabase: ServerSupabase,
  input: UnitInput & { unitId: string; productId: string },
): Promise<{ id: string; shortId: string }> {
  try {
    const result = unwrap(
      await supabase.rpc("create_unique_unit", {
        unit_id: input.unitId,
        product_id: input.productId,
        location_id: input.locationId,
        serial_number: input.serialNumber ?? undefined,
        condition: input.condition ?? undefined,
        sale_price: input.salePrice ?? undefined,
        direct_cost: input.cost ?? undefined,
        bike_id: input.bikeId ?? undefined,
      }),
    );
    return { id: result?.unit_id ?? input.unitId, shortId: result?.short_id ?? "" };
  } catch (err) {
    rethrowFields(err, UNIT_FIELDS);
  }
}

/**
 * A new product's second step (its unit, its count) failed. The action still
 * succeeds (the product was saved), so the swallowed failure is logged here
 * with its kind, code and error, at error level for infrastructure failures
 * (unknown, unavailable) and warn for refusals, as staffAction would have
 * logged it (ADR-001 A2). Returns the words for staff.
 */
function secondStepFailed(
  err: unknown,
  step: "unit" | "count",
  productId: string,
  log: Pick<Logger, "warn" | "error">,
): string {
  const what = `product saved without its ${step}`;
  if (err instanceof DomainError) {
    log.warn({ outcome: `${step}_rejected`, productId, reason: err.message }, what);
    return err.message;
  }
  const mapped = mapDbError(err);
  log[mapped.kind === "unknown" || mapped.kind === "unavailable" ? "error" : "warn"](
    {
      outcome: `${step}_failed`,
      productId,
      kind: mapped.kind,
      code: mapped.code,
      reason: mapped.reason,
      err,
    },
    what,
  );
  return mapped.message;
}

/**
 * A unique item in one go: the product (its form id, idempotent), then its
 * first unit (create_unique_unit, idempotent by the unit id). If the second
 * step fails the product exists, and its page offers "Add unit"; the
 * returned `unitError` says why.
 */
export async function createUniqueItem(
  supabase: ServerSupabase,
  input: { productId: string; unitId: string; product: ProductInput; unit: UnitInput },
  log: Pick<Logger, "warn" | "error">,
): Promise<{
  productId: string;
  unit: { id: string; shortId: string } | null;
  unitError: string | null;
}> {
  await createProduct(supabase, input.productId, { ...input.product, trackingType: "unique" });
  try {
    const unit = await addUnit(supabase, {
      ...input.unit,
      unitId: input.unitId,
      productId: input.productId,
    });
    return { productId: input.productId, unit, unitError: null };
  } catch (err) {
    const unitError = secondStepFailed(err, "unit", input.productId, log);
    return { productId: input.productId, unit: null, unitError };
  }
}

/**
 * What is on the shelf already of a product made a moment ago (adjust_stock,
 * by a request id of its own, so a retry never counts twice). If it fails the
 * product exists, and its page offers "Adjust stock"; the returned text says
 * why.
 */
export async function recordOpeningCount(
  supabase: ServerSupabase,
  productId: string,
  { quantity, ...opening }: { requestId: string; locationId: string; quantity: number },
  log: Pick<Logger, "warn" | "error">,
): Promise<string | null> {
  try {
    await adjustStock(supabase, {
      ...opening,
      productId,
      delta: quantity,
      type: "stock_adjustment",
      reason: "Opening stock count",
      unitCost: null,
    });
    return null;
  } catch (err) {
    return secondStepFailed(err, "count", productId, log);
  }
}

export type UnitEdit = {
  serialNumber: string | null;
  condition: string | null;
  salePrice: Money | null;
  /** view_costs only; null keeps the current cost. */
  cost: Money | null;
  internalNotes: string | null;
};

/**
 * Edits a unit's details under RLS (manage_inventory); status, location and
 * bike change only through RPCs. Applied only while the unit's updated_at is
 * still `expectedUpdatedAt`, as updateProduct (audit A-11).
 */
export async function updateUnit(
  supabase: ServerSupabase,
  id: string,
  input: UnitEdit,
  expectedUpdatedAt: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("inventory_units")
    .update({
      serial_number: input.serialNumber,
      condition: input.condition,
      sale_price: input.salePrice as unknown as number | null,
      internal_notes: input.internalNotes,
      ...(input.cost !== null ? { direct_cost: input.cost as unknown as number } : {}),
    })
    .eq("id", id)
    .eq("updated_at", expectedUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error) rethrowFields(new DbError(error), UNIT_FIELDS);
  if (data) return;
  const exists = unwrap(
    await supabase.from("inventory_units").select("id").eq("id", id).maybeSingle(),
  );
  throw exists ? staleEdit() : new DomainError(UNIT_NOT_FOUND);
}

/**
 * Writes off an available or reserved unit with a reason (write_off_unit:
 * a `damaged` movement of −1); replay-safe by the request id made when the
 * confirmation opened.
 */
export async function writeOffUnit(
  supabase: ServerSupabase,
  requestId: string,
  unitId: string,
  reason: string,
): Promise<void> {
  const cleaned = reason.trim();
  if (!cleaned) {
    throw new DomainError("Say why the unit is being written off.", {
      reason: ["Say why the unit is being written off."],
    });
  }
  try {
    unwrap(
      await supabase.rpc("write_off_unit", {
        request_id: requestId,
        unit_id: unitId,
        reason: cleaned,
      }),
    );
  } catch (err) {
    rethrowFields(err, { reason_required: "reason", reason_too_long: "reason" });
  }
}

// ---------------------------------------------------------------------------
// Publication (D26) and splits (D28)
// ---------------------------------------------------------------------------

/**
 * Changes a product's publication by hand (set_publication_status,
 * manage_inventory). The database decides every move: 'sold' is never
 * chosen by hand and a sold product only archives (publication_sold_by_sale);
 * entering public needs a price, a public photo and, for a unique product,
 * an available unit (publication_requires_*). Their mapped messages reach
 * the card. The slug is assigned at first publish and never changes.
 *
 * Publishing a draft makes both its moves in turn, internal only and then
 * public; refused the second, it stays internal only. The status is read
 * here because the page may be out of date: the first move would take down
 * a listing somebody has published since, or bring back an archived one.
 */
export async function setPublicationStatus(
  supabase: ServerSupabase,
  productId: string,
  status: PublicationStatus,
  reason?: string | null,
): Promise<{ status: PublicationStatus; slug: string | null }> {
  const move = async (to: PublicationStatus) =>
    unwrap(
      await supabase.rpc("set_publication_status", {
        product_id: productId,
        status: to,
        reason: reason?.trim() || undefined,
      }),
    );
  if (status === "public") {
    const now = unwrap(
      await supabase
        .from("products")
        .select("publication_status")
        .eq("id", productId)
        .maybeSingle(),
    );
    if (now?.publication_status === "draft") await move("internal_only");
  }
  const result = await move(status);
  return { status: result?.publication_status ?? status, slug: result?.public_slug ?? null };
}

export type SplitInput = {
  /** Both made with newId() when the sheet opens: the replay keys. */
  newProductId: string;
  unitId: string;
  sourceProductId: string;
  locationId: string;
  name: string;
  reason: string;
  serialNumber: string | null;
  condition: string | null;
  salePrice: Money | null;
};

const SPLIT_FIELDS: Record<string, string> = {
  reason_required: "reason",
  reason_too_long: "reason",
  insufficient_stock: "locationId",
  location_inactive: "locationId",
  products_name_check: "name",
  products_default_sale_price_check: "salePrice",
  inventory_units_serial_number_check: "serialNumber",
  inventory_units_condition_check: "condition",
};

/**
 * Takes one counted item out of stock as a new draft unique product and
 * unit at the same location (split_unit_from_stock, D28: adjust_stock and
 * manage_inventory; the unit carries the source's default cost). Replay
 * returns the same pair.
 */
export async function splitToUnique(
  supabase: ServerSupabase,
  input: SplitInput,
): Promise<{ productId: string; productShortId: string; unitId: string; unitShortId: string }> {
  try {
    const result = unwrap(
      await supabase.rpc("split_unit_from_stock", {
        new_product_id: input.newProductId,
        unit_id: input.unitId,
        source_product_id: input.sourceProductId,
        location_id: input.locationId,
        name: input.name,
        reason: input.reason,
        serial_number: input.serialNumber ?? undefined,
        condition: input.condition ?? undefined,
        sale_price: input.salePrice ?? undefined,
      }),
    );
    return {
      productId: result?.product_id ?? input.newProductId,
      productShortId: result?.product_short_id ?? "",
      unitId: result?.unit_id ?? input.unitId,
      unitShortId: result?.unit_short_id ?? "",
    };
  } catch (err) {
    rethrowFields(err, SPLIT_FIELDS);
  }
}

export type BikeStockUnit = { id: string; shortId: string; status: UnitStatus };

/** The unit a bike is in stock as (inventory_units.bike_id is unique), read through RLS; null if none. */
export async function getBikeStockUnit(
  supabase: ServerSupabase,
  bikeId: string,
): Promise<BikeStockUnit | null> {
  const row = unwrap(
    await supabase
      .from("inventory_units")
      .select("id, short_id, status")
      .eq("bike_id", bikeId)
      .maybeSingle(),
  );
  return row ? { id: row.id, shortId: row.short_id, status: row.status } : null;
}

// ---------------------------------------------------------------------------
// Writes: stock
// ---------------------------------------------------------------------------

export type AdjustmentInput = {
  requestId: string;
  productId: string;
  locationId: string;
  /** Negative removes; 0 only for a count that finds nothing to correct. */
  delta: number;
  type: "stock_adjustment" | "damaged";
  reason: string;
  /** Stock added only; view_costs only. */
  unitCost: Money | null;
  /** A count's: how many the sheet said there were, which `delta` was taken from. */
  recorded?: number | null;
};

/**
 * A manual stock change with a reason (adjust_stock). Never below zero at
 * the location (insufficient_stock: only a part used on a job may, D23).
 *
 * A count is recorded as the difference from what the sheet showed. Once
 * something was sold or moved in the meantime that difference is wrong, and
 * only the person at the shelf can say whether they counted before or after
 * it. So how many are recorded is read again first: an overtaken count is
 * refused (STALE_EDIT_CODE: the page refreshes, the sheet stays open). A
 * count that agrees with the record changes nothing (`movementId` null).
 * One saved already, whose answer was lost, is found by its request id even
 * if something was sold after it, so pressing Save again counts it once.
 */
export async function adjustStock(
  supabase: ServerSupabase,
  input: AdjustmentInput,
): Promise<{ movementId: number | null; onHand: number }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new DomainError("Say why the stock is changing.", {
      reason: ["Say why the stock is changing."],
    });
  }
  const shown = input.recorded ?? null;
  if (shown !== null) {
    const level = unwrap(
      await supabase
        .schema("reporting")
        .from("stock_levels")
        .select("on_hand")
        .eq("product_id", input.productId)
        .eq("location_id", input.locationId)
        .maybeSingle(),
    );
    const onHand = level?.on_hand ?? 0;
    if (onHand === shown + input.delta) return { movementId: null, onHand };
    if (onHand !== shown) {
      const saved = unwrap(
        await supabase
          .from("inventory_movements")
          .select("id")
          .eq("request_id", input.requestId)
          .eq("location_id", input.locationId)
          .eq("quantity_delta", input.delta)
          .maybeSingle(),
      );
      if (saved) return { movementId: saved.id, onHand };
      const message = countOvertaken(shown, onHand);
      throw new DomainError(message, { quantity: [message] }, STALE_EDIT_CODE);
    }
  }
  try {
    const rows = unwrap(
      await supabase.rpc("adjust_stock", {
        request_id: input.requestId,
        product_id: input.productId,
        location_id: input.locationId,
        quantity_delta: input.delta,
        movement_type: input.type,
        reason,
        unit_cost: input.unitCost ?? undefined,
      }),
    );
    const row = rows?.[0];
    return { movementId: row?.movement_id ?? 0, onHand: row?.on_hand ?? 0 };
  } catch (err) {
    rethrowFields(err, STOCK_FIELDS);
  }
}

export type TransferInput = {
  requestId: string;
  productId: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: number;
  reason: string | null;
  /** A unique product's unit (quantity 1). */
  unitId: string | null;
};

/** Moves stock (or one unit) between active locations (transfer_stock: two linked rows). */
export async function transferStock(supabase: ServerSupabase, input: TransferInput): Promise<void> {
  try {
    unwrap(
      await supabase.rpc("transfer_stock", {
        request_id: input.requestId,
        product_id: input.productId,
        from_location_id: input.fromLocationId,
        to_location_id: input.toLocationId,
        quantity: input.quantity,
        reason: input.reason ?? undefined,
        inventory_unit_id: input.unitId ?? undefined,
      }),
    );
  } catch (err) {
    rethrowFields(err, STOCK_FIELDS);
  }
}

// ---------------------------------------------------------------------------
// Parts on jobs
// ---------------------------------------------------------------------------

export type PartLocation = { locationId: string; name: string; onHand: number };

export type PartOption = {
  kind: "product" | "unit";
  productId: string;
  unitId?: string;
  /** P- for a counted product, U- for a unit. */
  shortId: string;
  title: string;
  sku: string | null;
  serialNumber?: string | null;
  /** public.selling_prices; null: none set (part_price_missing unless overridden). */
  salePrice: Money | null;
  currency: string;
  /** On-hand at the default location. */
  onHandAtDefault: number;
  onHandTotal: number;
  /** Counted products: every active location; a unit: its own location (1). */
  byLocation: PartLocation[];
  /** Where the part would be taken from by default (a unit: its own location). */
  defaultLocationId: string | null;
  /**
   * What the line would snapshot as its cost, for the preview; view_costs
   * only (absent otherwise; null: none set). Consigned (D44): the agreed
   * amount, plus the charges the shop bears on a unit.
   */
  cost?: Money | null;
  /**
   * Consigned stock (D44): whose it is and which consignment it comes
   * from. A unit's own item; for a quantity product the FIFO head (the
   * oldest active item with stock left, D45), which add_inventory_line
   * draws from when it covers the quantity. Absent for shop-owned stock.
   */
  consigned?: { consignorName: string; itemId: string; itemShortId: string };
  /**
   * A consigned quantity product with no active consignment that has stock
   * left: adding it receives it from the consignor (D267).
   */
  consignedEmpty?: true;
};

/** part_options offers from the first 20 products and units staff_search finds, in its order. */
export const PART_HITS = 20;

/**
 * Parts for the job's Add part picker (part_options, ADR-031): products and
 * units matching `q` with their stock and selling price, in one read.
 * Consigned stock is offered too (D27 as changed by the owner, D44), marked
 * with its consignor and C- number; customer-owned stock never is. Left out:
 * archived or inactive products, units that are not available (on another
 * job, sold, written off) and consigned units whose item is no longer
 * active. A unique product found by name is offered as its available units.
 */
export async function searchParts(
  supabase: ServerSupabase,
  q: string,
  { viewCosts }: { viewCosts: boolean },
): Promise<PartOption[]> {
  const rows = unwrap(await supabase.rpc("part_options", { q })) ?? [];
  return rows.map((r) => {
    const unit = r.kind === "unit";
    const byLocation = (r.locations as { id: string; name: string; on_hand: number }[]).map(
      (l) => ({ locationId: l.id, name: l.name, onHand: l.on_hand }),
    );
    const option: PartOption = {
      kind: unit ? "unit" : "product",
      productId: r.product_id,
      ...(unit ? { unitId: r.inventory_unit_id, serialNumber: r.serial_number } : {}),
      shortId: r.short_id,
      title: r.title,
      sku: r.sku,
      salePrice: money(r.unit_price),
      currency: r.currency,
      onHandAtDefault: byLocation.find((l) => l.locationId === r.default_location_id)?.onHand ?? 0,
      onHandTotal: r.on_hand,
      byLocation,
      defaultLocationId: r.default_location_id,
    };
    if (viewCosts) option.cost = money(r.unit_cost);
    if (r.consignment_item_id) {
      option.consigned = {
        consignorName: r.consignor_name ?? "",
        itemId: r.consignment_item_id,
        itemShortId: r.consignment_short_id,
      };
    } else if (!unit && r.ownership_type === "consignment") {
      option.consignedEmpty = true;
    }
    return option;
  });
}

export type ShopBikeOption = {
  id: string;
  shortId: string;
  title: string;
  detail: string | null;
  brand: string | null;
  serialNumber: string | null;
};

/**
 * Shop bikes that can become a unique item: no owner (customer bikes must
 * be transferred to the shop first), not archived, not already a unit.
 */
export async function searchShopBikes(
  supabase: ServerSupabase,
  q: string,
): Promise<ShopBikeOption[]> {
  const hits = await staffSearch(supabase, q, { kinds: ["bike"], limit: 30 });
  if (hits.items.length === 0) return [];
  const rows =
    unwrap(
      await supabase
        .from("bikes")
        .select("id, short_id, brand, model, variant, colour, serial_number")
        .in(
          "id",
          hits.items.map((h) => h.id),
        )
        .is("customer_id", null)
        .is("inventory_unit_id", null)
        .is("archived_at", null),
    ) ?? [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return hits.items.flatMap((h) => {
    const r = byId.get(h.id);
    if (!r) return [];
    const detail = [r.colour, r.serial_number ? `S/N ${r.serial_number}` : null]
      .filter(Boolean)
      .join(" · ");
    return [
      {
        id: r.id,
        shortId: r.short_id,
        title: bikeTitle(r),
        detail: detail || null,
        brand: r.brand,
        serialNumber: r.serial_number,
      },
    ];
  });
}

export type PartInput = {
  lineId: string;
  workOrderId: string;
  productId: string;
  unitId: string | null;
  quantity: number;
  locationId: string | null;
  /** Null: the selling price (private.selling_price). Any staff may override (D14, D24). */
  unitSalePrice: Money | null;
  /** D269: the job is completed, so add_part_after_complete places it. */
  afterComplete?: boolean;
};

/**
 * Adds a part to an open job (add_inventory_line: the line with snapshotted
 * price, cost and rate, its job_consumption movement, and a unit held for
 * the job, D25). The line id is the idempotency key: a replay returns the
 * same line and movement. A counted part may take the location below zero
 * (D23: the UI warns); the cost is never entered here (D24).
 */
export async function addPartToJob(
  supabase: ServerSupabase,
  input: PartInput,
): Promise<
  {
    lineId: string;
    onHandAfter: number | null;
    locationName: string | null;
    replayed: boolean;
    /** D267: consigned stock received on use because BICII held too little. */
    receivedQuantity: number;
  } & LinePlacement
> {
  let lineId = input.lineId;
  let locationId: string | null = null;
  let onHandAfter: number | null = null;
  let replayed = false;
  let receivedQuantity = 0;
  let placement: LinePlacement = { followUp: null, recompleted: false };
  try {
    let late = input.afterComplete === true;
    if (!late) {
      try {
        if (input.unitId) {
          const r = unwrap(
            await supabase.rpc("add_inventory_line", {
              line_id: input.lineId,
              work_order_id: input.workOrderId,
              product_id: input.productId,
              quantity: input.quantity,
              location_id: input.locationId ?? undefined,
              inventory_unit_id: input.unitId,
              unit_sale_price: input.unitSalePrice ?? undefined,
            }),
          );
          lineId = r?.line_id ?? lineId;
          locationId = r?.location_id ?? null;
          onHandAfter = r?.on_hand_after ?? null;
          replayed = r?.replayed === true;
        } else {
          // D267: a counted part; consigned stock BICII holds too little of is
          // received from its consignor on use, so the mechanic is never stopped.
          const r = unwrap(
            await supabase.rpc("add_part_to_job", {
              line_id: input.lineId,
              work_order_id: input.workOrderId,
              product_id: input.productId,
              quantity: input.quantity,
              location_id: input.locationId ?? undefined,
              unit_sale_price: input.unitSalePrice ?? undefined,
            }),
          );
          lineId = r?.line_id ?? lineId;
          locationId = r?.location_id ?? input.locationId;
          replayed = r?.replayed === true;
          receivedQuantity = r?.received_quantity ?? 0;
        }
      } catch (err) {
        // D269: completed after the sheet opened: placed as after completion.
        if (!completedMeanwhile(err)) throw err;
        late = true;
      }
    }
    if (late) {
      // D269: the job is completed: added and completed again the same day,
      // otherwise on a follow-up job (counted parts still receive on use).
      const r = unwrap(
        await supabase.rpc("add_part_after_complete", {
          line_id: input.lineId,
          work_order_id: input.workOrderId,
          product_id: input.productId,
          quantity: input.quantity,
          location_id: input.locationId ?? undefined,
          inventory_unit_id: input.unitId ?? undefined,
          unit_sale_price: input.unitSalePrice ?? undefined,
        }),
      );
      lineId = r?.line_id ?? lineId;
      locationId = r?.location_id ?? input.locationId;
      replayed = r?.replayed === true;
      receivedQuantity = r?.received_quantity ?? 0;
      placement = placementOf(r);
    }
  } catch (err) {
    rethrowFields(err, PART_FIELDS);
  }
  let locationName: string | null = null;
  if (locationId) {
    const [loc, level] = await Promise.all([
      supabase.from("locations").select("name").eq("id", locationId).maybeSingle(),
      input.unitId
        ? null
        : supabase
            .schema("reporting")
            .from("stock_levels")
            .select("on_hand")
            .eq("product_id", input.productId)
            .eq("location_id", locationId)
            .maybeSingle(),
    ]);
    locationName = unwrap(loc)?.name ?? null;
    if (level) onHandAfter = unwrap(level)?.on_hand ?? 0;
  }
  return { lineId, onHandAfter, locationName, replayed, receivedQuantity, ...placement };
}

const ONE_OFF_FIELDS: Record<string, string> = {
  one_off_name_required: "name",
  quantity_invalid: "quantity",
  one_off_cost_required: "unitCost",
  one_off_consignor_required: "consignorId",
  location_inactive: "locationId",
  location_required: "locationId",
};

/**
 * D264: a one-off part created, taken into stock and put on the job in one
 * step (add_one_off_part): the shop's at its cost, or consigned from a
 * consignor at the amount owed each. Replay-safe by line id.
 */
export async function addOneOffPart(
  supabase: ServerSupabase,
  input: {
    lineId: string;
    workOrderId: string;
    name: string;
    quantity: number;
    unitSalePrice: Money;
    consigned: boolean;
    consignorId: string | null;
    agreedAmountOwed: Money | null;
    unitCost: Money | null;
    locationId: string | null;
    buildExtra: boolean;
  },
): Promise<{ lineId: string; productShortId: string | null; replayed: boolean }> {
  let result;
  try {
    result = unwrap(
      await supabase.rpc("add_one_off_part", {
        line_id: input.lineId,
        work_order_id: input.workOrderId,
        name: input.name,
        quantity: input.quantity,
        unit_sale_price: input.unitSalePrice,
        consigned: input.consigned,
        consignor_id: input.consigned ? (input.consignorId ?? undefined) : undefined,
        agreed_amount_owed: input.consigned ? (input.agreedAmountOwed ?? undefined) : undefined,
        unit_direct_cost: input.consigned ? undefined : (input.unitCost ?? undefined),
        location_id: input.locationId ?? undefined,
        build_extra: input.buildExtra,
      }),
    );
  } catch (err) {
    rethrowFields(err, ONE_OFF_FIELDS);
  }
  return {
    lineId: result?.line_id ?? input.lineId,
    productShortId: result?.product_short_id ?? null,
    replayed: result?.replayed === true,
  };
}

/** A product's name and P- number (the movements list's filter chip), or null. */
export async function productLabel(
  supabase: ServerSupabase,
  id: string,
): Promise<{ id: string; shortId: string; name: string } | null> {
  const row = unwrap(
    await supabase.from("products").select("id, short_id, name").eq("id", id).maybeSingle(),
  );
  return row ? { id: row.id, shortId: row.short_id, name: row.name } : null;
}

// ---------------------------------------------------------------------------
// Frame grades (D260)
// ---------------------------------------------------------------------------

export type FrameGrade = { grade: string; suggestedPrice: Money; currency: string };

export type FrameGradeRow = { grade: string; suggested_price: number; currency: string };

export const toFrameGrade = (r: FrameGradeRow): FrameGrade => ({
  grade: r.grade,
  suggestedPrice: toMoneyString(r.suggested_price),
  currency: r.currency,
});

/** The frame grades, C to S++, with their suggested prices. */
export async function listFrameGrades(supabase: ServerSupabase): Promise<FrameGrade[]> {
  const rows = unwrap(
    await supabase
      .from("frame_grades")
      .select("grade, suggested_price, currency")
      .order("sort_order"),
  ) as FrameGradeRow[] | null;
  return (rows ?? []).map(toFrameGrade);
}
