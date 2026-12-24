/**
 * What is due (public.background_work_due; PLAN D87's note of 2026-12-24;
 * DATA-MODEL §16). The minute cron runs only the steps this names, so a
 * condition that drifts from its claim function would leave work waiting
 * for ever. Each step is therefore compared with its claim function over
 * every combination of the columns the two read, with every time placed
 * just before, exactly on and just after its limit:
 *
 *   - whenever the claim hands out a row or changes one, the step is named;
 *   - a named step has something to do, so a quiet minute stays one call.
 *
 * The one exception is the queue, left alone while a job was locked in the
 * last 80 seconds: another runner is working. Rolled-back transactions; each
 * state is undone before the next one.
 */
import { randomUUID } from "node:crypto";

import type pg from "pg";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { MAX_JOB_MS } from "@/lib/integrations/shopify/config";

import { AUTH_USER } from "../fixtures/ids";
import {
  makeRider,
  offerOn125,
  openSales,
  paidBooking,
  signWaiver,
  TERMS,
} from "./adventure-fixtures";
import { customerClaims } from "./customer-fixtures";
import { actAs, connect, inTransaction, isolatedDatabase, scalar, staffClaims } from "./harness";
import { newJob } from "./inventory-fixtures";
import { ANON, pay, SERVICE, tag, type Pay } from "./payment-fixtures";
import { failsWith, ownerMode } from "./workshop-fixtures";

// The comparisons go through up to about 800 states each: a few seconds, but
// on a busy machine longer than the suite's 30.
vi.setConfig({ testTimeout: 120_000 });

let conn: pg.Client;

beforeAll(async () => {
  conn = await connect();
});

/** Every combination of the values given for each name. */
function every<T extends Record<string, readonly unknown[]>>(
  axes: T,
): { [K in keyof T]: T[K][number] }[] {
  return Object.entries(axes).reduce<Record<string, unknown>[]>(
    (states, [name, values]) => states.flatMap((s) => values.map((v) => ({ ...s, [name]: v }))),
    [{}],
  ) as { [K in keyof T]: T[K][number] }[];
}

type Probed<S> = {
  state: S;
  /** The step was named. */
  due: boolean;
  /** Its claim function handed out a row or changed one. */
  acted: boolean;
};

/**
 * For each state: writes it (`write`, with the state as $1 jsonb; times are
 * seconds from now, null is null), asks what is due, runs the claim function
 * and looks at the rows again, then undoes it all. `guarded`: a trigger
 * refuses such a direct write, so triggers are off for it (each switch makes
 * Postgres plan everything again, so only where it is needed).
 */
async function probe<S>(
  tx: pg.Client,
  step: string,
  states: S[],
  sql: { write: string; claim: string; rows: string; guarded?: boolean },
): Promise<Probed<S>[]> {
  await tx.query(`
    create or replace function pg_temp.probe(
      step text, states jsonb, write text, claim text, look text, guarded boolean
    )
    returns table (state jsonb, due boolean, acted boolean) language plpgsql as $$
    declare
      one jsonb; handed integer; was text; became text;
    begin
      for one in select value from jsonb_array_elements(states) loop
        begin
          if guarded then
            perform set_config('session_replication_role', 'replica', true);
          end if;
          execute write using one;
          if guarded then
            perform set_config('session_replication_role', 'origin', true);
          end if;
          -- As a query, not "due := ...": an expression would keep the
          -- function's plans of every state until the transaction ends.
          select step = any (public.background_work_due()) into due;
          execute look into was;
          execute claim into handed;
          execute look into became;
          state := one;
          acted := handed > 0 or was is distinct from became;
          raise exception using errcode = 'UNDO1';
        exception when sqlstate 'UNDO1' then null;
        end;
        return next;
      end loop;
    end $$`);
  const { rows } = await tx.query<Probed<S>>(
    "select * from pg_temp.probe($1, $2, $3, $4, $5, $6)",
    [step, JSON.stringify(states), sql.write, sql.claim, sql.rows, sql.guarded ?? false],
  );
  expect(rows).toHaveLength(states.length);
  return rows;
}

/** Named exactly when the claim function acts, over states that include both. */
function sameAnswer<S>(rows: Probed<S>[]): void {
  expect(rows.filter((r) => r.acted && !r.due)).toEqual([]);
  expect(rows.filter((r) => r.due && !r.acted)).toEqual([]);
  expect(rows.some((r) => r.acted)).toBe(true);
  expect(rows.some((r) => !r.acted)).toBe(true);
}

