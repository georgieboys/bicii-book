/**
 * The slot grid and the booking rules as data (SPEC §6, §27.1 "Appointment
 * capacity calculation"; PLAN D2, D37, D38): every case in
 * tests/fixtures/appointment-slot-cases.ts runs through
 * private.available_slots_at and private.appointment_slot_problem inside a
 * rolled-back owner transaction that sets exactly the case's schedule
 * (settings, weekly hours, closures, one fresh type, its appointments), so
 * the seed's schedule never changes a result. Step 3's TypeScript mirror
 * runs the same cases.
 *
 * private.available_slots_between answers a whole range in one statement
 * and does not call the booking check, so a week of awkward days holds the
 * two together: the list offers a start exactly when
 * private.appointment_slot_problem would accept the booking.
 */
import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";

import {
  problemCases,
  SETTINGS,
  slotCases,
  type ExpectedSlot,
  type SlotContext,
} from "../fixtures/appointment-slot-cases";
import { AUTH_USER, CUSTOMER, STAFF } from "../fixtures/ids";
import {
  addClosure,
  addDays,
  futureDay,
  insertAppointment,
  makeType,
  setHours,
  setSettings,
  sgt,
  standardSchedule,
} from "./appointment-fixtures";
import { customerClaims, linkCustomerLogin } from "./customer-fixtures";
import { actAs, asAnon, asStaff, connect, inTransaction, staffClaims } from "./harness";
import { makeCustomer, ownerMode } from "./workshop-fixtures";

let conn: pg.Client;

beforeAll(async () => {
  conn = await connect();
});

/** Applies a case's schedule as the owner; returns the fresh type's id. */
async function applyContext(tx: pg.Client, c: SlotContext): Promise<string> {
  await setSettings(tx, {
    timezone: c.settings.timezone,
    slotMinutes: c.settings.slotMinutes,
    capacityUnits: c.settings.capacityUnits,
    minNoticeMinutes: c.settings.minNoticeMinutes,
    horizonDays: c.settings.horizonDays,
  });
  await setHours(tx, c.hours);
  for (const closure of c.closures) await addClosure(tx, closure);
  const typeId = await makeType(tx, {
    durationMinutes: c.type.durationMinutes,
    capacityUnits: c.type.capacityUnits,
    public: c.type.public,
    active: c.type.active,
  });
  if (c.appointments.length > 0) {
    const customerId = await makeCustomer(tx);
    const holderType = await makeType(tx, { durationMinutes: 30 });
    for (const a of c.appointments) {
      await insertAppointment(tx, {
        customerId,
        typeId: holderType,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        capacityUnits: a.capacityUnits,
        status: a.status,
      });
    }
  }
  return typeId;
}

const SLOT_SQL = `
  select to_char(s.slot_start at time zone private.shop_timezone(), 'HH24:MI') as start,
         case when (s.slot_end at time zone private.shop_timezone())::date > $1::date then '24:00'
              else to_char(s.slot_end at time zone private.shop_timezone(), 'HH24:MI') end as "end",
         s.remaining_units as remaining
    from private.available_slots_at($1::date, $2::uuid, $3::timestamptz, $4::boolean) s
   order by s.slot_start`;

describe("D38 APPT-GRID: available slots (private.available_slots_at) for every slot case", () => {
  for (const c of slotCases) {
    it(c.name, async () => {
      await inTransaction(conn, async (tx) => {
        const typeId = await applyContext(tx, c);
        const { rows } = await tx.query<ExpectedSlot>(SLOT_SQL, [
          c.day,
          typeId,
          c.asOf,
          c.forStaff,
        ]);
        expect(rows).toEqual(c.expected);
      });
    });
  }
});

