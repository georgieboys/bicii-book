/**
 * Consigned items and purchase orders in one read each (ADR-031):
 * list_consignment_items, consignment_item_page and purchase_order_page.
 *
 * The two pages are SECURITY INVOKER, so nothing in them decides access: what
 * is pinned is that each part equals what its own query gives the same
 * person. The list looks past the caller's grants, so its own check and mask
 * are pinned too. Nobody but active staff gets any of them.
 *
 * Everything is committed once to the file's own clone; the tests only read,
 * or are rolled back.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { getConsignmentItem } from "@/lib/domain/consignment";
import { getPurchaseOrder, getReceiveForm } from "@/lib/domain/purchasing";

import { LOCATION } from "../fixtures/ids";
import { appClient } from "./app-client";
import {
  addCharge,
  createConsignor,
  intakeQuantity,
  intakeUnique,
  recordSale,
  returnItem,
  reverseSettlement,
  settle,
  staffWith,
  updateTerms,
  voidCharge,
} from "./consignment-fixtures";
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
  valuesAt,
  type Claims,
  type Connection,
} from "./harness";
import { answerAll, orderParts, quoted } from "./indent-fixtures";
import {
  ADMIN,
  MANAGER,
  MECHANIC1,
  MECHANIC2,
  addPart,
  addPublicPhoto,
  addStock,
  makeProduct,
  newJob,
  transfer,
} from "./inventory-fixtures";
import {
  backdateSubmission,
  cancelPO,
  createPO,
  makeSupplier,
  receive,
  removeLine,
  setLine,
  submitPO,
} from "./purchasing-fixtures";
import { failsWith, makeBike, ownerMode } from "./workshop-fixtures";

type Json = Record<string, unknown>;
type ItemPage = {
  item: Json & { id: string; consignor: Json; product: Json; unit: Json | null };
  statement: Json;
  bike: Json | null;
  sales: Json[];
  jobs: Json[];
  charges: Json[] | null;
  events: Json[] | null;
  levels: { location_id: string; on_hand: number }[];
  locations: Json[];
  staff: Json[];
  listing_photos: { photos: Json[]; stray_objects: Json[] };
  agreement_photos: { photos: Json[]; stray_objects: Json[] } | null;
  cult_commons_rate: number | null;
};
type OrderPage = {
  order: Json & { supplier: Json };
  lines: (Json & { id: string; costs: Json | null; job_parts: Json[]; product: Json })[];
  receipts: (Json & { id: string; lines: (Json & { costs: Json | null })[] })[];
  totals: Json | null;
  events: Json[] | null;
  event_products: { id: string; name: string }[] | null;
  locations: Json[];
  staff: Json[];
};
type ListRow = Json & { id: string; outstanding: number | null; remaining_qty: number | null };

type World = {
  buyer: Claims;
  receiver: Claims;
  left: Claims;
  customer: Claims;
  /** Unique: for sale (it is a bike), sold and part paid, on a job, returned. */
  forSaleId: string;
  bikeId: string;
  soldId: string;
  onJobId: string;
  returnedId: string;
  /** Counted: 6 taken in; 1 sold, 1 on the job, 1 returned, 2 moved. */
  countedId: string;
  jobId: string;
  jobNumber: string;
  /** Part received in two deliveries; one line was removed from it. */
  poId: string;
  removedProduct: { id: string; name: string };
  /** Made by ordering a customer job's part; nothing has come. */
  jobPartPoId: string;
  waitingJobId: string;
  cancelledPoId: string;
  emptyPoId: string;
};

const itemPage = (tx: Connection, id: string) =>
  scalar<ItemPage | null>(tx, "select public.consignment_item_page($1)", [id]);
const orderPage = (tx: Connection, id: string) =>
  scalar<OrderPage | null>(tx, "select public.purchase_order_page($1)", [id]);
const list = (
  tx: Connection,
  {
    q = null,
    status = null,
    max = 200,
  }: { q?: string | null; status?: string | null; max?: number } = {},
) =>
  rowsAsJson<ListRow>(
    tx,
    "select * from public.list_consignment_items($1, $2::public.consignment_status, $3)",
    [q, status, max],
  );

