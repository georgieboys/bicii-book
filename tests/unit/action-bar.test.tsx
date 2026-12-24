import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ActionBar } from "@/components/ui/action-bar";
import { ToastProvider, useToast } from "@/components/ui/toast";

/**
 * A page's buttons at the bottom of the screen (New job's Next, Receive):
 * neither a toast nor the phone's keyboard lies on them.
 */

const SCREEN = 664;

function box(top: number, height: number): DOMRect {
  return new DOMRect(0, top, 390, height);
}

describe("toasts and a page's own buttons", () => {
  /** Where the bar is drawn; the toasts' own place is 520 to 580. */
  let bar = box(560, 56);

  beforeEach(() => {
    vi.stubGlobal("innerHeight", SCREEN);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.hasAttribute("data-sticky-footer")) return bar;
      if (this.hasAttribute("data-sheet-exempt")) return box(520, 60);
      return box(0, 0);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function Page({ withBar = true }: { withBar?: boolean }) {
    const { toast } = useToast();
    return (
      <>
        <button type="button" onClick={() => toast({ title: "Customer saved", tone: "success" })}>
          save
        </button>
        {withBar ? <ActionBar>Next</ActionBar> : null}
      </>
    );
  }
  const inset = () =>
    screen
      .getByRole("list", { name: "Notifications" })
      .closest<HTMLElement>("[data-sheet-exempt]")!
      .style.getPropertyValue("--toast-bar-inset");

  it("shows them above the bar, and follows it while the page scrolls", () => {
    bar = box(560, 56);
    render(<Page />, { wrapper: ToastProvider });
    expect(inset()).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(inset()).toBe(`${SCREEN - 560}px`);

    bar = box(540, 56);
    fireEvent.scroll(window);
    expect(inset()).toBe(`${SCREEN - 540}px`);
  });

  it("leaves them where they are with room below the bar", () => {
    bar = box(300, 56);
    render(<Page />, { wrapper: ToastProvider });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(inset()).toBe("");
  });

  it("brings them back down when the bar goes", async () => {
    bar = box(560, 56);
    const { rerender } = render(<Page />, { wrapper: ToastProvider });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(inset()).not.toBe("");
    // The observer of what the page shows answers in a microtask.
    await act(async () => rerender(<Page withBar={false} />));
    expect(inset()).toBe("");
  });
});

describe("ActionBar and the on-screen keyboard", () => {
  class Viewport extends EventTarget {
    height = SCREEN;
    offsetTop = 0;
    scale = 1;
  }
  let viewport: Viewport;

  beforeEach(() => {
    viewport = new Viewport();
    vi.stubGlobal("innerHeight", SCREEN);
    vi.stubGlobal("visualViewport", viewport);
  });
  afterEach(() => vi.unstubAllGlobals());

  const lift = () => screen.getByText("Next").style.getPropertyValue("--keyboard-inset");

  it("rises by what the keyboard covers, and comes back", () => {
    render(<ActionBar>Next</ActionBar>);
    expect(lift()).toBe("0px");
    viewport.height = 328;
    viewport.dispatchEvent(new Event("resize"));
    expect(lift()).toBe("336px");
    viewport.offsetTop = 100;
    viewport.dispatchEvent(new Event("scroll"));
    expect(lift()).toBe("236px");
    viewport.height = SCREEN;
    viewport.offsetTop = 0;
    viewport.dispatchEvent(new Event("resize"));
    expect(lift()).toBe("0px");
  });

  it("does not take zooming in for a keyboard", () => {
    render(<ActionBar>Next</ActionBar>);
    viewport.scale = 2;
    viewport.height = SCREEN / 2;
    viewport.dispatchEvent(new Event("resize"));
    expect(lift()).toBe("0px");
  });
});
