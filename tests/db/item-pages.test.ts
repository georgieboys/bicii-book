/**
 * The product and unit pages in one read each (ADR-031): product_page,
 * unit_page and the three reads they share with other pages, record_labels,
 * record_photos and stock_movements.
 *
 * They are SECURITY INVOKER, so nothing in them decides access. What is
 * pinned here is that each part of a page equals what its own query gives
 * the same person, that a part someone may not see is not in the document
 * at all, and that nobody but active staff gets a page.
 *
 * The stock, orders, prints and photos are committed once to the file's own
 * clone; every test after that only reads, or is rolled back.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { getProductPage } from "@/lib/domain/product-page";
import { getUnitPage } from "@/lib/domain/unit-page";

import { LABEL_TEMPLATE, LOCATION, PRINTER_PROFILE, PRODUCT, UNIT } from "../fixtures/ids";
import { appClient } from "./app-client";
import {
  createConsignor,
  intakeQuantity,
  recordSale,
  restock,
  saleLines,
  staffWith,
} from "./consignment-fixtures";
import {
  attachmentPath,
  createAuthUser,
  customerClaims,
  putStorageObject,
} from "./customer-fixtures";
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
import {
  ADMIN,
  MANAGER,
  MECHANIC1,
  MECHANIC2,
  addPart,
  addPublicPhoto,
  addStock,
  makeProduct,
  makeUnit,
  newJob,
  readAsOwner,
  transfer,
} from "./inventory-fixtures";
import {
  createPrintJob,
  publishedFixtures,
  setJobStatus,
  setSiteUrl,
  type PublishedFixtures,
} from "./label-fixtures";
import { answerAll, orderParts, quoted } from "./indent-fixtures";
import { ANON } from "./payment-fixtures";
import { makeSupplier, openPO, receive } from "./purchasing-fixtures";
import { failsWith, ownerMode, voidLine } from "./workshop-fixtures";

type Json = Record<string, unknown>;
type Page = Record<string, never> & {
  product: Json & { id: string; short_id: string; selling_price: number | null };
  unit: Json & { id: string; short_id: string; product: Json; location: Json; bike: Json | null };
  staff: Json[];
  locations: Json[];
  levels: Json[];
  stock: Json;
  units: Json[];
  unit_photo_public: boolean;
  costs: Json | null;
  movements: Movement[];
  history: Json[];
  photos: { photos: Json[]; stray_objects: Json[] };
  labels: Labels;
  listing: Json | null;
  public_site_url: string | null;
  online: Json | null;
  online_location: string | null;
  purchasing: { suppliers: Json[]; on_order: Json | null; open_orders: Json[] } | null;
  consignments: Json[];
  reservations: Json[];
  categories: Json[];
  frame_grades: Json[];
  product_groups: Json[];
  cult_commons_rate: number | null;
  job: Json | null;
  consignment: Json | null;
  sale: Json | null;
};
type Movement = {
  id: number;
  movement_type: string;
  quantity_delta: number;
  unit_cost: number | null;
  reversal_of_id: number | null;
  reversed_by_id: number | null;
  product: Json;
  unit: Json | null;
  location: Json;
  job: Json | null;
  sale: Json | null;
  purchase_order: Json | null;
};
type Labels = {
  refusal: string | null;
  content: Json | null;
  recent: Json[];
  templates: Json[] | null;
  printers: Json[] | null;
  last_printed: Json | null;
};

type World = PublishedFixtures & {
  /** One permission each, a mechanic otherwise. */
  buyer: Claims;
  stockkeeper: Claims;
  receiver: Claims;
  receiverWithCosts: Claims;
  /** Not active staff. */
  left: Claims;
  customer: Claims;
  supplierId: string;
  otherSupplierId: string;
  poId: string;
  draftPoId: string;
  groupId: string;
  archivedGroupId: string;
  consignorId: string;
  consignedCountedId: string;
  consignedCountedItems: string[];
  jobId: string;
  jobNumber: string;
  heldUnitId: string;
  soldUnitId: string;
  saleId: string;
  prints: string[];
};

const productPage = (tx: Connection, id: string) =>
  scalar<Page | null>(tx, "select public.product_page($1)", [id]);
const unitPage = (tx: Connection, id: string) =>
  scalar<Page | null>(tx, "select public.unit_page($1)", [id]);
const labelsOf = (tx: Connection, kind: "product" | "unit" | "bike", id: string) =>
  scalar<Labels>(tx, "select public.record_labels($1, $2)", [kind, id]);
const ids = (rows: Json[]) => rows.map((r) => r.id);
/** Where the document holds a cost, a yield, a share or an amount owed. */
const costsIn = (page: unknown) => valuesAt(page, /cost|yield|commons|owed|payout/);

