/**
 * Shop suggestions (PLAN D127; DATA-MODEL §11 "Shop suggestions"; R-138):
 * a signed-in login suggests a new shop or a correction to a listing on
 * bicii.sg/shops through submit_shop_suggestion; admins and managers list
 * and review them. Customers never read the table, which lives in private.
 *
 * Every test runs in a rolled-back transaction.
 */
import { randomUUID } from "node:crypto";

import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";

import { CUSTOMER, STAFF } from "../fixtures/ids";
import { createAuthUser, customerClaims, linkCustomerLogin } from "./customer-fixtures";
import { actAs, connect, inTransaction, scalar } from "./harness";
import { ADMIN, MANAGER, MECHANIC2 } from "./inventory-fixtures";
import { failsWith, ownerMode } from "./workshop-fixtures";

let conn: pg.Client;

beforeAll(async () => {
  conn = await connect();
});

const inTx = <T>(fn: (tx: pg.Client) => Promise<T>) => inTransaction(conn, fn);

/** A login with no customer record; returns its claims and id. */
async function newLogin(tx: pg.Client) {
  await ownerMode(tx);
  const id = await createAuthUser(tx, `rider-${randomUUID().slice(0, 8)}@example.com`);
  return { id, claims: customerClaims(id) };
}

const submit = (
  tx: pg.Client,
  kind: string | null,
  slug: string | null,
  name: string | null,
  details: string | null,
) =>
  scalar<string>(tx, "select public.submit_shop_suggestion($1, $2, $3, $4)", [
    kind,
    slug,
    name,
    details,
  ]);

const DETAILS = "Opened in Tiong Bahru last month; does wheel builds.";

type Row = {
  id: string;
  kind: string;
  shop_slug: string | null;
  shop_name: string;
  details: string;
  status: string;
  reviewed_at: Date | null;
  reviewed_by_name: string | null;
  submitter_customer_id: string | null;
  submitter_name: string | null;
  submitter_email: string | null;
};

const list = async (tx: pg.Client, status: string | null = null) =>
  (await tx.query<Row>("select * from public.list_shop_suggestions($1)", [status])).rows;

