/**
 * Global staff search results (SPEC §20; RPC staff_search, DATA-MODEL §16).
 * Pure: the grouping and links are shared by the /search page and tests.
 */
import { hrefForRecord, isShortId, typedShortId } from "@/lib/ids";

/**
 * Kinds staff_search knows: customers and bikes (Phase 1), jobs (Phase 3),
 * products and unique units (Phase 4), consignors, consignment items and
 * sales (Phase 6), suppliers and purchase orders (Phase 7). Later phases add
 * theirs here and in the RPC; the order is the tie-break order of the
 * /search groups. src/lib/domain/search.ts asks the database for every
 * entry, so each must be a kind staff_search knows
 * (tests/db/staff-search.test.ts checks it).
 */
export const SEARCH_KINDS = [
  "customer",
  "bike",
  "work_order",
  "product",
  "inventory_unit",
  // Consignment and sales (Phase 6)
  "consignor",
  "consignment_item",
  "sale",
  // Purchasing (Phase 7)
  "supplier",
  "purchase_order",
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export function isSearchKind(value: unknown): value is SearchKind {
  return typeof value === "string" && (SEARCH_KINDS as readonly string[]).includes(value);
}

export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string | null;
  shortId: string | null;
  /** 1.0 = exact short ID or serial number; fuzzy matches rank lower. */
  rank: number;
};

export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  customer: "Customers",
  bike: "Bikes",
  work_order: "Jobs",
  product: "Products",
  inventory_unit: "Units",
  // Consignment and sales (Phase 6)
  consignor: "Consignors",
  consignment_item: "Consignment items",
  sale: "Sales",
  // Purchasing (Phase 7)
  supplier: "Suppliers",
  purchase_order: "Purchase orders",
};

/**
 * Where a hit opens in the staff app: a customer's page, or for records
 * with a short ID the same page the /q resolver opens (hrefForRecord).
 */
export function hrefForHit(hit: Pick<SearchHit, "kind" | "id">): string {
  if (hit.kind === "customer") return `/customers/${hit.id}`;
  if (hit.kind === "consignor") return `/consignment/consignors/${hit.id}`;
  // Purchasing (Phase 7): suppliers have no short ID.
  if (hit.kind === "supplier") return `/purchasing/suppliers/${hit.id}`;
  // Every other search kind has an Admin page (hrefForRecord is null only
  // for kinds staff_search does not return yet).
  return hrefForRecord(hit.kind, hit.id) ?? "/search";
}

/**
 * The header search's shortcut: a query that is a short ID, however it is
 * typed ("p-000123", "J28", "b 7"), opens the record through the /q resolver
 * instead of the results page. Null for anything else: only a job's number
 * may leave out the dash or space (S5, P5 and C60 are bikes), and a bare
 * number stays a search (28 is a tyre size). One not typed in full takes the
 * words along (`typed`): "C 60" may be a bike too, and where no record has
 * the number, the resolver offers to search for them.
 */
export function shortIdJump(q: string): string | null {
  const shortId = /^\s*(j|[a-z]+[\s-])/i.test(q) ? typedShortId(q) : null;
  if (!shortId) return null;
  return `/q/${shortId}${isShortId(q) ? "" : `?${new URLSearchParams({ typed: q.trim() })}`}`;
}

export type SearchGroup = { kind: SearchKind; label: string; hits: SearchHit[] };

/** What staff_search gives a job for part of its number; a job above it was found by name. */
const JOB_NUMBER_PART = 0.6;

/**
 * Hits grouped by kind, keeping the database's order inside each group.
 * Jobs come first when one was found by its exact number, or by its customer
 * or bike: those are still in the shop, and what a name or a phone number is
 * looked up for. Otherwise the group holding the best hit comes first (an
 * exact short ID or serial number puts Bikes above Customers, an exact
 * P- number or SKU puts Products first); ties keep SEARCH_KINDS order.
 */
export function groupHits(hits: readonly SearchHit[]): SearchGroup[] {
  const groups = SEARCH_KINDS.map((kind) => ({
    kind,
    label: SEARCH_KIND_LABELS[kind],
    hits: hits.filter((h) => h.kind === kind),
  })).filter((g) => g.hits.length > 0);
  const best = (g: SearchGroup) => {
    const rank = Math.max(...g.hits.map((h) => h.rank));
    return g.kind === "work_order" && rank > JOB_NUMBER_PART ? Infinity : rank;
  };
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => best(b.g) - best(a.g) || a.i - b.i)
    .map(({ g }) => g);
}