async function build(tx: Connection): Promise<World> {
  const buyer = await staffWith(tx, ["manage_purchasing"]);
  const stockkeeper = await staffWith(tx, ["manage_inventory"]);
  const receiver = await staffWith(tx, ["manage_consignments"]);
  const receiverWithCosts = await staffWith(tx, ["manage_consignments", "view_costs"]);
  const left = await staffWith(tx, []);
  await tx.query("update public.staff set active = false where id = $1", [left.staffId]);
  const customer = customerClaims(await createAuthUser(tx, `c-${randomUUID()}@example.com`));

  // Leaves tx acting as the admin, like everything below.
  const f = await publishedFixtures(tx);

  // The counted product: stock in two places, a part on a job and one taken off again.
  await addStock(tx, f.quantityProductId, 9, { unitCost: "20.00" });
  await addStock(tx, f.quantityProductId, -1, { reason: "Recount" });
  await transfer(tx, {
    productId: f.quantityProductId,
    from: LOCATION.shopFloor,
    to: LOCATION.workshopStore,
    quantity: 2,
  });
  const job = await newJob(tx);
  await addPart(tx, { workOrderId: job.id, productId: f.quantityProductId });
  const undone = await addPart(tx, { workOrderId: job.id, productId: f.quantityProductId });
  await voidLine(tx, undone.line_id, "Wrong pump");

  // Bought from two suppliers; one order on its way, one still a draft.
  await ownerMode(tx);
  const supplierId = await makeSupplier(tx, { name: "Zenith Parts" });
  const otherSupplierId = await makeSupplier(tx, { name: "Alpha Parts", archived: false });
  await tx.query(
    `insert into public.supplier_products
       (supplier_id, product_id, supplier_sku, lead_days, preferred, last_unit_cost, currency, last_received_at)
     values ($1, $3, 'Z-1', 7, true, 18.50, 'SGD', now()), ($2, $3, null, null, false, null, 'SGD', null)`,
    [supplierId, otherSupplierId, f.quantityProductId],
  );
  const po = await openPO(tx, { supplierId, productId: f.quantityProductId, quantity: 6 });
  const draft = await openPO(tx, {
    supplierId: otherSupplierId,
    productId: f.quantityProductId,
    submit: false,
  });

  // Groups: the product is in one; an archived one is never offered.
  await ownerMode(tx);
  const groupId = randomUUID();
  const archivedGroupId = randomUUID();
  await tx.query(
    `insert into public.product_groups (id, name, option_name, archived_at)
     values ($1, 'Track pumps', 'Size', null), ($2, 'Old pumps', 'Size', now())`,
    [groupId, archivedGroupId],
  );
  await tx.query(
    "update public.products set product_group_id = $2, option_value = 'Tall' where id = $1",
    [f.quantityProductId, groupId],
  );
  await tx.query(
    "update public.products set reorder_point = 50, category_id = (select id from public.categories where kind = 'product' and archived_at is null order by sort_order limit 1) where id = $1",
    [f.quantityProductId],
  );

  // Consigned stock counted by quantity: two consignments of one product.
  const consignorId = await createConsignor(tx, { displayName: "Farah Consigns" });
  await actAs(tx, ADMIN);
  const first = await intakeQuantity(tx, {
    consignorId,
    agreed: "11.00",
    asking: "31.00",
    quantity: 2,
    receivedAt: "2026-10-01T02:00:00Z",
  });
  const second = await intakeQuantity(tx, {
    consignorId,
    agreed: "12.00",
    asking: "33.00",
    quantity: 4,
    productId: first.product_id,
    receivedAt: "2026-10-05T02:00:00Z",
  });

  // More units of the unique product: one held on the job, one sold.
  const held = await makeUnit(tx, f.shopProductId, { price: "700.00", serial: "HELD-1" });
  await addPart(tx, {
    workOrderId: job.id,
    productId: f.shopProductId,
    unitId: held.unit_id,
    locationId: LOCATION.shopFloor,
  });
  const sold = await makeUnit(tx, f.shopProductId, { price: "650.00" });
  const sale = await recordSale(tx, { lines: [{ inventory_unit_id: sold.unit_id }] });

  // Prints of the counted product: the newest printed label is not the newest job.
  const prints: string[] = [];
  for (const [status, error] of [
    ["printed", null],
    ["printed", null],
    ["failed", "Out of paper"],
    ["queued", null],
  ] as const) {
    const print = await createPrintJob(tx, { kind: "product", entityId: f.quantityProductId });
    if (status !== "queued") await setJobStatus(tx, print.id, status, error);
    prints.push(print.id);
  }
  await ownerMode(tx);
  // One transaction has one now(): give the prints an order (they never change otherwise).
  await tx.query("set local session_replication_role = replica");
  for (const [i, id] of prints.entries()) {
    await tx.query(
      `update public.print_jobs set created_at = now() - interval '1 hour' + $2 * interval '1 minute',
              completed_at = completed_at - interval '1 hour' + $2 * interval '1 minute'
        where id = $1`,
      [id, i],
    );
  }
  await tx.query("set local session_replication_role = origin");
  await addPublicPhoto(tx, "product", f.quantityProductId, {
    visibility: "internal",
    caption: "Box",
  });

  return {
    ...f,
    buyer: buyer.claims,
    stockkeeper: stockkeeper.claims,
    receiver: receiver.claims,
    receiverWithCosts: receiverWithCosts.claims,
    left: left.claims,
    customer,
    supplierId,
    otherSupplierId,
    poId: po.poId,
    draftPoId: draft.poId,
    groupId,
    archivedGroupId,
    consignorId,
    consignedCountedId: first.product_id,
    consignedCountedItems: [first.item_id, second.item_id],
    jobId: job.id,
    jobNumber: job.job_number,
    heldUnitId: held.unit_id,
    soldUnitId: sold.unit_id,
    saleId: sale.sale_id,
    prints,
  };
}

