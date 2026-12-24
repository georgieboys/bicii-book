import { handleBackgroundWork } from "@/lib/integrations/background-work";

/**
 * The Admin's one Vercel cron (vercel.json, every minute): asks Postgres what
 * background work is due and runs only that, behind Authorization: Bearer
 * <CRON_SECRET> (without the secret, only the booking emails; D163d).
 * proxy.ts does not run under /api/cron, so a signed-out GET reaches the
 * handler instead of /login. maxDuration equals RUNNER_MAX_DURATION_MS
 * (src/lib/integrations/shopify/config.ts).
 */
export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  return handleBackgroundWork(request);
}
