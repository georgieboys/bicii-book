/**
 * A customer's page that moved on under the button they pressed
 * (moved-on.tsx), and an answer sent to a quote that has one already.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const answerQuoteAction = vi.fn();
vi.mock("@/app/(customer)/quote/[token]/actions", () => ({
  answerQuoteAction: (...args: unknown[]) => answerQuoteAction(...args),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const ITEMS = ["i1", "i2"].map((id, i) => ({
  id,
  kind: "service" as const,
  description: ["Gear tune", "Wheel true"][i]!,
  quantity: "1.00",
  unitPrice: "25.00",
  lineTotal: "25.00",
}));

/** The page as a new tab has it, then as it is read again. */
async function tab() {
  vi.resetModules();
  const { QuoteForm } = await import("@/app/(customer)/quote/[token]/quote-form");
  const { ThankYou } = await import("@/app/(customer)/quote/[token]/thank-you");
  const { MovedOn } = await import("@/app/(customer)/moved-on");
  const { rerender } = render(<div />);
  return {
    async send(choice: "Approve" | "Decline") {
      rerender(<QuoteForm token="t" currency="SGD" total="50.00" items={ITEMS} />);
      for (const radio of screen.getAllByRole("radio", { name: choice })) fireEvent.click(radio);
      fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: "Ana Lim" } });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Send/ })));
    },
    answered: (approved: string[]) =>
      rerender(<ThankYou approved={approved}>Thank you, Ana Lim.</ThankYou>),
    notice: () => rerender(<MovedOn>This quote has expired.</MovedOn>),
  };
}

const late = () => screen.queryByText(/already answered, so the answer you just sent/);
const refused = (code: string) => ({
  ok: false,
  error: "This quote can no longer be answered.",
  code,
});

beforeEach(() => {
  answerQuoteAction.mockReset();
  refresh.mockReset();
});

describe("an answered quote", () => {
  it("thanks for the answer that was taken, with the focus on it", async () => {
    answerQuoteAction.mockResolvedValue({ ok: true, data: null });
    const page = await tab();
    await page.send("Approve");
    expect(refresh).toHaveBeenCalledOnce();
    page.answered(["i1", "i2"]);
    expect(screen.getByRole("status")).toHaveFocus();
    expect(late()).toBeNull();
  });

  it("says that another answer came too late", async () => {
    answerQuoteAction.mockResolvedValue(refused("quote_not_open"));
    const page = await tab();
    await page.send("Decline");
    page.answered(["i1", "i2"]);
    expect(screen.getByRole("status")).toHaveFocus();
    expect(late()).toBeVisible();
  });

  it("the same answer sent twice, because its reply was lost, is the one that stands", async () => {
    answerQuoteAction.mockResolvedValue(refused("quote_not_open"));
    const page = await tab();
    await page.send("Approve");
    page.answered(["i2", "i1"]);
    expect(late()).toBeNull();
  });

  it("a visit that sent nothing is thanked without the focus being moved", async () => {
    const page = await tab();
    page.answered(["i1"]);
    expect(screen.getByRole("status")).not.toHaveFocus();
    expect(late()).toBeNull();
  });
});

describe("a notice in place of the form", () => {
  it("takes the focus the button held", async () => {
    answerQuoteAction.mockResolvedValue(refused("quote_expired"));
    const page = await tab();
    await page.send("Approve");
    page.notice();
    expect(screen.getByText("This quote has expired.")).toHaveFocus();
  });
});
