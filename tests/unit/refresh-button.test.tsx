/** Today reads its figures again when somebody comes back to it, and never into a dead connection. */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { RefreshButton } from "@/components/domain/today/refresh-button";

let online = true;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z") });
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  render(<RefreshButton generatedAt="2026-12-24T10:00:00Z" label="6:00 pm" />);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  refresh.mockClear();
});

const comeBack = () => fireEvent(document, new Event("visibilitychange"));
const reconnect = () => {
  online = true;
  fireEvent(window, new Event("online"));
};

describe("RefreshButton", () => {
  it("refreshes on coming back once the figures are a minute old", () => {
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    comeBack();
    expect(refresh).toHaveBeenCalledTimes(1);
    comeBack();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("waits for the connection when the phone wakes before its Wi-Fi", () => {
    vi.advanceTimersByTime(60_000);
    online = false;
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
    reconnect();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("leaves figures of a moment ago alone when the connection only blinked", () => {
    vi.advanceTimersByTime(10_000);
    reconnect();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes at any age when asked", () => {
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
