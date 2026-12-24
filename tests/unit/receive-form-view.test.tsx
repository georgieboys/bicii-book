/**
 * The Receive screen's form as staff see it. What it computes and how it
 * survives a lost answer is receive-form.test.ts's subject.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
const receivePurchase = vi.fn();
const lookupReceipt = vi.fn();
vi.mock("@/app/(staff)/purchasing/actions", () => ({
  receivePurchase: (...args: unknown[]) => receivePurchase(...args),
  lookupReceipt: (...args: unknown[]) => lookupReceipt(...args),
}));

import { ReceiveForm } from "@/components/domain/purchasing/receive-form";
import { ToastProvider } from "@/components/ui/toast";

const ORDER = "d7100000-0000-4000-8000-000000000007";
const SHELF = { id: "10c00000-0000-4000-8000-000000000001", name: "Shop floor" };

function renderForm() {
  render(
    <ToastProvider>
      <ReceiveForm
        order={{
          id: ORDER,
          poNumber: "PO-000007",
          status: "submitted",
          currency: "SGD",
          submittedAt: "2026-12-01T02:00:00Z",
          supplier: { id: "s1", name: "Tropic Tyre & Tube Co", archived: false },
        }}
        lines={[
          {
            id: "d7200000-0000-4000-8000-000000000001",
            product: { id: "p1", shortId: "P-000038", name: "Bottle cage", sku: null },
            ordered: 20,
            received: 0,
            outstanding: 20,
            onHand: 3,
            unitCost: "4.00",
          },
        ]}
        locations={[SHELF]}
        defaultLocationId={SHELF.id}
        references={[]}
        serverNow={new Date().toISOString()}
      />
    </ToastProvider>,
  );
}

const receive = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole("button", { name })));
const message = () => within(screen.getByRole("list", { name: "Notifications" }));

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("ReceiveForm's lines", () => {
  it("are items of a list, each a group of fields named by its product", () => {
    renderForm();
    const [line, ...others] = within(
      screen.getByRole("list", { name: "Lines to receive" }),
    ).getAllByRole("listitem");
    expect(others).toEqual([]);
    const fields = within(within(line!).getByRole("group", { name: "Bottle cage" }));
    expect(fields.getByLabelText("Receive now")).toHaveValue("20");
    expect(fields.getByLabelText("Actual unit cost")).toHaveValue("4.00");
    expect(fields.getByLabelText("Location")).toHaveValue(SHELF.id);
  });
});

describe("ReceiveForm, refused", () => {
  it("goes to the date that is wrong, every time, and to the message when no field is", async () => {
    const shown = vi.fn();
    Element.prototype.scrollIntoView = function () {
      shown(this);
    };
    receivePurchase.mockResolvedValue({
      ok: false,
      code: "purchase_receipt_before_submission",
      error: "It was received before the order was submitted.",
    });
    renderForm();
    const received = screen.getByLabelText("Received");
    for (const day of ["2026-11-02T10:00", "2026-11-03T10:00"]) {
      fireEvent.change(received, { target: { value: day } });
      await receive("Receive 20 items");
      expect(received).toHaveFocus();
      expect(received).toHaveAccessibleDescription(/before the order was submitted/);
      expect(shown).toHaveBeenLastCalledWith(received);
      received.blur();
    }

    receivePurchase.mockResolvedValue({
      ok: false,
      code: "purchase_order_state_invalid",
      error: "This order changed since you opened it.",
    });
    fireEvent.change(received, { target: { value: "2026-12-02T10:00" } });
    await receive("Receive 20 items");
    const message = screen.getByText("This order changed since you opened it.").closest("p");
    expect(message).toHaveFocus();
    expect(shown).toHaveBeenLastCalledWith(message);
  });
});

describe("ReceiveForm, once a delivery is recorded", () => {
  const recorded = (status: string, unitsReceived: number, outstandingAfter: number) =>
    receivePurchase.mockResolvedValue({
      ok: true,
      data: { receiptId: "r1", status, unitsReceived, outstandingAfter },
    });

  it("leads from a part delivery to its labels", async () => {
    recorded("partially_received", 18, 2);
    renderForm();
    fireEvent.change(screen.getByLabelText("Receive now"), { target: { value: "18" } });
    await receive("Receive 18 items");
    expect(message().getByText("Received 18 items. 2 still to come.")).toBeVisible();
    expect(push).toHaveBeenLastCalledWith(`/purchasing/orders/${ORDER}`);
    fireEvent.click(message().getByRole("button", { name: "Print labels" }));
    expect(push).toHaveBeenLastCalledWith(`/purchasing/orders/${ORDER}#receipts`);
    expect(message().queryByText(/^Received 18/)).toBeNull();
  });

  it("leaves the labels of a finished order to its page, which opens on them", async () => {
    recorded("received", 20, 0);
    renderForm();
    await receive("Receive 20 items");
    expect(message().getByText("Order fully received.")).toBeVisible();
    expect(message().queryByRole("button", { name: "Print labels" })).toBeNull();
  });

  it("leads to them when the delivery that finished it is dated back", async () => {
    recorded("received", 20, 0);
    renderForm();
    fireEvent.change(screen.getByLabelText("Received"), { target: { value: "2026-12-02T10:00" } });
    await receive("Receive 20 items");
    expect(message().getByRole("button", { name: "Print labels" })).toBeVisible();
  });

  it("leads to them too when only the answer was lost", async () => {
    receivePurchase.mockRejectedValue(new Error("Load failed"));
    lookupReceipt.mockResolvedValue({
      ok: true,
      data: {
        receiptId: "r1",
        purchaseOrderId: ORDER,
        poNumber: "PO-000007",
        receivedAt: "2026-12-24T02:00:00Z",
        receivedBy: "Asha Admin",
        reference: null,
        units: 20,
      },
    });
    renderForm();
    await receive("Receive 20 items");
    expect(screen.getByText(/^This delivery was recorded .+ \(20 items\)\.$/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Open PO-000007" })).toHaveAttribute(
      "href",
      `/purchasing/orders/${ORDER}#receipts`,
    );
  });
});
