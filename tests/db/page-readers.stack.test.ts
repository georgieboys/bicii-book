/**
 * The staff pages' own readers (src/lib/domain) through PostgREST, as the
 * app calls them, against the devstack's seeded database (ADR-031 point 7).
 *
 * A page starts its reads beside the staff check, so whatever a person may
 * not see has to be missing from the database's answer: every reader here
 * is asked by an admin and by a mechanic without any exception, and the
 * mechanic gets the same record without its costs and money, never an
 * error. The embedded reads (a sale with its refunds and units, an
 * adventure with its version and draft) are the real API's answers, which
 * neither the generated types nor a mocked client can stand in for. The
 * seeded adventures have no checkpoints or offers.
 *
 * Needs the devstack (`npm run db:reset && npm run devstack:start`); skips
 * otherwise, unless BICII_REQUIRE_STACK=1. Read-only.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { shiftShopDay, shopToday } from "@/lib/dates";
import { getAdventure, listAdventures } from "@/lib/domain/adventures";
import { getBike } from "@/lib/domain/bikes";
import { getConsignor } from "@/lib/domain/consignment";
import { getCustomer } from "@/lib/domain/customers";
import { listMovements } from "@/lib/domain/inventory";
import { getBreakdownRow, getPeriodSeries } from "@/lib/domain/period-reports";
import { getReorderSuggestions } from "@/lib/domain/purchasing";
import { getSale, listSales } from "@/lib/domain/sales";
import {
  currentCultCommonsRate,
  listActiveServices,
  listServicesForSettings,
} from "@/lib/domain/services";
import { getSupplier } from "@/lib/domain/suppliers";
import {
  listClosedJobsForBike,
  listClosedJobsForCustomer,
  listWorkOrders,
  type HistoryJob,
} from "@/lib/domain/workshop";
import type { ServerSupabase } from "@/lib/supabase/server";
import { parseBoardFilters } from "@/lib/workshop";

import {
  BIKE,
  CONSIGNOR,
  CUSTOMER,
  JOB_NUMBER,
  REPORT_JOB,
  REPORT_JOB_NUMBER,
  SALE,
  SERVICE,
  STAFF,
  SUPPLIER,
} from "../fixtures/ids";
import { stackReachable, staffClient } from "./stack";

const reachable = await stackReachable("page readers");

const NOBODY = "00000000-0000-4000-8000-000000000000";

let admin: ServerSupabase;
/** A mechanic without any exception: no costs, no consignment money. */
let mechanic: ServerSupabase;

beforeAll(async () => {
  if (!reachable) return;
  // supabase-js and @supabase/ssr build the same client class.
  admin = (await staffClient("admin")) as unknown as ServerSupabase;
  mechanic = (await staffClient("mechanic2")) as unknown as ServerSupabase;
});

