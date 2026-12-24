import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { startTransition, use, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setWorkOrderStatus = vi.fn();
const voidLine = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  setWorkOrderStatus: (...args: unknown[]) => setWorkOrderStatus(...args),
  voidLine: (...args: unknown[]) => voidLine(...args),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/app/(staff)/jobs/indent-actions", () => ({
  cancelPartRequestAction: vi.fn(),
  fitPartRequestAction: vi.fn(),
  fitPartBoughtOutsideAction: vi.fn(),
}));

import { JobStatusActions } from "@/components/domain/job-status-actions";
import type { SettleContext } from "@/components/domain/settle-items-sheet";
import { ToastProvider } from "@/components/ui/toast";
import { CONFIRM_GUARD_MS } from "@/components/ui/use-armed";
import type { PartRequest } from "@/lib/domain/indent";
import type { Line } from "@/lib/domain/lines";
import { collectedNotes } from "@/lib/payments";
import type { WorkOrderStatus } from "@/lib/workshop";

beforeEach(() => {
  setWorkOrderStatus.mockReset();
  setWorkOrderStatus.mockResolvedValue({ ok: true, data: null });
  voidLine.mockReset();
  voidLine.mockResolvedValue({ ok: true, data: null });
  refresh.mockReset();
});

const brakePad: PartRequest = {
  id: "00000000-0000-4000-8000-0000000000a1",
  kind: "part",
  status: "approved",
  description: "Brake pad",
  quantity: "1.00",
  unitSalePrice: "2.00",
  lineTotal: "2.00",
  currency: "SGD",
  productId: "00000000-0000-4000-8000-0000000000b1",
  serviceId: null,
  cancelReason: null,
  lineId: null,
  order: null,
};

const chainLine: Line = {
  id: "00000000-0000-4000-8000-0000000000c1",
  type: "inventory",
  description: "Chain",
  quantity: "2.00",
  unitSalePrice: "40.00",
  saleTotal: "80.00",
  currency: "SGD",
  createdAt: "2026-10-15T02:00:00Z",
  createdByName: "Marcus Tan",
  voided: null,
  costPending: false,
  part: {
    productId: "00000000-0000-4000-8000-0000000000b2",
    unitId: null,
    shortId: "P-000002",
    quantity: 2,
    locationId: null,
    locationName: "Shop floor",
    onHandAtLocation: 5,
  },
};

const settleWith = (items: PartRequest[], extra: Partial<SettleContext> = {}): SettleContext => ({
  items,
  lines: [],
  indentLines: {},
  quote: null,
  quotedItems: 0,
  purchaseData: false,
  canOrder: false,
  defaultLocationName: "Shop floor",
  deposits: [],
  ...extra,
});

const withItems = (status: WorkOrderStatus, settle: SettleContext) => (
  <ToastProvider>
    <JobStatusActions
      workOrderId="00000000-0000-4000-8000-000000000001"
      jobNumber="J-000123"
      customerLabel="Priya Raman"
      status={status}
      settle={settle}
    />
  </ToastProvider>
);

/** The job page as Next refreshes it: the old one stays until `answer()` brings the new one. */
let answer: (settle: SettleContext) => void;
function StalePage({ settle }: { settle: SettleContext }) {
  const [page, setPage] = useState<SettleContext | Promise<SettleContext>>(settle);
  useEffect(() => {
    refresh.mockImplementation(() =>
      startTransition(() => setPage(new Promise<SettleContext>((r) => (answer = r)))),
    );
  }, []);
  return withItems("in_progress", page instanceof Promise ? use(page) : page);
}

const TOTALS = {
  currency: "SGD",
  netPaid: "60.00",
  netPaidOnline: "60.00",
  paidAtCounter: "0.00",
  processingOnline: "0.00",
  balanceDue: "85.00",
  paidAhead: "0.00",
};
const UNPAID = { ...TOTALS, netPaid: "0.00", netPaidOnline: "0.00", balanceDue: "145.00" };

const ui = (status: WorkOrderStatus, emptyBill = false) => (
  <ToastProvider>
    <JobStatusActions
      workOrderId="00000000-0000-4000-8000-000000000001"
      jobNumber="J-000123"
      customerLabel="Priya Raman"
      status={status}
      emptyBill={emptyBill}
    />
  </ToastProvider>
);

