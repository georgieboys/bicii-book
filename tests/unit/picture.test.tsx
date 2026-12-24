/**
 * Every picture is a plain <img> (ui/picture.tsx). What next/image did for
 * them must not get lost: the alt text shows only when the picture failed,
 * and a picture that failed before the page became interactive still says
 * so, or a reloaded page would keep its expired photo links.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/(staff)/attachments/actions", () => ({}));

import { PhotoGrid } from "@/components/domain/photo-grid";
import { Picture } from "@/components/ui/picture";
import type { Photo } from "@/lib/domain/attachments";

beforeEach(() => refresh.mockReset());

const photo = (src: string) => <Picture src={src} alt="A bent rim" width={400} height={300} />;

/**
 * The page's HTML arrives and the browser gets as far as `state` with each
 * picture before React takes over. Returns the pictures asked for again.
 */
function takeOver(page: ReactElement, state: { complete: boolean; naturalWidth: number }) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page);
  const again: string[] = [];
  for (const img of container.querySelectorAll("img")) {
    Object.defineProperties(img, {
      complete: { value: state.complete },
      naturalWidth: { value: state.naturalWidth },
      src: { get: () => img.getAttribute("src"), set: (src: string) => again.push(src) },
    });
  }
  render(page, { container, hydrate: true });
  return again;
}

describe("Picture", () => {
  it("knows its size, and is lazy unless told otherwise", () => {
    const { rerender } = render(photo("/a.jpg"));
    const img = screen.getByAltText("A bent rim");
    expect(img).toHaveAttribute("width", "400");
    expect(img).toHaveAttribute("height", "300");
    expect(img).toHaveAttribute("decoding", "async");
    expect(img).toHaveAttribute("loading", "lazy");
    rerender(<Picture src="/a.jpg" alt="A bent rim" width={400} height={300} loading="eager" />);
    expect(img).toHaveAttribute("loading", "eager");
    expect(img.outerHTML.indexOf("loading=")).toBeLessThan(img.outerHTML.indexOf("src="));
  });

  it("shows its words only while its own picture has failed", () => {
    const { rerender } = render(photo("/expired.jpg"));
    const img = screen.getByRole("img", { name: "A bent rim" });
    expect(img).toHaveClass("text-transparent");
    fireEvent.load(img);
    expect(img).toHaveClass("text-transparent");
    fireEvent.error(img);
    expect(img).not.toHaveClass("text-transparent");
    // A renewed link loads: no caption flashes up.
    rerender(photo("/renewed.jpg"));
    expect(img).toHaveClass("text-transparent");
  });

  it("asks once more for a picture that failed before the page was interactive", () => {
    expect(takeOver(photo("/a.jpg"), { complete: true, naturalWidth: 0 })).toEqual(["/a.jpg"]);
  });

  it.each([
    ["has loaded", { complete: true, naturalWidth: 400 }],
    ["is still loading", { complete: false, naturalWidth: 0 }],
  ])("leaves a picture alone that %s", (_name, state) => {
    expect(takeOver(photo("/a.jpg"), state)).toEqual([]);
  });
});

describe("a record's photos", () => {
  const photos = [1, 2].map(
    (n) => ({ id: `p${n}`, thumbUrl: `/expired-${n}.jpg`, visibility: "internal" }) as Photo,
  );

  it("renews expired links once, also when they failed before the page was interactive", () => {
    const grid = (
      <PhotoGrid target={{ entityType: "bike", entityId: "b1" }} photos={photos} canAdd={false} />
    );
    expect(takeOver(grid, { complete: true, naturalWidth: 0 })).toEqual([
      "/expired-1.jpg",
      "/expired-2.jpg",
    ]);
    expect(refresh).not.toHaveBeenCalled();
    // The browser's answer to asking again: they fail again, now heard.
    for (const img of document.querySelectorAll("img")) fireEvent.error(img);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("asks for a failed picture again even when its link comes back the same", () => {
    render(
      <PhotoGrid target={{ entityType: "bike", entityId: "b1" }} photos={photos} canAdd={false} />,
    );
    const [first] = document.querySelectorAll("img");
    fireEvent.error(first);
    expect(refresh).toHaveBeenCalledTimes(1);
    // A browser gives up on an <img> whose address failed: it takes a new one.
    const [again] = document.querySelectorAll("img");
    expect(again).toHaveAttribute("src", "/expired-1.jpg");
    expect(again).not.toBe(first);
    // Not in a loop: a photo that is really missing is left alone for a minute.
    fireEvent.error(again);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.querySelector("img")).toBe(again);
  });
});
