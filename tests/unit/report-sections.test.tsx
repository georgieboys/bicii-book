/** The parts of /reports whose columns or rows depend on the room or the day. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BreakdownView } from "@/components/domain/reports/report-sections";
import type { BreakdownRow } from "@/lib/period-reports";

const row = {
  key: "tyre",
  label: "Continental GP5000 700x28c tyre",
  detail: "P-000012",
  lineCount: 2,
  quantity: "2.00",
  saleTotal: "190.00",
  costTotal: "124.00",
  yieldTotal: "66.00",
  cultCommons: "19.80",
  afterCc: "46.20",
  currency: "SGD",
  href: "/reports/lines?by=product&key=tyre",
} as unknown as BreakdownRow;

const headings = (narrow: boolean) =>
  screen
    .getAllByRole("columnheader", { hidden: true })
    .filter((h) => !narrow || !h.classList.contains("hidden"))
    .map((h) => h.textContent);

describe("BreakdownView's table", () => {
  it("with costs, keeps the money where the room is short and drops the counts and After CC", () => {
    render(<BreakdownView rows={[row]} dimension="product" showCosts caption="By product" />);
    expect(headings(false)).toEqual([
      "Name",
      "Lines",
      "Qty",
      "Gross",
      "Cost",
      "Yield",
      "CCCult Commons",
      "After CC",
    ]);
    expect(headings(true)).toEqual(["Name", "Gross", "Cost", "Yield", "CCCult Commons"]);
    // A cell goes with its heading.
    const cells = screen.getAllByRole("cell", { hidden: true });
    expect(cells.filter((c) => !c.classList.contains("hidden")).map((c) => c.textContent)).toEqual([
      "$190.00",
      "$124.00",
      "$66.00",
      "$19.80",
    ]);
  });

  it("without costs there is room for the counts everywhere", () => {
    render(
      <BreakdownView rows={[row]} dimension="product" showCosts={false} caption="By product" />,
    );
    expect(headings(true)).toEqual(["Name", "Lines", "Qty", "Gross"]);
  });
});
