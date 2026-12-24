/**
 * D276 month-end payouts (PLAN D276; ADR-030; DATA-MODEL §19 "Month-end payouts"; R-137).
 * The invariants, per shop month on the sale date basis:
 *
 *   own    = Σ (sale_total - cult_commons_share) of the recognised service
 *            lines on jobs the mechanic led
 *   other  = the same over jobs led by someone without a rule, or by nobody
 *   labour = the month's non-reversed ad hoc labour (reserve_labour)
 *   pay    = greatest(least(cap, own + greatest(other - labour, 0)), 0)
 *            (the owner's amendment, 2026-11-28; several mechanics are
 *            topped up in staff-name order)
 *   reserve change = own + other - labour - pay (may be < 0); the balance
 *            is the running sum of the changes
 *   Cult Commons owed = report_period_summary's cult_commons_share (net of
 *                the D273/D274 fees)
 *   outstanding = owed - non-reversed payouts against the month
 *
 *   reserve transfer due (D278) = own + other - pay; the reserve account
 *            = Σ transfers - Σ labour; Total to transfer counts the reserve
 *
 * Payouts are append-only, replay-safe by id with a fingerprint, reversed
 * with a reason; everything is admin only, except my_service_pay (D277): a
 * staff member's own payout_summary row and service pay payouts.
 *
 * Both RPCs read the service pay rule from one function
 * (private.service_pay_figures), and open on the same month as the pages
 * when none is given (private.payout_default_month = parseMonth).
 *
 * Jobs are owner inserts in 2023 (no seed reaches it), so the file runs
 * only on a per-file clone, in rolled-back transactions.
 */
import { randomUUID } from "node:crypto";

import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";

import { monthOf, monthStart, parseMonth } from "@/lib/payouts";

import { paymentIntentObject } from "../fixtures/stripe";
import { STAFF } from "../fixtures/ids";
import { createAuthUser, customerClaims } from "./customer-fixtures";
import { actAs, connect, inTransaction, isolatedDatabase, scalar, type Claims } from "./harness";
import {
  ADMIN,
  MANAGER,
  MECHANIC1,
  MECHANIC2,
  completeJob,
  newJob,
  readAsOwner,
} from "./inventory-fixtures";
import { ANON, SERVICE, pay, tag, type Pay } from "./payment-fixtures";
import { completedPath, insertJob, money, sgt, type LineSpec } from "./reporting-fixtures";
import { addManualLine, failsWith, ownerMode } from "./workshop-fixtures";

let conn: pg.Client;

beforeAll(async () => {
  conn = await connect();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Row = {
  party: string;
  staff_id: string | null;
  consignor_id: string | null;
  display_name: string;
  period_month: string;
  service_revenue: string | null;
  service_after_cc: string | null;
  top_up: string | null;
  monthly_cap: string | null;
  owed: string | null;
  paid: string | null;
  outstanding: string | null;
  carry_over: string | null;
  carry_from: string | null;
  balance: string | null;
  labour: string | null;
  item_count: number | null;
};

const MONEY_COLUMNS = [
  "service_revenue",
  "service_after_cc",
  "top_up",
  "monthly_cap",
  "owed",
  "paid",
  "outstanding",
  "carry_over",
  "balance",
  "labour",
] as const;

/** payout_summary for the month, as the admin, money as fixed-2 strings. */
async function summary(tx: pg.Client, month: string): Promise<Row[]> {
  await actAs(tx, ADMIN);
  const { rows } = await tx.query<Row>(
    `select party, staff_id, consignor_id, display_name, to_char(period_month, 'YYYY-MM-DD') as period_month,
            service_revenue::text, service_after_cc::text, top_up::text, monthly_cap::text, owed::text, paid::text,
            outstanding::text, carry_over::text, to_char(carry_from, 'YYYY-MM-DD') as carry_from,
            balance::text, labour::text, item_count
       from public.payout_summary($1::date)`,
    [month],
  );
  return rows.map((r) => {
    const out = { ...r };
    for (const c of MONEY_COLUMNS) out[c] = money(r[c]);
    return out;
  });
}

const mechanicRow = (rows: Row[], staffId: string) =>
  rows.find((r) => r.party === "mechanic" && r.staff_id === staffId) ?? null;
const partyRow = (rows: Row[], party: string) => {
  const row = rows.find((r) => r.party === party);
  if (!row) throw new Error(`no ${party} row`);
  return row;
};

/** A job completed on `day` (sale basis) with one line, led by `lead`. Owner insert. */
async function jobOn(
  tx: pg.Client,
  day: string,
  lead: string | null,
  price: string,
  type: "service" | "manual" | "inventory" = "service",
  cost = "0.00",
) {
  await ownerMode(tx);
  return insertJob(tx, {
    checkedInAt: sgt(day, "09:00"),
    leadMechanicId: lead,
    path: completedPath(sgt(day, "11:00"), sgt(day, "16:00")),
    lines: [{ type, unitSale: price, unitCost: cost, createdAt: sgt(day, "10:00") }],
  });
}

async function setRule(tx: pg.Client, staffId: string, cap: string, from: string) {
  await actAs(tx, ADMIN);
  const { rows } = await tx.query<{ id: string; effective_from: string; monthly_cap: string }>(
    `select id, to_char(effective_from, 'YYYY-MM-DD') as effective_from, monthly_cap::text
       from public.set_service_pay_rule($1, $2, $3::date)`,
    [staffId, cap, from],
  );
  return rows[0];
}

type PayoutArgs = {
  id?: string;
  kind: "mechanic_pay" | "cult_commons" | "reserve_labour" | "reserve_transfer";
  amount: string;
  month?: string | null;
  staffId?: string | null;
  payee?: string | null;
  paidAt?: string | null;
  reference?: string | null;
  notes?: string | null;
};

async function recordPayout(tx: pg.Client, a: PayoutArgs, claims: Claims = ADMIN) {
  await actAs(tx, claims);
  const id = a.id ?? randomUUID();
  const { rows } = await tx.query<{ payout_id: string; replayed: boolean }>(
    `select payout_id, replayed from public.record_payout($1, $2::public.payout_kind, $3, $4::date, $5, $6, $7::timestamptz, $8, $9)`,
    [
      id,
      a.kind,
      a.amount,
      a.month ?? null,
      a.staffId ?? null,
      a.payee ?? null,
      a.paidAt ?? null,
      a.reference ?? null,
      a.notes ?? null,
    ],
  );
  return rows[0];
}

async function reversePayout(tx: pg.Client, payoutId: string, reason: string) {
  await actAs(tx, ADMIN);
  const { rows } = await tx.query<{ payout_id: string; reason: string }>(
    "select payout_id, reason from public.reverse_payout($1, $2)",
    [payoutId, reason],
  );
  return rows[0];
}

const JAN = "2023-01-01";
const FEB = "2023-02-01";
const MAR = "2023-03-01";

// ---------------------------------------------------------------------------
// 1. What is owed
// ---------------------------------------------------------------------------

describe.skipIf(!isolatedDatabase())("D276: mechanic service pay and the reserve", () => {
  it("the owner's example: 5,000 of service is 3,500 after CC: 3,000 to the mechanic, 500 to the reserve", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      const rows = await summary(tx, "2023-01-20");
      expect(rows.every((r) => r.period_month === JAN)).toBe(true);
      expect(mechanicRow(rows, STAFF.mechanic1)).toMatchObject({
        service_revenue: "5000.00",
        service_after_cc: "3500.00",
        top_up: "0.00",
        monthly_cap: "3000.00",
        owed: "3000.00",
        paid: "0.00",
        outstanding: "3000.00",
        carry_over: "0.00",
      });
      // D278: the reserve's transfer due; nothing moved to its account yet.
      expect(partyRow(rows, "reserve")).toMatchObject({
        owed: "500.00",
        paid: "0.00",
        outstanding: "500.00",
        carry_over: "0.00",
        labour: "0.00",
        balance: "0.00",
      });
      expect(partyRow(rows, "cult_commons")).toMatchObject({
        owed: "1500.00",
        paid: "0.00",
        outstanding: "1500.00",
        carry_over: "0.00",
      });
      // Total = the mechanic + Cult Commons + the reserve (D278) + what
      // consignors are owed now.
      const consignors = partyRow(rows, "consignors");
      expect(partyRow(rows, "total").owed).toBe((5000 + Number(consignors.owed)).toFixed(2));
    });
  });

  it("below the cap: 2,000 of service pays 1,400 and adds nothing to the reserve", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-05", STAFF.mechanic1, "1200.00");
      await jobOn(tx, "2023-01-25", STAFF.mechanic1, "800.00");
      const rows = await summary(tx, JAN);
      expect(mechanicRow(rows, STAFF.mechanic1)).toMatchObject({
        service_revenue: "2000.00",
        service_after_cc: "1400.00",
        owed: "1400.00",
      });
      expect(partyRow(rows, "reserve")).toMatchObject({ owed: "0.00", balance: "0.00" });
    });
  });

  it("a cap change from a later month leaves earlier months as they were; unpaid months carry over", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      await jobOn(tx, "2023-02-10", STAFF.mechanic1, "5000.00");
      const janBefore = await summary(tx, JAN);
      // The date is taken to its month.
      expect(await setRule(tx, STAFF.mechanic1, "1000.00", "2023-02-14")).toMatchObject({
        effective_from: FEB,
        monthly_cap: "1000.00",
      });
      expect(await summary(tx, JAN)).toEqual(janBefore);
      const feb = await summary(tx, FEB);
      expect(mechanicRow(feb, STAFF.mechanic1)).toMatchObject({
        monthly_cap: "1000.00",
        owed: "1000.00",
        outstanding: "1000.00",
        carry_over: "3000.00",
        carry_from: JAN,
      });
      expect(partyRow(feb, "reserve")).toMatchObject({
        owed: "2500.00",
        carry_over: "500.00",
        carry_from: JAN,
        balance: "0.00",
      });
      expect(partyRow(feb, "cult_commons")).toMatchObject({
        owed: "1500.00",
        carry_over: "1500.00",
        carry_from: JAN,
      });
      // Repeating the rule in force for a month changes nothing.
      const again = await setRule(tx, STAFF.mechanic1, "1000.00", FEB);
      const count = await scalar<number>(
        tx,
        "select count(*)::int from public.service_pay_rules where staff_id = $1",
        [STAFF.mechanic1],
      );
      expect(again.monthly_cap).toBe("1000.00");
      expect(count).toBe(2);
      // Rules are append-only.
      await ownerMode(tx);
      await failsWith(
        tx,
        () =>
          tx.query("update public.service_pay_rules set monthly_cap = 5 where id = $1", [again.id]),
        { code: "P0001", message: "payout_immutable" },
      );
      await actAs(tx, ADMIN);
      await failsWith(tx, () => setRule(tx, STAFF.mechanic1, "-1.00", MAR), {
        code: "23514",
      });
    });
  });

  it("service on jobs led by someone without a rule, or by nobody, tops the mechanic up to the cap; the rest goes to the reserve", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-11", STAFF.mechanic2, "4000.00");
      await jobOn(tx, "2023-01-12", null, "1000.00");
      const rows = await summary(tx, JAN);
      expect(mechanicRow(rows, STAFF.mechanic2)).toBeNull();
      expect(mechanicRow(rows, STAFF.mechanic1)).toMatchObject({
        service_revenue: "0.00",
        service_after_cc: "0.00",
        top_up: "3000.00",
        owed: "3000.00",
      });
      expect(partyRow(rows, "reserve")).toMatchObject({
        service_revenue: "5000.00",
        service_after_cc: "3500.00",
        owed: "500.00",
        balance: "0.00",
      });
    });
  });

  it("parts and custom lines never count as service, though their Cult Commons is owed", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-13", STAFF.mechanic1, "300.00", "manual");
      await jobOn(tx, "2023-01-14", STAFF.mechanic1, "500.00", "inventory", "300.00");
      const rows = await summary(tx, JAN);
      expect(mechanicRow(rows, STAFF.mechanic1)).toMatchObject({
        service_revenue: "0.00",
        service_after_cc: "0.00",
        owed: "0.00",
      });
      expect(partyRow(rows, "reserve").owed).toBe("0.00");
      // 30% of 300 and 30% of the part's 200 yield.
      expect(partyRow(rows, "cult_commons").owed).toBe("150.00");
    });
  });
});

