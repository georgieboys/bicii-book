/**
 * Receive item, often filled in with the consignor at the counter: what the
 * shop keeps is folded away.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/(staff)/consignment/actions", () => ({}));
vi.mock("@/app/(staff)/customers/actions", () => ({}));

import { ReceiveItemButton } from "@/components/domain/consignment-intake-sheet";
import { ToastProvider } from "@/components/ui/toast";
import { setCostsOpen } from "@/lib/costs-open";

const FLOOR = { id: "a0000000-0000-4000-8000-000000000001", name: "Shop floor" };

function open() {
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
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Receive item" }));
}

afterEach(() => act(() => setCostsOpen(false)));

describe("Receive item", () => {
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
