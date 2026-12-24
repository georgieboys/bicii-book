import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NumberInput } from "@/components/ui/number-input";
import { SearchPicker } from "@/components/ui/search-picker";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet, TOAST_INSET_VAR } from "@/components/ui/sheet";

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Adjust stock
      </button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Adjust stock"
        footer={<button type="button">Save</button>}
      >
        <input aria-label="Change" />
      </Sheet>
    </>
  );
}

const onOpenChange = vi.fn();
beforeEach(() => onOpenChange.mockClear());

describe("Sheet", () => {
  it("is a labelled modal dialog that takes focus and inerts the page", () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Adjust stock" });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Adjust stock" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByLabelText("Change")).toHaveFocus();
    // The app root (RTL's container) is inert while the sheet is open
    expect(opener.closest("body > div")).toHaveAttribute("inert");
  });

  it("traps Tab within the sheet", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const save = screen.getByRole("button", { name: "Save" });
    const close = screen.getByRole("button", { name: "Close" });
    save.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(save).toHaveFocus();
  });

  it("closes on Escape, un-inerts the page and restores focus to the opener", () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Adjust stock" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener.closest("body > div")).not.toHaveAttribute("inert");
    expect(opener).toHaveFocus();
  });

  it("open from the start (?job=…), it comes once React has taken over the server's page", () => {
    const page = (
      <main>
        <h1>Queue</h1>
        <Sheet open onOpenChange={onOpenChange} title="Order #1001">
          <button type="button">Retry</button>
        </Sheet>
      </main>
    );
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(page);
    const heading = container.querySelector("h1");
    const drawnAgain = vi.fn();
    render(page, { container, hydrate: true, onRecoverableError: drawnAgain });
    // The server's page stays: React does not draw it a second time.
    expect(drawnAgain).not.toHaveBeenCalled();
    expect(container.querySelector("h1")).toBe(heading);
    expect(screen.getByRole("dialog", { name: "Order #1001" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toHaveFocus();
    expect(container).toHaveAttribute("inert");
  });

  it("stays open when a control inside it uses Escape, such as a picker closing its list", async () => {
    render(
      <Sheet open onOpenChange={onOpenChange} title="Add part">
        <SearchPicker
          aria-label="Part"
          search={() => [{ id: "p1", label: "Chain" }]}
          minChars={0}
        />
      </Sheet>,
    );
    const input = screen.getByRole("combobox");
    fireEvent.click(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("Escape closes only the topmost of two sheets", () => {
    const closeInner = vi.fn();
    const ui = (inner: boolean) => (
      <Sheet open onOpenChange={onOpenChange} title="New order">
        <input aria-label="Supplier" />
        <Sheet open={inner} onOpenChange={closeInner} title="New supplier">
          <input aria-label="Name" />
        </Sheet>
      </Sheet>
    );
    const { rerender } = render(ui(false));
    rerender(ui(true));
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" });
    expect(closeInner).toHaveBeenCalledExactlyOnceWith(false);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("a sheet over another puts the outer sheet's toast inset back when it closes", () => {
    const inset = () => document.documentElement.style.getPropertyValue(TOAST_INSET_VAR);
    const ui = (inner: boolean) => (
      <>
        <Sheet open onOpenChange={() => {}} title="Outer" footer={<button>Go</button>}>
          <p>outer</p>
        </Sheet>
        <Sheet open={inner} onOpenChange={() => {}} title="Inner">
          <p>inner</p>
        </Sheet>
      </>
    );
    const { rerender, unmount } = render(ui(false));
    const outer = inset();
    expect(outer).not.toBe("");
    rerender(ui(true));
    expect(inset()).toBe("env(safe-area-inset-bottom)");
    rerender(ui(false));
    expect(inset()).toBe(outer);
    unmount();
    expect(inset()).toBe("");
  });
});

/** The dimmed page beside the sheet. */
const beside = () => screen.getByRole("dialog").previousElementSibling as HTMLElement;

describe("Sheet keeps what was entered", () => {
  const sheet = (children: ReactNode, dismissible = true) => (
    <Sheet
      open
      onOpenChange={onOpenChange}
      title="Receive item"
      dismissible={dismissible}
      footer={<button type="button">Save</button>}
    >
      {children}
    </Sheet>
  );

  it("a tap beside it closes it while nothing was entered", () => {
    render(sheet(<input aria-label="Name" />));
    fireEvent.click(beside());
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("once something was typed, a tap beside it does nothing; the cross and Escape close it", () => {
    render(sheet(<input aria-label="Name" />));
    fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Colnago" } });
    fireEvent.click(beside());
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("a choice and a stepped number count as entered", () => {
    const { unmount } = render(
      sheet(<NumberInput kind="quantity" stepper aria-label="Labels" defaultValue="1" />),
    );
    fireEvent.click(screen.getByRole("button", { name: "Increase" }));
    fireEvent.click(beside());
    expect(onOpenChange).not.toHaveBeenCalled();
    unmount();

    const kinds = [
      { value: "one", label: "One item" },
      { value: "several", label: "Several" },
    ];
    render(sheet(<SegmentedControl label="Kind" options={kinds} defaultValue="one" />));
    fireEvent.click(screen.getByRole("radio", { name: "Several" }));
    fireEvent.click(beside());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("what a picker was only searched for, or what is saved at once, is not lost", () => {
    render(
      sheet(
        <>
          <SearchPicker aria-label="Part" search={() => []} />
          <div data-saved-at-once="">
            <button type="button" aria-pressed="false">
              Public
            </button>
          </div>
        </>,
      ),
    );
    fireEvent.input(screen.getByRole("combobox"), { target: { value: "chain" } });
    fireEvent.click(screen.getByRole("button", { name: "Public" }));
    fireEvent.click(beside());
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("a tap beside it never closes what is shown only now", () => {
    render(
      <Sheet open onOpenChange={onOpenChange} title="Quote ready to send" guarded>
        <input aria-label="Quote link" readOnly />
      </Sheet>,
    );
    fireEvent.click(beside());
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("starts afresh each time it opens", () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Adjust stock" });
    fireEvent.click(opener);
    fireEvent.input(screen.getByLabelText("Change"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(opener);
    fireEvent.click(beside());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts the focus back where it was when a save was refused", () => {
    const { rerender } = render(sheet(<input aria-label="Name" />));
    const save = screen.getByRole("button", { name: "Save" });
    save.focus();
    rerender(sheet(<input aria-label="Name" />, false));
    // The browser drops the focus of a button that is disabled while it saves.
    save.blur();
    rerender(sheet(<input aria-label="Name" />));
    expect(save).toHaveFocus();
  });

  it("says so when a save takes long", () => {
    vi.useFakeTimers();
    try {
      render(sheet(<input aria-label="Name" />, false));
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(screen.getByRole("status")).toHaveTextContent(/^Still saving\./);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Return in a sheet", () => {
  const form = (onSubmit: () => void) => (
    <Sheet
      open
      onOpenChange={onOpenChange}
      title="New customer"
      footer={
        <>
          <button type="button">Cancel</button>
          <button type="submit" form="f">
            Create customer
          </button>
        </>
      }
    >
      <form
        id="f"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <input type="hidden" name="id" />
        <input aria-label="First name" />
        <input type="checkbox" aria-label="Member" />
        <input aria-label="Phone" />
        <input aria-label="Shop number" disabled />
        <details>
          <summary>More details</summary>
          <input aria-label="Nickname" />
        </details>
      </form>
    </Sheet>
  );

  it("goes to the next field, then to the button that saves, and never saves", () => {
    const onSubmit = vi.fn();
    render(form(onSubmit));
    const first = screen.getByLabelText("First name");
    const phone = screen.getByLabelText("Phone");
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute("enterkeyhint", "next");
    // Not prevented, the browser would submit the form. What is folded away or
    // disabled could not take the focus.
    expect(fireEvent.keyDown(first, { key: "Enter" })).toBe(false);
    expect(phone).toHaveFocus();
    expect(phone).toHaveAttribute("enterkeyhint", "done");
    expect(fireEvent.keyDown(phone, { key: "Enter" })).toBe(false);
    expect(screen.getByRole("button", { name: "Create customer" })).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("where the fields are in no form, it ends on the sheet's main button", () => {
    render(
      <Sheet
        open
        onOpenChange={onOpenChange}
        title="Filter jobs"
        footer={
          <>
            <button type="button">Cancel</button>
            <button type="button">Show jobs</button>
          </>
        }
      >
        <input aria-label="Job number" />
      </Sheet>,
    );
    fireEvent.keyDown(screen.getByLabelText("Job number"), { key: "Enter" });
    expect(screen.getByRole("button", { name: "Show jobs" })).toHaveFocus();
  });

  it("stays a new line in a text area, and belongs to an input method while it composes", () => {
    render(
      <Sheet open onOpenChange={onOpenChange} title="Note">
        <input aria-label="Title" />
        <textarea aria-label="Note" />
      </Sheet>,
    );
    const title = screen.getByLabelText("Title");
    expect(fireEvent.keyDown(title, { key: "Enter", isComposing: true })).toBe(true);
    expect(title).toHaveFocus();
    fireEvent.keyDown(title, { key: "Enter" });
    const note = screen.getByRole("textbox", { name: "Note" });
    expect(note).toHaveFocus();
    expect(fireEvent.keyDown(note, { key: "Enter" })).toBe(true);
    expect(note).toHaveFocus();
  });
});

describe("Android's Back closes a sheet, not the page", () => {
  type Watcher = {
    oncancel: ((e: Event) => void) | null;
    onclose: (() => void) | null;
    destroyed: boolean;
  };
  let watchers: Watcher[] = [];

  beforeEach(() => {
    watchers = [];
    class FakeCloseWatcher implements Watcher {
      oncancel = null;
      onclose = null;
      destroyed = false;
      constructor() {
        watchers.push(this);
      }
      destroy() {
        this.destroyed = true;
      }
    }
    vi.stubGlobal("CloseWatcher", FakeCloseWatcher);
  });
  afterEach(() => vi.unstubAllGlobals());

  /** What Chrome does on Back: ask, then close unless the page said no. */
  const back = () => {
    const watcher = watchers.filter((w) => !w.destroyed).at(-1)!;
    const ask = new Event("cancel", { cancelable: true });
    watcher.oncancel?.(ask);
    if (!ask.defaultPrevented) watcher.onclose?.();
    return !ask.defaultPrevented;
  };

  it("closes it, and stops listening once it is closed", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    act(() => {
      expect(back()).toBe(true);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(watchers).toHaveLength(1);
  });

  it("with something typed, the first Back keeps it open", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    fireEvent.input(screen.getByLabelText("Change"), { target: { value: "2" } });
    act(() => {
      expect(back()).toBe(false);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("Sheet on a touch screen", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens on an empty first field, but not on one that is filled in", () => {
    const { unmount } = render(
      <Sheet open onOpenChange={onOpenChange} title="New customer">
        <input aria-label="First name" />
      </Sheet>,
    );
    expect(screen.getByLabelText("First name")).toHaveFocus();
    unmount();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Edit customer">
        <input aria-label="First name" defaultValue="Ana" />
      </Sheet>,
    );
    expect(screen.getByRole("dialog")).toHaveFocus();
  });

  it("pulled down by its top edge it goes, unless something was entered", () => {
    render(
      <Sheet open onOpenChange={onOpenChange} title="Move stock">
        <input aria-label="Quantity" />
      </Sheet>,
    );
    const panel = screen.getByRole("dialog");
    Object.defineProperty(panel, "offsetHeight", { value: 600 });
    const top = screen.getByRole("heading", { name: "Move stock" }).closest("header")!;
    const pull = (by: number) => {
      fireEvent.pointerDown(top, { clientY: 100, button: 0 });
      fireEvent.pointerMove(top, { clientY: 100 + by });
      fireEvent.pointerUp(top, { clientY: 100 + by });
    };
    pull(20);
    expect(onOpenChange).not.toHaveBeenCalled();
    pull(300);
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    fireEvent.input(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    pull(300);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(panel.style.translate).toBe("");
  });
});

describe("Sheet and the on-screen keyboard", () => {
  class Viewport extends EventTarget {
    height = window.innerHeight;
    offsetTop = 0;
    scale = 1;
  }
  afterEach(() => vi.unstubAllGlobals());

  it("brings the field being typed in back into view when the keyboard comes up", async () => {
    const viewport = new Viewport();
    vi.stubGlobal("visualViewport", viewport);
    render(
      <Sheet open onOpenChange={onOpenChange} title="Adjust stock">
        <input aria-label="Quantity" />
        <input aria-label="Reason" />
      </Sheet>,
    );
    const reason = screen.getByLabelText("Reason");
    reason.scrollIntoView = vi.fn();
    reason.focus();
    // A bar of shortcuts over a real keyboard covers next to nothing.
    viewport.height = window.innerHeight - 60;
    viewport.dispatchEvent(new Event("resize"));
    await new Promise(requestAnimationFrame);
    expect(reason.scrollIntoView).not.toHaveBeenCalled();
    viewport.height = window.innerHeight - 336;
    viewport.dispatchEvent(new Event("resize"));
    await new Promise(requestAnimationFrame);
    expect(reason.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
    // Scrolling the page under the keyboard is the finger's business.
    viewport.dispatchEvent(new Event("scroll"));
    await new Promise(requestAnimationFrame);
    expect(reason.scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
