/**
 * The job page in one read (ADR-031): public.job_page.
 *
 * It is SECURITY INVOKER, so nothing in it decides access. What is pinned
 * here is that each part of the document equals what that part's own view,
 * table or function gives the same person, that costs are not in it at all
 * without the permission for them, and that the two parts the page can do
 * without fail alone.
 *
 * The jobs are committed once to the file's own clone; every test after
 * that only reads, or is rolled back.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { getJobPage } from "@/lib/domain/job-page";

import { LOCATION, STAFF } from "../fixtures/ids";
import { refundObject } from "../fixtures/stripe";
import { appClient } from "./app-client";
import { createConsignor, intakeQuantity, staffWith } from "./consignment-fixtures";
import { attachmentPath, createAuthUser, customerClaims } from "./customer-fixtures";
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
import { proposePart, quoted } from "./indent-fixtures";
import {
  ADMIN,
  MANAGER,
  MECHANIC1,
  MECHANIC2,
  addPart,
  addStock,
  makeProduct,
  newJob,
} from "./inventory-fixtures";
import {
  answered,
  deliver,
  fitPartOnly,
  ownerLink,
  pay,
  recordCounter,
  startDepositCheckout,
  voidCounter,
} from "./payment-fixtures";
import {
  addManualLine,
  failsWith,
  makeCustomer,
  makeService,
  ownerMode,
  voidLine,
} from "./workshop-fixtures";

type Json = Record<string, unknown>;
type Line = Json & { id: string; costs: Json | null; part: Json | null };
type Request = Json & { id: string; has_cost: boolean | null; purchase: Json | null };
type Payments = {
  deposits: Json[];
  payments: Json[];
  counter_payments: (Json & { voided: Json | null })[];
  issues: Json[];
  link: Json | null;
  totals: Json;
};
type JobPage = {
  job: Json & { customer: Json; bike: Json; appointment: Json | null };
  staff: Json[];
  assignments: Json[];
  timeline: Json[];
  lines: Line[];
  totals: Json | null;
  yield: Json | null;
  photos: { photos: Json[]; stray_objects: Json[] };
  locations: Json[];
  requests: Request[];
  quote: Json | null;
  unfitted: Json | null;
  payments: Payments | { error: string };
  build: Json | null;
  packages: Json[];
  build_orders: Json[];
  default_consignor: { id: string; label: string } | null;
};

type World = {
  buyer: Claims;
  receiver: Claims;
  left: Claims;
  customer: Claims;
  /** A job with a paid deposit, a fitted part, a service still to fit, money at the counter and a link. */
  paidJob: string;
  paidRequests: { part: string; service: string };
  linkId: string;
  linkToken: string;
  voidedCounter: string;
  /** A job built from a package, with a consigned part and its own online order. */
  buildJob: string;
  consignedLine: string;
  orders: { own: string; anyone: string; theirs: string; another: string };
  /** A job on which a part was proposed and nothing else has happened. */
  proposedJob: string;
  proposedPart: string;
  /** A job on which nothing has happened. */
  quietJob: string;
};

const ORDER = "gid://shopify/Order/9900001";
const read = (tx: Connection, id: string, rows?: number) =>
  rows === undefined
    ? scalar<JobPage | null>(tx, "select public.job_page($1)", [id])
    : scalar<JobPage | null>(tx, "select public.job_page($1, $2)", [id, rows]);
const money = (page: JobPage) => {
  expect(page.payments).not.toHaveProperty("error");
  return page.payments as Payments;
};

