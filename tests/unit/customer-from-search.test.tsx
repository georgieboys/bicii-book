/**
 * What was typed to find a customer starts the new one, and the sheet it was
 * typed in stays (src/components/domain/customer-picker.tsx).
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const createCustomer = vi.fn();
vi.mock("@/app/(staff)/customers/actions", () => ({
  searchCustomers: vi.fn(async () => ({ ok: true, data: [] })),
  createCustomer: (...args: unknown[]) => createCustomer(...args),
  updateCustomer: vi.fn(),
}));

import { CustomerPicker } from "@/components/domain/customer-picker";
import { Field } from "@/components/ui/field";
import type { PickerOption } from "@/components/ui/search-picker";
import { ToastProvider } from "@/components/ui/toast";

beforeEach(() => {
  createCustomer.mockReset();
  createCustomer.mockImplementation(async (_prev: unknown, formData: FormData) => ({
    ok: true,
    data: { id: formData.get("id") },
  }));
});

function Booking() {
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  return (
    <ToastProvider>
      <Field label="Customer">
        <CustomerPicker value={customer} onSelect={setCustomer} allowCreate="button" />
      </Field>
    </ToastProvider>
  );
}

describe("CustomerPicker's new customer", () => {
  it("starts with the name that was searched for, on the phone number", async () => {
    render(<Booking />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Priya Nair" } });
    fireEvent.click(await screen.findByRole("option", { name: "New customer “Priya Nair”" }));
    expect(screen.getByLabelText("First name")).toHaveValue("Priya");
    expect(screen.getByLabelText("Last name")).toHaveValue("Nair");
    expect(screen.getByLabelText("Phone")).toHaveFocus();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create customer" }));
    });
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveValue("Priya Nair"));
    expect(createCustomer.mock.calls[0][1].get("lastName")).toBe("Nair");
  });

  it("has a button where someone must be chosen, gone once somebody is", async () => {
    render(<Booking />);
    fireEvent.click(screen.getByRole("button", { name: "New customer" }));
    expect(screen.getByLabelText("First name")).toHaveValue("");
    expect(screen.getByLabelText("First name")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Ana" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create customer" }));
    });
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveValue("Ana"));
    expect(screen.queryByRole("button", { name: "New customer" })).toBeNull();
  });
});
