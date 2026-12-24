import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/jobs/1" }));
const prepareUploads = vi.fn();
const recordPhoto = vi.fn();
vi.mock("@/app/(staff)/attachments/actions", () => ({
  prepareUploads: (input: unknown) => prepareUploads(input),
  recordPhoto: (input: unknown) => recordPhoto(input),
}));

// The Supabase client only uploads need (75 KB) downloads when a photo
// button is pressed or a photo is picked, not with the page and not only
// once the photo is ready to go.
const BIKE = { entityType: "bike" as const, entityId: "b1000000-0000-4000-8000-000000000001" };
const photo = new File(["x"], "image.jpg", { type: "image/jpeg" });
const uploadToSignedUrl = vi.fn();
/** How often the client was asked for, and whether it can be downloaded. */
let downloads: number;
let online: boolean;
/** Gives the server's answer to prepareUploads: one link. */
let answer: () => Promise<void>;

beforeEach(() => {
  downloads = 0;
  online = true;
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => {};
  uploadToSignedUrl.mockReset().mockResolvedValue({ error: null });
  recordPhoto.mockReset().mockResolvedValue({ ok: true, data: { id: "a" } });
  prepareUploads.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        const link = {
          attachmentId: "a",
          bucket: "media-internal",
          path: "bike/x/a.jpg",
          token: "t1",
          mediaType: "image/jpeg",
        };
        answer = () => act(async () => resolve({ ok: true, data: [link] }));
      }),
  );
  // Each test starts as a page just opened, without the client.
  vi.resetModules();
  vi.doMock("@/lib/supabase/browser", () => {
    downloads++;
    if (!online) throw new Error("Failed to load chunk");
    return { getBrowserClient: () => ({ storage: { from: () => ({ uploadToSignedUrl }) } }) };
  });
});

async function open() {
  const { ToastProvider } = await import("@/components/ui/toast");
  const { PhotoUploadsProvider } = await import("@/components/domain/photo-uploads");
  const { CaptureButton } = await import("@/components/domain/capture-button");
  render(
    <ToastProvider>
      <PhotoUploadsProvider>
        <CaptureButton target={BIKE} />
      </PhotoUploadsProvider>
    </ToastProvider>,
  );
}

const pick = (input: HTMLElement) => fireEvent.change(input, { target: { files: [photo] } });
const linkAsked = () => waitFor(() => expect(prepareUploads).toHaveBeenCalledTimes(1));
const saved = () => waitFor(() => expect(recordPhoto).toHaveBeenCalledTimes(1));

// Every test loads the page's files anew, which takes a busy machine a while.
describe("CaptureButton and the upload client", { timeout: 30_000 }, () => {
  it.each(["Take photo", "Choose photos"])("%s downloads it when pressed, once", async (name) => {
    await open();
    const input = screen.getByLabelText(name);
    expect(downloads).toBe(0);

    fireEvent.click(input);
    await waitFor(() => expect(downloads).toBe(1));
    expect(prepareUploads).not.toHaveBeenCalled();

    pick(input);
    await linkAsked();
    await answer();
    await saved();
    expect(uploadToSignedUrl).toHaveBeenCalledExactlyOnceWith("bike/x/a.jpg", "t1", photo, {
      contentType: "image/jpeg",
    });
    expect(downloads).toBe(1);
  });

  it("downloads it with a photo picked before the page was ready, while the link is asked for", async () => {
    await open();
    pick(screen.getByLabelText("Take photo"));
    await linkAsked();
    await waitFor(() => expect(downloads).toBe(1));
    expect(uploadToSignedUrl).not.toHaveBeenCalled();
    await answer();
    await saved();
  });

  it("an early download that failed is started again with the photo", async () => {
    online = false;
    await open();
    const input = screen.getByLabelText("Take photo");
    fireEvent.click(input);
    await waitFor(() => expect(downloads).toBe(1));

    online = true;
    pick(input);
    await linkAsked();
    await waitFor(() => expect(downloads).toBe(2));
    await answer();
    await saved();
    expect(uploadToSignedUrl).toHaveBeenCalledTimes(1);
  });
});