// ---------------------------------------------------------------------------
// 1b. The owner's amendment (2026-11-28): other service pays labour, then
//     tops the mechanic up to the cap, then goes to the reserve
// ---------------------------------------------------------------------------

describe.skipIf(!isolatedDatabase())("D276 amendment: other service, labour and the top-up", () => {
  /** January's mechanic1 and reserve rows. */
  const jan = async (tx: pg.Client) => {
    const rows = await summary(tx, JAN);
    return { mech: mechanicRow(rows, STAFF.mechanic1), reserve: partyRow(rows, "reserve") };
  };
  const labour = (tx: pg.Client, amount: string) =>
    recordPayout(tx, { kind: "reserve_labour", amount, payee: "Ah Seng", month: JAN });

  it("own 5,000 (3,500 after CC), no other, no labour: pay 3,000, reserve +500", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      const { mech, reserve } = await jan(tx);
      expect(mech).toMatchObject({ service_after_cc: "3500.00", top_up: "0.00", owed: "3000.00" });
      expect(reserve).toMatchObject({ service_after_cc: "0.00", paid: "0.00", owed: "500.00" });
    });
  });

  it("own 1,400, other 700, labour 300: pay 1,400 + 400 = 1,800, reserve 0", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00");
      await jobOn(tx, "2023-01-11", null, "1000.00");
      await labour(tx, "300.00");
      const { mech, reserve } = await jan(tx);
      expect(mech).toMatchObject({
        service_after_cc: "1400.00",
        top_up: "400.00",
        owed: "1800.00",
      });
      // D278: own + other - pay = 300 to move to the reserve account, which
      // paid the labour.
      expect(reserve).toMatchObject({
        service_after_cc: "700.00",
        labour: "300.00",
        owed: "300.00",
        paid: "0.00",
        balance: "-300.00",
      });
    });
  });

  it("own 1,400, other 2,800, labour 200: pay 3,000, reserve 1,400 + 2,800 - 200 - 3,000 = 1,000", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00");
      await jobOn(tx, "2023-01-11", STAFF.mechanic2, "4000.00");
      await labour(tx, "200.00");
      const { mech, reserve } = await jan(tx);
      expect(mech).toMatchObject({ top_up: "1600.00", owed: "3000.00" });
      expect(reserve).toMatchObject({
        service_after_cc: "2800.00",
        labour: "200.00",
        owed: "1200.00",
        balance: "-200.00",
      });
    });
  });

  it("own 1,400, no other, labour 500: pay 1,400, reserve -500", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00");
      await labour(tx, "500.00");
      const { mech, reserve } = await jan(tx);
      expect(mech).toMatchObject({ top_up: "0.00", owed: "1400.00" });
      expect(reserve).toMatchObject({ labour: "500.00", owed: "0.00", balance: "-500.00" });
    });
  });

  it("labour recorded after the mechanic was paid restates the month's pay: over by the difference", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00");
      await jobOn(tx, "2023-01-11", null, "1000.00");
      expect((await jan(tx)).mech?.owed).toBe("2100.00");
      await recordPayout(tx, {
        kind: "mechanic_pay",
        amount: "2100.00",
        month: JAN,
        staffId: STAFF.mechanic1,
      });
      // The labour is recorded and is not refused (operator first).
      const l = await labour(tx, "700.00");
      let { mech, reserve } = await jan(tx);
      expect(mech).toMatchObject({
        top_up: "0.00",
        owed: "1400.00",
        paid: "2100.00",
        outstanding: "-700.00",
      });
      expect(reserve).toMatchObject({ owed: "700.00", labour: "700.00", balance: "-700.00" });
      // Reversing the labour restores it.
      await reversePayout(tx, l.payout_id, "Not this month");
      ({ mech, reserve } = await jan(tx));
      expect(mech).toMatchObject({ owed: "2100.00", outstanding: "0.00" });
      expect(reserve).toMatchObject({ labour: "0.00", owed: "0.00", balance: "0.00" });
    });
  });

  it("with two mechanics, the other revenue tops them up in staff-name order", async () => {
    await inTransaction(conn, async (tx) => {
      // mechanic1 is Marcus Tan, mechanic2 Nur Aisyah (supabase/seed.sql).
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await setRule(tx, STAFF.mechanic2, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00"); // own 1,400
      await jobOn(tx, "2023-01-11", STAFF.mechanic2, "2000.00"); // own 1,400
      await jobOn(tx, "2023-01-12", null, "3000.00"); // other 2,100
      const rows = await summary(tx, JAN);
      expect(mechanicRow(rows, STAFF.mechanic1)).toMatchObject({
        top_up: "1600.00",
        owed: "3000.00",
      });
      expect(mechanicRow(rows, STAFF.mechanic2)).toMatchObject({
        top_up: "500.00",
        owed: "1900.00",
      });
      expect(partyRow(rows, "reserve")).toMatchObject({
        service_after_cc: "2100.00",
        owed: "0.00",
      });
    });
  });
});

