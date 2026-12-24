import { handleAppointmentNoticesRequest } from "@/lib/integrations/notifications/appointments";

/**
 * Booking emails by hand (PLAN D163): sends the alerts and confirmations
 * the database queued, at most 5 a run, none started after 40 seconds
 * (R-100). The Vercel cron calls /api/cron/work, which sends them every
 * minute. proxy.ts does not run under /api/cron, so a signed-out GET
 * reaches the handler instead of /login.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  return handleAppointmentNoticesRequest(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleAppointmentNoticesRequest(request);
}
