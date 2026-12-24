// @vitest-environment node
/**
 * A save by somebody whose sign-in has ended (src/lib/actions.ts): the
 * sheet that is open gets an answer and keeps what is typed. Leaving for
 * the sign-in page would throw it away.
 */
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/auth/session", () => ({ authorizeStaff: async () => null }));

import { SIGNED_OUT, staffAction } from "@/lib/actions";

describe("a save by somebody who is signed out", () => {
  const handler = vi.fn();
  const action = staffAction(z.object({ note: z.string() }), { name: "test.note" }, handler);

  it("answers a form with what it held", async () => {
    const form = new FormData();
    form.set("note", "Brake bleed");
    await expect(action(null, form)).resolves.toEqual({
      ok: false,
      error: SIGNED_OUT,
      values: { note: "Brake bleed" },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers a sheet's call", async () => {
    await expect(action({ note: "Brake bleed" })).resolves.toMatchObject({
      ok: false,
      error: SIGNED_OUT,
    });
    expect(handler).not.toHaveBeenCalled();
  });
});