// ---------------------------------------------------------------------------
// 2. Cult Commons is the Reports figure
// ---------------------------------------------------------------------------

/** A Stripe balance payment of `amount` on the job, paid now. */
async function paidPayment(tx: pg.Client, workOrderId: string, amount: string): Promise<Pay> {
  await ownerMode(tx);
  const id = randomUUID();
  const sessionId = `cs_test_${tag()}`;
  await tx.query(
    `insert into public.payments
       (id, work_order_id, quote_id, kind, amount, stripe_checkout_session_id,
        stripe_session_expires_at, livemode)
     values ($1, $2, null, 'balance', $3, $4, clock_timestamp() + interval '1 hour', false)`,
    [id, workOrderId, amount, sessionId],
  );
  const p: Pay = {
    paymentId: id,
    sessionId,
    workOrderId,
    quoteId: null,
    cents: Math.round(Number(amount) * 100),
    pi: `pi_${tag()}`,
  };
  await pay(tx, p);
  return p;
}

/** record_stripe_read of the intent with a fee of feeCents, taxCents of it GST. */
async function readFee(tx: pg.Client, p: Pay, feeCents: number, taxCents: number) {
  await actAs(tx, SERVICE);
  const intent = {
    ...paymentIntentObject({ id: p.pi, status: "succeeded", amountCents: p.cents }),
    latest_charge: {
      id: `ch_${p.pi.slice(3)}`,
      object: "charge",
      balance_transaction: {
        id: `txn_${tag()}`,
        object: "balance_transaction",
        amount: p.cents,
        fee: feeCents,
        net: p.cents - feeCents,
        currency: "sgd",
        created: Math.floor(Date.now() / 1000),
        fee_details: [
          {
            type: "stripe_fee",
            amount: feeCents - taxCents,
            currency: "sgd",
            description: "Stripe processing fees",
          },
          { type: "tax", amount: taxCents, currency: "sgd", description: "GST" },
        ],
        source: `ch_${p.pi.slice(3)}`,
      },
    },
  };
  const { rows } = await tx.query<{ outcome: string }>(
    "select outcome from public.record_stripe_read($1, $2::jsonb, $3)",
    [p.paymentId, JSON.stringify(intent), `corr-${tag()}`],
  );
  return rows[0];
}

describe.skipIf(!isolatedDatabase())(
  "D276: Cult Commons owed is the month's Reports figure",
  () => {
    it("equals report_period_summary's cult_commons_share for the month, net of a Stripe fee", async () => {
      await inTransaction(conn, async (tx) => {
        const month = await scalar<string>(
          tx,
          "select to_char(date_trunc('month', private.shop_today()::timestamp), 'YYYY-MM-DD')",
        );
        const monthEnd = await scalar<string>(
          tx,
          "select to_char((date_trunc('month', private.shop_today()::timestamp) + interval '1 month - 1 day')::date, 'YYYY-MM-DD')",
        );
        const reports = async () => {
          await actAs(tx, ADMIN);
          return money(
            await scalar<string>(
              tx,
              "select cult_commons_share::text from public.report_period_summary($1::date, $2::date, 'sale')",
              [month, monthEnd],
            ),
          );
        };
        const before = partyRow(await summary(tx, month), "cult_commons").owed;
        expect(before).toBe(await reports());

        // A 200.00 job paid by Stripe with a 4.10 fee (0.34 GST): CC 60.00 less 3.76.
        const job = await newJob(tx);
        await actAs(tx, ADMIN);
        await addManualLine(tx, { workOrderId: job.id, price: "200.00", cost: "0.00" });
        const p = await paidPayment(tx, job.id, "200.00");
        expect((await readFee(tx, p, 410, 34)).outcome).toBe("stripe_fee_recorded");
        await actAs(tx, ADMIN);
        await completeJob(tx, job.id);

        const after = partyRow(await summary(tx, month), "cult_commons").owed;
        expect(after).toBe(await reports());
        expect((Number(after) - Number(before)).toFixed(2)).toBe("56.24");
      });
    });
  },
);

// ---------------------------------------------------------------------------
// 3. Payouts
// ---------------------------------------------------------------------------

