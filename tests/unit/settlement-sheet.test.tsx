/**
 * "Record payment" to a consignor (src/components/domain/
 * settlement-sheet.tsx): what it opens with, and when the rows follow the
 * amount. The split itself is autoAllocate (tests/unit/consignment.test.ts).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordSettlementAction = vi.fn();
vi.mock("@/app/(staff)/consignment/actions", () => ({
  recordSettlementAction: (...args: unknown[]) => recordSettlementAction(...args),
  reverseSettlementAction: vi.fn(),
}));

import { RecordPaymentButton, type SettlementItem } from "@/components/domain/settlement-sheet";
import { ToastProvider } from "@/components/ui/toast";

const CONSIGNOR = "c0000000-0000-4000-8000-000000000001";
const item = (n: number, outstanding: string, lastSaleAt: string | null): SettlementItem => ({
  id: `c1000000-0000-4000-8000-00000000000${n}`,
  shortId: `C-00000${n}`,
  name: `Item ${n}`,
  outstanding,
  lastSaleAt,
});
/** $455.00 owed over two items; the older sale is listed last. */
const ITEMS = [
  item(1, "155.00", "2026-12-10T05:00:00Z"),
  item(2, "0.00", null),
  item(3, "300.00", "2026-12-01T05:00:00Z"),
];

function openSheet(outstanding: string | null, items = ITEMS) {
  render(
    <ToastProvider>
      <RecordPaymentButton
        consignorId={CONSIGNOR}
        consignorName="Wei Tan"
        currency="SGD"
        outstanding={outstanding}
        items={items}
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Record payment" }));
}

const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`));
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const status = () => within(screen.getByRole("dialog")).getByRole("status");

beforeEach(() => {
  recordSettlementAction.mockReset();
  recordSettlementAction.mockResolvedValue({ ok: true, data: { replayed: false } });
});

describe("RecordPaymentButton", () => {
  it("is solid while something is owed, an outline when nothing is", () => {
    openSheet("455.00");
    const [solid] = screen.getAllByRole("button", { name: "Record payment", hidden: true });
    expect(solid).toHaveClass("bg-ink");
    cleanup();
    openSheet(null);
    const [quiet] = screen.getAllByRole("button", { name: "Record payment", hidden: true });
    expect(quiet).toHaveClass("border-2");
    expect(quiet).not.toHaveClass("bg-ink");
  });

  it("opens on all that is owed, spread over the items and ready to record", async () => {
    openSheet("455.00");
    expect(field("Amount paid")).toHaveValue("455.00");
    expect(field("Amount for C-000003")).toHaveValue("300.00");
    expect(field("Amount for C-000001")).toHaveValue("155.00");
    expect(status()).toHaveTextContent("Fully allocated");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record payment of $455.00" }));
    });
    await waitFor(() => expect(recordSettlementAction).toHaveBeenCalledTimes(1));
    expect(recordSettlementAction.mock.calls[0][0]).toMatchObject({
      consignorId: CONSIGNOR,
      amount: "455.00",
      allocations: [
        { itemId: ITEMS[2].id, amount: "300.00", overrideReason: null },
        { itemId: ITEMS[0].id, amount: "155.00", overrideReason: null },
      ],
    });
  });

  it("opens on the balance when an item was overpaid, not on the sum of the rows", () => {
    openSheet("255.00", [ITEMS[0], item(2, "-200.00", "2026-11-01T05:00:00Z"), ITEMS[2]]);
    expect(field("Amount paid")).toHaveValue("255.00");
    expect(field("Amount for C-000003")).toHaveValue("255.00");
    expect(field("Amount for C-000001")).toHaveValue("");
    expect(status()).toHaveTextContent("Fully allocated");
  });

  it("spreads a changed amount again, until a row was changed by hand", () => {
    openSheet("455.00");
    type("Amount paid", "320");
    expect(field("Amount for C-000003")).toHaveValue("300.00");
    expect(field("Amount for C-000001")).toHaveValue("20.00");
    expect(status()).toHaveTextContent("Fully allocated");

    type("Amount for C-000001", "120");
    type("Amount paid", "420");
    expect(field("Amount for C-000003")).toHaveValue("300.00");
    expect(field("Amount for C-000001")).toHaveValue("120");
    expect(status()).toHaveTextContent("Fully allocated");
    type("Amount paid", "400");
    expect(status()).toHaveTextContent("Over by $20.00");

    // Auto-fill spreads it, and the rows follow the amount again.
    fireEvent.click(screen.getByRole("button", { name: "Auto-fill" }));
    expect(field("Amount for C-000001")).toHaveValue("100.00");
    type("Amount paid", "100");
    expect(field("Amount for C-000003")).toHaveValue("100.00");
    expect(field("Amount for C-000001")).toHaveValue("");
  });

  it("opens empty when nothing is owed", () => {
    openSheet(null, [ITEMS[1]]);
    expect(field("Amount paid")).toHaveValue("");
    expect(status()).toHaveTextContent("Enter the amount paid");
    expect(screen.getAllByRole("button", { name: "Record payment" }).at(-1)).toBeDisabled();
  });
});
