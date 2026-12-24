// @vitest-environment node
/**
 * The Inventory list (src/lib/domain/inventory.ts): which requests it makes
 * and what a row knows. The figures are the database's
 * (tests/db/inventory-ledger.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { listProducts } from "@/lib/domain/inventory";

import { fakeDatabase } from "./fake-database";

const PADS = {
  id: "p1",
  short_id: "P-000001",
  name: "Road disc brake pads",
  sku: "SHI-L05A-RF",
  brand: "Shimano",
  tracking_type: "quantity",
  ownership_type: "shop_owned",
  publication_status: "public",
  currency: "SGD",
  reorder_point: 10,
  active: true,
  archived_at: null,
  units: [],
};

describe("listProducts", () => {
  it("reads counts, places and prices together, for every row at once", async () => {
    const db = fakeDatabase(({ name }) => ({
      data: {
        products: [PADS, { ...PADS, id: "p2", short_id: "P-000002" }],
        product_stock: [
          { product_id: "p1", on_hand: 54, available_units: 0, negative_locations: 0 },
        ],
        stock_levels: [
          { product_id: "p1", location_id: "floor", on_hand: 34 },
          { product_id: "p1", location_id: "store", on_hand: 20 },
        ],
        selling_prices: [{ product_id: "p1", inventory_unit_id: null, selling_price: 28 }],
      }[name],
    }));
    const { items } = await listProducts(db.client, { q: "" });
    expect(items).toMatchObject([
      { id: "p1", onHand: 54, salePrices: ["28.00"] },
      { id: "p2", onHand: 0, salePrices: [] },
    ]);
    expect(items.map((p) => [...p.onHandAt])).toEqual([
      [
        ["floor", 34],
        ["store", 20],
      ],
      [],
    ]);
    expect(db.names()).toEqual(["products", "product_stock", "stock_levels", "selling_prices"]);
    expect(JSON.stringify(db.asked)).not.toMatch(/cost/);
  });

  it("gives a unique product the prices of its units, those available first of all", async () => {
    const unique = (id: string, ...units: string[]) => ({
      ...PADS,
      id,
      units: units.map((status, i) => ({ id: `${id}-${i}`, status })),
    });
    const prices = (product_id: string, own: number | null, ...units: number[]) => [
      { product_id, inventory_unit_id: null, selling_price: own },
      ...units.map((selling_price, i) => ({
        product_id,
        inventory_unit_id: `${product_id}-${i}`,
        selling_price,
      })),
    ];
    const db = fakeDatabase(({ name }) => ({
      data: {
        products: [
          unique("bike", "sold", "available"),
          unique("wheels", "available", "available"),
          unique("frame", "sold"),
        ],
        selling_prices: [
          ...prices("bike", null, 850, 900),
          ...prices("wheels", 300, 300, 250),
          ...prices("frame", null, 1200),
        ],
      }[name],
    }));
    const { items } = await listProducts(db.client, { q: "" });
    expect(items.map((p) => p.salePrices)).toEqual([["900.00"], ["300.00", "250.00"], ["1200.00"]]);
  });
});
