// @vitest-environment node
/**
 * listPhotos' URLs (src/lib/domain/attachments.ts; audit 2026-10-18): a
 * grid shows a 480 px rendition when Storage resizes images
 * (STORAGE_IMAGE_TRANSFORMS=true), else the original; the viewer always
 * gets the original. A thumbnail Storage cannot sign falls back to the
 * original. A signed URL is used again for half of its five minutes, so a
 * page read again after an action shows the same addresses.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const env: { STORAGE_IMAGE_TRANSFORMS?: "true" } = {};
vi.mock("@/lib/env", () => ({ getServerEnv: () => env }));

const { forgetSignedUrls, listPhotos, recordPhoto } = await import("@/lib/domain/attachments");
import type { ServerSupabase } from "@/lib/supabase/server";

const row = (id: string, bucket: string, path: string) => ({
  id,
  entity_type: "work_order",
  entity_id: "job-1",
  storage_bucket: bucket,
  storage_path: path,
  visibility: bucket === "media-public" ? "public" : "internal",
  caption: null,
  media_type: "image/jpeg",
  width: 2048,
  height: 1536,
  byte_size: 600_000,
  created_at: "2026-10-18T00:00:00Z",
});

/** Tells one signing from the next, as Storage's tokens do. */
let signing = 0;

function supabaseWith({
  thumbFails = false,
  photos = [row("a", "media-internal", "job/a.jpg"), row("b", "media-public", "job/b.jpg")],
} = {}) {
  const signedMany = vi.fn(async (paths: string[]) => {
    signing += 1;
    return {
      data: paths.map((p) => ({
        path: p,
        signedUrl: `https://s/sign/${p}?t=${signing}`,
        error: null,
      })),
      error: null,
    };
  });
  const signedOne = vi.fn(async (path: string, _ttl: number, opts?: { transform?: unknown }) =>
    thumbFails
      ? { data: null, error: { message: "transform failed" } }
      : {
          data: {
            signedUrl: `https://s/render/${path}?t=${signing}&w=${JSON.stringify(opts?.transform)}`,
          },
          error: null,
        },
  );
  const client = {
    rpc: async (name: string) => {
      expect(name).toBe("record_photos");
      return { data: { photos, stray_objects: [] }, error: null };
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUrls: signedMany,
        createSignedUrl: signedOne,
        getPublicUrl: (path: string, opts?: { transform?: unknown }) => ({
          data: {
            publicUrl: opts?.transform
              ? `https://s/render/public/${bucket}/${path}`
              : `https://s/object/public/${bucket}/${path}`,
          },
        }),
      }),
    },
  };
  return { supabase: client as unknown as ServerSupabase, signedMany, signedOne };
}

const target = { entityType: "work_order" as const, entityId: "job-1" };

afterEach(() => {
  delete env.STORAGE_IMAGE_TRANSFORMS;
  signing = 0;
  forgetSignedUrls();
  vi.useRealTimers();
});

describe("listPhotos URLs", () => {
  it("without resizing, the grid gets the original and no rendition is signed", async () => {
    const { supabase, signedOne } = supabaseWith();
    const [a, b] = await listPhotos(supabase, target);
    expect(a).toMatchObject({
      url: "https://s/sign/job/a.jpg?t=1",
      thumbUrl: "https://s/sign/job/a.jpg?t=1",
    });
    expect(b).toMatchObject({
      url: "https://s/object/public/media-public/job/b.jpg",
      thumbUrl: "https://s/object/public/media-public/job/b.jpg",
    });
    expect(signedOne).not.toHaveBeenCalled();
  });

  it("with resizing, the grid gets a 480 px rendition and the viewer the original", async () => {
    env.STORAGE_IMAGE_TRANSFORMS = "true";
    const { supabase, signedOne } = supabaseWith();
    const [a, b] = await listPhotos(supabase, target);
    expect(a.url).toBe("https://s/sign/job/a.jpg?t=1");
    expect(a.thumbUrl).toContain("https://s/render/job/a.jpg");
    expect(a.thumbUrl).toContain('"width":480');
    expect(b.url).toBe("https://s/object/public/media-public/job/b.jpg");
    expect(b.thumbUrl).toBe("https://s/render/public/media-public/job/b.jpg");
    // One signed rendition per private photo; public renditions need no request.
    expect(signedOne).toHaveBeenCalledTimes(1);
  });

  it("falls back to the original when a rendition cannot be signed", async () => {
    env.STORAGE_IMAGE_TRANSFORMS = "true";
    const { supabase } = supabaseWith({ thumbFails: true });
    const [a] = await listPhotos(supabase, target);
    expect(a).toMatchObject({
      url: "https://s/sign/job/a.jpg?t=1",
      thumbUrl: "https://s/sign/job/a.jpg?t=1",
    });
  });
});

