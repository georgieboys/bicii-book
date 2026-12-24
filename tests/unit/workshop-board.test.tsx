import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { JobRow } from "@/components/domain/workshop-board";
import type { BoardJob } from "@/lib/domain/workshop";

const NOW = new Date("2026-12-24T04:00:00Z");

const job: BoardJob = {
  id: "66666666-7777-4888-9999-000000000000",
  jobNumber: "J-000028",
  status: "awaiting_customer",
  checkedInAt: "2026-12-21T04:00:00Z",
  statusChangedAt: "2026-12-22T04:00:00Z",
  customerLabel: "Priya Ramasamy",
  bikeTitle: "Tern Verge D9",
  bikeShortId: "B-000004",
  work: "Gears slipping, index both derailleurs",
  toFit: false,
  leadName: "Nur Aisyah",
};

const row = (extra: Partial<BoardJob> = {}) => {
  render(
    <ul>
      <JobRow job={{ ...job, ...extra }} now={NOW} />
    </ul>,
  );
  return screen.getByRole("link");
};

describe("JobRow", () => {
  it("says which bike, whose, how long, what is to be done and who leads it", () => {
    const link = row();
    expect(link).toHaveAttribute("href", `/jobs/${job.id}`);
    expect(link).toHaveTextContent(
      /^J-000028.*Tern Verge D9.*Priya Ramasamy.*Age 3 d.*Gears slipping, index both derailleurs.*Nur Aisyah$/,
    );
    expect(link).not.toHaveTextContent("Overdue");
    expect(link).not.toHaveTextContent("Approved");
  });

  it("marks a job without a lead, one open for more than a week, and one with approved items", () => {
    const link = row({ leadName: null, checkedInAt: "2026-12-10T04:00:00Z", toFit: true });
    expect(link).toHaveTextContent("Unassigned");
    expect(link).toHaveTextContent("Overdue");
    expect(link).toHaveTextContent("Approved, to fit");
  });
});
