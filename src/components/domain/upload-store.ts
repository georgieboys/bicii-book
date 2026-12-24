import type { ActionResult } from "@/lib/actions";
import type { PhotoTarget } from "@/lib/attachments";
import type { ToastOptions } from "@/components/ui/toast";
import { MAX_UPLOAD_LINKS } from "@/lib/images";

import { PhotoRejected, type PreparedPhoto } from "./prepare-photo";

/**
 * The photo upload queue behind every CaptureButton (ADR-001 A7), one per
 * staff app, outliving the screen that started an upload: it lives in
 * PhotoUploadsProvider in the staff layout, next to the toasts. Each
 * picked or captured photo goes through
 *
 *   preparing  decode, orient, downscale, re-encode (prepare-photo.ts)
 *   uploading  the server mints a signed upload URL for a new attachment
 *              id (one request for all of a record's waiting photos); the
 *              browser uploads straight to Storage, with progress
 *   saving     the server records it (record_attachment checks the object)
 *   done       recorded; the record's page refreshes once its queue drains
 *              (not once per photo: every refresh re-signs every photo)
 *
 * Nothing is lost silently. A failure keeps the photo (in memory, with its
 * preview) on its tile, with Retry and Discard, whenever its record is on
 * screen, now or after coming back to it; one toast per record ("3 photos
 * not saved", Retry all) updates in place and is never pushed out by other
 * toasts; the header says how many photos are unsaved, on every screen,
 * and links back; closing or reloading the tab while any photo is unsaved
 * asks first. Retry resumes at the failed step: an upload that landed is
 * never repeated (only recording is retried, which is replay-safe), unless
 * the server says the object is missing.
 */

export type UploadStatus = "preparing" | "uploading" | "saving" | "done" | "failed";

export type PendingUpload = {
  key: string;
  /** "New photo 3": camera captures are all called image.jpg. */
  label: string;
  /** `{entityType}:{entityId}` of the record it is for. */
  targetKey: string;
  target: PhotoTarget;
  /** Object URL of the picked file, for the optimistic thumbnail. */
  previewUrl: string;
  status: UploadStatus;
  /** 0..1 while uploading. */
  progress: number;
  error: string | null;
  /** False when retrying cannot help (not a photo, refused by Storage). */
  retryable: boolean;
  attachmentId: string | null;
};

export type UploadTargetInfo = {
  attachmentId: string;
  bucket: string;
  path: string;
  token: string;
  mediaType: PreparedPhoto["mediaType"];
};

type StorageError = { message?: string; statusCode?: string; status?: number };

/** What the queue needs from the outside world (injected, so it is testable). */
export type UploadDeps = {
  preparePhoto: (file: File) => Promise<PreparedPhoto>;
  prepareUploads: (
    input: PhotoTarget & { mediaTypes: PreparedPhoto["mediaType"][] },
  ) => Promise<ActionResult<UploadTargetInfo[]>>;
  upload: (
    target: UploadTargetInfo,
    blob: Blob,
    onProgress: (fraction: number) => void,
  ) => Promise<{ error: StorageError | null }>;
  recordPhoto: (
    input: PhotoTarget & {
      attachmentId: string;
      path: string;
      mediaType: PreparedPhoto["mediaType"];
      byteSize: number | null;
      width: number | null;
      height: number | null;
    },
  ) => Promise<ActionResult<unknown>>;
  createPreview: (file: File) => string;
  revokePreview: (url: string) => void;
  newKey: () => string;
  now: () => number;
};

/** How the queue talks to staff and the page (set by the provider once mounted). */
export type UploadUi = {
  toast: (options: ToastOptions) => void;
  dismissToast: (key: string) => void;
  /** Re-render the current page (router.refresh). */
  refresh: () => void;
};

/** A signed upload URL, and when it was asked for. */
type Link = UploadTargetInfo & { mintedAt: number };

/** The links one request asked for, for the photos of one record. */
type LinkBatch = {
  links: Promise<Link[]>;
  mintedAt: number;
  /** How many it asked for, and how many photos have come for theirs. */
  size: number;
  taken: number;
};

type Job = {
  file: File;
  prepared?: PreparedPhoto;
  upload?: Link;
  /** The object is in Storage (uploaded, or Storage said it already was). */
  uploaded: boolean;
  running: boolean;
};

