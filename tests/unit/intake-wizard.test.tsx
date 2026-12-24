/**
 * Checking a bike in (src/components/domain/intake-wizard.tsx): a step that
 * is answered already is skipped, the job can be made once the work is
 * typed, and 1.5 hours of labour are billed as 1.5, never as 15.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const createWorkOrder = vi.fn();
const listIntakeBikes = vi.fn();
const searchIntakeOptions = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  createWorkOrder: (...args: unknown[]) => createWorkOrder(...args),
  listIntakeBikes: (...args: unknown[]) => listIntakeBikes(...args),
  searchIntakeOptions: (...args: unknown[]) => searchIntakeOptions(...args),
}));
vi.mock("@/app/(staff)/customers/actions", () => ({
  searchCustomers: vi.fn(),
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
}));
vi.mock("@/app/(staff)/bikes/actions", () => ({
  createBike: vi.fn(async (_prev: unknown, form: FormData) => ({
    ok: true,
    data: { id: form.get("id") },
  })),
  updateBike: vi.fn(),
}));

import { IntakeWizard, type IntakeWizardProps } from "@/components/domain/intake-wizard";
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

const TAN = { id: ID(3), label: "Tan Wei Ming" };
const BROMPTON = {
  id: ID(4),
  shortId: "B-000001",
  title: "Brompton M6L",
  colour: "Red",
  openJob: { id: ID(8), jobNumber: "J-000028" },
};
const MOULTON = {
  id: ID(6),
  shortId: "B-000002",
  title: "Moulton TSR",
  colour: null,
  openJob: null,
};

const ok = <T,>(data: T) => ({ ok: true as const, data });

function openWizard(preset: IntakeWizardProps["preset"] = { customer: null, bike: null }) {
  return render(
    <ToastProvider>
      <IntakeWizard
        me={{ id: ID(1), name: "Marcus" }}
        staff={[{ id: ID(1), name: "Marcus" }]}
        services={[labour] as never}
        viewCosts={false}
        ccRate={null}
        preset={preset}
        currency="SGD"
      />
    </ToastProvider>,
  );
}

/** What the search on the first step finds, chosen. */
async function pick(option: object, typed = "tan") {
  searchIntakeOptions.mockResolvedValue(ok([{ id: "found", label: "Found", ...option }]));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: typed } });
  fireEvent.click(await screen.findByRole("option", { name: /^Found/ }));
}
const asCustomer = { kind: "customer", customer: TAN, bike: null, archivedOwner: null };
const asBike = { kind: "bike", customer: TAN, bike: BROMPTON, archivedOwner: null };

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const typeWork = (text = "Creaking") =>
  fireEvent.change(screen.getByLabelText(/^Requested work/), { target: { value: text } });

/** Create job, once it takes a press (not for a moment after it appears). */
async function createJob() {
  await waitFor(() => expect(button("Create job")).toBeEnabled());
  await act(async () => press("Create job"));
}

beforeEach(() => {
  push.mockReset();
  createWorkOrder.mockReset().mockResolvedValue(ok({ id: ID(2), jobNumber: "J-000009" }));
  listIntakeBikes.mockReset().mockResolvedValue(ok([]));
  searchIntakeOptions.mockReset().mockResolvedValue(ok([]));
});
afterEach(() => window.localStorage.clear());