const due = (tx: pg.Client, fees = false, livemode: boolean | null = null) =>
  scalar<string[]>(tx, "select public.background_work_due($1, $2)", [fees, livemode]);

/** Closes what the seed left open, so a test sees only its own rows. */
async function quiet(tx: pg.Client): Promise<void> {
  await ownerMode(tx);
  await tx.query("set local session_replication_role = replica");
  await tx.query("update private.appointment_notices set status = 'sent', sent_at = now()");
  await tx.query(
    `update public.integration_retry_queue
        set status = 'done', resolved_at = now(), locked_at = null`,
  );
  await tx.query("set local session_replication_role = origin");
}

/** Two of the seed's products, for queue rows. */
async function twoProducts(tx: pg.Client): Promise<[string, string]> {
  const { rows } = await tx.query<{ id: string }>(
    "select id from public.products order by id limit 2",
  );
  return [rows[0].id, rows[1].id];
}

/** A rider's paid 125 booking; ends as the table owner. */
async function rideBooking(tx: pg.Client) {
  const sale = await offerOn125(tx);
  await openSales(tx);
  const rider = await makeRider(tx);
  const bookingId = await paidBooking(tx, rider, sale);
  return { rider, bookingId };
}

const at = (key: string) => `now() + ($1 ->> '${key}')::numeric * interval '1 second'`;