describe("D38 APPT-GRID: the first rule a booking breaks (private.appointment_slot_problem), in order", () => {
  for (const c of problemCases) {
    it(c.name, async () => {
      await inTransaction(conn, async (tx) => {
        await applyContext(tx, c);
        const { rows } = await tx.query<{ problem: string | null }>(
          "select private.appointment_slot_problem($1, $2, $3, null) as problem",
          [c.startsAt, c.endsAt, c.capacityUnits],
        );
        expect(rows[0].problem).toBe(c.expected);
      });
    });
  }

  it("every problem code and null are covered by the cases", () => {
    expect(new Set(problemCases.map((c) => c.expected))).toEqual(
      new Set([
        null,
        "appointment_slot_misaligned",
        "appointment_outside_hours",
        "appointment_closed",
        "appointment_capacity_exceeded",
      ]),
    );
  });
});

describe("a range of days in one statement (private.available_slots_between)", () => {
  type Offered = { day: string; start: number; end: number; remaining: number | null };

  /** Tuesday 10:15 in the shop: some of the day is over, or too soon to book online. */
  const AS_OF = sgt("2031-03-04", "10:15");
  const FROM = "2031-03-03"; // Monday
  const TO = "2031-03-09"; // Sunday

  /**
   * One week with every rule in play. Monday closed; Tuesday with two
   * overlapping closed blocks and full or half-full windows; Wednesday on
   * custom hours; Thursday in two touching stretches, its bookings
   * cancelled or missed; Friday opening off the grid and closing at 24:00,
   * with a closed block over midnight into Saturday, itself closed all day;
   * Sunday from midnight, with a three-hour booking and one that runs over
   * from Saturday (made before the hours changed). The horizon ends on
   * Thursday at 10:15, between two starts.
   */
  const WEEK_OF_EVERYTHING: Omit<SlotContext, "type"> = {
    settings: { ...SETTINGS, slotMinutes: 60, minNoticeMinutes: 120, horizonDays: 2 },
    hours: [
      { weekday: 0, opens: "00:00", closes: "12:00", active: true },
      { weekday: 1, opens: "09:00", closes: "18:00", active: false },
      { weekday: 2, opens: "09:00", closes: "18:00", active: true },
      { weekday: 3, opens: "09:00", closes: "18:00", active: true },
      { weekday: 4, opens: "09:00", closes: "13:00", active: true },
      { weekday: 4, opens: "13:00", closes: "18:00", active: true },
      { weekday: 5, opens: "10:15", closes: "24:00", active: true },
      { weekday: 6, opens: "09:00", closes: "18:00", active: true },
    ],
    closures: [
      { kind: "closed", startsAt: sgt("2031-03-04", "14:20"), endsAt: sgt("2031-03-04", "15:10") },
      { kind: "closed", startsAt: sgt("2031-03-04", "15:00"), endsAt: sgt("2031-03-04", "16:00") },
      {
        kind: "custom_hours",
        startsAt: sgt("2031-03-05", "00:00"),
        endsAt: sgt("2031-03-06", "00:00"),
        opens: "12:00",
        closes: "20:30",
      },
      { kind: "closed", startsAt: sgt("2031-03-07", "22:00"), endsAt: sgt("2031-03-08", "02:00") },
      { kind: "closed", startsAt: sgt("2031-03-08", "00:00"), endsAt: sgt("2031-03-09", "00:00") },
    ],
    appointments: (
      [
        ["2031-03-04 12:00", "2031-03-04 13:00", 1, "booked"],
        ["2031-03-04 13:00", "2031-03-04 14:00", 2, "confirmed"],
        ["2031-03-05 13:00", "2031-03-05 14:30", 1, "arrived"],
        ["2031-03-05 14:10", "2031-03-05 14:20", 1, "completed"],
        ["2031-03-06 10:00", "2031-03-06 11:00", 2, "cancelled"],
        ["2031-03-06 11:00", "2031-03-06 12:00", 2, "no_show"],
        ["2031-03-07 12:30", "2031-03-07 13:30", 1, "checked_in"],
        ["2031-03-08 23:00", "2031-03-09 01:00", 1, "booked"],
        ["2031-03-09 08:00", "2031-03-09 11:00", 2, "booked"],
      ] as const
    ).map(([from, to, capacityUnits, status]) => ({
      startsAt: sgt(from.slice(0, 10), from.slice(11)),
      endsAt: sgt(to.slice(0, 10), to.slice(11)),
      capacityUnits,
      status,
    })),
  };

  const rangeOf = (
    tx: pg.Client,
    from: string | null,
    to: string | null,
    typeId: string | null,
    asOf: string | null,
    forStaff: boolean | null,
  ): Promise<Offered[]> =>
    tx
      .query<{ day: string; slot_start: Date; slot_end: Date; remaining_units: number | null }>(
        `select to_char(s.slot_day, 'YYYY-MM-DD') as day, s.slot_start, s.slot_end, s.remaining_units
           from private.available_slots_between($1, $2, $3, $4, $5) s`,
        [from, to, typeId, asOf, forStaff],
      )
      .then(({ rows }) =>
        rows.map((r) => ({
          day: r.day,
          start: r.slot_start.getTime(),
          end: r.slot_end.getTime(),
          remaining: r.remaining_units,
        })),
      );

  for (const type of [
    { name: "a 45-minute type, shorter than the grid", durationMinutes: 45, capacityUnits: 1 },
    {
      name: "a 90-minute type of 2 units, over two windows",
      durationMinutes: 90,
      capacityUnits: 2,
    },
    { name: "a 4-hour type", durationMinutes: 240, capacityUnits: 1 },
  ]) {
    it(`offers exactly the starts the booking check accepts, over a week: ${type.name}`, async () => {
      await inTransaction(conn, async (tx) => {
        const typeId = await applyContext(tx, {
          ...WEEK_OF_EVERYTHING,
          type: { ...type, public: true, active: true },
        });
        // Every grid start of the week, asked one by one as booking does.
        const { rows: starts } = await tx.query<{
          day: string;
          starts: Date;
          ends: Date;
          problem: string | null;
        }>(
          `select to_char(g.day, 'YYYY-MM-DD') as day, g.starts, g.ends,
                  private.appointment_slot_problem(g.starts, g.ends, $4, null) as problem
             from (select d.day::date as day, a.starts, a.starts + make_interval(mins => $3) as ends
                     from generate_series($1::date, $2::date, interval '1 day') as d(day)
                    cross join generate_series(0, 23) as h(hour)
                    cross join lateral (select (d.day::date + make_interval(hours => h.hour))
                                               at time zone 'Asia/Singapore' as starts) a) g
            order by g.starts`,
          [FROM, TO, type.durationMinutes, type.capacityUnits],
        );
        expect(starts.length).toBe(7 * 24);
        const accepted = starts.filter((s) => s.problem === null);
        expect(new Set(starts.map((s) => s.problem)).size).toBeGreaterThanOrEqual(4);

        const asOf = Date.parse(AS_OF);
        const { minNoticeMinutes, horizonDays } = WEEK_OF_EVERYTHING.settings;
        const notice = asOf + minNoticeMinutes * 60_000;
        const horizon = asOf + horizonDays * 86_400_000;
        const seenBy = {
          // Staff: every accepted start whose slot has not ended.
          staff: accepted.filter((s) => s.ends.getTime() > asOf),
          // Everyone else: from the notice ahead to the horizon ahead (D37).
          public: accepted.filter(
            (s) => s.starts.getTime() >= notice && s.starts.getTime() <= horizon,
          ),
        };
        expect(seenBy.staff.length).toBeGreaterThan(seenBy.public.length);
        // The last of the public's starts is on the horizon's last day.
        expect(seenBy.public.at(-1)).toMatchObject({
          day: "2031-03-06",
          starts: new Date(sgt("2031-03-06", "10:00")),
        });

        for (const caller of ["staff", "public"] as const) {
          const offered = await rangeOf(tx, FROM, TO, typeId, AS_OF, caller === "staff");
          expect(offered.map(({ day, start, end }) => ({ day, start, end }))).toEqual(
            seenBy[caller].map((s) => ({
              day: s.day,
              start: s.starts.getTime(),
              end: s.ends.getTime(),
            })),
          );
          // remaining_units is the most units the check would still accept there.
          const { rows: limits } = await tx.query<{ fits: string | null; over: string | null }>(
            `select private.appointment_slot_problem(o.starts, o.ends, o.units, null) as fits,
                    private.appointment_slot_problem(o.starts, o.ends, o.units + 1, null) as over
               from unnest($1::timestamptz[], $2::timestamptz[], $3::int[]) as o(starts, ends, units)`,
            [
              offered.map((o) => new Date(o.start)),
              offered.map((o) => new Date(o.end)),
              offered.map((o) => o.remaining),
            ],
          );
          expect(limits.length).toBe(offered.length);
          expect(limits.filter((l) => l.fits !== null)).toEqual([]);
          expect(limits.filter((l) => l.over !== "appointment_capacity_exceeded")).toEqual([]);
        }
      });
    });
  }

  // A time the clocks skip reads as a later one: a window can end before it
  // starts (an hour skipped on a 30-minute grid), and a start can leave the
  // grid (half an hour skipped on a 60-minute one).
  for (const { timezone, day, slotMinutes } of [
    { timezone: "America/New_York", day: "2031-03-09", slotMinutes: 30 },
    { timezone: "America/New_York", day: "2031-11-02", slotMinutes: 30 },
    { timezone: "Australia/Lord_Howe", day: "2031-10-05", slotMinutes: 60 },
  ]) {
    it(`offers exactly the starts the check accepts when the clocks change: ${timezone}, ${day}`, async () => {
      await inTransaction(conn, async (tx) => {
        const typeId = await applyContext(tx, {
          settings: { ...SETTINGS, timezone, slotMinutes },
          hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
            weekday,
            opens: "00:00",
            closes: "24:00",
            active: true,
          })),
          closures: [],
          appointments: [],
          type: { durationMinutes: 60, capacityUnits: 1, public: true, active: true },
        });
        const [from, to] = [addDays(day, -1), addDays(day, 1)];
        const { rows: accepted } = await tx.query<{ day: string; starts: Date }>(
          `select to_char(d.day, 'YYYY-MM-DD') as day, a.starts
             from generate_series($1::date, $2::date, interval '1 day') as d(day)
            cross join generate_series(0, 1439, $3::int) as g(minute)
            cross join lateral (select (d.day::date + make_interval(mins => g.minute))
                                       at time zone $4 as starts) a
            where private.appointment_slot_problem(a.starts, a.starts + interval '1 hour', 1, null)
                  is null
            order by a.starts`,
          [from, to, slotMinutes, timezone],
        );
        expect(new Set(accepted.map((s) => s.day))).toEqual(new Set([from, day, to]));

        const asOf = `${addDays(from, -2)}T00:00:00Z`;
        const offered = await rangeOf(tx, from, to, typeId, asOf, true);
        expect(offered.map(({ day: d, start }) => ({ day: d, start }))).toEqual(
          accepted.map((s) => ({ day: s.day, start: s.starts.getTime() })),
        );
      });
    });
  }

  it("a range is its days one after another, and a day asked for alone is the same", async () => {
    await inTransaction(conn, async (tx) => {
      const typeId = await applyContext(tx, {
        ...WEEK_OF_EVERYTHING,
        type: { durationMinutes: 60, capacityUnits: 1, public: true, active: true },
      });
      for (const forStaff of [true, false]) {
        const week = await rangeOf(tx, FROM, TO, typeId, AS_OF, forStaff);
        expect(week.length).toBeGreaterThan(10);
        const days: Offered[] = [];
        for (let i = 0; i < 7; i += 1) {
          const day = addDays(FROM, i);
          const { rows } = await tx.query<{
            slot_start: Date;
            slot_end: Date;
            remaining_units: number;
          }>("select * from private.available_slots_at($1, $2, $3, $4)", [
            day,
            typeId,
            AS_OF,
            forStaff,
          ]);
          days.push(
            ...rows.map((r) => ({
              day,
              start: r.slot_start.getTime(),
              end: r.slot_end.getTime(),
              remaining: r.remaining_units,
            })),
          );
        }
        expect(days).toEqual(week);
      }
    });
  });

  it("D2: asks private.capacity_for_window about each window, so a later rule can vary it by time", async () => {
    await inTransaction(conn, async (tx) => {
      const typeId = await applyContext(tx, {
        ...WEEK_OF_EVERYTHING,
        settings: { ...WEEK_OF_EVERYTHING.settings, slotMinutes: 30 },
        closures: [],
        appointments: [
          {
            startsAt: sgt("2031-03-06", "15:30"),
            endsAt: sgt("2031-03-06", "16:00"),
            capacityUnits: 1,
            status: "booked",
          },
        ],
        type: { durationMinutes: 60, capacityUnits: 1, public: true, active: true },
      });
      // Nobody from 11:00 to 12:00, one mechanic until 15:00, then three.
      await tx.query(
        `create or replace function private.capacity_for_window(window_start timestamptz, window_end timestamptz)
         returns integer language sql stable set search_path = ''
         as $$
           select case when t.at < time '11:00' then 1 when t.at < time '12:00' then 0
                       when t.at < time '15:00' then 1 else 3 end
           from (select (capacity_for_window.window_start at time zone 'Asia/Singapore')::time as at) t;
         $$`,
      );
      const { rows } = await tx.query<ExpectedSlot>(SLOT_SQL, ["2031-03-06", typeId, AS_OF, true]);
      const slot = (start: string, end: string, remaining: number) => ({ start, end, remaining });
      expect(rows).toEqual([
        slot("09:00", "10:00", 1),
        slot("09:30", "10:30", 1),
        slot("10:00", "11:00", 1),
        // 10:30 to 11:30 have a window nobody works
        slot("12:00", "13:00", 1),
        slot("12:30", "13:30", 1),
        slot("13:00", "14:00", 1),
        slot("13:30", "14:30", 1),
        slot("14:00", "15:00", 1),
        slot("14:30", "15:30", 1),
        slot("15:00", "16:00", 2),
        slot("15:30", "16:30", 2),
        slot("16:00", "17:00", 3),
        slot("16:30", "17:30", 3),
        slot("17:00", "18:00", 3),
      ]);
    });
  });

  it("nothing for a missing day, type or instant, or a range that ends before it starts", async () => {
    await inTransaction(conn, async (tx) => {
      const typeId = await applyContext(tx, {
        ...WEEK_OF_EVERYTHING,
        type: { durationMinutes: 60, capacityUnits: 1, public: true, active: true },
      });
      expect(await rangeOf(tx, null, TO, typeId, AS_OF, true)).toEqual([]);
      expect(await rangeOf(tx, FROM, null, typeId, AS_OF, true)).toEqual([]);
      expect(await rangeOf(tx, FROM, TO, null, AS_OF, true)).toEqual([]);
      expect(await rangeOf(tx, FROM, TO, typeId, null, true)).toEqual([]);
      expect(await rangeOf(tx, FROM, TO, typeId, null, false)).toEqual([]);
      expect(await rangeOf(tx, TO, FROM, typeId, AS_OF, true)).toEqual([]);
      // Not told who asks: the public's answer.
      expect(await rangeOf(tx, FROM, TO, typeId, AS_OF, null)).toEqual(
        await rangeOf(tx, FROM, TO, typeId, AS_OF, false),
      );
    });
  });
});

