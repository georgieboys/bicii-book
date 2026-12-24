/**
 * Adjust stock (src/components/domain/adjust-stock-sheet.tsx): it opens on
 * what staff have after looking at a shelf, how many are there. A count that
 * was overtaken by a sale is kept, and saved again against the new number.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const adjustStock = vi.fn();
vi.mock("@/app/(staff)/inventory/actions", () => ({
  adjustStock: (_prev: unknown, formData: FormData) => adjustStock(Object.fromEntries(formData)),
}));

import { AdjustStockButton } from "@/components/domain/adjust-stock-sheet";
import { ToastProvider } from "@/components/ui/toast";

const FLOOR = "1c000000-0000-4000-8000-000000000001";
const STORE = "1c000000-0000-4000-8000-000000000002";

const page = (floor = 26, viewCosts = true) => (
  <ToastProvider>
    <AdjustStockButton
      productId="9a000000-0000-4000-8000-000000000010"
      productName="Inner tube 700c"
      stock={[
        { locationId: FLOOR, name: "Shop floor", active: true, onHand: floor },
        { locationId: STORE, name: "Storage", active: true, onHand: -3 },
      ]}
      defaultLocationId={FLOOR}
      viewCosts={viewCosts}
    />
  </ToastProvider>
);

const open = (floor?: number) => {
  const view = render(page(floor));
  fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
  return view;
};
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
const field = () => screen.getByRole("textbox", { name: /^On the shelf now/ });
const reason = () => screen.getByRole("textbox", { name: /^Reason/ });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const save = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  });

beforeEach(() => {
  adjustStock.mockReset();
  adjustStock.mockResolvedValue({ ok: true, data: { movementId: 7, onHand: 24 } });
});

describe("AdjustStockSheet", () => {
  it("records how many are on the shelf with one number", async () => {
    open();
    expect(field()).toHaveValue("26");
    type("24");
    expect(screen.getByText("Shop floor: 26 → 24")).toBeInTheDocument();
    await save();
    expect(adjustStock).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: FLOOR,
        direction: "counted",
        quantity: "24",
        recorded: "26",
        reason: "Stock count correction",
      }),
    );
    expect(await screen.findByText("Stock saved. Shop floor: 24")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("starts at what is recorded at the chosen place, never below zero", () => {
    open();
    choose(/^Storage/);
    expect(field()).toHaveValue("0");
    expect(screen.getByText("Storage: −3 → 0")).toBeInTheDocument();
    // A number that was typed stays with the hand that typed it.
    type("5");
    choose(/^Shop floor/);
    expect(field()).toHaveValue("5");
  });

  it("closes on a count that finds nothing to correct", async () => {
    adjustStock.mockResolvedValue({ ok: true, data: { movementId: null, onHand: 26 } });
    open();
    await save();
    expect(await screen.findByText("Shop floor already says 26")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the count when one was sold meanwhile, and saves it against the new number", async () => {
    adjustStock.mockResolvedValueOnce({
      ok: false,
      error: "Stock moved while you were counting: it went from 26 to 25.",
      fieldErrors: { quantity: ["Stock moved while you were counting: it went from 26 to 25."] },
      code: "stale_edit",
    });
    const { rerender } = open();
    // Not typed: the 26 on the screen is what was counted.
    await save();
    // The action refreshed the page behind the sheet.
    rerender(page(25));
    expect(field()).toHaveValue("26");
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Shop floor: 25 → 26")).toBeInTheDocument();
    type("25");
    adjustStock.mockResolvedValue({ ok: true, data: { movementId: null, onHand: 25 } });
    await save();
    const [first, second] = adjustStock.mock.calls.map(([sent]) => sent);
    expect(second).toMatchObject({ quantity: "25", recorded: "25" });
    // Another change than the first, which may have been saved with its answer lost.
    expect(second.requestId).not.toBe(first.requestId);
  });

  it("compares a typed count with what it said then, whatever the page says since", async () => {
    // Opened again before the page had the count saved a moment ago: it follows.
    const { rerender } = open(20);
    rerender(page(26));
    expect(field()).toHaveValue("26");
    type("24");
    // One was sold, then a photo that was still uploading refreshed the page.
    // Whether the 24 were counted before or after that, only staff can say.
    rerender(page(25));
    expect(screen.getByText("Shop floor: 26 → 24")).toBeInTheDocument();
    await save();
    expect(adjustStock.mock.calls[0][0]).toMatchObject({ quantity: "24", recorded: "26" });
  });

  it("sends the same request again after a lost answer", async () => {
    adjustStock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open();
    type("24");
    await save();
    expect(screen.getByText(/^Couldn't reach the server/)).toBeInTheDocument();
    await save();
    const [first, second] = adjustStock.mock.calls.map(([sent]) => sent);
    expect(second).toEqual(first);
  });

  it("says so when something was sold in the moment of saving", async () => {
    adjustStock.mockResolvedValue({ ok: true, data: { movementId: 7, onHand: 23 } });
    open();
    type("24");
    await save();
    expect(await screen.findByText("Stock saved. Shop floor: 23")).toBeInTheDocument();
    expect(screen.getByText(/this isn't the 24 you counted\. Count it again\.$/)).toBeVisible();
  });

  it("asks Add and Remove for a quantity, a reason and what belongs to each", async () => {
    open();
    expect(screen.queryByRole("radiogroup", { name: "Type" })).toBeNull();
    expect(screen.queryByLabelText(/^Unit cost/)).toBeNull();

    choose("Add");
    expect(screen.getByRole("textbox", { name: /^Quantity/ })).toHaveValue("1");
    expect(reason()).toHaveValue("");
    expect(screen.getByLabelText(/^Unit cost/)).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Type" })).toBeNull();

    choose("Remove");
    fireEvent.click(screen.getByRole("radio", { name: "Damaged" }));
    fireEvent.click(screen.getByRole("button", { name: "Damaged in workshop" }));
    expect(reason()).toHaveValue("Damaged in workshop");
    await save();
    const [sent] = adjustStock.mock.calls[0];
    expect(sent).toMatchObject({ direction: "remove", quantity: "1", type: "damaged" });
    expect(sent).not.toHaveProperty("recorded");
    expect(sent).not.toHaveProperty("unitCost");
  });

  it("never takes a count below zero by hand (D23)", () => {
    open(2);
    choose("Remove");
    fireEvent.change(screen.getByRole("textbox", { name: /^Quantity/ }), {
      target: { value: "3" },
    });
    expect(screen.getByText(/^Shop floor has 2\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save adjustment" })).toBeDisabled();
  });
});
