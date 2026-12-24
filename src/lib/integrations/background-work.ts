import "server-only";

import type { Logger } from "pino";

import { NOTICE_RUN_BUDGET_MS } from "@/lib/appointment-notices";
import { getServerEnv } from "@/lib/env";
import { child } from "@/lib/logger";
import { newRequestId } from "@/lib/request-id";
import { createServiceClient } from "@/lib/supabase/service";

import { adventureSteps } from "./adventures/work-cron";
import { sendDueAppointmentNotices } from "./notifications/appointments";
import { lastClaimAt, RUNNER_MAX_DURATION_MS } from "./shopify/config";
import {
  bearerMatches,
  JOBS_PER_RUN,
  SHOPIFY_FEE_BUDGET_MS,
  SHOPIFY_FEES_PER_RUN,
  STRIPE_FEE_BUDGET_MS,
  STRIPE_FEES_PER_RUN,
} from "./shopify/cron";
import { defaultDeps } from "./shopify/deps";
import { sweepShopifyFees } from "./shopify/fees";
import { runDueJobs } from "./shopify/queue";
import { defaultStripeDeps } from "./stripe/deps";
import { sweepStripeFees } from "./stripe/fees";

/**
 * GET /api/cron/work: the Admin's one Vercel cron (vercel.json, every
 * minute; D87, ADR-020 note of 2026-12-24). It asks Postgres one question,
 * what is due (public.background_work_due), and runs only those steps, so a
 * quiet minute costs one database call and a stock change reaches the online
 * shop within about a minute.
 *
 *   401  CRON_SECRET is set and the bearer is missing or wrong
 *   200  { due, ran: each step's own summary, failed: [] }
 *   500  the same with the failed steps named; every other step still ran
 *
 * Without CRON_SECRET only the booking emails run, for anyone who asks: they
 * send only what Postgres already queued, each once (D163d). Everything else
 * stays closed.
 *
 * No answer to the question (it failed, or the app is live before its
 * migration): every step runs, as the three separate crons did.
 *
 * A run may take up to 300 seconds when many Shopify jobs wait, and Vercel
 * starts the next one a minute after it all the same. That run finds a job
 * locked by this one and leaves the queue alone; emails, feeds and ride
 * files are claimed under a lease, so no row is worked on twice; payments
 * and fee reads can be repeated safely and are over within the minute.
 */

/** The steps in the order a run starts them; public.background_work_due names all but the clean-ups. */
export const WORK_STEPS = [
  "booking_emails",
  "adventure_emails",
  "jobs",
  "stripe_fees",
  "shopify_fees",
  "payments",
  "feeds",
  "old_messages",
  "unused_signatures",
  "removed_files",
  "files",
] as const;

export type WorkStep = (typeof WORK_STEPS)[number];

/** Does a step's work, starting nothing new after `until` (epoch ms). */
export type RunStep = (until: number, correlationId: string) => Promise<unknown>;

/** The fee sweeps run every five minutes (D273, D274). */
export const FEE_EVERY_MINUTES = 5;

/**
 * The clean-ups run once an hour, in this minute (not a fee minute), one
 * batch each: what they delete is 30 days (D203), 7 days (D236) or a day
 * (D230) old, so an hour more or less does not matter.
 */
export const CLEAN_UP_MINUTE = 7;
const CLEAN_UPS: readonly WorkStep[] = ["old_messages", "unused_signatures", "removed_files"];

/** A ride file may start until a minute before the function is stopped. */
export const FILES_BUDGET_MS = RUNNER_MAX_DURATION_MS - 60_000;

/** Removed ride files that leave Storage in one hourly run (the database function's own cap). */
const REMOVED_FILES_PER_RUN = 200;

const STEPS: Record<WorkStep, RunStep> = {
  booking_emails: (until, cid) => sendDueAppointmentNotices(cid, until),
  adventure_emails: async (until, cid) => adventureSteps(cid).emails(until),
  jobs: async (until, cid) =>
    runDueJobs({ limit: JOBS_PER_RUN, claimUntil: until }, defaultDeps(cid)),
  stripe_fees: async (until, cid) =>
    sweepStripeFees(defaultStripeDeps(cid), { max: STRIPE_FEES_PER_RUN, deadlineMs: until }),
  shopify_fees: async (until, cid) =>
    sweepShopifyFees(defaultDeps(cid), { max: SHOPIFY_FEES_PER_RUN, deadlineMs: until }),
  payments: async (until, cid) => adventureSteps(cid).payments(until),
  feeds: async (until, cid) => adventureSteps(cid).feeds(until),
  old_messages: async (_until, cid) => adventureSteps(cid).oldMessages(),
  unused_signatures: async (_until, cid) => adventureSteps(cid).unusedSignatures(),
  removed_files: async (_until, cid) => adventureSteps(cid).removedFiles(REMOVED_FILES_PER_RUN),
  files: async (until, cid) => adventureSteps(cid).files(until),
};

