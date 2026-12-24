import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ToastProvider,
  placeToast,
  useToast,
  type ToastItem,
  type ToastOptions,
} from "@/components/ui/toast";

function Trigger({ options }: { options: ToastOptions }) {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => toast(options)}>
      show
    </button>
  );
}

describe("toast action", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs the action once, dismisses the toast, and does not time out while waiting", () => {
    const onAction = vi.fn();
    render(
      <ToastProvider>
        <Trigger
          options={{
            title: "Photo not saved",
            tone: "success",
            action: { label: "Retry", onAction },
          }}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    const retry = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Photo not saved")).toBeNull();
  });
});

describe("toast stacking", () => {
  const item = (id: number, extra: Partial<ToastItem> = {}): ToastItem => ({
    id,
    title: `Toast ${id}`,
    tone: "neutral",
    duration: 5000,
    ...extra,
  });
  const retry = { label: "Retry", onAction: () => {} };

  it("keeps at most four, pushing out the oldest plain toast", () => {
    let list: ToastItem[] = [];
    for (let i = 1; i <= 6; i++) list = placeToast(list, item(i));
    expect(list.map((t) => t.id)).toEqual([3, 4, 5, 6]);
  });

  it("never pushes out a toast with an action, however many arrive after it", () => {
    let list: ToastItem[] = [item(1, { tone: "error", action: retry, duration: null })];
    for (let i = 2; i <= 8; i++) list = placeToast(list, item(i));
    expect(list.map((t) => t.id)).toEqual([1, 6, 7, 8]);
    list = placeToast(list, item(9, { action: retry }));
    list = placeToast(list, item(10, { action: retry }));
    list = placeToast(list, item(11, { action: retry }));
    expect(list.filter((t) => t.action).map((t) => t.id)).toEqual([1, 9, 10, 11]);
  });

  it("replaces a toast with the same key in place", () => {
    let list: ToastItem[] = [
      item(1),
      item(2, { key: "uploads:bike:x", title: "1 photo not saved" }),
    ];
    list = placeToast(list, item(3));
    list = placeToast(list, item(4, { key: "uploads:bike:x", title: "2 photos not saved" }));
    expect(list.map((t) => t.title)).toEqual(["Toast 1", "2 photos not saved", "Toast 3"]);
  });

  it("dismisses by key", () => {
    function Keyed() {
      const { toast, dismiss } = useToast();
      return (
        <>
          <button type="button" onClick={() => toast({ title: "Kept", key: "k" })}>
            show
          </button>
          <button type="button" onClick={() => dismiss("k")}>
            hide
          </button>
        </>
      );
    }
    render(
      <ToastProvider>
        <Keyed />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    expect(screen.getAllByText("Kept")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "hide" }));
    expect(screen.queryByText("Kept")).toBeNull();
  });
});

describe("a toast that was read", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const show = (options: ToastOptions) => {
    render(
      <ToastProvider>
        <Trigger options={options} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "show" }));
  };
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("leaves with the next tap, wherever it lands, but not with one that comes at once", () => {
    show({ title: "Customer saved", tone: "success" });
    wait(300);
    fireEvent.click(document.body);
    expect(screen.getByText("Customer saved")).toBeInTheDocument();
    wait(400);
    fireEvent.click(document.body);
    expect(screen.queryByText("Customer saved")).toBeNull();
  });

  it("stays while a pointer moves on it, not because one rests where it came up", () => {
    show({ title: "Order submitted", tone: "success" });
    const card = () => screen.getByText("Order submitted").closest("li")!;
    // The pointer has not moved: the message rose, or dropped, under it.
    fireEvent.pointerOver(card(), { clientX: 270, clientY: 540 });
    fireEvent.pointerMove(card(), { clientX: 270, clientY: 540 });
    fireEvent.pointerMove(card(), { clientX: 270, clientY: 540 });
    wait(5000);
    expect(screen.queryByText("Order submitted")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "show" }));
    fireEvent.pointerMove(card(), { clientX: 270, clientY: 540 });
    fireEvent.pointerMove(card(), { clientX: 260, clientY: 538 });
    wait(20_000);
    fireEvent.pointerOut(card(), { relatedTarget: document.body });
    wait(4900);
    expect(screen.getByText("Order submitted")).toBeInTheDocument();
    wait(100);
    expect(screen.queryByText("Order submitted")).toBeNull();
  });

  it("an error stays until it is dismissed", () => {
    show({ title: "Not saved", tone: "error" });
    wait(1000);
    fireEvent.click(document.body);
    expect(screen.getByText("Not saved")).toBeInTheDocument();
  });
});
