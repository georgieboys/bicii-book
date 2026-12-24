/**
 * What undoes a sale (src/components/domain/sale-controls.tsx): counted
 * stock put back from its line, and the refund sheet, where money and goods
 * stay two facts (D7): nothing is ticked beforehand, the refund goes first,
 * and what did not go back is said and tried again alone.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordRefundAction = vi.fn();
const restockUnitAction = vi.fn();
const putBackAction = vi.fn();
vi.mock("@/app/(staff)/sales/actions", () => ({
  recordRefundAction: (...a: unknown[]) => recordRefundAction(...a),
  restockUnitAction: (...a: unknown[]) => restockUnitAction(...a),
  putBackAction: (...a: unknown[]) => putBackAction(...a),
}));

import {
  RecordRefundButton,
  RestockControl,
  ReturnLineControl,
  type ReturnLine,
} from "@/components/domain/sale-controls";
import { ToastProvider } from "@/components/ui/toast";
import { CONFIRM_GUARD_MS } from "@/components/ui/use-armed";
import { UNREACHABLE } from "@/lib/call-action";
import { CONSIGNED_RESTOCK_NOTE } from "@/lib/sales";

const SHOP = { id: "shop", name: "Shop floor" };
const STORE = { id: "store", name: "Workshop store" };
const LUBE: ReturnLine = {
  saleLineId: "line-lube",
  description: "Dry chain lube 120ml",
  quantity: 2,
  unit: null,
  soldFrom: "store",
};
const TUBE: ReturnLine = {
  saleLineId: "line-tube",
  description: "Brompton tube",
  quantity: 1,
  unit: null,
  soldFrom: "gone",
};
const FRAME: ReturnLine = {
  saleLineId: "line-frame",
  description: "Colnago Master",
  quantity: 1,
  unit: { id: "unit", shortId: "U-000020", consigned: true },
  soldFrom: "shop",
};
const OK = { ok: true, data: null };

beforeEach(() => {
  for (const action of [recordRefundAction, restockUnitAction, putBackAction]) {
    action.mockReset().mockResolvedValue(OK);
  }
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** Opens the reason box, answers with a chip and confirms, once a double tap is ruled out. */
async function confirm(start: string | RegExp, chip: string, name: string) {
  fireEvent.click(button(start));
  fireEvent.click(button(chip));
  await act(() => new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20)));
  await act(async () => {
    fireEvent.click(button(name));
  });
}

describe("ReturnLineControl", () => {
  const open = (line: ReturnLine) =>
    render(
      <ToastProvider>
        <ReturnLineControl line={line} locations={[SHOP, STORE]} />
      </ToastProvider>,
    );

  it("puts the whole line back where it was sold from, with a reason of one tap", async () => {
    open(LUBE);
    expect(screen.queryByLabelText(/How many/)).toBeNull();
    await confirm("Put back in stock… Dry chain lube 120ml", "Wrong item", "Put back");
    expect(putBackAction).toHaveBeenCalledExactlyOnceWith({
      saleLineId: "line-lube",
      quantity: 2,
      locationId: "store",
      reason: "Wrong item",
    });
    expect(await screen.findByText("Dry chain lube 120ml is back in stock")).toBeVisible();
  });

  it("puts some of it back, somewhere else, for a reason of its own", async () => {
    open(LUBE);
    fireEvent.click(button(/^Put back in stock…/));
    fireEvent.click(button("Decrease"));
    fireEvent.click(screen.getByRole("radio", { name: "Shop floor" }));
    fireEvent.change(screen.getByLabelText(/Why is it going back into stock\?/), {
      target: { value: "Box was opened" },
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20)));
    await act(async () => {
      fireEvent.click(button("Put back"));
    });
    expect(putBackAction).toHaveBeenCalledExactlyOnceWith({
      saleLineId: "line-lube",
      quantity: 1,
      locationId: "shop",
      reason: "Box was opened",
    });
  });

  it("never sends more than the line sold", async () => {
    open(LUBE);
    fireEvent.click(button(/^Put back in stock…/));
    fireEvent.change(screen.getByLabelText(/How many/), { target: { value: "20" } });
    expect(screen.getByText("Between 1 and 2.")).toBeVisible();
    fireEvent.click(button("Faulty"));
    await act(() => new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20)));
    await act(async () => {
      fireEvent.click(button("Put back"));
    });
    expect(putBackAction).not.toHaveBeenCalled();
  });

  it("one of something is not counted; a place that closed since gives way to the first open one", async () => {
    open(TUBE);
    fireEvent.click(button(/^Put back in stock…/));
    expect(screen.queryByLabelText(/How many/)).toBeNull();
    expect(screen.getByRole("radio", { name: "Shop floor" })).toBeChecked();
  });
});

it("RestockControl: a lost connection is a message, and the reason stays", async () => {
  restockUnitAction.mockRejectedValue(new TypeError("fetch failed"));
  render(
    <ToastProvider>
      <RestockControl
        unitId="unit"
        unitShortId="U-000020"
        saleLineId="line-frame"
        consigned={false}
        defaultLocationId="shop"
        locations={[SHOP]}
      />
    </ToastProvider>,
  );
  await confirm("Restock… U-000020", "Changed their mind", "Restock");
  expect(await screen.findByText(UNREACHABLE, { exact: false })).toBeVisible();
  expect(screen.getByLabelText(/Why is U-000020 going back/)).toHaveValue("Changed their mind");
});

