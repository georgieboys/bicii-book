/**
 * The line under the header without a connection (ConnectionNote): from the
 * device itself, or from the service worker while a page waits for its data.
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConnectionNote } from "@/components/shell/connection-note";

const worker = new EventTarget();
Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });

const fire = (target: EventTarget, event: Event) => act(() => void target.dispatchEvent(event));
const says = (waiting: boolean) =>
  fire(worker, new MessageEvent("message", { data: { type: "bicii-connection", waiting } }));

afterEach(() => vi.restoreAllMocks());

describe("ConnectionNote", () => {
  it("takes no room while there is a connection", () => {
    render(<ConnectionNote />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByRole("status")).not.toHaveAttribute("class", expect.stringMatching(/py-/));
  });

  it("shows from the moment the device loses its connection until it is back", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    render(<ConnectionNote />);
    online.mockReturnValue(false);
    fire(window, new Event("offline"));
    expect(screen.getByRole("status")).toHaveTextContent(
      "No connection. You can read this screen; opening and saving have to wait.",
    );
    online.mockReturnValue(true);
    fire(window, new Event("online"));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows while a page waits, though the device believes it is connected", () => {
    render(<ConnectionNote />);
    says(true);
    expect(screen.getByRole("status")).toHaveTextContent("No connection.");
    says(false);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("ignores other messages", () => {
    render(<ConnectionNote />);
    fire(worker, new MessageEvent("message", { data: { type: "other", waiting: true } }));
    fire(worker, new MessageEvent("message", { data: null }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
