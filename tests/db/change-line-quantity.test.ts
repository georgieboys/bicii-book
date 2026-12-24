/**
 * Changing the quantity of a job's line (DATA-MODEL §16
 * change_line_quantity): the line is voided with "Quantity 1 to 2" as its
 * reason and added again at the same price, both or neither, so lines stay
 * immutable (SPEC §22, D14) and stock moves only through its own functions.
 *
 * Tests create jobs and products (the J and P sequences), so the file runs
 * only on a per-file clone.
 */
import { randomUUID } from "node:crypto";

import type pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";

import { LOCATION } from "../fixtures/ids";
import { createConsignor, intakeQuantity, itemPosition } from "./consignment-fixtures";
import {
  actAs,
  asAnon,
  connect,
  inTransaction,
  isolatedDatabase,
  openConnections,
  scalar,
} from "./harness";
import { fit, quoted, answerAll } from "./indent-fixtures";
import {
  ADMIN,
  MECHANIC1,
  MECHANIC2,
  addPart,
  addStock,
  assertLedgerConsistent,
  committed,
  completeJob,
  makeProduct,
  makeUniqueWithUnit,
  newJob,
  onHand,
} from "./inventory-fixtures";
import {
  addManualLine,
  addServiceLine,
  events,
  failsWith,
  makeService,
  ownerMode,
  voidLine,
} from "./workshop-fixtures";

let conn: pg.Client;

beforeAll(async () => {
  conn = await connect();
});

const inTx = <T>(fn: (tx: pg.Client) => Promise<T>) =>
  inTransaction(conn, async (tx) => {
    await actAs(tx, ADMIN);
    return fn(tx);
  });

/** public.change_line_quantity as whoever `tx` is; returns the line that stands now. */
const change = (
  tx: pg.Client,
  lineId: string,
  quantity: string | number,
  newId: string = randomUUID(),
) =>
  scalar<string>(tx, "select public.change_line_quantity($1, $2, $3)", [lineId, newId, quantity]);

type LineRow = {
  id: string;
  line_type: string;
  description: string;
  quantity: string;
  price: string;
  list: string | null;
  cost: string;
  cost_pending: boolean;
  rate: string;
  sale_total: string;
  void_reason: string | null;
};

/** Every line of a job as the owner reads it, oldest first; `tx` stays the admin. */
async function lines(tx: pg.Client, workOrderId: string): Promise<LineRow[]> {
  await ownerMode(tx);
  const { rows } = await tx.query<LineRow>(
    `select id, line_type::text, description_snapshot as description, quantity::text,
            unit_sale_price_snapshot::text as price, unit_list_price_snapshot::text as list,
            unit_direct_cost_snapshot::text as cost, cost_pending,
            cult_commons_rate_snapshot::text as rate, sale_total::text, void_reason
       from public.work_order_line_items where work_order_id = $1 order by created_at, id`,
    [workOrderId],
  );
  await actAs(tx, ADMIN);
  return rows;
}

const live = async (tx: pg.Client, workOrderId: string) =>
  (await lines(tx, workOrderId)).filter((l) => l.void_reason === null);

