/**
 * The pages of a product and of a unit as a customer at the counter reads
 * them over a member's shoulder: the price and where it is under the name,
 * costs closed, Sell for the one unit there is. The pages are called as the
 * async functions they are and their result rendered (what they read is
 * mocked).
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  usePathname: () => "/products",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/actions", () => ({
  ActionError: class extends Error {},
  staffAction: () => vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
const staff = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStaffWith: async (reading: Promise<unknown>) => [staff(), await reading],
}));
vi.mock("@/lib/domain/labels", () => ({ resolvePrintPreset: async () => null }));
vi.mock("@/lib/integrations/shopify/client", () => ({
  shopifyConnection: () => ({ mode: "off" }),
}));
const getProductPage = vi.fn();
vi.mock("@/lib/domain/product-page", () => ({ getProductPage: () => getProductPage() }));
const getUnitPage = vi.fn();
vi.mock("@/lib/domain/unit-page", () => ({ getUnitPage: () => getUnitPage() }));
vi.mock("@/components/domain/capture-button", () => ({ CaptureButton: () => null }));
vi.mock("@/components/domain/record-sale-sheet", () => ({
  RecordSaleButton: ({ label, preset }: { label: string; preset: unknown }) => (
    <button data-preset={JSON.stringify(preset)}>{label}</button>
  ),
}));

const { ToastProvider } = await import("@/components/ui/toast");
const { default: ProductPage } = await import("@/app/(staff)/products/[id]/page");
const { default: UnitPage } = await import("@/app/(staff)/units/[id]/page");

const ID = "d0000000-0000-4000-8000-000000000001";
const FLOOR = { id: "floor", name: "Shop floor", active: true };
const STORE = { id: "store", name: "Workshop store", active: true };
const shared = {
  locations: { locations: [FLOOR, STORE], defaultLocationId: FLOOR.id },
  labels: { ok: false, reason: "qr_base_not_set", message: "Not yet.", recentJobs: [] },
  qr: null,
  consignment: null,
  sale: null,
};
const costs = {
  cost: "5.00",
  effectiveCost: "5.00",
  expectedYield: "7.00",
  expectedCultCommons: "2.10",
};

const at = (floor: number, store = 0) => [
  { locationId: FLOOR.id, name: FLOOR.name, active: true, onHand: floor },
  { locationId: STORE.id, name: STORE.name, active: true, onHand: store },
];
const product = {
  id: ID,
  shortId: "P-000006",
  name: "Inner tube",
  sku: "TUBE-28",
  brand: null,
  description: null,
  category: null,
  trackingType: "quantity",
  ownershipType: "shop_owned",
  publicationStatus: "draft",
  currency: "SGD",
  defaultSalePrice: "12.00",
  salePrice: "12.00",
  frameGrade: null,
  reorderPoint: null,
  active: true,
  archivedAt: null,
  updatedAt: "2026-12-24T01:00:00Z",
  stock: at(26),
  onHand: 26,
  availableUnits: 0,
  heldUnits: 0,
  negativeLocations: 0,
  low: false,
  units: [] as unknown[],
  movements: [],
  history: [],
  photos: [],
  publicPreview: null,
  requirements: { name: true, price: true, publicPhoto: false },
};
const unit = (n: number, status: string, salePrice: string | null) => ({
  id: `unit-${n}`,
  shortId: `U-00000${n}`,
  status,
  location: { id: FLOOR.id, name: FLOOR.name },
  serialNumber: null,
  salePrice,
  archived: false,
});
const unique = (...units: ReturnType<typeof unit>[]) => ({ trackingType: "unique", units });

async function show(page: (props: never) => Promise<ReactNode>, permissions: readonly string[]) {
  cleanup();
  staff.mockReturnValue({ role: "mechanic", active: true, permissions });
  const props = { params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) };
  render(<ToastProvider>{await page(props as never)}</ToastProvider>);
  return screen.getByRole("heading", { level: 1 }).closest("header")!;
}

/** The product's page; answers its header. */
function productPage(over: object = {}, permissions: readonly string[] = []) {
  getProductPage.mockResolvedValue({
    ...shared,
    product: { ...product, ...over },
    online: { publishOnline: false, syncStatus: "not_synced", lastPushedAt: null },
    grouping: { membership: null, onShopify: false },
    purchasing: null,
    consignments: [],
    reserved: [],
    categories: [],
    frameGrades: [],
    groups: [],
    ccRate: null,
  });
  return show(ProductPage as never, permissions);
}

/** The unit's page; answers its header. */
function unitPage(over: object = {}, page: object = {}, permissions: readonly string[] = []) {
  getUnitPage.mockResolvedValue({
    ...shared,
    unit: {
      ...unit(1, "available", "6800.00"),
      ownershipType: "shop_owned",
      condition: null,
      internalNotes: null,
      ownSalePrice: null,
      soldAt: null,
      archivedAt: null,
      updatedAt: product.updatedAt,
      product: { ...product, shortId: "P-000013", name: "Colnago Master" },
      bike: null,
      job: null,
      movements: [],
      history: [],
      photos: [],
      publicPreview: null,
      ...over,
    },
    ...page,
  });
  return show(UnitPage as never, permissions);
}

