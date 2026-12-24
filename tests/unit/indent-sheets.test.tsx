import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fitPartRequestAction = vi.fn();
const fitPartBoughtOutsideAction = vi.fn();
vi.mock("@/app/(staff)/jobs/indent-actions", () => ({
  cancelPartRequestAction: vi.fn(),
  fitPartRequestAction: (...args: unknown[]) => fitPartRequestAction(...args),
  fitPartBoughtOutsideAction: (...args: unknown[]) => fitPartBoughtOutsideAction(...args),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

import { FitSheet } from "@/components/domain/indent-sheets";
import { ToastProvider } from "@/components/ui/toast";
import type { PartRequest } from "@/lib/domain/indent";

const part: PartRequest = {
  id: "00000000-0000-4000-8000-0000000000a1",
  kind: "part",
  status: "approved",
  description: "Disc rotor",
  quantity: "2.00",
  unitSalePrice: "45.00",
  lineTotal: "90.00",
  currency: "SGD",
  productId: "00000000-0000-4000-8000-0000000000b1",
  serviceId: null,
  cancelReason: null,
  lineId: null,
  order: null,
};

const sheet = (request: PartRequest, purchaseData = true) =>
  render(
    <ToastProvider>
      <FitSheet
        request={request}
        locationName="Shop floor"
        purchaseData={purchaseData}
        onClose={() => {}}
      />
    </ToastProvider>,
  );

beforeEach(() => {
  fitPartRequestAction.mockReset();
  fitPartBoughtOutsideAction.mockReset();
  fitPartRequestAction.mockResolvedValue({ ok: true, data: { lineId: "x" } });
  fitPartBoughtOutsideAction.mockResolvedValue({ ok: true, data: { lineId: "x" } });
  refresh.mockReset();
});

describe("FitSheet: Bought outside BICII (D149a)", () => {
  it("is offered for an approved part never ordered, to cost and purchasing holders", () => {
    sheet({
      ...part,
      purchase: { expectedUnitCost: "28.00", supplierId: null, supplierName: null },
    });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    const group = within(dialog).getByRole("radiogroup", { name: "Where it comes from" });
    expect(within(group).getByRole("radio", { name: "From stock" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(dialog).toHaveTextContent("choose Bought outside BICII so the stock count stays right");

    fireEvent.click(within(group).getByRole("radio", { name: "Bought outside BICII" }));
    // Prefilled with the expected cost (D147: the viewer holds the permission).
    expect(within(dialog).getByLabelText(/Cost each/)).toHaveValue("28.00");
    expect(dialog).toHaveTextContent("Expected when proposed: $28.00.");
    expect(dialog).toHaveTextContent(
      "Records 2 × Disc rotor as bought outside BICII at Shop floor and fits it now. The stock count there doesn't change, and the job's yield uses this cost.",
    );
    expect(dialog).toHaveTextContent("Cost 2 × $28.00 = $56.00");
    expect(within(dialog).getByRole("button", { name: "Record and fit" })).toBeEnabled();
  });

  it("is not offered without the permission, for an ordered part or for a service", () => {
    const { unmount } = sheet(part, false);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "ask someone with View costs or Manage purchasing to fit it as bought outside",
    );
    unmount();

    const ordered = sheet({
      ...part,
      status: "ordered",
      order: { purchaseOrderId: "po", poNumber: "PO-000012", arrived: false, locationId: null },
    });
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Its order (PO-000012) has not been received yet.",
    );
    ordered.unmount();

    sheet({ ...part, kind: "service", productId: null, serviceId: "s" });
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Add to job" })).toBeInTheDocument();
  });

  it("records and fits with the cost and where it was bought", async () => {
    sheet(part);
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Bought outside BICII" }));
    fireEvent.change(within(dialog).getByLabelText(/Cost each/), { target: { value: "30.00" } });
    fireEvent.change(within(dialog).getByLabelText(/Bought from/), {
      target: { value: "Bike Hub receipt 4471" },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Record and fit" }));
    });
    expect(fitPartRequestAction).not.toHaveBeenCalled();
    expect(fitPartBoughtOutsideAction).toHaveBeenCalledWith({
      requestId: part.id,
      lineId: expect.any(String),
      unitCost: "30.00",
      locationId: "",
      reference: "Bike Hub receipt 4471",
    });
    expect(
      await screen.findByText("Disc rotor is on the job (bought outside BICII)."),
    ).toBeInTheDocument();
  });

  it("a cost holder with no product cost: From stock stays disabled, Bought outside records", () => {
    sheet({ ...part, costMissing: true });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(within(dialog).getByRole("button", { name: "Fit part" })).toBeDisabled();
    expect(dialog).toHaveTextContent("so it can't be fitted from stock");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Bought outside BICII" }));
    expect(within(dialog).getByRole("button", { name: "Record and fit" })).toBeEnabled();
  });

  it("a stock fit refused for a missing cost switches to Bought outside and asks what was paid", async () => {
    fitPartRequestAction.mockResolvedValue({
      ok: false,
      code: "part_cost_missing",
      error: "This part has no cost yet. Ask someone with View costs to set it.",
    });
    sheet(part);
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Fit part" }));
    });
    expect(within(dialog).getByRole("radio", { name: "Bought outside BICII" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(dialog).toHaveTextContent(
      "This part has no cost yet. If you bought it outside BICII, enter what you paid; otherwise ask someone with View costs to set the product's cost.",
    );
    await waitFor(() => expect(within(dialog).getByLabelText(/Cost each/)).toHaveFocus());
    expect(fitPartBoughtOutsideAction).not.toHaveBeenCalled();
  });

  it("an ordered part refused for a missing cost is received first; a stale order refreshes", async () => {
    fitPartRequestAction.mockResolvedValue({
      ok: false,
      code: "part_cost_missing",
      error: "This part has no cost yet.",
    });
    const { unmount } = sheet({
      ...part,
      status: "ordered",
      order: { purchaseOrderId: "po", poNumber: "PO-000012", arrived: true, locationId: null },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Fit part" }));
    });
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent(
      "Its cost is set when its order is received in Purchasing. Receive it first.",
    );
    unmount();

    fitPartBoughtOutsideAction.mockResolvedValue({
      ok: false,
      code: "part_request_ordered",
      error: "It is on a purchase order. Receive it in Purchasing, then fit it.",
    });
    sheet(part);
    fireEvent.click(screen.getByRole("radio", { name: "Bought outside BICII" }));
    fireEvent.change(screen.getByLabelText(/Cost each/), { target: { value: "30.00" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record and fit" }));
    });
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent(
      "It is on a purchase order.",
    );
    expect(refresh).toHaveBeenCalled();
  });
});

describe("FitSheet after a void (D160)", () => {
  const BACK_IN_STOCK =
    "It went back into stock when its line was voided: fit it from stock. Bought outside BICII would record a second purchase.";

  it("a part bought outside BICII whose line was voided is back in stock: fit it from stock", async () => {
    // As the job page reads it: the void put the part into stock, so it has `inStock` too.
    sheet({
      ...part,
      unfitted: { boughtOutside: true },
      inStock: { onHand: 2, locationId: "loc-floor", locationName: "Shop floor" },
    });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(dialog).toHaveTextContent(BACK_IN_STOCK);
    expect(dialog).not.toHaveTextContent("only if you bought another one");
    expect(dialog).not.toHaveTextContent("Never ordered in BICII");
    expect(within(dialog).getByRole("radio", { name: "From stock" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Fit part" }));
    });
    expect(fitPartBoughtOutsideAction).not.toHaveBeenCalled();
    expect(fitPartRequestAction).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: part.id, locationId: "loc-floor" }),
    );
  });

  it("says the same when that stock has been used since", () => {
    sheet({ ...part, unfitted: { boughtOutside: true } });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(dialog).toHaveTextContent(BACK_IN_STOCK);
    expect(dialog).not.toHaveTextContent("Never ordered in BICII");
  });

  it("a part fitted from stock whose line was voided reads as before", () => {
    sheet({ ...part, unfitted: { boughtOutside: false } });
    expect(screen.getByRole("dialog", { name: "Fit part" })).toHaveTextContent(
      "Never ordered in BICII.",
    );
  });
});

describe("FitSheet: consigned parts (D265)", () => {
  it("fits from the consigned stock: no Bought outside, no never-ordered note, no cost check", async () => {
    sheet({
      ...part,
      quantity: "1.00",
      consigned: { onHand: 1, locationId: null, locationName: null },
    });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(within(dialog).queryByRole("radiogroup", { name: "Where it comes from" })).toBeNull();
    expect(dialog).not.toHaveTextContent("Never ordered in BICII");
    expect(dialog).toHaveTextContent("Consigned stock: 1 in stock.");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Fit part" }));
    });
    expect(fitPartRequestAction).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: part.id, locationId: "" }),
    );
  });

  it("with too little consigned stock, fits anyway: the rest is received from the consignor (D267)", () => {
    sheet({
      ...part,
      quantity: "2.00",
      consigned: { onHand: 1, locationId: null, locationName: null },
    });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(dialog).toHaveTextContent("Fitting receives the other 1 from the consignor");
    expect(within(dialog).getByRole("button", { name: "Fit part" })).toBeEnabled();
  });
});

