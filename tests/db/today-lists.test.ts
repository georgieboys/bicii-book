/**
 * Today in two reads (ADR-031): public.today_lists, every list on the page
 * as one document, and public.today_dashboard, its figures.
 *
 * Each list is what its own function or view gives the same person, a list
 * that fails does not take the others with it, and a day's figures are the
 * same however many days are asked for.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { getTodayLists } from "@/lib/domain/today";

import { STAFF } from "../fixtures/ids";
import { appClient } from "./app-client";
import { createConsignor, intakeUnique, recordSale, staffWith } from "./consignment-fixtures";
import { createAuthUser, customerClaims } from "./customer-fixtures";
import {
  actAs,
  asAnon,
  asUser,
  connect,
  inTransaction,
  isolatedDatabase,
  rowsAsJson,
  scalar,
  type Claims,
  type Connection,
} from "./harness";
import {
  ADMIN,
  MANAGER,
  MECHANIC1,
  MECHANIC2,
  addStock,
  completeJob,
  makeProduct,
  newJob,
  readAsOwner,
} from "./inventory-fixtures";
import { COST_COLUMNS, FIN_COLUMNS, TEST_DAY } from "./reporting-fixtures";
import { addManualLine, failsWith, makeCustomer, ownerMode } from "./workshop-fixtures";

type Json = Record<string, unknown>;
type Lists = {
  day: string;
  entries: Json[] | null;
  adjustments: Json[];
  activity: Json[];
  week: Json[];
  arrivals: { expected: number; rows: Json[] };
  low_stock: { rows: Json[]; reorder: boolean };
  counter_review: { total: number; rows: Json[] } | null;
  to_pay: Json | null;
  owners: Json[] | null;
  my_pay: Json[];
  exceptions: { total: number; rows: Json[] };
};

type World = {
  buyer: Claims;
  receiver: Claims;
  reports: Claims;
  left: Claims;
  customer: Claims;
  consignorId: string;
  counterPayments: string[];
};

const ANY_DAY = ["entries", "adjustments", "activity", "week"];
const TODAY_ONLY = [
  "arrivals",
  "low_stock",
  "counter_review",
  "to_pay",
  "my_pay",
  "owners",
  "exceptions",
];

const lists = (tx: Connection, day: string | null = null) =>
  scalar<Lists>(tx, "select public.today_lists($1::date)", [day]);
const dayBefore = (tx: Connection, days: number) =>
  scalar<string>(
    tx,
    "select to_char((now() at time zone 'Asia/Singapore')::date - $1::int, 'YYYY-MM-DD')",
    [days],
  );

async function build(tx: Connection): Promise<World> {
  const buyer = await staffWith(tx, ["manage_purchasing"]);
  const receiver = await staffWith(tx, ["manage_consignments"]);
  const reports = await staffWith(tx, ["view_financial_reports"]);
  const left = await staffWith(tx, []);
  await tx.query("update public.staff set active = false where id = $1", [left.staffId]);
  const customer = customerClaims(await createAuthUser(tx, `c-${randomUUID()}@example.com`));

  // Seven customers expected today, one who has arrived and one who cancelled.
  const type = await scalar<string>(
    tx,
    "select id from public.appointment_types order by sort_order, name limit 1",
  );
  const statuses = ["booked", "confirmed", "booked", "confirmed", "booked", "confirmed", "booked"];
  const visitors: [string, string][] = [];
  for (const status of [...statuses, "arrived", "cancelled"]) {
    visitors.push([await makeCustomer(tx), status]);
  }
  // Past the shop's hours and capacity, which this test is not about.
  await tx.query("set local session_replication_role = replica");
  for (const [i, [customerId, status]] of visitors.entries()) {
    await tx.query(
      `insert into public.appointments
         (id, customer_id, appointment_type_id, starts_at, ends_at, capacity_units, source, status,
          cancelled_at, cancellation_reason, cancelled_via)
       select $1, $2, $3, t, t + interval '30 minutes', 1, 'staff', $4::public.appointment_status,
              case when $4 = 'cancelled' then now() end,
              case when $4 = 'cancelled' then 'Rain' end,
              case when $4 = 'cancelled' then 'staff'::public.appointment_source end
         from (select ((now() at time zone 'Asia/Singapore')::date + time '09:00')
                        at time zone 'Asia/Singapore' + $5::int * interval '10 minutes' as t) s`,
      // The last made comes first, so the order is not the order they were made in.
      [randomUUID(), customerId, type, status, visitors.length - i],
    );
  }
  await tx.query("set local session_replication_role = origin");

  // Eight products below their reorder point, by different shortfalls.
  const low: string[] = [];
  for (let i = 1; i <= 8; i++) low.push(await makeProduct(tx, { reorderPoint: 10 + i }));
  await actAs(tx, ADMIN);
  for (const id of low) await addStock(tx, id, 1);

  // A finished job, two counter payments a mechanic took, and one the admin did.
  const job = await newJob(tx);
  await tx.query("select public.assign_staff($1, $2, 'lead')", [job.id, STAFF.mechanic1]);
  await addManualLine(tx, { workOrderId: job.id, price: "90.00", cost: "10.00" });
  await completeJob(tx, job.id);
  const counterPayments: string[] = [];
  for (const [claims, amount] of [
    [MECHANIC2, "20.00"],
    [MECHANIC1, "15.00"],
    [ADMIN, "5.00"],
  ] as const) {
    await actAs(tx, claims);
    const id = randomUUID();
    await tx.query("select public.record_counter_payment($1, $2, null, $3, 'cash')", [
      id,
      job.id,
      amount,
    ]);
    if (claims !== ADMIN) counterPayments.push(id);
  }

  // A consigned bike sold and not settled; a pay rule for its month.
  await ownerMode(tx);
  const consignorId = await createConsignor(tx, { displayName: "Iris Consigns" });
  await actAs(tx, ADMIN);
  const bike = await intakeUnique(tx, { consignorId, agreed: "500.00", asking: "800.00" });
  await recordSale(tx, { lines: [{ inventory_unit_id: bike.inventory_unit_id! }] });
  await tx.query(
    `select public.set_service_pay_rule($1, 3000,
            date_trunc('month', now() at time zone 'Asia/Singapore')::date)`,
    [STAFF.mechanic1],
  );
  return {
    buyer: buyer.claims,
    receiver: receiver.claims,
    reports: reports.claims,
    left: left.claims,
    customer,
    consignorId,
    counterPayments,
  };
}

describe.skipIf(!isolatedDatabase())("Today in two reads (ADR-031)", () => {
  let conn: Connection;
  let w: World;

  beforeAll(async () => {
    conn = await connect();
    w = await inTransaction(conn, build, { commit: true });
  });

  const staff = () =>
    ({
      admin: ADMIN,
      manager: MANAGER,
      "mechanic with view_costs": MECHANIC1,
      "mechanic without exceptions": MECHANIC2,
      "mechanic with manage_purchasing": w.buyer,
      "mechanic with manage_consignments": w.receiver,
      "mechanic with view_financial_reports": w.reports,
    }) satisfies Record<string, Claims>;
  const each = async (fn: (tx: Connection, who: string) => Promise<void>) => {
    for (const [who, claims] of Object.entries(staff())) {
      await asUser(conn, claims, (tx) => fn(tx, who));
    }
  };

  describe("who may read them, and for which day", () => {
    it("active staff only", async () => {
      const calls = ["public.today_lists()", "public.today_dashboard()"];
      for (const call of calls) {
        await asAnon(conn, (tx) =>
          failsWith(tx, () => tx.query(`select ${call}`), { code: "42501" }),
        );
        for (const claims of [w.left, w.customer]) {
          await asUser(conn, claims, (tx) =>
            failsWith(tx, () => tx.query(`select ${call}`), { code: "42501" }),
          );
        }
      }
    });

    it("today or an earlier day", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        const tomorrow = await dayBefore(tx, -1);
        for (const call of ["public.today_lists($1::date)", "public.today_dashboard($1::date)"]) {
          await failsWith(tx, () => tx.query(`select ${call}`, [tomorrow]), {
            code: "P0001",
            message: "report_range_invalid",
          });
        }
      });
    });

    it("an earlier day has only the lists that belong to a day", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        const yesterday = await dayBefore(tx, 1);
        expect(Object.keys(await lists(tx, yesterday)).sort()).toEqual(["day", ...ANY_DAY].sort());
        const today = await dayBefore(tx, 0);
        const all = ["day", ...ANY_DAY, ...TODAY_ONLY].sort();
        expect(Object.keys(await lists(tx, today)).sort()).toEqual(all);
        expect(await lists(tx)).toMatchObject({ day: today });
      });
    });
  });

  it("a day's entries, adjustments, jobs and week are what their own functions give", async () => {
    await each(async (tx, who) => {
      // The seed has something on each of these days.
      for (const days of [0, 1, 2, 6, 9]) {
        const day = await dayBefore(tx, days);
        const got = await lists(tx, day);
        const own = (call: string) => rowsAsJson(tx, `select * from public.${call}`, [day]);
        const label = `${who}, ${days} days ago`;
        expect(got.day, label).toBe(day);
        expect(got.adjustments, label).toEqual(await own("stock_adjustments_on($1::date)"));
        expect(got.activity, label).toEqual(await own("work_order_activity_on($1::date)"));
        expect(got.week, label).toEqual(await own("daily_summary($1::date - 6, $1::date)"));
        expect(got.week, label).toHaveLength(7);
        const money = await scalar<boolean>(
          tx,
          "select private.has_permission('view_financial_reports')",
        );
        expect(got.entries, label).toEqual(
          money ? await own("financial_lines($1::date, $1::date)") : null,
        );
      }
    });
    await asUser(conn, ADMIN, async (tx) => {
      const today = await lists(tx);
      expect(today.activity.length).toBeGreaterThan(0);
      expect(today.entries!.length).toBeGreaterThan(0);
      expect(today.adjustments.length).toBeGreaterThan(0);
    });
  });

  it("have every key the app reads from them (app-client.ts)", async () => {
    await asUser(conn, ADMIN, async (tx) => {
      // The admin has every list today but service pay of their own, and none is empty here.
      const { myPay, ...today } = await getTodayLists(appClient(tx), null);
      expect(myPay).toBeNull();
      for (const [name, list] of Object.entries(today)) expect(list, name).not.toBeNull();
      expect(today.arrivals!.arrivals.length).toBeGreaterThan(0);
      expect(today.lowStock!.items.length).toBeGreaterThan(0);
      expect(today.counterReview!.rows.length).toBeGreaterThan(0);
      expect(today.owners!.consignors.length).toBeGreaterThan(0);
      expect(today.exceptions!.rows.length).toBeGreaterThan(0);
    });
    await each(async (tx, who) => {
      const { myPay } = await getTodayLists(appClient(tx), null);
      expect(myPay !== null, who).toBe(who === "mechanic with view_costs");
    });
  });

  it("arrivals: the next five of those still expected, and how many there are (D41)", async () => {
    await each(async (tx, who) => {
      const { arrivals } = await lists(tx);
      const expected = await rowsAsJson(
        tx,
        `select a.id, a.starts_at from public.appointments a
          where (a.starts_at at time zone 'Asia/Singapore')::date = (now() at time zone 'Asia/Singapore')::date
            and a.status in ('booked', 'confirmed')
          order by a.starts_at, a.created_at`,
      );
      expect(arrivals.expected, who).toBe(expected.length);
      expect(expected.length, who).toBeGreaterThanOrEqual(7);
      expect(
        arrivals.rows.map((r) => r.id),
        who,
      ).toEqual(expected.slice(0, 5).map((r) => r.id));
    });
  });

  it("low stock: the five largest shortfalls, and Reorder only for a buyer (D62)", async () => {
    await each(async (tx, who) => {
      const { low_stock } = await lists(tx);
      const all = await rowsAsJson(
        tx,
        "select * from reporting.low_stock order by shortfall desc, short_id",
      );
      expect(all.length, who).toBeGreaterThan(5);
      expect(low_stock.rows, who).toEqual(all.slice(0, 5));
      expect(low_stock.reorder, who).toBe(
        ["admin", "manager", "mechanic with manage_purchasing"].includes(who),
      );
    });
  });

  it("counter payments to review: for an admin or a manager, oldest first (D270, D272)", async () => {
    await each(async (tx, who) => {
      const { counter_review } = await lists(tx);
      if (!["admin", "manager"].includes(who)) {
        expect(counter_review, who).toBeNull();
        return;
      }
      expect(counter_review!.total, who).toBe(2);
      expect(counter_review!.rows.map((r) => r.id).sort(), who).toEqual(
        [...w.counterPayments].sort(),
      );
      expect(counter_review!.rows[0], who).toMatchObject({ currency: "SGD", method: "cash" });
    });
  });

  it("the month's transfers for an admin; who is owed for a consignment receiver (D276)", async () => {
    const byId = (rows: Json[]) => [...rows].sort((a, b) => (a.id! < b.id! ? -1 : 1));
    await each(async (tx, who) => {
      const { to_pay, owners } = await lists(tx);
      if (who === "admin") {
        const [total] = await rowsAsJson(
          tx,
          "select period_month as month, owed as total, currency from public.payout_summary() where party = 'total'",
        );
        expect(to_pay, who).toEqual(total);
      } else {
        expect(to_pay, who).toBeNull();
      }
      if (!["admin", "manager", "mechanic with manage_consignments"].includes(who)) {
        expect(owners, who).toBeNull();
        return;
      }
      const ledger = await readAsOwner(tx, () =>
        rowsAsJson(
          tx,
          `select consignor_id as id, display_name as name, outstanding,
                  awaiting_settlement_items as items
             from reporting.consignor_ledger where outstanding > 0 order by consignor_id`,
        ),
      );
      expect(byId(owners!), who).toEqual(ledger);
      expect(
        owners!.find((o) => o.id === w.consignorId),
        who,
      ).toMatchObject({
        name: "Iris Consigns",
        outstanding: 500,
        items: 1,
      });
    });
  });

  it("my pay is the caller's own (D277)", async () => {
    await each(async (tx, who) => {
      const { my_pay } = await lists(tx);
      expect(my_pay, who).toEqual(await rowsAsJson(tx, "select * from public.my_service_pay()"));
      if (who === "mechanic with view_costs") expect(my_pay.length).toBeGreaterThan(0);
    });
  });

  it("exceptions: the first twenty the caller may see, and how many in all (D108)", async () => {
    await inTransaction(conn, async (tx) => {
      await ownerMode(tx);
      await tx.query(
        `with p as (
           insert into public.products (name, tracking_type, default_sale_price, default_direct_cost)
           select 'Below zero ' || g, 'quantity', 1, 1 from generate_series(1, 25) g returning id
         )
         insert into public.inventory_movements (product_id, location_id, quantity_delta, movement_type, reason)
         select p.id, (select id from public.locations where active order by sort_order limit 1), -1,
                'stock_adjustment', 'Forced below zero by the test' from p`,
      );
      for (const [who, claims] of Object.entries(staff())) {
        await actAs(tx, claims);
        const { exceptions } = await lists(tx);
        const all = await rowsAsJson(tx, "select * from public.operational_exceptions(200)");
        expect(all.length, who).toBeGreaterThan(25);
        expect(exceptions, who).toEqual({ total: all.length, rows: all.slice(0, 20) });
        expect(
          all.every((r) => r.total_count === all.length),
          who,
        ).toBe(true);
        expect(await scalar(tx, "select exceptions_now from public.today_dashboard()"), who).toBe(
          all.length,
        );
      }
    });
  });

  it("a list that cannot be read says so, and the others still come", async () => {
    await inTransaction(conn, async (tx) => {
      await actAs(tx, ADMIN);
      const before = await lists(tx);
      await ownerMode(tx);
      await tx.query("alter function public.stock_adjustments_on(date) rename to gone");
      await actAs(tx, ADMIN);
      expect(await lists(tx)).toEqual({ ...before, adjustments: { error: "42883" } });
    });
  });

  it("who is owed is still there when the month's figures cannot be worked out", async () => {
    await inTransaction(conn, async (tx) => {
      await actAs(tx, ADMIN);
      const { owners } = await lists(tx);
      await ownerMode(tx);
      await tx.query("alter function private.payout_figures(date) rename to gone");
      await actAs(tx, ADMIN);
      expect(await lists(tx)).toMatchObject({ to_pay: { error: "42883" }, owners });
    });
  });

  it("a list that runs out of the caller's time leaves the ones read before it", async () => {
    await inTransaction(conn, async (tx) => {
      await actAs(tx, ADMIN);
      const { day, entries, adjustments } = await lists(tx);
      await ownerMode(tx);
      await tx.query(
        `alter function public.work_order_activity_on(date) rename to gone;
         create function public.work_order_activity_on(on_day date) returns table (slow text)
         language plpgsql as $$ begin perform pg_catalog.pg_sleep(20); end $$`,
      );
      await actAs(tx, ADMIN);
      await tx.query("set local statement_timeout = '2s'");
      const cut = await lists(tx);
      await tx.query("set local statement_timeout = 0");
      // And starts none after it: the time limit does not come a second time.
      expect(cut).toEqual({ day, entries, adjustments, activity: { error: "57014" } });
    });
  });

  describe("the figures of a day", () => {
    it("refuse a day without end, instead of counting to it", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        for (const day of ["-infinity", "infinity"]) {
          await failsWith(tx, () => tx.query("select * from public.daily_summary($1, $1)", [day]), {
            code: "22008",
          });
        }
        await failsWith(tx, () => tx.query("select * from public.today_dashboard('-infinity')"), {
          code: "22008",
        });
      });
    });

    it("are the same read alone or among others, before the first day and after today too", async () => {
      await each(async (tx, who) => {
        const range = await rowsAsJson(tx, "select * from public.daily_summary($1, $2)", [
          await dayBefore(tx, 14),
          await dayBefore(tx, -2),
        ]);
        expect(range, who).toHaveLength(17);
        for (const row of range) {
          expect(
            await rowsAsJson(tx, "select * from public.daily_summary($1, $1)", [row.day]),
            `${who} ${row.day}`,
          ).toEqual([row]);
        }
        // Nothing can have happened after today: no jobs, and no count of appointments or sales.
        expect(range.at(-1), who).toMatchObject({
          jobs_checked_in: 0,
          appointments_scheduled: null,
        });
        const [longAgo] = await rowsAsJson(tx, "select * from public.daily_summary($1, $1)", [
          TEST_DAY(1),
        ]);
        expect(longAgo, who).toMatchObject({
          jobs_checked_in: 0,
          appointments_scheduled: null,
          consignment_sales: null,
        });
      });
    });

    it("the dashboard's are the summary's, with money only for who may see it (D30)", async () => {
      await each(async (tx, who) => {
        for (const days of [0, 1, 6]) {
          const day = await dayBefore(tx, days);
          const [dashboard] = await rowsAsJson(tx, "select * from public.today_dashboard($1)", [
            day,
          ]);
          const [summary] = await rowsAsJson(tx, "select * from public.daily_summary($1, $1)", [
            day,
          ]);
          expect(dashboard, `${who}, ${days} days ago`).toMatchObject(summary);
          for (const column of FIN_COLUMNS) {
            expect(dashboard[column] === null, `${who} ${column}`).toBe(
              !dashboard.can_see_financials,
            );
          }
          for (const column of [...COST_COLUMNS, "stripe_fees", "shopify_fees"]) {
            expect(dashboard[column] === null, `${who} ${column}`).toBe(!dashboard.can_see_costs);
          }
        }
      });
    });

    it("come without the count of exceptions when it is not asked for", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        const [all] = await rowsAsJson(tx, "select * from public.today_dashboard()");
        const [without] = await rowsAsJson(
          tx,
          "select * from public.today_dashboard(with_exceptions => false)",
        );
        expect(all.exceptions_now).toBeGreaterThan(0);
        expect(without).toEqual({ ...all, exceptions_now: null });
      });
    });
  });
});