const sellPreset = () => {
  const button = screen.queryByRole("button", { name: "Sell" });
  return button && JSON.parse(button.dataset.preset!);
};

describe("the page of a product", () => {
  it("starts with the price and where it is", async () => {
    expect(await productPage()).toHaveTextContent("Inner tube$12.00 26 at Shop floorTUBE-28");
    expect(await productPage({ stock: at(26, 4), onHand: 30 })).toHaveTextContent(
      "$12.00 26 at Shop floor, 4 at Workshop store",
    );
    expect(await productPage({ stock: at(0), onHand: 0 })).toHaveTextContent("$12.00 Out of stock");
    expect(await productPage({ stock: at(-2), onHand: -2, salePrice: null })).toHaveTextContent(
      "No price yet −2 (recount needed)",
    );
  });

  it("takes both from the units of a unique product that can be sold", async () => {
    const sold = unit(1, "sold", "700.00");
    expect(await productPage(unique(sold, unit(2, "available", "900.00")))).toHaveTextContent(
      "$900.00 1 available at Shop floor",
    );
    expect(
      await productPage(
        unique(sold, unit(2, "available", "1200.00"), unit(3, "available", "900.00")),
      ),
    ).toHaveTextContent("$900.00 to $1,200.00 2 available at Shop floor");
    expect(await productPage(unique(sold))).toHaveTextContent("$700.00 None available");
    expect(await productPage(unique())).toHaveTextContent("$12.00 None available");
  });

  it("sells a counted product, or the one unit there is; several are sold from their pages", async () => {
    await productPage();
    expect(sellPreset()).toEqual({ q: "P-000006", productId: ID });
    await productPage(unique(unit(1, "sold", "700.00"), unit(2, "available", "900.00")));
    expect(sellPreset()).toEqual({ q: "U-000002", unitId: "unit-2" });
    await productPage(unique(unit(1, "available", "900.00"), unit(2, "available", "900.00")));
    expect(sellPreset()).toBeNull();
    await productPage(unique(unit(1, "held_for_customer", "900.00")));
    expect(sellPreset()).toBeNull();
  });

  it("sells what the count misses to who may count it in, and consigned stock to anybody (D267)", async () => {
    const none = { stock: at(0), onHand: 0 };
    const preset = { q: "P-000006", productId: ID };
    await productPage(none);
    expect(sellPreset()).toBeNull();
    await productPage(none, ["adjust_stock"]);
    expect(sellPreset()).toEqual(preset);
    await productPage({ ...none, ownershipType: "consignment" });
    expect(sellPreset()).toEqual(preset);
    await productPage({ ...none, active: false }, ["adjust_stock"]);
    expect(sellPreset()).toBeNull();
  });

  it("draws its cards in their order, a unique product's units first and those to sell on top", async () => {
    await productPage(unique(unit(1, "sold", "700.00"), unit(2, "available", "900.00")));
    const cards = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(cards.slice(0, 7)).toEqual([
      "Units",
      "Stock",
      "Prices",
      "Photos",
      "Publication",
      "Online (Shopify)",
      "Labels",
    ]);
    const rows = within(screen.getByRole("list", { name: "Units" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "U-000002AvailableShop floor$900.00",
      "U-000001SoldShop floor$700.00",
    ]);
  });

  it("keeps what it cost closed, and says openly that a cost is missing", async () => {
    await productPage(costs, ["view_costs"]);
    expect(screen.getByText("Cost and yield")).toBeVisible();
    for (const figure of ["$5.00", "$7.00", "$2.10"]) {
      expect(screen.getByText(figure)).not.toBeVisible();
    }
    expect(screen.queryByText(/No cost yet/)).toBeNull();
    await productPage({ ...costs, cost: null, effectiveCost: null }, ["view_costs"]);
    expect(screen.getByText(/No cost yet/)).toBeVisible();
    await productPage();
    expect(screen.queryByText(/Cost and yield|No cost yet/)).toBeNull();
  });
});

describe("the page of a unit", () => {
  it("starts with the price and where it is, until it has left the shop", async () => {
    expect(await unitPage()).toHaveTextContent("$6,800.00 At Shop floor");
    expect(await unitPage({ status: "held_for_customer", salePrice: null })).toHaveTextContent(
      "No price yet At Shop floor",
    );
    for (const status of ["sold", "written_off", "returned_to_consignor"]) {
      expect(await unitPage({ status })).not.toHaveTextContent(/\$|Shop floor/);
    }
  });

  it("keeps what it cost and what the consignor is owed closed", async () => {
    const consignment = {
      itemId: "item",
      shortId: "C-000001",
      consignor: { id: "consignor", name: "Daniel Ong" },
      agreedAmountOwed: "2400.00",
      currency: "SGD",
    };
    await unitPage({ ...costs, ownershipType: "consignment" }, { consignment }, ["view_costs"]);
    expect(screen.getByText("Daniel Ong")).toBeVisible();
    expect(screen.getByText("$7.00")).not.toBeVisible();
    expect(screen.getByText("What we pay the consignor")).toBeVisible();
    expect(screen.getByText("$2,400.00")).not.toBeVisible();
    await unitPage({ ownershipType: "consignment" }, { consignment });
    expect(screen.queryByText(/What we pay|2,400/)).toBeNull();
  });
});
