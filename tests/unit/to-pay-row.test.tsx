/**
 * What is left to pay on a finished job (ToPayRow; D154, D161e): the amount
 * with what was paid already, Record payment with that amount filled in,
 * "Paid in full" and "Nothing on the bill yet" without a button, and no
 * amount while Stripe is still confirming a payment or when the payments
 * could not be read.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const recordCounterPaymentAction = vi.fn();
vi.mock("@/app/(staff)/jobs/payment-actions", () => ({
  recordCounterPaymentAction: (...a: unknown[]) => recordCounterPaymentAction(...a),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { ToPayRow } from "@/components/domain/to-pay-row";
import { ToastProvider } from "@/components/ui/toast";
import type { JobPayments } from "@/lib/domain/payments";

const TOTALS: JobPayments["totals"] = {
  currency: "SGD",
  paidOnline: "0.00",
  refundedOnline: "0.00",
  netPaidOnline: "0.00",
  jobTotal: "250.00",
  balanceDue: "250.00",
  paidAhead: "0.00",
  heldOverTotal: "0.00",
  paidAtCounter: "0.00",
  netPaid: "0.00",
  processingOnline: "0.00",
};
const PAID = { ...TOTALS, balanceDue: "0.00", paidAtCounter: "250.00", netPaid: "250.00" };

const row = (totals: JobPayments["totals"] | null, emptyBill = false) => (
  <ToastProvider>
    <ToPayRow
      job={{
        id: "66666666-7777-4888-9999-000000000000",
        jobNumber: "J-000123",
        status: "completed",
        open: false,
        checkedInAt: "2026-10-01T01:00:00Z",
      }}
      payments={
        totals && {
          deposits: [],
          payments: [],
          counterPayments: [],
          link: null,
          issues: [],
          totals,
        }
      }
      emptyBill={emptyBill}
      canRecord
    />
  </ToastProvider>
);
const words = () => screen.getByText("To pay").parentElement;
const recordButton = () => screen.queryByRole("button", { name: "Record payment" });

it("says what is left to pay, and records it with the amount filled in", () => {
  render(row(TOTALS));
  expect(words()).toHaveTextContent(/^To pay\$250\.00$/);
  fireEvent.click(recordButton()!);
  const sheet = screen.getByRole("dialog", { name: "Record counter payment" });
  expect(within(sheet).getByRole("textbox", { name: /Amount/ })).toHaveValue("250.00");
});

it("names what was paid already and how", () => {
  const { rerender } = render(
    row({ ...TOTALS, balanceDue: "200.00", paidAtCounter: "50.00", netPaid: "50.00" }),
  );
  expect(words()).toHaveTextContent("To pay$200.00$50.00 paid at the counter");
  rerender(
    row({
      ...TOTALS,
      balanceDue: "150.00",
      netPaidOnline: "50.00",
      paidAtCounter: "50.00",
      netPaid: "100.00",
    }),
  );
  expect(words()).toHaveTextContent("$100.00 paid ($50.00 online, $50.00 at the counter)");
});

it("says a paid bill is paid, without a button; a bill of $0.00 is not 'paid'", () => {
  const { rerender } = render(row(PAID));
  expect(screen.getByText("Paid in full, $250.00")).toBeInTheDocument();
  expect(screen.getByText("$250.00 paid at the counter")).toBeInTheDocument();
  expect(recordButton()).toBeNull();
  rerender(row({ ...TOTALS, jobTotal: "0.00", balanceDue: "0.00" }));
  expect(words()).toHaveTextContent(/^To pay\$0\.00$/);
  expect(recordButton()).toBeNull();
});

it("says that nothing is on the bill, and what is held all the same", () => {
  const empty = { ...TOTALS, jobTotal: "0.00", balanceDue: "0.00" };
  const { rerender } = render(row(empty, true));
  expect(screen.getByText("Nothing on the bill yet")).toBeInTheDocument();
  expect(screen.queryByText("To pay")).toBeNull();
  expect(recordButton()).toBeNull();
  rerender(row({ ...empty, paidAhead: "50.00", paidAtCounter: "50.00", netPaid: "50.00" }, true));
  expect(screen.getByText("Nothing on the bill yet")).toBeInTheDocument();
  expect(screen.getByText("$50.00 paid at the counter")).toBeInTheDocument();
  // Only Stripe money being confirmed: nothing is paid yet.
  rerender(row({ ...empty, processingOnline: "50.00" }, true));
  expect(screen.getByText("Nothing on the bill yet").parentElement).toHaveTextContent(
    /^Nothing on the bill yet$/,
  );
});

it("names no amount to take while Stripe is still confirming a payment", () => {
  render(row({ ...TOTALS, processingOnline: "250.00" }));
  expect(screen.getByRole("link")).toHaveTextContent(
    "Stripe is still confirming $250.00 paid online, so $250.00 still to pay may already be covered. Press Check with Stripe before taking anything.",
  );
  expect(screen.getByRole("link")).toHaveAttribute("href", "#customer-payments");
  expect(screen.queryByText("To pay")).toBeNull();
  expect(recordButton()).toBeNull();
});

it("says that the payments could not be read, and reads the page again", () => {
  render(row(null));
  expect(
    screen.getByText("Couldn't load what is paid. Refresh before you take or give back money."),
  ).toBeInTheDocument();
  expect(screen.queryByText("To pay")).toBeNull();
  expect(recordButton()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("keeps the sheet's news of an online payment once the page says the bill is paid", async () => {
  recordCounterPaymentAction.mockResolvedValue({
    ok: true,
    data: { replayed: false, checkoutNote: "An online payment page may still be open." },
  });
  const { rerender } = render(row(TOTALS));
  fireEvent.click(recordButton()!);
  fireEvent.click(screen.getByRole("button", { name: "Record $250.00 cash…" }));
  const confirm = screen.getByRole("button", { name: "Record $250.00" });
  await waitFor(() => expect(confirm).toBeEnabled());
  await act(async () => {
    fireEvent.click(confirm);
  });
  rerender(row(PAID));
  expect(screen.getByText("Paid in full, $250.00")).toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "Counter payment recorded" })).toHaveTextContent(
    "An online payment page may still be open.",
  );
});