/** The names of the due steps; throws when Postgres cannot say. */
async function askWhatIsDue(fees: boolean, correlationId: string): Promise<readonly string[]> {
  // No livemode while Stripe is off: no Stripe fee is due then.
  const livemode = fees ? defaultStripeDeps(correlationId).gateway?.livemode : undefined;
  const { data, error } = await createServiceClient({ correlationId }).rpc("background_work_due", {
    p_fees: fees,
    p_livemode: livemode,
  });
  if (error || !Array.isArray(data)) {
    throw Object.assign(new Error("background_work_due failed"), { code: error?.code });
  }
  return data;
}

export type BackgroundWorkDeps = {
  secret: string | undefined;
  /** What Postgres says is due (`fees`: ask about the fee sweeps too). */
  due: (fees: boolean, correlationId: string) => Promise<readonly string[]>;
  steps: Record<WorkStep, RunStep>;
  log: Pick<Logger, "info" | "warn" | "error">;
  /** The clock (tests pass a fake one). */
  now: () => number;
};

function respond(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** An error's class and code: never its message, which can quote data. */
function errorFields(err: unknown): { error: string; code: string | null } {
  const e = err as { name?: string; code?: string } | null;
  return { error: e?.name ?? "Error", code: e?.code ?? null };
}

export async function handleBackgroundWork(
  request: Request,
  overrides: Partial<BackgroundWorkDeps> = {},
): Promise<Response> {
  const now = overrides.now ?? Date.now;
  const startedAt = now();
  const correlationId = newRequestId();
  const secret = "secret" in overrides ? overrides.secret : getServerEnv().CRON_SECRET;
  const ask = overrides.due ?? askWhatIsDue;
  const steps = overrides.steps ?? STEPS;
  const log = overrides.log ?? child(correlationId, { route: "cron", job: "work" });

  if (secret && !bearerMatches(request.headers.get("authorization"), secret)) {
    log.warn({ status: 401 }, "background work refused a bad bearer");
    return respond(401, { error: "unauthorized" });
  }

  // The minute the run began: earlier steps must not move it past a slot.
  const minute = new Date(startedAt).getUTCMinutes();
  const fees = minute % FEE_EVERY_MINUTES === 0;

  /** Null: Postgres could not say, so every step is tried. */
  let due: readonly string[] | null = null;
  if (secret) {
    try {
      due = await ask(fees, correlationId);
    } catch (err) {
      log.warn(errorFields(err), "could not ask what is due; running every step");
    }
  } else {
    log.warn("CRON_SECRET is not set: only booking emails run");
  }

  const wanted = (step: WorkStep): boolean => {
    if (!secret) return step === "booking_emails";
    if (CLEAN_UPS.includes(step)) return minute === CLEAN_UP_MINUTE;
    if (!fees && (step === "stripe_fees" || step === "shopify_fees")) return false;
    return due === null || due.includes(step);
  };

  const soon = startedAt + NOTICE_RUN_BUDGET_MS;
  const until: Record<WorkStep, number> = {
    booking_emails: soon,
    adventure_emails: soon,
    // A job is claimed only while its worst case still ends before the
    // function is stopped (D87). Without an answer nothing kept another
    // runner's queue out of this run, so it stops claiming within the
    // minute: long runs then never pile up on each other.
    jobs: due === null ? soon : lastClaimAt(startedAt),
    stripe_fees: startedAt + STRIPE_FEE_BUDGET_MS,
    shopify_fees: startedAt + SHOPIFY_FEE_BUDGET_MS,
    payments: soon,
    feeds: soon,
    old_messages: soon,
    unused_signatures: soon,
    removed_files: soon,
    files: startedAt + FILES_BUDGET_MS,
  };

  const ran: Partial<Record<WorkStep, unknown>> = {};
  const failed: WorkStep[] = [];
  const run = async (...inTurn: WorkStep[]): Promise<void> => {
    for (const step of inTurn) {
      if (!wanted(step)) continue;
      try {
        ran[step] = await steps[step](until[step], correlationId);
      } catch (err) {
        failed.push(step);
        log.error({ step, ...errorFields(err) }, "background work step failed");
      }
    }
  };

  // Emails first (a rider or the shop is waiting for one), and nothing ahead
  // of them: the other steps wait on Shopify, Stripe or a feed beside them.
  await Promise.all([
    run("booking_emails"),
    run("adventure_emails"),
    run("jobs"),
    run("stripe_fees"),
    run("shopify_fees"),
    run("payments", "feeds", ...CLEAN_UPS),
  ]);
  // Ride files last and alone: reading one keeps the CPU busy, which could
  // trip a Shopify call's 10-second limit beside it. After a long queue the
  // files are the next run's, which started meanwhile.
  await run("files");

  if (Object.keys(ran).length + failed.length > 0) {
    log.info(
      { due, ran: Object.keys(ran), failed, durationMs: now() - startedAt },
      "background work",
    );
  }
  return respond(failed.length > 0 ? 500 : 200, { due, ran, failed });
}