async function build(tx: Connection): Promise<World> {
  const buyer = await staffWith(tx, ["manage_purchasing"]);
  const receiver = await staffWith(tx, ["manage_consignments"]);
  const left = await staffWith(tx, []);
  await tx.query("update public.staff set active = false where id = $1", [left.staffId]);
  const customer = customerClaims(await createAuthUser(tx, `c-${randomUUID()}@example.com`));
  const bikeId = await makeBike(tx, null);
  await actAs(tx, ADMIN);

  // Consigned items -----------------------------------------------------------
  const farah = await createConsignor(tx, { displayName: "Farah Consigns" });
  const bala = await createConsignor(tx, { displayName: "Bala Bikes" });
  const forSale = await intakeUnique(tx, {
    consignorId: farah,
    agreed: "600.00",
    asking: "1285.00",
    productName: "Blue Marin",
    bikeId,
    receivedAt: "2026-10-01T02:00:00Z",
  });
  await updateTerms(tx, forSale.item_id, { asking: "1200.00", reason: "Slow to sell" });
  await addCharge(tx, { itemId: forSale.item_id, amount: "35.00", bearer: "consignor" });
  const wrong = await addCharge(tx, { itemId: forSale.item_id, amount: "99.00", bearer: "shop" });
  await voidCharge(tx, wrong.id);

  const sold = await intakeUnique(tx, {
    consignorId: farah,
    agreed: "300.00",
    asking: "490.00",
    productName: "Red Kawasaki",
    receivedAt: "2026-10-02T02:00:00Z",
  });
  await recordSale(tx, { lines: [{ inventory_unit_id: sold.inventory_unit_id! }] });
  const paidTwice = { consignorId: farah, amount: "100.00" };
  const allocations = [{ consignment_item_id: sold.item_id, amount: "100.00" }];
  await settle(tx, { ...paidTwice, allocations });
  const twice = await settle(tx, { ...paidTwice, allocations });
  await reverseSettlement(tx, { settlementId: twice.settlement_id });

  const job = await newJob(tx);
  const onJob = await intakeUnique(tx, {
    consignorId: bala,
    agreed: "80.00",
    asking: "150.00",
    productName: "Brooks saddle",
    receivedAt: "2026-10-03T02:00:00Z",
  });
  await addPart(tx, {
    workOrderId: job.id,
    productId: onJob.product_id,
    unitId: onJob.inventory_unit_id,
    locationId: LOCATION.shopFloor,
  });
  const returned = await intakeUnique(tx, {
    consignorId: bala,
    agreed: "20.00",
    asking: "45.00",
    productName: "Old lamp",
    receivedAt: "2026-10-04T02:00:00Z",
  });
  await returnItem(tx, { itemId: returned.item_id });

  const counted = await intakeQuantity(tx, {
    consignorId: bala,
    agreed: "11.00",
    asking: "31.00",
    quantity: 6,
    productName: "Bala jersey",
    receivedAt: "2026-10-05T02:00:00Z",
  });
  await transfer(tx, {
    productId: counted.product_id,
    from: LOCATION.shopFloor,
    to: LOCATION.workshopStore,
    quantity: 2,
  });
  await recordSale(tx, {
    lines: [
      {
        product_id: counted.product_id,
        quantity: 1,
        consignment_item_id: counted.item_id,
        location_id: LOCATION.shopFloor,
      },
    ],
  });
  await addPart(tx, { workOrderId: job.id, productId: counted.product_id });
  await returnItem(tx, {
    itemId: counted.item_id,
    quantity: 1,
    locationId: LOCATION.shopFloor,
  });

  await ownerMode(tx);
  await addPublicPhoto(tx, "product", forSale.product_id, { caption: "Side" });
  await addPublicPhoto(tx, "consignment_item", forSale.item_id, {
    visibility: "internal",
    caption: "Signed form",
  });

  // Purchase orders -----------------------------------------------------------
  const supplierId = await makeSupplier(tx, { name: "Zenith Parts" });
  const pump = await makeProduct(tx, { name: "Track pump", cost: "20.00" });
  const chain = await makeProduct(tx, { name: "Chain", cost: "12.00" });
  const removed = await makeProduct(tx, { name: "Taken off the order", cost: "5.00" });
  await actAs(tx, ADMIN);
  await addStock(tx, pump, 3, { unitCost: "20.00" });
  const po = await createPO(tx, { supplierId, expectedAt: "2026-10-20", reference: "Q-77" });
  const pumps = await setLine(tx, { poId: po.id, productId: pump, quantity: 10, cost: "18.50" });
  const chains = await setLine(tx, {
    poId: po.id,
    productId: chain,
    quantity: 5,
    cost: "11.00",
    notes: "Nickel",
  });
  const gone = await setLine(tx, { poId: po.id, productId: removed, quantity: 1, cost: "5.00" });
  await submitPO(tx, po.id);
  await backdateSubmission(tx, po.id);
  await setLine(tx, {
    id: pumps.id,
    poId: po.id,
    productId: pump,
    quantity: 8,
    cost: "18.50",
    reason: "Two fewer",
  });
  await removeLine(tx, gone.id, "Not needed");
  await receive(tx, {
    poId: po.id,
    reference: "DN-1",
    receivedAt: "2026-11-30T02:00:00Z",
    lines: [
      { lineId: pumps.id, quantity: 4 },
      { lineId: chains.id, quantity: 5, cost: "10.50", locationId: LOCATION.workshopStore },
    ],
  });
  await receive(tx, {
    poId: po.id,
    reference: "DN-2",
    notes: "One box open",
    receivedAt: "2026-12-01T02:00:00Z",
    lines: [{ lineId: pumps.id, quantity: 1 }],
  });

  const quote = await quoted(tx);
  await ownerMode(tx);
  await answerAll(tx, quote.token);
  await actAs(tx, ADMIN);
  const jobPartPoId = await orderParts(tx, [quote.partId], quote.supplierId);

  const cancelled = await createPO(tx, { supplierId });
  await setLine(tx, { poId: cancelled.id, productId: chain, quantity: 4, cost: "11.00" });
  await submitPO(tx, cancelled.id);
  await cancelPO(tx, cancelled.id);
  const empty = await createPO(tx, { supplierId });

  return {
    buyer: buyer.claims,
    receiver: receiver.claims,
    left: left.claims,
    customer,
    forSaleId: forSale.item_id,
    bikeId,
    soldId: sold.item_id,
    onJobId: onJob.item_id,
    returnedId: returned.item_id,
    countedId: counted.item_id,
    jobId: job.id,
    jobNumber: job.job_number,
    poId: po.id,
    removedProduct: { id: removed, name: "Taken off the order" },
    jobPartPoId,
    waitingJobId: quote.job.id,
    cancelledPoId: cancelled.id,
    emptyPoId: empty.id,
  };
}

