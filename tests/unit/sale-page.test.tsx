/**
 * One sale's page (src/app/(staff)/sales/[id]/page.tsx): what stands on the
 * screen for whom. The page is called as the async function it is and its
 * result rendered (the data sources mocked).
 */
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SaleDetail, SaleLine } from "@/lib/domain/sales";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
const staff = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  requireStaff: vi.fn(),
  requireStaffWith: async (reading: Promise<unknown>) => [staff(), await reading],
}));
const getSale = vi.fn();
vi.mock("@/lib/domain/sales", () => ({ getSale: () => getSale() }));
vi.mock("@/lib/domain/inventory", () => ({
  listLocations: async () => ({
    locations: [
      { id: "shop", name: "Shop floor", active: true },
      { id: "store", name: "Workshop store", active: true },
      { id: "old", name: "Old shop", active: false },
    ],
  }),
}));
vi.mock("@/app/(staff)/sales/actions", () => ({}));
vi.mock("@/app/(staff)/customers/actions", () => ({}));

import SalePage from "@/app/(staff)/sales/[id]/page";
import { ToastProvider } from "@/components/ui/toast";
import { effectivePermissions, type PermissionKey, type StaffRole } from "@/lib/auth/permissions";

const LUBE: SaleLine = {
  id: "line-lube",
  lineNumber: 1,
  description: "Dry chain lube 120ml",
  quantity: 2,
  unitPrice: "16.00",
  total: "32.00",
  restocked: null,
  product: { id: "lube", shortId: "P-000006" },
  unit: null,
  bike: null,
  consignment: null,
  unitCost: "7.00",
  costTotal: "14.00",
  yieldTotal: "18.00",
  rate: "0.3",
  cultCommons: "5.40",
  payout: null,
};
const FRAME: SaleLine = {
  id: "line-frame",
  lineNumber: 2,
  description: "Colnago Master",
  quantity: 1,
  unitPrice: "1000.00",
  total: "1000.00",
  restocked: null,
  product: { id: "frame", shortId: "P-000020" },
  unit: {
    id: "unit",
    shortId: "U-000020",
    status: "sold",
    ownership: "consignment",
    soldOnLineId: "line-frame",
    locationId: "shop",
  },
  bike: null,
  consignment: {
    itemId: "item",
    shortId: "C-000004",
    consignorId: "consignor",
    consignorName: "Kelvin Ng",
  },
  unitCost: "500.00",
  costTotal: "500.00",
  yieldTotal: "500.00",
  rate: "0.3",
  cultCommons: "150.00",
  payout: "500.00",
};
const SALE: SaleDetail = {
  id: "5a1e0000-0000-4000-8000-000000000012",
  saleNumber: "S-000012",
  source: "retail",
  status: "recorded",
  recognizedAt: "2026-12-24T06:00:00Z",
  createdAt: "2026-12-24T06:00:00Z",
  currency: "SGD",
  notes: null,
  customer: null,
  shopifyCustomer: null,
  recordedByName: "Marcus",
  lines: [LUBE, FRAME],
  refunds: [],
  total: "1032.00",
  refundedTotal: "0.00",
  shopifyFees: null,
};
/** The same line as the database gives it without view_costs (D48). */
const withoutCosts = (line: SaleLine): SaleLine => ({
  ...line,
  unitCost: null,
  costTotal: null,
  yieldTotal: null,
  rate: null,
  cultCommons: null,
});

async function open(sale: SaleDetail, role: StaffRole, granted: PermissionKey[] = []) {
  staff.mockReturnValue({
    role,
    active: true,
    permissions: effectivePermissions(role, true, granted),
  });
  getSale.mockResolvedValue(sale);
  render(
    <ToastProvider>
      {await SalePage({ params: Promise.resolve({ id: sale.id }) } as never)}
    </ToastProvider>,
  );
}
const lines = () => within(screen.getByRole("list", { name: "Sale lines" }));
const fold = (label: string) => screen.getByText(label).closest("details")!;

afterEach(() => window.localStorage.clear());

it("starts the next customer's sale, for everyone", async () => {
  await open(SALE, "mechanic");
  expect(screen.getByRole("button", { name: "New sale" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Record refund" })).toBeNull();
});

describe("costs on a sale the customer may still be looking at", () => {
  it("stand in one closed fold under the total, each item's too", async () => {
    await open(SALE, "manager");
    const costs = fold("Cost and yield");
    expect(costs.open).toBe(false);
    expect(within(costs).getByLabelText("Sale economics")).toHaveTextContent(
      "Sale$1,032.00Direct cost (incl. consignor payout)$514.00Yield$518.00Cult Commons (30% of positive yield)$155.40BICII after Cult Commons$362.60",
    );
    const [lube, frame] = within(costs).getAllByRole("listitem", { hidden: true });
    expect(lube).toHaveTextContent("Cost $14.00 · Yield $18.00 · Cult Commons $5.40");
    expect(frame).toHaveTextContent("Consigned by Kelvin Ng · owed $500.00, paid separately");
    // Nothing of it outside the fold.
    costs.remove();
    expect(document.body).not.toHaveTextContent(/yield|cult commons|cost|owed/i);
  });

  it("a single item's figures are not said twice", async () => {
    await open({ ...SALE, lines: [LUBE], total: "32.00" }, "manager");
    expect(within(fold("Cost and yield")).queryByRole("listitem", { hidden: true })).toBeNull();
  });

  it("without View costs the fold holds only what a consignor is owed", async () => {
    const seen = { ...SALE, lines: SALE.lines.map(withoutCosts) };
    await open(seen, "mechanic", ["manage_consignments"]);
    const owed = fold("Owed to consignors");
    expect(owed.open).toBe(false);
    expect(within(owed).getAllByRole("listitem", { hidden: true })).toHaveLength(1);
    expect(owed).toHaveTextContent("Consigned by Kelvin Ng · owed $500.00, paid separately");
    expect(document.body).not.toHaveTextContent(/yield|cult commons|cost/i);
  });

  it("a mechanic without either has no fold", async () => {
    const seen = withoutCosts({ ...FRAME, payout: null });
    await open({ ...SALE, lines: [withoutCosts(LUBE), seen] }, "mechanic");
    expect(lines().getByText("Kelvin Ng")).toBeVisible();
    expect(document.querySelector("details")).toBeNull();
  });
});
