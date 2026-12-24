import "server-only";

import { cookies } from "next/headers";
import { z } from "zod";

import { OTP_EXPIRY_MINUTES } from "@/lib/auth/otp";
import { sessionCookieOptions } from "@/lib/supabase/cookie-options";

/**
 * The sign-in page's code step, kept on this device for as long as its code
 * is good. A phone may drop the app while somebody reads the code in their
 * mail; the page then opened on an empty email field, with no way to use the
 * code. Holds only what the screen had shown: the email typed and when a
 * code was asked for, the same for an address without a login (D70). Read by
 * the server alone, and gone after a sign-in or "Use a different email".
 */
const COOKIE = "bicii-code-step";

const codeStep = z.object({ email: z.email(), sentAt: z.number() });
export type CodeStep = z.output<typeof codeStep>;

async function write(value: string, maxAge: number): Promise<void> {
  // As the session cookie, so that it works inside the Shopify admin too (D275).
  const https = sessionCookieOptions();
  (await cookies()).set(COOKIE, value, {
    httpOnly: true,
    path: "/login",
    maxAge,
    sameSite: https?.sameSite ?? "lax",
    secure: https?.secure,
    partitioned: https?.partitioned,
  });
}

export async function keepCodeStep(step: CodeStep): Promise<void> {
  await write(JSON.stringify(step), OTP_EXPIRY_MINUTES * 60);
}

export async function dropCodeStep(): Promise<void> {
  await write("", 0);
}

/** The step to open the page on, or null: none asked for, or no longer readable. */
export async function keptCodeStep(): Promise<CodeStep | null> {
  try {
    const kept = (await cookies()).get(COOKIE)?.value;
    return kept ? codeStep.parse(JSON.parse(kept)) : null;
  } catch {
    return null;
  }
}
