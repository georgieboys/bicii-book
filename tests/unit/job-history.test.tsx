/** The jobs on a bike's and a customer's page (src/components/domain/job-history.tsx). */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { InTheShop, JobHistoryList } from "@/components/domain/job-history";
import type { HistoryJob } from "@/lib/domain/workshop";

const job = (n: number, over: Partial<HistoryJob> = {}): HistoryJob => ({
  id: `job-${n}`,
  jobNumber: `J-00000${n}`,
  status: "in_progress",
  checkedInAt: "2026-10-04T02:00:00Z",
  completedAt: null,
  collectedAt: null,
  summary: "Gears slipping",
  bikeTitle: "Giant TCR",
  bikeShortId: "B-000006",
  leadName: "Marcus Tan",
  ...over,
});

describe("InTheShop", () => {
  it("is not there while nothing is in the shop", () => {
    const { container } = render(<InTheShop jobs={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens each job, with its status, its dates and its lead", () => {
    render(
      <InTheShop
        jobs={[
          job(4),
          job(2, { status: "completed", completedAt: "2026-10-05T02:00:00Z", leadName: null }),
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "In the shop" })).toBeInTheDocument();
    const [first, second] = within(screen.getByRole("list", { name: "In the shop" })).getAllByRole(
      "link",
    );
    expect(first).toHaveAttribute("href", "/jobs/job-4");
    expect(first).toHaveTextContent("J-000004");
    expect(first).toHaveTextContent("In progress");
    expect(first).toHaveTextContent("Gears slipping");
    expect(first).toHaveTextContent("lead Marcus Tan");
    expect(first).not.toHaveTextContent("Giant TCR");
    expect(second).toHaveTextContent("Completed");
    expect(second).toHaveTextContent("no lead");
  });

  it("names the bike on a customer's page", () => {
    render(<InTheShop jobs={[job(4)]} showBike />);
    expect(screen.getByRole("link")).toHaveTextContent("Giant TCR");
  });
});

describe("JobHistoryList", () => {
  const jobs = [9, 8, 7, 6, 5, 4, 3].map((n) => job(n));
  const numbers = (list: string) =>
    within(screen.getByRole("list", { name: list }))
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));

  it("shows five and keeps the rest, in order, behind a line that says how many", () => {
    const { container } = render(<JobHistoryList label="Service history" jobs={jobs} />);
    expect(numbers("Service history")).toEqual([9, 8, 7, 6, 5].map((n) => `/jobs/job-${n}`));
    expect(screen.getByText("Show 2 more")).toBeInTheDocument();
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    expect(numbers("More jobs")).toEqual(["/jobs/job-4", "/jobs/job-3"]);
  });

  it("folds nothing while five are all there is", () => {
    const { container } = render(<JobHistoryList label="Service history" jobs={jobs.slice(2)} />);
    expect(numbers("Service history")).toHaveLength(5);
    expect(container.querySelector("details")).toBeNull();
  });
});
