// @vitest-environment node
/**
 * Showing all of a record's photos to customers (makePhotosPublic): each by
 * the same move as one photo, in one request. One that is gone does not hold
 * up the rest, its reason is the answer, and the page is drawn again once.
 * staffAction is a stand-in that keeps the schema; what the database and
 * Storage do with a move is tests/db/photo-moves.stack.test.ts's business.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { fakeDatabase } from "./fake-database";

vi.mock("server-only", () => ({}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
const supabase = vi.fn();
vi.mock("@/lib/actions", () => ({
  staffAction:
    (schema: z.ZodType, _opts: unknown, handler: (input: unknown, ctx: unknown) => unknown) =>
    async (input: unknown) => {
      try {
        const data = await handler(schema.parse(input), { supabase: supabase(), log: {} });
        return { ok: true, data };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
}));

const { makePhotosPublic } = await import("@/app/(staff)/attachments/actions");

const id = (n: number) => `a1000000-0000-4000-8000-00000000000${n}`;
const buckets = new Map<string, string>();
const copy = vi.fn();

beforeEach(() => {
  refresh.mockReset();
  copy.mockReset().mockResolvedValue({ error: null });
  buckets.clear();
  for (const n of [1, 2]) buckets.set(id(n), "media-internal");
  const { client } = fakeDatabase(({ name, calls }) => {
    if (name === "set_attachment_visibility") {
      const move = calls[0][1] as { attachment_id: string; visibility: string; new_bucket: string };
      expect(move.visibility).toBe("public");
      buckets.set(move.attachment_id, move.new_bucket);
      return {};
    }
    const photo = calls.find(([method]) => method === "eq")![2] as string;
    const bucket = buckets.get(photo);
    return {
      data: bucket && {
        id: photo,
        entity_type: "product",
        storage_bucket: bucket,
        storage_path: `product/p/${photo}.jpg`,
        width: 2048,
        height: 1536,
      },
    };
  });
  const files = { copy, remove: async () => ({ error: null }) };
  supabase.mockReturnValue(Object.assign(client, { storage: { from: () => files } }));
});

describe("makePhotosPublic", () => {
  it("makes every photo public and draws the page once", async () => {
    const result = await makePhotosPublic({ attachmentIds: [id(1), id(2)] });
    expect(result).toEqual({ ok: true, data: null });
    expect([...buckets.values()]).toEqual(["media-public", "media-public"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("moves them side by side, so many photos take no longer than one", async () => {
    // Neither copy is done before both have begun.
    let bothBegun!: (answer: { error: null }) => void;
    const answer = new Promise<{ error: null }>((resolve) => (bothBegun = resolve));
    copy.mockImplementation(() => {
      if (copy.mock.calls.length === 2) bothBegun({ error: null });
      return answer;
    });
    const result = await makePhotosPublic({ attachmentIds: [id(1), id(2)] });
    expect(result).toEqual({ ok: true, data: null });
  });

  it("goes on past a photo that is gone, then says so", async () => {
    const result = await makePhotosPublic({ attachmentIds: [id(9), id(1), id(2)] });
    expect(result).toEqual({
      ok: false,
      error: "That photo no longer exists. Refresh and try again.",
    });
    expect([...buckets.values()]).toEqual(["media-public", "media-public"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
