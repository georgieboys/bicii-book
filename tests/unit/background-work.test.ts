// @vitest-environment node
/**
 * GET /api/cron/work (D87, ADR-020): the Admin's one cron. It asks the
 * database what is due and runs only that, each step on its own, emails
 * first and ride files last; without an answer it runs every step, as the
 * three crons before it did. What "due" means is compared with the claim
 * functions in tests/db/background-work-due.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const env: Record<string, string | undefined> = {};
vi.mock("@/lib/env", () => ({ getServerEnv: () => env }));
const rpc = vi.fn();
const createServiceClient = vi.fn(() => ({ rpc }));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient }));
const stripe = { gateway: { livemode: true } as { livemode: boolean } | null };
vi.mock("@/lib/integrations/stripe/deps", () => ({ defaultStripeDeps: () => stripe }));
const shopify = { admin: "shopify" };
vi.mock("@/lib/integrations/shopify/deps", () => ({ defaultDeps: () => shopify }));
type Work = (...args: unknown[]) => Promise<string>;
const runDueJobs = vi.fn<Work>(async () => "jobs ran");
vi.mock("@/lib/integrations/shopify/queue", () => ({ runDueJobs }));
const sweepStripeFees = vi.fn<Work>(async () => "stripe fees read");
vi.mock("@/lib/integrations/stripe/fees", () => ({ sweepStripeFees }));
const sweepShopifyFees = vi.fn<Work>(async () => "shopify fees read");
vi.mock("@/lib/integrations/shopify/fees", () => ({ sweepShopifyFees }));

const { CLEAN_UP_MINUTE, FEE_EVERY_MINUTES, handleBackgroundWork, WORK_STEPS } =
  await import("@/lib/integrations/background-work");
type Deps = NonNullable<Parameters<typeof handleBackgroundWork>[1]>;
type Step = (typeof WORK_STEPS)[number];

const SECRET = "cron-secret-1";
const CLEAN_UPS: Step[] = ["old_messages", "unused_signatures", "removed_files"];
const FEES: Step[] = ["stripe_fees", "shopify_fees"];

/** An instant in minute `minute` of an hour. */
const at = (minute: number, seconds = 0) => Date.UTC(2026, 11, 24, 3, minute, seconds);

const get = (authorization: string | null = `Bearer ${SECRET}`) =>
  new Request("http://localhost:3000/api/cron/work", {
    headers: authorization ? { authorization } : {},
  });

/** The handler with every step a stub: what ran, until when, and what was logged. */
function cron(o: { due?: Deps["due"]; now?: number; steps?: Partial<Deps["steps"]> } = {}) {
  const until: Partial<Record<Step, number>> = {};
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const due = vi.fn(o.due ?? (async () => []));
  const steps = Object.fromEntries(
    WORK_STEPS.map((step) => [
      step,
      o.steps?.[step] ??
        (async (deadline: number) => {
          until[step] = deadline;
          return `${step} ran`;
        }),
    ]),
  ) as Deps["steps"];
  const deps = {
    secret: SECRET as string | undefined,
    due,
    steps,
    log: log as unknown as Deps["log"],
    now: () => o.now ?? at(11),
  };
  return {
    deps,
    due,
    log,
    until,
    ran: () => WORK_STEPS.filter((step) => step in until),
    run: (request = get()) => handleBackgroundWork(request, deps),
  };
}

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key];
  stripe.gateway = { livemode: true };
  vi.clearAllMocks();
});

describe("who may call it", () => {
  it("401 for a missing, malformed or wrong bearer, before asking or running anything", async () => {
    const c = cron({ due: async () => [...WORK_STEPS] });
    for (const auth of [
      null,
      SECRET,
      `Basic ${SECRET}`,
      "Bearer cron-secret-2",
      `Bearer ${SECRET}x`,
      "Bearer ",
    ]) {
      const res = await c.run(get(auth));
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "unauthorized" });
    }
    expect(c.due).not.toHaveBeenCalled();
    expect(c.ran()).toEqual([]);
  });

  it("without CRON_SECRET sends the booking emails only (D163d), and says why", async () => {
    // The clean-up minute, with everything due: still only the emails.
    const c = cron({ due: async () => [...WORK_STEPS], now: at(CLEAN_UP_MINUTE) });
    c.deps.secret = undefined;
    const res = await c.run(get(null));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      due: null,
      ran: { booking_emails: "booking_emails ran" },
      failed: [],
    });
    expect(c.due).not.toHaveBeenCalled();
    expect(c.log.warn).toHaveBeenCalledExactlyOnceWith(
      "CRON_SECRET is not set: only booking emails run",
    );
  });
});

