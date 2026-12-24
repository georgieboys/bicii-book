// @vitest-environment node
/**
 * The reads behind the Appointments pages (src/lib/domain/appointments.ts):
 * the day and the week from one read of the schedule and one of the week's
 * appointments, and one appointment, which needs the schedule only while
 * the booking is live. The hours arithmetic itself is
 * tests/unit/appointment-slots.test.ts.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getAppointment, listSchedule } from "@/lib/domain/appointments";

import { fakeDatabase, type Asked } from "./fake-database";

const SETTINGS = {
  timezone: "Asia/Singapore",
  intake_slot_minutes: 60,
  intake_capacity_units: 2,
  booking_min_notice_minutes: 0,
  booking_horizon_days: 30,
};
/** Monday to Saturday, 10:00 to 18:00; closed on Sundays. */
const HOURS = [1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  opens_at: "10:00:00",
  closes_at: "18:00:00",
  active: true,
}));
/** Monday 14 and Tuesday 15 December 2026, the days after the week looked at. */
const STOCKTAKE = {
  id: "closure",
  kind: "closed",
  starts_at: "2026-12-13T16:00:00+00:00",
  ends_at: "2026-12-15T16:00:00+00:00",
  opens_at: null,
  closes_at: null,
  reason: "Stocktake",
};

const appointment = (id: string, startsAt: string, status = "confirmed") => ({
  id,
  starts_at: startsAt,
  ends_at: new Date(Date.parse(startsAt) + 3_600_000).toISOString(),
  status,
  source: "staff",
  capacity_units: 1,
  customer_note: null,
  internal_note: null,
  customer: {
    id: "c1",
    first_name: "Wei",
    last_name: "Tan",
    display_name: null,
    email: null,
    phone: "+6591234567",
  },
  bike: null,
  type: { id: "t1", name: "Service" },
  work_orders: [],
});

const rows = [
  // Wednesday 9 December: 11:00, 19:00 (after closing) and a cancelled 12:00.
  appointment("wed-11", "2026-12-09T03:00:00.000Z"),
  appointment("wed-12", "2026-12-09T04:00:00.000Z", "cancelled"),
  appointment("wed-19", "2026-12-09T11:00:00.000Z"),
  // Friday 11 December, 10:00.
  { ...appointment("fri-10", "2026-12-11T02:00:00.000Z"), customer_note: "Gears skip" },
];

const schedule = ({ name }: Asked) => {
  if (name === "shop_settings") return { data: SETTINGS };
  if (name === "shop_hours") return { data: HOURS };
  if (name === "closure_overrides") return { data: [STOCKTAKE] };
  if (name === "appointments") return { data: rows };
  throw new Error(`unexpected read of ${name}`);
};

describe("listSchedule", () => {
  it("reads the schedule once and the week's appointments once, for the week and the day", async () => {
    const db = fakeDatabase(schedule);
    const { week, day } = await listSchedule(db.client, "2026-12-09");
    expect(db.names().sort()).toEqual([
      "appointments",
      "closure_overrides",
      "shop_hours",
      "shop_settings",
    ]);
    const read = db.asked.find((a) => a.name === "appointments")!.calls;
    // Monday to Monday, Singapore midnight.
    expect(read).toContainEqual(["gte", "starts_at", "2026-12-06T16:00:00.000Z"]);
    expect(read).toContainEqual(["lt", "starts_at", "2026-12-13T16:00:00.000Z"]);

    expect(week.from).toBe("2026-12-07");
    expect(week.days.map((d) => [d.day, d.appointments.map((a) => a.id), d.scheduled])).toEqual([
      ["2026-12-07", [], 0],
      ["2026-12-08", [], 0],
      ["2026-12-09", ["wed-11", "wed-12", "wed-19"], 2],
      ["2026-12-10", [], 0],
      ["2026-12-11", ["fri-10"], 1],
      ["2026-12-12", [], 0],
      ["2026-12-13", [], 0],
    ]);
    expect(week.days[2].counts).toMatchObject({ expected: 2, cancelled: 1 });
    // The rows print the notes, so the list carries their words.
    expect(week.days[4].appointments[0]).toMatchObject({
      customerNote: "Gears skip",
      internalNote: null,
    });

    expect(day.day).toBe("2026-12-09");
    expect(day.appointments.map((a) => [a.id, a.scheduleWarning])).toEqual([
      ["wed-11", null],
      ["wed-12", null],
      ["wed-19", "outside_hours"],
    ]);
    expect(day.stretches).toEqual([{ opens: "10:00", closes: "18:00" }]);
    // Only the day's own bookings fill its windows, and a cancelled one none.
    expect(day.windows.filter((w) => w.used > 0).map((w) => w.used)).toEqual([1, 1]);
    expect(day.nextOpenDay).toBeNull();
  });

  it("looks past the end of the week for a closed day's next open day", async () => {
    const db = fakeDatabase(schedule);
    const { day } = await listSchedule(db.client, "2026-12-13");
    expect(day).toMatchObject({
      closedAllDay: true,
      closedReason: "Not open on Sundays",
      // Monday and Tuesday are the stocktake.
      nextOpenDay: "2026-12-16",
    });
    const closures = db.asked.find((a) => a.name === "closure_overrides")!.calls;
    expect(closures).toContainEqual(["lt", "starts_at", "2026-12-27T16:00:00.000Z"]);
    expect(closures).toContainEqual(["gt", "ends_at", "2026-12-06T16:00:00.000Z"]);
  });
});

describe("getAppointment", () => {
  const detail = (status: string) => ({
    ...appointment("a1", "2026-12-09T11:00:00.000Z", status),
    cancellation_reason: null,
    cancelled_via: null,
    created_at: "2026-12-01T00:00:00Z",
    confirmed_at: null,
    arrived_at: null,
    checked_in_at: null,
    completed_at: null,
    no_show_at: null,
    cancelled_at: null,
  });
  const answer =
    (status: string) =>
    (asked: Asked): { data: unknown } => {
      if (asked.name === "appointments") return { data: detail(status) };
      if (asked.name === "appointment_events" || asked.name === "staff_directory") {
        return { data: [] };
      }
      return schedule(asked);
    };

  it("warns about a live booking outside the opening hours", async () => {
    const db = fakeDatabase(answer("confirmed"));
    await expect(getAppointment(db.client, "a1")).resolves.toMatchObject({
      id: "a1",
      scheduleWarning: "outside_hours",
    });
    expect(db.names()).toContain("shop_hours");
  });

  it("does not read the schedule for a booking that is over", async () => {
    for (const status of ["completed", "cancelled", "no_show"]) {
      const db = fakeDatabase(answer(status));
      await expect(getAppointment(db.client, "a1")).resolves.toMatchObject({
        status,
        scheduleWarning: null,
      });
      expect(db.names().sort()).toEqual(["appointment_events", "appointments", "staff_directory"]);
    }
  });
});
