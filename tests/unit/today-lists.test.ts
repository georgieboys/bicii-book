// @vitest-environment node
/**
 * getTodayLists (src/lib/domain/today.ts; ADR-031): the lists on Today in
 * one read. Each part of the document public.today_lists returns becomes
 * its list on the page, on its own: a part that failed is null and logged,
 * and takes nothing else with it. Which rows it holds for whom is
 * tests/db/today-lists.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const error = vi.fn();
vi.mock("@/lib/logger", () => ({ logger: { error, warn: vi.fn(), info: vi.fn() } }));

const { getTodayLists } = await import("@/lib/domain/today");
import { DbError } from "@/lib/db-errors";
import type { ServerSupabase } from "@/lib/supabase/server";

const DAY = "2026-10-06";
/** The document for a past day, for someone who sees no money. */
const PAST = { day: DAY, entries: null, adjustments: [], activity: [], week: [] };
const TODAY = {
  ...PAST,
  arrivals: { expected: 0, rows: [] },
  low_stock: { rows: [], reorder: false },
  counter_review: null,
  to_pay: null,
  my_pay: [],
  owners: null,
  exceptions: { rows: [], total: 0 },
};

const rpc = vi.fn();
const supabase = { rpc } as unknown as ServerSupabase;
const returns = (data: unknown) => rpc.mockResolvedValue({ data, error: null });

