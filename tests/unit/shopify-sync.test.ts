// @vitest-environment node
/**
 * The product sync runner (D81, D83, D84, D87) with stubbed RPCs and the
 * fake Shopify: what it pushes, when it pushes nothing, and what it
 * reports to record_product_sync_result.
 */
import pino from "pino";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { ShopifyError } = await import("@/lib/integrations/shopify/admin");
const { createFakeShopifyAdmin } = await import("@/lib/integrations/shopify/fake-admin");
const { buildDesiredState, buildGroupDesiredState } =
  await import("@/lib/integrations/shopify/desired-state");
const { runProductSync, SYNC_MESSAGES } = await import("@/lib/integrations/shopify/sync");

import type { IntegrationDeps } from "@/lib/integrations/shopify/deps";
import type { GroupSyncState, SyncState } from "@/lib/integrations/shopify/desired-state";

const PRODUCT_ID = "d1000000-0000-4000-8000-000000000006";
const LOCATION = "gid://shopify/Location/9300000001";
const BASE = "http://127.0.0.1:54321/storage/v1/object/public/media-public";
const IDS = {
  productId: "gid://shopify/Product/9000000032",
  variantId: "gid://shopify/ProductVariant/9100000032",
  inventoryItemId: "gid://shopify/InventoryItem/9200000032",
};

function state(overrides: Partial<SyncState> = {}): SyncState {
  return {
    product_id: PRODUCT_ID,
    short_id: "P-000032",
    sku: null,
    name: "Stack sync stickers",
    description: null,
    brand: "BICII",
    tracking_type: "quantity",
    ownership_type: "shop_owned",
    publication_status: "public",
    active: true,
    archived: false,
    sale_price: 12,
    currency: "SGD",
    publish_online: true,
    effective_online: true,
    available_quantity: 50,
    unit_price_conflicts: [],
    public_photo_paths: [],
    handle: "bicii-p-000032",
    shopify_origin: null,
    shopify_product_id: null,
    shopify_variant_id: null,
    shopify_inventory_item_id: null,
    shopify_location_id: LOCATION,
    online_location_name: "Shop floor",
    last_desired_hash: null,
    last_pushed_quantity: null,
    orders_in_flight: false,
    sync_status: "pending",
    ...overrides,
  } as SyncState;
}

type Rpc = { name: string; args: Record<string, unknown> };

function harness(
  s: SyncState | { error: { code: string; message: string } },
  recordError?: { code: string; message: string },
  group: GroupSyncState | null = null,
) {
  const rpcs: Rpc[] = [];
  const fake = createFakeShopifyAdmin();
  const supabase = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      if (name === "product_sync_state") {
        return "error" in s ? { data: null, error: s.error } : { data: s, error: null };
      }
      if (name === "product_group_sync_state") return { data: group, error: null };
      if (name === "record_product_group_push") return { data: {}, error: null };
      if (name === "forget_product_push") return { data: null, error: null };
      if (name === "record_product_sync_result") {
        if (recordError && args.outcome === "pushed") return { data: null, error: recordError };
        return { data: {}, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    }),
  };
  const deps: IntegrationDeps = {
    supabase: supabase as unknown as IntegrationDeps["supabase"],
    admin: fake,
    log: pino({ level: "silent" }),
    publicStorageBase: BASE,
  };
  const recorded = () =>
    rpcs.filter((r) => r.name === "record_product_sync_result").map((r) => r.args);
  return { fake, deps, rpcs, recorded };
}

const job = (lastErrorCode: string | null = null) => ({
  id: "0e000000-0000-4000-8000-000000000001",
  product_id: PRODUCT_ID,
  last_error_code: lastErrorCode,
});