/** Signed upload URLs last two hours; mint a new one well before that. */
export const UPLOAD_URL_MAX_AGE_MS = 90 * 60 * 1000;
/** Photos processed at once (decode and upload); Server Actions queue anyway. */
const CONCURRENCY = 2;
/** What preparing makes of every photo the browser can decode. */
const JPEG = "image/jpeg";

/** The server was not reached; the photo goes again by itself (retryUnsent). */
export const NO_CONNECTION =
  "No connection. The photo is kept here and sent when the connection is back.";

class UploadFailed extends Error {
  constructor(
    message: string,
    readonly retryable = true,
  ) {
    super(message);
  }
}

export const targetKeyOf = (t: PhotoTarget) => `${t.entityType}:${t.entityId}`;
const failureToastKey = (targetKey: string) => `photo-uploads:${targetKey}`;
const savedToastKey = (targetKey: string) => `photo-uploads-saved:${targetKey}`;

function storageStatus(error: StorageError): number | null {
  const code = Number(error.statusCode ?? error.status);
  return Number.isFinite(code) && code > 0 ? code : null;
}

function isAlreadyThere(error: StorageError) {
  return storageStatus(error) === 409 || /already exists|duplicate/i.test(error.message ?? "");
}

/** Turns a Storage upload error into what staff are told, and whether Retry can help. */
function uploadFailure(error: StorageError, job: Job): UploadFailed {
  const status = storageStatus(error);
  const message = error.message ?? "";
  if (status === 413 || status === 415 || /mime|content type|too large|size/i.test(message)) {
    return new UploadFailed(
      "Storage did not accept this file. Save it as a JPEG and add it again.",
      false,
    );
  }
  if (status !== null && status >= 400 && status < 500) {
    // The link was refused (expired, say): the next try mints a new one.
    job.upload = undefined;
    return new UploadFailed("The upload link was refused. Retry to get a new one.");
  }
  return new UploadFailed(
    status === null ? NO_CONNECTION : "The upload did not go through. Try again.",
  );
}

export class UploadStore {
  private items: PendingUpload[] = [];
  private readonly jobs = new Map<string, Job>();
  private queue: string[] = [];
  private active = 0;
  private readonly listeners = new Set<() => void>();
  private readonly watchers = new Map<string, number>();
  private readonly counters = new Map<string, number>();
  private readonly batches = new Map<string, LinkBatch>();
  private ui: UploadUi | null = null;

  constructor(private readonly deps: UploadDeps) {}

  // --- external store (useSyncExternalStore) -------------------------------
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getItems = (): readonly PendingUpload[] => this.items;