/** A job ready for collection and its money, as work_order_payment_totals has it. */
const withTotals = (totals: Parameters<typeof collectedNotes>[0]) => (
  <ToastProvider>
    <JobStatusActions
      workOrderId="00000000-0000-4000-8000-000000000001"
      jobNumber="J-000123"
      customerLabel="Priya Raman"
      status="ready_for_collection"
      collectedNotes={collectedNotes(totals)}
    />
  </ToastProvider>
);

describe("JobStatusActions", () => {
  it("keeps the one-tap row disabled for a moment after each status change (double tap)", async () => {
    const { rerender } = render(ui("in_progress"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Complete" })).toBeEnabled());

    // The page refreshes with the next status: its first button is where
    // the finger was, and must not take the second tap.
    rerender(ui("completed"));
    expect(screen.getByRole("button", { name: "Ready for collection" })).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Ready for collection" })).toBeEnabled(),
    );
  });

  it("never marks a job collected in one tap: it confirms, naming the job and the customer", async () => {
    render(ui("ready_for_collection"));
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    expect(setWorkOrderStatus).not.toHaveBeenCalled();

    const group = screen.getByRole("group", { name: "Mark J-000123 collected by Priya Raman?" });
    expect(within(group).getByRole("button", { name: "Back" })).toHaveFocus();
    const confirm = within(group).getByRole("button", { name: "Mark collected" });
    expect(confirm).toBeDisabled();
    await waitFor(() => expect(confirm).toBeEnabled());
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(setWorkOrderStatus).toHaveBeenCalledWith({
      workOrderId: "00000000-0000-4000-8000-000000000001",
      status: "collected",
    });
  });

  it("says what the customer already paid, so staff take only what is left (D154, D161)", async () => {
    const { unmount } = render(withTotals(TOTALS));
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    const group = screen.getByRole("group", { name: "Mark J-000123 collected by Priya Raman?" });
    expect(group).toHaveTextContent("$60.00 was paid online. Take only $85.00.");
    unmount();

    const second = render(
      withTotals({
        ...TOTALS,
        netPaid: "120.00",
        netPaidOnline: "120.00",
        balanceDue: "0.00",
        paidAhead: "35.00",
      }),
    );
    const again = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    expect(screen.getByRole("group")).toHaveTextContent(
      "$120.00 was paid online. That is $35.00 more than the job total; take nothing more.",
    );
    second.unmount();

    // A job paid only at the counter, with a payment Stripe is still confirming.
    render(
      withTotals({
        ...TOTALS,
        netPaid: "45.00",
        netPaidOnline: "0.00",
        paidAtCounter: "45.00",
        balanceDue: "100.00",
        processingOnline: "100.00",
      }),
    );
    const third = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(third).toBeEnabled());
    fireEvent.click(third);
    const group3 = screen.getByRole("group");
    expect(group3).toHaveTextContent("$45.00 was paid at the counter.");
    expect(group3).toHaveTextContent(
      "Stripe is still confirming $100.00 paid online, so $100.00 still to pay may already be covered. Press Check with Stripe before taking anything.",
    );
    // Never an amount to take while Stripe confirms: the customer may already have paid it.
    expect(group3).not.toHaveTextContent("Take only");
  });

  it("names no amount to take when the only money is still being confirmed by Stripe", async () => {
    render(withTotals({ ...UNPAID, balanceDue: "200.00", processingOnline: "150.00" }));
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    const group = screen.getByRole("group");
    expect(group).toHaveTextContent(
      "Stripe is still confirming $150.00 paid online, so $200.00 still to pay may already be covered. Press Check with Stripe before taking anything.",
    );
    expect(group).not.toHaveTextContent("Take only");
  });

  it("says take nothing on a job paid in full, never 'Take only $0.00.'", async () => {
    render(
      withTotals({
        ...TOTALS,
        netPaid: "135.00",
        netPaidOnline: "135.00",
        balanceDue: "0.00",
      }),
    );
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    const group = screen.getByRole("group");
    expect(group).toHaveTextContent(
      "$135.00 was paid online. Nothing is left to pay; take nothing.",
    );
    expect(group).not.toHaveTextContent("Take only");
  });

  it("says that nothing is on the bill once completed, by either way, and before Collected", async () => {
    const note = "Nothing is on its bill yet.";
    const first = render(ui("in_progress", true));
    const complete = screen.getByRole("button", { name: "Complete" });
    await waitFor(() => expect(complete).toBeEnabled());
    await act(async () => {
      fireEvent.click(complete);
    });
    expect(screen.getByText("J-000123: Completed")).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();
    first.unmount();

    const second = render(ui("in_progress", true));
    const change = async (to: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Change status" }));
      const sheet = screen.getByRole("dialog", { name: "Change status" });
      fireEvent.click(within(sheet).getByRole("radio", { name: to }));
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "Change status" }));
      });
      expect(screen.queryByRole("dialog")).toBeNull();
    };
    // Only a finished job needs its bill.
    await change("Waiting on parts");
    expect(screen.getByText("J-000123: Waiting on parts")).toBeInTheDocument();
    expect(screen.queryByText(note)).toBeNull();
    await change("Completed");
    expect(screen.getByText("J-000123: Completed")).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();
    second.unmount();

    render(ui("ready_for_collection", true));
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    expect(screen.getByRole("group")).toHaveTextContent(note);
  });

  it("says that nothing is recorded as paid and what to take, on both ways to Collected", async () => {
    const note = "Nothing is recorded as paid. Take $145.00.";
    render(withTotals(UNPAID));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const sheet = screen.getByRole("dialog", { name: "Change status" });
    expect(sheet).not.toHaveTextContent(note);
    fireEvent.click(within(sheet).getByRole("radio", { name: "Collected" }));
    expect(sheet).toHaveTextContent(note);
    fireEvent.click(within(sheet).getAllByRole("button", { name: "Close" })[0]);

    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    expect(screen.getByRole("group")).toHaveTextContent(note);
    expect(screen.getByRole("group")).not.toHaveTextContent("paid online");
    // Words only: Mark collected waits for nothing but its guard.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Mark collected" })).toBeEnabled(),
    );
  });

  it("Back leaves the job as it is", async () => {
    render(ui("ready_for_collection"));
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: "Collected…" })).toBeInTheDocument();
    expect(setWorkOrderStatus).not.toHaveBeenCalled();
  });
});

