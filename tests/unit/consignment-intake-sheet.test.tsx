/**
 * Receive item, often filled in with the consignor at the counter: the two
 * amounts being agreed come straight after the name, and what the shop keeps
 * is folded away.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/(staff)/consignment/actions", () => ({}));
vi.mock("@/app/(staff)/customers/actions", () => ({}));

import {
  ReceiveItemButton,
  type IntakeProductPreset,
} from "@/components/domain/consignment-intake-sheet";
import { ToastProvider } from "@/components/ui/toast";
import { setCostsOpen } from "@/lib/costs-open";

const FLOOR = { id: "a0000000-0000-4000-8000-000000000001", name: "Shop floor" };

function open(presetProduct?: IntakeProductPreset) {
  render(
    <ToastProvider>
      <ReceiveItemButton
        context={{
          locations: [FLOOR],
          defaultLocationId: FLOOR.id,
          categories: [{ id: "c0000000-0000-4000-8000-000000000001", name: "Bikes" }],
          canViewSaleCosts: true,
          ccRate: "0.30",
        }}
        presetProduct={presetProduct}
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Receive item" }));
}

const steps = () => [...document.querySelectorAll("legend")].map((l) => l.textContent);
const step = (name: string) => within(screen.getByRole("group", { name }));
const STEPS = ["1. Consignor", "2. What", "3. Money", "4. Details", "5. Paperwork"];

afterEach(() => act(() => setCostsOpen(false)));

describe("Receive item", () => {
  it("asks for the money straight after the name", () => {
    open();
    expect(steps()).toEqual(STEPS);
    fireEvent.keyDown(screen.getByLabelText(/^Name/), { key: "Enter" });
    expect(screen.getByLabelText(/^Amount owed to the consignor/)).toHaveFocus();
    expect(step("4. Details").getByLabelText("Brand")).toBeInTheDocument();

    // How many of several identical is part of what they are.
    fireEvent.click(screen.getByRole("radio", { name: "Several identical" }));
    expect(step("2. What").getByLabelText(/^Quantity/)).toBeInTheDocument();
    expect(steps()).toEqual(STEPS);
  });

  it("keeps the same steps for stock of a product that exists", () => {
    open({ productId: FLOOR.id, name: "Bottle cage", trackingType: "quantity" });
    expect(steps()).toEqual(STEPS);
    expect(step("4. Details").getByRole("radio", { name: "Shop floor" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Brand")).toBeNull();
  });

  it("shows what the shop keeps only once it is opened", () => {
    open();
    fireEvent.change(screen.getByLabelText(/^Amount owed to the consignor/), {
      target: { value: "600" },
    });
    fireEvent.change(screen.getByLabelText("Asking price"), { target: { value: "950" } });
    const preview = screen.getByText(/^If it sells at the asking price/);
    expect(preview).not.toBeVisible();

    act(() => setCostsOpen(true));
    expect(preview).toBeVisible();
    expect(preview).toHaveTextContent("yield $350.00 · Cult Commons $105.00 · BICII keeps $245.00");
  });
});