async function build(tx: Connection): Promise<World> {
  const buyer = await staffWith(tx, ["manage_purchasing"]);
  const receiver = await staffWith(tx, ["manage_consignments"]);
  const left = await staffWith(tx, []);
  await tx.query("update public.staff set active = false where id = $1", [left.staffId]);
  const customer = customerClaims(await createAuthUser(tx, `c-${randomUUID()}@example.com`));

  // The paid job ------------------------------------------------------------
  const d = await answered(tx);
  await pay(tx, await startDepositCheckout(tx, d));
  await actAs(tx, ADMIN);
  await addStock(tx, d.productId, 5);
  const fitted = await scalar<string>(tx, "select public.fit_part_request($1, $2, $3)", [
    d.partId,
    randomUUID(),
    LOCATION.shopFloor,
  ]);
  expect(fitted).toBeTruthy();
  await addManualLine(tx, { workOrderId: d.job.id, price: "30.00", cost: "4.50" });
  const undone = await addManualLine(tx, { workOrderId: d.job.id, price: "99.00", cost: "1.00" });
  await voidLine(tx, undone, "Typed twice");
  await recordCounter(tx, { workOrderId: d.job.id, amount: "10.00" });
  const mistake = await recordCounter(tx, { workOrderId: d.job.id, amount: "7.00" });
  await voidCounter(tx, mistake.counter_payment_id);
  await actAs(tx, ADMIN);
  await tx.query("select public.assign_staff($1, $2, 'lead')", [d.job.id, STAFF.mechanic1]);
  await tx.query("select public.add_work_order_note($1, $2, 'diagnosis', 'Headset is worn')", [
    randomUUID(),
    d.job.id,
  ]);
  const link = await ownerLink(tx, d.job.id, { amount: "110.00" });
  for (const caption of ["Before", "After"]) {
    const id = randomUUID();
    await tx.query(
      `insert into public.attachments
         (id, entity_type, entity_id, storage_bucket, storage_path, media_type, visibility, caption)
       values ($1, 'work_order', $2, 'media-internal', $3, 'image/jpeg', 'internal', $4)`,
      [id, d.job.id, attachmentPath("work_order", d.job.id, id), caption],
    );
  }

  // The build job -----------------------------------------------------------
  await actAs(tx, ADMIN);
  const buildJob = await newJob(tx);
  await ownerMode(tx);
  const labour = await makeService(tx, { name: `Labour ${randomUUID()}`, price: "180.00" });
  const packageId = randomUUID();
  const retiredId = randomUUID();
  await tx.query(
    `insert into public.build_packages
       (id, kind, name, price, labour_amount, labour_service_id, archived_at)
     values ($1, 'full_build', 'Classic build', 390, 180, $3, null),
            ($2, 'full_build', 'Retired build', 300, 180, $3, now())`,
    [packageId, retiredId, labour],
  );
  const consignorId = await createConsignor(tx, { displayName: "Hana Consigns" });
  const shopPart = await makeProduct(tx, { price: "300.00", cost: "120.00" });
  await actAs(tx, ADMIN);
  await addStock(tx, shopPart, 3);
  const consigned = await intakeQuantity(tx, {
    consignorId,
    agreed: "11.00",
    asking: "31.00",
    quantity: 4,
  });
  await tx.query("select public.set_work_order_build($1, $2, $3, null)", [
    buildJob.id,
    packageId,
    randomUUID(),
  ]);
  await addPart(tx, { workOrderId: buildJob.id, productId: shopPart });
  const consignedPart = await addPart(tx, {
    workOrderId: buildJob.id,
    productId: consigned.product_id,
  });
  await tx.query("select public.set_build_line_extra($1, true)", [consignedPart.line_id]);
  await tx.query("select public.fit_build_to_budget($1)", [buildJob.id]);

  // Builds bought online: this job's, two it could be, and somebody else's.
  await ownerMode(tx);
  const buildCustomer = await scalar<string>(
    tx,
    "select customer_id from public.work_orders where id = $1",
    [buildJob.id],
  );
  const stranger = await makeCustomer(tx);
  const orders = {
    own: randomUUID(),
    anyone: randomUUID(),
    theirs: randomUUID(),
    another: randomUUID(),
  };
  const saleId = randomUUID();
  await tx.query(
    `insert into public.sales (id, source, shopify_order_id, recognized_at, currency)
     values ($1, 'online_shopify', $2, now(), 'SGD')`,
    [saleId, ORDER],
  );
  for (const [i, [id, customerId, jobId]] of (
    [
      [orders.anyone, null, null],
      [orders.theirs, buildCustomer, null],
      [orders.another, stranger, null],
      [orders.own, buildCustomer, buildJob.id],
    ] as const
  ).entries()) {
    await tx.query(
      `insert into public.build_orders
         (id, sale_id, shopify_order_id, shopify_order_name, shopify_line_item_id, build_package_id,
          amount, currency, customer_id, work_order_id, linked_at, created_at)
       values ($1, $2, '${ORDER}', '#1001', $3, $4, 390, 'SGD', $5, $6,
               case when $6::uuid is not null then now() end,
               now() - interval '1 day' + $7 * interval '1 minute')`,
      [id, saleId, `li-${i}`, packageId, customerId, jobId, i],
    );
  }

  // A job with only a proposed part, bought from a supplier ------------------
  const p = await quoted(tx);
  await tx.query("select public.withdraw_quote(id) from public.quotes where work_order_id = $1", [
    p.job.id,
  ]);
  const proposedJob = await newJob(tx);
  const proposedPart = await proposePart(tx, {
    workOrderId: proposedJob.id,
    productId: p.productId,
    cost: "71.50",
    supplierId: p.supplierId,
  });
  const quietJob = await newJob(tx);

  return {
    buyer: buyer.claims,
    receiver: receiver.claims,
    left: left.claims,
    customer,
    paidJob: d.job.id,
    paidRequests: { part: d.partId, service: d.serviceRequestId },
    linkId: link.linkId,
    linkToken: link.token,
    voidedCounter: mistake.counter_payment_id,
    buildJob: buildJob.id,
    consignedLine: consignedPart.line_id,
    orders,
    proposedJob: proposedJob.id,
    proposedPart,
    quietJob: quietJob.id,
  };
}

