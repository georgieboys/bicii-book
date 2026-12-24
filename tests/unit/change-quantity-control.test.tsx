import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const changeLineQuantity = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  changeLineQuantity: (...args: unknown[]) => changeLineQuantity(...args),
  voidLine: vi.fn(),
}));
const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { LineTable } from "@/components/domain/line-table";
import { ToastProvider } from "@/components/ui/toast";
import { CONFIRM_GUARD_MS } from "@/components/ui/use-armed";
import type { Line } from "@/lib/domain/lines";

const line = (over: Partial<Line> = {}): Line => ({
  id: "00000000-0000-4000-8000-0000000000c1",
  type: "manual",
  description: "Labour",
  quantity: "1.00",
  unitSalePrice: "45.00",
  saleTotal: "45.00",
  currency: "SGD",
  createdAt: "2026-12-24T02:00:00Z",
  createdByName: "Marcus Tan",
  voided: null,
  costPending: false,
  ...over,
});

const part = (over: Partial<NonNullable<Line["part"]>> = {}) => ({
  productId: "p1",
  unitId: null,
  shortId: "P-000006",
  quantity: 1,
  locationId: "l1",
  locationName: "Shop floor",
  onHandAtLocation: 3,
  ...over,
});

const table = (lines: Line[], props: Partial<Parameters<typeof LineTable>[0]> = {}) =>
  render(
    <ToastProvider>
      <LineTable lines={lines} viewCosts={false} canVoid {...props} />
    </ToastProvider>,
  );

const start = (name = "Labour") => screen.queryByRole("button", { name: `Quantity of ${name}` });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** A press the 400 ms guard against a double tap lets through. */
const pressLater = async (name: string) => {
  await act(() => new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20)));
  press(name);
};

beforeEach(() => {
  changeLineQuantity.mockReset().mockResolvedValue({ ok: true, data: null });
  router.refresh.mockReset();
});

describe("a line's quantity", () => {
  it("is changed with three taps and no typing", async () => {
    table([line()]);
    fireEvent.click(start()!);
    expect(screen.getByRole("group", { name: "Quantity of Labour" })).toHaveFocus();
    press("Increase");
    expect(screen.getByText(/2 × \$45\.00 =/)).toHaveTextContent("2 × $45.00 = $90.00");
    // Within the guard's 400 ms: a changed number saves at once.
    press("Change to 2");
    await waitFor(() =>
      expect(changeLineQuantity).toHaveBeenCalledWith({
        lineId: line().id,
        newLineId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        quantity: "2",
      }),
    );
    expect(await screen.findByText("Labour: quantity 2")).toBeInTheDocument();
  });

  it("left as it is changes nothing and gives focus back", async () => {
    table([line({ quantity: "1.50" })]);
    fireEvent.click(start()!);
    expect(screen.getByRole("textbox", { name: /How many/ })).toHaveValue("1.5");
    // The second tap of a double tap on "Quantity…" lands here: it must not close it again.
    press("Change");
    expect(screen.getByRole("textbox", { name: /How many/ })).toBeInTheDocument();
    await pressLater("Change");
    expect(changeLineQuantity).not.toHaveBeenCalled();
    expect(start()).toHaveFocus();
    fireEvent.click(start()!);
    press("Keep 1.5");
    expect(start()).toHaveFocus();
  });

  it("half an hour is fine, half a part is not", async () => {
    table([line(), line({ id: "c2", description: "Chain", type: "inventory", part: part() })]);
    fireEvent.click(start()!);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "0.5" } });
    expect(screen.getByRole("button", { name: "Change to 0.5" })).toBeInTheDocument();
    press("Keep 1");

    fireEvent.click(start("Chain")!);
    for (const value of ["1.5", "0", "", "1000"]) {
      fireEvent.change(screen.getByRole("textbox"), { target: { value } });
      await pressLater("Change");
      expect(screen.getByText("Enter a whole number from 1 to 999.")).toBeInTheDocument();
    }
    expect(changeLineQuantity).not.toHaveBeenCalled();
  });

  it("says when the shelf would go below zero, or the consignor's stock runs out", () => {
    const { unmount } = table([line({ part: part({ onHandAtLocation: 1 }) })]);
    fireEvent.click(start()!);
    press("Increase");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    press("Increase");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Only 1 at Shop floor. Adding 2 takes the count below zero",
    );
    unmount();

    const consigned = { itemId: "i1", shortId: "C-000003", consignorName: "Mei" };
    table([line({ part: part({ onHandAtLocation: 0, consigned }) })]);
    fireEvent.click(start()!);
    press("Increase");
    expect(screen.getByRole("status")).toHaveTextContent(
      "1 not recorded at Shop floor: it is received from the consignor with this change",
    );
  });

  it("a lost connection keeps the number, and the second press carries the same id", async () => {
    changeLineQuantity.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    table([line()]);
    fireEvent.click(start()!);
    press("Increase");
    await pressLater("Change to 2");
    expect(await screen.findByText(/Couldn't reach the server/)).toBeInTheDocument();
    press("Change to 2");
    expect(await screen.findByText("Labour: quantity 2")).toBeInTheDocument();
    const [first, second] = changeLineQuantity.mock.calls.map(([input]) => input.newLineId);
    expect(second).toBe(first);
  });

  it("changed by somebody else meanwhile: it says so and shows the job as it stands", async () => {
    changeLineQuantity.mockResolvedValue({
      ok: false,
      code: "line_voided",
      error: "Someone changed or voided that line meanwhile.",
    });
    table([line()]);
    fireEvent.click(start()!);
    press("Increase");
    await pressLater("Change to 2");
    expect(await screen.findByText("Quantity not changed")).toBeInTheDocument();
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("is not offered where it cannot change", () => {
    table(
      [
        line({ id: "a", description: "Frame", part: part({ unitId: "u1" }) }),
        line({ id: "b", description: "Quoted rotor", part: part() }),
        line({ id: "c", description: "Build labour" }),
        line({ id: "d", description: "Tube" }),
      ],
      {
        indentLines: { b: { description: "Quoted rotor", backTo: "approved" } },
        labourLineId: "c",
      },
    );
    for (const name of ["Frame", "Quoted rotor", "Build labour"])
      expect(start(name)).not.toBeInTheDocument();
    expect(start("Tube")).toBeInTheDocument();
  });

  it("is not offered once the job is completed", () => {
    table([line()], { canVoid: false });
    expect(start()).not.toBeInTheDocument();
  });
});