describe("the refund sheet", () => {
  const ui = (refundable: string, returns: ReturnLine[]) => (
    <ToastProvider>
      <RecordRefundButton
        saleId="sale"
        saleNumber="S-000012"
        refundable={refundable}
        currency="SGD"
        returns={returns}
        locations={[SHOP, STORE]}
      />
    </ToastProvider>
  );
  const open = (returns: ReturnLine[]) => {
    const page = render(ui("61.00", returns));
    fireEvent.click(button("Record refund"));
    return page;
  };
  const tick = (name: RegExp) => fireEvent.click(screen.getByRole("checkbox", { name }));
  const refunded = { refundId: expect.any(String), saleId: "sale", amount: "61.00" };

  it("ticks nothing beforehand: a refund alone moves no stock", async () => {
    open([LUBE, TUBE, FRAME]);
    const list = within(screen.getByRole("group", { name: "What came back?" }));
    for (const box of list.getAllByRole("checkbox")) expect(box).not.toBeChecked();
    // Said once: beside the ticks, not in a note above them too.
    expect(list.getByText(/^Only what you tick goes back in stock/)).toBeVisible();
    expect(screen.queryByRole("note")).toBeNull();
    await confirm("Record refund of $61.00…", "Faulty", "Refund $61.00");
    expect(recordRefundAction).toHaveBeenCalledExactlyOnceWith({ ...refunded, reason: "Faulty" });
    expect(putBackAction).not.toHaveBeenCalled();
    expect(restockUnitAction).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("puts what is ticked back after the refund, each through its own action, for the same reason", async () => {
    const calls: string[] = [];
    const say = (name: string) => async () => (calls.push(name), OK);
    recordRefundAction.mockImplementation(say("refund"));
    putBackAction.mockImplementation(say("counted"));
    restockUnitAction.mockImplementation(say("unit"));
    open([LUBE, TUBE, FRAME]);
    tick(/Dry chain lube/);
    fireEvent.click(button("Decrease"));
    tick(/Colnago Master/);
    expect(screen.getByText(CONSIGNED_RESTOCK_NOTE)).toBeVisible();
    await confirm("Record refund of $61.00…", "Wrong item", "Refund $61.00");
    expect(calls).toEqual(["refund", "counted", "unit"]);
    expect(putBackAction).toHaveBeenCalledExactlyOnceWith({
      saleLineId: "line-lube",
      quantity: 1,
      locationId: "store",
      reason: "Wrong item",
    });
    expect(restockUnitAction).toHaveBeenCalledExactlyOnceWith({
      unitId: "unit",
      saleLineId: "line-frame",
      locationId: "shop",
      reason: "Wrong item",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a refused refund moves no stock and keeps the ticks", async () => {
    recordRefundAction.mockResolvedValue({ ok: false, error: "That is more than is left." });
    open([LUBE]);
    tick(/Dry chain lube/);
    await confirm("Record refund of $61.00…", "Wrong item", "Refund $61.00");
    expect(await screen.findByText(/That is more than is left\./)).toBeVisible();
    expect(putBackAction).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: /Dry chain lube/ })).toBeChecked();
  });

  it("does not refund while a count is wrong", () => {
    open([LUBE]);
    tick(/Dry chain lube/);
    fireEvent.change(screen.getByLabelText(/How many/), { target: { value: "3" } });
    expect(button("Record refund of $61.00…")).toBeDisabled();
    tick(/Dry chain lube/);
    expect(button("Record refund of $61.00…")).toBeEnabled();
  });

  it("says that the money is recorded and the goods are not, and tries only the goods again", async () => {
    putBackAction.mockRejectedValueOnce(new TypeError("fetch failed"));
    const page = open([LUBE, FRAME]);
    tick(/Dry chain lube/);
    tick(/Colnago Master/);
    await confirm("Record refund of $61.00…", "Wrong item", "Refund $61.00");

    const sheet = await screen.findByRole("dialog", { name: "Refund recorded" });
    expect(within(sheet).getByRole("alert")).toHaveTextContent(
      `The refund of $61.00 is recorded. Not put back in stock:Dry chain lube 120ml: ${UNREACHABLE}`,
    );
    expect(within(sheet).queryByLabelText(/Amount/)).toBeNull();

    // The page behind it has read the sale again: refunded in full, the frame restocked.
    page.rerender(ui("0.00", [LUBE]));
    expect(screen.queryByRole("button", { name: "Record refund", hidden: true })).toBeNull();

    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Put back in stock" }));
    });
    expect(await screen.findByText("Back in stock")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(recordRefundAction).toHaveBeenCalledOnce();
    expect(restockUnitAction).toHaveBeenCalledOnce();
    expect(putBackAction).toHaveBeenCalledTimes(2);
    expect(putBackAction).toHaveBeenLastCalledWith({
      saleLineId: "line-lube",
      quantity: 2,
      locationId: "store",
      reason: "Wrong item",
    });
  });

  it("cannot be closed while it saves", async () => {
    let answer: (value: typeof OK) => void = () => {};
    recordRefundAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open([LUBE]);
    tick(/Dry chain lube/);
    await confirm("Record refund of $61.00…", "Wrong item", "Refund $61.00");
    expect(button("Close")).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Dry chain lube/ })).toBeDisabled();
    await act(async () => answer(OK));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(putBackAction).toHaveBeenCalledOnce();
  });
});
