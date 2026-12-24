// @vitest-environment node
/**
 * A sale's goods (src/lib/domain/sales.ts): what the sale sheet can offer,
 * and what it names when that is nothing; what counting an item in for a
 * sale adds; what the page learns of what was put back, from the reads it
 * already makes, and what putting a line back sends. That a line goes back
 * once is the database's rule (tests/db/sales.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { STALE_EDIT_CODE } from "@/lib/domain/errors";
import { countIn, getSale, putBackLine, searchSaleable } from "@/lib/domain/sales";

import { fakeDatabase, type Answer } from "./fake-database";

const LINE = "5a1e0000-0000-4000-8000-0000000000a1";

describe("searchSaleable", () => {
  const inStock = (over: object = {}) => ({
    kind: "product",
    product_id: "tube",
    product_short_id: "P-000010",
    inventory_unit_id: null,
    unit_short_id: null,
    title: "Inner tube",
    subtitle: "",
    location_id: "shop",
    location_name: "Shop floor",
    on_hand: 20,
    unit_price: 8,
    ownership_type: "shop_owned",
    consignment_item_id: null,
    unit_cost: null,
    ...over,
  });
  const part = (id: string, shop: number, store: number, over: object = {}) => ({
    kind: "product",
    product_id: id,
    inventory_unit_id: null,
    short_id: "P-000041",
    title: id,
    unit_price: 30,
    currency: "SGD",
    on_hand: shop + store,
    locations: [
      { id: "store", name: "Store room", on_hand: store },
      { id: "shop", name: "Shop floor", on_hand: shop },
    ],
    default_location_id: "shop",
    ownership_type: "shop_owned",
    consignment_item_id: null,
    unit_cost: null,
    ...over,
  });
  const shop = (stock: object[], parts: object[] = []) =>
    fakeDatabase(({ name }): Answer => ({ data: name === "saleable_stock" ? stock : parts }));
  const mechanic = { viewCosts: false, mayCountIn: false };
  const manager = { viewCosts: false, mayCountIn: true };

  it("with something in stock asks once, and only the shop's counted stock can be counted in", async () => {
    const db = shop([
      inStock(),
      inStock({ kind: "unit", inventory_unit_id: "bike", unit_short_id: "U-000020" }),
      inStock({ ownership_type: "consignment", consignment_item_id: "item" }),
    ]);
    const { rows, atZero } = await searchSaleable(db.client, "tube", manager);
    expect(rows.map((r) => r.mayCountIn)).toEqual([true, false, false]);
    expect(atZero).toEqual([]);
    const { rows: hers } = await searchSaleable(db.client, "tube", mechanic);
    expect(hers.some((r) => r.mayCountIn)).toBe(false);
    expect(db.names()).toEqual(["saleable_stock", "saleable_stock"]);
  });

  it("with nothing in stock names the shop's own counted items that have none anywhere", async () => {
    const db = shop(
      [],
      [
        part("Lock-on grips", 0, 0),
        part("Used on jobs", -2, 0),
        part("In the store room", 0, 3),
        part("A bike", 0, 0, { kind: "unit", inventory_unit_id: "bike" }),
        part("Consigned", 0, 0, { ownership_type: "consignment", consignment_item_id: "item" }),
        part("Consigned, all sold", 0, 0, { ownership_type: "consignment" }),
        part("No place at all", 0, 0, { locations: [], default_location_id: null }),
      ],
    );
    const { rows, atZero } = await searchSaleable(db.client, "grips", manager);
    expect(rows).toEqual([]);
    expect(atZero.map((r) => [r.title, r.onHand])).toEqual([
      ["Lock-on grips", 0],
      ["Used on jobs", -2],
    ]);
    expect(atZero[0]).toMatchObject({
      key: "product:Lock-on grips:shop:shop",
      locationName: "Shop floor",
      unitPrice: "30.00",
      mayCountIn: true,
    });
    expect(atZero[0]).not.toHaveProperty("cost");
    const { atZero: hers } = await searchSaleable(db.client, "grips", mechanic);
    expect(hers.map((r) => r.mayCountIn)).toEqual([false, false]);
  });

  it("counted in, the item is found under the key its line already has", async () => {
    const none = await searchSaleable(shop([], [part("tube", 0, 0)]).client, "tube", manager);
    const some = await searchSaleable(shop([inStock({ on_hand: 1 })]).client, "tube", manager);
    expect(some.rows[0].key).toBe(none.atZero[0].key);
  });
});

describe("countIn", () => {
  const input = { requestId: LINE, productId: "grips", locationId: "shop", quantity: 3 };
  const recorded = (onHand: number | null) =>
    fakeDatabase(({ name }) =>
      name === "adjust_stock"
        ? { data: [{ movement_id: 7, on_hand: 3 }] }
        : { data: onHand === null ? null : { on_hand: onHand } },
    );

  it.each([
    [null, 3],
    [1, 2],
    [-2, 5],
  ])("with %s recorded adds %i, with a reason", async (onHand, delta) => {
    const db = recorded(onHand);
    await expect(countIn(db.client, input)).resolves.toEqual({ onHand: 3 });
    expect(db.asked.at(-1)?.calls).toEqual([
      [
        "rpc",
        {
          request_id: LINE,
          product_id: "grips",
          location_id: "shop",
          quantity_delta: delta,
          movement_type: "stock_adjustment",
          reason: "Counted in for a sale",
          unit_cost: undefined,
        },
      ],
    ]);
  });

  it("adds nothing when enough is recorded by now", async () => {
    const db = recorded(4);
    await expect(countIn(db.client, input)).resolves.toEqual({ onHand: 4 });
    expect(db.names()).toEqual(["stock_levels"]);
  });
});

describe("getSale", () => {
  const row = (id: string, unit: string | null) => ({
    id,
    line_number: 1,
    description_snapshot: "Dry chain lube",
    quantity: 2,
    unit_sale_price_snapshot: 16,
    sale_total: 32,
    product_id: "lube",
    product_short_id: "P-000006",
    inventory_unit_id: unit,
    unit_short_id: unit && "U-000020",
    cult_commons_rate_snapshot: null,
  });
  const moved = (request_id: string, quantity_delta: number) => ({
    request_id,
    quantity_delta,
    created_by: "kavya",
    created_at: "2026-12-24T14:31:00Z",
  });

  it("says where each line was sold from and what of it was put back, without another request", async () => {
    const db = fakeDatabase(({ name }): Answer => {
      if (name === "sale_lines_detail") return { data: [row(LINE, null), row("bike", "unit")] };
      if (name === "staff_directory") return { data: [{ id: "kavya", display_name: "Kavya" }] };
      return {
        data: {
          source: "retail",
          currency: "SGD",
          customer: null,
          refunds: [],
          lines: [
            // The product came back from another sale too: that is not this line's.
            {
              id: LINE,
              unit: null,
              sold: [{ location_id: "store" }],
              product: { back: [moved("another line", 5), moved(LINE, 1)] },
            },
            {
              id: "bike",
              unit: { id: "unit", location_id: "shop" },
              sold: [{ location_id: "store" }, { location_id: "shop" }],
              product: { back: [] },
            },
          ],
        },
      };
    });
    const sale = await getSale(db.client, "sale");
    expect(sale?.lines).toMatchObject([
      {
        soldFrom: "store",
        putBack: { quantity: 1, at: "2026-12-24T14:31:00Z", byName: "Kavya" },
        unit: null,
      },
      { soldFrom: null, putBack: null, unit: { id: "unit", locationId: "shop" } },
    ]);
    expect(db.names().sort()).toEqual(["sale_lines_detail", "sales", "staff_directory"]);
    expect(db.asked.find((a) => a.name === "sales")?.calls).toContainEqual([
      "like",
      "lines.product.back.reason",
      "Back from S-%",
    ]);
  });
});

describe("putBackLine", () => {
  const sold = {
    product_id: "lube",
    quantity: 2,
    inventory_unit_id: null,
    consignment_item_id: null,
    sale: { sale_number: "S-000012" },
    sold: [{ location_id: "store" }],
  };
  const input = { saleLineId: LINE, quantity: 1, locationId: null, reason: "Wrong item" };
  const put = (line: object | null, answer: Answer = { data: [{ movement_id: 7, on_hand: 9 }] }) =>
    fakeDatabase(({ name }) => (name === "adjust_stock" ? answer : { data: line }));

  it("adds the stock where it was sold from, under the line's own id, and says which sale", async () => {
    const db = put(sold);
    await putBackLine(db.client, input);
    expect(db.asked.at(-1)?.calls).toEqual([
      [
        "rpc",
        {
          request_id: LINE,
          product_id: "lube",
          location_id: "store",
          quantity_delta: 1,
          movement_type: "stock_adjustment",
          reason: "Back from S-000012: Wrong item",
          unit_cost: undefined,
        },
      ],
    ]);
  });

  it("a reason of full length still fits with the sale's number before it", async () => {
    const db = put(sold);
    await putBackLine(db.client, { ...input, locationId: "shop", reason: "x".repeat(500) });
    const [[, sent]] = db.asked.at(-1)!.calls as [
      [string, { reason: string; location_id: string }],
    ];
    expect(sent.location_id).toBe("shop");
    expect(sent.reason).toHaveLength(500);
  });

  it.each([
    ["a single item", { ...sold, inventory_unit_id: "unit" }, "This item can't be put back"],
    ["consigned stock", { ...sold, consignment_item_id: "item" }, "This item can't be put back"],
    ["a line that is gone", null, "This item can't be put back"],
    ["more than was sold", { ...sold, quantity: 0 }, "Put back between"],
  ])("refuses %s before anything moves", async (_, line, message) => {
    const db = put(line);
    await expect(putBackLine(db.client, input)).rejects.toThrow(message);
    expect(db.names()).toEqual(["sale_lines"]);
  });

  it("a line that went back differently is said, and the page is read again (STALE_EDIT_CODE)", async () => {
    const db = put(sold, { error: { code: "P0001", message: "request_conflict" } });
    await expect(putBackLine(db.client, input)).rejects.toMatchObject({
      message: expect.stringContaining("This was put back already"),
      code: STALE_EDIT_CODE,
    });
  });

  it("any other refusal keeps its own words", async () => {
    const db = put(sold, { error: { code: "P0001", message: "location_inactive" } });
    await expect(putBackLine(db.client, input)).rejects.toThrow("That location is inactive.");
  });
});
