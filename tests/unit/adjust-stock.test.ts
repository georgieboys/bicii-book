// @vitest-environment node
/**
 * A count (adjustStock in src/lib/domain/inventory.ts): recorded as its
 * difference from what the sheet showed, so never once that is no longer
 * what is recorded. And the first count of a new product, which stands even
 * if its count fails. What the database does with a difference, and with a
 * request that comes twice, is tests/db/inventory-ledger.test.ts.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { adjustStock, recordOpeningCount, type AdjustmentInput } from "@/lib/domain/inventory";
import { DomainError, isStaleEdit } from "@/lib/domain/errors";

import { fakeDatabase } from "./fake-database";

const input = (delta: number, recorded?: number): AdjustmentInput => ({
  requestId: "0f0e0d0c-0b0a-4908-8706-050403020100",
  productId: "9a000000-0000-4000-8000-000000000010",
  locationId: "1c000000-0000-4000-8000-000000000001",
  delta,
  type: "stock_adjustment",
  reason: "Stock count correction",
  unitCost: null,
  recorded,
});

/**
 * `recorded` there now; adjust_stock answers with what is there after it.
 * `saved`: the change with this request id is in the ledger already.
 */
const shop = (recorded: number | null, { after = 0, saved = false } = {}) =>
  fakeDatabase(({ name }) => {
    if (name === "stock_levels") return { data: recorded === null ? null : { on_hand: recorded } };
    if (name === "inventory_movements") return { data: saved ? { id: 7 } : null };
    return { data: [{ movement_id: 7, on_hand: after }] };
  });

describe("adjustStock", () => {
  it("records a count as the difference while the record still says what the sheet showed", async () => {
    const db = shop(26, { after: 24 });
    await expect(adjustStock(db.client, input(-2, 26))).resolves.toEqual({
      movementId: 7,
      onHand: 24,
    });
    expect(db.names()).toEqual(["stock_levels", "adjust_stock"]);
    expect(db.asked[1].calls[0]).toMatchObject(["rpc", { quantity_delta: -2 }]);
  });

  it("counts the first stock at a place that never had any", async () => {
    const db = shop(null, { after: 6 });
    await expect(adjustStock(db.client, input(6, 0))).resolves.toMatchObject({ onHand: 6 });
  });

  it("does not record a count when one was sold in the meantime", async () => {
    const db = shop(25);
    const refusal = await adjustStock(db.client, input(-2, 26)).catch((err: unknown) => err);
    expect(refusal).toBeInstanceOf(DomainError);
    expect((refusal as DomainError).message).toMatch(/it went from 26 to 25\./);
    expect((refusal as DomainError).fieldErrors).toHaveProperty("quantity");
    // The action refreshes the page on it, the sheet keeps the count.
    expect(isStaleEdit(refusal)).toBe(true);
    expect(db.names()).not.toContain("adjust_stock");
  });

  it("counts once when its answer was lost and one was sold before the second press", async () => {
    // 26 counted as 24 and saved, then one sold: not "it went from 26 to 23".
    const db = shop(23, { saved: true });
    await expect(adjustStock(db.client, input(-2, 26))).resolves.toEqual({
      movementId: 7,
      onHand: 23,
    });
    expect(db.names()).not.toContain("adjust_stock");
    // The same change, not another one sent from the same sheet.
    expect(db.asked[1].calls).toEqual(
      expect.arrayContaining([
        ["eq", "request_id", input(-2).requestId],
        ["eq", "location_id", input(-2).locationId],
        ["eq", "quantity_delta", -2],
      ]),
    );
  });

  it("changes nothing for a count the record agrees with", async () => {
    // Nothing to correct; and 24 saved before, by a colleague or with a lost answer.
    for (const [now, delta] of [
      [26, 0],
      [24, -2],
    ]) {
      const db = shop(now);
      await expect(adjustStock(db.client, input(delta, 26))).resolves.toEqual({
        movementId: null,
        onHand: now,
      });
      expect(db.names()).toEqual(["stock_levels"]);
    }
  });

  it("adds and removes whatever is recorded", async () => {
    const db = shop(25, { after: 28 });
    await expect(adjustStock(db.client, input(3))).resolves.toMatchObject({ onHand: 28 });
    expect(db.names()).toEqual(["adjust_stock"]);
  });
});

describe("recordOpeningCount", () => {
  const PRODUCT = "9a000000-0000-4000-8000-000000000010";
  const opening = {
    requestId: "0f0e0d0c-0b0a-4908-8706-050403020100",
    locationId: "1c000000-0000-4000-8000-000000000001",
    quantity: 6,
  };
  const logger = () => ({ warn: vi.fn(), error: vi.fn() });

  it("adds what is there by its own request id", async () => {
    const db = shop(null, { after: 6 });
    const log = logger();
    await expect(recordOpeningCount(db.client, PRODUCT, opening, log)).resolves.toBeNull();
    expect(db.asked.map((a) => a.calls[0])).toEqual([
      [
        "rpc",
        expect.objectContaining({
          request_id: opening.requestId,
          product_id: PRODUCT,
          location_id: opening.locationId,
          quantity_delta: 6,
          movement_type: "stock_adjustment",
          reason: "Opening stock count",
          unit_cost: undefined,
        }),
      ],
    ]);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("says why it was refused, and logs it, since the product was saved", async () => {
    const refused = fakeDatabase(() => ({
      error: { code: "P0001", message: "location_inactive" },
    }));
    const log = logger();
    await expect(recordOpeningCount(refused.client, PRODUCT, opening, log)).resolves.toMatch(
      /^That location is inactive\./,
    );
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "count_rejected", productId: PRODUCT }),
      expect.any(String),
    );

    const down = fakeDatabase(() => ({ error: { code: "XX000", message: "internal error" } }));
    await expect(recordOpeningCount(down.client, PRODUCT, opening, log)).resolves.toEqual(
      expect.any(String),
    );
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "count_failed", productId: PRODUCT, code: "XX000" }),
      expect.any(String),
    );
  });
});