describe("IntakeWizard skips what is answered", () => {
  it("starts in the search", () => {
    openWizard();
    expect(screen.getByText("Step 1 of 5")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveFocus();
  });

  it("goes from a bike that was found to the work, with its open job; Back leads to the bike", async () => {
    listIntakeBikes.mockResolvedValue(ok([BROMPTON, MOULTON]));
    openWizard();
    await pick(asBike);
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Work" })).toHaveFocus();
    expect(screen.getByText("Brompton M6L")).toBeInTheDocument();
    expect(screen.getByText("B-000001")).toBeInTheDocument();
    expect(screen.getByText("This bike is already in the shop on J-000028.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open J-000028" })).toHaveAttribute(
      "href",
      `/jobs/${ID(8)}`,
    );

    press("Back");
    expect(screen.getByText("Step 2 of 5")).toBeInTheDocument();
    const card = await screen.findByRole("button", { name: /^Brompton M6L/ });
    expect(card).toHaveAttribute("aria-pressed", "true");
    expect(card).toHaveTextContent("Open job J-000028");
    // Another card is another answer, and goes on as well.
    press(/^Moulton TSR/);
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
    expect(screen.getByText("Moulton TSR")).toBeInTheDocument();
    expect(screen.queryByText(/already in the shop/)).toBeNull();
  });

  it("chooses the only bike a customer has by itself, and only once", async () => {
    let answer: (bikes: unknown) => void = () => {};
    listIntakeBikes.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    openWizard();
    await pick(asCustomer);
    expect(screen.getByText("Step 2 of 5")).toBeInTheDocument();
    press("Next");
    expect(screen.getByText("Choose the bike, or add it.")).toBeInTheDocument();
    await act(async () => answer(ok([MOULTON])));
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
    expect(screen.getByText("Moulton TSR")).toBeInTheDocument();
    expect(screen.queryByText("Choose the bike, or add it.")).toBeNull();

    press("Back");
    expect(button(/^Moulton TSR/)).toHaveAttribute("aria-pressed", "true");
    press("Next");
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
  });

  it("keeps what the work step says when the owner's only bike comes in later", async () => {
    let answer: (bikes: unknown) => void = () => {};
    listIntakeBikes.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    openWizard();
    await pick(asBike);
    press("Next");
    expect(screen.getByText("Say what the customer wants done.")).toBeInTheDocument();
    await act(async () => answer(ok([BROMPTON])));
    expect(screen.getByText("Say what the customer wants done.")).toBeInTheDocument();
  });

  it("leaves the choice between two bikes to staff, and says when they cannot be loaded", async () => {
    listIntakeBikes.mockResolvedValueOnce({ ok: false, error: "Not now." });
    listIntakeBikes.mockResolvedValue(ok([BROMPTON, MOULTON]));
    openWizard({ customer: TAN, bike: null });
    expect(await screen.findByText("Not now.")).toBeInTheDocument();
    press("Try again");
    fireEvent.click(await screen.findByRole("button", { name: /^Moulton TSR/ }));
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
  });

  it("goes on with a bike that was just added", async () => {
    openWizard({ customer: TAN, bike: null });
    fireEvent.click(await screen.findByRole("button", { name: "Add bike" }));
    const sheet = screen.getByRole("dialog", { name: "New bike" });
    fireEvent.change(screen.getByLabelText(/^Brand/), { target: { value: "Bike" } });
    fireEvent.change(screen.getByLabelText(/^Model/), { target: { value: "Friday" } });
    await act(async () => {
      fireEvent.submit(sheet.querySelector("form")!);
    });
    await waitFor(() => expect(sheet).not.toBeInTheDocument());
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
    expect(screen.getByText("Bike Friday")).toBeInTheDocument();
  });

  it("keeps a shop bike that was chosen first, and goes on once the customer is", async () => {
    listIntakeBikes.mockResolvedValue(ok([MOULTON]));
    openWizard();
    await pick({ ...asBike, customer: null });
    expect(screen.getByText("Step 1 of 5")).toBeInTheDocument();
    expect(screen.getByText(/^Shop bike B-000001/)).toBeInTheDocument();
    await pick(asCustomer);
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
    expect(screen.getByText("Brompton M6L")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open J-000028" })).toBeInTheDocument();
    // The customer's own bike does not take its place when their list is there.
    press("Back");
    expect(await screen.findByRole("button", { name: /^Moulton TSR/ })).toBeInTheDocument();
    expect(button(/^Brompton M6L/)).toHaveAttribute("aria-pressed", "true");
    expect(button(/^Brompton M6L/)).toHaveTextContent("Open job J-000028");
  });
});

describe("IntakeWizard once the work is typed", () => {
  it("makes the job from the work, a moment after the button is there", async () => {
    openWizard({ customer: TAN, bike: MOULTON });
    expect(screen.getByText("Step 3 of 5")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create job" })).toBeNull();
    typeWork();
    // It stands where Next was: a double tap on Next must not reach it.
    expect(button("Create job")).toBeDisabled();
    await createJob();
    expect(createWorkOrder.mock.calls[0][0]).toMatchObject({
      customerId: TAN.id,
      bikeId: MOULTON.id,
      requestedWork: "Creaking",
      leadId: null,
      services: [],
    });
    expect(push).toHaveBeenCalledWith(`/jobs/${ID(2)}?intake=photos`);
  });

  it("offers it on every step from there, and says on Review too that the bike is here", async () => {
    openWizard({ customer: TAN, bike: BROMPTON });
    expect(screen.getByText("This bike is already in the shop on J-000028.")).toBeInTheDocument();
    typeWork();
    for (const step of ["Step 4 of 5", "Step 5 of 5", "Review"]) {
      press("Next");
      expect(screen.getAllByText(step).length).toBeGreaterThan(0);
      expect(button("Create job")).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.getByText("This bike is already in the shop on J-000028.")).toBeInTheDocument();
  });

  it("says a refusal on the step it was asked on, or on the step of its field", async () => {
    openWizard({ customer: TAN, bike: MOULTON });
    typeWork();
    createWorkOrder.mockResolvedValueOnce({ ok: false, error: "No connection." });
    await createJob();
    expect(screen.getByRole("heading", { name: "Work" })).toBeInTheDocument();
    expect(screen.getAllByText("No connection.").map((el) => el.getAttribute("role"))).toContain(
      "alert",
    );
    createWorkOrder.mockResolvedValueOnce({
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: { bikeId: ["That bike belongs to someone else."] },
    });
    await createJob();
    expect(screen.getByRole("heading", { name: "Bike" })).toBeInTheDocument();
    expect(screen.getByText("That bike belongs to someone else.")).toBeInTheDocument();
  });
});

describe("IntakeWizard with a draft", () => {
  const onServices = (quantity: string): IntakeDraft => ({
    v: 2,
    staffId: ID(1),
    startedAt: new Date().toISOString(),
    workOrderId: ID(2),
    step: 4,
    customer: TAN,
    bike: { id: ID(4), shortId: "B-000001", title: "Brompton M6L" },
    requestedWork: "Creaking",
    intakeNotes: "",
    leadId: null,
    additionalIds: [],
    services: [{ lineId: ID(5), serviceId: labour.id, quantity }],
  });

  function openAtServices(quantity = "1") {
    saveDraft(onServices(quantity));
    openWizard();
    press("Continue");
    return screen.getByLabelText("Quantity of Labour, per hour") as HTMLInputElement;
  }

  /** One key after another, each added to what the field then holds. */
  function type(input: HTMLInputElement, keys: string) {
    fireEvent.change(input, { target: { value: "" } });
    for (const key of keys) fireEvent.change(input, { target: { value: input.value + key } });
  }

  it("offers it first, and starts in the search once it is discarded", () => {
    saveDraft(onServices("1"));
    openWizard();
    expect(screen.queryByRole("combobox")).toBeNull();
    press("Discard");
    expect(screen.getByRole("combobox")).toHaveFocus();
  });

  it("bills 1.5 hours as 1.5, on the way and in the job", async () => {
    const hours = openAtServices();
    type(hours, "1.5");
    expect(hours).toHaveValue("1.5");
    expect(screen.getAllByText("$90.00").length).toBeGreaterThan(0);
    expect(screen.queryByText("$900.00")).toBeNull();
    press("Next");
    expect(screen.getByText(/Labour, per hour × 1\.5/)).toBeInTheDocument();
    await createJob();
    expect(createWorkOrder).toHaveBeenCalledTimes(1);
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