describe("Change status sheet", () => {
  it("chooses nothing for the user, and hides its submit while a cancel reason is open", async () => {
    render(ui("in_progress"));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const sheet = screen.getByRole("dialog", { name: "Change status" });

    expect(
      within(sheet)
        .getAllByRole("radio")
        .filter((r) => (r as HTMLInputElement).checked),
    ).toHaveLength(0);
    const submit = within(sheet).getByRole("button", { name: "Change status" });
    expect(submit).toBeDisabled();
    fireEvent.click(within(sheet).getByLabelText("Paused"));
    expect(submit).toBeEnabled();

    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel job…" }));
    expect(within(sheet).queryByRole("button", { name: "Change status" })).toBeNull();
    // Its own way back says what it does, beside the red "Cancel job".
    expect(within(sheet).getByRole("button", { name: "Keep job" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Cancel job" })).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole("button", { name: "Keep job" }));
    expect(within(sheet).getByRole("button", { name: "Change status" })).toBeInTheDocument();
  });

  it("reopens with a ready reason, nothing typed", async () => {
    render(ui("completed"));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const sheet = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Reopen job…" }));
    expect(within(sheet).getByRole("button", { name: "Completed by mistake" })).toHaveFocus();
    fireEvent.click(within(sheet).getByRole("button", { name: "More work found" }));
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20));
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Reopen job" }));
    });
    expect(setWorkOrderStatus).toHaveBeenCalledWith({
      workOrderId: "00000000-0000-4000-8000-000000000001",
      status: "in_progress",
      note: "More work found",
    });
  });

  it("says before a reopen that the customer's payment link stops", () => {
    const reopening = (hasLink: boolean) => {
      const { unmount } = render(
        <ToastProvider>
          <JobStatusActions
            workOrderId="00000000-0000-4000-8000-000000000001"
            jobNumber="J-000123"
            customerLabel="Priya Raman"
            status="completed"
            hasLink={hasLink}
          />
        </ToastProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Change status" }));
      const sheet = screen.getByRole("dialog", { name: "Change status" });
      fireEvent.click(within(sheet).getByRole("button", { name: "Reopen job…" }));
      const said = sheet.textContent;
      unmount();
      return said;
    };
    expect(reopening(true)).toContain(
      "the timeline keeps both. Its payment link is withdrawn: send a new one for the new total.",
    );
    expect(reopening(false)).not.toContain("payment link");
  });

  it("warns that Collected is final when it is picked", () => {
    render(ui("completed"));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const sheet = screen.getByRole("dialog", { name: "Change status" });
    expect(within(sheet).queryByText(/Collected is final/)).toBeNull();
    fireEvent.click(within(sheet).getByLabelText("Collected"));
    expect(within(sheet).getByText(/Collected is final/)).toBeInTheDocument();
    expect(within(sheet).queryByText(/paid online/)).toBeNull();
  });
});