describe("D37 APPT-SELF-BOOKING: public.available_slots is readable by everyone, units for staff only", () => {
  /** Standard schedule, one public and one staff-only type; returns them and the day. */
  async function setup(tx: pg.Client) {
    await standardSchedule(tx);
    const day = await futureDay(tx);
    const publicType = await makeType(tx, { durationMinutes: 60, public: true });
    const staffType = await makeType(tx, { durationMinutes: 60, public: false });
    const customerId = await makeCustomer(tx);
    const holder = await makeType(tx, { durationMinutes: 30 });
    await insertAppointment(tx, {
      customerId,
      typeId: holder,
      startsAt: sgt(day, "10:00"),
      endsAt: sgt(day, "10:30"),
      capacityUnits: 1,
    });
    return { day, publicType, staffType };
  }

  const slotsOf = (tx: pg.Client, day: string, typeId: string) =>
    tx
      .query<{ slot_start: Date; slot_end: Date; remaining_units: number | null }>(
        "select * from public.available_slots($1, $2)",
        [day, typeId],
      )
      .then((r) => r.rows);

  it("anonymous visitors see public types' times with remaining_units NULL, and nothing for a staff-only type", async () => {
    await inTransaction(conn, async (tx) => {
      const { day, publicType, staffType } = await setup(tx);
      await actAs(tx, { role: "anon" });
      const rows = await slotsOf(tx, day, publicType);
      expect(rows.length).toBe(17); // 09:00 .. 17:00, 60 minutes each
      expect(rows.every((r) => r.remaining_units === null)).toBe(true);
      expect(await slotsOf(tx, day, staffType)).toEqual([]);
    });
  });

  it("a signed-in customer sees the same as an anonymous visitor", async () => {
    await inTransaction(conn, async (tx) => {
      const { day, publicType, staffType } = await setup(tx);
      const auth = await linkCustomerLogin(tx, CUSTOMER.hafiz);
      await actAs(tx, customerClaims(auth));
      const rows = await slotsOf(tx, day, publicType);
      expect(rows.length).toBe(17);
      expect(rows.every((r) => r.remaining_units === null)).toBe(true);
      expect(await slotsOf(tx, day, staffType)).toEqual([]);
    });
  });

  it("staff see every active type with its remaining units", async () => {
    await inTransaction(conn, async (tx) => {
      const { day, publicType, staffType } = await setup(tx);
      await actAs(tx, staffClaims(AUTH_USER.mechanic2));
      const rows = await slotsOf(tx, day, publicType);
      expect(rows.map((r) => r.remaining_units)).toEqual([
        2, // 09:00
        1, // 09:30-10:30 overlaps 10:00
        1, // 10:00
        ...Array(14).fill(2),
      ]);
      expect((await slotsOf(tx, day, staffType)).length).toBe(17);
    });
  });

  it("a null day or type is 22004", async () => {
    await expect(
      asAnon(conn, (tx) =>
        tx.query("select * from public.available_slots(null, gen_random_uuid())"),
      ),
    ).rejects.toMatchObject({ code: "22004" });
    await expect(
      asStaff(conn, STAFF.admin, (tx) =>
        tx.query("select * from public.available_slots(current_date, null)"),
      ),
    ).rejects.toMatchObject({ code: "22004" });
  });

  it("the owner-run helpers stay private: anonymous and signed-in callers cannot reach them", async () => {
    for (const sql of [
      "select * from private.available_slots_at(current_date, gen_random_uuid(), now(), true)",
      "select * from private.available_slots_between(current_date, current_date, gen_random_uuid(), now(), true)",
      "select private.appointment_slot_problem(now(), now() + interval '30 minutes', 1, null)",
    ]) {
      await expect(asAnon(conn, (tx) => tx.query(sql))).rejects.toMatchObject({ code: "42501" });
      await expect(asStaff(conn, STAFF.admin, (tx) => tx.query(sql))).rejects.toMatchObject({
        code: "42501",
      });
    }
    await inTransaction(conn, async (tx) => {
      await ownerMode(tx);
      await expect(
        tx.query("select private.appointment_slot_problem(null, now(), 1, null)"),
      ).rejects.toMatchObject({ code: "22004" });
    });
  });
});