describe("which steps run", () => {
  it("those that are due, and nothing else", async () => {
    const c = cron({ due: async () => ["feeds", "jobs"] });
    const res = await c.run();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      due: ["feeds", "jobs"],
      ran: { jobs: "jobs ran", feeds: "feeds ran" },
      failed: [],
    });
    expect(c.ran()).toEqual(["jobs", "feeds"]);
  });

  it("a quiet minute asks once, runs nothing and logs nothing", async () => {
    const c = cron();
    expect((await c.run()).status).toBe(200);
    expect(c.due).toHaveBeenCalledOnce();
    expect(c.ran()).toEqual([]);
    for (const line of Object.values(c.log)) expect(line).not.toHaveBeenCalled();
  });

  it("fees every five minutes and clean-ups once an hour, by the minute the run began", async () => {
    const minutes: Record<string, number[]> = {};
    for (let minute = 0; minute < 60; minute++) {
      const c = cron({ due: async () => ["stripe_fees", "shopify_fees"], now: at(minute, 59) });
      // A slow run that ends in the next minute still counts as this one.
      let calls = 0;
      c.deps.now = () => at(minute, 59) + 5_000 * calls++;
      await c.run();
      expect(c.due).toHaveBeenCalledExactlyOnceWith(minute % 5 === 0, expect.any(String));
      for (const step of c.ran()) (minutes[step] ??= []).push(minute);
    }
    const everyFive = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
    expect(FEE_EVERY_MINUTES).toBe(5);
    expect(minutes).toEqual({
      stripe_fees: everyFive,
      shopify_fees: everyFive,
      old_messages: [CLEAN_UP_MINUTE],
      unused_signatures: [CLEAN_UP_MINUTE],
      removed_files: [CLEAN_UP_MINUTE],
    });
    expect(everyFive).not.toContain(CLEAN_UP_MINUTE);
  });

  it("all of them when the database cannot say, logged once", async () => {
    const noAnswer = async () => {
      throw Object.assign(new Error("Could not find the function"), { code: "PGRST202" });
    };
    for (const [minute, left] of [
      [11, [...FEES, ...CLEAN_UPS]],
      [10, CLEAN_UPS],
      [CLEAN_UP_MINUTE, FEES],
    ] as const) {
      const c = cron({ due: noAnswer, now: at(minute) });
      const res = await c.run();
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ due: null, failed: [] });
      expect(c.ran()).toEqual(WORK_STEPS.filter((s) => !(left as readonly Step[]).includes(s)));
      expect(c.log.warn).toHaveBeenCalledExactlyOnceWith(
        { error: "Error", code: "PGRST202" },
        "could not ask what is due; running every step",
      );
    }
  });
});

