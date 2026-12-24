/**
 * The hours of labour typed at check-in (src/components/domain/intake-wizard.tsx):
 * 1.5 is billed as 1.5, never as 15.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const createWorkOrder = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  createWorkOrder: (...args: unknown[]) => createWorkOrder(...args),
  listIntakeBikes: vi.fn(async () => ({ ok: true, data: [] })),
  searchIntakeOptions: vi.fn(async () => ({ ok: true, data: [] })),
}));
vi.mock("@/app/(staff)/customers/actions", () => ({
  searchCustomers: vi.fn(),
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
}));
vi.mock("@/app/(staff)/bikes/actions", () => ({ createBike: vi.fn(), updateBike: vi.fn() }));

import { IntakeWizard } from "@/components/domain/intake-wizard";
import { ToastProvider } from "@/components/ui/toast";
import { saveDraft, type IntakeDraft } from "@/lib/intake-draft";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const labour = {
  id: ID(7),
  name: "Labour, per hour",
  categoryName: "Labour",
  salePrice: "60.00",
  currency: "SGD",
};

const onServices = (quantity: string): IntakeDraft => ({
  v: 2,
  staffId: ID(1),
  startedAt: new Date().toISOString(),
  workOrderId: ID(2),
  step: 4,
  customer: { id: ID(3), label: "Tan Wei Ming" },
  bike: { id: ID(4), shortId: "B-000001", title: "Brompton M6L" },
  requestedWork: "Creaking",
  intakeNotes: "",
  leadId: null,
  additionalIds: [],
  services: [{ lineId: ID(5), serviceId: labour.id, quantity }],
});

function openAtServices(quantity = "1") {
  saveDraft(onServices(quantity));
  render(
    <ToastProvider>
      <IntakeWizard
        me={{ id: ID(1), name: "Marcus" }}
        staff={[{ id: ID(1), name: "Marcus" }]}
        services={[labour] as never}
        viewCosts={false}
        ccRate={null}
        preset={{ customer: null, bike: null }}
        currency="SGD"
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  return screen.getByLabelText("Quantity of Labour, per hour") as HTMLInputElement;
}

/** One key after another, each added to what the field then holds. */
function type(input: HTMLInputElement, keys: string) {
  fireEvent.change(input, { target: { value: "" } });
  for (const key of keys) fireEvent.change(input, { target: { value: input.value + key } });
}

beforeEach(() => {
  createWorkOrder.mockReset();
  createWorkOrder.mockResolvedValue({ ok: true, data: { id: ID(2), jobNumber: "J-000009" } });
});
afterEach(() => window.localStorage.clear());

describe("IntakeWizard hours of labour", () => {
  it("bills 1.5 hours as 1.5, on the way and in the job", async () => {
    const hours = openAtServices();
    type(hours, "1.5");
    expect(hours).toHaveValue("1.5");
    expect(screen.getAllByText("$90.00").length).toBeGreaterThan(0);
    expect(screen.queryByText("$900.00")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(/Labour, per hour × 1\.5/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create job" }));
    });
    await waitFor(() => expect(createWorkOrder).toHaveBeenCalledTimes(1));
    expect(createWorkOrder.mock.calls[0][0].services).toEqual([
      { lineId: ID(5), serviceId: labour.id, quantity: "1.5" },
    ]);
  });

  it("takes no letter and no third decimal, and is 1 when it is left empty", () => {
    const hours = openAtServices();
    type(hours, "2x.255");
    expect(hours).toHaveValue("2.25");
    fireEvent.change(hours, { target: { value: "" } });
    fireEvent.blur(hours);
    expect(hours).toHaveValue("1");
  });

  it("continues a draft that was left in the middle of a number", () => {
    expect(openAtServices("1.")).toHaveValue("1");
  });
});