/** Gives a reason and confirms past the reason step's double-tap guard. */
const confirmCancel = async (container: HTMLElement) => {
  fireEvent.change(within(container).getByRole("textbox", { name: /Why is this job/ }), {
    target: { value: "Customer withdrew" },
  });
  const later = Date.now() + 1_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(later);
  try {
    await act(async () => {
      fireEvent.click(within(container).getByRole("button", { name: "Cancel job" }));
    });
  } finally {
    clock.mockRestore();
  }
};

describe("settle before closing (D149b, D149c)", () => {
  it("Complete with approved items opens the checklist and changes nothing", async () => {
    render(withItems("in_progress", settleWith([brakePad])));
    const complete = screen.getByRole("button", { name: "Complete…" });
    await waitFor(() => expect(complete).toBeEnabled());
    fireEvent.click(complete);
    expect(setWorkOrderStatus).not.toHaveBeenCalled();
    const sheet = screen.getByRole("dialog", { name: "Before completing J-000123" });
    expect(sheet).toHaveTextContent("Fit or cancel each approved or ordered item first.");
    const item = within(sheet).getByRole("listitem", { name: "Brake pad" });
    expect(item).toHaveTextContent("1 × Brake pad · $2.00");
    expect(within(item).getByRole("button", { name: "Fit" })).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: /^Cancel item/ })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Complete job" })).toBeDisabled();
  });

  it("goes on once nothing is left: the list comes from the page", async () => {
    const { rerender } = render(withItems("in_progress", settleWith([brakePad])));
    const complete = screen.getByRole("button", { name: "Complete…" });
    await waitFor(() => expect(complete).toBeEnabled());
    fireEvent.click(complete);
    rerender(withItems("in_progress", settleWith([])));
    const sheet = screen.getByRole("dialog", { name: "Before completing J-000123" });
    expect(sheet).toHaveTextContent("All settled.");
    const go = within(sheet).getByRole("button", { name: "Complete job" });
    expect(go).toBeEnabled();
    await act(async () => {
      fireEvent.click(go);
    });
    expect(setWorkOrderStatus).toHaveBeenCalledWith({
      workOrderId: "00000000-0000-4000-8000-000000000001",
      status: "completed",
    });
  });

  it("the Change status sheet opens the same checklist for a move out of the open statuses", () => {
    render(withItems("in_progress", settleWith([brakePad])));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const sheet = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(sheet).getByLabelText("Completed"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Change status" }));
    expect(setWorkOrderStatus).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Before completing J-000123" })).toBeInTheDocument();
  });

  it("Cancel job offers Cancel item only, and its own Cancel job… waits for the list", () => {
    const ordered: PartRequest = {
      ...brakePad,
      id: "00000000-0000-4000-8000-0000000000a2",
      description: "Chain",
      status: "ordered",
      order: { purchaseOrderId: "po-1", poNumber: "PO-000012", arrived: false, locationId: null },
    };
    render(withItems("in_progress", settleWith([brakePad, ordered], { canOrder: true })));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const change = screen.getByRole("dialog", { name: "Change status" });
    expect(change).toHaveTextContent("cancel its approved and ordered indent items");
    fireEvent.click(within(change).getByRole("button", { name: "Cancel job…" }));
    const sheet = screen.getByRole("dialog", { name: "Before cancelling J-000123" });
    expect(sheet).toHaveTextContent(
      "Cancel each approved or ordered item first. A cancelled job can't keep items waiting.",
    );
    expect(within(sheet).queryByRole("button", { name: "Fit" })).toBeNull();
    expect(within(sheet).getAllByRole("button", { name: /^Cancel item/ })).toHaveLength(2);
    const chain = within(sheet).getByRole("listitem", { name: "Chain" });
    expect(chain).toHaveTextContent("Ordered · PO-000012 · Not arrived yet");
    expect(within(chain).getByRole("link", { name: "Open PO-000012" })).toHaveAttribute(
      "href",
      "/purchasing/orders/po-1",
    );
    expect(within(sheet).getByRole("button", { name: "Cancel job…" })).toBeDisabled();
    expect(setWorkOrderStatus).not.toHaveBeenCalled();
  });

  it("Cancel job lists the lines on the bill too, and is settled only without either", () => {
    const { rerender } = render(
      withItems("in_progress", settleWith([brakePad], { lines: [chainLine] })),
    );
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel job…" }));
    const sheet = screen.getByRole("dialog", { name: "Before cancelling J-000123" });
    expect(sheet).toHaveTextContent("Cancel each approved or ordered item and void each line");
    const bill = within(sheet).getByRole("list", { name: "On the bill" });
    expect(within(bill).getByRole("listitem", { name: "Chain" })).toHaveTextContent(
      "2 × Chain · $80.00",
    );

    // The item cancelled: a line still stops the cancel, so nothing says settled.
    rerender(withItems("in_progress", settleWith([], { lines: [chainLine] })));
    expect(sheet).toHaveTextContent("Void each line first.");
    expect(within(sheet).queryByRole("list", { name: "Items to settle" })).toBeNull();
    expect(sheet).not.toHaveTextContent("All settled.");
    expect(within(sheet).getByRole("button", { name: "Cancel job…" })).toBeDisabled();

    rerender(withItems("in_progress", settleWith([])));
    expect(sheet).toHaveTextContent("All settled.");
    expect(within(sheet).getByRole("button", { name: "Cancel job…" })).toBeEnabled();
  });

  it("Cancel job opens the checklist for lines alone, and voids one in it", async () => {
    render(withItems("in_progress", settleWith([], { lines: [chainLine] })));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel job…" }));
    const sheet = screen.getByRole("dialog", { name: "Before cancelling J-000123" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Void Chain" }));
    expect(sheet).toHaveTextContent("Voiding returns 2 to Shop floor");
    fireEvent.click(within(sheet).getByRole("button", { name: "Customer said no" }));
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20));
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Void line" }));
    });
    expect(voidLine).toHaveBeenCalledWith({
      lineId: chainLine.id,
      reason: "Customer said no",
    });
    expect(setWorkOrderStatus).not.toHaveBeenCalled();
  });

  it("the lines stop a cancel only: Complete goes on", async () => {
    render(withItems("in_progress", settleWith([], { lines: [chainLine] })));
    const complete = screen.getByRole("button", { name: "Complete" });
    await waitFor(() => expect(complete).toBeEnabled());
    await act(async () => {
      fireEvent.click(complete);
    });
    expect(setWorkOrderStatus).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a job completed before the guard: Collected lists the items, to reopen and fit or to cancel", async () => {
    render(withItems("completed", settleWith([brakePad])));
    const collected = screen.getByRole("button", { name: "Collected…" });
    expect(screen.getByRole("button", { name: "Ready for collection…" })).toBeInTheDocument();
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    expect(screen.queryByRole("group", { name: /Mark J-000123 collected/ })).toBeNull();
    const sheet = screen.getByRole("dialog", { name: "Before marking J-000123 collected" });
    expect(sheet).toHaveTextContent("Reopen the job with Change status to fit it, or cancel it.");
    expect(within(sheet).queryByRole("button", { name: "Fit" })).toBeNull();
    expect(within(sheet).getByRole("button", { name: /^Cancel item/ })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Collected…" })).toBeDisabled();
  });

  it("after the checklist, Collected… still asks for the confirmation", async () => {
    const { rerender } = render(withItems("ready_for_collection", settleWith([brakePad])));
    const collected = screen.getByRole("button", { name: "Collected…" });
    await waitFor(() => expect(collected).toBeEnabled());
    fireEvent.click(collected);
    rerender(withItems("ready_for_collection", settleWith([])));
    const sheet = screen.getByRole("dialog", { name: "Before marking J-000123 collected" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Collected…" }));
    expect(screen.queryByRole("dialog", { name: /Before marking/ })).toBeNull();
    expect(
      screen.getByRole("group", { name: "Mark J-000123 collected by Priya Raman?" }),
    ).toBeInTheDocument();
    expect(setWorkOrderStatus).not.toHaveBeenCalled();
  });

  it("names an open quote the move withdraws", async () => {
    render(
      withItems(
        "in_progress",
        settleWith([brakePad], {
          quote: {
            id: "q",
            state: "open",
            channel: "whatsapp",
            total: "27.00",
            currency: "SGD",
            sentAt: "2026-10-15T02:00:00Z",
            expiresAt: "2026-10-22T02:00:00Z",
            answeredAt: null,
            answeredName: null,
          },
          quotedItems: 2,
        }),
      ),
    );
    const complete = screen.getByRole("button", { name: "Complete…" });
    await waitFor(() => expect(complete).toBeEnabled());
    fireEvent.click(complete);
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /Completing the job withdraws the quote sent .*: the customer's link will say it was withdrawn, and its 2 items go back to Proposed\./,
    );
  });

  it("keeps the Change status note through the checklist and the Collected confirmation", async () => {
    const note = "Customer asked for a quick finish";
    const { rerender } = render(withItems("in_progress", settleWith([brakePad])));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    let change = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(change).getByLabelText("Completed"));
    fireEvent.change(within(change).getByRole("textbox", { name: "Note" }), {
      target: { value: note },
    });
    fireEvent.click(within(change).getByRole("button", { name: "Change status" }));
    rerender(withItems("in_progress", settleWith([])));
    const sheet = screen.getByRole("dialog", { name: "Before completing J-000123" });
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Complete job" }));
    });
    expect(setWorkOrderStatus).toHaveBeenCalledWith({
      workOrderId: "00000000-0000-4000-8000-000000000001",
      status: "completed",
      note,
    });

    // Collected: the note waits for the confirmation's Mark collected.
    setWorkOrderStatus.mockClear();
    rerender(withItems("ready_for_collection", settleWith([brakePad])));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    change = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(change).getByLabelText("Collected"));
    fireEvent.change(within(change).getByRole("textbox", { name: "Note" }), {
      target: { value: "Collected by her brother" },
    });
    fireEvent.click(within(change).getByRole("button", { name: "Change status" }));
    rerender(withItems("ready_for_collection", settleWith([])));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Before marking J-000123 collected" })).getByRole(
        "button",
        { name: "Collected…" },
      ),
    );
    const confirm = within(
      screen.getByRole("group", { name: "Mark J-000123 collected by Priya Raman?" }),
    ).getByRole("button", { name: "Mark collected" });
    await waitFor(() => expect(confirm).toBeEnabled());
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(setWorkOrderStatus).toHaveBeenCalledWith({
      workOrderId: "00000000-0000-4000-8000-000000000001",
      status: "collected",
      note: "Collected by her brother",
    });
  });

  it("drops the note when the checklist is left with Back", async () => {
    const { rerender } = render(withItems("in_progress", settleWith([brakePad])));
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const change = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(change).getByLabelText("Completed"));
    fireEvent.change(within(change).getByRole("textbox", { name: "Note" }), {
      target: { value: "Not this time" },
    });
    fireEvent.click(within(change).getByRole("button", { name: "Change status" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Before completing J-000123" })).getByRole(
        "button",
        { name: "Back" },
      ),
    );
    rerender(withItems("in_progress", settleWith([])));
    const complete = screen.getByRole("button", { name: "Complete" });
    await waitFor(() => expect(complete).toBeEnabled());
    await act(async () => {
      fireEvent.click(complete);
    });
    expect(setWorkOrderStatus).toHaveBeenCalledTimes(1);
    expect(setWorkOrderStatus.mock.calls[0][0]).toMatchObject({ status: "completed" });
    expect(setWorkOrderStatus.mock.calls[0][0].note).toBeUndefined();
  });

  it("a stale Cancel job refused for items says to cancel them, never to fit them", async () => {
    setWorkOrderStatus.mockResolvedValue({
      ok: false,
      error: "Fit or cancel the job's approved and ordered items first.",
      code: "work_order_has_unfitted_requests",
    });
    render(withItems("in_progress", settleWith([])));
    // Change status: the page showed nothing to settle.
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    const change = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(change).getByRole("button", { name: "Cancel job…" }));
    await confirmCancel(change);
    expect(refresh).toHaveBeenCalled();
    expect(await screen.findByText("Job not cancelled")).toBeInTheDocument();
    expect(
      screen.getByText("Cancel the job's approved and ordered items before cancelling it."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Fit or cancel the job's/)).toBeNull();
    const sheet = screen.getByRole("dialog", { name: "Before cancelling J-000123" });
    // The checklist's own Cancel job, still stale: the same sentence, in place.
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel job…" }));
    await confirmCancel(sheet);
    expect(setWorkOrderStatus).toHaveBeenCalledTimes(2);
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "Job not cancelled. Cancel the job's approved and ordered items before cancelling it.",
    );
    expect(screen.queryByText(/Fit or cancel the job's/)).toBeNull();
  });

  it("a stale Cancel job refused for a line opens the checklist with the line, never settled", async () => {
    setWorkOrderStatus.mockResolvedValue({
      ok: false,
      error: "Void the job's lines before cancelling it. Voiding a part returns it to stock.",
      code: "work_order_has_lines",
    });
    render(<StalePage settle={settleWith([])} />);
    const opener = screen.getByRole("button", { name: "Change status" });
    opener.focus();
    fireEvent.click(opener);
    const change = screen.getByRole("dialog", { name: "Change status" });
    fireEvent.click(within(change).getByRole("button", { name: "Cancel job…" }));
    await confirmCancel(change);
    // Said at once; the checklist waits for the fresh page.
    expect(screen.getByText(/^Void the job's lines before cancelling it\./)).toBeVisible();
    expect(screen.queryByText("All settled.")).toBeNull();
    await act(async () => answer(settleWith([], { lines: [chainLine] })));
    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveAccessibleName("Before cancelling J-000123");
    expect(within(sheet).getByRole("button", { name: "Void Chain" })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Back" }));
    expect(opener).toHaveFocus();
  });

  it("the checklist's own Cancel job, refused for a line added since, says so beside it", async () => {
    setWorkOrderStatus.mockResolvedValue({
      ok: false,
      error: "Void the job's lines before cancelling it. Voiding a part returns it to stock.",
      code: "work_order_has_lines",
    });
    render(<StalePage settle={settleWith([], { lines: [chainLine] })} />);
    fireEvent.click(screen.getByRole("button", { name: "Change status" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel job…" }));
    const sheet = screen.getByRole("dialog", { name: "Before cancelling J-000123" });
    // The line is voided, and somebody adds another meanwhile.
    await act(async () => refresh());
    await act(async () => answer(settleWith([])));
    expect(sheet).toHaveTextContent("All settled.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel job…" }));
    await confirmCancel(sheet);
    expect(within(sheet).queryByRole("alert")).toBeNull();
    expect(within(sheet).getByRole("button", { name: "Cancelling…" })).toBeDisabled();
    await act(async () => answer(settleWith([], { lines: [chainLine] })));
    expect(within(sheet).getByRole("alert")).toHaveTextContent(
      "Job not cancelled. Void the job's lines before cancelling it.",
    );
    expect(within(sheet).getByRole("button", { name: "Void Chain" })).toBeInTheDocument();
    expect(sheet).not.toHaveTextContent("All settled.");
  });

  it("a stale page refused by the database toasts, refreshes and opens the checklist", async () => {
    setWorkOrderStatus.mockResolvedValue({
      ok: false,
      error: "Fit or cancel the job's approved and ordered items first.",
      code: "work_order_has_unfitted_requests",
    });
    render(withItems("in_progress", settleWith([])));
    const complete = screen.getByRole("button", { name: "Complete" });
    await waitFor(() => expect(complete).toBeEnabled());
    await act(async () => {
      fireEvent.click(complete);
    });
    expect(setWorkOrderStatus).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalled();
    expect(await screen.findByText("Status not changed")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Before completing J-000123" })).toBeInTheDocument();
  });
});
