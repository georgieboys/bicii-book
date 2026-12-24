import { describe, expect, it, vi } from "vitest";

import {
  NO_CONNECTION,
  UPLOAD_URL_MAX_AGE_MS,
  UploadStore,
  type UploadDeps,
} from "@/components/domain/upload-store";
import type { ToastOptions } from "@/components/ui/toast";

const BIKE = { entityType: "bike" as const, entityId: "b1000000-0000-4000-8000-000000000001" };
const OTHER = { entityType: "bike" as const, entityId: "b1000000-0000-4000-8000-000000000002" };

/** Lets every queued promise settle. */
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(overrides: Partial<UploadDeps> = {}) {
  let clock = 1_000_000;
  let n = 0;
  const deps: UploadDeps = {
    preparePhoto: vi.fn(async (file: File) => ({
      blob: file,
      mediaType: "image/jpeg" as const,
      width: 2048,
      height: 1536,
    })),
    prepareUploads: vi.fn(async () => {
      n++;
      return {
        ok: true as const,
        data: [
          {
            attachmentId: `att-${n}`,
            bucket: "media-internal",
            path: `bike/x/att-${n}.jpg`,
            token: `t${n}`,
            mediaType: "image/jpeg" as const,
          },
        ],
      };
    }),
    upload: vi.fn(async () => ({ error: null })),
    recordPhoto: vi.fn(async () => ({ ok: true as const, data: null })),
    createPreview: () => "blob:preview",
    revokePreview: vi.fn(),
    newKey: (() => {
      let k = 0;
      return () => `k${++k}`;
    })(),
    now: () => clock,
    ...overrides,
  };
  const store = new UploadStore(deps);
  const toasts: ToastOptions[] = [];
  const dismissed: string[] = [];
  const refresh = vi.fn();
  store.setUi({ toast: (t) => toasts.push(t), dismissToast: (k) => dismissed.push(k), refresh });
  return {
    store,
    deps,
    toasts,
    dismissed,
    refresh,
    later: (ms: number) => {
      clock += ms;
    },
  };
}

const file = (name = "image.jpg", type = "image/jpeg") => new File(["x"], name, { type });

/** The server's answer to prepareUploads: a link for every photo asked for, in order. */
function linkEach() {
  let n = 0;
  return vi.fn<UploadDeps["prepareUploads"]>(async ({ mediaTypes }) => ({
    ok: true,
    data: mediaTypes.map((mediaType) => {
      n++;
      const path = `bike/x/att-${n}.${mediaType.replace("image/", "")}`;
      return {
        attachmentId: `att-${n}`,
        bucket: "media-internal",
        path,
        token: `t${n}`,
        mediaType,
      };
    }),
  }));
}