describe.skipIf(!isolatedDatabase())("D276: recording and reversing payouts", () => {
  it("payouts reduce outstanding, replay once, refuse a different request, and reversing restores it", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      const id = randomUUID();
      const args: PayoutArgs = {
        id,
        kind: "mechanic_pay",
        amount: "1000",
        month: "2023-01-31",
        staffId: STAFF.mechanic1,
        paidAt: sgt("2023-02-01", "10:00"),
        reference: " PayNow 123 ",
      };
      expect(await recordPayout(tx, args)).toEqual({ payout_id: id, replayed: false });
      // A replay ("1000" and "1000.00" are the same amount; the reference trimmed).
      expect(
        await recordPayout(tx, { ...args, amount: "1000.00", reference: "PayNow 123" }),
      ).toEqual({ payout_id: id, replayed: true });
      await failsWith(tx, () => recordPayout(tx, { ...args, amount: "1200.00" }), {
        code: "P0001",
        message: "payout_conflict",
      });
      let jan = await summary(tx, JAN);
      expect(mechanicRow(jan, STAFF.mechanic1)).toMatchObject({
        owed: "3000.00",
        paid: "1000.00",
        outstanding: "2000.00",
      });

      const cc = await recordPayout(tx, { kind: "cult_commons", amount: "1500.00", month: JAN });
      expect(partyRow(await summary(tx, JAN), "cult_commons")).toMatchObject({
        paid: "1500.00",
        outstanding: "0.00",
      });

      // Over the outstanding is allowed (operator first): "Over by".
      await recordPayout(tx, {
        kind: "mechanic_pay",
        amount: "2500.00",
        month: JAN,
        staffId: STAFF.mechanic1,
      });
      jan = await summary(tx, JAN);
      expect(mechanicRow(jan, STAFF.mechanic1)?.outstanding).toBe("-500.00");

      // Reversal restores it; a second reversal is the same one.
      const rev = await reversePayout(tx, id, "  Wrong amount  ");
      expect(rev).toEqual({ payout_id: id, reason: "Wrong amount" });
      expect(await reversePayout(tx, id, "Another reason")).toEqual(rev);
      await failsWith(tx, () => reversePayout(tx, cc.payout_id, "   "), {
        code: "P0001",
        message: "reason_required",
      });
      jan = await summary(tx, JAN);
      expect(mechanicRow(jan, STAFF.mechanic1)).toMatchObject({
        paid: "2500.00",
        outstanding: "500.00",
      });
      // February carries what January still owes.
      const feb = await summary(tx, FEB);
      expect(mechanicRow(feb, STAFF.mechanic1)).toMatchObject({
        carry_over: "500.00",
        carry_from: JAN,
      });
      expect(partyRow(feb, "cult_commons")).toMatchObject({ carry_over: "0.00", carry_from: null });

      // The month's list: newest first, the reversal on its row.
      await actAs(tx, ADMIN);
      const { rows: listed } = await tx.query<{
        id: string;
        kind: string;
        payee: string;
        amount: string;
        reference: string | null;
        reversal_reason: string | null;
      }>(
        "select id, kind::text, payee, amount::text, reference, reversal_reason from public.list_payouts($1::date)",
        [JAN],
      );
      expect(listed).toHaveLength(3);
      expect(listed.find((r) => r.id === id)).toMatchObject({
        kind: "mechanic_pay",
        amount: "1000.00",
        reference: "PayNow 123",
        reversal_reason: "Wrong amount",
      });
      expect(listed.find((r) => r.id === cc.payout_id)).toMatchObject({
        payee: "Cult Commons",
        reversal_reason: null,
      });

      // Append-only for every writer.
      await ownerMode(tx);
      await failsWith(
        tx,
        () => tx.query("update public.payouts set amount = 1 where id = $1", [id]),
        { code: "P0001", message: "payout_immutable" },
      );
      await failsWith(tx, () => tx.query("delete from public.payout_reversals"), {
        code: "P0001",
        message: "payout_immutable",
      });
    });
  });

  it("refuses a payout without its payee or month, with a stray payee, or dated in the future", async () => {
    await inTransaction(conn, async (tx) => {
      await failsWith(
        tx,
        () => recordPayout(tx, { kind: "mechanic_pay", amount: "10.00", month: JAN }),
        { code: "P0001", message: "payout_payee_required" },
      );
      await failsWith(
        tx,
        () =>
          recordPayout(tx, {
            kind: "reserve_labour",
            amount: "10.00",
            staffId: STAFF.mechanic2,
            payee: "Someone",
          }),
        { code: "P0001", message: "payout_payee_required" },
      );
      await failsWith(tx, () => recordPayout(tx, { kind: "reserve_labour", amount: "10.00" }), {
        code: "P0001",
        message: "payout_payee_required",
      });
      await failsWith(
        tx,
        () =>
          recordPayout(tx, {
            kind: "cult_commons",
            amount: "10.00",
            month: JAN,
            staffId: STAFF.mechanic1,
          }),
        { code: "P0001", message: "payout_payee_unexpected" },
      );
      await failsWith(tx, () => recordPayout(tx, { kind: "cult_commons", amount: "10.00" }), {
        code: "P0001",
        message: "payout_month_required",
      });
      await failsWith(
        tx,
        () =>
          recordPayout(tx, {
            kind: "cult_commons",
            amount: "10.00",
            month: JAN,
            paidAt: new Date(Date.now() + 86_400_000).toISOString(),
          }),
        { code: "P0001", message: "payout_paid_in_future" },
      );
      await failsWith(
        tx,
        () => recordPayout(tx, { kind: "cult_commons", amount: "0.00", month: JAN }),
        { code: "23514" },
      );
    });
  });

  it("the reserve account runs across months: transfers in, ad hoc labour out, and may go below zero", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00"); // own 3,500
      await jobOn(tx, "2023-02-10", null, "1000.00"); // other 700
      // Ad hoc labour by someone who is not staff, paid in January.
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "200.00",
        payee: "  Ah Seng  ",
        paidAt: sgt("2023-01-28", "12:00"),
      });
      // And by a staff member, for February.
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "100.00",
        staffId: STAFF.mechanic2,
        month: FEB,
        paidAt: sgt("2023-02-20", "12:00"),
      });
      // D278: each month's transfer due is moved to the reserve account.
      await recordPayout(tx, { kind: "reserve_transfer", amount: "500.00", month: JAN });
      await recordPayout(tx, { kind: "reserve_transfer", amount: "100.00", month: FEB });
      // January: due 3,500 - 3,000 = 500; the account 500 - 200 = 300 (D276's
      // 3,500 + 0 - 200 - 3,000).
      expect(partyRow(await summary(tx, JAN), "reserve")).toMatchObject({
        owed: "500.00",
        paid: "500.00",
        outstanding: "0.00",
        labour: "200.00",
        carry_over: "0.00",
        balance: "300.00",
      });
      // February: the other 700 less 100 of labour tops the mechanic up by 600.
      const feb = await summary(tx, FEB);
      expect(mechanicRow(feb, STAFF.mechanic1)).toMatchObject({ top_up: "600.00", owed: "600.00" });
      expect(partyRow(feb, "reserve")).toMatchObject({
        service_after_cc: "700.00",
        owed: "100.00",
        paid: "100.00",
        outstanding: "0.00",
        labour: "100.00",
        carry_over: "0.00",
        balance: "300.00",
      });
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "1000.00",
        payee: "Ah Seng",
        month: MAR,
        paidAt: sgt("2023-03-02", "12:00"),
      });
      expect(partyRow(await summary(tx, MAR), "reserve")).toMatchObject({
        owed: "0.00",
        paid: "0.00",
        labour: "1000.00",
        carry_over: "0.00",
        balance: "-700.00",
      });
      await actAs(tx, ADMIN);
      const payees = (
        await tx.query<{ payee: string }>("select payee from public.list_payouts($1::date)", [JAN])
      ).rows.map((r) => r.payee);
      // January's transfer (paid today) and its labour, newest first.
      expect(payees).toEqual(["Services reserve", "Ah Seng"]);
    });
  });
});

describe.skipIf(!isolatedDatabase())("D276: where tracking starts", () => {
  it("counts carry-over and the reserve from the first pay rule's month; payouts, reversed or not, never move it", async () => {
    await inTransaction(conn, async (tx) => {
      // January and February were settled outside the app.
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "1000.00"); // CC 300, 700 after CC
      await jobOn(tx, "2023-02-10", STAFF.mechanic1, "1000.00");
      await setRule(tx, STAFF.mechanic1, "3000.00", MAR);
      await jobOn(tx, "2023-03-10", STAFF.mechanic1, "5000.00");
      const before = await summary(tx, MAR);
      expect(partyRow(before, "cult_commons")).toMatchObject({
        owed: "1500.00",
        carry_over: "0.00",
        carry_from: null,
      });
      expect(partyRow(before, "reserve")).toMatchObject({
        owed: "500.00",
        outstanding: "500.00",
        carry_over: "0.00",
        carry_from: null,
        balance: "0.00",
      });
      expect(mechanicRow(before, STAFF.mechanic1)).toMatchObject({
        carry_over: "0.00",
        carry_from: null,
      });

      // A Cult Commons payment for January by mistake, then reversed; and a
      // real one for February and ad hoc labour in January.
      const wrong = await recordPayout(tx, { kind: "cult_commons", amount: "300.00", month: JAN });
      await reversePayout(tx, wrong.payout_id, "Wrong month");
      await recordPayout(tx, { kind: "cult_commons", amount: "300.00", month: FEB });
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "50.00",
        payee: "Ah Seng",
        month: JAN,
      });
      expect(await summary(tx, MAR)).toEqual(before);

      // A month before tracking starts is settled: its figures show for
      // reference, but nothing in it is outstanding, the reserve has no
      // change or balance yet, and Total to transfer leaves it out.
      const feb = await summary(tx, FEB);
      expect(partyRow(feb, "cult_commons")).toMatchObject({
        owed: "300.00",
        paid: "300.00",
        outstanding: "0.00",
        carry_over: "0.00",
      });
      expect(partyRow(feb, "reserve")).toMatchObject({
        service_after_cc: "700.00",
        owed: "700.00",
        outstanding: "0.00",
        carry_over: "0.00",
        balance: "0.00",
      });
      // Only what consignors are owed today.
      expect(partyRow(feb, "total")).toMatchObject({
        owed: partyRow(feb, "consignors").owed,
        carry_from: MAR,
      });
      const jan = await summary(tx, JAN);
      expect(partyRow(jan, "cult_commons")).toMatchObject({
        owed: "300.00",
        paid: "0.00",
        outstanding: "0.00",
        carry_over: "0.00",
      });
      expect(partyRow(jan, "reserve")).toMatchObject({
        service_after_cc: "700.00",
        owed: "700.00",
        outstanding: "0.00",
        labour: "50.00",
        balance: "0.00",
      });
      expect(partyRow(jan, "total").owed).toBe(partyRow(jan, "consignors").owed);
      // A tracked month names where tracking starts too.
      expect(partyRow(before, "total")).toMatchObject({ carry_from: MAR });
    });
  });
});