describe.runIf(isolatedDatabase())("a service or a manual line", () => {
  it("keeps its price, cost and words, whoever changes it", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const serviceId = await makeService(tx, { price: "80.00", cost: "12.00" });
      const job = await newJob(tx);
      const lineId = await addServiceLine(tx, {
        workOrderId: job.id,
        serviceId,
        price: "65.00",
        cost: "15.50",
        description: "Bearing service, both wheels",
      });
      // The service changes and is archived afterwards: the line does not care.
      await ownerMode(tx);
      await tx.query(
        "update public.services set default_sale_price = 99, default_direct_cost = 40, archived_at = now() where id = $1",
        [serviceId],
      );

      // A mechanic without view_costs: the cost goes along unseen.
      await actAs(tx, MECHANIC2);
      const newId = randomUUID();
      expect(await change(tx, lineId, "1.5", newId)).toBe(newId);

      const [was, now] = await lines(tx, job.id);
      expect(was).toMatchObject({ id: lineId, quantity: "1.00", void_reason: "Quantity 1 to 1.5" });
      expect(now).toMatchObject({
        id: newId,
        line_type: "service",
        description: "Bearing service, both wheels",
        quantity: "1.50",
        price: "65.00",
        cost: "15.50",
        cost_pending: false,
        rate: was.rate,
        sale_total: "97.50",
        void_reason: null,
      });

      const told = (await events(tx, job.id)).slice(-2);
      expect(told.map((e) => e.event_type)).toEqual(["line_voided", "line_added"]);
      expect(told[0].payload).toMatchObject({ line_id: lineId, reason: "Quantity 1 to 1.5" });
      expect(told[1].payload).toMatchObject({ line_id: newId, quantity: 1.5 });
    });
  });

  it("a manual line without a cost still waits for one", async () => {
    await inTx(async (tx) => {
      const job = await newJob(tx);
      const lineId = await addManualLine(tx, { workOrderId: job.id, price: "20.00", quantity: 2 });
      await change(tx, lineId, 1);
      expect(await live(tx, job.id)).toMatchObject([
        { line_type: "manual", quantity: "1.00", price: "20.00", cost: "0.00", cost_pending: true },
      ]);
    });
  });

  it("takes the Cult Commons rate in force now, like any line added now", async () => {
    await inTx(async (tx) => {
      const job = await newJob(tx);
      const lineId = await addManualLine(tx, { workOrderId: job.id, price: "20.00" });
      await ownerMode(tx);
      await tx.query("select pg_sleep(0.02)");
      await tx.query(
        "insert into public.cult_commons_rates (rate, effective_from) values (0.4, clock_timestamp())",
      );
      await actAs(tx, ADMIN);
      await change(tx, lineId, 3);
      expect((await live(tx, job.id))[0]).toMatchObject({ quantity: "3.00", rate: "0.4000" });
    });
  });
});

describe.runIf(isolatedDatabase())("a part from stock", () => {
  it("goes back to its shelf and is taken from there again, at the agreed price", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const productId = await makeProduct(tx, { price: "20.00", cost: "8.00" });
      await actAs(tx, ADMIN);
      await addStock(tx, productId, 5, { locationId: LOCATION.workshopStore });
      const job = await newJob(tx, MECHANIC1);
      const part = await addPart(tx, {
        workOrderId: job.id,
        productId,
        locationId: LOCATION.workshopStore,
        price: "18.00",
      });
      expect(await onHand(tx, productId, LOCATION.workshopStore)).toBe(4);

      const three = await change(tx, part.line_id, 3);
      expect(await onHand(tx, productId, LOCATION.workshopStore)).toBe(2);
      expect(await onHand(tx, productId)).toBe(0);
      const one = await change(tx, three, 1);
      expect(await onHand(tx, productId, LOCATION.workshopStore)).toBe(4);

      expect(await live(tx, job.id)).toMatchObject([
        { id: one, quantity: "1.00", price: "18.00", cost: "8.00", list: null },
      ]);
      expect((await lines(tx, job.id)).map((l) => l.void_reason)).toEqual([
        "Quantity 1 to 3",
        "Quantity 3 to 1",
        null,
      ]);
      await assertLedgerConsistent(tx);
    });
  });

  it("may take the shelf below zero, as adding it does (D23)", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const productId = await makeProduct(tx);
      const job = await newJob(tx);
      const part = await addPart(tx, { workOrderId: job.id, productId });
      await change(tx, part.line_id, 2);
      expect(await onHand(tx, productId)).toBe(-2);
      await assertLedgerConsistent(tx);
    });
  });

  it("consigned stock: each line names one consignment, oldest first", async () => {
    await inTx(async (tx) => {
      const consignorId = await createConsignor(tx);
      const older = await intakeQuantity(tx, {
        consignorId,
        agreed: "10.00",
        asking: "30.00",
        quantity: 2,
        receivedAt: "2026-10-01",
      });
      const newer = await intakeQuantity(tx, {
        consignorId,
        agreed: "12.00",
        asking: "30.00",
        quantity: 5,
        productId: older.product_id,
        receivedAt: "2026-10-20",
      });
      const job = await newJob(tx);
      const part = await addPart(tx, {
        workOrderId: job.id,
        productId: older.product_id,
        price: "25.00",
      });
      await change(tx, part.line_id, 3);
      expect(await live(tx, job.id)).toMatchObject([
        { quantity: "2.00", price: "25.00", cost: "10.00" },
        { quantity: "1.00", price: "25.00", cost: "12.00" },
      ]);
      expect((await itemPosition(tx, older.item_id)).remaining_qty).toBe(0);
      expect((await itemPosition(tx, newer.item_id)).remaining_qty).toBe(4);
      await assertLedgerConsistent(tx);
    });
  });

  it("a discounted line keeps its price and what it was before (D271)", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const productId = await makeProduct(tx, { price: "50.00" });
      const job = await newJob(tx);
      const part = await addPart(tx, { workOrderId: job.id, productId });
      await tx.query("select public.apply_job_discount($1, $2, 5, 'Regular customer')", [
        randomUUID(),
        job.id,
      ]);
      await change(tx, part.line_id, 2);
      expect(await live(tx, job.id)).toMatchObject([
        { quantity: "2.00", price: "45.00", list: "50.00", sale_total: "90.00" },
      ]);
    });
  });
});

