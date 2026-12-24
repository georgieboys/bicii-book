/**
 * What was typed to find a customer starts the new one, and the sheet it was
 * typed in stays (src/components/domain/customer-picker.tsx). Somebody on file
 * with the same number or address is taken instead with one tap
 * (src/components/domain/customer-sheet.tsx).
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const createCustomer = vi.fn();
const searchCustomers = vi.fn();
vi.mock("@/app/(staff)/customers/actions", () => ({
  searchCustomers: (...args: unknown[]) => searchCustomers(...args),
  createCustomer: (...args: unknown[]) => createCustomer(...args),
  updateCustomer: vi.fn(),
}));

import { CustomerPicker } from "@/components/domain/customer-picker";
import { EditCustomerButton, NewCustomerButton } from "@/components/domain/customer-sheet";
import { Field } from "@/components/ui/field";
import type { PickerOption } from "@/components/ui/search-picker";
import { ToastProvider } from "@/components/ui/toast";

beforeEach(() => {
  push.mockReset();
  searchCustomers.mockReset();
  searchCustomers.mockResolvedValue({ ok: true, data: [] });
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

describe("a new customer who is on file already", () => {
  const SENG = { id: "c1", label: "Skeptic Seng", description: "seng@example.com · 9123 4567" };
  const type = (field: string, value: string) =>
    fireEvent.change(screen.getByLabelText(field), { target: { value } });
  const press = (name: string) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  /** Longer than the pause in typing after which the search starts. */
  const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 400)));

  /** The sheet as Customers opens it, where a customer's page follows. */
  const openOnCustomers = () => {
    render(
      <ToastProvider>
        <NewCustomerButton />
      </ToastProvider>,
    );
    return press("New customer");
  };

  it("is named under the number, and chosen with one tap", async () => {
    const other = { id: "c2", label: "Ana Lim", description: "ana@example.com · +65 8123 4567" };
    searchCustomers.mockResolvedValue({ ok: true, data: [SENG, other] });
    render(<Booking />);
    await press("New customer");
    // Typed on within the pause: only the whole number is searched for.
    type("Phone", "+65 9123 456");
    type("Phone", "+65 9123 4567");
    expect(await screen.findByText("Skeptic Seng already has this number.")).toBeInTheDocument();
    expect(searchCustomers.mock.calls).toEqual([[{ q: "91234567" }]]);
    expect(screen.queryByText(/^Ana Lim already/)).toBeNull();
    // Not with a tap that was meant for what stood there.
    const use = screen.getByRole("button", { name: "Use Skeptic Seng" });
    expect(use).toBeDisabled();
    expect(screen.getByRole("button", { name: "Create customer" })).toBeEnabled();
    await waitFor(() => expect(use).toBeEnabled());
    await press("Use Skeptic Seng");
    expect(screen.queryByLabelText("Phone")).toBeNull();
    expect(screen.getByRole("combobox")).toHaveValue("Skeptic Seng");
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it("is found by the whole email address; on Customers their page opens", async () => {
    const other = { id: "c2", label: "Ana Lim", description: "ana.seng@example.com" };
    searchCustomers.mockResolvedValue({ ok: true, data: [other, SENG] });
    let arrive = () => {};
    push.mockImplementation(() => new Promise<void>((resolve) => (arrive = resolve)));
    await openOnCustomers();
    type("Email", "Seng@Example.com");
    const use = await screen.findByRole("button", { name: "Use Skeptic Seng" });
    expect(screen.getByText("Skeptic Seng already has this email address.")).toBeInTheDocument();
    expect(screen.queryByText(/^Ana Lim already/)).toBeNull();
    await waitFor(() => expect(use).toBeEnabled());
    await press("Use Skeptic Seng");
    expect(push).toHaveBeenCalledWith("/customers/c1");
    // The tap shows until the page is there.
    expect(use).toBeDisabled();
    await act(async () => arrive());
    // Another address: nobody is named any more.
    type("Email", "mei@example.com");
    expect(screen.queryByText(/already has/)).toBeNull();
  });

  it("is not chosen where the list doesn't let staff choose them, and staff are told why", async () => {
    searchCustomers.mockResolvedValue({ ok: true, data: [SENG] });
    const onSelect = vi.fn();
    render(
      <ToastProvider>
        <Field label="Customer">
          <CustomerPicker currentId="c1" onSelect={onSelect} allowCreate="button" />
        </Field>
      </ToastProvider>,
    );
    await press("New customer");
    type("Phone", "9123 4567");
    const use = await screen.findByRole("button", { name: "Use Skeptic Seng" });
    await waitFor(() => expect(use).toBeEnabled());
    await press("Use Skeptic Seng");
    expect(screen.queryByLabelText("Phone")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByText("Skeptic Seng is the current owner")).toBeVisible();
  });

  it("is looked for when the search that found nobody was a number", async () => {
    render(<Booking />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "+65 9123 4567" } });
    const create = await screen.findByRole("option", { name: "New customer “+65 9123 4567”" });
    searchCustomers.mockResolvedValue({ ok: true, data: [SENG] });
    fireEvent.click(create);
    expect(await screen.findByText("Skeptic Seng already has this number.")).toBeInTheDocument();
  });

  it("never holds up Create customer", async () => {
    let refuse: (result: unknown) => void = () => {};
    createCustomer.mockImplementation(() => new Promise((resolve) => (refuse = resolve)));
    let answer: (result: unknown) => void = () => {};
    searchCustomers.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const values = { firstName: "Mei", phone: "9123 4567" };
    await openOnCustomers();
    type("First name", values.firstName);
    type("Phone", values.phone);
    // Sent before the pause was over: the search is left out.
    await press("Create customer");
    expect(createCustomer).toHaveBeenCalledTimes(1);
    await pause();
    expect(searchCustomers).not.toHaveBeenCalled();
    // Refused, so the sheet is still there, and the search is made up for.
    await act(async () => refuse({ ok: false, error: "Not saved.", values }));
    await waitFor(() => expect(searchCustomers).toHaveBeenCalledTimes(1));
    // Sent while it runs: its answer is dropped.
    await press("Create customer");
    expect(createCustomer).toHaveBeenCalledTimes(2);
    await act(async () => answer({ ok: true, data: [SENG] }));
    expect(screen.queryByText(/already has/)).toBeNull();
    // Saved: nobody is looked for while the new customer's page opens.
    await act(async () => refuse({ ok: true, data: { id: "c3" } }));
    expect(push).toHaveBeenCalledTimes(1);
    await pause();
    expect(searchCustomers).toHaveBeenCalledTimes(1);
  });

  it("is looked for one search at a time: Create customer never waits behind several", async () => {
    let answer: (result: unknown) => void = () => {};
    searchCustomers.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const found = () => act(async () => answer({ ok: true, data: [SENG] }));
    await openOnCustomers();
    // Read out slowly: a number from its eighth digit on.
    for (const typed of ["+65 9123 45", "+65 9123 456", "+65 9123 4567"]) {
      type("Phone", typed);
      await pause();
    }
    type("Email", "seng@example.com");
    await pause();
    expect(searchCustomers.mock.calls).toEqual([[{ q: "65912345" }]]);
    // Then what stands there now, not what was typed past.
    await found();
    expect(screen.queryByText(/already has/)).toBeNull();
    expect(searchCustomers.mock.calls.slice(1)).toEqual([[{ q: "91234567" }]]);
    await found();
    expect(screen.getByText("Skeptic Seng already has this number.")).toBeInTheDocument();
    expect(searchCustomers.mock.calls.slice(2)).toEqual([[{ q: "seng@example.com" }]]);
    await found();
    expect(screen.getByText("Skeptic Seng already has this email address.")).toBeInTheDocument();
  });

  it("is not looked for once the sheet is closed, nor when a customer is edited", async () => {
    await openOnCustomers();
    type("Phone", "9123 4567");
    await press("Cancel");
    const customer = {
      id: "c1",
      firstName: "Skeptic",
      lastName: "Seng",
      displayName: null,
      email: null,
      phone: "9123 4567",
      internalNotes: null,
      updatedAt: "2026-11-22T02:00:00.123456+00:00",
    };
    render(
      <ToastProvider>
        <EditCustomerButton customer={customer} />
      </ToastProvider>,
    );
    await press("Edit");
    type("Phone", "9123 4568");
    await pause();
    expect(searchCustomers).not.toHaveBeenCalled();
  });
});
