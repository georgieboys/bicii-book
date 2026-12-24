/** When the connection is back (src/lib/connection.ts). */
import { afterEach, describe, expect, it, vi } from "vitest";

import { onConnectionBack } from "@/lib/connection";

const worker = new EventTarget();
Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
const says = (waiting: boolean) =>
  worker.dispatchEvent(
    new MessageEvent("message", { data: { type: "bicii-connection", waiting } }),
  );

afterEach(() => vi.restoreAllMocks());

describe("onConnectionBack", () => {
  it("is called once when the device has a connection again", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const back = vi.fn();
    const stop = onConnectionBack(back);
    window.dispatchEvent(new Event("online")); // It was never lost.
    online.mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(back).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(back).toHaveBeenCalledTimes(1);
    stop();
  });

  it("waits for the worker while a page is still asked for", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const back = vi.fn();
    const stop = onConnectionBack(back);
    says(true);
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(back).not.toHaveBeenCalled();
    says(false);
    expect(back).toHaveBeenCalledTimes(1);
    stop();
  });
});
