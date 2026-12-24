// @vitest-environment node
/**
 * getJobPage (src/lib/domain/job-page.ts; ADR-031): the job page's one
 * read. The document public.job_page returns becomes the page's DTOs, with
 * no other request unless the job has photos to sign or leftovers to
 * remove. Which rows and figures it holds for whom is
 * tests/db/job-page.test.ts; the payments part's mapping is
 * tests/unit/job-payments.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const error = vi.fn();
vi.mock("@/lib/logger", () => ({ logger: { error, warn: vi.fn(), info: vi.fn() } }));

const { getJobPage } = await import("@/lib/domain/job-page");
import type { ServerSupabase } from "@/lib/supabase/server";

const JOB = "66666666-7777-4888-9999-000000000000";
const SAM = "44444444-5555-4666-8777-000000000001";
const LEFT = "44444444-5555-4666-8777-000000000002";
const GONE = "44444444-5555-4666-8777-000000000099";
const LINE = "77777777-0000-4000-8000-000000000001";
const PART_LINE = "77777777-0000-4000-8000-000000000002";
const AT = "2026-10-01T02:00:00+00:00";

const LINE_ROW = {
  id: LINE,
  line_type: "service",
  description_snapshot: "Full service",
  quantity: 1,
  unit_sale_price_snapshot: 120,
  sale_total: 120,
  currency: "SGD",
  cost_pending: false,
  created_by: SAM,
  created_at: AT,
  voided_at: null,
  voided_by: null,
  void_reason: null,
  costs: null,
  part: null,
};

const REQUEST = {
  id: "r1",
  kind: "part",
  status: "approved",
  description: "Brake pads",
  quantity: 2,
  unit_sale_price: 25,
  line_total: 50,
  currency: "SGD",
  product_id: "p1",
  service_id: null,
  cancel_reason: null,
  work_order_line_item_id: null,
  ownership_type: "shop",
  purchase_order_id: null,
  po_number: null,
  arrived: null,
  arrival_location_id: null,
  on_hand: 3,
  stock_location_id: "loc1",
  stock_location_name: "Workshop",
  unfitted_bought_outside: null,
  has_cost: null,
  purchase: null,
};

const PAYMENT_TOTALS = {
  currency: "SGD",
  paid_online: 0,
  refunded_online: 0,
  net_paid_online: 0,
  job_total: 120,
  balance_due: 120,
  paid_ahead: 0,
  held_over_total: 0,
  paid_at_counter: 0,
  net_paid: 0,
  processing_online: 0,
};

/** What job_page returns to a mechanic without view_costs for a plain open job. */
const PAGE = {
  job: {
    id: JOB,
    job_number: "J-000123",
    status: "in_progress",
    currency: "SGD",
    requested_work: "Service",
    intake_notes: null,
    internal_notes: null,
    completion_notes: null,
    approval_flag: false,
    approval_note: null,
    checked_in_at: AT,
    status_changed_at: AT,
    started_at: AT,
    completed_at: null,
    ready_for_collection_at: null,
    collected_at: null,
    cancelled_at: null,
    cancellation_reason: null,
    customer: {
      id: "c1",
      first_name: "Wei",
      last_name: "Tan",
      display_name: null,
      email: null,
      phone: "+6591234567",
      archived_at: null,
    },
    bike: {
      id: "b1",
      short_id: "B-000001",
      brand: "Giant",
      model: "Yukon",
      variant: null,
      colour: "Red",
      archived_at: null,
    },
    appointment: null,
  },
  staff: [
    { id: SAM, display_name: "Sam", active: true },
    { id: LEFT, display_name: "Lee", active: false },
  ],
  assignments: [
    { staff_id: LEFT, role: "support", assigned_at: AT },
    { staff_id: SAM, role: "lead", assigned_at: AT },
  ],
  timeline: [
    {
      id: "e2",
      event_type: "line_added",
      created_at: "2026-10-01T03:00:00+00:00",
      actor_staff_id: SAM,
      actor_display_name: "Sam",
      subject_display_name: null,
      payload: { line_id: LINE },
    },
    {
      id: "e1",
      event_type: "created",
      created_at: AT,
      actor_staff_id: GONE,
      actor_display_name: null,
      subject_display_name: null,
      payload: {},
    },
  ],
  lines: [LINE_ROW],
  totals: { currency: "SGD", line_count: 1, sale_total: 120 },
  yield: null,
  photos: { photos: [], stray_objects: [] },
  locations: [
    { id: "loc2", name: "Shop floor", kind: "shop", active: true, sort_order: 2 },
    { id: "loc1", name: "Workshop", kind: "workshop", active: true, sort_order: 1 },
  ],
  requests: [],
  quote: null,
  unfitted: null,
  payments: {
    deposits: [],
    payments: [],
    counter_payments: [],
    issues: [],
    link: null,
    totals: PAYMENT_TOTALS,
  },
  build: null,
  packages: [],
  build_orders: [],
  default_consignor: null,
};