// ---------------------------------------------------------------------------
// 3b. D278: the services reserve is moved to its own account each month
// ---------------------------------------------------------------------------

const transfer = (tx: pg.Client, amount: string, month: string, id?: string) =>
  recordPayout(tx, { id, kind: "reserve_transfer", amount, month });

describe.skipIf(!isolatedDatabase())("D278: the reserve's transfer and Total to transfer", () => {
  it("the owner's 5,000 example: transfer due 500, in the total; Record transfer clears it", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      let rows = await summary(tx, JAN);
      const consignors = Number(partyRow(rows, "consignors").owed);
      expect(partyRow(rows, "reserve")).toMatchObject({
        owed: "500.00",
        paid: "0.00",
        outstanding: "500.00",
        balance: "0.00",
      });
      // 3,000 service pay + 1,500 Cult Commons + 500 to the reserve.
      expect(partyRow(rows, "total").owed).toBe((5000 + consignors).toFixed(2));

      const id = randomUUID();
      expect(await transfer(tx, "500.00", JAN, id)).toEqual({ payout_id: id, replayed: false });
      // Replay-safe by id with a fingerprint.
      expect(await transfer(tx, "500", JAN, id)).toEqual({ payout_id: id, replayed: true });
      await failsWith(tx, () => transfer(tx, "400.00", JAN, id), {
        code: "P0001",
        message: "payout_conflict",
      });
      rows = await summary(tx, JAN);
      expect(partyRow(rows, "reserve")).toMatchObject({
        owed: "500.00",
        paid: "500.00",
        outstanding: "0.00",
        balance: "500.00",
      });
      expect(partyRow(rows, "total").owed).toBe((4500 + consignors).toFixed(2));

      // It is listed as paid to the services reserve.
      await actAs(tx, ADMIN);
      const { rows: listed } = await tx.query<{ kind: string; payee: string }>(
        "select kind::text, payee from public.list_payouts($1::date) where id = $2",
        [JAN, id],
      );
      expect(listed).toEqual([{ kind: "reserve_transfer", payee: "Services reserve" }]);

      // A transfer has a month and no payee.
      await failsWith(tx, () => recordPayout(tx, { kind: "reserve_transfer", amount: "10.00" }), {
        code: "P0001",
        message: "payout_month_required",
      });
      await failsWith(
        tx,
        () =>
          recordPayout(tx, {
            kind: "reserve_transfer",
            amount: "10.00",
            month: JAN,
            payee: "Someone",
          }),
        { code: "P0001", message: "payout_payee_unexpected" },
      );
    });
  });

  it("own 1,400, other 700, labour 300: pay 1,800, transfer due 300, and the account is unchanged once transferred", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00");
      await jobOn(tx, "2023-01-11", null, "1000.00");
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "300.00",
        payee: "Ah Seng",
        month: JAN,
      });
      let rows = await summary(tx, JAN);
      expect(mechanicRow(rows, STAFF.mechanic1)?.owed).toBe("1800.00");
      expect(partyRow(rows, "reserve")).toMatchObject({
        owed: "300.00",
        labour: "300.00",
        outstanding: "300.00",
        balance: "-300.00",
      });
      await transfer(tx, "300.00", JAN);
      rows = await summary(tx, JAN);
      // D276's change for the month: 1,400 + 700 - 300 - 1,800 = 0.
      expect(partyRow(rows, "reserve")).toMatchObject({
        owed: "300.00",
        paid: "300.00",
        outstanding: "0.00",
        balance: "0.00",
      });
    });
  });

  it("labour above the other service: the due stays at or above 0; the account goes below 0 only when transfers lag", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00"); // own 3,500
      await transfer(tx, "500.00", JAN);
      await jobOn(tx, "2023-02-10", STAFF.mechanic1, "2000.00"); // own 1,400
      await jobOn(tx, "2023-02-11", null, "1000.00"); // other 700
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "1000.00",
        payee: "Ah Seng",
        month: FEB,
      });
      let feb = await summary(tx, FEB);
      expect(mechanicRow(feb, STAFF.mechanic1)).toMatchObject({ top_up: "0.00", owed: "1400.00" });
      // Due = 1,400 + 700 - 1,400 = 700; the account 500 - 1,000 with
      // February's transfer still to make.
      expect(partyRow(feb, "reserve")).toMatchObject({
        owed: "700.00",
        labour: "1000.00",
        outstanding: "700.00",
        balance: "-500.00",
      });
      await transfer(tx, "700.00", FEB);
      feb = await summary(tx, FEB);
      expect(partyRow(feb, "reserve")).toMatchObject({ outstanding: "0.00", balance: "200.00" });
    });
  });

  it("a reversed transfer is owed again", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      const t = await transfer(tx, "500.00", JAN);
      expect(partyRow(await summary(tx, JAN), "reserve").outstanding).toBe("0.00");
      await reversePayout(tx, t.payout_id, "Transfer bounced");
      expect(partyRow(await summary(tx, JAN), "reserve")).toMatchObject({
        paid: "0.00",
        outstanding: "500.00",
        balance: "0.00",
      });
    });
  });

  it("an untransferred month carries over into the next month and its total", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00"); // due 500
      await jobOn(tx, "2023-02-10", STAFF.mechanic1, "4000.00"); // own 2,800, due 0
      // Pay the mechanic and Cult Commons for both months, so only the
      // reserve and the consignors are left in the total.
      for (const [month, pay, cc] of [
        [JAN, "3000.00", "1500.00"],
        [FEB, "2800.00", "1200.00"],
      ] as const) {
        await recordPayout(tx, {
          kind: "mechanic_pay",
          amount: pay,
          month,
          staffId: STAFF.mechanic1,
        });
        await recordPayout(tx, { kind: "cult_commons", amount: cc, month });
      }
      let feb = await summary(tx, FEB);
      const consignors = Number(partyRow(feb, "consignors").owed);
      expect(partyRow(feb, "reserve")).toMatchObject({
        owed: "0.00",
        outstanding: "0.00",
        carry_over: "500.00",
        carry_from: JAN,
      });
      expect(partyRow(feb, "total").owed).toBe((500 + consignors).toFixed(2));
      await transfer(tx, "500.00", JAN);
      feb = await summary(tx, FEB);
      expect(partyRow(feb, "reserve")).toMatchObject({
        carry_over: "0.00",
        carry_from: null,
        balance: "500.00",
      });
      expect(partyRow(feb, "total").owed).toBe(consignors.toFixed(2));
    });
  });
});

// ---------------------------------------------------------------------------
// 3c. D277: a staff member sees their own service pay
// ---------------------------------------------------------------------------

type MyPay = {
  row_kind: string;
  period_month: string;
  tracked_from: string | null;
  settled: boolean | null;
  monthly_cap: string | null;
  service_revenue: string | null;
  service_after_cc: string | null;
  top_up: string | null;
  pay: string | null;
  paid: string | null;
  outstanding: string | null;
  carry_over: string | null;
  carry_from: string | null;
  payout_id: string | null;
  amount: string | null;
  reference: string | null;
  reversed: boolean | null;
  reversal_reason: string | null;
};

async function myPay(tx: pg.Client, claims: Claims, month: string): Promise<MyPay[]> {
  await actAs(tx, claims);
  const { rows } = await tx.query<MyPay>(
    `select row_kind, to_char(period_month, 'YYYY-MM-DD') as period_month,
            to_char(tracked_from, 'YYYY-MM-DD') as tracked_from, settled,
            monthly_cap::text, service_revenue::text, service_after_cc::text, top_up::text,
            pay::text, paid::text, outstanding::text, carry_over::text,
            to_char(carry_from, 'YYYY-MM-DD') as carry_from,
            payout_id, amount::text, reference, reversed, reversal_reason
       from public.my_service_pay($1::date)`,
    [month],
  );
  return rows.map((r) => ({
    ...r,
    monthly_cap: money(r.monthly_cap),
    service_revenue: money(r.service_revenue),
    service_after_cc: money(r.service_after_cc),
    top_up: money(r.top_up),
    pay: money(r.pay),
    paid: money(r.paid),
    outstanding: money(r.outstanding),
    carry_over: money(r.carry_over),
    amount: money(r.amount),
  }));
}