describe("a page read again", () => {
  const HALF_LIFE_MS = 150_000;
  const internal = (id: string) => row(id, "media-internal", `job/${id}.jpg`);

  it("shows a photo under the same address for half of its life, then under a new one", async () => {
    vi.useFakeTimers();
    env.STORAGE_IMAGE_TRANSFORMS = "true";
    const { supabase, signedMany, signedOne } = supabaseWith();
    const first = await listPhotos(supabase, target);
    vi.advanceTimersByTime(HALF_LIFE_MS - 1);
    expect(await listPhotos(supabase, target)).toEqual(first);
    expect(signedMany).toHaveBeenCalledTimes(1);
    expect(signedOne).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    const [renewed] = await listPhotos(supabase, target);
    expect(renewed.url).toBe("https://s/sign/job/a.jpg?t=2");
    expect(renewed.thumbUrl).toContain("t=2");
    // The new one lives its own half life.
    vi.advanceTimersByTime(HALF_LIFE_MS - 1);
    expect((await listPhotos(supabase, target))[0]).toEqual(renewed);
  });

  it("asks Storage only for a photo added since", async () => {
    const before = supabaseWith({ photos: [internal("a")] });
    const [a] = await listPhotos(before.supabase, target);
    const after = supabaseWith({ photos: [internal("a"), internal("c")] });
    const photos = await listPhotos(after.supabase, target);
    expect(photos[0]).toEqual(a);
    expect(photos[1].url).toBe("https://s/sign/job/c.jpg?t=2");
    expect(after.signedMany).toHaveBeenCalledExactlyOnceWith(["job/c.jpg"], 300);
  });

  it("asks again for a rendition that could not be signed", async () => {
    env.STORAGE_IMAGE_TRANSFORMS = "true";
    await listPhotos(supabaseWith({ thumbFails: true }).supabase, target);
    const { supabase, signedOne } = supabaseWith();
    expect((await listPhotos(supabase, target))[0].thumbUrl).toContain("https://s/render/");
    expect(signedOne).toHaveBeenCalledTimes(1);
  });

  it("follows a photo made public, and back", async () => {
    const [before] = await listPhotos(supabaseWith({ photos: [internal("a")] }).supabase, target);
    const moved = [row("a", "media-public", "job/a.jpg")];
    const [shown] = await listPhotos(supabaseWith({ photos: moved }).supabase, target);
    expect(shown.url).toBe("https://s/object/public/media-public/job/a.jpg");
    const [back] = await listPhotos(supabaseWith({ photos: [internal("a")] }).supabase, target);
    expect(back.url).toBe(before.url);
  });

  it("keeps the addresses of 500 photos at most, the newest", async () => {
    const many = Array.from({ length: 501 }, (_, i) => internal(`p${i}`));
    await listPhotos(supabaseWith({ photos: many }).supabase, target);
    const { supabase, signedMany } = supabaseWith({ photos: [many[0], many[1], many[500]] });
    await listPhotos(supabase, target);
    expect(signedMany).toHaveBeenCalledExactlyOnceWith(["job/p0.jpg"], 300);
  });
});

describe("recordPhoto", () => {
  it("answers with the photo's id and signs nothing: the record signs its photos when it shows", async () => {
    const rpc = vi.fn(async () => ({
      data: row("a", "media-internal", "work_order/job-1/a.jpg"),
      error: null,
    }));
    const from = vi.fn();
    const supabase = { rpc, storage: { from } } as unknown as ServerSupabase;
    const photo = await recordPhoto(supabase, {
      ...target,
      attachmentId: "a",
      path: "work_order/job-1/a.jpg",
      mediaType: "image/jpeg",
      byteSize: 600_000,
      width: 2048,
      height: 1536,
    });
    expect(photo).toEqual({ id: "a" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      "record_attachment",
      expect.objectContaining({ attachment_id: "a", storage_path: "work_order/job-1/a.jpg" }),
    );
    expect(from).not.toHaveBeenCalled();
  });
});
