/**
 * The photos of stock are taken for customers but start internal (D13): the
 * grid marks those that still are and shows them all with one button. Never
 * on a customer's, a job's, a bike's or an agreement's photos.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const makePhotosPublic = vi.fn();
vi.mock("@/app/(staff)/attachments/actions", () => ({
  makePhotosPublic: (input: unknown) => makePhotosPublic(input),
}));
vi.mock("@/components/domain/capture-button", () => ({ CaptureButton: () => null }));

import { PhotoGrid } from "@/components/domain/photo-grid";
import { ToastProvider } from "@/components/ui/toast";
import type { PhotoEntity, Visibility } from "@/lib/attachments";
import type { Photo } from "@/lib/domain/attachments";

const photo = (id: string, visibility: Visibility, width: number | null = 2048) =>
  ({ id, visibility, width, height: 1536, thumbUrl: `/${id}.jpg` }) as Photo;

function show(photos: Photo[], entityType: PhotoEntity = "product", canAdd = true) {
  return render(
    <ToastProvider>
      <PhotoGrid target={{ entityType, entityId: "e1" }} photos={photos} canAdd={canAdd} />
    </ToastProvider>,
  );
}

const button = () => screen.queryByRole("button", { name: /to customers$/ });

beforeEach(() => makePhotosPublic.mockReset().mockResolvedValue({ ok: true, data: null }));

describe("the photos of stock", () => {
  it.each(["product", "inventory_unit"] as const)("say which are internal (%s)", (entityType) => {
    show([photo("a", "internal"), photo("b", "public")], entityType);
    const photos = screen.getAllByRole("listitem");
    expect(photos[0]).toHaveTextContent("Internal");
    expect(photos[1]).toHaveTextContent("Public");
    expect(button()).toHaveTextContent("Show all 2 to customers");
  });

  it.each(["customer", "bike", "work_order", "consignment_item"] as const)(
    "are the only ones that do (%s)",
    (entityType) => {
      show([photo("a", "internal")], entityType);
      expect(screen.getByRole("listitem")).toHaveTextContent("");
      expect(button()).toBeNull();
    },
  );

  it("become public with one press, in one request for those still internal", async () => {
    show([photo("a", "internal"), photo("b", "public"), photo("c", "internal")]);
    fireEvent.click(button()!);
    expect(await screen.findByText("3 photos are public")).toBeVisible();
    expect(makePhotosPublic).toHaveBeenCalledExactlyOnceWith({ attachmentIds: ["a", "c"] });
  });

  it("have a button for one photo, and none once every photo is public or on an archived record", async () => {
    const { unmount } = show([photo("a", "internal")]);
    expect(button()).toHaveTextContent(/^Show to customers$/);
    fireEvent.click(button()!);
    expect(await screen.findByText("Photo is now public")).toBeVisible();
    unmount();
    show([photo("a", "public")]).unmount();
    expect(button()).toBeNull();
    show([photo("a", "internal")], "product", false);
    expect(screen.getByRole("listitem")).toHaveTextContent("Internal");
    expect(button()).toBeNull();
  });

  it("leave out an original, which may say where it was taken", async () => {
    const original = photo("o", "internal", null);
    const { unmount } = show([original, photo("a", "internal"), photo("b", "internal")]);
    expect(button()).toHaveTextContent("Show 2 to customers");
    fireEvent.click(button()!);
    await waitFor(() =>
      expect(makePhotosPublic).toHaveBeenCalledWith({ attachmentIds: ["a", "b"] }),
    );
    unmount();
    show([original]);
    expect(button()).toBeNull();
  });

  it("say why when one could not be shown, and can be asked again", async () => {
    makePhotosPublic.mockResolvedValue({ ok: false, error: "That photo no longer exists." });
    show([photo("a", "internal"), photo("b", "internal")]);
    fireEvent.click(button()!);
    expect(await screen.findByText("Not every photo is public")).toBeVisible();
    expect(screen.getByText("That photo no longer exists.")).toBeVisible();
    await waitFor(() => expect(button()).toBeEnabled());
  });
});
