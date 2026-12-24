import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { QuoteAnswerRow } from "@/components/domain/quote-answer-row";
import type { PartRequestStatus, QuoteState } from "@/lib/indent";
import { describeEvent } from "@/lib/workshop-timeline";

const answered = (approved: number, declined: number) =>
  describeEvent({ type: "quote_answered", payload: { name: "Wei Tan", approved, declined } });

/**
 * The row, or null, for the last answer (after an older one that approved 5
 * items), the job's items and its newest quote as they are now.
 */
const row = (
  answer: [approved: number, declined: number] | null,
  items: PartRequestStatus[],
  state: QuoteState = "answered",
) => {
  const entries = [
    describeEvent({ type: "note_added", payload: { note: "Rang the customer" } }),
    ...(answer ? [answered(...answer), answered(5, 5)] : []),
  ];
  const panel = { requests: items.map((status) => ({ status })), quote: { state } };
  const { unmount } = render(<QuoteAnswerRow entries={entries} panel={panel} />);
  const link = screen.queryByRole("link");
  const shown = link && { text: link.textContent, href: link.getAttribute("href"), link };
  unmount();
  return shown;
};

describe("QuoteAnswerRow", () => {
  it("says the last answer until every approved item is ordered, fitted or cancelled", () => {
    const shown = row([2, 1], ["fitted", "approved", "declined"]);
    expect(shown).toMatchObject({
      text: "Customer answered the quote: 2 approved, 1 declined",
      href: "#indent-parts",
    });
    expect(shown?.link).toHaveClass("bg-done-soft");
    expect(row([2, 1], ["ordered", "fitted", "cancelled", "declined"])).toBeNull();
    // Another quote is out meanwhile: the approved item is still to be fitted.
    expect(row([2, 1], ["approved", "quoted"], "open")).not.toBeNull();
  });

  it("nothing approved: until the declined items are cancelled or another quote is sent", () => {
    const shown = row([0, 2], ["declined", "cancelled"]);
    expect(shown?.text).toBe("Customer answered the quote: 0 approved, 2 declined");
    expect(shown?.link).toHaveClass("bg-waiting-soft");
    expect(row([0, 2], ["cancelled", "proposed"])).toBeNull();
    expect(row([0, 2], ["declined", "quoted"], "open")).toBeNull();
  });

  it("goes back to an older answer whose approved item waits, once the newest leaves nothing", () => {
    expect(row([0, 1], ["approved", "declined"])?.text).toContain("0 approved, 1 declined");
    const older = row([0, 1], ["approved", "cancelled"]);
    expect(older?.text).toContain("5 approved, 5 declined");
    expect(older?.link).toHaveClass("bg-done-soft");
  });

  it("says nothing before the customer has answered", () => {
    expect(row(null, ["quoted"], "open")).toBeNull();
  });
});
