/**
 * One consigned item's page, /consignment/items/<id>. The buyer reads it
 * too, so what the consignor gets and what the shop keeps waits behind a
 * fold, with the amounts among the charges and in the history; once it is
 * sold, what is still owed stands in the open. The page is called as the
 * async function it is and its result rendered (its read and its buttons
 * mocked).
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/auth/session", () => ({
  requireStaff: vi.fn(),
  requireStaffWith: async (read: Promise<unknown>) => [
    { role: "manager", active: true, permissions: [] },
    await read,
  ],
}));
const getConsignmentItem = vi.fn();
vi.mock("@/lib/domain/consignment", () => ({ getConsignmentItem: () => getConsignmentItem() }));
vi.mock("@/components/domain/charge-sheet", () => ({
  AddChargeButton: () => null,
  VoidChargeControl: () => null,
}));
vi.mock("@/components/domain/consignment-item-controls", () => ({
  EditTermsButton: () => null,
  ReturnToConsignorControl: () => null,
}));
vi.mock("@/components/domain/photo-grid", () => ({ PhotoGrid: () => null }));
vi.mock("@/components/domain/record-sale-sheet", () => ({ RecordSaleButton: () => null }));

import ConsignmentItemPage from "@/app/(staff)/consignment/items/[id]/page";
import { setCostsOpen } from "@/lib/costs-open";
import type { ConsignmentItemDetail } from "@/lib/domain/consignment";

const ID = "c0000000-0000-4000-8000-000000000001";

const statement = {
  agreedAmountOwed: "2400.00",
  shopCharges: "120.00",
  consignorCharges: "0.00",
  liability: "0.00",
  owed: "0.00",
  paid: "0.00",
  outstanding: "0.00",
  remainingQty: 1,
};

async function open(
  status: ConsignmentItemDetail["status"],
  money: Partial<typeof statement> = {},
) {
  getConsignmentItem.mockResolvedValue({
    id: ID,
    shortId: "C-000001",
    status,
    currency: "SGD",
    quantity: 1,
    askingPrice: "4200.00",
    receivedAt: "2026-12-01T02:00:00Z",
    consignor: { id: ID, name: "Test Consignor", archived: false },
    product: { id: ID, shortId: "P-000001", name: "Colnago Master", brand: "Colnago" },
    trackingType: "unique",
    unit: {
      id: ID,
      shortId: "U-000001",
      status: status === "active" ? "available" : "sold",
      location: { id: ID, name: "Shop floor" },
      serialNumber: null,
    },
    statement: { ...statement, ...money },
    sales: [],
    jobs: [],
    stock: [],
    charges: [
      {
        id: ID,
        description: "Pre-sale service",
        amount: "120.00",
        currency: "SGD",
        bearer: "shop",
        voided: null,
      },
    ],
    events: [
      {
        id: ID,
        type: "received",
        payload: { quantity: 1, agreed_amount_owed: "2400.00", asking_price: "4200.00" },
        reason: null,
        at: "2026-12-01T02:00:00Z",
        actorName: null,
      },
    ],
    listingPhotos: [],
    agreementPhotos: [],
    ccRate: "0.30",
  });
  const page = await ConsignmentItemPage({ params: Promise.resolve({ id: ID }) } as never);
  return render(page);
}

const fold = () => screen.getByText("What we pay and keep").closest("details");

afterEach(() => act(() => setCostsOpen(false)));

describe("a consigned item's money", () => {
  it("is folded away while the item is for sale", async () => {
    await open("active");
    expect(screen.getByText("$4,200.00")).toBeVisible();
    expect(fold()).not.toHaveAttribute("open");
    expect(screen.getByText("$2,400.00")).not.toBeVisible();
    expect(screen.getByRole("note", { hidden: true })).not.toBeVisible();
    expect(screen.getByText("Pre-sale service").parentElement).toHaveTextContent(
      /^Pre-sale serviceShop pays$/,
    );
    const history = screen.getByRole("list", { name: "Timeline" });
    expect(history).toHaveTextContent(/^Received\d+ Dec/);

    act(() => setCostsOpen(true));
    expect(screen.getByText("$2,400.00")).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent(
      "If it sells at the asking price: yield $1,680.00 · Cult Commons $504.00 · BICII keeps $1,176.00",
    );
    expect(screen.getByRole("list", { name: "Charges" })).toHaveTextContent("$120.00");
    expect(history).toHaveTextContent("owed $2,400.00 · asking $4,200.00");
  });

  it("says in the open what is still owed for a sold one", async () => {
    await open("sold", {
      remainingQty: 0,
      liability: "2400.00",
      owed: "2400.00",
      paid: "1945.00",
      outstanding: "455.00",
    });
    expect(screen.getByText("$455.00 owed")).toBeVisible();
    expect(fold()).not.toHaveAttribute("open");
    expect(screen.getByText("$1,945.00")).not.toBeVisible();
  });
});