describe.skipIf(!isolatedDatabase())("the job page in one read (ADR-031)", () => {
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
    }) satisfies Record<string, Claims>;
  const SEES_COSTS = ["admin", "manager", "mechanic with view_costs"];
  const SEES_PURCHASES = [...SEES_COSTS, "mechanic with manage_purchasing"];
  const jobs = () => [w.paidJob, w.buildJob, w.proposedJob, w.quietJob];
  /** Every member of staff on every job. */
  const each = async (
    fn: (tx: Connection, page: JobPage, id: string, who: string) => Promise<void>,
  ) => {
    for (const [who, claims] of Object.entries(staff())) {
      await asUser(conn, claims, async (tx) => {
        for (const id of jobs()) await fn(tx, (await read(tx, id))!, id, who);
      });
    }
  };

  describe("who gets a page", () => {
    it("nobody without a session may call it", async () => {
      await asAnon(conn, (tx) =>
        failsWith(tx, () => tx.query("select public.job_page($1)", [w.paidJob]), { code: "42501" }),
      );
    });

    it("someone who is not active staff finds no job, and an unknown id has no page", async () => {
      for (const claims of [w.left, w.customer]) {
        await asUser(conn, claims, async (tx) => expect(await read(tx, w.paidJob)).toBeNull());
      }
      await asUser(conn, ADMIN, async (tx) => expect(await read(tx, randomUUID())).toBeNull());
    });
  });

  it("holds the job, its people, places and photos as their own queries give them", async () => {
    await each(async (tx, page, id, who) => {
      const [job] = await rowsAsJson(
        tx,
        `select id, job_number, status, currency, requested_work, intake_notes, internal_notes,
                completion_notes, approval_flag, approval_note, checked_in_at, status_changed_at,
                started_at, completed_at, ready_for_collection_at, collected_at, cancelled_at,
                cancellation_reason
           from public.work_orders where id = $1`,
        [id],
      );
      expect(page.job, who).toMatchObject(job);
      const [customer] = await rowsAsJson(
        tx,
        `select c.id, c.first_name, c.last_name, c.display_name, c.email, c.phone, c.archived_at
           from public.customers c join public.work_orders w on w.customer_id = c.id where w.id = $1`,
        [id],
      );
      expect(page.job.customer, who).toEqual(customer);
      expect(page.assignments, who).toEqual(
        await rowsAsJson(
          tx,
          `select staff_id, role, assigned_at from public.work_order_assignments
            where work_order_id = $1 and unassigned_at is null order by assigned_at`,
          [id],
        ),
      );
      expect(page.staff, who).toHaveLength(
        await scalar(tx, "select count(*)::int from public.staff_directory()"),
      );
      expect(page.locations, who).toEqual(
        await rowsAsJson(
          tx,
          `select id, name, kind, active, sort_order from public.locations
            order by active desc, sort_order, name`,
        ),
      );
      expect(page.photos, who).toEqual(
        await scalar(tx, "select public.record_photos('work_order', $1)", [id]),
      );
    });
    await asUser(conn, MECHANIC2, async (tx) => {
      const page = (await read(tx, w.paidJob))!;
      expect(page.photos.photos.map((p) => p.caption).sort()).toEqual(["After", "Before"]);
      expect(page.assignments).toMatchObject([{ staff_id: STAFF.mechanic1, role: "lead" }]);
    });
  });

  it("has every key the app reads from it (app-client.ts)", async () => {
    for (const [who, claims] of Object.entries(staff())) {
      await asUser(conn, claims, async (tx) => {
        for (const id of jobs()) {
          const page = (await getJobPage(appClient(tx), id))!;
          expect(page.job.id, who).toBe(id);
          expect(page.payments, who).not.toBeNull();
        }
        // The jobs with the most on them have something in every part.
        const paid = (await getJobPage(appClient(tx), w.paidJob))!;
        expect(paid.photos.length, who).toBe(2);
        expect(paid.indent.requests.length, who).toBeGreaterThan(0);
        expect(paid.indent.quote, who).not.toBeNull();
        expect(paid.unfitted, who).not.toBeNull();
        const built = (await getJobPage(appClient(tx), w.buildJob))!;
        expect(built.build, who).not.toBeNull();
        expect(built.packages.length, who).toBeGreaterThan(0);
        expect(built.linkedOrder?.id, who).toBe(w.orders.own);
        expect(built.unlinkedOrders.length, who).toBeGreaterThan(0);
      });
    }
  });

  it("gives the newest events, one more than asked for", async () => {
    await asUser(conn, MECHANIC2, async (tx) => {
      const all = await rowsAsJson(
        tx,
        "select * from public.work_order_timeline($1, 500) order by created_at desc, id desc",
        [w.paidJob],
      );
      expect(all.length).toBeGreaterThan(5);
      expect((await read(tx, w.paidJob))!.timeline).toEqual(all);
      expect((await read(tx, w.paidJob, 3))!.timeline).toEqual(all.slice(0, 4));
    });
  });

  describe("lines and totals", () => {
    it("holds every line, voided ones too, and the total as Postgres sums it", async () => {
      await each(async (tx, page, id, who) => {
        const rows = await rowsAsJson(
          tx,
          `select id, line_type, description_snapshot, quantity, unit_sale_price_snapshot, sale_total,
                  currency, cost_pending, created_by, created_at, voided_at, voided_by, void_reason
             from public.work_order_line_items where work_order_id = $1 order by created_at, id`,
          [id],
        );
        expect(page.lines, who).toHaveLength(rows.length);
        for (const [i, row] of rows.entries()) expect(page.lines[i], who).toMatchObject(row);
        const [totals] = await rowsAsJson(
          tx,
          `select currency, line_count, sale_total from public.work_order_totals
            where work_order_id = $1`,
          [id],
        );
        expect(page.totals, who).toEqual(totals ?? null);
      });
    });

    it("gives costs, shares and the yield to view_costs holders only (D30)", async () => {
      await each(async (tx, page, id, who) => {
        if (!SEES_COSTS.includes(who)) {
          expect(
            page.lines.map((l) => l.costs),
            who,
          ).toEqual(page.lines.map(() => null));
          expect(page.yield, who).toBeNull();
          return;
        }
        const costs = await rowsAsJson(
          tx,
          `select id, unit_direct_cost_snapshot as unit_direct_cost, cost_total, yield_total,
                  cult_commons_rate_snapshot as cult_commons_rate, cult_commons_share
             from public.work_order_line_items_staff where work_order_id = $1
            order by created_at, id`,
          [id],
        );
        expect(
          page.lines.map((l) => ({ id: l.id, ...l.costs })),
          who,
        ).toEqual(costs);
        const [row] = await rowsAsJson(tx, "select * from public.work_order_yield($1)", [id]);
        expect(page.yield, who).toEqual(row ?? null);
      });
      await asUser(conn, MECHANIC1, async (tx) => {
        const page = (await read(tx, w.paidJob))!;
        expect(page.lines.map((l) => l.costs!.unit_direct_cost)).toEqual(
          expect.arrayContaining([70, 4.5, 1]),
        );
      });
    });

    it("hides every cost from the whole document without view_costs", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        for (const id of jobs()) {
          const text = JSON.stringify(await read(tx, id));
          // The parts' costs, the consignor's agreed amount and the supplier's price.
          for (const cost of [70, 4.5, 120, 11, 71.5]) {
            expect(text, `${id} ${cost}`).not.toMatch(
              new RegExp(`(cost|agreed)[a-z_]*":${cost}(\\.0+)?[,}]`),
            );
          }
          expect(text).not.toContain("agreed_amount");
        }
      });
    });

    it("says what a part is, where it came from and whose it is, never the payout (D44)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await read(tx, w.buildJob))!;
        const line = page.lines.find((l) => l.id === w.consignedLine)!;
        expect(line.part).toMatchObject({
          location_id: LOCATION.shopFloor,
          on_hand: 3,
          consigned: { consignor_name: "Hana Consigns" },
        });
        expect(Object.keys(line.part!.consigned as Json).sort()).toEqual([
          "consignor_name",
          "item_id",
          "short_id",
        ]);
        // Labour is not a part.
        expect(page.lines.filter((l) => l.line_type !== "inventory").map((l) => l.part)).toEqual([
          null,
        ]);
      });
    });
  });

  describe("indent parts and the quote (D140-D147)", () => {
    it("holds each request, with costs and suppliers only for who may see them", async () => {
      await each(async (tx, page, id, who) => {
        const rows = await rowsAsJson(
          tx,
          `select id, kind, status, description, quantity, unit_sale_price, line_total, currency,
                  product_id, service_id, cancel_reason, work_order_line_item_id, created_at
             from public.job_part_requests where work_order_id = $1 order by created_at, id`,
          [id],
        );
        expect(page.requests, who).toHaveLength(rows.length);
        for (const [i, row] of rows.entries()) expect(page.requests[i], who).toMatchObject(row);
        const purchases = await rowsAsJson(
          tx,
          `select s.id, s.expected_unit_cost, s.supplier_id, s.supplier_name
             from public.job_part_requests_staff s join public.job_part_requests r on r.id = s.id
            where s.work_order_id = $1 order by r.created_at, r.id`,
          [id],
        );
        expect(
          page.requests.filter((r) => r.purchase).map((r) => ({ id: r.id, ...r.purchase })),
          who,
        ).toEqual(SEES_PURCHASES.includes(who) ? purchases : []);
        for (const r of page.requests) {
          expect(r.has_cost === null, who).toBe(!SEES_COSTS.includes(who));
        }
      });
      await asUser(conn, w.buyer, async (tx) => {
        const [request] = (await read(tx, w.proposedJob))!.requests;
        expect(request).toMatchObject({
          id: w.proposedPart,
          status: "proposed",
          has_cost: null,
          purchase: { expected_unit_cost: 71.5 },
        });
      });
    });

    it("finds the shelf that holds most of a part, and the item still to fit (R-082)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await read(tx, w.paidJob))!;
        const part = page.requests.find((r) => r.id === w.paidRequests.part)!;
        expect(part).toMatchObject({
          status: "fitted",
          on_hand: 3,
          stock_location_id: LOCATION.shopFloor,
        });
        expect(page.unfitted).toEqual({ item_count: 1, quoted_total: 25, currency: "SGD" });
        const [row] = await rowsAsJson(
          tx,
          `select item_count, quoted_total, currency
             from public.work_order_unfitted_requests where work_order_id = $1`,
          [w.paidJob],
        );
        expect(page.unfitted).toEqual(row);
        expect((await read(tx, w.quietJob))!.unfitted).toBeNull();
      });
    });

    it("says that a voided part goes back to its request, and who bought it (D160)", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        const lineId = await scalar<string>(
          tx,
          "select work_order_line_item_id from public.job_part_requests where id = $1",
          [w.paidRequests.part],
        );
        await voidLine(tx, lineId, "Wrong size");
        const page = (await read(tx, w.paidJob))!;
        expect(page.requests.find((r) => r.id === w.paidRequests.part)).toMatchObject({
          status: "approved",
          unfitted_bought_outside: false,
        });
        expect(page.unfitted).toMatchObject({ item_count: 2, quoted_total: 265 });
      });
    });

    it("holds the newest quote", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const [quote] = await rowsAsJson(
          tx,
          `select id, status, channel, total, currency, sent_at, expires_at, answered_at, answered_name
             from public.quotes where work_order_id = $1 order by sent_at desc limit 1`,
          [w.paidJob],
        );
        expect(quote.status).toBe("answered");
        expect((await read(tx, w.paidJob))!.quote).toEqual(quote);
        expect((await read(tx, w.proposedJob))!.quote).toBeNull();
      });
    });
  });

  describe("payments (D151-D161)", () => {
    it("holds deposits, payments, issues and totals as their own views give them", async () => {
      await each(async (tx, page, id, who) => {
        const paid = money(page);
        const [totals] = await rowsAsJson(
          tx,
          `select currency, paid_online, refunded_online, net_paid_online, job_total, balance_due,
                  paid_ahead, held_over_total, paid_at_counter, net_paid, processing_online
             from public.work_order_payment_totals where work_order_id = $1`,
          [id],
        );
        expect(paid.totals, who).toEqual(totals);
        expect(paid.deposits, who).toEqual(
          await rowsAsJson(
            tx,
            `select quote_id, sent_at, answered_at, deposit_percent, deposit_amount, currency, state,
                    part_request_ids
               from public.quote_deposits where work_order_id = $1 order by sent_at`,
            [id],
          ),
        );
        expect(paid.issues, who).toEqual(
          await rowsAsJson(
            tx,
            `select payment_id, counter_payment_id, issue, severity, message, since
               from public.payment_issues where work_order_id = $1 order by since`,
            [id],
          ),
        );
        const payments = await rowsAsJson(
          tx,
          `select id, kind, quote_id, amount, amount_received, refunded_amount, currency, status,
                  checkout_completed_at, created_at, paid_at, checked_at, stripe_session_expires_at,
                  stripe_payment_intent_id, livemode
             from public.payments where work_order_id = $1 order by created_at`,
          [id],
        );
        expect(paid.payments, who).toEqual(payments.map((p) => ({ ...p, refund_pending: false })));
        expect(paid.counter_payments, who).toEqual(
          await rowsAsJson(
            tx,
            `select c.id, c.kind, c.quote_id, c.amount, c.currency, c.method, c.received_at,
                    c.reference, c.note, c.recorded_by, c.created_at, c.needs_review, c.reviewed_at,
                    (select jsonb_build_object('kind', v.kind, 'reason', v.reason,
                              'voided_by', v.voided_by, 'voided_at', v.voided_at)
                       from public.counter_payment_voids v where v.counter_payment_id = c.id) as voided
               from public.counter_payments c where c.work_order_id = $1
              order by c.received_at, c.created_at`,
            [id],
          ),
        );
      });
      await asUser(conn, MECHANIC2, async (tx) => {
        const paid = money((await read(tx, w.paidJob))!);
        // Half of the part's 240.00, then 10.00 at the counter (the 7.00 was voided).
        expect(paid.payments).toMatchObject([{ kind: "deposit", status: "paid", amount: 120 }]);
        expect(paid.deposits).toMatchObject([{ deposit_percent: 50, deposit_amount: 120 }]);
        expect(paid.totals).toMatchObject({ job_total: 270, net_paid: 130, balance_due: 140 });
        expect(
          Object.fromEntries(paid.counter_payments.map((c) => [c.amount, c.voided?.kind ?? null])),
        ).toEqual({ 10: null, 7: "recorded_in_error" });
      });
    });

    it("shows the live payment link, never its token or the token's hash", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        const page = (await read(tx, w.paidJob))!;
        expect(Object.keys(money(page).link!).sort()).toEqual([
          "amount_at_send",
          "channel",
          "created_at",
          "expires_at",
          "id",
          "sent_by",
          "valid_days",
        ]);
        const text = JSON.stringify(page);
        expect(text).not.toContain(w.linkToken);
        expect(text).not.toContain("token");
        expect(money((await read(tx, w.quietJob))!).link).toBeNull();
      });
    });

    it("shows only the live link: a withdrawn one is no link", async () => {
      const link = async (tx: Connection, id: string) => {
        await actAs(tx, MECHANIC2);
        return money((await read(tx, id))!).link;
      };
      await inTransaction(conn, async (tx) => {
        expect(await link(tx, w.paidJob)).toMatchObject({ id: w.linkId });
        for (const job of [w.paidJob, w.quietJob]) {
          await ownerMode(tx);
          await tx.query(
            `insert into public.balance_links
               (id, work_order_id, token_hash, channel, expires_at, amount_at_send, sent_by,
                withdrawn_at, withdrawn_reason)
             values (gen_random_uuid(), $1, sha256(gen_random_uuid()::text::bytea), 'link',
                     clock_timestamp() + interval '7 days', 10, $2, clock_timestamp(), 'reopened')`,
            [job, STAFF.admin],
          );
        }
        expect(await link(tx, w.paidJob)).toMatchObject({ id: w.linkId });
        expect(await link(tx, w.quietJob)).toBeNull();
      });
    });

    it("says while a refund is on its way in Stripe, and not once it is decided", async () => {
      await inTransaction(conn, async (tx) => {
        const d = await answered(tx);
        const paid = await startDepositCheckout(tx, d);
        await pay(tx, paid);
        const pending = async () => {
          await actAs(tx, MECHANIC2);
          return money((await read(tx, d.job.id))!).payments.map((p) => p.refund_pending);
        };
        expect(await pending()).toEqual([false]);
        for (const [status, waiting] of [
          ["pending", true],
          ["requires_action", true],
          ["succeeded", false],
        ] as const) {
          await deliver(
            tx,
            status === "pending" ? "refund.created" : "refund.updated",
            refundObject({
              id: `re_${paid.pi.slice(3)}`,
              paymentIntent: paid.pi,
              amountCents: 500,
              status,
            }),
          );
          expect(await pending(), status).toEqual([waiting]);
        }
      });
    });
  });

  describe("a part that cannot be read", () => {
    /** The page as `claims`, after the owner takes `relation` away from staff. */
    const without = (relation: string) =>
      inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        await tx.query(`revoke select on ${relation} from authenticated`);
        await actAs(tx, MECHANIC2);
        return (await read(tx, w.paidJob))!;
      });

    it("payments: the page goes on without them", async () => {
      const page = await without("public.payment_issues");
      expect(page.payments).toEqual({ error: "42501" });
      expect(page.lines.length).toBeGreaterThan(0);
      expect(page.unfitted).toMatchObject({ item_count: 1 });
    });

    it("the memo of items still to fit: the page goes on without it", async () => {
      const page = await without("public.work_order_unfitted_requests");
      expect(page.unfitted).toEqual({ error: "42501" });
      expect(page.requests).toHaveLength(2);
      expect(page.payments).not.toHaveProperty("error");
    });

    it("payments that run out of the caller's time: the page has all the rest", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, MECHANIC2);
        const whole = await read(tx, w.paidJob);
        await ownerMode(tx);
        await tx.query(
          `create policy slow on public.payments as restrictive for select to authenticated
           using (pg_catalog.pg_sleep(20) is not null)`,
        );
        await actAs(tx, MECHANIC2);
        await tx.query("set local statement_timeout = '2s'");
        const page = await read(tx, w.paidJob);
        await tx.query("set local statement_timeout = 0");
        expect(page).toEqual({ ...whole, payments: { error: "57014" }, unfitted: null });
      });
    });
  });

  describe("build packages (D247-D261)", () => {
    it("holds the build's figures, its lines' list prices and its extras", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await read(tx, w.buildJob))!;
        const [summary] = await rowsAsJson(
          tx,
          `select build_package_id, name, kind, price, labour_amount, parts_budget, labour_line_id,
                  parts_count, parts_list_total, parts_total, labour_total, package_total, difference,
                  currency, extras_total
             from public.work_order_build_summary where work_order_id = $1`,
          [w.buildJob],
        );
        expect(page.build).toMatchObject(summary);
        expect(summary).toMatchObject({ parts_total: 210, package_total: 390, extras_total: 31 });
        expect(page.build!.extra_line_ids).toEqual([w.consignedLine]);
        // The shop part was brought down to the budget; its list price stays.
        expect(Object.values(page.build!.list_prices as Json).sort()).toEqual(
          [180, 300, 31].sort(),
        );
        expect((await read(tx, w.paidJob))!.build).toBeNull();
      });
    });

    it("offers the packages in use, in the shop's order", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const { packages } = (await read(tx, w.quietJob))!;
        expect(packages.map((p) => p.name)).toContain("Classic build");
        expect(packages.map((p) => p.name)).not.toContain("Retired build");
        expect(packages.map((p) => p.id)).toEqual(
          (
            await rowsAsJson(
              tx,
              `select id from public.build_packages where archived_at is null
                order by kind, sort_order, price, name`,
            )
          ).map((p) => p.id),
        );
      });
    });

    it("shows this job's online order and those that could still be its (D253-D255)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const of = async (id: string) =>
          (await read(tx, id))!.build_orders.map((o) => o.id as string).sort();
        const { own, anyone, theirs } = w.orders;
        expect(await of(w.buildJob)).toEqual([own, anyone, theirs].sort());
        // Another customer's job: only the order nobody's name is on.
        expect(await of(w.quietJob)).toEqual([anyone]);
      });
    });

    it("keeps this job's own order when many others wait", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        await tx.query(
          `insert into public.build_orders
             (sale_id, shopify_order_id, shopify_line_item_id, build_package_id, amount, currency, created_at)
           select sale_id, shopify_order_id, 'more-' || g, build_package_id, amount, currency,
                  now() - interval '9 days'
             from public.build_orders, generate_series(1, 120) g where id = $1`,
          [w.orders.own],
        );
        await actAs(tx, MECHANIC2);
        const { build_orders } = (await read(tx, w.buildJob))!;
        expect(build_orders).toHaveLength(101);
        expect(build_orders.map((o) => o.id)).toContain(w.orders.own);
      });
    });
  });

  describe("the consignor offered for a one-off item (D264)", () => {
    it("is only for staff who receive consignments", async () => {
      await each(async (_tx, page, _id, who) => {
        expect(page.default_consignor === null, who).toBe(
          !["admin", "manager", "mechanic with manage_consignments"].includes(who),
        );
      });
    });

    it("is left out when it cannot be read, and takes nothing with it", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        const whole = (await read(tx, w.paidJob))!;
        expect(whole.default_consignor).not.toBeNull();
        await ownerMode(tx);
        await tx.query(
          `create policy broken on public.consignment_items as restrictive for select to authenticated
           using (1 / (case when status = 'active' then 0 else 1 end) = 1)`,
        );
        await actAs(tx, ADMIN);
        expect(await read(tx, w.paidJob)).toEqual({ ...whole, default_consignor: null });
      });
    });

    it("is the one with the most items for sale; the same number goes by name", async () => {
      await inTransaction(conn, async (tx) => {
        const add = async (displayName: string, items: number) => {
          await ownerMode(tx);
          const id = await createConsignor(tx, { displayName });
          await actAs(tx, ADMIN);
          for (let i = 0; i < items; i++) {
            await intakeQuantity(tx, {
              consignorId: id,
              agreed: "1.00",
              asking: "2.00",
              quantity: 1,
            });
          }
          return id;
        };
        const offered = async () => (await read(tx, w.quietJob))!.default_consignor;
        const zoe = await add("Zoe", 9);
        expect(await offered()).toEqual({ id: zoe, label: "Zoe" });
        const amy = await add("Amy", 9);
        expect(await offered()).toEqual({ id: amy, label: "Amy" });
        // Past the rule that nobody with items here is archived.
        const archive = async (ids: string[] | null) => {
          await ownerMode(tx);
          await tx.query("set local session_replication_role = replica");
          await tx.query(
            `update public.consignors set archived_at = now()
              where archived_at is null and ($1::uuid[] is null or id = any ($1))`,
            [ids],
          );
          await tx.query("set local session_replication_role = origin");
          await actAs(tx, ADMIN);
        };
        await archive([amy]);
        expect(await offered()).toEqual({ id: zoe, label: "Zoe" });
        await archive(null);
        expect(await offered()).toBeNull();
      });
    });
  });

  it("a job on which nothing has happened has a page with nothing in it", async () => {
    await asUser(conn, MECHANIC2, async (tx) => {
      expect(await read(tx, w.quietJob)).toMatchObject({
        assignments: [],
        lines: [],
        photos: { photos: [], stray_objects: [] },
        requests: [],
        quote: null,
        unfitted: null,
        build: null,
        payments: { deposits: [], payments: [], counter_payments: [], issues: [], link: null },
      });
    });
  });

  it("the deposit job's rest: a cancelled item leaves nothing to fit", async () => {
    await inTransaction(conn, async (tx) => {
      const d = await answered(tx);
      await fitPartOnly(tx, d);
      const page = (await read(tx, d.job.id))!;
      expect(page.unfitted).toBeNull();
      expect(page.requests.find((r) => r.id === d.serviceRequestId)).toMatchObject({
        status: "cancelled",
        cancel_reason: "Customer fits it",
      });
    });
  });
});