describe.runIf(isolatedDatabase())("a build package", () => {
  it("its parts and extras change; its labour line does not", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const serviceId = await makeService(tx, { price: "180.00" });
      const fitted = await makeProduct(tx, { price: "200.00" });
      const onTop = await makeProduct(tx, { price: "30.00" });
      await actAs(tx, ADMIN);
      const packageId = randomUUID();
      await tx.query(
        `insert into public.build_packages (id, kind, name, price, labour_amount, labour_service_id)
         values ($1, 'full_build', $2, '300.00', '180.00', $3)`,
        [packageId, `Classic ${packageId.slice(0, 6)}`, serviceId],
      );
      const job = await newJob(tx);
      const labour = randomUUID();
      await tx.query("select public.set_work_order_build($1, $2, $3, null)", [
        job.id,
        packageId,
        labour,
      ]);
      const part = await addPart(tx, { workOrderId: job.id, productId: fitted });
      const extra = await addPart(tx, { workOrderId: job.id, productId: onTop });
      await tx.query("select public.set_build_line_extra($1, true)", [extra.line_id]);
      await tx.query("select public.fit_build_to_budget($1)", [job.id]);

      await failsWith(tx, () => change(tx, labour, 2), { message: "line_quantity_fixed" });

      const newPart = await change(tx, part.line_id, 2);
      const newExtra = await change(tx, extra.line_id, 3);
      const now = new Map((await live(tx, job.id)).map((l) => [l.id, l]));
      expect(now.get(newPart)).toMatchObject({ quantity: "2.00", price: "120.00", list: "200.00" });
      expect(now.get(newExtra)).toMatchObject({ quantity: "3.00", price: "30.00" });
      const extras = await tx.query<{ line_id: string }>(
        `select e.line_id from public.work_order_build_extras e
           join public.work_order_line_items l on l.id = e.line_id and l.voided_at is null
          where e.work_order_id = $1`,
        [job.id],
      );
      expect(extras.rows).toEqual([{ line_id: newExtra }]);
      // Fitting again brings the package back to its price, the extra left out.
      await tx.query("select public.fit_build_to_budget($1)", [job.id]);
      const total = (await live(tx, job.id)).reduce((sum, l) => sum + Number(l.sale_total), 0);
      expect(total).toBe(390);
    });
  });
});