/** The payout_summary mechanic row, as my_service_pay names it. */
const asMine = (r: Row | null) => ({
  monthly_cap: r?.monthly_cap ?? null,
  service_revenue: r?.service_revenue ?? null,
  service_after_cc: r?.service_after_cc ?? null,
  top_up: r?.top_up ?? null,
  pay: r?.owed ?? null,
  paid: r?.paid ?? null,
  outstanding: r?.outstanding ?? null,
  carry_over: r?.carry_over ?? null,
  carry_from: r?.carry_from ?? null,
});

describe.skipIf(!isolatedDatabase())("D277: a staff member sees their own service pay", () => {
  it("a mechanic and a manager with a rule see exactly their payout_summary row and their own payouts", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await setRule(tx, STAFF.manager, "2000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00"); // own 1,400
      await jobOn(tx, "2023-01-11", STAFF.manager, "1000.00"); // own 700
      await jobOn(tx, "2023-01-12", null, "3000.00"); // other 2,100
      await jobOn(tx, "2023-02-10", STAFF.mechanic1, "5000.00");
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "100.00",
        staffId: STAFF.mechanic1,
        month: JAN,
      });
      const mine = await recordPayout(tx, {
        kind: "mechanic_pay",
        amount: "1000.00",
        month: JAN,
        staffId: STAFF.mechanic1,
        reference: "PayNow 1",
      });
      const wrong = await recordPayout(tx, {
        kind: "mechanic_pay",
        amount: "50.00",
        month: JAN,
        staffId: STAFF.mechanic1,
      });
      await reversePayout(tx, wrong.payout_id, "Typo");
      const theirs = await recordPayout(tx, {
        kind: "mechanic_pay",
        amount: "500.00",
        month: JAN,
        staffId: STAFF.manager,
      });
      await recordPayout(tx, { kind: "cult_commons", amount: "100.00", month: JAN });
      await transfer(tx, "100.00", JAN);

      for (const month of [JAN, FEB]) {
        const rows = await summary(tx, month);
        for (const [claims, staffId] of [
          [MECHANIC1, STAFF.mechanic1],
          [MANAGER, STAFF.manager],
        ] as const) {
          const got = await myPay(tx, claims, month);
          const pay = got.filter((r) => r.row_kind === "pay");
          expect(pay).toHaveLength(1);
          expect(pay[0]).toMatchObject({
            ...asMine(mechanicRow(rows, staffId)),
            period_month: month,
            tracked_from: JAN,
            settled: false,
          });
          // Only their own service pay payouts, for that month.
          const ids = got.filter((r) => r.row_kind === "payout").map((r) => r.payout_id);
          if (month === FEB) expect(ids).toEqual([]);
          else if (staffId === STAFF.mechanic1) {
            expect(ids.sort()).toEqual([mine.payout_id, wrong.payout_id].sort());
          } else expect(ids).toEqual([theirs.payout_id]);
        }
      }

      // Marcus's own January figures, spelled out.
      const jan = await myPay(tx, MECHANIC1, JAN);
      expect(jan.find((r) => r.row_kind === "pay")).toMatchObject({
        monthly_cap: "3000.00",
        service_after_cc: "1400.00",
        paid: "1000.00",
      });
      expect(jan.find((r) => r.payout_id === mine.payout_id)).toMatchObject({
        amount: "1000.00",
        reference: "PayNow 1",
        reversed: false,
        reversal_reason: null,
      });
      expect(jan.find((r) => r.payout_id === wrong.payout_id)).toMatchObject({
        amount: "50.00",
        reversed: true,
        reversal_reason: "Typo",
      });
      // Nothing about the others leaks into a payout row.
      expect(jan.every((r) => r.payout_id !== theirs.payout_id)).toBe(true);
    });
  });

  it("another mechanic's figures are never returned, and staff without a rule get nothing", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "5000.00");
      await jobOn(tx, "2023-01-11", STAFF.mechanic2, "1000.00");
      await recordPayout(tx, {
        kind: "mechanic_pay",
        amount: "3000.00",
        month: JAN,
        staffId: STAFF.mechanic1,
      });
      // Nur (mechanic2) and the admin have no rule: an empty result.
      expect(await myPay(tx, MECHANIC2, JAN)).toEqual([]);
      expect(await myPay(tx, ADMIN, JAN)).toEqual([]);
      // Marcus gets one pay row and his payout, nothing else.
      const got = await myPay(tx, MECHANIC1, JAN);
      expect(got.map((r) => r.row_kind).sort()).toEqual(["pay", "payout"]);
      // A month before his rule: the row says so, with no figures.
      const dec = await myPay(tx, MECHANIC1, "2022-12-01");
      expect(dec).toHaveLength(1);
      expect(dec[0]).toMatchObject({
        row_kind: "pay",
        tracked_from: JAN,
        settled: true,
        pay: null,
        paid: null,
        outstanding: null,
      });
    });
  });

  it("customers and anon are refused; the admin-only RPCs stay refused to managers and mechanics", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      await setRule(tx, STAFF.manager, "3000.00", JAN);
      await ownerMode(tx);
      const customer = customerClaims(
        await createAuthUser(tx, `my-pay-${randomUUID().slice(0, 8)}@example.com`),
      );
      for (const claims of [customer, ANON]) {
        await actAs(tx, claims);
        await failsWith(
          tx,
          () => tx.query("select * from public.my_service_pay($1::date)", [JAN]),
          {
            code: "42501",
          },
        );
      }
      for (const claims of [MANAGER, MECHANIC1]) {
        await actAs(tx, claims);
        for (const sql of [
          "select * from public.payout_summary($1::date)",
          "select * from public.list_payouts($1::date)",
        ]) {
          await failsWith(tx, () => tx.query(sql, [JAN]), { code: "42501" });
        }
        await failsWith(
          tx,
          () =>
            tx.query("select * from public.record_payout($1, 'reserve_transfer', '1', $2::date)", [
              randomUUID(),
              JAN,
            ]),
          { code: "42501" },
        );
      }
      // Nor without a month: the check comes first.
      for (const [claims, sql] of [
        [customer, "select * from public.my_service_pay()"],
        [ANON, "select * from public.my_service_pay()"],
        [MANAGER, "select * from public.payout_summary()"],
        [MECHANIC1, "select * from public.payout_summary()"],
      ] as const) {
        await actAs(tx, claims);
        await failsWith(tx, () => tx.query(sql), { code: "42501" });
      }
      // The functions behind them are not part of the API.
      for (const claims of [MECHANIC1, ADMIN]) {
        await actAs(tx, claims);
        for (const sql of [
          "select * from private.payout_figures('2023-01-01')",
          "select * from private.service_pay_figures('2023-01-01')",
          "select private.payout_default_month(now())",
          "select private.payouts_tracked_from()",
        ]) {
          await failsWith(tx, () => tx.query(sql), { code: "42501" });
        }
      }
    });
  });
});

// ---------------------------------------------------------------------------
// 3d. The service pay rule lives in one function, fed by the service lines
// ---------------------------------------------------------------------------