describe.skipIf(!isolatedDatabase())("each step is named when its claim function would act", () => {
  // 0, 14 and 15 claims: the last claim a row may get, and the one that
  // closes it (R-100).
  const NOTICE_STATES = every({
    status: ["pending", "sent", "failed"],
    claims: [0, 14, 15],
    next: [-1, 0, 1],
    until: [null, -1, 0, 1],
  });

  /** One email's row (`id`) of `table` through every state. */
  async function emailStates(tx: pg.Client, step: string, table: string, id: string, fn: string) {
    sameAnswer(
      await probe(tx, step, NOTICE_STATES, {
        write: `update ${table}
                   set status = ($1 ->> 'status')::public.appointment_notice_status,
                       sent_at = case when $1 ->> 'status' = 'sent' then now() end,
                       claims = ($1 ->> 'claims')::integer, next_attempt_at = ${at("next")},
                       claimed_until = ${at("until")},
                       claim_token = case when $1 ->> 'until' is not null then gen_random_uuid() end
                 where id = '${id}'`,
        claim: `select count(*)::integer from ${fn}(5)`,
        rows: `select jsonb_agg(to_jsonb(q) order by q.id)::text from ${table} q`,
      }),
    );
  }

  it("booking emails: due, waiting, claimed, lapsed and given up", async () => {
    await inTransaction(conn, async (tx) => {
      await quiet(tx);
      const table = "private.appointment_notices";
      const id = await scalar<string>(tx, `select id from ${table} order by id limit 1`);
      await emailStates(tx, "booking_emails", table, id, "public.claim_appointment_notices");
    });
  });

  it("adventure emails: due, waiting, claimed, lapsed and given up", async () => {
    await inTransaction(conn, async (tx) => {
      const { bookingId } = await rideBooking(tx);
      await quiet(tx);
      const table = "private.adventure_notices";
      await tx.query(`delete from ${table}`);
      const id = await scalar<string>(
        tx,
        `insert into ${table} (booking_id, event_id, kind, audience, recipient)
         select $1, e.id, (enum_range(null::public.adventure_notice_kind))[1], 'shop', 'due@example.com'
           from public.adventure_booking_events e where e.booking_id = $1 limit 1
         returning id`,
        [bookingId],
      );
      await emailStates(tx, "adventure_emails", table, id, "public.claim_adventure_notices");
    });
  });

  it("payments: pages that expired without an event, and day-old bookings that never opened one", async () => {
    await inTransaction(conn, async (tx) => {
      const sale = await offerOn125(tx);
      await openSales(tx);
      const rider = await makeRider(tx);
      await actAs(tx, customerClaims(rider.authUserId));
      const { rows: made } = await tx.query<{ booking_id: string; payment_id: string }>(
        `select booking_id, payment_id
           from public.prepare_my_adventure_checkout($1, 'bicii-125', 'self_supported', $2, 'M', 'first_name_initial', $3)`,
        [await signWaiver(tx), sale.revisionNumber, TERMS],
      );
      await quiet(tx);
      const [{ booking_id: booking, payment_id: payment }] = made;
      const HOUR = 3_600;
      const DAY = 86_400;
      const bookings = every({
        booking: ["pending_payment", "confirmed", "cancelled", "expired"],
        created: [-DAY - 1, -DAY, -DAY + 1],
      });
      const states = [
        ...bookings.map((b) => ({ ...b, payment: null, session: false, expires: 0 })),
        ...bookings.flatMap((b) =>
          every({
            payment: ["pending", "paid", "failed", "expired", "partially_refunded", "refunded"],
            session: [true, false],
            expires: [-HOUR - 1, -HOUR, -HOUR + 1],
          }).map((p) => ({ ...b, ...p })),
        ),
      ];
      sameAnswer(
        await probe(tx, "payments", states, {
          write: `
            with b as (
              update public.adventure_bookings
                 set status = ($1 ->> 'booking')::public.adventure_booking_status,
                     confirmed_at = case when $1 ->> 'booking' = 'confirmed' then now() end,
                     created_at = ${at("created")}
               where id = '${booking}'
            ), gone as (
              delete from public.adventure_payments where id = '${payment}' and $1 ->> 'payment' is null
            ), p as (
              update public.adventure_payments
                 set status = ($1 ->> 'payment')::public.payment_status,
                     paid_at = case when $1 ->> 'payment' in ('paid', 'partially_refunded', 'refunded') then now() end,
                     stripe_checkout_session_id = case when ($1 ->> 'session')::boolean then 'cs_test_due' end,
                     stripe_session_expires_at = ${at("expires")}
               where id = '${payment}' and $1 ->> 'payment' is not null
            ) select 1`,
          guarded: true,
          claim: "select count(*)::integer from public.stale_adventure_payments(3)",
          rows: `select concat((select jsonb_agg(to_jsonb(b)) from public.adventure_bookings b),
                               (select jsonb_agg(to_jsonb(p)) from public.adventure_payments p))`,
        }),
      );
    });
  });

  it("feeds: on or off, its next request, its lease", async () => {
    await inTransaction(conn, async (tx) => {
      await quiet(tx);
      const id = await scalar<string>(
        tx,
        `insert into public.tracking_feeds (provider, label, config_name)
         values ('fake', 'Due test', 'TRACKING_FEED_DUE_TEST') returning id`,
      );
      sameAnswer(
        await probe(
          tx,
          "feeds",
          every({ enabled: [true, false], next: [-1, 0, 1], lease: [null, -1, 0, 1] }),
          {
            write: `update public.tracking_feeds
                       set enabled = ($1 ->> 'enabled')::boolean, next_request_at = ${at("next")},
                           lease_until = ${at("lease")},
                           lease_token = case when $1 ->> 'lease' is not null then gen_random_uuid() end
                     where id = '${id}'`,
            claim: "select count(*)::integer from public.claim_tracking_feed()",
            rows: "select jsonb_agg(to_jsonb(f))::text from public.tracking_feeds f",
          },
        ),
      );
    });
  });

  it("files: waiting, being read, stopped half way, out of attempts; never a photo", async () => {
    await inTransaction(conn, async (tx) => {
      const { rider, bookingId } = await rideBooking(tx);
      await actAs(tx, customerClaims(rider.authUserId));
      const id = await scalar<string>(
        tx,
        `select file_id
           from public.prepare_my_adventure_upload($1, 'activity', null, 'ride.gpx', 'application/gpx+xml', 1000)`,
        [bookingId],
      );
      await quiet(tx);
      sameAnswer(
        await probe(
          tx,
          "files",
          every({
            kind: ["activity", "checkpoint_photo"],
            state: ["awaiting_upload", "uploaded", "parsing", "parsed", "failed", "removed"],
            until: [null, -1, 0, 1],
            attempts: [0, 2, 3],
          }),
          {
            write: `update public.adventure_evidence_files
                       set kind = ($1 ->> 'kind')::public.adventure_evidence_kind,
                           checkpoint_position = case when $1 ->> 'kind' = 'checkpoint_photo' then 1 end,
                           state = ($1 ->> 'state')::public.adventure_file_state,
                           claimed_until = ${at("until")}, parse_attempts = ($1 ->> 'attempts')::integer
                     where id = '${id}'`,
            guarded: true,
            claim: "select count(*)::integer from public.claim_adventure_parse_jobs(1)",
            rows: "select jsonb_agg(to_jsonb(f))::text from public.adventure_evidence_files f",
          },
        ),
      );
    });
  });

  it("jobs: due, waiting, running, stopped and closed, alone and beside another job", async () => {
    await inTransaction(conn, async (tx) => {
      await quiet(tx);
      const { rows: events } = await tx.query<{ id: string }>(
        "select id from public.integration_events order by received_at, id limit 2",
      );
      const [product, otherProduct] = await twoProducts(tx);
      type Job = {
        kind: string;
        ref: string;
        status: string;
        attempts: number;
        next: number;
        locked: number | null;
      };
      const job = (o: Partial<Job>): Job => ({
        kind: "product_sync",
        ref: product,
        status: "queued",
        attempts: 1,
        next: -60,
        locked: null,
        ...o,
      });
      const beside: (Job | null)[] = [
        null,
        job({ next: -1 }),
        job({ next: 60 }),
        job({ ref: otherProduct }),
        job({ status: "running", locked: -5 }),
        job({ status: "running", locked: -90 }),
        job({ ref: otherProduct, status: "running", locked: -5 }),
        job({ ref: otherProduct, status: "running", locked: -90 }),
        job({ kind: "shopify_event", ref: events[1].id, status: "running", locked: -601 }),
      ];
      const open = every({
        ref: [product, events[0].id],
        attempts: [7, 8],
        next: [-1, 0, 1],
      }).map((s) => ({ ...s, kind: s.ref === product ? "product_sync" : "shopify_event" }));
      const first: Job[] = [
        ...open.flatMap((s) =>
          ["queued", "needs_attention", "done", "dismissed"].map((status) => job({ ...s, status })),
        ),
        // Only a claim makes a job running, and it stores when.
        ...open.flatMap((s) =>
          [-1, -79, -80, -81, -599, -600, -601].map((locked) =>
            job({ ...s, status: "running", locked }),
          ),
        ),
      ];
      const states = first.flatMap((one) =>
        (["queued", "running"].includes(one.status) ? beside : [null])
          // One queued and one running sync a product: the table refuses more.
          .filter((two) => !(two && two.ref === one.ref && two.status === one.status))
          .map((two) => ({ jobs: two ? [one, two] : [one] })),
      );
      const rows = await probe(tx, "jobs", states, {
        write: `insert into public.integration_retry_queue
                  (kind, product_id, integration_event_id, status, attempts, next_attempt_at, locked_at, resolved_at)
                select (j ->> 'kind')::public.integration_job_kind,
                       case when j ->> 'kind' = 'product_sync' then (j ->> 'ref')::uuid end,
                       case when j ->> 'kind' = 'shopify_event' then (j ->> 'ref')::uuid end,
                       (j ->> 'status')::public.integration_job_status, (j ->> 'attempts')::integer,
                       now() + (j ->> 'next')::numeric * interval '1 second',
                       now() + (j ->> 'locked')::numeric * interval '1 second',
                       case when j ->> 'status' in ('done', 'dismissed') then now() end
                  from jsonb_array_elements($1 -> 'jobs') j`,
        claim: "select count(*)::integer from public.claim_integration_jobs(50)",
        rows: "select jsonb_agg(to_jsonb(q) order by q.id)::text from public.integration_retry_queue q",
      });
      const working = (r: (typeof rows)[number]) =>
        r.state.jobs.some((j) => j.status === "running" && j.locked !== null && j.locked >= -80);
      // Another runner has a job: never started beside it, whatever waits.
      expect(rows.filter((r) => working(r) && r.due)).toEqual([]);
      expect(rows.some((r) => working(r) && r.acted)).toBe(true);
      // Nobody has: named whenever the claim would hand out or change a job.
      const free = rows.filter((r) => !working(r));
      expect(free.filter((r) => r.acted && !r.due)).toEqual([]);
      expect(free.some((r) => r.acted)).toBe(true);
      // Named for nothing only while a sync waits behind its product's own
      // job, whose runner died less than ten minutes ago: one empty claim.
      const forNothing = free.filter((r) => r.due && !r.acted);
      expect(
        forNothing.filter(
          ({ state: { jobs } }) =>
            !jobs.some((j) =>
              jobs.some(
                (o) =>
                  j.kind === "product_sync" &&
                  j.status === "queued" &&
                  o.status === "running" &&
                  o.ref === j.ref &&
                  o.locked !== null &&
                  o.locked >= -600,
              ),
            ),
        ),
      ).toEqual([]);
    });
  });
});