/** A client whose job_page answers `data`; anything else it is asked for fails the test. */
function client(data: unknown, failure: { code: string; message: string } | null = null) {
  const rpc = vi.fn(async () => ({ data: failure ? null : data, error: failure }));
  const bucket = {
    createSignedUrls: vi.fn(async (paths: string[]) => ({
      data: paths.map((path) => ({ path, signedUrl: `https://signed/${path}`, error: null })),
      error: null,
    })),
    remove: vi.fn(async (paths: string[]) => ({ data: paths, error: null })),
  };
  const supabase = { rpc, storage: { from: () => bucket } } as unknown as ServerSupabase;
  return { supabase, rpc, bucket };
}

const read = (data: unknown) => getJobPage(client(data).supabase, JOB);

beforeEach(() => error.mockClear());

describe("getJobPage", () => {
  it("reads the whole page with one request, one more event than it shows", async () => {
    const { supabase, rpc, bucket } = client(PAGE);
    const page = (await getJobPage(supabase, JOB, { timelineRows: 1 }))!;
    expect(rpc.mock.calls).toEqual([["job_page", { work_order_id: JOB, timeline_rows: 1 }]]);
    expect(bucket.createSignedUrls).not.toHaveBeenCalled();
    expect(bucket.remove).not.toHaveBeenCalled();
    expect(page.job).toMatchObject({
      jobNumber: "J-000123",
      customer: { label: "Wei Tan", archived: false },
      bike: { title: "Giant Yukon", shortId: "B-000001" },
      totals: { currency: "SGD", lineCount: 1, saleTotal: "120.00" },
      timelineTruncated: true,
      appointment: null,
    });
    expect(page.job.timeline.map((e) => e.id)).toEqual(["e2"]);
  });

  it("is null when the caller sees no such job, and throws what the database refused", async () => {
    expect(await read(null)).toBeNull();
    const { supabase } = client(null, { code: "42501", message: "permission denied" });
    await expect(getJobPage(supabase, JOB)).rejects.toMatchObject({ code: "42501" });
  });

  it("names everyone who ever worked here, offers only active staff and puts the lead first", async () => {
    const page = (await read(PAGE))!;
    expect(page.activeStaff).toEqual([{ id: SAM, name: "Sam" }]);
    expect(page.job.assignments.map((a) => [a.role, a.name])).toEqual([
      ["lead", "Sam"],
      ["support", "Lee"],
    ]);
    expect(page.job.timeline.map((e) => e.actorName)).toEqual(["Sam", "A former colleague"]);
    expect(page.job.lines[0].createdByName).toBe("Sam");
  });

  it("the default location is the active one first in order, not the first in the list", async () => {
    expect((await read(PAGE))!.locations.defaultLocationId).toBe("loc1");
  });

  it("without view_costs no line and no total has a costs key (D30)", async () => {
    const page = (await read(PAGE))!;
    expect(page.job.lines[0]).not.toHaveProperty("costs");
    expect(page.job.totals).not.toHaveProperty("costs");
    expect(page.report).toBeNull();
  });

  it("with view_costs the line, the totals and the yield panel carry Postgres's figures", async () => {
    const yieldRow = {
      work_order_id: JOB,
      job_number: "J-000123",
      status: "in_progress",
      currency: "SGD",
      line_count: 1,
      sale_total: 120,
      cost_total: 40,
      yield_total: 80,
      cult_commons_share: 24,
      bicii_yield_after_cc: 56,
      loss_line_count: 0,
      loss_total: 0,
      cult_commons_rates: [0.3],
      recognized_at: null,
      recognized_day: null,
      cost_pending_count: 0,
      stripe_fees: 1.5,
      stripe_fees_borne: 1,
      cult_commons_after_fees: 23,
      bicii_yield_after_fees: 55.5,
      stripe_fee_pending_count: 0,
      shopify_fees: 0,
      shopify_fees_borne: 0,
      shopify_fee_pending_count: 0,
    };
    const costs = {
      unit_direct_cost: 40,
      cost_total: 40,
      yield_total: 80,
      cult_commons_rate: 0.3,
      cult_commons_share: 24,
    };
    const page = (await read({ ...PAGE, lines: [{ ...LINE_ROW, costs }], yield: yieldRow }))!;
    expect(page.job.lines[0].costs).toEqual({
      unitDirectCost: "40.00",
      costTotal: "40.00",
      yieldTotal: "80.00",
      ccRate: "0.3",
      ccShare: "24.00",
    });
    expect(page.job.totals.costs).toMatchObject({
      costTotal: "40.00",
      ccShare: "24.00",
      yieldAfterCc: "56.00",
      ccAfterFees: "23.00",
      yieldAfterFees: "55.50",
    });
    expect(page.report).toMatchObject({ ccRates: ["0.3000"], biciiAfterCc: "56.00" });
  });

  it("a part line says where it came from; a consigned one also whose it is (D44)", async () => {
    const part = {
      product_id: "p1",
      unit_id: null,
      short_id: "P-000001",
      location_id: "loc1",
      location_name: "Workshop",
      on_hand: 4,
      consigned: { item_id: "ci1", short_id: "CI-000001", consignor_name: "Mei" },
    };
    const line = { ...LINE_ROW, id: PART_LINE, line_type: "inventory", quantity: 2, part };
    expect((await read({ ...PAGE, lines: [line] }))!.job.lines[0].part).toEqual({
      productId: "p1",
      unitId: null,
      shortId: "P-000001",
      quantity: 2,
      locationId: "loc1",
      locationName: "Workshop",
      onHandAtLocation: 4,
      consigned: { itemId: "ci1", shortId: "CI-000001", consignorName: "Mei" },
    });
  });

  it("an indent item carries only what applies to it", async () => {
    const requests = [
      REQUEST,
      // Ordered: Fit takes the ordered part, so stock elsewhere is not offered.
      {
        ...REQUEST,
        id: "r2",
        status: "ordered",
        purchase_order_id: "po1",
        po_number: "PO-000001",
        arrived: true,
        arrival_location_id: "loc2",
        has_cost: false,
        purchase: { expected_unit_cost: 11, supplier_id: null, supplier_name: null },
      },
      // Consigned: its stock, and never a missing cost.
      { ...REQUEST, id: "r3", ownership_type: "consignment", has_cost: false, on_hand: null },
      // A fitted item keeps no unfitted note from an earlier void (D160).
      { ...REQUEST, id: "r4", status: "fitted", unfitted_bought_outside: true },
      { ...REQUEST, id: "r5", unfitted_bought_outside: true, on_hand: 0 },
    ];
    const items = (await read({ ...PAGE, requests }))!.indent.requests;
    const stock = { onHand: 3, locationId: "loc1", locationName: "Workshop" };
    expect(items[0]).toMatchObject({ order: null, inStock: stock, quantity: "2.00" });
    for (const key of ["purchase", "costMissing", "consigned", "unfitted"])
      expect(items[0]).not.toHaveProperty(key);
    expect(items[1]).toMatchObject({
      order: { purchaseOrderId: "po1", poNumber: "PO-000001", arrived: true, locationId: "loc2" },
      purchase: { expectedUnitCost: "11.00", supplierId: null, supplierName: null },
      costMissing: true,
    });
    expect(items[1]).not.toHaveProperty("inStock");
    expect(items[2]).toMatchObject({ consigned: { ...stock, onHand: 0 } });
    expect(items[2]).not.toHaveProperty("costMissing");
    expect(items[2]).not.toHaveProperty("inStock");
    expect(items[3]).not.toHaveProperty("unfitted");
    expect(items[4]).toMatchObject({ unfitted: { boughtOutside: true } });
    expect(items[4]).not.toHaveProperty("inStock");
  });

  it("an open quote past its date reads expired", async () => {
    const quote = {
      id: "q1",
      status: "open",
      channel: "whatsapp",
      total: 50,
      currency: "SGD",
      sent_at: AT,
      expires_at: "2020-01-01T00:00:00+00:00",
      answered_at: null,
      answered_name: null,
    };
    expect((await read({ ...PAGE, quote }))!.indent.quote?.state).toBe("expired");
    const live = { ...quote, expires_at: "2999-01-01T00:00:00+00:00" };
    expect((await read({ ...PAGE, quote: live }))!.indent.quote?.state).toBe("open");
  });

  it("the memo of approved items not on the bill is null when there are none (R-082)", async () => {
    const unfitted = { item_count: 2, quoted_total: 265, currency: "SGD" };
    expect((await read({ ...PAGE, unfitted }))!.unfitted).toEqual({
      itemCount: 2,
      quotedTotal: "265.00",
      currency: "SGD",
    });
    expect((await read(PAGE))!.unfitted).toBeNull();
    expect(
      (await read({ ...PAGE, unfitted: { ...unfitted, item_count: 0 } }))!.unfitted,
    ).toBeNull();
  });

  it("goes on without that memo when its read failed, logged by its code only", async () => {
    const page = (await read({ ...PAGE, unfitted: { error: "57014" } }))!;
    expect(page.unfitted).toBeNull();
    expect(page.payments).not.toBeNull();
    expect(error.mock.calls).toEqual([
      [{ workOrderId: JOB, code: "57014" }, "unfitted indent read failed"],
    ]);
  });

  it("goes on when the payments could not be read (null: the page says so), logged by its code only", async () => {
    const page = (await read({ ...PAGE, payments: { error: "42P01" } }))!;
    expect(page.payments).toBeNull();
    expect(page.job.jobNumber).toBe("J-000123");
    expect(error).toHaveBeenCalledWith(
      { workOrderId: JOB, code: "42P01" },
      "job payments read failed",
    );
    error.mockClear();
    expect((await read(PAGE))!.payments).toMatchObject({ totals: { balanceDue: "120.00" } });
    expect(error).not.toHaveBeenCalled();
  });

  it("tells this job's online build order from those still waiting for one (D253)", async () => {
    const order = {
      id: "o1",
      shopify_order_name: "#1001",
      build_package_id: "pk1",
      amount: 900,
      currency: "SGD",
      customer_id: "c1",
      work_order_id: JOB,
      created_at: AT,
      frame_source: "own_frame",
      donor_amount: 0,
      package_name: "Classic",
    };
    const page = (await read({
      ...PAGE,
      build_orders: [order, { ...order, id: "o2", work_order_id: null }],
    }))!;
    expect(page.linkedOrder?.id).toBe("o1");
    expect(page.unlinkedOrders.map((o) => o.id)).toEqual(["o2"]);
  });

  it("signs the photos it was given and removes leftovers, still one database read", async () => {
    const path = `work_order/${JOB}/99999999-0000-4000-8000-000000000001.jpg`;
    const { supabase, rpc, bucket } = client({
      ...PAGE,
      photos: {
        photos: [
          {
            id: "99999999-0000-4000-8000-000000000001",
            entity_type: "work_order",
            entity_id: JOB,
            storage_bucket: "media-internal",
            storage_path: path,
            visibility: "internal",
            caption: "Front",
            media_type: "image/jpeg",
            width: 800,
            height: 600,
            byte_size: 1000,
            created_at: AT,
          },
        ],
        stray_objects: [{ bucket: "media-internal", path: "work_order/left-over.jpg" }],
      },
    });
    const page = (await getJobPage(supabase, JOB))!;
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(page.photos).toHaveLength(1);
    expect(page.photos[0]).toMatchObject({ caption: "Front" });
    expect(bucket.remove.mock.calls).toEqual([[["work_order/left-over.jpg"]]]);
  });
});