describe.skipIf(!reachable)("what the staff pages read, for whom", () => {
  it("a sale with its refunds and units; costs for those who may see them", async () => {
    const sale = await getSale(admin, SALE.tubes);
    expect(sale).toMatchObject({
      saleNumber: "S-000002",
      status: "partially_refunded",
      customer: null,
      refundedTotal: "14.00",
      total: "28.00",
      shopifyFees: null,
    });
    expect(sale?.refunds).toHaveLength(1);
    expect(sale?.lines[0]).toMatchObject({
      quantity: 2,
      unitCost: "6.00",
      costTotal: "12.00",
      soldFrom: expect.any(String),
      putBack: null,
    });

    const seen = await getSale(mechanic, SALE.tubes);
    expect(seen).toEqual({
      ...sale,
      lines: sale?.lines.map((line) => ({
        ...line,
        unitCost: null,
        costTotal: null,
        yieldTotal: null,
        rate: null,
        cultCommons: null,
        payout: null,
      })),
    });

    const unique = await getSale(admin, SALE.cervelo);
    const unit = unique?.lines[0].unit;
    const { data } = await admin
      .from("inventory_units")
      .select("location_id")
      .eq("id", unit?.id ?? "")
      .single();
    expect(unit?.locationId).toBe(data?.location_id);
    expect(unique?.customer).not.toBeNull();

    expect(await getSale(admin, NOBODY)).toBeNull();
  });

  it("the sales list; costs for those who may see them", async () => {
    const all = { from: null, to: null, q: "" };
    const { items } = await listSales(admin, all);
    expect(items.map((s) => s.saleNumber)).toContain("S-000003");
    expect(items.every((s) => s.costTotal !== null)).toBe(true);
    const seen = await listSales(mechanic, all);
    expect(seen.items.map((s) => s.id)).toEqual(items.map((s) => s.id));
    expect(seen.items.every((s) => s.costTotal === null && s.cultCommons === null)).toBe(true);
  });

  it("movements page by page; the unit cost only when the page may show it", async () => {
    const first = await listMovements(admin, { limit: 5 }, { viewCosts: Promise.resolve(true) });
    expect(first.items).toHaveLength(5);
    expect(first.items.every((m) => typeof m.unitCost === "string")).toBe(true);
    expect(first.nextBefore).toBe(first.items[4].id);
    const seen = await listMovements(
      mechanic,
      { limit: 5, before: first.nextBefore ?? undefined },
      { viewCosts: Promise.resolve(false) },
    );
    expect(seen.items[0].id).toBeLessThan(first.items[4].id);
    expect(seen.items.some((m) => "unitCost" in m)).toBe(false);
  });

  it("the board of one mechanic asks who that is", async () => {
    const jobs = async (view: string) => {
      const board = await listWorkOrders(mechanic, parseBoardFilters({ view }), {
        me: async () => STAFF.mechanic2,
      });
      return board.sections.flatMap((s) => s.jobs.map((j) => j.jobNumber));
    };
    const mine = await jobs("mine");
    const all = await jobs("all");
    expect(mine.length).toBeGreaterThan(0);
    expect(all.length).toBeGreaterThan(mine.length);
    expect(all).toEqual(expect.arrayContaining(mine));
  });

  it("a bike and a customer with the jobs in the shop, the closed ones apart", async () => {
    const numbers = (jobs: HistoryJob[] | undefined) => jobs?.map((job) => job.jobNumber);
    const ready = REPORT_JOB_NUMBER.rounding;
    const closed = [REPORT_JOB_NUMBER.serviceOnly, JOB_NUMBER.tanBromptonCancelled];

    const bike = await getBike(admin, BIKE.tanBrompton);
    const customer = await getCustomer(admin, CUSTOMER.tan);
    expect(numbers(bike?.openJobs)).toContain(ready);
    expect(numbers(customer?.openJobs)).toContain(ready);
    expect(customer?.openJobs.find((job) => job.jobNumber === ready)?.bikeShortId).toBe(
      bike?.shortId,
    );
    expect(await getBike(mechanic, BIKE.tanBrompton)).toEqual(bike);
    expect(await getCustomer(mechanic, CUSTOMER.tan)).toEqual(customer);

    for (const { items } of [
      await listClosedJobsForBike(mechanic, BIKE.tanBrompton),
      await listClosedJobsForCustomer(mechanic, CUSTOMER.tan),
    ]) {
      expect(numbers(items)).toEqual(expect.arrayContaining(closed));
      expect(numbers(items)).not.toContain(ready);
    }
    expect(await getBike(admin, NOBODY)).toBeNull();
    expect(await getCustomer(admin, NOBODY)).toBeNull();
  });

  it("services and the Cult Commons rate; costs for those who may see them", async () => {
    const options = await listActiveServices(admin, { costs: true });
    expect(options.find((s) => s.id === SERVICE.brakeBleed)?.cost).toBe("8.00");
    const seen = await listActiveServices(mechanic, { costs: true });
    expect(seen.map((s) => s.id)).toEqual(options.map((s) => s.id));
    expect(seen.some((s) => "cost" in s)).toBe(false);

    const archived = (client: ServerSupabase) =>
      listServicesForSettings(client, { archived: true }).then((groups) =>
        groups.flatMap((g) => g.services),
      );
    const forAdmin = await archived(admin);
    expect(forAdmin.find((s) => s.id === SERVICE.forkServiceArchived)?.cost).toBe("25.00");
    expect((await archived(mechanic)).some((s) => "cost" in s)).toBe(false);

    expect(Number(await currentCultCommonsRate(admin))).toBeGreaterThan(0);
    expect(await currentCultCommonsRate(mechanic)).toBeNull();
  });

  it("a consignor: what is owed and paid only for those who may see it", async () => {
    const read = (client: ServerSupabase, canSeeMoney: boolean, id: string = CONSIGNOR.daniel) =>
      getConsignor(client, id, { canSeeMoney: Promise.resolve(canSeeMoney) });
    const whole = await read(admin, true);
    expect(whole?.totals).not.toBeNull();
    expect(whole?.settlements).not.toBeNull();
    const seen = await read(mechanic, false);
    expect(seen).toMatchObject({ name: whole?.name, totals: null, settlements: null });
    expect(seen?.items.map((i) => i.itemId)).toEqual(whole?.items.map((i) => i.itemId));
    expect(await read(admin, true, NOBODY)).toBeNull();
  });

  it("a supplier with what it supplies, and what to reorder", async () => {
    const whole = await getSupplier(admin, SUPPLIER.veloParts);
    expect(whole?.products.length).toBeGreaterThan(0);
    expect(whole?.products.every((p) => p.costs)).toBe(true);
    const seen = await getSupplier(mechanic, SUPPLIER.veloParts);
    expect(seen?.products.map((p) => p.product.id)).toEqual(
      whole?.products.map((p) => p.product.id),
    );
    expect(seen?.products.some((p) => "costs" in p)).toBe(false);
    expect(await getSupplier(admin, NOBODY)).toBeNull();

    // A cost to start the order with comes from the supplier chosen.
    const toOrder = await getReorderSuggestions(admin, null);
    expect(toOrder.length).toBeGreaterThan(0);
    expect(toOrder.some((s) => s.defaultCost)).toBe(false);
    const fromVelo = await getReorderSuggestions(admin, SUPPLIER.veloParts);
    expect(fromVelo.map((s) => s.productId)).toEqual(toOrder.map((s) => s.productId));
    expect(fromVelo.every((s) => s.defaultCost)).toBe(true);
  });

  it("the figures of a period, by day and for one job", async () => {
    const to = shopToday();
    const period = { from: shiftShopDay(to, -14), to, basis: "sale" as const };
    const days = await getPeriodSeries(admin, { ...period, grain: "day" });
    expect(days).toHaveLength(15);
    const job = {
      ...period,
      period: "custom" as const,
      anchor: to,
      dimension: "job" as const,
    };
    const row = await getBreakdownRow(admin, { ...job, key: REPORT_JOB.serviceOnly });
    expect(row?.label).toContain(REPORT_JOB_NUMBER.serviceOnly);
    expect(await getBreakdownRow(admin, { ...job, key: NOBODY })).toBeNull();
  });

  it("the adventures and each one's current version", async () => {
    const adventures = await listAdventures(mechanic);
    expect(adventures.length).toBeGreaterThan(0);
    const details = await Promise.all(adventures.map((a) => getAdventure(mechanic, a.id)));
    for (const [i, detail] of details.entries()) {
      const shown = detail?.current ?? detail?.draft;
      expect(shown?.name).toBe(adventures[i].name);
      expect(shown?.offers).toHaveLength(adventures[i].offerCount);
      expect(Boolean(detail?.draft)).toBe(adventures[i].hasDraft);
      expect(detail?.events.length).toBeGreaterThan(0);
    }
    expect(await getAdventure(mechanic, NOBODY)).toBeNull();
  });
});
