// @vitest-environment node
/**
 * A sale's goods (src/lib/domain/sales.ts): what the page learns of what
 * was put back, from the reads it already makes, and what putting a line
 * back sends. That a line goes back once is the database's rule
 * (tests/db/sales.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { STALE_EDIT_CODE } from "@/lib/domain/errors";
import { getSale, putBackLine } from "@/lib/domain/sales";

import { fakeDatabase, type Answer } from "./fake-database";

const LINE = "5a1e0000-0000-4000-8000-0000000000a1";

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