describe("submit_shop_suggestion", () => {
  it("stores a new-shop suggestion and a correction for the signed-in login, trimmed", () =>
    inTx(async (tx) => {
      const { id: userId, claims } = await newLogin(tx);
      await actAs(tx, claims);
      const a = await submit(tx, "new", null, "  Spoke & Chain ", `  ${DETAILS}\n`);
      const b = await submit(
        tx,
        "correction",
        "cycle-worx",
        "Cycle Worx",
        "Closed on Mondays now.",
      );
      const c = await submit(tx, "new", "  ", "Blank slug", DETAILS);
      await ownerMode(tx);
      const { rows } = await tx.query(
        `select id, user_id, kind, shop_slug, shop_name, details, status, reviewed_at, reviewed_by
           from private.shop_suggestions where id = any($1) order by created_at, shop_name`,
        [[a, b, c]],
      );
      expect(rows).toHaveLength(3);
      const byId = new Map(rows.map((r) => [r.id, r]));
      expect(byId.get(a)).toMatchObject({
        user_id: userId,
        kind: "new",
        shop_slug: null,
        shop_name: "Spoke & Chain",
        details: DETAILS,
        status: "new",
        reviewed_at: null,
        reviewed_by: null,
      });
      expect(byId.get(b)).toMatchObject({ kind: "correction", shop_slug: "cycle-worx" });
      expect(byId.get(c)).toMatchObject({ shop_slug: null });
    }));

  it("refuses a caller who is not signed in: 42501 not_signed_in; anon cannot execute it", () =>
    inTx(async (tx) => {
      await actAs(tx, { role: "authenticated" });
      await failsWith(tx, () => submit(tx, "new", null, "Shop", DETAILS), {
        code: "42501",
        message: "not_signed_in",
      });
      await actAs(tx, { role: "anon" });
      // Refused by the grant before the body runs: Postgres's own message,
      // never the function's not_signed_in.
      await failsWith(tx, () => submit(tx, "new", null, "Shop", DETAILS), {
        code: "42501",
        message: "permission denied for function submit_shop_suggestion",
      });
      await ownerMode(tx);
      expect(
        await scalar(
          tx,
          "select has_function_privilege('anon', 'public.submit_shop_suggestion(text, text, text, text)', 'execute')",
        ),
      ).toBe(false);
    }));

  it.each([
    ["an unknown kind", "other", null, "Shop", DETAILS],
    ["no kind", null, null, "Shop", DETAILS],
    ["a correction without a slug", "correction", null, "Shop", DETAILS],
    ["a correction with a blank slug", "correction", " ", "Shop", DETAILS],
    ["a slug with capitals", "correction", "Cycle-Worx", "Shop", DETAILS],
    ["a slug with a slash", "new", "cycle/worx", "Shop", DETAILS],
    ["a slug over 80 characters", "new", "a".repeat(81), "Shop", DETAILS],
    ["no shop name", "new", null, null, DETAILS],
    ["a blank shop name", "new", null, "   ", DETAILS],
    ["a shop name over 120 characters", "new", null, "x".repeat(121), DETAILS],
    ["no details", "new", null, "Shop", null],
    ["details under 10 characters after trimming", "new", null, "Shop", "  too short "],
    ["details over 2000 characters", "new", null, "Shop", "d".repeat(2001)],
  ])("refuses %s: P0001 shop_suggestion_invalid", (_label, kind, slug, name, details) =>
    inTx(async (tx) => {
      const { claims } = await newLogin(tx);
      await actAs(tx, claims);
      await failsWith(tx, () => submit(tx, kind, slug, name, details), {
        code: "P0001",
        message: "shop_suggestion_invalid",
      });
    }),
  );

  it("accepts the limits exactly: an 80-character slug, a 120-character name, 10 and 2000 characters of details", () =>
    inTx(async (tx) => {
      const { claims } = await newLogin(tx);
      await actAs(tx, claims);
      await submit(tx, "correction", `${"a".repeat(79)}-`, "x".repeat(120), "d".repeat(10));
      await submit(tx, "new", null, "S", "d".repeat(2000));
    }));

  it("allows 10 in 24 hours per login, refuses the 11th (P0001 shop_suggestion_limit); older ones and other logins don't count", () =>
    inTx(async (tx) => {
      const first = await newLogin(tx);
      const second = await newLogin(tx);
      await actAs(tx, first.claims);
      const ids: string[] = [];
      for (let i = 0; i < 10; i++) ids.push(await submit(tx, "new", null, `Shop ${i}`, DETAILS));
      await failsWith(tx, () => submit(tx, "new", null, "Shop 11", DETAILS), {
        code: "P0001",
        message: "shop_suggestion_limit",
      });

      // Another login has its own allowance.
      await actAs(tx, second.claims);
      await submit(tx, "new", null, "Someone else's", DETAILS);

      // Once one of the ten is more than 24 hours old, one more is allowed.
      await ownerMode(tx);
      await tx.query(
        "update private.shop_suggestions set created_at = now() - interval '25 hours' where id = $1",
        [ids[0]],
      );
      await actAs(tx, first.claims);
      await submit(tx, "new", null, "Shop 11", DETAILS);
      await failsWith(tx, () => submit(tx, "new", null, "Shop 12", DETAILS), {
        code: "P0001",
        message: "shop_suggestion_limit",
      });
    }));
});

describe("the table", () => {
  it("is not readable or writable by customers, staff or anon directly", () =>
    inTx(async (tx) => {
      const { claims } = await newLogin(tx);
      await actAs(tx, claims);
      await submit(tx, "new", null, "Shop", DETAILS);
      for (const who of [claims, ADMIN, { role: "anon" as const }]) {
        await actAs(tx, who);
        await failsWith(tx, () => tx.query("select * from private.shop_suggestions"), {
          code: "42501",
        });
        await failsWith(
          tx,
          () =>
            tx.query(
              "insert into private.shop_suggestions (user_id, kind, shop_name, details) values (gen_random_uuid(), 'new', 'Shop', $1)",
              [DETAILS],
            ),
          { code: "42501" },
        );
      }
    }));

  it("a customer cannot list or review suggestions, even their own", () =>
    inTx(async (tx) => {
      const { claims } = await newLogin(tx);
      await actAs(tx, claims);
      const id = await submit(tx, "new", null, "Shop", DETAILS);
      await failsWith(tx, () => list(tx), { code: "42501" });
      await failsWith(
        tx,
        () => tx.query("select public.review_shop_suggestion($1, 'done')", [id]),
        { code: "42501" },
      );
    }));
});

