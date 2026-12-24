/** The stock check's tables: what is wrong is part of the name's cell, which an iPad always shows. */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  StockReconciliationList,
  UnitReconciliationList,
} from "@/components/domain/reports/reconciliation-sections";
import type { StockReconciliationRow, UnitReconciliationRow } from "@/lib/reconciliation";

const PRODUCT: StockReconciliationRow = {
  productId: "11111111-2222-4333-8444-000000000001",
  productShortId: "P-000007",
  productName: "Butyl inner tube",
  trackingType: "quantity",
  locationId: "11111111-2222-4333-8444-000000000002",
  locationName: "Shop floor",
  ledgerOnHand: -2,
  unitsInStock: null,
  issue: "negative_on_hand",
  href: "/inventory/11111111-2222-4333-8444-000000000001",
};

const UNIT: UnitReconciliationRow = {
  unitId: "11111111-2222-4333-8444-000000000003",
  unitShortId: "B-000012",
  productId: PRODUCT.productId,
  productName: "Demo gravel bike",
  status: "available",
  locationId: PRODUCT.locationId,
  locationName: "Shop floor",
  ledgerOnHand: 0,
  ledgerLocationId: null,
  ledgerLocationName: null,
  expectedOnHand: 1,
  disposition: "sold_by_sale",
  dispositionRef: "S-000004",
  issue: "sale_without_sold_status",
  issueDetail: "Status available, sold by S-000004.",
  lastMovementAt: "2026-10-16T02:00:00+00:00",
  href: "/units/11111111-2222-4333-8444-000000000003",
  productHref: PRODUCT.href,
};

const body = (name: string) =>
  within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((c) => c.textContent);

describe("the stock check's tables", () => {
  it("a product's problem and its fix stand under the name", () => {
    render(
      <StockReconciliationList
        rows={[PRODUCT, { ...PRODUCT, locationId: "2", ledgerOnHand: 3, issue: null }]}
        canAdjust
        caption="Products"
        empty="None"
      />,
    );
    const [wrong, right] = body("Products");
    const name = within(wrong).getByRole("rowheader");
    expect(name).toHaveTextContent("The ledger shows fewer than zero on hand.");
    expect(
      within(name).getByRole("link", { name: "Fix with a stock adjustment: Butyl inner tube" }),
    ).toHaveAttribute("href", PRODUCT.href);
    expect(cells(wrong)).toEqual(["Shop floor", "−2", "—"]);
    expect(within(right).getByRole("rowheader")).toHaveTextContent(/Reconciles$/);
  });

  it("an item's place stands under its status, and what the ledger knows is one cell", () => {
    render(<UnitReconciliationList rows={[UNIT]} canAdjust={false} caption="Items" empty="None" />);
    const [row] = body("Items");
    const name = within(row).getByRole("rowheader");
    expect(name).toHaveTextContent(
      "The ledger says this item was sold, but it is not marked as sold.",
    );
    expect(name).toHaveTextContent("Status available, sold by S-000004.");
    // Only who may adjust stock is offered the fix.
    expect(within(name).getAllByRole("link")).toHaveLength(1);
    expect(cells(row)).toEqual([
      "AvailableShop floor",
      "Sold · S-000004NowhereLast moved 16 Oct 2026",
      "0 / expected 1",
    ]);
  });
});
