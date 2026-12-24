/**
 * The type-ahead searches for stock, each in one read (ADR-031):
 * public.part_options (Add part on a job), public.product_options (ordering)
 * and the unit_cost of public.saleable_stock (the sale sheet; its rows are
 * tests/db/consignment-reporting.test.ts and counter-receive-on-use.test.ts).
 *
 * What they promise is checked against what happens: the price and cost an
 * option shows are the ones the line or the sale then records, and the
 * consignment it names is the one the part is drawn from (D44, D45).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { LOCATION } from "../fixtures/ids";
import {
  addCharge,
  createConsignor,
  intakeQuantity,
  intakeUnique,
  recordSale,
  saleLines,
  staffWith,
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
  type Claims,
  type Connection,
} from "./harness";
import {
  ADMIN,
  MANAGER,
  MECHANIC1,
  MECHANIC2,
  addPart,
  addStock,
  makeLocation,
  makeProduct,
  makeUnit,
  newJob,
  transfer,
} from "./inventory-fixtures";
import { openPO } from "./purchasing-fixtures";
import { failsWith, ownerMode } from "./workshop-fixtures";

type Option = {
  kind: "product" | "unit";
  product_id: string;
  inventory_unit_id: string | null;
  short_id: string;
  title: string;
  unit_price: number | null;
  on_hand: number;
  locations: { id: string; name: string; on_hand: number }[];
  default_location_id: string;
  ownership_type: string;
  consignment_item_id: string | null;
  consignment_short_id: string | null;
  consignor_name: string | null;
  unit_cost: number | null;
};
type Orderable = { id: string; name: string; on_hand: number; on_order: number };
type Offer = {
  product_id: string;
  inventory_unit_id: string | null;
  location_id: string;
  consignment_item_id: string | null;
  unit_price: number;
  unit_cost: number | null;
};

type World = {
  left: Claims;
  customer: Claims;
  /** A word only this file's stock has in its name. */
  word: string;
  counted: string;
  closedShelf: string;
  unique: string;
  units: { first: string; second: string; held: string };
  consignedCounted: string;
  items: string[];
  consignedNone: string;
  consignedUnit: { product: string; unit: string; item: string };
  hidden: string[];
};

const parts = (tx: Connection, q: string) =>
  rowsAsJson<Option>(tx, "select * from public.part_options($1)", [q]);
const orderable = (tx: Connection, q: string) =>
  rowsAsJson<Orderable>(tx, "select * from public.product_options($1)", [q]);
const offers = (tx: Connection, q: string) =>
  rowsAsJson<Offer>(tx, "select * from public.saleable_stock($1, 50)", [q]);

async function build(tx: Connection): Promise<World> {
  const left = await staffWith(tx, []);
  await tx.query("update public.staff set active = false where id = $1", [left.staffId]);
  const customer = customerClaims(await createAuthUser(tx, `c-${randomUUID()}@example.com`));
  const word = `Zq${randomUUID().slice(0, 6)}`;
  const named = (name: string) => `${word} ${name}`;

  const closedShelf = await makeLocation(tx, { name: `Closed ${word}`, active: false });
  const counted = await makeProduct(tx, { name: named("stem"), price: "45.00", cost: "18.00" });
  const unique = await makeProduct(tx, {
    name: named("frame"),
    tracking: "unique",
    price: "900.00",
    cost: "400.00",
  });
  const hidden = [
    await makeProduct(tx, { name: named("inactive"), active: false }),
    await makeProduct(tx, { name: named("archived") }),
    await makeProduct(tx, { name: named("not ours") }),
  ];
  await tx.query("update public.products set archived_at = now() where id = $1", [hidden[1]]);
  await tx.query("update public.products set ownership_type = 'customer_owned' where id = $1", [
    hidden[2],
  ]);
  const consignorId = await createConsignor(tx, { displayName: `Ines ${word}` });

  await actAs(tx, ADMIN);
  await addStock(tx, counted, 9);
  await transfer(tx, {
    productId: counted,
    from: LOCATION.shopFloor,
    to: LOCATION.workshopStore,
    quantity: 3,
  });
  await openPO(tx, { productId: counted, quantity: 6 });

  await actAs(tx, ADMIN);
  const second = await makeUnit(tx, unique, { serial: `${word}-B`, price: "850.00" });
  const first = await makeUnit(tx, unique, { serial: `${word}-A`, cost: "410.00" });
  const held = await makeUnit(tx, unique, { serial: `${word}-H` });
  const job = await newJob(tx);
  await addPart(tx, {
    workOrderId: job.id,
    productId: unique,
    unitId: held.unit_id,
    locationId: LOCATION.shopFloor,
  });

  const one = await intakeQuantity(tx, {
    consignorId,
    agreed: "11.00",
    asking: "31.00",
    quantity: 1,
    productName: named("bell"),
    receivedAt: "2026-10-01T02:00:00Z",
  });
  const two = await intakeQuantity(tx, {
    consignorId,
    agreed: "12.00",
    asking: "33.00",
    quantity: 4,
    productId: one.product_id,
    receivedAt: "2026-10-05T02:00:00Z",
  });
  const wheel = await intakeUnique(tx, {
    consignorId,
    agreed: "200.00",
    asking: "380.00",
    productName: named("wheel"),
  });
  await addCharge(tx, { itemId: wheel.item_id, amount: "25.00", bearer: "shop" });
  await addCharge(tx, { itemId: wheel.item_id, amount: "9.00", bearer: "consignor" });

  await ownerMode(tx);
  const consignedNone = await makeProduct(tx, { name: named("lamp"), price: "15.00", cost: null });
  await tx.query("update public.products set ownership_type = 'consignment' where id = $1", [
    consignedNone,
  ]);
  // One transaction has one now(): the unit named -A was bought first.
  await tx.query(
    "update public.inventory_units set created_at = now() - interval '9 days' where id = $1",
    [first.unit_id],
  );

  return {
    left: left.claims,
    customer,
    word,
    counted,
    closedShelf,
    unique,
    units: { first: first.unit_id, second: second.unit_id, held: held.unit_id },
    consignedCounted: one.product_id,
    items: [one.item_id, two.item_id],
    consignedNone,
    consignedUnit: {
      product: wheel.product_id,
      unit: wheel.inventory_unit_id!,
      item: wheel.item_id,
    },
    hidden,
  };
}

