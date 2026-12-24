// @vitest-environment node
/**
 * A count (adjustStock in src/lib/domain/inventory.ts): recorded as its
 * difference from what the sheet showed, so never once that is no longer
 * what is recorded. What the database does with a difference is
 * tests/db/inventory-ledger.test.ts.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { adjustStock, type AdjustmentInput } from "@/lib/domain/inventory";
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

/** `recorded` there now; adjust_stock answers with what is there after it. */
const shop = (recorded: number | null, after = 0) =>
  fakeDatabase(({ name }) =>
    name === "stock_levels"
      ? { data: recorded === null ? null : { on_hand: recorded } }
      : { data: [{ movement_id: 7, on_hand: after }] },
  );

describe("adjustStock", () => {
  it("records a count as the difference while the record still says what the sheet showed", async () => {
    const db = shop(26, 24);
    await expect(adjustStock(db.client, input(-2, 26))).resolves.toEqual({
      movementId: 7,
      onHand: 24,
    });
    expect(db.names()).toEqual(["stock_levels", "adjust_stock"]);
    expect(db.asked[1].calls[0]).toMatchObject(["rpc", { quantity_delta: -2 }]);
  });

  it("counts the first stock at a place that never had any", async () => {
    const db = shop(null, 6);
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
    expect(db.names()).toEqual(["stock_levels"]);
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
    const db = shop(25, 28);
    await expect(adjustStock(db.client, input(3))).resolves.toMatchObject({ onHand: 28 });
    expect(db.names()).toEqual(["adjust_stock"]);
  });
});
