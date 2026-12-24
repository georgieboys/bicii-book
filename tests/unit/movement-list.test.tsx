/**
 * What a movement names (MovementList over listMovements): the sale it was
 * sold in, the order it was delivered for, and nothing in their place while
 * the database does not say yet (before 20261224001800_movement_sources).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MovementList } from "@/components/domain/movement-list";
import { listMovements } from "@/lib/domain/inventory";

import { fakeDatabase } from "./fake-database";

const row = (id: number, movement_type: string, more: object = {}) => ({
  id,
  created_at: "2026-12-24T02:00:00Z",
  movement_type,
  quantity_delta: movement_type === "retail_sale" ? -1 : 1,
  reason: null,
  created_by: null,
  currency: "SGD",
  reversal_of_id: null,
  reversed_by_id: null,
  unit_cost: null,
  product: { id: "p1", short_id: "P-000003", name: "Road inner tube" },
  unit: null,
  location: { id: "l1", name: "Shop floor" },
  job: null,
  ...more,
});

async function show(rows: object[], props: { showProduct?: boolean } = {}) {
  const db = fakeDatabase(({ name }) => ({ data: name === "stock_movements" ? rows : [] }));
  const page = await listMovements(db.client, {}, { viewCosts: Promise.resolve(false) });
  render(<MovementList movements={page.items} {...props} />);
  return screen.getAllByRole("listitem").map((item) =>
    within(item)
      .queryAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  );
}

describe("MovementList", () => {
  it("links the sale of what was sold or came back, and the order of a delivery", async () => {
    const sale = { id: "s1", sale_number: "S-000006" };
    const rows = [
      row(3, "return", { sale, purchase_order: null }),
      row(2, "retail_sale", { sale, purchase_order: null }),
      row(1, "purchase_received", {
        sale: null,
        purchase_order: { id: "o1", po_number: "PO-000007" },
      }),
    ];
    const product = ["Road inner tube", "/products/p1"];
    expect(await show(rows)).toEqual([
      [product, ["S-000006", "/sales/s1"]],
      [product, ["S-000006", "/sales/s1"]],
      [product, ["PO-000007", "/purchasing/orders/o1"]],
    ]);
  });

  it("shows the rest as before when the database names neither yet", async () => {
    expect(await show([row(2, "retail_sale")], { showProduct: false })).toEqual([[]]);
    expect(screen.getByRole("listitem", { name: "Sold in shop −1" })).toHaveTextContent("#2");
    expect(screen.queryByText("Road inner tube")).toBeNull();
  });
});
