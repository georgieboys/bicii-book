// @vitest-environment node
/**
 * Workshop reads and the status change (src/lib/domain/workshop.ts): which
 * requests intake, a bike's and a customer's page and a status button make,
 * and what the staff member is told when the database refuses. The rules are
 * the database's (tests/db/work-orders.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getBike } from "@/lib/domain/bikes";
import { getCustomer } from "@/lib/domain/customers";
import { DomainError } from "@/lib/domain/errors";
import {
  customerBikesForIntake,
  intakePreset,
  listClosedJobsForBike,
  listClosedJobsForCustomer,
  searchIntakeOptions,
  setWorkOrderStatus,
} from "@/lib/domain/workshop";

import { fakeDatabase, type Answer, type Asked } from "./fake-database";

const JOB = "66666666-7777-4888-9999-000000000000";
const WEI = {
  id: "c1",
  first_name: "Wei",
  last_name: "Tan",
  display_name: null,
  email: null,
  phone: null,
  archived_at: null,
};
const ANA = { ...WEI, id: "c2", first_name: "Ana", last_name: "Lim" };
const YUKON = {
  id: "b1",
  short_id: "B-000001",
  brand: "Giant",
  model: "Yukon",
  variant: null,
  colour: "Red",
  open_jobs: [{ id: JOB, job_number: "J-000123" }],
};
const yukon = {
  id: "b1",
  shortId: "B-000001",
  title: "Giant Yukon",
  colour: "Red",
  openJob: { id: JOB, jobNumber: "J-000123" },
};

/** What leaves only the open ones of the embedded jobs, newest first. */
const openJobs = [
  ["not", "open_jobs.status", "in", "(collected,cancelled)"],
  ["order", "checked_in_at", { referencedTable: "open_jobs", ascending: false }],
];
/** What makes the embedded jobs the newest open one of each bike. */
const newestOpenJob = [...openJobs, ["limit", 1, { referencedTable: "open_jobs" }]];

describe("customerBikesForIntake", () => {
  it("reads the bikes with the job each is in the shop for in one request", async () => {
    const db = fakeDatabase(() => ({
      data: [YUKON, { ...YUKON, id: "b2", short_id: "B-000002", open_jobs: [] }],
    }));
    await expect(customerBikesForIntake(db.client, "c1")).resolves.toEqual([
      yukon,
      { ...yukon, id: "b2", shortId: "B-000002", openJob: null },
    ]);
    expect(db.names()).toEqual(["bikes"]);
    expect(db.asked[0].calls).toEqual(
      expect.arrayContaining([
        ["eq", "customer_id", "c1"],
        ["is", "archived_at", null],
        ...newestOpenJob,
      ]),
    );
  });
});

describe("searchIntakeOptions", () => {
  it("brings a bike's owner and open job, all bikes found in one request", async () => {
    const db = fakeDatabase(({ name }) => ({
      data:
        name === "staff_search"
          ? [
              { kind: "customer", id: "c1", title: "Wei Tan", subtitle: null },
              { kind: "bike", id: "b1", title: "Giant Yukon" },
              { kind: "bike", id: "b2", title: "Giant Yukon" },
            ]
          : [
              { ...YUKON, customer: WEI },
              { ...YUKON, id: "b2", customer: null },
            ],
    }));
    const wei = { id: "c1", label: "Wei Tan" };
    await expect(searchIntakeOptions(db.client, "wei")).resolves.toMatchObject([
      { kind: "customer", customer: wei, bike: null },
      { kind: "bike", description: "Owned by Wei Tan", customer: wei, bike: yukon },
      {
        kind: "bike",
        description: "Shop bike · no customer",
        customer: null,
        bike: { ...yukon, id: "b2" },
      },
    ]);
    expect(db.names()).toEqual(["staff_search", "bikes"]);
    expect(db.asked[1].calls).toEqual(
      expect.arrayContaining([["in", "id", ["b1", "b2"]], ...newestOpenJob]),
    );
  });
});

describe("intakePreset", () => {
  const preset = (bike: object | null, customer: object | null) => {
    const db = fakeDatabase(({ name }) => ({ data: name === "bikes" ? bike : customer }));
    return {
      db,
      get: (ids: { customerId: string | null; bikeId: string | null }) =>
        intakePreset(db.client, ids),
    };
  };

  it("asks for nothing without a preset", async () => {
    const { db, get } = preset(null, null);
    await expect(get({ customerId: null, bikeId: null })).resolves.toEqual({
      customer: null,
      bike: null,
      notice: null,
    });
    expect(db.asked).toEqual([]);
  });

  it("takes the bike's owner over another customer, with the bike's open job", async () => {
    const { db, get } = preset({ ...YUKON, archived_at: null, customer: WEI }, ANA);
    await expect(get({ customerId: "c2", bikeId: "b1" })).resolves.toEqual({
      customer: { id: "c1", label: "Wei Tan" },
      bike: yukon,
      notice: null,
    });
    expect(db.names()).toEqual(["bikes", "customers"]);
    expect(db.asked[0].calls).toEqual(expect.arrayContaining(newestOpenJob));
  });

  it("keeps the customer for a shop bike, and for a bike that is archived or unknown", async () => {
    const ana = { id: "c2", label: "Ana Lim" };
    const shop = preset({ ...YUKON, archived_at: null, customer: null }, ANA);
    await expect(shop.get({ customerId: "c2", bikeId: "b1" })).resolves.toEqual({
      customer: ana,
      bike: yukon,
      notice: null,
    });
    const archived = { ...YUKON, archived_at: "2026-01-01T00:00:00Z", customer: WEI };
    for (const bike of [archived, null]) {
      await expect(preset(bike, ANA).get({ customerId: "c2", bikeId: "b1" })).resolves.toEqual({
        customer: ana,
        bike: null,
        notice: null,
      });
    }
  });

  it("leaves out a bike whose owner is archived and says why; an archived customer is ignored", async () => {
    const gone = { ...WEI, archived_at: "2026-01-01T00:00:00Z" };
    const { get } = preset({ ...YUKON, archived_at: null, customer: gone }, gone);
    const result = await get({ customerId: "c1", bikeId: "b1" });
    expect(result).toMatchObject({ customer: null, bike: null });
    expect(result.notice).toContain("B-000001");
    expect(result.notice).toContain("Wei Tan");
  });
});

