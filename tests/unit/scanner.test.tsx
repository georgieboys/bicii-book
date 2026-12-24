import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { create } from "qrcode";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
// One router for good, as Next gives: the scanner restarts with a new one.
const router = { push };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

// A camera held over a label, in a browser that jsdom plays badly: the
// video, the canvas and the camera are stood in for, our own reader
// (src/lib/qr-reader.ts) is the real one.
const LABEL = "https://shop.example/q/P-000123";
const PIXELS = 6;
const BORDER = 4;

/** What the camera sees: a QR code of `text`, as a canvas gives it. */
function picture(text: string) {
  const { modules } = create(text, { errorCorrectionLevel: "M" });
  const side = (modules.size + 2 * BORDER) * PIXELS;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let i = 0; i < side * side; i++) {
    const column = Math.floor((i % side) / PIXELS) - BORDER;
    const row = Math.floor(i / side / PIXELS) - BORDER;
    const inside = column >= 0 && row >= 0 && column < modules.size && row < modules.size;
    if (inside && modules.get(row, column)) data.fill(0, i * 4, i * 4 + 3);
  }
  return { side, data };
}

const seen = picture(LABEL);
const track = { stop: vi.fn(), getCapabilities: () => ({}) };
const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
let permission: PermissionState;
/** Whether the browser lets the camera's picture run. */
let plays: boolean;
/** How often the reader was asked for, and whether it can be downloaded. */
let downloads: number;
let online: boolean;

function define(target: object, name: string, get: () => unknown) {
  Object.defineProperty(target, name, { configurable: true, get });
}

// Its many files are read once here, not on some test's clock.
beforeAll(() => import("@/lib/qr-reader"), 30_000);

beforeEach(() => {
  permission = "granted";
  plays = true;
  downloads = 0;
  online = true;
  push.mockReset();
  track.stop.mockReset();
  define(window, "isSecureContext", () => true);
  define(navigator, "permissions", () => ({ query: async () => ({ state: permission }) }));
  define(navigator, "mediaDevices", () => ({ getUserMedia: async () => stream }));
  const video = HTMLVideoElement.prototype;
  define(video, "videoWidth", () => seen.side);
  define(video, "videoHeight", () => seen.side);
  define(video, "readyState", () => 4);
  define(video, "paused", () => !plays);
  vi.spyOn(video, "play").mockImplementation(() =>
    plays ? Promise.resolve() : Promise.reject(new DOMException("Refused", "NotAllowedError")),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    getImageData: () => ({ data: seen.data }),
  } as unknown as null);
  // Each test starts as a page just opened, without the reader.
  vi.resetModules();
  vi.doMock("@/lib/qr-reader", async () => {
    downloads++;
    if (!online) throw new Error("Failed to load chunk");
    return vi.importActual("@/lib/qr-reader");
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
});

const labelOpened = () =>
  waitFor(() => expect(push).toHaveBeenCalledWith("/q/P-000123"), { timeout: 4_000 });

async function open() {
  const { Scanner } = await import("@/components/domain/scanner");
  render(<Scanner publicBases={["https://shop.example"]} />);
}

describe("Scanner without the browser's own QR reader", () => {
  it("downloads its reader while Allow camera waits, and opens the label it reads", async () => {
    permission = "prompt";
    await open();
    const allow = await screen.findByRole("button", { name: "Allow camera" });
    await waitFor(() => expect(downloads).toBe(1));

    fireEvent.click(allow);
    await labelOpened();
    expect(push).toHaveBeenCalledTimes(1);
    expect(downloads).toBe(1);
    expect(track.stop).toHaveBeenCalled();
  });

  it("reads straight away when the camera is already allowed", async () => {
    await open();
    await labelOpened();
  });

  it("downloads nothing when the camera is blocked or cannot work here", async () => {
    permission = "denied";
    await open();
    expect(await screen.findByText(/^Camera access is blocked\./)).toBeVisible();
    define(window, "isSecureContext", () => false);
    await open();
    expect(await screen.findByText(/^The camera only works over a secure/)).toBeVisible();
    expect(downloads).toBe(0);
  });

  it("says so when the reader cannot be downloaded, and Try again downloads it again", async () => {
    permission = "prompt";
    online = false;
    await open();
    const allow = await screen.findByRole("button", { name: "Allow camera" });
    await waitFor(() => expect(downloads).toBe(1));

    fireEvent.click(allow);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByText(/^The camera would not start\./)).toBeVisible();
    expect(downloads).toBe(2);
    expect(push).not.toHaveBeenCalled();

    online = true;
    fireEvent.click(again);
    await labelOpened();
    expect(downloads).toBe(3);
  });

  it("rests after each look, however long that one kept the page waiting", async () => {
    let clock = 0;
    let frame: (() => void) | undefined;
    const looks: number[] = [];
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((tick) => {
      frame = () => tick(clock);
      return 1;
    });
    // An old phone, half a second for each look, and no code in sight.
    const nothing = new Uint8ClampedArray(seen.data.length).fill(255);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => {
        looks.push(clock);
        clock += 500;
        return { data: nothing };
      },
    } as unknown as null);

    await open();
    await waitFor(() => expect(frame).toBeDefined());
    while (looks.length < 4) {
      await act(async () => {
        clock += 16;
        frame!();
      });
    }
    // 166 ms, at the next frame.
    expect(looks.slice(1).map((at, i) => at - (looks[i] + 500))).toEqual([176, 176, 176]);
  });

  it("says so when the camera shows no picture for 5 seconds; a tap can start it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    plays = false;
    await open();
    await act(() => vi.advanceTimersByTimeAsync(4_900));
    expect(screen.queryByText(/^The camera would not start\./)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByText(/^The camera would not start\./)).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    vi.useRealTimers();

    plays = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await labelOpened();
  });
});

describe("typing the code instead", () => {
  const type = (code: string) => {
    const field = screen.getByLabelText("Or type the code on the label");
    fireEvent.change(field, { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
  };

  it("opens a code without its dash and zeros; a bare number still needs its letter", async () => {
    permission = "denied";
    await open();
    type("28");
    expect(screen.getByText("Enter a code like P-000123")).toBeVisible();
    expect(push).not.toHaveBeenCalled();

    type("b28");
    expect(push).toHaveBeenCalledExactlyOnceWith("/q/B-000028");
  });

  it("takes what the field holds, typed before the page's script ran, and leaves it there", async () => {
    permission = "denied";
    await open();
    // No change event: React was not there yet to hear of it.
    const field = screen.getByLabelText<HTMLInputElement>("Or type the code on the label");
    field.value = "28";
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("Enter a code like P-000123")).toBeVisible();
    expect(field).toHaveValue("28");
    field.value = "P-000028";
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(push).toHaveBeenCalledExactlyOnceWith("/q/P-000028");
  });
});

describe("Scanner with the browser's own QR reader", () => {
  it("uses that one and downloads nothing", async () => {
    const detect = vi.fn(async () => [{ rawValue: LABEL }]);
    define(
      window,
      "BarcodeDetector",
      () =>
        class {
          static getSupportedFormats = async () => ["qr_code"];
          detect = detect;
        },
    );
    await open();
    await labelOpened();
    expect(detect).toHaveBeenCalled();
    expect(downloads).toBe(0);
  });
});
