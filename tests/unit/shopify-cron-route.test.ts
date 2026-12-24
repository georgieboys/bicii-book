// @vitest-environment node
/**
 * GET /api/cron/integrations (D87): off without CRON_SECRET, refused
 * without the bearer, otherwise one bounded run of due jobs. And the time
 * budget it shares with /api/cron/work (background-work.test.ts) and the
 * Shopify webhooks.
 */
import pino from "pino";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  bearerMatches,
  handleCronRequest,
  JOBS_PER_RUN,
  SHOPIFY_FEE_BUDGET_MS,
  STRIPE_FEE_BUDGET_MS,
} = await import("@/lib/integrations/shopify/cron");
const {
  MAX_JOB_MS,
  RUNNER_MARGIN_MS,
  RUNNER_MAX_DURATION_MS,
  SHOPIFY_CALLS_PER_JOB_MAX,
  SHOPIFY_TIMEOUT_MS,
  lastClaimAt,
} = await import("@/lib/integrations/shopify/config");
const { runDueJobs } = await import("@/lib/integrations/shopify/queue");
const { createFakeShopifyAdmin } = await import("@/lib/integrations/shopify/fake-admin");

const SUMMARY = { claimed: 2, done: 1, failed: 0, needsAttention: 1, deferred: 0 };
const log = pino({ level: "silent" });
const req = (authorization?: string) =>
  new Request("http://localhost:3000/api/cron/integrations", {
    headers: authorization ? { authorization } : {},
  });

describe("handleCronRequest", () => {
  it("503 when CRON_SECRET is not configured, without running anything", async () => {
    const runDue = vi.fn();
    const res = await handleCronRequest(req("Bearer x"), { secret: undefined, runDue, log });
    expect(res.status).toBe(503);
    expect(runDue).not.toHaveBeenCalled();
  });

  it("401 for a missing, malformed or wrong bearer", async () => {
    const runDue = vi.fn();
    for (const auth of [
      undefined,
      "secret-1",
      "Basic secret-1",
      "Bearer secret-2",
      "Bearer secret-1x",
      "Bearer ",
    ]) {
      const res = await handleCronRequest(req(auth), { secret: "secret-1", runDue, log });
      expect(res.status).toBe(401);
    }
    expect(runDue).not.toHaveBeenCalled();
  });

  it("200 with the run's summary for the right bearer", async () => {
    const runDue = vi.fn(async () => SUMMARY);
    const fees = { recorded: 1, pending: 0, failed: 0, permission: false };
    const sweepFees = vi.fn(async () => fees);
    const shopify = { recorded: 2, pending: 1, failed: 0, permission: false, throttled: false };
    const sweepShopifyFees = vi.fn(async () => shopify);
    const res = await handleCronRequest(req("Bearer secret-1"), {
      secret: "secret-1",
      runDue,
      sweepFees,
      sweepShopifyFees,
      log,
      now: () => 1_800_000_000_000,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ...SUMMARY, stripeFees: fees, shopifyFees: shopify });
    // D274: the Shopify fee sweep runs beside them too, with its own 20 s.
    expect(sweepShopifyFees).toHaveBeenCalledExactlyOnceWith(
      1_800_000_000_000 + SHOPIFY_FEE_BUDGET_MS,
      expect.any(String),
    );
    expect(SHOPIFY_FEE_BUDGET_MS).toBe(20_000);
    // D273: the fee sweep runs beside the jobs and starts nothing after 20 s.
    expect(sweepFees).toHaveBeenCalledExactlyOnceWith(
      1_800_000_000_000 + STRIPE_FEE_BUDGET_MS,
      expect.any(String),
    );
    expect(STRIPE_FEE_BUDGET_MS).toBe(20_000);
    // A job claimed at the last instant still ends 5 s before maxDuration.
    expect(runDue).toHaveBeenCalledExactlyOnceWith(
      { limit: 100, claimUntil: 1_800_000_000_000 + 220_000 },
      expect.any(String),
    );
  });

  it("D273: a failing fee sweep (even one throwing at once) leaves the jobs' summary", async () => {
    for (const sweepFees of [
      vi.fn(async () => {
        throw Object.assign(new Error("x"), { code: "P0001" });
      }),
      vi.fn(() => {
        throw new Error("no env");
      }),
    ]) {
      const res = await handleCronRequest(req("Bearer secret-1"), {
        secret: "secret-1",
        runDue: async () => SUMMARY,
        sweepFees: sweepFees as never,
        sweepShopifyFees: async () => null,
        log,
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ...SUMMARY,
        stripeFees: { error: "failed" },
        shopifyFees: null,
      });
    }
  });

  it("D274: a failing Shopify fee sweep leaves the jobs' and the Stripe sweep's summary", async () => {
    for (const sweepShopifyFees of [
      vi.fn(async () => {
        throw Object.assign(new Error("x"), { code: "P0001" });
      }),
      vi.fn(() => {
        throw new Error("no env");
      }),
    ]) {
      const res = await handleCronRequest(req("Bearer secret-1"), {
        secret: "secret-1",
        runDue: async () => SUMMARY,
        sweepFees: async () => null,
        sweepShopifyFees: sweepShopifyFees as never,
        log,
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ...SUMMARY,
        stripeFees: null,
        shopifyFees: { error: "failed" },
      });
    }
  });

  it("compares the bearer exactly", () => {
    expect(bearerMatches("Bearer a-b", "a-b")).toBe(true);
    expect(bearerMatches("bearer a-b", "a-b")).toBe(false);
    expect(bearerMatches(null, "a-b")).toBe(false);
  });
});

