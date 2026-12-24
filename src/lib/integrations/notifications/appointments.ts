import "server-only";

import {
  NOTICE_RUN_BUDGET_MS,
  noticeFromRow,
  runAppointmentNotices,
  type AppointmentNoticeRow,
  type NoticeRunSummary,
} from "@/lib/appointment-notices";
import { getServerEnv } from "@/lib/env";
import { emailConfig, sendEmail } from "@/lib/integrations/email/resend";
import { bearerMatches } from "@/lib/integrations/shopify/cron";
import { child } from "@/lib/logger";
import { newRequestId } from "@/lib/request-id";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * The booking email sender (PLAN D163d): claims the booking emails the
 * database queued and sends them through Resend. The Vercel cron runs it
 * every minute through /api/cron/work (../background-work.ts), and first;
 * /api/cron/appointment-notices below stays for a run by hand. Off while
 * RESEND_API_KEY or EMAIL_FROM is unset: the rows wait. Neither route needs
 * a secret for it while CRON_SECRET is unset, because it only sends what
 * the database has already queued, each once; with CRON_SECRET set both ask
 * for it. A run claims at most 5 emails, starts no send after 40 seconds
 * (this route's maxDuration is 60) and releases the emails it did not reach
 * (R-100).
 */
export async function sendDueAppointmentNotices(
  correlationId = newRequestId(),
  deadlineMs = Date.now() + NOTICE_RUN_BUDGET_MS,
): Promise<({ status: "ran" } & NoticeRunSummary) | { status: "off" }> {
  const env = getServerEnv();
  const config = emailConfig(env);
  if (!config) return { status: "off" };
  const supabase = createServiceClient({ correlationId });
  const summary = await runAppointmentNotices(
    {
      claim: async (max) => {
        const { data, error } = await supabase.rpc("claim_appointment_notices", { max_count: max });
        if (error)
          throw Object.assign(new Error("claim_appointment_notices failed"), { code: error.code });
        return ((data ?? []) as AppointmentNoticeRow[]).map(noticeFromRow);
      },
      finish: async (notice, result, message) => {
        const { error } = await supabase.rpc("finish_appointment_notice", {
          notice_id: notice.id,
          claim_token: notice.claimToken,
          result,
          error: message ?? undefined,
        });
        if (error) throw new Error(`finish_appointment_notice failed: ${error.code}`);
      },
      send: async (message) => {
        const result = await sendEmail(config, message);
        return result.ok ? { ok: true } : result;
      },
      adminOrigin: env.ADMIN_ORIGIN ?? null,
      now: Date.now,
    },
    { deadlineMs },
  );
  if (summary.claimed > 0) {
    noticeLog(correlationId).info(summary, "booking emails sent");
  }
  return { status: "ran", ...summary };
}

const noticeLog = (correlationId: string) =>
  child(correlationId, { route: "cron", job: "appointment-notices" });

function respond(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** GET or POST, by hand: send what is due. */
export async function handleAppointmentNoticesRequest(request: Request): Promise<Response> {
  const deadlineMs = Date.now() + NOTICE_RUN_BUDGET_MS;
  const correlationId = newRequestId();
  const log = noticeLog(correlationId);
  const secret = getServerEnv().CRON_SECRET;
  if (secret && !bearerMatches(request.headers.get("authorization"), secret)) {
    log.warn({ status: 401 }, "booking email cron refused a bad bearer");
    return respond(401, { error: "unauthorized" });
  }
  try {
    return respond(200, await sendDueAppointmentNotices(correlationId, deadlineMs));
  } catch (err) {
    log.error({ err }, "booking email cron failed");
    return respond(500, { error: "failed" });
  }
}