describe("photo upload queue", () => {
  it("saves a batch and refreshes the record's page once, when its queue drains", async () => {
    const { store, refresh, deps } = setup();
    const unwatch = store.watch(BIKE);
    store.add(BIKE, [file(), file(), file()]);
    await settle();
    expect(deps.recordPhoto).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(store.getItems().map((i) => i.status)).toEqual(["done", "done", "done"]);
    expect(store.getItems().map((i) => i.label)).toEqual([
      "New photo 1",
      "New photo 2",
      "New photo 3",
    ]);
    store.forgetShown(["att-1", "att-2", "att-3"]);
    expect(store.getItems()).toEqual([]);
    unwatch();
  });

  it("after leaving the record, says the photos saved instead of refreshing another page", async () => {
    const { store, refresh, toasts } = setup();
    store.add(BIKE, [file(), file()]);
    await settle();
    expect(refresh).not.toHaveBeenCalled();
    expect(toasts.at(-1)).toMatchObject({ title: "2 photos saved", tone: "success" });
  });

  it("when recording fails, Retry records again without uploading the photo again", async () => {
    const recordPhoto = vi
      .fn<UploadDeps["recordPhoto"]>()
      .mockResolvedValueOnce({ ok: false, error: "The database is unavailable." })
      .mockResolvedValue({ ok: true, data: null });
    const { store, deps, later } = setup({ recordPhoto });
    store.add(BIKE, [file()]);
    await settle();
    expect(store.getItems()[0]).toMatchObject({ status: "failed", retryable: true });
    // Even long after the upload URL expired: the object is there, no new one.
    later(UPLOAD_URL_MAX_AGE_MS + 60_000);
    store.retry(store.getItems()[0].key);
    await settle();
    expect(store.getItems()[0].status).toBe("done");
    expect(deps.upload).toHaveBeenCalledTimes(1);
    expect(deps.prepareUploads).toHaveBeenCalledTimes(1);
    expect(recordPhoto).toHaveBeenCalledTimes(2);
  });

  it("uploads again only when the server says the object is missing", async () => {
    const recordPhoto = vi
      .fn<UploadDeps["recordPhoto"]>()
      .mockResolvedValueOnce({
        ok: false,
        error: "The photo did not finish uploading. Try again.",
        code: "attachment_object_missing",
      })
      .mockResolvedValue({ ok: true, data: null });
    const { store, deps } = setup({ recordPhoto });
    store.add(BIKE, [file()]);
    await settle();
    store.retry(store.getItems()[0].key);
    await settle();
    expect(store.getItems()[0].status).toBe("done");
    expect(deps.upload).toHaveBeenCalledTimes(2);
  });

  it("keeps one toast per record for its failed photos, never pushed out, with Retry all", async () => {
    let failing = true;
    const upload = vi.fn(async () =>
      failing ? Promise.reject(new TypeError("Failed to fetch")) : { error: null },
    );
    const { store, toasts, dismissed } = setup({ upload });
    store.add(BIKE, [file(), file(), file()]);
    await settle();
    const failures = toasts.filter((t) => t.key === `photo-uploads:bike:${BIKE.entityId}`);
    expect(failures.map((t) => t.title)).toEqual([
      "1 photo not saved",
      "2 photos not saved",
      "3 photos not saved",
    ]);
    expect(failures.at(-1)).toMatchObject({
      tone: "error",
      description: NO_CONNECTION,
      action: { label: "Retry all" },
    });
    expect(store.unsaved()).toHaveLength(3);

    failing = false;
    failures.at(-1)!.action!.onAction();
    await settle();
    expect(store.unsaved()).toHaveLength(0);
    expect(dismissed).toContain(`photo-uploads:bike:${BIKE.entityId}`);
  });

  it("sends again what failed for want of a connection, not what was refused", async () => {
    let online = false;
    const upload = vi.fn<UploadDeps["upload"]>(async (link) => {
      if (link.path.includes("att-1")) {
        return { error: { message: "jwt expired", statusCode: "400" } };
      }
      return online ? { error: null } : { error: { message: "Failed to fetch" } };
    });
    const { store, dismissed } = setup({ prepareUploads: linkEach(), upload });
    store.add(OTHER, [file()]);
    await settle();
    store.add(BIKE, [file(), file()]);
    await settle();
    expect(store.getItems().map((i) => i.status)).toEqual(["failed", "failed", "failed"]);

    online = true;
    store.retryUnsent();
    await settle();
    expect(store.getItems().map((i) => i.status)).toEqual(["failed", "done", "done"]);
    expect(dismissed).toContain(`photo-uploads:bike:${BIKE.entityId}`);
    expect(store.getItems()[0].error).toBe("The upload link was refused. Retry to get a new one.");
  });

  it("a file Storage refuses is not retried, and says what to do", async () => {
    const upload = vi.fn(async () => ({
      error: { message: "mime type application/octet-stream is not supported", statusCode: "415" },
    }));
    const { store, toasts } = setup({ upload });
    store.add(BIKE, [file("IMG_0001.HEIC")]);
    await settle();
    expect(store.getItems()[0]).toMatchObject({ status: "failed", retryable: false });
    expect(store.getItems()[0].error).toMatch(/JPEG/);
    expect(toasts.find((t) => t.action)).toBeUndefined();
  });

  it("an upload that already landed (409) is not an error", async () => {
    const upload = vi.fn(async () => ({
      error: { message: "The resource already exists", statusCode: "409" },
    }));
    const { store } = setup({ upload });
    store.add(BIKE, [file()]);
    await settle();
    expect(store.getItems()[0].status).toBe("done");
  });

  it("keeps each record's photos apart, and discarding a failure updates its toast", async () => {
    const upload = vi.fn(async () => Promise.reject(new TypeError("offline")));
    const { store, toasts, dismissed } = setup({ upload });
    store.add(BIKE, [file()]);
    store.add(OTHER, [file()]);
    await settle();
    const keys = new Set(toasts.map((t) => t.key));
    expect(keys).toEqual(
      new Set([`photo-uploads:bike:${BIKE.entityId}`, `photo-uploads:bike:${OTHER.entityId}`]),
    );
    const first = store.getItems().find((i) => i.target.entityId === BIKE.entityId)!;
    store.discard(first.key);
    expect(dismissed).toEqual([`photo-uploads:bike:${BIKE.entityId}`]);
    expect(store.unsaved()).toHaveLength(1);
  });
});