describe("the route modules", () => {
  it("run on Node with a 300 s budget and export only their method", async () => {
    vi.doMock("@/lib/integrations/shopify/cron", () => ({
      handleCronRequest: async () => new Response("cron"),
    }));
    vi.doMock("@/lib/integrations/shopify/webhooks", () => ({
      handleShopifyWebhook: async () => new Response("webhook"),
    }));
    vi.doMock("@/lib/integrations/background-work", () => ({
      handleBackgroundWork: async () => new Response("work"),
    }));
    const work = await import("@/app/api/cron/work/route");
    const cron = await import("@/app/api/cron/integrations/route");
    const webhooks = await import("@/app/api/shopify/webhooks/route");
    // config's budget arithmetic assumes exactly this limit.
    expect(RUNNER_MAX_DURATION_MS).toBe(300_000);
    for (const [route, method, answer] of [
      [work, work.GET, "work"],
      [cron, cron.GET, "cron"],
      [webhooks, webhooks.POST, "webhook"],
    ] as const) {
      expect(route.runtime).toBe("nodejs");
      expect(route.maxDuration * 1000).toBe(RUNNER_MAX_DURATION_MS);
      expect(await (await method(req())).text()).toBe(answer);
    }
    expect(Object.keys(work).sort()).toEqual(["GET", "maxDuration", "runtime"]);
    expect(Object.keys(cron).sort()).toEqual(["GET", "maxDuration", "runtime"]);
    expect(Object.keys(webhooks).sort()).toEqual(["POST", "maxDuration", "runtime"]);
  });
});

describe("the runner's time budget (D87)", () => {
  it("a job's worst case (every Shopify call at its timeout) fits inside maxDuration with the margin", () => {
    expect(MAX_JOB_MS).toBeGreaterThanOrEqual(SHOPIFY_CALLS_PER_JOB_MAX * SHOPIFY_TIMEOUT_MS);
    expect(MAX_JOB_MS + RUNNER_MARGIN_MS).toBeLessThanOrEqual(RUNNER_MAX_DURATION_MS);
    expect(lastClaimAt(0) + MAX_JOB_MS + RUNNER_MARGIN_MS).toBe(RUNNER_MAX_DURATION_MS);
  });

  it("never claims a job that could not finish before maxDuration (fake clock)", async () => {
    let clock = 0;
    const claims: number[] = [];
    const rpc = vi.fn(async (name: string) => {
      if (name === "claim_integration_jobs") {
        claims.push(clock);
        return {
          data: [{ id: `j-${claims.length}`, kind: "shopify_event", integration_event_id: "e" }],
          error: null,
        };
      }
      // process_shopify_event: each job takes a minute of the clock.
      clock += 60_000;
      return { data: [{ event_status: "processed", outcome: "sale_recorded" }], error: null };
    });
    const deps = {
      supabase: { rpc } as never,
      admin: null,
      log,
      publicStorageBase: "http://localhost/storage",
    };
    const summary = await runDueJobs(
      { limit: JOBS_PER_RUN, claimUntil: lastClaimAt(0), now: () => clock },
      deps,
    );
    // Claimed until 3 minutes; at 4 a job's worst case would end past 295 s.
    expect(claims).toEqual([0, 60_000, 120_000, 180_000]);
    expect(summary).toMatchObject({ claimed: 4, done: 4 });
    for (const at of claims)
      expect(at + MAX_JOB_MS + RUNNER_MARGIN_MS).toBeLessThanOrEqual(RUNNER_MAX_DURATION_MS);

    // Past the deadline from the start: nothing is claimed at all.
    clock = lastClaimAt(0) + 1;
    claims.length = 0;
    expect(
      await runDueJobs({ limit: JOBS_PER_RUN, claimUntil: lastClaimAt(0), now: () => clock }, deps),
    ).toMatchObject({ claimed: 0 });
    expect(claims).toEqual([]);
  });

  it("one run finishes 30 waiting product syncs, first pushes at five seconds each", async () => {
    let clock = 0;
    const waiting = Array.from({ length: 30 }, (_, i) => `P-0001${String(i).padStart(2, "0")}`);
    const pushed: string[] = [];
    const rpc = async (name: string, args: Record<string, unknown>) => {
      if (name === "claim_integration_jobs") {
        const id = waiting.shift();
        return { data: id ? [{ id, kind: "product_sync", product_id: id }] : [], error: null };
      }
      if (name === "product_sync_state") {
        const id = args.product_id as string;
        const data = {
          product_id: id,
          short_id: id,
          handle: `bicii-${id.toLowerCase()}`,
          name: id,
          sale_price: 12,
          effective_online: true,
          available_quantity: 2,
          shopify_location_id: "gid://shopify/Location/1",
        };
        return { data, error: null };
      }
      if (name === "product_group_sync_state") return { data: null, error: null };
      // The push's own record (the one with the job) ends it.
      if (args.job_id) {
        pushed.push(args.job_id as string);
        clock += 5_000;
      }
      return { data: {}, error: null };
    };
    const admin = createFakeShopifyAdmin();
    const res = await handleCronRequest(req("Bearer secret-1"), {
      secret: "secret-1",
      log,
      now: () => clock,
      sweepFees: async () => null,
      sweepShopifyFees: async () => null,
      runDue: (options) =>
        runDueJobs(
          { ...options, now: () => clock },
          { supabase: { rpc } as never, admin, log, publicStorageBase: "http://localhost/storage" },
        ),
    });
    expect(await res.json()).toMatchObject({ claimed: 30, done: 30, failed: 0 });
    expect(new Set(pushed).size).toBe(30);
    expect(admin.products.size).toBe(30);
    expect([...admin.quantities.values()]).toEqual(Array(30).fill(2));
    expect(clock).toBe(150_000);
  });
});
