/** The buttons on Payouts (src/components/domain/payouts/payout-controls.tsx). */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/app/(staff)/payouts/actions", () => ({
  recordPayoutAction: vi.fn(),
  reversePayoutAction: vi.fn(),
  setServicePayRuleAction: vi.fn(),
}));

import { RecordPayoutButton } from "@/components/domain/payouts/payout-controls";
import { ToastProvider } from "@/components/ui/toast";

const button = (amount: string) => (
  <ToastProvider>
    <RecordPayoutButton
      kind="cult_commons"
      month="2026-11"
      payeeLabel="Cult Commons"
      amount={amount}
      currency="SGD"
    />
  </ToastProvider>
);

it("is solid while something is owed, and an outline that still records when nothing is", () => {
  const { rerender } = render(button("1749.86"));
  expect(screen.getByRole("button", { name: "Record payment" })).toHaveClass("bg-ink");
  rerender(button(""));
  const quiet = screen.getByRole("button", { name: "Record payment" });
  expect(quiet).toHaveClass("border-2");
  expect(quiet).not.toHaveClass("bg-ink");
  fireEvent.click(quiet);
  expect(screen.getByLabelText(/^Amount paid/)).toHaveValue("");
});