describe("FitSheet: where a never-ordered part comes from", () => {
  it("a consigned part is fitted from the location holding it", async () => {
    sheet({
      ...part,
      quantity: "1.00",
      consigned: { onHand: 1, locationId: "loc-wh", locationName: "Pandan Loop Warehouse" },
    });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(dialog).toHaveTextContent("Consigned stock: 1 in stock at Pandan Loop Warehouse.");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Fit part" }));
    });
    expect(fitPartRequestAction).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: "loc-wh" }),
    );
  });

  it("with no consigned stock recorded, fits anyway and receives it (D267)", () => {
    sheet({ ...part, consigned: { onHand: 0, locationId: null, locationName: null } });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(dialog).toHaveTextContent("Consigned stock: 0 recorded. Fitting receives the other 2");
    expect(within(dialog).getByRole("button", { name: "Fit part" })).toBeEnabled();
  });

  it("a shop part already in stock (a one-off) is fitted from it, not steered to Bought outside", async () => {
    sheet({
      ...part,
      quantity: "1.00",
      inStock: { onHand: 1, locationId: "loc-floor", locationName: "RV Shop floor" },
    });
    const dialog = screen.getByRole("dialog", { name: "Fit part" });
    expect(dialog).toHaveTextContent("In stock: 1 at RV Shop floor. Fitting takes it from there.");
    expect(dialog).not.toHaveTextContent("Never ordered in BICII");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Fit part" }));
    });
    expect(fitPartRequestAction).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: "loc-floor" }),
    );
  });
});