describe.skipIf(!isolatedDatabase())("one cron runner at a time (D87)", () => {
  it("a runner that died holds the queue for 80 seconds, and its own job for ten minutes", async () => {
    // The longest a job can run is shorter, so a runner still at work is
    // never taken for a dead one.
    expect(MAX_JOB_MS).toBeLessThan(80_000);
    await inTransaction(conn, async (tx) => {
      await quiet(tx);
      expect(await due(tx)).toEqual([]);
      const [dead, waiting] = [randomUUID(), randomUUID()];
      await tx.query(
        `insert into public.integration_retry_queue (id, kind, product_id, status, attempts, locked_at) values
           ($1, 'product_sync', $3, 'running', 1, now()),
           ($2, 'product_sync', $4, 'queued', 0, null)`,
        [dead, waiting, ...(await twoProducts(tx))],
      );
      const lockedAgo = (seconds: number) =>
        tx.query(
          "update public.integration_retry_queue set locked_at = now() - $2 * interval '1 second' where id = $1",
          [dead, seconds],
        );
      const claim = async () =>
        (await tx.query<{ id: string }>("select id from public.claim_integration_jobs(1)")).rows;

      await lockedAgo(MAX_JOB_MS / 1000);
      expect(await due(tx)).toEqual([]);
      await lockedAgo(81);
      expect(await due(tx)).toEqual(["jobs"]);
      expect(await claim()).toEqual([{ id: waiting }]);
      // That claim is a runner at work again.
      expect(await due(tx)).toEqual([]);
      await tx.query(
        "update public.integration_retry_queue set status = 'done', resolved_at = now(), locked_at = null where id = $1",
        [waiting],
      );

      // Nothing else waits: the dead runner's job alone is not due yet.
      expect(await due(tx)).toEqual([]);
      await lockedAgo(601);
      expect(await due(tx)).toEqual(["jobs"]);
      expect(await claim()).toEqual([{ id: dead }]);
    });
  });

  it("only the queue waits for the other runner", async () => {
    await inTransaction(conn, async (tx) => {
      await quiet(tx);
      await tx.query(
        `insert into public.integration_retry_queue (kind, product_id, status, locked_at)
         values ('product_sync', $1, 'running', now())`,
        [(await twoProducts(tx))[0]],
      );
      await tx.query("update private.appointment_notices set status = 'pending', sent_at = null");
      expect(await due(tx)).toEqual(["booking_emails"]);
    });
  });
});