beforeEach(() => {
  rpc.mockReset();
  error.mockReset();
  vi.useFakeTimers({ now: new Date("2026-10-06T03:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("getTodayLists", () => {
  it("asks once, for the database's today or the day given", async () => {
    returns(PAST);
    await getTodayLists(supabase, null);
    await getTodayLists(supabase, DAY);
    expect(rpc.mock.calls).toEqual([
      ["today_lists", {}],
      ["today_lists", { on_day: DAY }],
    ]);
  });

  it("has nothing for what the day or the caller does not have", async () => {
    returns(PAST);
    expect(await getTodayLists(supabase, DAY)).toEqual({
      entries: null,
      adjustments: [],
      activity: [],
      week: [],
      arrivals: null,
      lowStock: null,
      counterReview: null,
      toPay: null,
      myPay: null,
      owners: null,
      exceptions: null,
    });
    returns(TODAY);
    expect(await getTodayLists(supabase, null)).toMatchObject({
      arrivals: { day: DAY, expected: 0, arrivals: [] },
      lowStock: { items: [], reorder: false },
      counterReview: null,
      toPay: null,
      myPay: null,
      owners: null,
      exceptions: { rows: [], total: 0 },
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("keeps the other lists when one failed in the database, and logs its code", async () => {
    const owners = [{ id: "c1", name: "Ben", outstanding: 40, items: 1 }];
    returns({ ...TODAY, owners, exceptions: { error: "42501" }, to_pay: { error: "XX000" } });
    const lists = await getTodayLists(supabase, null);
    expect(lists.exceptions).toBeNull();
    expect(lists.toPay).toBeNull();
    expect(lists.owners!.total).toBe("40.00");
    expect(lists.arrivals).not.toBeNull();
    expect(lists.lowStock).not.toBeNull();
    expect(error.mock.calls.map(([o]) => [o.section, o.err.code])).toEqual([
      ["to_pay", "XX000"],
      ["exceptions", "42501"],
    ]);
  });

  it("has nothing for the lists after the one the database's time ran out in", async () => {
    returns({ ...PAST, activity: { error: "57014" }, week: undefined });
    const lists = await getTodayLists(supabase, DAY);
    expect(lists).toMatchObject({ adjustments: [], activity: null, week: null });
    expect(error.mock.calls.map(([o]) => [o.section, o.err.code])).toEqual([["activity", "57014"]]);
  });

  it("keeps the other lists when one holds rows its module cannot read", async () => {
    returns({ ...TODAY, activity: [{ sale_total: "not money", currency: "SGD" }] });
    const lists = await getTodayLists(supabase, null);
    expect(lists.activity).toBeNull();
    expect(lists.week).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
  });

  it("throws when the read itself fails, with the database's own reason", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "report_range_invalid" },
    });
    await expect(getTodayLists(supabase, "2026-10-07")).rejects.toThrowError(DbError);
    await expect(getTodayLists(supabase, "2026-10-07")).rejects.toMatchObject({
      message: "report_range_invalid",
    });
  });

  it("puts late arrivals first, then by start, by the name the shop uses", async () => {
    const arrival = (id: string, startsAt: string, name: object) => ({
      id,
      starts_at: startsAt,
      ends_at: startsAt,
      status: "booked",
      type_name: "Service drop-off",
      display_name: null,
      email: null,
      phone: null,
      first_name: null,
      last_name: null,
      ...name,
    });
    returns({
      ...TODAY,
      arrivals: {
        expected: 7,
        rows: [
          arrival("late", "2026-10-06T02:30:00+00:00", {
            first_name: "Hafiz",
            last_name: "Rahman",
          }),
          arrival("next", "2026-10-06T03:30:00+00:00", { display_name: "Nurul" }),
          arrival("last", "2026-10-06T08:00:00+00:00", { phone: "+65 9000 0000" }),
        ],
      },
    });
    const { arrivals } = await getTodayLists(supabase, null);
    expect(arrivals!.expected).toBe(7);
    expect(arrivals!.arrivals.map((a) => [a.id, a.customerLabel, a.late])).toEqual([
      ["late", "Hafiz Rahman", true],
      ["next", "Nurul", false],
      ["last", "+65 9000 0000", false],
    ]);
  });

  it("reads money as fixed-2 strings: what to transfer and who is owed", async () => {
    returns({
      ...TODAY,
      low_stock: {
        rows: [
          {
            product_id: "p1",
            short_id: "P-000009",
            name: "Hose",
            sku: null,
            on_hand: 1,
            reorder_point: 5,
            shortfall: 4,
            negative_locations: 0,
          },
        ],
        reorder: true,
      },
      counter_review: {
        total: 12,
        rows: [
          {
            id: "cp1",
            work_order_id: "w1",
            job_number: "J-000001",
            kind: "balance",
            amount: 40,
            currency: "SGD",
            method: "paynow",
            received_at: "2026-10-06T01:00:00+00:00",
            reference: null,
            recorded_by: null,
            created_at: "2026-10-06T01:00:00+00:00",
          },
        ],
      },
      to_pay: { month: "2026-09-01", total: 1234.5, currency: "SGD" },
      owners: [
        { id: "c1", name: "Ben", outstanding: 40, items: 1 },
        { id: "c2", name: "Aisha", outstanding: 120.5, items: 3 },
      ],
    });
    const lists = await getTodayLists(supabase, null);
    expect(lists.lowStock).toEqual({
      items: [expect.objectContaining({ shortId: "P-000009", onHand: 1, shortfall: 4 })],
      reorder: true,
    });
    expect(lists.counterReview).toEqual({
      total: 12,
      rows: [expect.objectContaining({ amount: "40.00", recordedBy: "A former colleague" })],
    });
    expect(lists.toPay).toEqual({ month: "2026-09", total: "1234.50", currency: "SGD" });
    expect(lists.owners).toEqual({
      total: "160.50",
      items: 4,
      consignors: [
        { id: "c2", name: "Aisha", outstanding: "120.50", items: 3 },
        { id: "c1", name: "Ben", outstanding: "40.00", items: 1 },
      ],
    });
  });

  it("tells nobody owed, which hides the card, from a list that could not be read", async () => {
    returns({ ...TODAY, owners: [] });
    expect((await getTodayLists(supabase, null)).owners).toMatchObject({ consignors: [] });
    returns({ ...TODAY, owners: { error: "42P01" } });
    expect((await getTodayLists(supabase, null)).owners).toBeNull();
  });
});
