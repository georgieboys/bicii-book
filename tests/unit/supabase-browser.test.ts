// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createBrowserClient = vi.fn();
vi.mock("@supabase/ssr", () => ({
  createBrowserClient: (...args: unknown[]) => createBrowserClient(...args),
}));

// The two public variables are read by name, without src/lib/env.ts and its
// zod check (tests/unit/client-imports.test.ts keeps that out of the
// browser), so the trimming getPublicEnv does is checked here.
describe("getBrowserClient", () => {
  beforeEach(() => {
    vi.resetModules();
    createBrowserClient.mockReset().mockImplementation(() => ({ storage: {} }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reads the project's address and key, without the space a pasted value may have", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", " http://127.0.0.1:54321\n");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key ");
    const { getBrowserClient } = await import("@/lib/supabase/browser");
    const client = getBrowserClient();
    expect(createBrowserClient).toHaveBeenCalledWith(
      "http://127.0.0.1:54321",
      "anon-key",
      expect.objectContaining({ global: { fetch: expect.any(Function) } }),
    );
    // One client for the page, whoever asks.
    expect(getBrowserClient()).toBe(client);
    expect(createBrowserClient).toHaveBeenCalledTimes(1);
  });
});
