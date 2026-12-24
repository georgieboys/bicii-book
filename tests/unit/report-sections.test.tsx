/** The parts of /reports whose columns or rows depend on the room or the day. */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BreakdownView, SeriesList } from "@/components/domain/reports/report-sections";
import type { BreakdownRow, SeriesBucket } from "@/lib/period-reports";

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

describe("SeriesList", () => {
  /** December's days, each with its number as the gross. */
  const month = Array.from({ length: 31 }, (_, i) => {
    const day = `2026-12-${String(i + 1).padStart(2, "0")}`;
    return { start: day, end: day, partial: false, saleTotal: `${i + 1}.00`, currency: "SGD" };
  }) as unknown as SeriesBucket[];
  const list = () => screen.getByRole("list", { name: "By bucket" });

  it("ends with today, and the longest bar is the best day so far", () => {
    render(<SeriesList buckets={month} grain="day" today="2026-12-24" showCosts={false} />);
    const rows = within(list()).getAllByRole("listitem");
    expect(rows).toHaveLength(24);
    expect(rows[23]).toHaveTextContent("Thu, 24 Dec$24.00");
    expect(rows[23].querySelector("[style]")).toHaveStyle({ width: "100.0%" });
    expect(list()).toHaveClass("lg:columns-2");
  });

  it("a week stays one column", () => {
    render(
      <SeriesList buckets={month.slice(20, 27)} grain="day" today="2026-12-24" showCosts={false} />,
    );
    expect(within(list()).getAllByRole("listitem")).toHaveLength(4);
    expect(list()).not.toHaveClass("lg:columns-2");
  });

  it("a week that has begun counts, though it ends later", () => {
    const week = { ...month[20], end: "2026-12-27" };
    render(<SeriesList buckets={[week]} grain="week" today="2026-12-24" showCosts={false} />);
    expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
  });
});