describe("upload links", () => {
  /** How many links each request asked for. */
  const asked = (prepareUploads: ReturnType<typeof linkEach>) =>
    prepareUploads.mock.calls.map(([input]) => input.mediaTypes.length);
  const tokens = (deps: UploadDeps) =>
    vi.mocked(deps.upload).mock.calls.map(([target]) => target.token);

  it("asks once for all of a record's waiting photos, and gives each its own", async () => {
    const prepareUploads = linkEach();
    const { store, deps } = setup({ prepareUploads });
    store.add(BIKE, [file(), file(), file(), file(), file(), file()]);
    await settle();
    expect(prepareUploads.mock.calls).toEqual([
      [{ ...BIKE, mediaTypes: Array(6).fill("image/jpeg") }],
    ]);
    expect(tokens(deps)).toEqual(["t1", "t2", "t3", "t4", "t5", "t6"]);
    const ids = ["att-1", "att-2", "att-3", "att-4", "att-5", "att-6"];
    expect(store.getItems().map((i) => i.attachmentId)).toEqual(ids);
    expect(vi.mocked(deps.recordPhoto).mock.calls.map(([input]) => input.attachmentId)).toEqual(
      ids,
    );
  });

  it("asks for at most 20 at a time, and for each record by itself", async () => {
    const prepareUploads = linkEach();
    const { store } = setup({ prepareUploads });
    store.add(
      BIKE,
      Array.from({ length: 25 }, () => file()),
    );
    store.add(OTHER, [file(), file()]);
    await settle();
    expect(asked(prepareUploads)).toEqual([20, 5, 2]);
    expect(prepareUploads.mock.calls.map(([input]) => input.entityId)).toEqual([
      BIKE.entityId,
      BIKE.entityId,
      OTHER.entityId,
    ]);
    expect(store.getItems().every((i) => i.status === "done")).toBe(true);
  });

  it("asks by itself for a photo that stays as it is (HEIC); its spare link goes to the next", async () => {
    const prepareUploads = linkEach();
    const preparePhoto: UploadDeps["preparePhoto"] = async (blob) => ({
      blob,
      mediaType: blob.type as "image/jpeg" | "image/heic",
      width: null,
      height: null,
    });
    const { store, deps } = setup({ prepareUploads, preparePhoto });
    store.add(BIKE, [file(), file("IMG_0001.HEIC", "image/heic"), file()]);
    await settle();
    expect(prepareUploads.mock.calls.map(([input]) => input.mediaTypes)).toEqual([
      ["image/jpeg", "image/jpeg", "image/jpeg"],
      ["image/heic"],
    ]);
    const recorded = vi.mocked(deps.recordPhoto).mock.calls.map(([input]) => input);
    expect(recorded.map((r) => [r.mediaType, r.path.split(".")[1]])).toContainEqual([
      "image/heic",
      "heic",
    ]);
    store.add(BIKE, [file()]);
    await settle();
    expect(asked(prepareUploads)).toEqual([3, 1]);
    expect(new Set(tokens(deps)).size).toBe(4);
    expect(store.getItems().every((i) => i.status === "done")).toBe(true);
  });

  it("a request that fails fails only the photos waiting for it; Retry all asks once more", async () => {
    const prepareUploads = linkEach();
    prepareUploads.mockResolvedValueOnce({ ok: false, error: "The database is unavailable." });
    const { store, toasts } = setup({ prepareUploads });
    store.add(BIKE, [file(), file(), file()]);
    await settle();
    expect(store.getItems().map((i) => i.status)).toEqual(["failed", "failed", "done"]);
    expect(store.getItems()[0].error).toBe("The database is unavailable.");
    expect(asked(prepareUploads)).toEqual([3, 1]);

    const failures = toasts.filter((t) => t.title === "2 photos not saved");
    failures.at(-1)!.action!.onAction();
    await settle();
    expect(store.getItems().map((i) => i.status)).toEqual(["done", "done", "done"]);
    expect(asked(prepareUploads)).toEqual([3, 1, 2]);
  });

  it("does not use a link that has waited over 90 minutes", async () => {
    const prepareUploads = linkEach();
    const upload = vi.fn(async () => {
      queue.later(UPLOAD_URL_MAX_AGE_MS / 2 + 1);
      return { error: null };
    });
    const queue = setup({ prepareUploads, upload });
    queue.store.add(BIKE, [file(), file(), file()]);
    await settle();
    expect(asked(prepareUploads)).toEqual([3, 1]);
    expect(tokens(queue.deps)).toEqual(["t1", "t2", "t4"]);
  });

  it("after a refused link, asks for new ones instead of using the rest of that request", async () => {
    const prepareUploads = linkEach();
    const upload = vi
      .fn<UploadDeps["upload"]>()
      .mockResolvedValueOnce({ error: { message: "jwt expired", statusCode: "400" } })
      .mockResolvedValue({ error: null });
    const { store, deps } = setup({ prepareUploads, upload });
    store.add(BIKE, [file(), file(), file()]);
    await settle();
    expect(store.getItems()[0]).toMatchObject({
      status: "failed",
      error: "The upload link was refused. Retry to get a new one.",
    });
    store.retry(store.getItems()[0].key);
    await settle();
    expect(store.getItems().map((i) => i.status)).toEqual(["done", "done", "done"]);
    expect(tokens(deps)).toEqual(["t1", "t2", "t4", "t5"]);
  });
});