describe.skipIf(!isolatedDatabase())("the fee sweeps (D273, D274)", () => {
  it("are named only when asked for, and Stripe's only for the key's own mode", async () => {
    await inTransaction(conn, async (tx) => {
      await quiet(tx);
      // The seed's online sale has no fee read yet.
      expect(await due(tx, true)).toEqual(["shopify_fees"]);
      expect(await due(tx)).toEqual([]);

      const job = await newJob(tx);
      await ownerMode(tx);
      const p: Pay = {
        paymentId: randomUUID(),
        sessionId: `cs_test_${tag()}`,
        workOrderId: job.id,
        quoteId: null,
        cents: 5_000,
        pi: `pi_${tag()}`,
      };
      await tx.query(
        `insert into public.payments
           (id, work_order_id, quote_id, kind, amount, stripe_checkout_session_id, stripe_session_expires_at, livemode)
         values ($1, $2, null, 'balance', 50, $3, clock_timestamp() + interval '1 hour', false)`,
        [p.paymentId, p.workOrderId, p.sessionId],
      );
      expect(await due(tx, true, false)).toEqual(["shopify_fees"]);
      await pay(tx, p);
      await ownerMode(tx);
      expect(await due(tx, true, false)).toEqual(["stripe_fees", "shopify_fees"]);
      expect(await due(tx, true, true)).toEqual(["shopify_fees"]);
      // Stripe off: no mode, no Stripe fee.
      expect(await due(tx, true, null)).toEqual(["shopify_fees"]);
      expect(await due(tx, false, false)).toEqual([]);
    });
  });
});

describe("who can ask (DATA-MODEL §16)", () => {
  it("the service role only; anon and staff, admins included, get 42501", async () => {
    await inTransaction(conn, async (tx) => {
      await actAs(tx, SERVICE);
      expect(Array.isArray(await due(tx, true, false))).toBe(true);
      for (const claims of [ANON, staffClaims(AUTH_USER.admin), staffClaims(AUTH_USER.mechanic1)]) {
        await actAs(tx, claims);
        await failsWith(tx, () => tx.query("select public.background_work_due()"), {
          code: "42501",
          message: expect.stringContaining("permission denied for function"),
        });
      }
    });
  });
});