describe.skipIf(!isolatedDatabase())("searching stock in one read (ADR-031)", () => {
  let conn: Connection;
  let w: World;

  beforeAll(async () => {
    conn = await connect();
    w = await inTransaction(conn, build, { commit: true });
  });

  const CALLS = [
    "select * from public.part_options('stem')",
    "select * from public.product_options('stem')",
    "select * from public.saleable_stock('stem')",
  ];

  it("is for active staff only", async () => {
    for (const sql of CALLS) {
      await asAnon(conn, (tx) => failsWith(tx, () => tx.query(sql), { code: "42501" }));
      for (const claims of [w.left, w.customer]) {
        await asUser(conn, claims, (tx) => failsWith(tx, () => tx.query(sql), { code: "42501" }));
      }
    }
  });

  describe("part_options: what a job can take from stock", () => {
    it("offers everything found that is for sale, once each, and nothing else", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const found = await parts(tx, w.word);
        expect(found.map((o) => o.inventory_unit_id ?? o.product_id).sort()).toEqual(
          [
            w.counted,
            w.units.first,
            w.units.second,
            w.consignedCounted,
            w.consignedUnit.unit,
            w.consignedNone,
          ].sort(),
        );
        expect(await parts(tx, "")).toEqual([]);
        expect(await parts(tx, randomUUID())).toEqual([]);
      });
    });

    it("keeps the order the search found them in, a product's units oldest first", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const search = (q: string) =>
          rowsAsJson<{ kind: string; id: string }>(
            tx,
            "select * from public.staff_search($1, array['product', 'inventory_unit'], 20)",
            [q],
          );
        const hits = await search(w.word);
        const place = (o: Option) =>
          Math.min(
            ...[o.product_id, o.inventory_unit_id]
              .map((id) => hits.findIndex((h) => h.id === id))
              .filter((i) => i >= 0),
          );
        const found = await parts(tx, w.word);
        expect(found.map(place)).toEqual(found.map(place).sort((a, b) => a - b));

        // By its own number only the product is found, and its units follow.
        const number = await scalar<string>(
          tx,
          "select short_id from public.products where id = $1",
          [w.unique],
        );
        expect((await search(number)).map((h) => h.id)).toEqual([w.unique]);
        expect((await parts(tx, number)).map((o) => o.inventory_unit_id)).toEqual([
          w.units.first,
          w.units.second,
        ]);
      });
    });

    it("finds a unit by its serial number and its short ID", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const [bySerial] = await parts(tx, `${w.word}-B`);
        expect(bySerial).toMatchObject({ kind: "unit", inventory_unit_id: w.units.second });
        const [byId] = await parts(tx, bySerial.short_id);
        expect(byId.inventory_unit_id).toBe(w.units.second);
      });
    });

    it("shows a counted part's count at every active location, and in all", async () => {
      await asUser(conn, MECHANIC2, async (tx) => {
        const stem = (await parts(tx, w.word)).find((o) => o.product_id === w.counted)!;
        expect(stem.on_hand).toBe(9);
        const active = await rowsAsJson<{ id: string }>(
          tx,
          "select id from public.locations where active order by sort_order, name",
        );
        expect(stem.locations.map((l) => l.id)).toEqual(active.map((l) => l.id));
        expect(stem.locations.map((l) => l.id)).not.toContain(w.closedShelf);
        expect(
          Object.fromEntries(stem.locations.filter((l) => l.on_hand).map((l) => [l.id, l.on_hand])),
        ).toEqual({ [LOCATION.shopFloor]: 6, [LOCATION.workshopStore]: 3 });
        expect(stem.default_location_id).toBe(active[0].id);
        const unit = (await parts(tx, w.word)).find((o) => o.inventory_unit_id === w.units.first)!;
        expect(unit).toMatchObject({ on_hand: 1, default_location_id: LOCATION.shopFloor });
        expect(unit.locations).toEqual([
          expect.objectContaining({ id: LOCATION.shopFloor, on_hand: 1 }),
        ]);
      });
    });

    it("names the consignment a part is drawn from: the first in line, then the next, then none", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        const bell = async () =>
          (await parts(tx, w.word)).find((o) => o.product_id === w.consignedCounted)!;
        const job = await newJob(tx);
        const drawnFrom = async () => {
          const { line_id } = await addPart(tx, {
            workOrderId: job.id,
            productId: w.consignedCounted,
          });
          return scalar<string>(
            tx,
            "select consignment_item_id from public.work_order_line_items where id = $1",
            [line_id],
          );
        };
        expect(await bell()).toMatchObject({
          consignment_item_id: w.items[0],
          consignor_name: `Ines ${w.word}`,
          unit_price: 31,
        });
        expect(await drawnFrom()).toBe(w.items[0]);
        expect(await bell()).toMatchObject({ consignment_item_id: w.items[1], unit_price: 33 });
        for (let i = 0; i < 4; i++) expect(await drawnFrom()).toBe(w.items[1]);
        // D267: with none left it is still offered, and received when used.
        expect(await bell()).toMatchObject({ consignment_item_id: null, on_hand: 0 });
        const lamp = (await parts(tx, w.word)).find((o) => o.product_id === w.consignedNone)!;
        expect(lamp).toMatchObject({ consignment_item_id: null, on_hand: 0, unit_price: 15 });
      });
    });

    it("shows the price and the cost the line then records (D30, D44, D45)", async () => {
      await inTransaction(conn, async (tx) => {
        await actAs(tx, ADMIN);
        const job = await newJob(tx);
        const found = (await parts(tx, w.word)).filter((o) => o.product_id !== w.consignedNone);
        expect(found.map((o) => o.unit_cost).sort()).toEqual([11, 18, 225, 400, 410].sort());
        for (const option of found) {
          const { line_id } = await addPart(tx, {
            workOrderId: job.id,
            productId: option.product_id,
            unitId: option.inventory_unit_id,
          });
          const [line] = await rowsAsJson(
            tx,
            `select unit_sale_price_snapshot, unit_direct_cost_snapshot, consignment_item_id
               from public.work_order_line_items_staff where id = $1`,
            [line_id],
          );
          expect(line, option.title).toEqual({
            unit_sale_price_snapshot: option.unit_price,
            unit_direct_cost_snapshot: option.unit_cost,
            consignment_item_id: option.consignment_item_id,
          });
        }
      });
    });
  });

  it("only view_costs shows a cost, in either search (D30)", async () => {
    for (const [claims, sees] of [
      [ADMIN, true],
      [MANAGER, true],
      [MECHANIC1, true],
      [MECHANIC2, false],
    ] as const) {
      await asUser(conn, claims, async (tx) => {
        for (const rows of [await parts(tx, w.word), await offers(tx, w.word)]) {
          expect(rows.length).toBeGreaterThan(4);
          expect(rows.some((r) => r.unit_cost !== null)).toBe(sees);
        }
      });
    }
  });

  it("the sale sheet shows the price and the cost the sale then records (D44, D45)", async () => {
    await inTransaction(conn, async (tx) => {
      await actAs(tx, ADMIN);
      const found = (await offers(tx, w.word)).filter((o) => o.product_id !== w.consignedNone);
      // The counted part on two shelves, two units, two consignments, a consigned unit.
      expect(found.map((o) => o.unit_cost).sort()).toEqual([18, 18, 400, 410, 11, 12, 225].sort());
      const sale = await recordSale(tx, {
        lines: found.map((o) =>
          o.inventory_unit_id
            ? { inventory_unit_id: o.inventory_unit_id }
            : {
                product_id: o.product_id,
                location_id: o.location_id,
                quantity: 1,
                ...(o.consignment_item_id ? { consignment_item_id: o.consignment_item_id } : {}),
              },
        ),
      });
      const lines = await saleLines(tx, sale.sale_id);
      expect(
        lines.map((l) => [Number(l.unit_sale_price_snapshot), Number(l.unit_direct_cost_snapshot)]),
      ).toEqual(found.map((o) => [o.unit_price, o.unit_cost]));
    });
  });

  it("product_options: what can be ordered, with what is on hand and on its way", async () => {
    await asUser(conn, MECHANIC2, async (tx) => {
      const found = await orderable(tx, w.word);
      for (const id of w.hidden) expect(found.map((p) => p.id)).not.toContain(id);
      expect(found.find((p) => p.id === w.counted)).toMatchObject({ on_hand: 9, on_order: 6 });
      const hits = await rowsAsJson<{ id: string }>(
        tx,
        "select * from public.staff_search($1, array['product'], 20)",
        [w.word],
      );
      expect(found.map((p) => p.id)).toEqual(
        hits.map((h) => h.id).filter((id) => !w.hidden.includes(id)),
      );
      expect(JSON.stringify(found)).not.toContain("cost");
    });
  });
});