  setUi(ui: UploadUi | null) {
    this.ui = ui;
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  private patch(key: string, patch: Partial<PendingUpload>) {
    this.items = this.items.map((it) => (it.key === key ? { ...it, ...patch } : it));
    this.emit();
  }

  private item(key: string) {
    return this.items.find((it) => it.key === key);
  }

  /** Photos not yet recorded (uploading or failed), over every record. */
  unsaved(): PendingUpload[] {
    return this.items.filter((it) => it.status !== "done");
  }

  /**
   * A record whose photos are on screen (CaptureButton mounted): its queue
   * draining refreshes the page instead of toasting "saved".
   */
  watch(target: PhotoTarget): () => void {
    const tk = targetKeyOf(target);
    this.watchers.set(tk, (this.watchers.get(tk) ?? 0) + 1);
    return () => {
      const n = (this.watchers.get(tk) ?? 1) - 1;
      if (n > 0) this.watchers.set(tk, n);
      else this.watchers.delete(tk);
    };
  }

  add(target: PhotoTarget, files: File[]) {
    if (files.length === 0) return;
    const tk = targetKeyOf(target);
    const added = files.map((file): PendingUpload => {
      const key = this.deps.newKey();
      const n = (this.counters.get(tk) ?? 0) + 1;
      this.counters.set(tk, n);
      this.jobs.set(key, { file, uploaded: false, running: false });
      this.queue.push(key);
      return {
        key,
        label: `New photo ${n}`,
        targetKey: tk,
        target,
        previewUrl: this.deps.createPreview(file),
        status: "preparing",
        progress: 0,
        error: null,
        retryable: true,
        attachmentId: null,
      };
    });
    this.items = [...this.items, ...added];
    this.emit();
    this.pump();
  }

  retry(key: string) {
    const it = this.item(key);
    if (!it || !this.requeue(it)) return;
    this.notifyFailures(it.targetKey);
    this.pump();
  }

  retryAll(targetKey: string) {
    // All of them first, so that they ask for their upload links together.
    for (const it of this.items) if (it.targetKey === targetKey) this.requeue(it);
    this.notifyFailures(targetKey);
    this.pump();
  }

  /** Once more, every photo that failed for want of a connection, whatever its record. */
  retryUnsent() {
    const again = this.items.filter((it) => it.error === NO_CONNECTION && this.requeue(it));
    for (const tk of new Set(again.map((it) => it.targetKey))) this.notifyFailures(tk);
    this.pump();
  }

  /** Puts a failed photo back in the queue, unless trying again cannot help. */
  private requeue(it: PendingUpload): boolean {
    const job = this.jobs.get(it.key);
    if (!job || job.running || this.queue.includes(it.key)) return false;
    if (it.status !== "failed" || !it.retryable) return false;
    this.patch(it.key, { status: job.prepared ? "uploading" : "preparing", error: null });
    this.queue.push(it.key);
    return true;
  }

  /** Forget a failed photo (staff chose to). */
  discard(key: string) {
    const job = this.jobs.get(key);
    if (job?.running) return;
    const it = this.item(key);
    this.jobs.delete(key);
    this.queue = this.queue.filter((k) => k !== key);
    this.items = this.items.filter((x) => x.key !== key);
    if (it) this.deps.revokePreview(it.previewUrl);
    this.emit();
    if (it) this.notifyFailures(it.targetKey);
  }

  /** Drop saved photos the page now shows itself. */
  forgetShown(attachmentIds: readonly string[]) {
    const gone = this.items.filter(
      (it) => it.status === "done" && it.attachmentId && attachmentIds.includes(it.attachmentId),
    );
    if (gone.length === 0) return;
    for (const it of gone) this.deps.revokePreview(it.previewUrl);
    this.items = this.items.filter((it) => !gone.includes(it));
    this.emit();
  }

  private pump() {
    while (this.active < CONCURRENCY && this.queue.length > 0) {
      const key = this.queue.shift()!;
      this.active++;
      void this.run(key).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private usable(link: { mintedAt: number } | undefined): boolean {
    return link !== undefined && this.deps.now() - link.mintedAt <= UPLOAD_URL_MAX_AGE_MS;
  }

  private async askForLinks(
    target: PhotoTarget,
    mediaTypes: PreparedPhoto["mediaType"][],
  ): Promise<Link[]> {
    const mintedAt = this.deps.now();
    const minted = await this.deps.prepareUploads({ ...target, mediaTypes });
    if (!minted.ok) throw new UploadFailed(minted.error);
    return minted.data.map((link) => ({ ...link, mintedAt }));
  }

  /**
   * The record's request for links that still has one to give; else a new
   * one, for every photo of the record that needs a link now. One that is
   * not prepared yet counts as the JPEG it most likely becomes.
   */
  private batchFor(target: PhotoTarget): LinkBatch {
    const tk = targetKeyOf(target);
    const last = this.batches.get(tk);
    if (last && last.taken < last.size && this.usable(last)) return last;
    const waiting = this.items.filter((it) => {
      if (it.targetKey !== tk || it.status === "failed") return false;
      const job = this.jobs.get(it.key);
      if (!job || job.uploaded || this.usable(job.upload)) return false;
      return (job.prepared?.mediaType ?? JPEG) === JPEG;
    });
    const size = Math.min(waiting.length, MAX_UPLOAD_LINKS);
    const batch: LinkBatch = {
      links: this.askForLinks(target, Array<typeof JPEG>(size).fill(JPEG)),
      mintedAt: this.deps.now(),
      size,
      taken: 0,
    };
    this.batches.set(tk, batch);
    return batch;
  }

  /**
   * A signed upload URL for one photo. Server Actions run one at a time, so
   * a request per photo would keep every other button waiting: a record's
   * photos share one. A link is for one type of file, so a photo that is
   * not a JPEG asks for its own, and so does one the answer left out.
   */
  private async linkFor(target: PhotoTarget, mediaType: PreparedPhoto["mediaType"]): Promise<Link> {
    if (mediaType === JPEG) {
      const batch = this.batchFor(target);
      const mine = batch.taken++;
      try {
        const link = (await batch.links)[mine];
        if (link) return link;
      } catch (error) {
        // Only the photos waiting for it fail; the next one to need a link
        // asks again, Retry included.
        batch.size = 0;
        throw error;
      }
    }
    return (await this.askForLinks(target, [mediaType]))[0];
  }

  private async run(key: string): Promise<void> {
    const job = this.jobs.get(key);
    const it = this.item(key);
    if (!job || !it || job.running) return;
    job.running = true;
    const target = it.target;
    try {
      if (!job.prepared) {
        this.patch(key, { status: "preparing", error: null, progress: 0 });
        job.prepared = await this.deps.preparePhoto(job.file);
      }
      const prepared = job.prepared;

      // A new upload URL only for an object that has not landed: once it
      // is in Storage, only recording is retried.
      if (!job.uploaded && !this.usable(job.upload)) {
        this.patch(key, { status: "uploading", error: null, progress: 0 });
        job.upload = await this.linkFor(target, prepared.mediaType);
        this.patch(key, { attachmentId: job.upload.attachmentId });
      }
      const upload = job.upload!;

      if (!job.uploaded) {
        this.patch(key, { status: "uploading", error: null });
        let result: { error: StorageError | null };
        try {
          result = await this.deps.upload(upload, prepared.blob, (progress) =>
            this.patch(key, { progress }),
          );
        } catch {
          throw new UploadFailed(NO_CONNECTION);
        }
        // Already there: an earlier attempt landed even if its answer was lost.
        if (result.error && !isAlreadyThere(result.error)) {
          const failure = uploadFailure(result.error, job);
          // A refused link: the rest of its request may be refused too.
          if (!job.upload) this.batches.delete(it.targetKey);
          throw failure;
        }
        job.uploaded = true;
      }

      this.patch(key, { status: "saving", progress: 1, error: null });
      const saved = await this.deps.recordPhoto({
        ...target,
        attachmentId: upload.attachmentId,
        path: upload.path,
        mediaType: upload.mediaType,
        byteSize: prepared.blob.size,
        width: prepared.width,
        height: prepared.height,
      });
      if (!saved.ok) {
        // Only a missing object means uploading again; anything else (the
        // server or session was down) retries the record step alone.
        if (saved.code === "attachment_object_missing") job.uploaded = false;
        throw new UploadFailed(saved.error);
      }
      // Saved: drop the photo data; the thumbnail stays until the page shows it.
      job.prepared = undefined;
      this.jobs.delete(key);
      this.patch(key, { status: "done", error: null });
      this.drained(it.targetKey);
    } catch (err) {
      const rejected =
        err instanceof PhotoRejected || (err instanceof UploadFailed && !err.retryable);
      const message =
        err instanceof PhotoRejected || err instanceof UploadFailed
          ? err.message
          : "Something went wrong. The photo is kept here; try again.";
      this.patch(key, { status: "failed", error: message, retryable: !rejected });
      if (rejected) {
        this.ui?.toast({ title: `${it.label} not saved`, description: message, tone: "error" });
      }
      this.notifyFailures(it.targetKey);
      this.drained(it.targetKey);
    } finally {
      job.running = false;
    }
  }

  /** One toast per record for the photos Retry can still save, updated in place. */
  private notifyFailures(targetKey: string) {
    const failed = this.items.filter(
      (it) => it.targetKey === targetKey && it.status === "failed" && it.retryable,
    );
    if (failed.length === 0) {
      this.ui?.dismissToast(failureToastKey(targetKey));
      return;
    }
    const n = failed.length;
    this.ui?.toast({
      key: failureToastKey(targetKey),
      title: n === 1 ? "1 photo not saved" : `${n} photos not saved`,
      description: failed[failed.length - 1].error ?? undefined,
      tone: "error",
      action: { label: n === 1 ? "Retry" : "Retry all", onAction: () => this.retryAll(targetKey) },
    });
  }

  /** When nothing is in flight for a record any more: refresh its page once, or say they saved. */
  private drained(targetKey: string) {
    const busy = this.items.some(
      (it) =>
        it.targetKey === targetKey &&
        (it.status === "preparing" || it.status === "uploading" || it.status === "saving"),
    );
    if (busy) return;
    const saved = this.items.filter((it) => it.targetKey === targetKey && it.status === "done");
    if (saved.length === 0) return;
    if (this.watchers.has(targetKey)) {
      this.ui?.refresh();
    } else {
      this.ui?.toast({
        key: savedToastKey(targetKey),
        title: saved.length === 1 ? "Photo saved" : `${saved.length} photos saved`,
        tone: "success",
      });
    }
  }
}