describe.skipIf(!isolatedDatabase())("D276: service pay counts the lines Reports counts", () => {
  /** The month's service in Reports: led by mechanic1, and by anyone else or nobody. */
  async function inReports(tx: pg.Client, month: string) {
    await actAs(tx, ADMIN);
    return readAsOwner(tx, async () => {
      const { rows } = await tx.query<Record<string, string>>(
        `with x as (
           select x.lead_mechanic_id = $2::uuid as own, x.sale_total, x.cult_commons_share
             from private.report_rows($1::date, ($1::date + interval '1 month')::date - 1, 'sale') x
            where x.source = 'work_order' and x.entry_kind = 'line' and x.line_type = 'service')
         select coalesce(sum(sale_total) filter (where own), 0)::text as own_revenue,
                coalesce(sum(sale_total - cult_commons_share) filter (where own), 0)::text as own_after_cc,
                coalesce(sum(sale_total) filter (where own is not true), 0)::text as other_revenue,
                coalesce(sum(sale_total - cult_commons_share) filter (where own is not true), 0)::text
                  as other_after_cc
           from x`,
        [month, STAFF.mechanic1],
      );
      return rows.map((r) => ({
        own: [money(r.own_revenue), money(r.own_after_cc)],
        other: [money(r.other_revenue), money(r.other_after_cc)],
      }))[0];
    });
  }

  it("live service lines, in the shop's currency, of jobs completed in the shop month, whoever led them", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      const start = "2023-01-02";
      /** A job completed at `at`; `lines` are service lines unless they say otherwise. */
      const jobDone = async (
        lead: string | null,
        at: string | null,
        lines: Partial<LineSpec>[],
        currency = "SGD",
      ) => {
        await ownerMode(tx);
        await insertJob(tx, {
          checkedInAt: sgt(start, "09:00"),
          leadMechanicId: lead,
          currency,
          path: at ? completedPath(sgt(start, "12:00"), at) : [],
          lines: lines.map((l) => ({
            type: "service",
            unitSale: "100.00",
            unitCost: "0.00",
            createdAt: sgt(start, "10:00"),
            ...l,
          })),
        });
      };
      // The last second of January, shop time, and the first of February.
      await jobDone(STAFF.mechanic1, sgt("2023-01-31", "23:59:59"), [
        { unitSale: "1000.00" },
        { unitSale: "80.10", quantity: "1.5", rate: "0.2525", unitCost: "3.33" },
        { unitSale: "400.00", voidedAt: sgt(start, "11:00") },
        { type: "manual", unitSale: "300.00" },
      ]);
      await jobDone(STAFF.mechanic1, sgt("2023-02-01", "00:00:00"), [{ unitSale: "200.00" }]);
      // Led by someone without a rule, and by nobody.
      await jobDone(STAFF.mechanic2, sgt("2023-01-20", "16:00"), [{ unitSale: "600.00" }]);
      await jobDone(null, sgt("2023-01-21", "16:00"), [{ unitSale: "50.00" }]);
      await jobDone(null, sgt("2023-02-21", "16:00"), [{ unitSale: "70.00" }]);
      // Another currency, and a job that is still open.
      await jobDone(STAFF.mechanic1, sgt("2023-01-22", "16:00"), [{ unitSale: "900.00" }], "USD");
      await jobDone(null, sgt("2023-01-23", "16:00"), [{ unitSale: "901.00" }], "USD");
      await jobDone(STAFF.mechanic1, null, [{ unitSale: "902.00" }]);

      const counted = async (month: string) => {
        const rows = await summary(tx, month);
        const mech = mechanicRow(rows, STAFF.mechanic1)!;
        const reserve = partyRow(rows, "reserve");
        return {
          own: [mech.service_revenue, mech.service_after_cc],
          other: [reserve.service_revenue, reserve.service_after_cc],
        };
      };
      for (const month of [JAN, FEB, MAR]) {
        expect(await counted(month), month).toEqual(await inReports(tx, month));
      }
      // Spelled out: 1,000 and 1.5 x 80.10 in January; 200 a second later.
      expect((await counted(JAN)).own[0]).toBe("1120.15");
      expect((await counted(JAN)).other).toEqual(["650.00", "455.00"]);
      expect(await counted(FEB)).toEqual({
        own: ["200.00", "140.00"],
        other: ["70.00", "49.00"],
      });
      expect(await counted(MAR)).toEqual({ own: ["0.00", "0.00"], other: ["0.00", "0.00"] });
    });
  });

  it("my_service_pay is the payout_summary row in every month: caps that change, carry-over, a reversed payment, labour and other people's jobs", async () => {
    await inTransaction(conn, async (tx) => {
      // mechanic1 (Marcus Tan) is topped up before mechanic2 (Nur Aisyah).
      await setRule(tx, STAFF.mechanic1, "1000.00", JAN);
      await setRule(tx, STAFF.mechanic1, "500.00", MAR);
      await setRule(tx, STAFF.mechanic2, "600.00", FEB);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "2000.00"); // own 1,400
      await jobOn(tx, "2023-01-11", STAFF.mechanic2, "500.00"); // other 350: no rule yet
      await jobOn(tx, "2023-02-10", STAFF.mechanic1, "500.00"); // own 350
      await jobOn(tx, "2023-02-11", STAFF.mechanic2, "200.00"); // own 140
      await jobOn(tx, "2023-02-12", null, "1500.00"); // other 1,050
      await jobOn(tx, "2023-03-10", STAFF.mechanic1, "1000.00"); // own 700
      const to = (staffId: string, month: string, amount: string) =>
        recordPayout(tx, { kind: "mechanic_pay", staffId, month, amount });
      await recordPayout(tx, {
        kind: "reserve_labour",
        amount: "100.00",
        payee: "Ah Seng",
        month: FEB,
      });
      const twice = await to(STAFF.mechanic1, JAN, "1000.00");
      await reversePayout(tx, twice.payout_id, "Paid twice");
      await to(STAFF.mechanic1, JAN, "400.00");
      await to(STAFF.mechanic1, FEB, "1000.00");
      await to(STAFF.mechanic2, FEB, "100.00");

      const seen: Record<string, (string | null)[]> = {};
      for (const month of ["2022-12-01", JAN, FEB, MAR, "2023-04-01"]) {
        const rows = await summary(tx, month);
        for (const [name, claims, staffId] of [
          ["Marcus", MECHANIC1, STAFF.mechanic1],
          ["Nur", MECHANIC2, STAFF.mechanic2],
        ] as const) {
          const mine = (await myPay(tx, claims, month)).filter((r) => r.row_kind === "pay");
          expect(mine, `${name} ${month}`).toHaveLength(1);
          expect(mine[0], `${name} ${month}`).toMatchObject({
            ...asMine(mechanicRow(rows, staffId)),
            period_month: month,
            tracked_from: JAN,
            settled: month < JAN,
          });
          const { monthly_cap, top_up, pay, paid, carry_over, carry_from } = mine[0];
          seen[`${name} ${month}`] = [monthly_cap, top_up, pay, paid, carry_over, carry_from];
        }
      }
      // cap, top-up, pay, paid, carry-over and the first month still owed
      expect(seen).toEqual({
        "Marcus 2022-12-01": [null, null, null, null, null, null],
        "Nur 2022-12-01": [null, null, null, null, null, null],
        "Marcus 2023-01-01": ["1000.00", "0.00", "1000.00", "400.00", "0.00", null],
        "Nur 2023-01-01": [null, null, null, null, null, null],
        // 1,050 less 100 of labour: 650 takes Marcus to his cap, 300 is left.
        "Marcus 2023-02-01": ["1000.00", "650.00", "1000.00", "1000.00", "600.00", JAN],
        "Nur 2023-02-01": ["600.00", "300.00", "440.00", "100.00", "0.00", null],
        "Marcus 2023-03-01": ["500.00", "0.00", "500.00", "0.00", "600.00", JAN],
        "Nur 2023-03-01": ["600.00", "0.00", "0.00", "0.00", "340.00", FEB],
        "Marcus 2023-04-01": ["500.00", "0.00", "0.00", "0.00", "1100.00", JAN],
        "Nur 2023-04-01": ["600.00", "0.00", "0.00", "0.00", "340.00", FEB],
      });
    });
  });
});

// ---------------------------------------------------------------------------
// 3e. The month the pages open on, worked out in the database
// ---------------------------------------------------------------------------

