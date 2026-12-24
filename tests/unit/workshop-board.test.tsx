/**
 * A row of the Jobs list, from what the database returns for a job
 * (listWorkOrders) to what the row says (JobRow).
 */
import { render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { JobRow } from "@/components/domain/workshop-board";
import { listWorkOrders } from "@/lib/domain/workshop";
import { DEFAULT_BOARD_FILTERS } from "@/lib/workshop";

import { fakeDatabase } from "./fake-database";

const NOW = new Date("2026-12-24T04:00:00Z");
const LEAD = "11111111-7777-4888-9999-000000000000";
const JOB = {
  id: "66666666-7777-4888-9999-000000000000",
  job_number: "J-000028",
  status: "awaiting_customer",
  checked_in_at: "2026-12-21T04:00:00Z",
  status_changed_at: "2026-12-22T04:00:00Z",
  requested_work: "Gears slipping, index both derailleurs \nRing first",
  lead_mechanic_id: LEAD,
  customer: { first_name: "Wei", last_name: "Tan", display_name: null, email: null, phone: null },
  bike: { short_id: "B-000004", brand: "Tern", model: "Verge D9", variant: null },
  approved: [],
};

/** The row's link for one open job, and what was asked of the database for it. */
const row = async (extra: object = {}) => {
  const db = fakeDatabase(({ name, calls }) => ({
    data:
      name === "staff_directory"
        ? [{ id: LEAD, display_name: "Nur Aisyah", active: true }]
        : // The open jobs; the closed ones are only counted.
          calls.some(([method]) => method === "not")
          ? [{ ...JOB, ...extra }]
          : [],
  }));
  const { sections } = await listWorkOrders(db.client, DEFAULT_BOARD_FILTERS, {
    me: async () => LEAD,
    now: NOW,
  });
  const [job] = sections.flatMap((s) => s.jobs);
  const { container } = render(
    <ul>
      <JobRow job={job} now={NOW} />
    </ul>,
  );
  return { link: within(container).getByRole("link"), asked: db.asked[0].calls };
};

describe("a row of the Jobs list", () => {
  it("says which bike, whose, how long, what is to be done and who leads it", async () => {
    const { link } = await row();
    expect(link).toHaveAttribute("href", `/jobs/${JOB.id}`);
    expect(link).toHaveTextContent(
      /^J-000028Waiting on customerTern Verge D9Wei TanAge 3 dGears slipping, index both derailleursNur Aisyah$/,
    );
  });

  it("marks a job without a lead, and one open for more than a week", async () => {
    const { link } = await row({ lead_mechanic_id: null, checked_in_at: "2026-12-10T04:00:00Z" });
    expect(link).toHaveTextContent("Unassigned");
    expect(link).toHaveTextContent("Overdue");
  });

  it("carries no more of the work than fits: the first line, 80 characters", async () => {
    expect((await row({ requested_work: "x".repeat(80) })).link).toHaveTextContent(/dx{80}Nur/);
    expect((await row({ requested_work: "x".repeat(81) })).link).toHaveTextContent(/dx{79}…Nur/);
  });

  it("marks an item the customer approved until it is ordered, fitted or cancelled", async () => {
    const approved = [{ id: "a" }];
    const { link, asked } = await row({ approved });
    expect(link).toHaveTextContent("Waiting on customerApproved, to fitTern");
    // In the same request, one item at most; a job without any stays (no !inner).
    expect(asked).toEqual(
      expect.arrayContaining([
        ["select", expect.stringContaining("approved:job_part_requests(id)"), {}],
        ["eq", "approved.status", "approved"],
        ["limit", 1, { referencedTable: "approved" }],
      ]),
    );
    // Completed before such items had to be settled first (R-082): nothing can be fitted.
    const done = await row({ approved, status: "completed" });
    expect(done.link).not.toHaveTextContent("Approved");
  });
});
