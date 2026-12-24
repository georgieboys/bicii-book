/** The sign-in page's code step, kept on the device while its code is good (src/lib/auth/code-step.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

let jar = new Map<string, { value: string; options: Record<string, unknown> }>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) =>
      void jar.set(name, { value, options }),
  }),
}));

import { dropCodeStep, keepCodeStep, keptCodeStep } from "@/lib/auth/code-step";

const step = { email: "wendy@example.test", sentAt: 1798120000000 };
const cookie = () => [...jar.values()][0];

beforeEach(() => {
  jar = new Map();
});
afterEach(() => vi.unstubAllEnvs());

describe("the kept code step", () => {
  it("comes back as it was left", async () => {
    await expect(keptCodeStep()).resolves.toBeNull();
    await keepCodeStep(step);
    await expect(keptCodeStep()).resolves.toEqual(step);
  });

  it("lasts as long as the code, for the sign-in page and the server alone", async () => {
    await keepCodeStep(step);
    expect(cookie().options).toMatchObject({ maxAge: 600, path: "/login", httpOnly: true });
  });

  it("works inside the Shopify admin, as the session does", async () => {
    vi.stubEnv("VERCEL", "1");
    await keepCodeStep(step);
    expect(cookie().options).toMatchObject({ secure: true, sameSite: "none", partitioned: true });
  });

  it("is gone once dropped", async () => {
    await keepCodeStep(step);
    await dropCodeStep();
    expect(cookie().options).toMatchObject({ maxAge: 0 });
    await expect(keptCodeStep()).resolves.toBeNull();
  });

  it("is nothing when it cannot be read", async () => {
    await keepCodeStep(step);
    for (const value of ["{", "null", '{"email":"x"}', '{"email":"not an address","sentAt":1}']) {
      cookie().value = value;
      await expect(keptCodeStep()).resolves.toBeNull();
    }
  });
});
