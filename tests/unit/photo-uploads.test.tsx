/**
 * A photo taken without a connection goes by itself once there is one
 * (PhotoUploadsProvider; the queue itself is in upload-store.test.ts).
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prepareUploads = vi.fn();
const recordPhoto = vi.fn();
vi.mock("@/app/(staff)/attachments/actions", () => ({
  prepareUploads: (...args: unknown[]) => prepareUploads(...args),
  recordPhoto: (...args: unknown[]) => recordPhoto(...args),
}));
vi.mock("@/lib/supabase/browser", () => ({
  getBrowserClient: () => ({
    storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) },
  }),
}));
vi.mock("@/components/domain/prepare-photo", () => ({
  preparePhoto: async (file: File) => ({
    blob: file,
    mediaType: "image/jpeg",
    width: 1,
    height: 1,
  }),
  PhotoRejected: class extends Error {},
}));
let pathname = "/jobs/1";
const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => router }));

import {
  PhotoUploadsProvider,
  UnsavedPhotos,
  usePhotoUploads,
} from "@/components/domain/photo-uploads";
import { ToastProvider } from "@/components/ui/toast";

const JOB = {
  entityType: "work_order" as const,
  entityId: "e1000000-0000-4000-8000-000000000001",
};
const link = {
  attachmentId: "a1",
  bucket: "media-internal",
  path: "work_order/x/a1.jpg",
  token: "t",
  mediaType: "image/jpeg",
};

function Photos() {
  const { items, addFiles } = usePhotoUploads(JOB);
  return (
    <>
      <button type="button" onClick={() => addFiles([new File(["x"], "a.jpg")])}>
        Take photo
      </button>
      <ul>
        {items.map((it) => (
          <li key={it.key}>
            {it.status} {it.error}
          </li>
        ))}
      </ul>
    </>
  );
}
const app = () => (
  <ToastProvider>
    <PhotoUploadsProvider>
      <UnsavedPhotos />
      <Photos />
    </PhotoUploadsProvider>
  </ToastProvider>
);

beforeEach(() => {
  pathname = "/jobs/1";
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  // What Next's Server Action call does when the server cannot be reached.
  prepareUploads.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
  recordPhoto.mockReset().mockResolvedValue({ ok: true, data: null });
});
afterEach(() => vi.restoreAllMocks());

async function photoWithoutConnection() {
  const page = render(app());
  fireEvent.click(screen.getByRole("button", { name: "Take photo" }));
  expect(await screen.findByRole("listitem")).toHaveTextContent(
    "failed No connection. The photo is kept here and sent when the connection is back.",
  );
  expect(screen.getByRole("link", { name: "1 photo not saved" })).toBeInTheDocument();
  prepareUploads.mockResolvedValue({ ok: true, data: [link] });
  return page;
}

describe("photos taken without a connection", () => {
  it("go when the device is connected again", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await photoWithoutConnection();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(recordPhoto).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("link", { name: /not saved/ })).toBeNull());
  });

  it("go when another page has opened, though the device never noticed the gap", async () => {
    const { rerender } = await photoWithoutConnection();
    rerender(app());
    expect(recordPhoto).not.toHaveBeenCalled();
    pathname = "/jobs";
    rerender(app());
    await waitFor(() => expect(recordPhoto).toHaveBeenCalledTimes(1));
  });
});
