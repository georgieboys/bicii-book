// @vitest-environment node
/**
 * "Take this job" (takeJob, src/lib/domain/workshop.ts) only ever takes a job
 * nobody else leads, however old the page it is pressed on: the lead is paid
 * for the service (D276).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { takeJob } from "@/lib/domain/workshop";

import { fakeDatabase } from "./fake-database";

const JOB = "66666666-7777-4888-9999-000000000000";

/** Nur takes a job that `lead` leads by now. */
const take = async (lead: string | null) => {
  const db = fakeDatabase(({ name }) => ({
    data: name === "work_orders" ? { lead_mechanic_id: lead } : { role: "lead" },
  }));
  return { ...(await takeJob(db.client, { workOrderId: JOB, staffId: "nur" })), db };
};

describe("takeJob", () => {
  it("makes the person the lead, also when a first press already did", async () => {
    for (const lead of [null, "nur"]) {
      const { taken, db } = await take(lead);
      expect(taken).toBe(true);
      expect(db.asked.at(-1)).toEqual({
        name: "assign_staff",
        calls: [["rpc", { work_order_id: JOB, staff_id: "nur", role: "lead" }]],
      });
    }
  });

  it("leaves the job with a colleague who took it since the page was read", async () => {
    const { taken, db } = await take("marcus");
    expect(taken).toBe(false);
    expect(db.names()).toEqual(["work_orders"]);
  });
});
