import { handleAdventureWork } from "@/lib/integrations/adventures/work-cron";

/**
 * The adventure steps by hand (emails, feeds, ride files, clean-ups; D176,
 * D184). The Vercel cron calls /api/cron/work, which runs them when they are
 * due. Needs CRON_SECRET (fails closed).
 */
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  return handleAdventureWork(request);
}