describe.runIf(isolatedDatabase())("what it refuses", () => {
  it("a unique item and a line fitted from a quote", async () => {
    await inTx(async (tx) => {
      const { productId, unitId } = await makeUniqueWithUnit(tx);
      const job = await newJob(tx);
      const unique = await addPart(tx, { workOrderId: job.id, productId, unitId });
      await failsWith(tx, () => change(tx, unique.line_id, 2), { message: "line_quantity_fixed" });

      const q = await quoted(tx);
      await answerAll(tx, q.token);
      const line = randomUUID();
      await fit(tx, q.partId, line);
      await failsWith(tx, () => change(tx, line, 1), { message: "line_quantity_fixed" });
      expect(await live(tx, q.job.id)).toMatchObject([{ id: line, quantity: "2.00" }]);
    });
  });

  it("nothing, less than nothing, half a part and too many", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const productId = await makeProduct(tx);
      const job = await newJob(tx);
      const part = await addPart(tx, { workOrderId: job.id, productId });
      const manual = await addManualLine(tx, { workOrderId: job.id, price: "20.00", cost: "3.33" });
      for (const quantity of ["0", "-1", "1.5", "1000"])
        await failsWith(tx, () => change(tx, part.line_id, quantity), {
          message: "quantity_invalid",
        });
      for (const quantity of ["0", "-1", "10000"])
        await failsWith(tx, () => change(tx, manual, quantity), { message: "quantity_invalid" });
      expect(await live(tx, job.id)).toHaveLength(2);
    });
  });

  it("a completed job's line, an unknown line, and an id that is taken", async () => {
    await inTx(async (tx) => {
      const job = await newJob(tx);
      const a = await addManualLine(tx, { workOrderId: job.id, price: "20.00" });
      const b = await addManualLine(tx, { workOrderId: job.id, price: "5.00" });
      await failsWith(tx, () => change(tx, a, 2, b), { message: "line_conflict" });
      await failsWith(tx, () => change(tx, randomUUID(), 2), { code: "P0002" });
      await completeJob(tx, job.id);
      await failsWith(tx, () => change(tx, a, 2), { message: "work_order_locked" });
      expect(await live(tx, job.id)).toHaveLength(2);
    });
  });

  it("nobody signed out", async () => {
    await expect(asAnon(conn, (tx) => change(tx, randomUUID(), 2))).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe.runIf(isolatedDatabase())("done twice", () => {
  it("a retry changes nothing more, and the same quantity changes nothing at all", async () => {
    await inTx(async (tx) => {
      await ownerMode(tx);
      const productId = await makeProduct(tx);
      const job = await newJob(tx);
      const part = await addPart(tx, { workOrderId: job.id, productId });
      expect(await change(tx, part.line_id, 1)).toBe(part.line_id);
      expect(await lines(tx, job.id)).toHaveLength(1);

      const newId = randomUUID();
      await change(tx, part.line_id, 2, newId);
      expect(await change(tx, part.line_id, "2.00", newId)).toBe(newId);
      expect(await lines(tx, job.id)).toHaveLength(2);
      expect(await onHand(tx, productId)).toBe(-2);
      // The answer was lost and another number is tried from the old page.
      await failsWith(tx, () => change(tx, part.line_id, 3, newId), { message: "line_voided" });
      await failsWith(tx, () => change(tx, part.line_id, 2), { message: "line_voided" });
      // Voided for another reason meanwhile.
      await voidLine(tx, newId, "Wrong part");
      await failsWith(tx, () => change(tx, newId, 1), { message: "line_voided" });
      expect(await onHand(tx, productId)).toBe(0);
    });
  });

  it("two people at once: one change counts, the other is told", async () => {
    const [a, b] = await openConnections(2);
    const setup = await committed(a, async (tx) => {
      await ownerMode(tx);
      const productId = await makeProduct(tx);
      const job = await newJob(tx);
      const part = await addPart(tx, { workOrderId: job.id, productId });
      return { productId, jobId: job.id, lineId: part.line_id };
    });
    if (!setup.ok) throw setup.error;
    const { productId, jobId, lineId } = setup.value;

    const outcomes = await Promise.all([
      committed(a, (tx) => change(tx, lineId, 2)),
      committed(b, (tx) => change(tx, lineId, 5), MECHANIC1),
    ]);
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.find((o) => !o.ok)).toMatchObject({ error: { message: "line_voided" } });
    await inTx(async (tx) => {
      const now = await live(tx, jobId);
      expect(now).toHaveLength(1);
      expect(await onHand(tx, productId)).toBe(-Number(now[0].quantity));
    });
  });
});
