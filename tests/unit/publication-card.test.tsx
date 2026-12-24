/**
 * The product page's Publication card (D26): a draft that has all that
 * publishing needs is published with one press; one that lacks something
 * says what, and has no Publish yet.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setPublication = vi.fn();
vi.mock("@/app/(staff)/inventory/actions", () => ({
  setPublication: (input: unknown) => setPublication(input),
}));

import { PublicationControls } from "@/components/domain/publication-card";
import { ToastProvider } from "@/components/ui/toast";
import type { PublicationStatus } from "@/lib/inventory";

function card(status: PublicationStatus, publicPhoto: boolean, canManage = true) {
  return (
    <ToastProvider>
      <PublicationControls
        productId="p1"
        status={status}
        trackingType="quantity"
        availableUnits={0}
        requirements={{ name: true, price: true, publicPhoto }}
        qrUrl={null}
        isAdmin={false}
        preview={null}
        canManage={canManage}
      />
    </ToastProvider>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const moves = () =>
  screen
    .queryAllByRole("button")
    .map((b) => b.textContent)
    .filter((label) => /Publish|internal|listing/.test(label ?? ""));

beforeEach(() => setPublication.mockReset());

describe("a draft", () => {
  it("has Publish as soon as nothing is missing, armed only after a moment", async () => {
    const { rerender } = render(card("draft", false));
    expect(moves()).toEqual(["Make internal", "Archive listing"]);
    const needs = screen.getByRole("list", { name: "Publishing needs" });
    expect(within(needs).getByText("A public photo").closest("li")).toHaveTextContent("(missing)");
    await waitFor(() => expect(button("Make internal")).toBeEnabled());

    // A press meant for Make internal must not publish what took its place.
    rerender(card("draft", true));
    expect(moves()).toEqual(["Publish", "Make internal", "Archive listing"]);
    expect(button("Publish")).toBeDisabled();
    await waitFor(() => expect(button("Publish")).toBeEnabled());
  });

  it("is published with one press", async () => {
    setPublication.mockResolvedValue({ ok: true, data: { status: "public", slug: "s" } });
    render(card("draft", true));
    await waitFor(() => expect(button("Publish")).toBeEnabled());
    fireEvent.click(button("Publish"));
    expect(await screen.findByText("Published")).toBeVisible();
    expect(setPublication).toHaveBeenCalledExactlyOnceWith({ productId: "p1", status: "public" });
  });

  it("says why when it was not published, also once it is internal only", async () => {
    setPublication.mockResolvedValue({ ok: false, error: "Add a public photo before publishing." });
    const { rerender } = render(card("draft", true));
    await waitFor(() => expect(button("Publish")).toBeEnabled());
    fireEvent.click(button("Publish"));
    expect(await screen.findByText("Not published")).toBeVisible();
    rerender(card("internal_only", false));
    expect(moves()).toEqual(["Publish", "Archive listing"]);
    expect(
      screen.getAllByRole("alert").some((a) => a.textContent?.includes("Add a public photo")),
    ).toBe(true);
    expect(screen.getByText("Still needed: A public photo.")).toBeVisible();
  });

  it("offers no move to staff who may not make one", () => {
    render(card("draft", true, false));
    expect(moves()).toEqual([]);
  });
});