describe("the jobs on a bike's and a customer's page", () => {
  const row = {
    id: JOB,
    job_number: "J-000123",
    status: "in_progress",
    checked_in_at: "2026-10-04T02:00:00Z",
    completed_at: null,
    collected_at: null,
    requested_work: "Gears slipping\nand a noise at the back",
    lead_mechanic_id: "s1",
    bike: { short_id: "B-000001", brand: "Giant", model: "Yukon", variant: null },
  };
  const job = {
    id: JOB,
    jobNumber: "J-000123",
    status: "in_progress",
    checkedInAt: "2026-10-04T02:00:00Z",
    completedAt: null,
    collectedAt: null,
    summary: "Gears slipping",
    bikeTitle: "Giant Yukon",
    bikeShortId: "B-000001",
    leadName: "Marcus",
  };
  /** The staff names, no events, and `data` for the table that is asked for. */
  const database = (name: string, data: unknown) =>
    fakeDatabase((asked) => {
      if (asked.name === "staff_directory") return { data: [{ id: "s1", display_name: "Marcus" }] };
      return { data: asked.name === name ? data : [] };
    });

  it("reads the open jobs with the bike: no request more", async () => {
    const db = database("bikes", { ...YUKON, customer: null, open_jobs: [row] });
    await expect(getBike(db.client, "b1")).resolves.toMatchObject({
      shortId: "B-000001",
      openJobs: [job],
    });
    expect(db.names()).toEqual(["bikes", "bike_ownership_events", "staff_directory"]);
    expect(db.asked[0].calls).toEqual(expect.arrayContaining(openJobs));
  });

  it("reads the open jobs with the customer, on whichever bike", async () => {
    const db = database("customers", { ...WEI, bikes: [], open_jobs: [row] });
    await expect(getCustomer(db.client, "c1")).resolves.toMatchObject({
      label: "Wei Tan",
      openJobs: [job],
    });
    expect(db.names()).toEqual(["customers", "staff_directory"]);
    expect(db.asked[0].calls).toEqual(expect.arrayContaining(openJobs));
  });

  it("lists the closed ones apart, and says when there are more", async () => {
    const closed = { ...row, status: "collected", lead_mechanic_id: null };
    for (const [list, column] of [
      [listClosedJobsForBike, "bike_id"],
      [listClosedJobsForCustomer, "customer_id"],
    ] as const) {
      const db = database("work_orders", [closed, closed]);
      await expect(list(db.client, "x1", { limit: 1 })).resolves.toEqual({
        items: [{ ...job, status: "collected", leadName: null }],
        more: true,
      });
      expect(db.asked[0].calls).toEqual(
        expect.arrayContaining([
          ["eq", column, "x1"],
          ["in", "status", ["collected", "cancelled"]],
          ["order", "checked_in_at", { ascending: false }],
          ["limit", 2],
        ]),
      );
    }
  });
});

describe("setWorkOrderStatus", () => {
  const change = (
    answer: Answer,
    status: "cancelled" | "in_progress" | "completed" = "completed",
  ) => {
    const db = fakeDatabase((asked: Asked) => {
      expect(asked.name).toBe("set_work_order_status");
      return answer;
    });
    return {
      db,
      done: setWorkOrderStatus(db.client, { workOrderId: JOB, status, note: " Fixed " }),
    };
  };
  const refusal = (code: string, message: string): Answer => ({ error: { code, message } });
  const caught = async (answer: Answer, status?: "cancelled" | "in_progress" | "completed") =>
    (await change(answer, status).done.catch((e: unknown) => e)) as DomainError;

  it("is one call: the database checks the move under its own lock", async () => {
    const { db, done } = change({ data: { status: "completed" } });
    await expect(done).resolves.toEqual({ status: "completed" });
    expect(db.asked).toEqual([
      {
        name: "set_work_order_status",
        calls: [["rpc", { work_order_id: JOB, status: "completed", note: "Fixed" }]],
      },
    ]);
  });

  it("asks for the missing reason on the note, in the words for the move", async () => {
    const missing = refusal("P0001", "reason_required");
    const cancel = await caught(missing, "cancelled");
    expect(cancel).toBeInstanceOf(DomainError);
    expect(cancel.fieldErrors).toEqual({ note: ["Say why the job is being cancelled."] });
    const reopen = await caught(missing, "in_progress");
    expect(reopen.fieldErrors).toEqual({ note: ["Say why the job is being reopened."] });
  });

  it("says when the job is gone", async () => {
    const gone = await caught(refusal("P0002", "work order not found"));
    expect(gone).toBeInstanceOf(DomainError);
    expect(gone.message).toBe("That job no longer exists. Refresh and try again.");
  });

  it("leaves every other refusal to the shared wording", async () => {
    const lines = await caught(refusal("P0001", "work_order_has_lines"));
    expect(lines).not.toBeInstanceOf(DomainError);
    expect(lines).toMatchObject({ code: "P0001", message: "work_order_has_lines" });
  });
});