describe.skipIf(!isolatedDatabase())("the month the pay figures open on", () => {
  /** private.payout_default_month at `at`, checked against the pages' own rule. */
  async function opensOn(tx: pg.Client, at: string): Promise<string> {
    await ownerMode(tx);
    const { rows } = await tx.query<{ month: string; tracked: string | null }>(
      `select to_char(private.payout_default_month($1::timestamptz), 'YYYY-MM-DD') as month,
              to_char(private.payouts_tracked_from(), 'YYYY-MM-DD') as tracked`,
      [at],
    );
    const { month, tracked } = rows[0];
    expect(monthStart(parseMonth(undefined, new Date(at), tracked && monthOf(tracked))), at).toBe(
      month,
    );
    return month;
  }
  const NOV_28 = "2023-11-28T02:00:00Z";
  // Midnight in the shop is 16:00 UTC the day before.
  const LAST_OF_NOV = "2023-11-30T15:59:59Z";
  const FIRST_OF_DEC = "2023-11-30T16:00:00Z";

  it("with no rule and no payout: last month, which turns at the shop's midnight", async () => {
    await inTransaction(conn, async (tx) => {
      expect(await opensOn(tx, NOV_28)).toBe("2023-10-01");
      expect(await opensOn(tx, LAST_OF_NOV)).toBe("2023-10-01");
      expect(await opensOn(tx, FIRST_OF_DEC)).toBe("2023-11-01");
      expect(await opensOn(tx, "2023-12-31T15:59:59Z")).toBe("2023-11-01");
      expect(await opensOn(tx, "2023-12-31T16:00:00Z")).toBe("2023-12-01");
    });
  });

  it("never before the first rule's month, never after this month", async () => {
    await inTransaction(conn, async (tx) => {
      // From a later month than the clock's: this month, not a future one.
      await setRule(tx, STAFF.mechanic1, "3000.00", "2024-02-01");
      expect(await opensOn(tx, NOV_28)).toBe("2023-11-01");
      expect(await opensOn(tx, FIRST_OF_DEC)).toBe("2023-12-01");
      // From this month: last month would only say "settled".
      await setRule(tx, STAFF.mechanic2, "3000.00", "2023-11-01");
      expect(await opensOn(tx, NOV_28)).toBe("2023-11-01");
      expect(await opensOn(tx, LAST_OF_NOV)).toBe("2023-11-01");
      expect(await opensOn(tx, FIRST_OF_DEC)).toBe("2023-11-01");
      expect(await opensOn(tx, "2023-12-31T16:00:00Z")).toBe("2023-12-01");
      // From last month, or long ago: last month.
      await setRule(tx, STAFF.mechanic1, "2000.00", "2023-10-01");
      expect(await opensOn(tx, NOV_28)).toBe("2023-10-01");
      await setRule(tx, STAFF.mechanic1, "1000.00", JAN);
      expect(await opensOn(tx, NOV_28)).toBe("2023-10-01");
    });
  });

  it("payouts recorded before any rule start tracking; once there is a rule they never move it", async () => {
    await inTransaction(conn, async (tx) => {
      const reversed = await recordPayout(tx, {
        kind: "cult_commons",
        amount: "10.00",
        month: "2023-11-01",
      });
      expect(await opensOn(tx, NOV_28)).toBe("2023-11-01");
      // A reversed payout counts for nothing.
      await reversePayout(tx, reversed.payout_id, "Wrong month");
      expect(await opensOn(tx, NOV_28)).toBe("2023-10-01");
      await recordPayout(tx, { kind: "cult_commons", amount: "10.00", month: "2023-08-01" });
      expect(await opensOn(tx, NOV_28)).toBe("2023-10-01");
      await setRule(tx, STAFF.mechanic1, "3000.00", "2023-11-01");
      expect(await opensOn(tx, NOV_28)).toBe("2023-11-01");
    });
  });

  it("payout_summary and my_service_pay use it when no month is given, and say which month they used", async () => {
    await inTransaction(conn, async (tx) => {
      const { rows } = await tx.query<{ current: string; last: string }>(
        `select to_char(m, 'YYYY-MM-DD') as current, to_char(m - interval '1 month', 'YYYY-MM-DD') as last
           from date_trunc('month', private.shop_today()::timestamp) m`,
      );
      const { current, last } = rows[0];
      const read = async (claims: Claims, sql: string, params: unknown[] = []) => {
        await actAs(tx, claims);
        return (await tx.query<{ r: string; month: string }>(sql, params)).rows;
      };
      /** With no month, with a null one and with `month` given: the same rows. */
      const expectOpensOn = async (month: string) => {
        for (const [claims, fn] of [
          [ADMIN, "public.payout_summary"],
          [MECHANIC1, "public.my_service_pay"],
        ] as const) {
          const select = `select f::text as r, to_char(f.period_month, 'YYYY-MM-DD') as month from ${fn}`;
          const got = await read(claims, `${select}() f`);
          expect(got.length, fn).toBeGreaterThan(0);
          expect(new Set(got.map((r) => r.month)), fn).toEqual(new Set([month]));
          expect(got, fn).toEqual(await read(claims, `${select}($1::date) f`, [month]));
          expect(got, fn).toEqual(await read(claims, `${select}(null) f`));
        }
      };
      // Nobody on service pay: nothing for the mechanic, last month for the owner.
      expect(await read(MECHANIC1, "select * from public.my_service_pay()")).toEqual([]);
      expect(
        (await read(ADMIN, "select period_month::text as month from public.payout_summary()")).map(
          (r) => r.month,
        ),
      ).toContain(last);
      await setRule(tx, STAFF.mechanic1, "3000.00", current);
      await expectOpensOn(current);
      await setRule(tx, STAFF.mechanic1, "2000.00", JAN);
      await jobOn(tx, "2023-01-10", STAFF.mechanic1, "1000.00");
      await expectOpensOn(last);
      // The list of payments still needs its month.
      await actAs(tx, ADMIN);
      await failsWith(tx, () => tx.query("select * from public.list_payouts(null)"), {
        code: "22004",
      });
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Access: admins only
// ---------------------------------------------------------------------------

describe.skipIf(!isolatedDatabase())("D276: only admins see or record payouts", () => {
  it("a manager, a mechanic, a customer and anon read nothing and can call no payout RPC", async () => {
    await inTransaction(conn, async (tx) => {
      await setRule(tx, STAFF.mechanic1, "3000.00", JAN);
      const p = await recordPayout(tx, { kind: "cult_commons", amount: "10.00", month: JAN });
      await ownerMode(tx);
      const customer = customerClaims(
        await createAuthUser(tx, `payouts-${randomUUID().slice(0, 8)}@example.com`),
      );
      const calls: [string, unknown[]][] = [
        ["select * from public.payout_summary($1::date)", [JAN]],
        ["select * from public.payout_summary()", []],
        ["select * from public.list_payouts($1::date)", [JAN]],
        ["select * from public.set_service_pay_rule($1, '1', $2::date)", [STAFF.mechanic1, FEB]],
        [
          "select * from public.record_payout($1, 'cult_commons', '1', $2::date)",
          [randomUUID(), JAN],
        ],
        ["select * from public.reverse_payout($1, 'No')", [p.payout_id]],
      ];
      for (const claims of [MANAGER, MECHANIC1, customer]) {
        await actAs(tx, claims);
        for (const table of ["payouts", "payout_reversals", "service_pay_rules"]) {
          expect(
            await scalar<number>(tx, `select count(*)::int from public.${table}`),
            `${table}`,
          ).toBe(0);
        }
        for (const [sql, params] of calls) {
          await failsWith(tx, () => tx.query(sql, params), { code: "42501" });
        }
      }
      await actAs(tx, ANON);
      for (const table of ["payouts", "payout_reversals", "service_pay_rules"]) {
        await failsWith(tx, () => tx.query(`select 1 from public.${table}`), { code: "42501" });
      }
      for (const [sql, params] of calls) {
        await failsWith(tx, () => tx.query(sql, params), { code: "42501" });
      }
      // The admin reads them; nobody reads the fingerprint.
      await actAs(tx, ADMIN);
      expect(await scalar<number>(tx, "select count(*)::int from public.payouts")).toBe(1);
      await failsWith(tx, () => tx.query("select request_fingerprint from public.payouts"), {
        code: "42501",
      });
    });
  });
});