describe("runProductSync", () => {
  it("creates a BICII product by handle, sets its quantity and records the push", async () => {
    const { fake, deps, recorded } = harness(state());
    const result = await runProductSync(job(), deps);
    expect(result).toEqual({ outcome: "pushed", message: null, code: null });
    expect(fake.calls.map((c) => c.kind)).toEqual([
      "productSet",
      "inventorySetQuantities",
      "publish",
    ]);
    expect(fake.calls[2]).toMatchObject({ productId: IDS.productId });
    expect(fake.products.get(IDS.productId)?.published).toBe(true);
    expect(fake.calls[0]).toMatchObject({
      handle: "bicii-p-000032",
      productId: undefined,
      price: "12.00",
    });
    expect(fake.calls[1]).toMatchObject({
      quantity: 50,
      compareQuantity: null,
      locationId: LOCATION,
    });
    const hash = buildDesiredState(state(), {
      publicStorageBase: BASE,
      apiVersion: fake.apiVersion,
      locationId: LOCATION,
    }).hash;
    const push = {
      product_id: PRODUCT_ID,
      job_id: job().id,
      outcome: "pushed",
      shopify_product_id: IDS.productId,
      shopify_variant_id: IDS.variantId,
      shopify_inventory_item_id: IDS.inventoryItemId,
      shopify_location_id: LOCATION,
      pushed_quantity: 50,
      pushed_price: "12.00",
      desired_hash: hash,
      api_version: fake.apiVersion,
      error_code: null,
      error_message: null,
      retriable: null,
    };
    // A-09: the ids and quantity are kept before publishing, without the
    // hash or the job; the push with both follows the publish.
    expect(recorded()).toEqual([{ ...push, job_id: null, desired_hash: null }, push]);
  });

  it("asks Shopify for its location only when none is stored", async () => {
    const { fake, deps, recorded } = harness(state({ shopify_location_id: null }));
    await runProductSync(job(), deps);
    expect(fake.calls[0].kind).toBe("primaryLocation");
    expect(recorded()[0].shopify_location_id).toBe(LOCATION);
  });

  it("pushes nothing when the hash equals the last push", async () => {
    const pushed = state({
      shopify_product_id: IDS.productId,
      shopify_variant_id: IDS.variantId,
      shopify_inventory_item_id: IDS.inventoryItemId,
      shopify_origin: "bicii",
    });
    const hash = buildDesiredState(pushed, {
      publicStorageBase: BASE,
      apiVersion: "2026-10",
      locationId: LOCATION,
    }).hash;
    const { fake, deps, recorded } = harness({ ...pushed, last_desired_hash: hash });
    expect((await runProductSync(job(), deps)).outcome).toBe("unchanged");
    expect(fake.calls).toEqual([]);
    expect(recorded()[0]).toMatchObject({ outcome: "unchanged", error_code: null });
  });

  it("defers without a Shopify call while an online order is in flight (D83)", async () => {
    const { fake, deps, recorded } = harness(state({ orders_in_flight: true }));
    const result = await runProductSync(job(), deps);
    expect(result).toEqual({
      outcome: "deferred",
      code: "shopify_order_in_flight",
      message: SYNC_MESSAGES.orderInFlight,
    });
    expect(fake.calls).toEqual([]);
    expect(recorded()[0]).toMatchObject({
      outcome: "deferred",
      error_code: "shopify_order_in_flight",
    });
  });

  it("pushes only the variant price and inventory of a Shopify-made product, never productSet (D84)", async () => {
    const external = {
      productId: "gid://shopify/Product/8800000001",
      other: "gid://shopify/ProductVariant/8810000001",
      variantId: "gid://shopify/ProductVariant/8810000002",
      inventoryItemId: "gid://shopify/InventoryItem/8820000002",
    };
    const { fake, deps, recorded } = harness(
      state({
        shopify_origin: "external",
        handle: null,
        shopify_product_id: external.productId,
        shopify_variant_id: external.variantId,
      }),
    );
    fake.seedExternalProduct({
      productId: external.productId,
      variants: [
        {
          variantId: external.other,
          inventoryItemId: "gid://shopify/InventoryItem/8820000001",
          price: "9.00",
          quantity: 1,
        },
        {
          variantId: external.variantId,
          inventoryItemId: external.inventoryItemId,
          price: "10.00",
          quantity: 2,
        },
      ],
    });
    expect((await runProductSync(job(), deps)).outcome).toBe("pushed");
    expect(fake.calls.map((c) => c.kind)).toEqual(["variantsBulkUpdate", "inventorySetQuantities"]);
    expect(fake.variants.get(external.variantId)?.price).toBe("12.00");
    expect(fake.variants.get(external.other)?.price).toBe("9.00");
    expect(fake.quantities.get(external.inventoryItemId)).toBe(50);
    expect(recorded()[0]).toMatchObject({
      outcome: "pushed",
      shopify_product_id: external.productId,
      shopify_variant_id: external.variantId,
      shopify_inventory_item_id: external.inventoryItemId,
    });
  });

  it("unpublishing a priceless Shopify-made product sets only its quantity to 0", async () => {
    const { fake, deps } = harness(
      state({
        shopify_origin: "external",
        handle: null,
        effective_online: false,
        sale_price: null,
        shopify_product_id: IDS.productId,
        shopify_variant_id: IDS.variantId,
        shopify_inventory_item_id: IDS.inventoryItemId,
        last_pushed_quantity: 5,
      }),
    );
    fake.seedProduct(IDS, 5);
    expect((await runProductSync(job(), deps)).outcome).toBe("pushed");
    expect(fake.calls.map((c) => c.kind)).toEqual(["inventorySetQuantities"]);
    expect(fake.quantities.get(IDS.inventoryItemId)).toBe(0);
  });

  it("defers once when Shopify's count moved, then overwrites on the next attempt (D83)", async () => {
    const pushed = state({
      shopify_origin: "bicii",
      shopify_product_id: IDS.productId,
      shopify_variant_id: IDS.variantId,
      shopify_inventory_item_id: IDS.inventoryItemId,
      last_pushed_quantity: 50,
      available_quantity: 49,
    });
    const first = harness(pushed);
    first.fake.seedProduct(IDS, 50, "bicii-p-000032");
    first.fake.simulateCheckout(IDS.inventoryItemId, 2);
    const r1 = await runProductSync(job(), first.deps);
    expect(r1).toMatchObject({ outcome: "deferred", code: "shopify_quantity_changed" });
    expect(first.fake.quantities.get(IDS.inventoryItemId)).toBe(48);
    expect(first.recorded()[0]).toMatchObject({
      outcome: "deferred",
      error_code: "shopify_quantity_changed",
    });

    // The job comes back with its last error: BICII is the stock truth.
    const r2 = await runProductSync(job("shopify_quantity_changed"), first.deps);
    expect(r2.outcome).toBe("pushed");
    expect(first.fake.quantities.get(IDS.inventoryItemId)).toBe(49);
    const sets = first.fake.calls.filter((c) => c.kind === "inventorySetQuantities");
    expect(sets.map((c) => c.compareQuantity)).toEqual([50, 50, null]);
  });

  it("records a retriable failure with Shopify's message", async () => {
    const { fake, deps, recorded } = harness(state());
    fake.failNext(new ShopifyError("shopify_unavailable", true, "Shopify could not be reached."));
    expect(await runProductSync(job(), deps)).toEqual({
      outcome: "failed",
      code: "shopify_unavailable",
      message: "Shopify could not be reached.",
    });
    expect(recorded()[0]).toMatchObject({
      outcome: "failed",
      error_code: "shopify_unavailable",
      retriable: true,
    });
  });

  it("publishes a product synced before Online Store publishing, once its hash changes", async () => {
    // Like bicii-p-000004 on 2026-11-13: in Shopify, ACTIVE, not on the channel.
    const { fake, deps } = harness(
      state({
        shopify_product_id: IDS.productId,
        shopify_variant_id: IDS.variantId,
        shopify_inventory_item_id: IDS.inventoryItemId,
        last_pushed_quantity: 50,
        last_desired_hash: "a hash from before sales channels were hashed",
      }),
    );
    fake.seedProduct(IDS, 50, "bicii-p-000032");
    expect(fake.products.get(IDS.productId)?.published).toBe(false);
    expect((await runProductSync(job(), deps)).outcome).toBe("pushed");
    expect(fake.products.get(IDS.productId)?.published).toBe(true);
  });

  it("does not publish a product going offline (DRAFT hides it)", async () => {
    const { fake, deps } = harness(state({ publish_online: false, effective_online: false }));
    await runProductSync(job(), deps);
    expect(fake.calls.map((c) => c.kind)).toEqual(["productSet", "inventorySetQuantities"]);
    expect(fake.calls[0]).toMatchObject({ status: "DRAFT" });
  });

  it("a publishing refusal comes after the price and stock, and needs a person", async () => {
    const { fake, deps, recorded } = harness(state());
    fake.failNext(
      new ShopifyError(
        "shopify_auth_failed",
        false,
        "Shopify refused the request.",
        "ACCESS_DENIED",
      ),
      "publish",
    );
    await runProductSync(job(), deps);
    expect(fake.calls.map((c) => c.kind)).toEqual([
      "productSet",
      "inventorySetQuantities",
      "publish",
    ]);
    expect(fake.quantities.get(IDS.inventoryItemId)).toBe(50);
    expect(recorded()).toHaveLength(2);
    expect(recorded()[1]).toMatchObject({
      outcome: "failed",
      job_id: job().id,
      error_code: "shopify_auth_failed",
      retriable: false,
    });
  });

  it("A-09: a refused publish on a first push keeps the ids and quantity", async () => {
    const { fake, deps, recorded } = harness(state());
    fake.failNext(
      new ShopifyError("shopify_user_error", false, "Shopify refused the change: no channel"),
      "publish",
    );
    const result = await runProductSync(job(), deps);
    expect(result).toMatchObject({ outcome: "failed", code: "shopify_user_error" });
    expect(recorded()).toEqual([
      expect.objectContaining({
        outcome: "pushed",
        job_id: null,
        shopify_product_id: IDS.productId,
        shopify_variant_id: IDS.variantId,
        shopify_inventory_item_id: IDS.inventoryItemId,
        pushed_quantity: 50,
        desired_hash: null,
      }),
      expect.objectContaining({ outcome: "failed", job_id: job().id, retriable: false }),
    ]);
  });

  it("A-09: a throttled publish is retried, pushing by id with the kept quantity", async () => {
    const first = harness(state());
    first.fake.failNext(
      new ShopifyError("shopify_throttled", true, "Shopify is busy. It will try again."),
      "publish",
    );
    await runProductSync(job(), first.deps);
    expect(first.recorded()[1]).toMatchObject({ outcome: "failed", retriable: true });

    // The retry reads what the first run kept (no hash, so not "unchanged").
    const kept = state({
      shopify_origin: "bicii",
      shopify_product_id: IDS.productId,
      shopify_variant_id: IDS.variantId,
      shopify_inventory_item_id: IDS.inventoryItemId,
      last_pushed_quantity: 50,
      last_desired_hash: null,
    });
    const retry = harness(kept);
    retry.fake.seedProduct(IDS, 50, "bicii-p-000032");
    retry.fake.calls.length = 0;
    const result = await runProductSync(job("shopify_throttled"), retry.deps);
    expect(result.outcome).toBe("pushed");
    expect(retry.fake.calls.map((c) => c.kind)).toEqual([
      "productSet",
      "inventorySetQuantities",
      "publish",
    ]);
    expect(retry.fake.calls[0]).toMatchObject({ productId: IDS.productId });
    expect(retry.fake.calls[1]).toMatchObject({ quantity: 50, compareQuantity: 50 });
    expect(retry.fake.products.get(IDS.productId)?.published).toBe(true);
    expect(retry.recorded().at(-1)).toMatchObject({
      outcome: "pushed",
      job_id: job().id,
      desired_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("A-09: an ids conflict found before publishing needs a person and publishes nothing", async () => {
    const { fake, deps, recorded } = harness(state(), {
      code: "P0001",
      message: "shopify_ids_conflict",
    });
    const result = await runProductSync(job(), deps);
    expect(result).toMatchObject({ outcome: "failed", code: "shopify_ids_conflict" });
    expect(fake.calls.map((c) => c.kind)).not.toContain("publish");
    expect(recorded().at(-1)).toMatchObject({ outcome: "failed", retriable: false });
  });

  it("records userErrors as needing a person", async () => {
    const { fake, deps, recorded } = harness(state());
    fake.failNext(
      new ShopifyError(
        "shopify_user_error",
        false,
        "Shopify refused the change: Title is too long",
      ),
    );
    await runProductSync(job(), deps);
    expect(recorded()[0]).toMatchObject({
      outcome: "failed",
      retriable: false,
      error_message: "Shopify refused the change: Title is too long",
    });
  });

  it("refuses a product whose units are priced differently, without calling Shopify (D81)", async () => {
    const { fake, deps, recorded } = harness(state({ unit_price_conflicts: ["U-000012"] }));
    await runProductSync(job(), deps);
    expect(fake.calls).toEqual([]);
    expect(recorded()[0]).toMatchObject({
      outcome: "failed",
      error_code: "shopify_unit_price_mismatch",
      retriable: false,
    });
  });

  it("waits retriably when Shopify is not configured", async () => {
    const { deps, recorded } = harness(state());
    await runProductSync(job(), { ...deps, admin: null });
    expect(recorded()[0]).toMatchObject({
      outcome: "failed",
      error_code: "shopify_not_configured",
      retriable: true,
      error_message: SYNC_MESSAGES.notConfigured,
    });
  });

  it("turns a record refusal after the push into a failure a person must resolve", async () => {
    const { deps, recorded } = harness(state(), { code: "P0001", message: "shopify_ids_conflict" });
    const result = await runProductSync(job(), deps);
    expect(result).toMatchObject({ outcome: "failed", code: "shopify_ids_conflict" });
    expect(recorded().at(-1)).toMatchObject({
      outcome: "failed",
      retriable: false,
      error_message: "This product is already linked to a different Shopify product.",
    });
  });

  it("records a crash retriably and never throws", async () => {
    const { deps, recorded } = harness({ error: { code: "XX000", message: "boom" } });
    expect((await runProductSync(job(), deps)).outcome).toBe("failed");
    expect(recorded()[0]).toMatchObject({
      outcome: "failed",
      error_code: "shopify_sync_crashed",
      retriable: true,
    });

    const broken = harness(state());
    broken.deps.supabase.rpc = (async () => {
      throw new Error("network down");
    }) as never;
    await expect(runProductSync(job(), broken.deps)).resolves.toMatchObject({
      outcome: "failed",
      code: "shopify_sync_crashed",
    });
  });

  describe("a member of a product group (D243)", () => {
    const SIBLING = "d1000000-0000-4000-8000-000000000007";
    const group = (o: Partial<GroupSyncState> = {}): GroupSyncState => ({
      group_id: "a1000000-0000-4000-8000-000000000001",
      short_id: "G-000001",
      handle: "bicii-g-000001",
      name: "Retro saddle",
      description: "Shock-absorbing.",
      brand: null,
      option_name: "Colour",
      shopify_product_id: null,
      last_pushed_hash: null,
      members: [
        {
          product_id: PRODUCT_ID,
          short_id: "P-000032",
          sku: "SST-011",
          option_value: "Black",
          price: 12,
          variant_id: null,
          inventory_item_id: null,
          effective_online: true,
          photo_paths: ["product/a.jpg"],
        },
        {
          product_id: SIBLING,
          short_id: "P-000033",
          sku: "SST-012",
          option_value: "Brown",
          price: "14.00",
          variant_id: null,
          inventory_item_id: null,
          effective_online: false,
          photo_paths: [],
        },
      ],
      ...o,
    });

    it("pushes the whole group as one product, records every variant and sets only its own stock", async () => {
      const { fake, deps, rpcs, recorded } = harness(
        state({ handle: "bicii-g-000001", sku: "SST-011" }),
        undefined,
        group(),
      );
      const result = await runProductSync(job(), deps);
      expect(result.outcome).toBe("pushed");
      expect(fake.calls.map((c) => c.kind)).toEqual([
        "productSet",
        "inventorySetQuantities",
        "publish",
      ]);
      const [product] = [...fake.products.values()];
      expect(product).toMatchObject({
        handle: "bicii-g-000001",
        title: "Retro saddle",
        status: "ACTIVE",
      });
      expect(product.variantIds).toHaveLength(2);
      const push = rpcs.find((r) => r.name === "record_product_group_push")!.args;
      expect(push).toMatchObject({ group_id: group().group_id, product_id: PRODUCT_ID });
      expect((push.variants as { product_id: string }[]).map((v) => v.product_id)).toEqual([
        PRODUCT_ID,
        SIBLING,
      ]);
      const own = (push.variants as { product_id: string; variant_id: string }[])[0];
      expect(recorded()[0]).toMatchObject({
        outcome: "pushed",
        shopify_product_id: product.productId,
        shopify_variant_id: own.variant_id,
        pushed_quantity: 50,
      });
      // The sibling's variant exists at 0 until its own job sets it.
      const sibling = fake.variants.get(product.variantIds[1])!;
      expect(fake.quantities.get(sibling.inventoryItemId)).toBe(0);
      expect(sibling.price).toBe("14.00");
    });

    it("skips productSet when the group was already pushed as it is", async () => {
      const g = group();
      const pushedHash = buildGroupDesiredState(PRODUCT_ID, g, {
        publicStorageBase: BASE,
        apiVersion: createFakeShopifyAdmin().apiVersion,
        locationId: LOCATION,
      }).groupHash;
      const { fake, deps, rpcs } = harness(
        state({
          handle: "bicii-g-000001",
          shopify_variant_id: "gid://shopify/ProductVariant/9500000001",
          shopify_inventory_item_id: "gid://shopify/InventoryItem/9600000001",
          shopify_product_id: "gid://shopify/Product/9400000001",
          shopify_origin: "bicii",
        }),
        undefined,
        {
          ...g,
          shopify_product_id: "gid://shopify/Product/9400000001",
          last_pushed_hash: pushedHash,
        },
      );
      fake.seedProduct(
        {
          productId: "gid://shopify/Product/9400000001",
          variantId: "gid://shopify/ProductVariant/9500000001",
          inventoryItemId: "gid://shopify/InventoryItem/9600000001",
        },
        0,
        "bicii-g-000001",
      );
      fake.calls.length = 0;
      const result = await runProductSync(job(), deps);
      expect(result.outcome).toBe("pushed");
      expect(fake.calls.map((c) => c.kind)).toEqual([
        "variantsBulkUpdate",
        "inventorySetQuantities",
        "publish",
      ]);
      expect(rpcs.some((r) => r.name === "record_product_group_push")).toBe(false);
    });

    it("records nothing to push for a member that is not a variant", async () => {
      const g = group();
      const { fake, deps, recorded } = harness(state({ product_id: PRODUCT_ID }), undefined, {
        ...g,
        members: g.members.slice(1),
      });
      expect((await runProductSync(job(), deps)).outcome).toBe("unchanged");
      expect(fake.calls).toEqual([]);
      expect(recorded()[0]).toMatchObject({ outcome: "unchanged" });
    });
  });

  describe("when only the stock changed (D87)", () => {
    /**
     * One product over several syncs: the stub stores what each push records
     * the way record_product_sync_result and forget_product_push do, and
     * Shopify is the same fake throughout.
     */
    function shop(first: Partial<SyncState> = {}, firstGroup: GroupSyncState | null = null) {
      const fake = createFakeShopifyAdmin();
      let row = state(first);
      let group = firstGroup;
      let rpcs: string[] = [];
      let lastRecord: Record<string, unknown> | null = null;
      /** What the database answers beside the row (a test may change them). */
      const db = {
        queuedBehind: false,
        forget: null as { code: string; message: string } | null,
      };
      const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
        product_sync_state: () => row,
        product_group_sync_state: () => group,
        record_product_group_push: (args) => {
          const variants = args.variants as { product_id: string; variant_id: string }[];
          group = {
            ...group!,
            shopify_product_id: args.shopify_product_id as string,
            last_pushed_hash: args.pushed_hash as string,
            members: group!.members.map((m) => ({
              ...m,
              variant_id: variants.find((v) => v.product_id === m.product_id)!.variant_id,
            })),
          };
          return {};
        },
        record_product_sync_result: (args) => {
          lastRecord = args;
          if (args.outcome === "pushed") {
            row = {
              ...row,
              shopify_origin: row.shopify_origin ?? "bicii",
              shopify_product_id: args.shopify_product_id as string,
              shopify_variant_id: args.shopify_variant_id as string,
              shopify_inventory_item_id: args.shopify_inventory_item_id as string,
              last_pushed_quantity: args.pushed_quantity as number,
              last_desired_hash: args.desired_hash as string | null,
            };
          }
          return { sync_status: db.queuedBehind ? "pending" : "synced" };
        },
        forget_product_push: () => {
          row = { ...row, last_desired_hash: null };
          return null;
        },
      };
      const deps: IntegrationDeps = {
        supabase: {
          rpc: async (name: string, args: Record<string, unknown>) => {
            rpcs.push(name);
            if (name === "forget_product_push" && db.forget) {
              return { data: null, error: db.forget };
            }
            return { data: answers[name](args), error: null };
          },
        } as unknown as IntegrationDeps["supabase"],
        admin: fake,
        log: pino({ level: "silent" }),
        publicStorageBase: BASE,
      };
      return {
        fake,
        db,
        get row() {
          return row;
        },
        /** What the last sync recorded. */
        get lastRecord() {
          return lastRecord;
        },
        change: (o: Partial<SyncState>) => {
          row = { ...row, ...o };
        },
        changeGroup: (o: Partial<GroupSyncState>) => {
          group = { ...group!, ...o };
        },
        /** One sync: its outcome, the Shopify calls it made and the RPCs it used. */
        sync: async (lastErrorCode: string | null = null) => {
          fake.calls.length = 0;
          rpcs = [];
          const { outcome } = await runProductSync(job(lastErrorCode), deps);
          return { outcome, calls: fake.calls.map((c) => c.kind), rpcs };
        },
      };
    }

    const FULL = ["productSet", "inventorySetQuantities", "publish"];
    /** The short push: the price again, then the quantity. */
    const STOCK = ["variantsBulkUpdate", "inventorySetQuantities"];
    /** Made in Shopify and linked (D84); never synced yet. */
    const LINKED: Partial<SyncState> = {
      shopify_origin: "external",
      handle: null,
      shopify_product_id: IDS.productId,
      shopify_variant_id: IDS.variantId,
    };

    it("sends the price and the quantity, compared with the one pushed last", async () => {
      const s = shop();
      expect((await s.sync()).calls).toEqual(FULL);

      s.change({ available_quantity: 49 });
      expect(await s.sync()).toEqual({
        outcome: "pushed",
        calls: STOCK,
        rpcs: ["product_sync_state", "product_group_sync_state", "record_product_sync_result"],
      });
      expect(s.fake.calls).toMatchObject([
        { variantId: IDS.variantId, price: "12.00" },
        { quantity: 49, compareQuantity: 50 },
      ]);
      expect(s.fake.quantities.get(IDS.inventoryItemId)).toBe(49);
      // The next sync finds nothing to do, and the next sale is as cheap.
      expect(await s.sync()).toMatchObject({ outcome: "unchanged", calls: [] });
      // Units on a paid online order not recorded yet stay held (D262).
      s.change({ unrecorded_online_quantity: 2 });
      expect((await s.sync()).calls).toEqual(STOCK);
      expect(s.fake.quantities.get(IDS.inventoryItemId)).toBe(47);
    });

    it.each<[string, Partial<SyncState>]>([
      ["the price", { sale_price: 13 }],
      ["the name", { name: "Stickers, new name" }],
      ["the description", { description: "New." }],
      ["the photos", { public_photo_paths: ["product/new.jpg"] }],
      ["the brand", { brand: "Other" }],
      ["the SKU", { sku: "STK-1" }],
      ["a frame's grade (D260)", { frame_grade: "B+" }],
      ["the stock location", { shopify_location_id: "gid://shopify/Location/1" }],
      ["Sync now", { last_desired_hash: null }],
      ["no quantity pushed yet", { last_pushed_quantity: null }],
      ["an inventory item not known", { shopify_inventory_item_id: null }],
    ])("sends all of it when something else changed too: %s", async (_what, change) => {
      const s = shop();
      await s.sync();
      s.change({ available_quantity: 49, ...change });
      expect(await s.sync()).toMatchObject({ outcome: "pushed", calls: FULL });
    });

    it("a product taken offline, and put back, is sent whole", async () => {
      const s = shop();
      await s.sync();
      s.change({ effective_online: false });
      expect((await s.sync()).calls).toEqual(["productSet", "inventorySetQuantities"]);
      expect(s.fake.products.get(IDS.productId)?.status).toBe("DRAFT");
      s.change({ effective_online: true });
      expect((await s.sync()).calls).toEqual(FULL);
    });

    it("a product made in Shopify: its price and quantity, never the product (D84)", async () => {
      const s = shop(LINKED);
      s.fake.seedProduct(IDS, 3);
      expect((await s.sync()).calls).toEqual(STOCK);
      s.change({ available_quantity: 49 });
      expect(await s.sync()).toMatchObject({
        calls: STOCK,
        rpcs: expect.not.arrayContaining(["forget_product_push"]),
      });
      s.change({ available_quantity: 48, sale_price: 13 });
      expect(await s.sync()).toMatchObject({
        calls: STOCK,
        rpcs: expect.arrayContaining(["forget_product_push"]),
      });
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("13.00");
    });

    it.each<[string, Partial<SyncState>]>([
      ["made in BICII", {}],
      ["made in Shopify", LINKED],
    ])("a price typed in Shopify is put back by the next sale: %s", async (_what, first) => {
      const s = shop(first);
      s.fake.seedProduct(IDS, 3, "bicii-p-000032");
      await s.sync();
      s.fake.variants.get(IDS.variantId)!.price = "1.20";
      s.change({ available_quantity: 49 });
      expect(await s.sync()).toMatchObject({ outcome: "pushed", calls: STOCK });
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("12.00");
      expect(s.fake.quantities.get(IDS.inventoryItemId)).toBe(49);
    });

    it("a member of a group: its own quantity, until the group or its price changes (D243)", async () => {
      const member = (id: string, sku: string, price: number) => ({
        product_id: id,
        short_id: sku,
        sku,
        option_value: sku,
        price,
        variant_id: null,
        inventory_item_id: null,
        effective_online: true,
        photo_paths: [],
      });
      const s = shop(
        { handle: "bicii-g-000001", sku: "A" },
        {
          group_id: "a1000000-0000-4000-8000-000000000001",
          short_id: "G-000001",
          handle: "bicii-g-000001",
          name: "Retro saddle",
          description: null,
          brand: null,
          option_name: "Colour",
          shopify_product_id: null,
          last_pushed_hash: null,
          members: [
            member(PRODUCT_ID, "A", 12),
            member("d1000000-0000-4000-8000-000000000007", "B", 14),
          ],
        },
      );
      // The first push learns the variants' ids, which the second one sends.
      expect((await s.sync()).calls).toEqual(FULL);
      expect((await s.sync()).calls).toEqual(FULL);

      // Its own price goes with its quantity; the other member is left alone.
      const own = s.row.shopify_variant_id!;
      const other = [...s.fake.variants.keys()].find((id) => id !== own)!;
      s.fake.variants.get(own)!.price = "1.20";
      s.fake.variants.get(other)!.price = "1.40";
      s.change({ available_quantity: 49 });
      expect((await s.sync()).calls).toEqual(STOCK);
      expect(s.fake.variants.get(own)?.price).toBe("12.00");
      expect(s.fake.variants.get(other)?.price).toBe("1.40");
      s.changeGroup({ name: "Retro saddle, wide" });
      s.change({ available_quantity: 48 });
      expect((await s.sync()).calls).toEqual(FULL);
      // Sync now on a member: its price and quantity, and the publish.
      s.fake.variants.get(own)!.price = "1.20";
      s.change({ last_desired_hash: null });
      expect((await s.sync()).calls).toEqual([...STOCK, "publish"]);
      expect(s.fake.variants.get(own)?.price).toBe("12.00");
    });

    it("waits for an online order, then waits once and overwrites when Shopify's count moved (D83)", async () => {
      const s = shop();
      await s.sync();
      s.change({ available_quantity: 49, orders_in_flight: true });
      expect(await s.sync()).toMatchObject({ outcome: "deferred", calls: [] });

      s.change({ orders_in_flight: false });
      s.fake.simulateCheckout(IDS.inventoryItemId, 3);
      expect(await s.sync()).toMatchObject({ outcome: "deferred", calls: STOCK });
      expect(await s.sync("shopify_quantity_changed")).toMatchObject({
        outcome: "pushed",
        calls: [...STOCK, "inventorySetQuantities"],
      });
      expect(s.fake.calls.slice(1).map((c) => c.compareQuantity)).toEqual([50, null]);
      expect(s.fake.quantities.get(IDS.inventoryItemId)).toBe(49);
      expect((await s.sync()).outcome).toBe("unchanged");
    });

    it.each<
      [string, InstanceType<typeof ShopifyError>, "variantsBulkUpdate" | "inventorySetQuantities"]
    >([
      ["a price", new ShopifyError("shopify_unavailable", true, "No."), "variantsBulkUpdate"],
      [
        "a quantity",
        new ShopifyError("shopify_unavailable", true, "No."),
        "inventorySetQuantities",
      ],
      [
        "a price refused",
        new ShopifyError("shopify_user_error", false, "No."),
        "variantsBulkUpdate",
      ],
      [
        "a quantity refused",
        new ShopifyError("shopify_user_error", false, "No."),
        "inventorySetQuantities",
      ],
    ])("after %s that failed, a retry follows and sends all of it", async (_what, error, call) => {
      const s = shop();
      await s.sync();
      s.change({ available_quantity: 49 });
      s.fake.failNext(error, call);
      expect(await s.sync()).toMatchObject({
        outcome: "failed",
        calls: STOCK.slice(0, STOCK.indexOf(call) + 1),
      });
      // Refused for good or not: the whole product is always worth one try.
      expect(s.lastRecord).toMatchObject({ outcome: "failed", retriable: true });
      expect(await s.sync(error.code)).toMatchObject({ outcome: "pushed", calls: FULL });
      expect(s.fake.quantities.get(IDS.inventoryItemId)).toBe(49);
    });

    it("a whole product that Shopify refuses is not tried again by itself", async () => {
      const s = shop();
      s.fake.failNext(new ShopifyError("shopify_user_error", false, "No."), "productSet");
      expect((await s.sync()).outcome).toBe("failed");
      expect(s.lastRecord).toMatchObject({ outcome: "failed", retriable: false });
    });

    it("after a publish that failed, a sale does not hide it: all of it is sent (A-09)", async () => {
      const s = shop();
      await s.sync();
      s.change({ name: "Stickers, new name" });
      s.fake.failNext(
        new ShopifyError("shopify_unavailable", true, "Shopify is unreachable."),
        "publish",
      );
      expect(await s.sync()).toMatchObject({ outcome: "failed", calls: FULL });
      s.change({ available_quantity: 49 });
      expect(await s.sync("shopify_unavailable")).toMatchObject({ outcome: "pushed", calls: FULL });
    });

    it.each<[string, Partial<SyncState>, string[]]>([
      ["made in BICII", {}, FULL],
      ["made in Shopify", LINKED, STOCK],
    ])("a push that stopped half way is sent again whole: %s", async (_what, first, whole) => {
      const s = shop(first);
      s.fake.seedProduct(IDS, 0, "bicii-p-000032");
      await s.sync();
      s.change({ sale_price: 13 });
      s.fake.failNext(
        new ShopifyError("shopify_unavailable", true, "Shopify is unreachable."),
        "inventorySetQuantities",
      );
      expect((await s.sync()).outcome).toBe("failed");
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("13.00");
      // The price goes back before the retry, and one is sold: with the old
      // hash that would look like a stock change, and 13.00 would stay.
      s.change({ sale_price: 12, available_quantity: 49 });
      expect((await s.sync("shopify_unavailable")).calls).toEqual(whole);
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("12.00");
    });

    it.each<[string, Partial<SyncState>, "upsertProduct" | "updateVariantPrice", string[]]>([
      ["made in BICII", {}, "upsertProduct", FULL],
      ["made in Shopify", LINKED, "updateVariantPrice", STOCK],
    ])("so is one that Shopify took without answering: %s", async (_what, first, call, whole) => {
      const s = shop(first);
      s.fake.seedProduct(IDS, 0, "bicii-p-000032");
      await s.sync();
      s.change({ sale_price: 13 });
      const send = s.fake[call] as (...args: unknown[]) => Promise<unknown>;
      Object.assign(s.fake, {
        [call]: async (...args: unknown[]) => {
          Object.assign(s.fake, { [call]: send });
          await send(...args);
          throw new ShopifyError("shopify_unavailable", true, "Shopify did not answer in time.");
        },
      });
      expect((await s.sync()).outcome).toBe("failed");
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("13.00");
      // As above: nothing but the quantity seems to differ, and all of it goes.
      s.change({ sale_price: 12, available_quantity: 49 });
      expect((await s.sync("shopify_unavailable")).calls).toEqual(whole);
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("12.00");
    });

    it("Sync now pressed while the quantity is on its way still sends all of it next", async () => {
      const s = shop();
      await s.sync();
      s.change({ available_quantity: 49 });
      s.db.queuedBehind = true;
      expect(await s.sync()).toMatchObject({ outcome: "pushed", calls: STOCK });
      expect(s.row.last_desired_hash).toBeNull();
      s.db.queuedBehind = false;
      expect((await s.sync()).calls).toEqual(FULL);
    });

    it("pushes all the same while the database cannot forget a push yet", async () => {
      const s = shop();
      s.db.forget = { code: "PGRST202", message: "Could not find the function" };
      await s.sync();
      s.change({ sale_price: 13 });
      expect(await s.sync()).toMatchObject({ outcome: "pushed", calls: FULL });
      expect(s.fake.variants.get(IDS.variantId)?.price).toBe("13.00");
    });
  });
});