describe.skipIf(!isolatedDatabase())("the product and unit pages in one read (ADR-031)", () => {
  let conn: Connection;
  let w: World;

  beforeAll(async () => {
    conn = await connect();
    w = await inTransaction(conn, build, { commit: true });
  });

  /** Everyone who may open the pages, by what they may see on them. */
  const staff = () =>
    ({
      admin: ADMIN,
      manager: MANAGER,
      "mechanic with view_costs": MECHANIC1,
      "mechanic without exceptions": MECHANIC2,
      "mechanic with manage_purchasing": w.buyer,
      "mechanic with manage_inventory": w.stockkeeper,
      "mechanic with manage_consignments": w.receiver,
      "mechanic with both": w.receiverWithCosts,
    }) satisfies Record<string, Claims>;
  const SEES_COSTS = ["admin", "manager", "mechanic with view_costs", "mechanic with both"];
  const each = async (
    fn: (tx: Connection, who: string) => Promise<void>,
    people: Record<string, Claims> = staff(),
  ) => {
    for (const [who, claims] of Object.entries(people)) {
      await asUser(conn, claims, (tx) => fn(tx, who));
    }
  };

  describe("who gets a page", () => {
    it("nobody without a session may call any of them", async () => {
      for (const call of [
        "public.product_page(gen_random_uuid())",
        "public.unit_page(gen_random_uuid())",
        "public.record_labels('product', gen_random_uuid())",
        "public.record_photos('product', gen_random_uuid())",
        "public.stock_movements()",
      ]) {
        await asAnon(conn, (tx) =>
          failsWith(tx, () => tx.query(`select ${call}`), { code: "42501" }),
        );
      }
    });

    it("someone who is not active staff finds no product, unit, movement or photo", async () => {
      await each(
        async (tx, who) => {
          expect(await productPage(tx, w.quantityProductId), who).toBeNull();
          expect(await unitPage(tx, w.shopUnitId), who).toBeNull();
          expect(await scalar(tx, "select public.stock_movements()"), who).toEqual([]);
          expect(
            await scalar(tx, "select public.record_photos('product', $1)", [w.quantityProductId]),
            who,
          ).toEqual({ photos: [], stray_objects: [] });
        },
        { "former staff": w.left, customer: w.customer },
      );
    });

    it("an id that is nothing, or something else, has no page", async () => {
      await asUser(conn, ADMIN, async (tx) => {
        expect(await productPage(tx, randomUUID())).toBeNull();
        expect(await unitPage(tx, randomUUID())).toBeNull();
        expect(await productPage(tx, w.shopUnitId)).toBeNull();
        expect(await unitPage(tx, w.shopProductId)).toBeNull();
      });
    });
  });

  describe("product_page", () => {
    it("holds the product, its stock and its people as their own queries give them", async () => {
      await each(async (tx, who) => {
        for (const id of [w.quantityProductId, w.shopProductId, w.consignedCountedId]) {
          const page = (await productPage(tx, id))!;
          const [row] = await rowsAsJson(
            tx,
            `select p.id, p.short_id, p.sku, p.name, p.description, p.brand, p.tracking_type,
                    p.ownership_type, p.publication_status, p.public_slug, p.default_sale_price,
                    p.frame_grade, p.currency, p.reorder_point, p.active, p.archived_at, p.created_at,
                    p.updated_at, p.shopify_product_id, p.shopify_variant_id, p.option_value,
                    s.selling_price,
                    (select jsonb_build_object('id', c.id, 'name', c.name)
                       from public.categories c where c.id = p.category_id) as category,
                    (select jsonb_build_object('id', g.id, 'short_id', g.short_id, 'name', g.name,
                                               'option_name', g.option_name)
                       from public.product_groups g where g.id = p.product_group_id) as product_group
               from public.products p
               join public.selling_prices s on s.product_id = p.id and s.inventory_unit_id is null
              where p.id = $1`,
            [id],
          );
          expect(page.product, who).toEqual(row);
          if (id === w.quantityProductId) {
            expect([row.category, row.product_group, row.option_value], who).not.toContain(null);
          }
          expect(page.levels, who).toEqual(
            expect.arrayContaining(
              await rowsAsJson(
                tx,
                "select location_id, on_hand from reporting.stock_levels where product_id = $1",
                [id],
              ),
            ),
          );
          const [stock] = await rowsAsJson(
            tx,
            `select on_hand, available_units, held_units, negative_locations, below_reorder
               from reporting.product_stock where product_id = $1`,
            [id],
          );
          expect(page.stock, who).toEqual(stock);
          expect(page.staff.length, who).toBe(
            await scalar(tx, "select count(*)::int from public.staff_directory()"),
          );
          expect(page.locations, who).toEqual(
            await rowsAsJson(
              tx,
              `select id, name, kind, active, sort_order from public.locations
                order by active desc, sort_order, name`,
            ),
          );
        }
      });
    });

    it("counts what is where", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await productPage(tx, w.quantityProductId))!;
        // 9 in, 1 lost in the recount, 1 on the job.
        expect(page.stock).toMatchObject({
          on_hand: 7,
          negative_locations: 0,
          below_reorder: true,
        });
        expect(
          Object.fromEntries(page.levels.map((l) => [l.location_id, l.on_hand])),
        ).toMatchObject({ [LOCATION.shopFloor]: 5, [LOCATION.workshopStore]: 2 });
        expect(page.units).toEqual([]);
      });
    });

    it("lists a unique product's units, oldest first, each at its own price", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await productPage(tx, w.shopProductId))!;
        expect(ids(page.units).sort()).toEqual([w.shopUnitId, w.heldUnitId, w.soldUnitId].sort());
        expect(
          Object.fromEntries(page.units.map((u) => [u.id, [u.status, u.selling_price]])),
        ).toEqual({
          [w.shopUnitId]: ["available", 850],
          [w.heldUnitId]: ["held_for_customer", 700],
          [w.soldUnitId]: ["sold", 650],
        });
      });
    });

    it("says whether a unit, or the bike a unit is, has a public photo (D26)", async () => {
      await inTransaction(conn, async (tx) => {
        const seen = async () => (await productPage(tx, w.shopProductId))!.unit_photo_public;
        await actAs(tx, MECHANIC2);
        expect(await seen()).toBe(false);
        await ownerMode(tx);
        await addPublicPhoto(tx, "inventory_unit", w.shopUnitId, { visibility: "internal" });
        await actAs(tx, MECHANIC2);
        expect(await seen()).toBe(false);
        await ownerMode(tx);
        await addPublicPhoto(tx, "bike", w.shopBikeId);
        await actAs(tx, MECHANIC2);
        expect(await seen()).toBe(true);
      });
    });

    it("gives costs, suppliers' costs and movements' costs to view_costs holders only (D30, D60)", async () => {
      await each(async (tx, who) => {
        const page = (await productPage(tx, w.quantityProductId))!;
        const suppliers = page.purchasing!.suppliers;
        if (SEES_COSTS.includes(who)) {
          const [costs] = await rowsAsJson(
            tx,
            `select default_direct_cost as cost, effective_cost, expected_yield, expected_cult_commons
               from public.product_costs where product_id = $1`,
            [w.quantityProductId],
          );
          expect(costs.cost, who).toBe(20);
          expect(page.costs, who).toEqual(costs);
          expect(suppliers.find((s) => s.supplier_id === w.supplierId)!.costs, who).toMatchObject({
            last_unit_cost: 18.5,
            currency: "SGD",
          });
          expect(
            page.movements.some((m) => m.unit_cost !== null),
            who,
          ).toBe(true);
        } else {
          // A buyer sees purchase costs on purchasing screens; this is not one.
          expect(page.costs, who).toBeNull();
          expect(
            suppliers.map((s) => s.costs),
            who,
          ).toEqual(suppliers.map(() => null));
          expect(
            page.movements.map((m) => m.unit_cost),
            who,
          ).toEqual(page.movements.map(() => null));
        }
      });
    });

    it("holds no cost anywhere in the document without view_costs", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        for (const id of [w.quantityProductId, w.shopProductId, w.consignedProductId]) {
          expect(costsIn(await productPage(tx, id)), id).toEqual([]);
        }
        expect(costsIn(await unitPage(tx, w.shopUnitId))).toEqual([]);
      });
      // The same look finds them for someone who may see them.
      await asUser(conn, MECHANIC1, async (tx) => {
        const found = costsIn(await productPage(tx, w.quantityProductId));
        expect(found).toEqual(expect.arrayContaining(["costs.cost", "movements.unit_cost"]));
      });
    });

    it("shows who sells it, what is on order and the open orders (D62)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const { purchasing } = (await productPage(tx, w.quantityProductId))!;
        const bySupplier = (a: Json, b: Json) => (a.supplier_id! < b.supplier_id! ? -1 : 1);
        expect([...purchasing!.suppliers].sort(bySupplier)).toEqual(
          [
            {
              supplier_id: w.supplierId,
              name: "Zenith Parts",
              supplier_sku: "Z-1",
              lead_days: 7,
              preferred: true,
              archived_at: null,
              costs: null,
            },
            {
              supplier_id: w.otherSupplierId,
              name: "Alpha Parts",
              supplier_sku: null,
              lead_days: null,
              preferred: false,
              archived_at: null,
              costs: null,
            },
          ].sort(bySupplier),
        );
        const [onOrder] = await rowsAsJson(
          tx,
          `select quantity_on_order as quantity, next_expected_at
             from reporting.product_on_order where product_id = $1`,
          [w.quantityProductId],
        );
        expect(purchasing!.on_order).toEqual(onOrder);
        expect(onOrder.quantity).toBe(6);
        expect(Object.fromEntries(purchasing!.open_orders.map((o) => [o.id, o.status]))).toEqual({
          [w.poId]: "submitted",
          [w.draftPoId]: "draft",
        });
        const openOrders = await rowsAsJson(
          tx,
          `select po.id, po.po_number, po.status, s.name as supplier_name, pp.quantity_outstanding,
                  pp.expected_at, pp.is_overdue
             from reporting.purchase_order_progress pp
             join public.purchase_orders po on po.id = pp.purchase_order_id
             join public.suppliers s on s.id = po.supplier_id
            where pp.product_id = $1 order by po.id`,
          [w.quantityProductId],
        );
        const byId = (a: Json, b: Json) => (a.id! < b.id! ? -1 : 1);
        expect([...purchasing!.open_orders].sort(byId)).toEqual(openOrders);
        // Not for a product that is never bought on an order.
        expect((await productPage(tx, w.shopProductId))!.purchasing).toBeNull();
        expect((await productPage(tx, w.consignedCountedId))!.purchasing).toBeNull();
      });
    });

    it("lists a consigned product's consignments, newest intake first", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const page = (await productPage(tx, w.consignedCountedId))!;
        expect(ids(page.consignments)).toEqual([...w.consignedCountedItems].reverse());
        expect(page.consignments).toEqual(
          await rowsAsJson(
            tx,
            `select i.id, i.short_id, i.status, i.received_at, c.display_name as consignor_name
               from public.consignment_items i join public.consignors c on c.id = i.consignor_id
              where i.product_id = $1 order by i.received_at desc`,
            [w.consignedCountedId],
          ),
        );
        // D45: the consignment that sells next sets the price.
        expect(page.product.selling_price).toBe(31);
        expect((await productPage(tx, w.quantityProductId))!.consignments).toEqual([]);
      });
    });

    it("has every key the app reads from it (app-client.ts)", async () => {
      await each(async (tx, who) => {
        for (const id of [w.shopProductId, w.consignedProductId, w.consignedCountedId]) {
          const { product } = (await getProductPage(appClient(tx), id))!;
          expect(product.id, who).toBe(id);
          expect(product.movements.length, who).toBeGreaterThan(0);
        }
        // The product with the most on it has something in every part.
        const page = (await getProductPage(appClient(tx), w.quantityProductId))!;
        expect(page.product.photos.length, who).toBeGreaterThan(0);
        expect(page.product.history.length, who).toBeGreaterThan(0);
        expect(page.product.publicPreview, who).not.toBeNull();
        expect(page.purchasing!.suppliers.length, who).toBe(2);
        expect(page.purchasing!.openOrders.length, who).toBe(2);
        expect(page.labels.recentJobs.length, who).toBe(3);
        expect(page.grouping.membership, who).not.toBeNull();
        const consigned = (await getProductPage(appClient(tx), w.consignedCountedId))!;
        expect(consigned.consignments.length, who).toBe(2);
      });
    });

    it("names the jobs that arrived stock waits for (D146)", async () => {
      await inTransaction(conn, async (tx) => {
        const q = await quoted(tx);
        await actAs(tx, ANON);
        await answerAll(tx, q.token);
        await actAs(tx, ADMIN);
        const poId = await orderParts(tx, [q.partId], q.supplierId);
        await tx.query("select public.submit_purchase_order($1)", [poId]);
        const lineId = await scalar<string>(
          tx,
          "select id from public.purchase_order_lines where purchase_order_id = $1",
          [poId],
        );
        expect((await productPage(tx, q.productId))!.reservations).toEqual([]);
        await receive(tx, {
          poId,
          lines: [{ lineId, quantity: 2, locationId: LOCATION.shopFloor }],
        });
        await actAs(tx, MECHANIC2);
        expect((await productPage(tx, q.productId))!.reservations).toEqual([
          { work_order_id: q.job.id, job_number: q.job.job_number, quantity: 2 },
        ]);
        expect((await getProductPage(appClient(tx), q.productId))!.reserved).toHaveLength(1);
      });
    });

    it("carries what a sheet offers only to staff who have that sheet", async () => {
      const inventory = ["admin", "manager", "mechanic with manage_inventory"];
      const receiving = [...inventory, "mechanic with manage_consignments", "mechanic with both"];
      await each(async (tx, who) => {
        const shop = (await productPage(tx, w.quantityProductId))!;
        const consigned = (await productPage(tx, w.consignedCountedId))!;
        expect(shop.categories.length > 0, who).toBe(inventory.includes(who));
        expect(consigned.categories.length > 0, who).toBe(receiving.includes(who));
        expect(shop.frame_grades.length > 0, who).toBe(inventory.includes(who));
        expect(ids(shop.product_groups).includes(w.groupId), who).toBe(inventory.includes(who));
        expect(ids(shop.product_groups), who).not.toContain(w.archivedGroupId);
        // The rate shows a yield before it is agreed: for who receives and sees costs.
        expect(shop.cult_commons_rate, who).toBeNull();
        expect(consigned.cult_commons_rate, who).toBe(
          ["admin", "manager", "mechanic with both"].includes(who) ? 0.3 : null,
        );
      });
    });

    it("gives 21 movements, one more than the page shows, and the newest history", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        for (let i = 0; i < 22; i++) await addStock(tx, w.quantityProductId, 1);
        const page = (await productPage(tx, w.quantityProductId))!;
        expect(page.movements).toHaveLength(21);
        expect(page.movements).toEqual(
          (
            await scalar<Movement[]>(tx, "select public.stock_movements($1, max_rows => 500)", [
              w.quantityProductId,
            ])
          ).slice(0, 21),
        );
        expect(page.history).toEqual(
          await rowsAsJson(
            tx,
            `select id, event_type, payload, reason, actor_staff_id, created_at
               from public.product_events where product_id = $1
              order by created_at desc, id desc limit 100`,
            [w.quantityProductId],
          ),
        );
      });
    });

    it("shows its online state and the location orders come from (D84)", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        await tx.query(
          `insert into public.shopify_product_sync
             (product_id, publish_online, sync_status, last_error, last_pushed_at, last_pushed_quantity)
           values ($1, true, 'error', 'Shopify said no', '2026-10-03T04:05:06Z', 7)
           on conflict (product_id) do update
             set publish_online = true, sync_status = 'error', last_error = excluded.last_error,
                 last_pushed_at = excluded.last_pushed_at,
                 last_pushed_quantity = excluded.last_pushed_quantity`,
          [w.quantityProductId],
        );
        await actAs(tx, MECHANIC2);
        const page = (await productPage(tx, w.quantityProductId))!;
        const [online] = await rowsAsJson(
          tx,
          `select publish_online, sync_status, shopify_origin, last_pushed_at, last_pushed_quantity,
                  last_error
             from public.shopify_product_sync where product_id = $1`,
          [w.quantityProductId],
        );
        expect(online).toMatchObject({ sync_status: "error", last_pushed_quantity: 7 });
        expect(page.online).toEqual(online);
        expect(page.online_location).toBe(
          await scalar(
            tx,
            `select l.name from public.shopify_settings s
               join public.locations l on l.id = s.online_location_id where s.id = 1`,
          ),
        );
      });
    });
  });

  describe("the public listing", () => {
    it("is exactly the product's row of reporting.public_items, or nothing", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        // Every publication status, live and archived, among the seeded products too
        // (past the rule that a new product starts unpublished, so past its short ID too).
        await tx.query("set local session_replication_role = replica");
        await tx.query(
          `insert into public.products
             (short_id, name, tracking_type, publication_status, public_slug, archived_at)
           select private.next_short_id('P'), 'Listing ' || s || a, 'quantity', s,
                  case when s in ('public', 'sold') then 'listing-' || s || a end,
                  case when a = 1 then now() end
             from unnest(enum_range(null::public.publication_status)) s, generate_series(0, 1) a`,
        );
        await tx.query("set local session_replication_role = origin");
        await actAs(tx, MECHANIC2);
        const { rows } = await tx.query<{ short_id: string; page: Json | null; view: Json | null }>(
          `select p.short_id, public.product_page(p.id) -> 'listing' as page,
                  (select jsonb_build_object('short_id', i.short_id, 'slug', i.slug, 'name', i.name,
                            'sale_price', i.sale_price, 'currency', i.currency,
                            'availability', i.availability, 'condition', i.condition,
                            'photo_count', jsonb_array_length(i.photos))
                     from reporting.public_items i
                    where i.kind = 'product' and i.short_id = p.short_id) as view
             from public.products p`,
        );
        for (const r of rows) expect(r.page, r.short_id).toEqual(r.view);
        expect(rows.filter((r) => r.view).length).toBeGreaterThanOrEqual(4);
        expect(rows.filter((r) => !r.view).length).toBeGreaterThanOrEqual(4);
      });
    });

    it("is exactly the unit's row, or nothing", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const { rows } = await tx.query<{ short_id: string; page: Json | null; view: Json | null }>(
          `select u.short_id, public.unit_page(u.id) -> 'listing' as page,
                  (select jsonb_build_object('short_id', i.short_id, 'slug', i.slug, 'name', i.name,
                            'sale_price', i.sale_price, 'currency', i.currency,
                            'availability', i.availability, 'condition', i.condition,
                            'photo_count', jsonb_array_length(i.photos))
                     from reporting.public_items i
                    where i.kind = 'unit' and i.short_id = u.short_id) as view
             from public.inventory_units u`,
        );
        for (const r of rows) expect(r.page, r.short_id).toEqual(r.view);
        expect(rows.filter((r) => r.view).map((r) => r.view!.availability)).toEqual(
          expect.arrayContaining(["available", "sold", "unavailable"]),
        );
        expect(rows.some((r) => !r.view)).toBe(true);
      });
    });
  });

  describe("unit_page", () => {
    it("holds the unit, its product, its place and the bike it is", async () => {
      await each(async (tx, who) => {
        const page = (await unitPage(tx, w.shopUnitId))!;
        const [row] = await rowsAsJson(
          tx,
          `select u.id, u.short_id, u.status, u.ownership_type, u.serial_number, u.condition,
                  u.internal_notes, u.sale_price, u.sold_at, u.archived_at, u.created_at, u.updated_at,
                  jsonb_build_object(
                    'id', p.id, 'short_id', p.short_id, 'name', p.name, 'sku', p.sku,
                    'currency', p.currency, 'archived_at', p.archived_at,
                    'publication_status', p.publication_status) as product,
                  jsonb_build_object('id', l.id, 'name', l.name, 'active', l.active) as location,
                  jsonb_build_object(
                    'id', b.id, 'short_id', b.short_id, 'brand', b.brand, 'model', b.model,
                    'variant', b.variant) as bike
             from public.inventory_units u
             join public.products p on p.id = u.product_id
             join public.locations l on l.id = u.location_id
             join public.bikes b on b.id = u.bike_id
            where u.id = $1`,
          [w.shopUnitId],
        );
        expect(page.unit, who).toEqual({ ...row, selling_price: 850 });
        expect(page.unit.product.id, who).toBe(w.shopProductId);
        expect([page.job, page.consignment, page.sale], who).toEqual([null, null, null]);
      });
    });

    it("has every key the app reads from it (app-client.ts)", async () => {
      await each(async (tx, who) => {
        const pages = [];
        for (const id of [w.shopUnitId, w.heldUnitId, w.soldUnitId, w.consignedUnitId]) {
          const page = (await getUnitPage(appClient(tx), id))!;
          expect(page.unit.id, who).toBe(id);
          expect(page.unit.movements.length, who).toBeGreaterThan(0);
          pages.push(page);
        }
        const [shop, held, sold, consigned] = pages;
        expect([shop.unit.bike, shop.unit.publicPreview], who).not.toContain(null);
        expect([held.unit.job, sold.sale, consigned.consignment], who).not.toContain(null);
      });
    });

    it("names the job a unit is on and the sale that sold it (D25)", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const held = (await unitPage(tx, w.heldUnitId))!;
        expect(held.job).toEqual({
          id: w.jobId,
          job_number: w.jobNumber,
          status: await scalar(tx, "select status from public.work_orders where id = $1", [
            w.jobId,
          ]),
        });
        expect(held.sale).toBeNull();
        const sold = (await unitPage(tx, w.soldUnitId))!;
        const [sale] = await rowsAsJson(
          tx,
          `select s.id as sale_id, s.sale_number, l.id as line_id
             from public.sales s join public.sale_lines l on l.sale_id = s.id where s.id = $1`,
          [w.saleId],
        );
        expect(sold.sale).toEqual(sale);
        expect(sold.job).toBeNull();
      });
    });

    it("gives costs to view_costs holders only", async () => {
      await each(async (tx, who) => {
        const page = (await unitPage(tx, w.shopUnitId))!;
        const [costs] = await rowsAsJson(
          tx,
          `select direct_cost as cost, effective_cost, expected_yield, expected_cult_commons
             from public.inventory_unit_costs where unit_id = $1`,
          [w.shopUnitId],
        );
        expect(page.costs, who).toEqual(SEES_COSTS.includes(who) ? costs : null);
        if (SEES_COSTS.includes(who)) expect(page.costs!.cost, who).toBe(400);
      });
    });

    it("shows what a consigned unit owes only to staff who may see consignment money (D48)", async () => {
      const money = [...SEES_COSTS, "mechanic with manage_consignments"];
      await each(async (tx, who) => {
        const { consignment } = (await unitPage(tx, w.consignedUnitId))!;
        expect(consignment, who).toMatchObject({
          item_id: w.consignedItemId,
          consignor_name: w.consignorName,
        });
        expect(consignment!.agreed_amount_owed, who).toBe(money.includes(who) ? 2400 : null);
      });
    });

    it("gives its movements and history, newest first", async () => {
      await asUser(conn, MECHANIC1, async (tx) => {
        const page = (await unitPage(tx, w.heldUnitId))!;
        expect(page.movements).toEqual(
          await scalar(tx, "select public.stock_movements(unit_id => $1)", [w.heldUnitId]),
        );
        expect(page.movements.length).toBeGreaterThan(0);
        expect(page.history).toEqual(
          await rowsAsJson(
            tx,
            `select id, event_type, payload, reason, actor_staff_id, created_at
               from public.inventory_unit_events where unit_id = $1
              order by created_at desc, id desc`,
            [w.heldUnitId],
          ),
        );
      });
    });
  });

  describe("record_labels", () => {
    it("carries the label, its choices and its last three prints", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const labels = await labelsOf(tx, "product", w.quantityProductId);
        expect(labels.refusal).toBeNull();
        expect(labels.content).toEqual(
          await scalar(tx, "select public.label_preview('product', $1)", [w.quantityProductId]),
        );
        expect(ids(labels.recent)).toEqual([w.prints[3], w.prints[2], w.prints[1]]);
        expect(labels.templates![0]).toMatchObject({
          id: LABEL_TEMPLATE.product,
          is_default: true,
        });
        expect(labels.templates!.every((t) => t.kind === "product" && t.active)).toBe(true);
        expect(labels.printers![0]).toMatchObject({
          id: PRINTER_PROFILE.browser,
          is_default: true,
        });
        // D58: the newest label that was printed, not the newest job.
        expect(labels.last_printed).toEqual(
          await scalar(tx, "select content from public.print_jobs where id = $1", [w.prints[1]]),
        );
        expect((await productPage(tx, w.quantityProductId))!.labels).toEqual(labels);
        expect((await unitPage(tx, w.shopUnitId))!.labels).toEqual(
          await labelsOf(tx, "unit", w.shopUnitId),
        );
      });
    });

    it("keeps a unit's prints and a bike's apart from the product's, newest first", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, MECHANIC2);
        for (const [kind, id, column] of [
          ["unit", w.shopUnitId, "inventory_unit_id"],
          ["bike", w.shopBikeId, "bike_id"],
        ] as const) {
          const print = await createPrintJob(tx, { kind, entityId: id, quantity: 2 });
          const { recent } = await labelsOf(tx, kind, id);
          expect(ids(recent), kind).toEqual([print.id]);
          expect(recent, kind).toEqual(
            await rowsAsJson(
              tx,
              `select id, label_kind, product_id, inventory_unit_id, bike_id, short_id, content,
                      quantity, profile_snapshot, adapter, status, error, requested_by, created_at
                 from public.print_jobs where ${column} = $1`,
              [id],
            ),
          );
        }
        expect((await unitPage(tx, w.shopUnitId))!.labels.recent).toHaveLength(1);
      });
    });

    it("gives the reason instead of failing the page", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, MECHANIC2);
        const refusal = async (kind: "product" | "unit" | "bike", id: string) => {
          const labels = await labelsOf(tx, kind, id);
          expect([labels.content, labels.templates, labels.printers]).toEqual([null, null, null]);
          return labels.refusal;
        };
        // D57: a unique product's labels are its units'.
        expect(await refusal("product", w.shopProductId)).toBe("label_unique_product_needs_unit");
        expect(await refusal("bike", randomUUID())).toBe("label_entity_not_found");
        expect(await refusal("product", PRODUCT.chainX10Archived)).toBe("label_entity_archived");
        await setSiteUrl(tx, null);
        const unset = await refusal("unit", w.shopUnitId);
        expect(unset).toBe(
          await tx
            .query("savepoint s")
            .then(() => tx.query("select public.label_preview('unit', $1)", [w.shopUnitId]))
            .then(
              () => "no refusal",
              async (e: Error) => {
                await tx.query("rollback to savepoint s");
                return e.message;
              },
            ),
        );
        // The page itself still opens, with its earlier prints.
        const page = (await productPage(tx, w.quantityProductId))!;
        expect(page.labels.refusal).toBe(unset);
        expect(page.labels.recent).toHaveLength(3);
        expect(page.public_site_url).toBeNull();
      });
    });
  });

  describe("record_photos", () => {
    it("lists a record's photos, oldest first, as their own query does", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const read = await scalar<Page["photos"]>(
          tx,
          "select public.record_photos('product', $1)",
          [w.quantityProductId],
        );
        expect(read.photos).toHaveLength(2);
        const expected = await rowsAsJson(
          tx,
          `select id, entity_type, entity_id, storage_bucket, storage_path, visibility, caption,
                  media_type, width, height, byte_size, created_at
             from public.attachments where entity_type = 'product' and entity_id = $1
            order by created_at, id`,
          [w.quantityProductId],
        );
        expect(read.photos).toEqual(expected);
        expect((await productPage(tx, w.quantityProductId))!.photos).toEqual(read);
      });
    });

    it("names the files a failed upload left, which only this record's folder can hold", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        const stray = attachmentPath("product", w.quantityProductId, randomUUID());
        const other = attachmentPath("product", w.draftProductId, randomUUID());
        for (const name of [stray, other]) await putStorageObject(tx, "media-internal", name);
        await tx.query("update storage.objects set created_at = now() - interval '2 days'");
        await actAs(tx, MECHANIC2);
        const { stray_objects } = (await productPage(tx, w.quantityProductId))!.photos;
        expect(stray_objects).toEqual([{ bucket: "media-internal", path: stray }]);
      });
    });

    it("still gives the photos when the leftovers cannot be read", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        await tx.query(
          `create or replace function public.attachment_stray_objects(
             entity_type public.attachment_entity, entity_id uuid)
           returns table (bucket text, path text) language plpgsql stable
           as $$ begin raise exception 'storage is away'; end $$`,
        );
        await actAs(tx, MECHANIC2);
        const { photos } = (await productPage(tx, w.quantityProductId))!;
        expect(photos.photos).toHaveLength(2);
        expect(photos.stray_objects).toEqual([]);
      });
    });
  });

  describe("stock_movements", () => {
    const read = (tx: Connection, args: string, params: unknown[] = []) =>
      scalar<Movement[]>(tx, `select public.stock_movements(${args})`, params);

    it("gives every movement newest first with what it names", async () => {
      await asUser(conn, MECHANIC1, async (tx) => {
        const rows = await read(tx, "max_rows => 500");
        expect(rows.map((m) => m.id)).toEqual(
          (
            await rowsAsJson<{ id: number }>(
              tx,
              "select id from public.inventory_movements order by id desc limit 500",
            )
          ).map((r) => r.id),
        );
        const mine = rows.filter((m) => m.product.id === w.quantityProductId);
        // In, recount, two transfer legs, two parts on the job and one taken off.
        expect(mine.map((m) => m.quantity_delta).sort()).toEqual([9, -1, 2, -2, -1, -1, 1].sort());
        expect(mine.filter((m) => m.job).every((m) => m.job!.job_number === w.jobNumber)).toBe(
          true,
        );
        const unit = rows.find((m) => m.unit?.id === w.heldUnitId)!;
        expect(unit.product).toMatchObject({ id: w.shopProductId });
      });
    });

    it("names the sale of what was sold and brought back, and the order of a delivery", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        const [line] = await saleLines(tx, w.saleId);
        await restock(tx, { unitId: w.soldUnitId, saleLineId: line.id });
        const order = await openPO(tx, {
          supplierId: w.supplierId,
          productId: w.quantityProductId,
          quantity: 3,
        });
        await receive(tx, { poId: order.poId, lines: [{ lineId: order.lineId, quantity: 2 }] });

        // Both pages are open to all staff, with no permission of their own.
        await actAs(tx, MECHANIC2);
        const sale = {
          id: w.saleId,
          sale_number: await scalar(tx, "select sale_number from public.sales where id = $1", [
            w.saleId,
          ]),
        };
        const unit = await read(tx, "unit_id => $1", [w.soldUnitId]);
        expect(unit.map((m) => [m.movement_type, m.sale, m.purchase_order, m.job])).toEqual([
          ["return", sale, null, null],
          ["retail_sale", sale, null, null],
          ["stock_adjustment", null, null, null],
        ]);
        const counted = await read(tx, "$1", [w.quantityProductId]);
        expect(counted.filter((m) => m.sale)).toEqual([]);
        expect(
          counted.filter((m) => m.purchase_order).map((m) => [m.movement_type, m.purchase_order]),
        ).toEqual([["purchase_received", { id: order.poId, po_number: order.poNumber }]]);
        expect(costsIn([unit, counted])).toEqual([]);
      });
    });

    it("links a reversal and what it reversed both ways", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const rows = await read(tx, "$1", [w.quantityProductId]);
        const reversal = rows.find((m) => m.movement_type === "reversal")!;
        const original = rows.find((m) => m.id === reversal.reversal_of_id)!;
        expect(original.reversed_by_id).toBe(reversal.id);
        expect(reversal.reversed_by_id).toBeNull();
      });
    });

    it("narrows to a product, unit, place and kinds, and continues below an id", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const all = await read(tx, "max_rows => 500");
        const same = async (args: string, params: unknown[], keep: (m: Movement) => boolean) => {
          const wanted = all.filter(keep);
          expect(wanted.length).toBeGreaterThan(0);
          expect(await read(tx, `${args}, max_rows => 500`, params)).toEqual(wanted);
        };
        await same(
          "product_id => $1",
          [w.quantityProductId],
          (m) => m.product.id === w.quantityProductId,
        );
        await same("unit_id => $1", [w.heldUnitId], (m) => m.unit?.id === w.heldUnitId);
        await same(
          "location_id => $1",
          [LOCATION.workshopStore],
          (m) => m.location.id === LOCATION.workshopStore,
        );
        await same("types => array['transfer','reversal']::public.movement_type[]", [], (m) =>
          ["transfer", "reversal"].includes(m.movement_type),
        );
        await same("before_id => $1", [all[3].id], (m) => m.id < all[3].id);
      });
    });

    it("gives 50 unless asked otherwise, at least 1 and at most 500", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        await tx.query(
          `insert into public.inventory_movements
             (product_id, location_id, movement_type, quantity_delta, reason, created_by, unit_cost_snapshot, currency)
           select $1, $2, 'stock_adjustment', 1, 'Count ' || g, (select id from public.staff limit 1), 1, 'SGD'
             from generate_series(1, 510) g`,
          [w.draftProductId, LOCATION.shopFloor],
        );
        await actAs(tx, MECHANIC2);
        expect(await read(tx, "")).toHaveLength(50);
        expect(await read(tx, "max_rows => null")).toHaveLength(50);
        expect(await read(tx, "max_rows => 0")).toHaveLength(1);
        expect(await read(tx, "max_rows => 100000")).toHaveLength(500);
      });
    });

    it("gives a unit cost to view_costs holders only", async () => {
      await each(async (tx, who) => {
        const costs = (await read(tx, "$1", [w.quantityProductId])).map((m) => m.unit_cost);
        expect(
          costs.some((c) => c !== null),
          who,
        ).toBe(SEES_COSTS.includes(who));
      });
    });
  });

  describe("the selling price they show", () => {
    it("is the seller's rule for every product and unit (D45)", async () => {
      await inTransaction(conn, async (tx) => {
        await ownerMode(tx);
        const { rows } = await tx.query<{
          id: string;
          unit: string | null;
          now: string;
          rule: string;
        }>(
          `select p.id, null as unit, private.selling_price(p.id, null)::text as now,
                  coalesce(case when p.ownership_type = 'consignment' then (
                      select i.asking_price from public.consignment_items i
                        join reporting.consignment_item_position pos on pos.consignment_item_id = i.id
                       where i.product_id = p.id and i.status = 'active' and pos.remaining_qty > 0
                       order by i.received_at, i.short_id limit 1) end, p.default_sale_price)::text as rule
             from public.products p
           union all
           select u.product_id, u.id::text, private.selling_price(u.product_id, u.id)::text,
                  coalesce(i.asking_price, u.sale_price, p.default_sale_price)::text
             from public.inventory_units u join public.products p on p.id = u.product_id
             left join public.consignment_items i on i.id = u.consignment_item_id`,
        );
        for (const r of rows) expect(r.now, r.unit ?? r.id).toBe(r.rule);
        expect(rows.some((r) => r.unit === UNIT.colnago)).toBe(true);
        // A unit of another product has no price there.
        expect(
          await scalar(tx, "select private.selling_price($1, $2)", [
            w.quantityProductId,
            w.shopUnitId,
          ]),
        ).toBeNull();
      });
    });

    it("moves to the next consignment when the first is sold out", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        await recordSale(tx, { lines: [{ product_id: w.consignedCountedId, quantity: 2 }] });
        expect((await productPage(tx, w.consignedCountedId))!.product.selling_price).toBe(33);
        await recordSale(tx, { lines: [{ product_id: w.consignedCountedId, quantity: 4 }] });
        const left = await readAsOwner(tx, () =>
          scalar<number | null>(
            tx,
            "select default_sale_price::float8 from public.products where id = $1",
            [w.consignedCountedId],
          ),
        );
        expect((await productPage(tx, w.consignedCountedId))!.product.selling_price).toBe(left);
      });
    });
  });
});

describe.skipIf(!isolatedDatabase())("a product nothing has happened to", () => {
  it("has a page with nothing in it", async () => {
    const conn = await connect();
    await inTransaction(conn, async (tx) => {
      const id = await makeProduct(tx, { price: null, cost: null, publication: "draft" });
      await actAs(tx, ADMIN);
      expect(await productPage(tx, id)).toMatchObject({
        product: { id, selling_price: null, category: null, product_group: null },
        levels: [],
        units: [],
        movements: [],
        listing: null,
        online: null,
        purchasing: { suppliers: [], open_orders: [] },
        consignments: [],
        reservations: [],
        photos: { photos: [], stray_objects: [] },
        labels: { refusal: null, recent: [], last_printed: null },
      });
    });
  });
});