describe("how they run", () => {
  it("a failing step never stops another; the answer is 500 and names it", async () => {
    const c = cron({
      due: async () => [...WORK_STEPS],
      now: at(10),
      steps: {
        // At once (its configuration), and later (its work).
        booking_emails: () => {
          throw new TypeError("no configuration for rider@example.com");
        },
        jobs: async () => {
          throw Object.assign(new Error("refused"), { code: "42501" });
        },
        payments: async () => {
          throw new Error("Stripe is down");
        },
      },
    });
    const res = await c.run();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.failed.sort()).toEqual(["booking_emails", "jobs", "payments"]);
    expect(c.ran()).toEqual(["adventure_emails", "stripe_fees", "shopify_fees", "feeds", "files"]);
    expect(Object.keys(body.ran).sort()).toEqual([...c.ran()].sort());
    // The class and code only: a message may quote someone's data.
    expect(c.log.error.mock.calls).toEqual(
      expect.arrayContaining([
        [{ step: "booking_emails", error: "TypeError", code: null }, "background work step failed"],
        [{ step: "jobs", error: "Error", code: "42501" }, "background work step failed"],
        [{ step: "payments", error: "Error", code: null }, "background work step failed"],
      ]),
    );
    expect(JSON.stringify(c.log.error.mock.calls)).not.toContain("example.com");
  });

  it("emails start first; ride files start last, once everything else has ended", async () => {
    const events: string[] = [];
    const slow = (step: Step) => async () => {
      events.push(`${step} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push(`${step} ends`);
    };
    const c = cron({
      due: async () => [...WORK_STEPS],
      now: at(CLEAN_UP_MINUTE),
      steps: Object.fromEntries(WORK_STEPS.map((s) => [s, slow(s)])),
    });
    expect((await c.run()).status).toBe(200);
    expect(events.slice(0, 2)).toEqual(["booking_emails starts", "adventure_emails starts"]);
    expect(events.slice(-2)).toEqual(["files starts", "files ends"]);
    // The adventure steps take turns beside the queue.
    const turns = ["payments", "feeds", ...CLEAN_UPS];
    expect(events.filter((e) => turns.includes(e.split(" ")[0]))).toEqual(
      turns.flatMap((s) => [`${s} starts`, `${s} ends`]),
    );
  });

  it("nothing starts too late: emails after 40 s, fees after 20 s, a job after 220 s, a file after 240 s", async () => {
    const started = at(10);
    const all = cron({ due: async () => [...WORK_STEPS], now: started });
    await all.run();
    const seconds = Object.fromEntries(
      Object.entries(all.until).map(([step, until]) => [step, (until - started) / 1000]),
    );
    expect(seconds).toEqual({
      booking_emails: 40,
      adventure_emails: 40,
      jobs: 220,
      stripe_fees: 20,
      shopify_fees: 20,
      payments: 40,
      feeds: 40,
      files: 240,
    });
    // Without an answer nothing says another run has the queue, so this one
    // leaves it within the minute.
    const blind = cron({ due: () => Promise.reject(new Error("no answer")), now: started });
    await blind.run();
    expect((blind.until.jobs! - started) / 1000).toBe(40);
  });
});

describe("the real steps", () => {
  const answers = (due: unknown) =>
    rpc.mockImplementation(async (name: string) => ({
      data:
        name === "background_work_due"
          ? due
          : name.startsWith("purge_")
            ? 3
            : name === "adventure_evidence_objects_to_delete"
              ? []
              : null,
      error: null,
    }));
  const run = (now: number) =>
    handleBackgroundWork(get(), {
      secret: SECRET,
      now: () => now,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Deps["log"],
    });

  it("ask about fees with the Stripe key's mode, or none while Stripe is off", async () => {
    answers([]);
    await run(at(10));
    stripe.gateway = null;
    await run(at(10));
    await run(at(11));
    expect(rpc.mock.calls).toEqual([
      ["background_work_due", { p_fees: true, p_livemode: true }],
      ["background_work_due", { p_fees: true, p_livemode: undefined }],
      ["background_work_due", { p_fees: false, p_livemode: undefined }],
    ]);
  });

  it("run the queue and the fee sweeps with their limits", async () => {
    answers(["jobs", "stripe_fees", "shopify_fees"]);
    const res = await run(at(10));
    expect(await res.json()).toMatchObject({
      ran: {
        jobs: "jobs ran",
        stripe_fees: "stripe fees read",
        shopify_fees: "shopify fees read",
      },
    });
    expect(runDueJobs).toHaveBeenCalledExactlyOnceWith(
      { limit: 100, claimUntil: at(10) + 220_000 },
      shopify,
    );
    const fees = { max: 5, deadlineMs: at(10) + 20_000 };
    expect(sweepStripeFees).toHaveBeenCalledExactlyOnceWith(stripe, fees);
    expect(sweepShopifyFees).toHaveBeenCalledExactlyOnceWith(shopify, fees);
  });

  it("delete one batch each an hour: 1,000 messages, 500 signatures, 200 files", async () => {
    answers([]);
    const res = await run(at(CLEAN_UP_MINUTE));
    expect(await res.json()).toEqual({
      due: [],
      ran: { old_messages: 3, unused_signatures: 3, removed_files: 0 },
      failed: [],
    });
    expect(rpc.mock.calls.slice(1)).toEqual([
      ["purge_unattributed_tracking", { max_rows: 1000 }],
      ["purge_unused_waiver_signatures", { max_rows: 500 }],
      ["adventure_evidence_objects_to_delete", { max_rows: 200 }],
    ]);
  });

  it("an email or feed claim that the database refuses is logged with its code", async () => {
    Object.assign(env, { RESEND_API_KEY: "re_test", EMAIL_FROM: "shop@example.test" });
    const claims = ["booking_emails", "adventure_emails", "feeds"];
    const refused = { code: "57014", message: "canceling statement for rider@example.com" };
    rpc.mockImplementation(async (name: string) =>
      name === "background_work_due"
        ? { data: claims, error: null }
        : { data: null, error: refused },
    );
    const error = vi.fn();
    // The steps themselves read the clock too.
    vi.useFakeTimers({ toFake: ["Date"], now: at(11) });
    try {
      const res = await handleBackgroundWork(get(), {
        secret: SECRET,
        log: { info: vi.fn(), warn: vi.fn(), error } as unknown as Deps["log"],
      });
      expect(res.status).toBe(500);
    } finally {
      vi.useRealTimers();
    }
    expect(error.mock.calls).toHaveLength(claims.length);
    expect(error.mock.calls).toEqual(
      expect.arrayContaining(
        claims.map((step) => [
          { step, error: "Error", code: "57014" },
          "background work step failed",
        ]),
      ),
    );
  });

  it("a refusal, and an answer that is not a list, count as no answer", async () => {
    for (const answer of [
      { data: null, error: { code: "PGRST202", message: "Could not find the function" } },
      { data: null, error: null },
    ]) {
      rpc.mockReset();
      runDueJobs.mockClear();
      rpc.mockResolvedValue(answer);
      expect(await (await run(at(11))).json()).toMatchObject({ due: null });
      expect(runDueJobs).toHaveBeenCalledOnce();
    }
  });
});
