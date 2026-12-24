import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PrintLabelPreset, PrintLabelSetup } from "@/components/domain/print-label";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/products/9a000000-0000-4000-8000-000000000011",
}));

// Print label downloads its sheet when it is first wanted. Here each
// download waits for its test: "ok" delivers the sheet, "failed" is a phone
// that lost its connection.
type Download = { ok: () => void; fail: () => void };
let downloads: Download[] = [];

function mockDownloads() {
  downloads = [];
  vi.doMock("@/components/domain/print-label-sheet", async () => {
    await new Promise<void>((resolve, reject) =>
      downloads.push({ ok: resolve, fail: () => reject(new Error("Failed to load chunk")) }),
    );
    const { Sheet } = await import("@/components/ui/sheet");
    return {
      PrintLabelSheet: ({ onClose, preset }: { onClose: () => void; preset: unknown }) => (
        <Sheet open onOpenChange={onClose} title={preset ? "Print again" : "Print labels"}>
          <button type="button">10 labels</button>
        </Sheet>
      ),
    };
  });
}

const setup = {} as PrintLabelSetup;
const preset = { requestedQuantity: 3 } as PrintLabelPreset;

async function show(withPreset: PrintLabelPreset | null = null) {
  const { PrintLabelButton } = await import("@/components/domain/print-label");
  const { ToastProvider } = await import("@/components/ui/toast");
  render(
    <PrintLabelButton
      kind="product"
      entityId="9a000000-0000-4000-8000-000000000011"
      shortId="P-000011"
      setup={setup}
      preset={withPreset}
    />,
    { wrapper: ToastProvider },
  );
}

const button = () => screen.getByRole("button", { name: "Print label" });
const started = (n: number) => waitFor(() => expect(downloads).toHaveLength(n));
/** The toast of a failed download. (Its live region is always there, empty.) */
const saidSo = async () => expect(await screen.findByText(/press Print label again/)).toBeVisible();

/** A browser takes the focus from a button that gets disabled; jsdom leaves it there. */
function dropFocus() {
  const other = document.body.appendChild(document.createElement("input"));
  other.focus();
  other.remove();
}

beforeEach(() => {
  // Each test starts without the sheet, as a page just opened does.
  vi.resetModules();
  mockDownloads();
});

// Every test loads the page's files anew, which takes a busy machine a while.
describe("PrintLabelButton, while its sheet downloads", { timeout: 30_000 }, () => {
  it("is busy until the sheet opens, and has the focus back when it closes", async () => {
    await show();
    // Reaching the button starts the download; when that one fails, nothing
    // is said yet and the tap starts another.
    act(() => button().focus());
    await started(1);
    await act(async () => downloads[0].fail());
    expect(screen.queryByText("Couldn't load the print sheet")).toBeNull();

    fireEvent.click(button());
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
    dropFocus();
    expect(document.body).toHaveFocus();

    await started(2);
    await act(async () => downloads[1].ok());
    await screen.findByRole("dialog");
    expect(screen.getByRole("button", { name: "10 labels" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button()).toBeEnabled();
    expect(button()).toHaveFocus();
  });

  it("says so when the download fails, and the next tap downloads it again", async () => {
    await show();
    fireEvent.click(button());
    await started(1);
    await act(async () => downloads[0].fail());
    await saidSo();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button()).toBeEnabled();

    fireEvent.click(button());
    expect(screen.queryByText("Couldn't load the print sheet")).toBeNull();
    expect(button()).toBeDisabled();
    await started(2);
    await act(async () => downloads[1].ok());
    expect(await screen.findByRole("dialog")).toBeVisible();
  });

  it("after a failure the keyboard is still on the button, for the press that tries again", async () => {
    await show();
    act(() => button().focus());
    fireEvent.click(button());
    dropFocus();
    await started(1);
    await act(async () => downloads[0].fail());
    await saidSo();
    expect(button()).toHaveFocus();
  });

  it("leaves the focus alone when it went elsewhere meanwhile", async () => {
    await show();
    const elsewhere = document.body.appendChild(document.createElement("input"));
    act(() => button().focus());
    fireEvent.click(button());
    elsewhere.focus();
    await started(1);
    await act(async () => downloads[0].fail());
    await saidSo();
    expect(elsewhere).toHaveFocus();
    elsewhere.remove();
  });

  it("starts the download while the finger is down, and the tap uses that one", async () => {
    await show();
    fireEvent.pointerDown(button());
    await started(1);
    expect(button()).toBeEnabled();
    await act(async () => downloads[0].ok());
    expect(screen.queryByRole("dialog")).toBeNull();

    await waitFor(() => {
      fireEvent.click(button());
      expect(screen.getByRole("dialog")).toBeVisible();
    });
    expect(downloads).toHaveLength(1);
  });

  it("a reprint link whose download failed still opens its reprint on the next tap", async () => {
    await show(preset);
    expect(button()).toBeDisabled();
    await started(1);
    await act(async () => downloads[0].fail());
    await saidSo();
    expect(button()).toBeEnabled();

    fireEvent.click(button());
    await started(2);
    await act(async () => downloads[1].ok());
    expect(await screen.findByRole("heading", { name: "Print again" })).toBeVisible();
  });
});