describe("staff review", () => {
  it("admins and managers list newest first with the submitter; mechanics cannot", () =>
    inTx(async (tx) => {
      // One submitter linked to a customer record, one login without one.
      await ownerMode(tx);
      const linkedEmail = `linked-${randomUUID().slice(0, 8)}@example.com`;
      const linkedUser = await linkCustomerLogin(tx, CUSTOMER.priya, linkedEmail);
      const loose = await newLogin(tx);

      await actAs(tx, customerClaims(linkedUser));
      const older = await submit(tx, "correction", "cycle-worx", "Cycle Worx", DETAILS);
      await ownerMode(tx);
      await tx.query(
        "update private.shop_suggestions set created_at = now() - interval '1 hour' where id = $1",
        [older],
      );
      await actAs(tx, loose.claims);
      const newer = await submit(tx, "new", null, "Spoke & Chain", DETAILS);

      for (const who of [ADMIN, MANAGER]) {
        await actAs(tx, who);
        const rows = (await list(tx)).filter((r) => r.id === older || r.id === newer);
        expect(rows.map((r) => r.id)).toEqual([newer, older]);
        expect(rows[0]).toMatchObject({
          kind: "new",
          shop_slug: null,
          shop_name: "Spoke & Chain",
          status: "new",
          submitter_customer_id: null,
          submitter_name: null,
        });
        expect(rows[0].submitter_email).toMatch(/^rider-.*@example\.com$/);
        expect(rows[1]).toMatchObject({
          kind: "correction",
          shop_slug: "cycle-worx",
          submitter_customer_id: CUSTOMER.priya,
          submitter_email: linkedEmail,
        });
        expect(rows[1].submitter_name).toBeTruthy();
      }

      await actAs(tx, MECHANIC2);
      await failsWith(tx, () => list(tx), { code: "42501" });
    }));

  it("marks done or dismissed with who and when; filters by status; mechanics cannot review", () =>
    inTx(async (tx) => {
      const { claims } = await newLogin(tx);
      await actAs(tx, claims);
      const a = await submit(tx, "new", null, "Shop A", DETAILS);
      const b = await submit(tx, "new", null, "Shop B", DETAILS);

      await actAs(tx, MECHANIC2);
      await failsWith(tx, () => tx.query("select public.review_shop_suggestion($1, 'done')", [a]), {
        code: "42501",
      });

      await actAs(tx, MANAGER);
      await tx.query("select public.review_shop_suggestion($1, 'done')", [a]);
      await actAs(tx, ADMIN);
      await tx.query("select public.review_shop_suggestion($1, 'dismissed')", [b]);

      const done = (await list(tx, "done")).filter((r) => r.id === a || r.id === b);
      expect(done).toHaveLength(1);
      expect(done[0]).toMatchObject({ id: a, status: "done" });
      expect(done[0].reviewed_at).toBeInstanceOf(Date);
      await ownerMode(tx);
      expect(done[0].reviewed_by_name).toBe(
        await scalar(tx, "select display_name from public.staff where id = $1", [STAFF.manager]),
      );
      await actAs(tx, ADMIN);
      const dismissed = (await list(tx, "dismissed")).filter((r) => r.id === a || r.id === b);
      expect(dismissed.map((r) => r.id)).toEqual([b]);
      expect((await list(tx, "new")).some((r) => r.id === a || r.id === b)).toBe(false);

      // The same status again changes nothing; the other one replaces it.
      // now() is fixed inside the transaction, so date the review in the past
      // first: a repeat that wrote again would move it to now().
      const OLD = new Date("2026-01-02T03:04:05Z");
      await ownerMode(tx);
      await tx.query("update private.shop_suggestions set reviewed_at = $2 where id = $1", [
        a,
        OLD,
      ]);
      await actAs(tx, ADMIN);
      await tx.query("select public.review_shop_suggestion($1, 'done')", [a]);
      await ownerMode(tx);
      const { rows } = await tx.query(
        "select status, reviewed_at, reviewed_by from private.shop_suggestions where id = $1",
        [a],
      );
      expect(rows[0]).toMatchObject({ status: "done", reviewed_by: STAFF.manager });
      expect(rows[0].reviewed_at).toEqual(OLD);
      await actAs(tx, ADMIN);
      await tx.query("select public.review_shop_suggestion($1, 'dismissed')", [a]);
      await ownerMode(tx);
      expect(
        await scalar<Date>(tx, "select reviewed_at from private.shop_suggestions where id = $1", [
          a,
        ]),
      ).not.toEqual(OLD);
      expect(
        (
          await tx.query("select status, reviewed_by from private.shop_suggestions where id = $1", [
            a,
          ])
        ).rows[0],
      ).toEqual({ status: "dismissed", reviewed_by: STAFF.admin });
    }));

  it("refuses an unknown id (P0002 shop_suggestion_not_found), another status (22023) and a bad filter (22023)", () =>
    inTx(async (tx) => {
      const { claims } = await newLogin(tx);
      await actAs(tx, claims);
      const id = await submit(tx, "new", null, "Shop", DETAILS);
      await actAs(tx, ADMIN);
      await failsWith(
        tx,
        () => tx.query("select public.review_shop_suggestion($1, 'done')", [randomUUID()]),
        { code: "P0002", message: "shop_suggestion_not_found" },
      );
      for (const status of ["new", "published", null]) {
        await failsWith(
          tx,
          () => tx.query("select public.review_shop_suggestion($1, $2)", [id, status]),
          { code: "22023" },
        );
      }
      await failsWith(tx, () => list(tx, "pending"), { code: "22023" });
    }));
});
