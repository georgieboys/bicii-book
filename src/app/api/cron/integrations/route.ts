import { handleCronRequest } from "@/lib/integrations/shopify/cron";

/**
 * Runs due Shopify jobs behind Authorization: Bearer <CRON_SECRET> (D87),
 * by hand: the Vercel cron calls /api/cron/work. proxy.ts does not run
 * here, so a signed-out GET reaches the handler instead of /login.
 */
export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  return handleCronRequest(request);
}