describe.skipIf(!isolatedDatabase())("consigned items and orders in one read (ADR-031)", () => {
  let conn: Connection;
  let w: World;

  beforeAll(async () => {
    conn = await connect();
    w = await inTransaction(conn, build, { commit: true });
  });

  const staff = (): Record<string, Claims> => ({
    admin: ADMIN,
    manager: MANAGER,
    "mechanic with view_costs": MECHANIC1,
    "mechanic without exceptions": MECHANIC2,
    "mechanic with manage_purchasing": w.buyer,
    "mechanic with manage_consignments": w.receiver,
  });
  /** D48: consignment money. D60: purchase costs. D30: a sale's cost and rate. */
  const SEES_CONSIGNMENT_MONEY = [
    "admin",
    "manager",
    "mechanic with view_costs",
    "mechanic with manage_consignments",
  ];
  const SEES_PURCHASE_COSTS = [
    "admin",
    "manager",
    "mechanic with view_costs",
    "mechanic with manage_purchasing",
  ];
  const SEES_COSTS = ["admin", "manager", "mechanic with view_costs"];
  const each = async (
    fn: (tx: Connection, who: string) => Promise<void>,
    people: Record<string, Claims> = staff(),
  ) => {
    for (const [who, claims] of Object.entries(people)) {
      await asUser(conn, claims, (tx) => fn(tx, who));
    }
  };
  const items = () => [w.forSaleId, w.soldId, w.onJobId, w.returnedId, w.countedId];
  const orders = () => [w.poId, w.jobPartPoId, w.cancelledPoId, w.emptyPoId];
  const statementOf = async (tx: Connection, id: string) =>
    (
      await rowsAsJson(tx, "select * from public.consignor_statement(target_item_id => $1)", [id])
    )[0];

  describe("who gets them", () => {
    it("nobody without a session may call any of them", async () => {
      for (const call of [
        "public.list_consignment_items()",
        "public.consignment_item_page(gen_random_uuid())",
        "public.purchase_order_page(gen_random_uuid())",
      ]) {
        await asAnon(conn, (tx) =>
          failsWith(tx, () => tx.query(`select ${call}`), { code: "42501" }),
        );
      }
    });

    it("someone who is not active staff finds no item or order, and is refused the list", async () => {
      await each(
        async (tx, who) => {
          expect(await itemPage(tx, w.forSaleId), who).toBeNull();
          expect(await orderPage(tx, w.poId), who).toBeNull();
          await failsWith(tx, () => list(tx), { code: "42501" });
        },
        { "former staff": w.left, customer: w.customer },
      );
    });

    it("an id that is nothing, or something else, has no page", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        for (const id of [randomUUID(), w.jobId]) {
          expect(await itemPage(tx, id)).toBeNull();
          expect(await orderPage(tx, id)).toBeNull();
        }
        expect(await itemPage(tx, w.poId)).toBeNull();
        expect(await orderPage(tx, w.forSaleId)).toBeNull();
      });
    });
  });

  describe("list_consignment_items", () => {
    it("is every item with its statement's figures, newest intake first", async () => {
      await each(async (tx, who) => {
        const rows = await list(tx);
        const own = await rowsAsJson<{ id: string }>(
          tx,
          `select i.id, i.short_id, i.status, i.quantity, i.asking_price, i.currency, i.received_at,
                  c.id as consignor_id, c.display_name as consignor_name, p.name as product_name,
                  p.tracking_type, u.short_id as unit_short_id
             from public.consignment_items i
             join public.consignors c on c.id = i.consignor_id
             join public.products p on p.id = i.product_id
             left join public.inventory_units u on u.id = i.inventory_unit_id
            order by i.received_at desc, i.short_id desc`,
        );
        expect(
          rows.map((r) => r.id),
          who,
        ).toEqual(own.map((r) => r.id));
        for (const [i, row] of rows.entries()) {
          const statement = await statementOf(tx, row.id);
          expect(row, who).toEqual({
            ...own[i],
            remaining_qty: row.tracking_type === "quantity" ? statement.remaining_qty : null,
            outstanding: statement.outstanding,
          });
        }
      });
    });

    it("shows what is owed only to staff who may see consignment money (D48)", async () => {
      await each(async (tx, who) => {
        const byId = new Map((await list(tx)).map((r) => [r.id, r]));
        const sees = SEES_CONSIGNMENT_MONEY.includes(who);
        // 300 agreed, 100 paid (the second payment was reversed).
        expect(byId.get(w.soldId)!.outstanding, who).toBe(sees ? 200 : null);
        // One sold: 11.
        expect(byId.get(w.countedId), who).toMatchObject({
          remaining_qty: 3,
          outstanding: sees ? 11 : null,
        });
        expect(byId.get(w.forSaleId)!.remaining_qty, who).toBeNull();
      });
    });

    it("filters by status", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const all = await list(tx);
        for (const status of ["active", "sold", "returned", "withdrawn"]) {
          expect(await list(tx, { status }), status).toEqual(
            all.filter((r) => r.status === status),
          );
        }
        expect(all.filter((r) => r.status === "sold").map((r) => r.id)).toContain(w.soldId);
        expect(all.filter((r) => r.status === "returned").map((r) => r.id)).toContain(w.returnedId);
      });
    });

    it("finds what staff_search finds, in the list's own order", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const all = await list(tx);
        const shortId = all.find((r) => r.id === w.soldId)!.short_id as string;
        for (const q of [
          "bala",
          "Farah consigns",
          "marin",
          shortId,
          shortId.slice(2),
          "zzz",
          "--",
        ]) {
          const hits = await rowsAsJson<{ id: string }>(
            tx,
            "select id from public.staff_search($1, array['consignment_item'], 50)",
            [q],
          );
          const found = new Set(hits.map((h) => h.id));
          expect(await list(tx, { q }), q).toEqual(all.filter((r) => found.has(r.id)));
        }
        expect((await list(tx, { q: "bala" })).length).toBe(3);
        expect((await list(tx, { q: "bala", status: "active" })).map((r) => r.id)).toEqual([
          w.countedId,
          w.onJobId,
        ]);
        // Blank text is no search, like the field left empty.
        expect(await list(tx, { q: "   " })).toEqual(all);
      });
    });

    it("gives at most what was asked for, and at least one row", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const all = await list(tx);
        expect(await list(tx, { max: 2 })).toEqual(all.slice(0, 2));
        expect(await list(tx, { max: 0 })).toEqual(all.slice(0, 1));
      });
    });
  });

  describe("consignment_item_page", () => {
    it("holds the item, whose it is, what it is and its statement", async () => {
      await each(async (tx, who) => {
        for (const id of items()) {
          const page = (await itemPage(tx, id))!;
          const [row] = await rowsAsJson(
            tx,
            `select id, short_id, status, quantity, asking_price, currency, received_at, sold_at,
                    returned_at, return_reason, agreement_notes, internal_notes
               from public.consignment_items where id = $1`,
            [id],
          );
          expect(page.item, who).toMatchObject(row);
          const statement = await statementOf(tx, id);
          expect(page.statement, who).toEqual(statement);
          expect(page.item.consignor.id, who).toBe(statement.consignor_id);
          expect(page.item.product, who).toMatchObject({
            id: statement.product_id,
            short_id: statement.product_short_id,
            name: statement.product_name,
          });
          expect(page.item.unit?.id ?? null, who).toBe(statement.inventory_unit_id);
          expect(page.item.unit?.status ?? null, who).toBe(statement.unit_status);
          expect(page.bike?.id ?? null, who).toBe(statement.bike_id);
        }
      });
    });

    it("links the bike a consigned unit is (D51)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        expect((await itemPage(tx, w.forSaleId))!.bike).toMatchObject({ id: w.bikeId });
        expect((await itemPage(tx, w.soldId))!.bike).toBeNull();
      });
    });

    it("lists the sales and jobs that took it (D44)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        for (const id of items()) {
          const page = (await itemPage(tx, id))!;
          expect(page.sales).toEqual(
            await rowsAsJson(
              tx,
              `select l.id, l.sale_id, l.quantity, l.unit_sale_price_snapshot, l.sale_total,
                      l.restocked_at, s.sale_number, s.recognized_at, s.status as sale_status
                 from public.sale_lines l join public.sales s on s.id = l.sale_id
                where l.consignment_item_id = $1 order by l.created_at, l.id`,
              [id],
            ),
          );
          expect(page.jobs).toEqual(
            await rowsAsJson(
              tx,
              `select l.id, l.quantity, l.unit_sale_price_snapshot, l.voided_at, l.work_order_id,
                      w.job_number, w.completed_at
                 from public.work_order_line_items l join public.work_orders w on w.id = l.work_order_id
                where l.consignment_item_id = $1 order by l.created_at, l.id`,
              [id],
            ),
          );
        }
        const counted = (await itemPage(tx, w.countedId))!;
        expect(counted.sales).toHaveLength(1);
        expect(counted.jobs.map((j) => j.job_number)).toEqual([w.jobNumber]);
      });
    });

    it("shows this item's own stock at each place (D54), for a counted item only", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const counted = (await itemPage(tx, w.countedId))!;
        expect(Object.fromEntries(counted.levels.map((l) => [l.location_id, l.on_hand]))).toEqual({
          [LOCATION.shopFloor]: 1,
          [LOCATION.workshopStore]: 2,
        });
        expect(counted.locations).toEqual(
          await rowsAsJson(
            tx,
            `select id, name, kind, active, sort_order from public.locations
              order by active desc, sort_order, name`,
          ),
        );
        const unique = (await itemPage(tx, w.forSaleId))!;
        expect([unique.levels, unique.locations]).toEqual([[], []]);
      });
    });

    it("gives money, charges, history and the agreement only to who may see them (D48, D52)", async () => {
      const money = /owed|liability|charges|paid|statement\.outstanding|events|agreement_photos/;
      await each(async (tx, who) => {
        const page = (await itemPage(tx, w.forSaleId))!;
        if (!SEES_CONSIGNMENT_MONEY.includes(who)) {
          expect(valuesAt(page, money), who).toEqual([]);
          expect([page.charges, page.events, page.agreement_photos], who).toEqual([
            null,
            null,
            null,
          ]);
          return;
        }
        expect(page.statement, who).toMatchObject({
          agreed_amount_owed: 600,
          consignor_charges: 35,
          shop_charges: 0,
        });
        expect(page.charges, who).toEqual(
          await rowsAsJson(
            tx,
            `select id, description, amount, bearer, currency, created_by, created_at, voided_at,
                    voided_by, void_reason
               from public.consignment_item_charges where consignment_item_id = $1
              order by created_at, id`,
            [w.forSaleId],
          ),
        );
        expect(page.charges!.filter((c) => c.voided_at !== null)).toHaveLength(1);
        expect(page.events, who).toEqual(
          await rowsAsJson(
            tx,
            `select id, event_type, payload, reason, actor_staff_id, created_at
               from public.consignment_item_events where consignment_item_id = $1
              order by created_at desc, id desc`,
            [w.forSaleId],
          ),
        );
        expect(page.agreement_photos!.photos, who).toMatchObject([{ caption: "Signed form" }]);
      });
    });

    it("shows the listing's photos to everyone, and the rate to view_costs holders", async () => {
      await each(async (tx, who) => {
        const page = (await itemPage(tx, w.forSaleId))!;
        expect(page.listing_photos, who).toEqual(
          await scalar(tx, "select public.record_photos('product', $1)", [page.item.product.id]),
        );
        expect(page.listing_photos.photos, who).toMatchObject([{ caption: "Side" }]);
        expect(page.cult_commons_rate, who).toBe(SEES_COSTS.includes(who) ? 0.3 : null);
        expect(page.staff.length, who).toBe(
          await scalar(tx, "select count(*)::int from public.staff_directory()"),
        );
      });
    });
  });

  it("have every key the app reads from them (app-client.ts)", async () => {
    await each(async (tx, who) => {
      for (const id of items()) {
        expect((await getConsignmentItem(appClient(tx), id))!.id, who).toBe(id);
      }
      for (const id of orders()) {
        expect((await getPurchaseOrder(appClient(tx), id))!.id, who).toBe(id);
        const form = await getReceiveForm(appClient(tx), id);
        // The form is for an order that something can still be received on.
        if (id === w.poId) expect(form?.lines.length, who).toBeGreaterThan(0);
      }
    });
  });

  describe("purchase_order_page", () => {
    it("holds the order, its supplier and how far each line has come", async () => {
      await each(async (tx, who) => {
        for (const id of orders()) {
          const page = (await orderPage(tx, id))!;
          const [row] = await rowsAsJson(
            tx,
            `select id, po_number, status, expected_at, supplier_reference, currency, notes, created_at,
                    created_by, submitted_at, submitted_by, received_at, cancelled_at, cancelled_by,
                    cancellation_reason
               from public.purchase_orders where id = $1`,
            [id],
          );
          expect(page.order, who).toMatchObject(row);
          expect(page.lines, who).toMatchObject(
            await rowsAsJson(
              tx,
              `select l.id, l.quantity_ordered, l.expected_at, l.notes,
                      jsonb_build_object('id', p.id, 'short_id', p.short_id, 'name', p.name,
                        'sku', p.sku) as product,
                      pp.quantity_received, pp.quantity_outstanding, pp.quantity_cancelled,
                      pp.is_overdue, s.on_hand
                 from public.purchase_order_lines l
                 join public.products p on p.id = l.product_id
                 join reporting.purchase_order_progress pp on pp.purchase_order_line_id = l.id
                 join reporting.product_stock s on s.product_id = l.product_id
                where l.purchase_order_id = $1
                order by l.created_at, l.id`,
              [id],
            ),
          );
        }
      });
    });

    it("counts what came, what is late and what is on the shelf", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await orderPage(tx, w.poId))!;
        expect(page.order).toMatchObject({
          status: "partially_received",
          supplier: { name: "Zenith Parts", archived_at: null },
        });
        expect(
          Object.fromEntries(
            page.lines.map((l) => [
              l.product.name,
              [
                l.quantity_ordered,
                l.quantity_received,
                l.quantity_outstanding,
                l.is_overdue,
                l.on_hand,
              ],
            ]),
          ),
        ).toEqual({ "Track pump": [8, 5, 3, true, 8], Chain: [5, 5, 0, false, 5] });
        expect((await orderPage(tx, w.emptyPoId))!.lines).toEqual([]);
      });
    });

    it("lists the deliveries, newest first, with where each thing went", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const { receipts } = (await orderPage(tx, w.poId))!;
        expect(receipts.map((r) => [r.reference, r.notes])).toEqual([
          ["DN-2", "One box open"],
          ["DN-1", null],
        ]);
        expect(
          receipts[1].lines.map((l) => [
            l.line_number,
            (l.product as Json).name,
            l.quantity_received,
            l.location,
          ]),
        ).toEqual(
          await scalar(
            tx,
            `select jsonb_agg(jsonb_build_array(rl.line_number, p.name, rl.quantity_received, l.name)
                              order by rl.line_number)
               from public.purchase_receipt_lines rl
               join public.products p on p.id = rl.product_id
               join public.locations l on l.id = rl.location_id
              where rl.purchase_receipt_id = $1`,
            [receipts[1].id],
          ),
        );
        expect(receipts[1].lines).toHaveLength(2);
      });
    });

    it("gives costs, totals and the history only to who may see purchase costs (D60)", async () => {
      await each(async (tx, who) => {
        const page = (await orderPage(tx, w.poId))!;
        if (!SEES_PURCHASE_COSTS.includes(who)) {
          expect(valuesAt(page, /cost|total|value|payload/), who).toEqual([]);
          expect([page.totals, page.events, page.event_products], who).toEqual([null, null, null]);
          return;
        }
        for (const line of page.lines) {
          const [costs] = await rowsAsJson(
            tx,
            `select unit_cost, ordered_total, received_value from public.purchase_order_lines_staff
              where purchase_order_line_id = $1`,
            [line.id],
          );
          expect(line.costs, who).toEqual(costs);
        }
        const [totals] = await rowsAsJson(
          tx,
          `select ordered_total, received_total, outstanding_total
             from public.purchase_order_totals_staff where purchase_order_id = $1`,
          [w.poId],
        );
        // 8 pumps and 5 chains ordered; 5 pumps and 5 chains (at 10.50) came.
        expect(totals, who).toEqual({
          ordered_total: 203,
          received_total: 145,
          outstanding_total: 55.5,
        });
        expect(page.totals, who).toEqual(totals);
        expect(
          page.receipts.flatMap((r) => r.lines.map((l) => l.costs)),
          who,
        ).toEqual([
          { unit_cost_actual: 18.5, received_total: 18.5 },
          { unit_cost_actual: 18.5, received_total: 74 },
          { unit_cost_actual: 10.5, received_total: 52.5 },
        ]);
        expect(page.events, who).toEqual(
          await rowsAsJson(
            tx,
            `select id, event_type, purchase_order_line_id, payload, reason, actor_staff_id, created_at
               from public.purchase_order_events where purchase_order_id = $1
              order by created_at desc, id`,
            [w.poId],
          ),
        );
        // A line that was removed is only in the history: its product is named there.
        expect(page.event_products, who).toContainEqual(w.removedProduct);
      });
    });

    it("names the customer jobs whose parts are on a line (D145, A-21)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await orderPage(tx, w.jobPartPoId))!;
        expect(page.lines).toHaveLength(1);
        expect(page.lines[0].job_parts).toEqual(
          await rowsAsJson(
            tx,
            `select r.id, r.work_order_id, w.job_number, r.status, r.quantity, r.ordered_at, r.created_at
               from public.job_part_requests r join public.work_orders w on w.id = r.work_order_id
              where r.purchase_order_line_id = $1`,
            [page.lines[0].id],
          ),
        );
        expect(page.lines[0].job_parts).toMatchObject([
          { work_order_id: w.waitingJobId, status: "ordered", quantity: 2 },
        ]);
        expect((await orderPage(tx, w.poId))!.lines.flatMap((l) => l.job_parts)).toEqual([]);
      });
    });

    it("carries every location and everyone who worked here, for names", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await orderPage(tx, w.poId))!;
        expect(page.locations).toEqual(
          await rowsAsJson(
            tx,
            `select id, name, kind, active, sort_order from public.locations
              order by active desc, sort_order, name`,
          ),
        );
        expect(page.staff.length).toBe(
          await scalar(tx, "select count(*)::int from public.staff_directory()"),
        );
      });
    });
  });
});
