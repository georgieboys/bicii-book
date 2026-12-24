/**
 * The sale sheet (src/components/domain/record-sale-sheet.tsx). Its Quantity
 * field: only a whole number of 1 or more is a quantity, so the line, the
 * stock check and the recorded sale never use a different number than the
 * field shows ("1.5" is not read as 1). The item Sell was pressed on, stock
 * that is there but not counted, and what the customer beside the screen
 * does not see.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const searchSaleableAction = vi.fn();
const recordSaleAction = vi.fn();
const countInAction = vi.fn();
vi.mock("@/app/(staff)/sales/actions", () => ({
  searchSaleableAction: (...args: unknown[]) => searchSaleableAction(...args),
  recordSaleAction: (...args: unknown[]) => recordSaleAction(...args),
  countInAction: (...args: unknown[]) => countInAction(...args),
}));
vi.mock("@/app/(staff)/customers/actions", () => ({
  searchCustomers: vi.fn(),
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
}));

import { RecordSaleButton } from "@/components/domain/record-sale-sheet";
import { ToastProvider } from "@/components/ui/toast";
import { UNREACHABLE } from "@/lib/call-action";

const PRODUCT = "9a000000-0000-4000-8000-000000000010";
const LOCATION = "1c000000-0000-4000-8000-000000000001";

const ROW = {
  key: `${PRODUCT}:${LOCATION}`,
  kind: "product",
  productId: PRODUCT,
  productShortId: "P-000010",
  unitId: null,
  unitShortId: null,
  title: "Inner tube 700c",
  subtitle: "",
  locationId: LOCATION,
  locationName: "Shop floor",
  onHand: 20,
  unitPrice: "8.00",
  ownership: "shop_owned",
  consignment: null,
  mayCountIn: false,
};

/** What a search answers. */
const found = (rows: object[], atZero: object[] = [], rate: string | null = null) => ({
  ok: true,
  data: { rows, atZero, rate },
});

beforeEach(() => {
  searchSaleableAction.mockReset();
  recordSaleAction.mockReset();
  countInAction.mockReset();
  searchSaleableAction.mockResolvedValue(found([ROW]));
});

async function openWithProduct() {
  render(
    <ToastProvider>
      <RecordSaleButton viewCosts={false} preset={{ q: "P-000010", productId: PRODUCT }} />
    </ToastProvider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "New sale" }));
  });
  await waitFor(() => expect(screen.getByLabelText(/^Quantity/)).toBeInTheDocument());
  return screen.getByLabelText(/^Quantity/);
}

const recordButton = () => screen.getByRole("button", { name: /^Record sale/ });

describe("RecordSaleSheet quantity", () => {
  it("a whole number prices the line and enables Record sale", async () => {
    const qty = await openWithProduct();
    fireEvent.change(qty, { target: { value: "2" } });
    expect(recordButton()).toBeEnabled();
    expect(recordButton()).toHaveTextContent("16.00");
    expect(qty).not.toHaveAttribute("aria-invalid", "true");
  });

  it.each(["1.5", "2x", "1e3", "0"])(
    "%s marks the field invalid and disables Record sale",
    async (text) => {
      const qty = await openWithProduct();
      fireEvent.change(qty, { target: { value: text } });
      expect(screen.getByText("Enter a whole number, like 1.")).toBeInTheDocument();
      expect(qty).toHaveAttribute("aria-invalid", "true");
      expect(recordButton()).toBeDisabled();
    },
  );

  it("an empty field disables Record sale without an error yet", async () => {
    const qty = await openWithProduct();
    fireEvent.change(qty, { target: { value: "" } });
    expect(screen.queryByText("Enter a whole number, like 1.")).not.toBeInTheDocument();
    expect(recordButton()).toBeDisabled();
  });
});

describe("RecordSaleSheet, the item Sell was pressed on", () => {
  const open = async () => {
    render(
      <ToastProvider>
        <RecordSaleButton viewCosts={false} preset={{ q: "P-000010", productId: PRODUCT }} />
      </ToastProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "New sale" }));
    });
  };
  const items = () => screen.queryByRole("list", { name: "Items on this sale" });

  it("is gone only when the answer does not hold it", async () => {
    // Who may not count it in is told the same when its count is zero.
    searchSaleableAction.mockResolvedValue(found([], [{ ...ROW, onHand: 0 }]));
    await open();
    expect(screen.getByText(/no longer available to sell/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("is looked up again with Try again after the connection dropped", async () => {
    searchSaleableAction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await open();
    expect(screen.getByText("No connection, so the item wasn't looked up.")).toBeInTheDocument();
    expect(screen.queryByText(/no longer available/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(items()).toHaveTextContent("Inner tube 700c");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("is looked up again by itself when the connection is back", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    searchSaleableAction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await open();
    expect(items()).toBeNull();
    online.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(items()).toHaveTextContent("Inner tube 700c");
    expect(searchSaleableAction).toHaveBeenCalledTimes(2);
    online.mockRestore();
  });

  it("says the server's own words when it refused", async () => {
    searchSaleableAction.mockResolvedValue({ ok: false, error: "You can't do this." });
    await open();
    expect(screen.getByText("You can't do this.")).toBeInTheDocument();
  });
});

describe("RecordSaleSheet consigned stock BICII holds too little of (D267)", () => {
  const CONSIGNED = {
    ...ROW,
    key: `product:${PRODUCT}:${LOCATION}:shop`,
    title: "Consigned bidon",
    onHand: 0,
    unitPrice: "12.00",
    ownership: "consignment",
    consignment: null,
  };

  it("says what is received on sale and keeps Record sale on", async () => {
    searchSaleableAction.mockResolvedValue(found([CONSIGNED]));
    const qty = await openWithProduct();
    expect(screen.getByText("Consigned · none recorded: received when sold")).toBeInTheDocument();
    fireEvent.change(qty, { target: { value: "2" } });
    expect(
      screen.getByText(
        "2 not recorded at Shop floor: it is received from the consignor when you record the sale, and a manager checks it later.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Only /)).not.toBeInTheDocument();
    expect(recordButton()).toBeEnabled();
    expect(recordButton()).toHaveTextContent("24.00");
  });

  it("shop stock past what is there is still marked and Record sale stays off", async () => {
    searchSaleableAction.mockResolvedValue(found([{ ...ROW, onHand: 1 }]));
    const qty = await openWithProduct();
    fireEvent.change(qty, { target: { value: "2" } });
    expect(screen.getByText("Only 1 at Shop floor.")).toBeInTheDocument();
    expect(screen.queryByText(/not recorded at/)).not.toBeInTheDocument();
    expect(recordButton()).toBeDisabled();
  });
});

describe("RecordSaleSheet, stock that is there but not counted", () => {
  const LINE = `product:${PRODUCT}:${LOCATION}:shop`;
  const GRIPS = { ...ROW, key: LINE, title: "Lock-on grips", onHand: 0, unitPrice: "30.00" };
  const TAPE = { ...GRIPS, key: "tape", title: "Grip tape" };
  /** The same for somebody who may adjust stock. */
  const mine = (row: typeof ROW) => ({ ...row, mayCountIn: true });
  const counted = (onHand: number) => ({ ok: true, data: { onHand } });

  async function openSale() {
    render(
      <ToastProvider>
        <RecordSaleButton viewCosts={false} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New sale" }));
  }
  const field = () => screen.getAllByRole("combobox")[0];
  async function searchFor(text: string) {
    fireEvent.change(field(), { target: { value: text } });
    await waitFor(() => expect(field()).not.toHaveAttribute("aria-busy"));
  }
  const press = async (name: string | RegExp) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  const line = () => screen.getByRole("listitem", { name: "Lock-on grips" });
  const asked = () => countInAction.mock.calls.map(([input]) => input);

  it("the empty answer names the item; who may not adjust stock reads no more than that", async () => {
    searchSaleableAction.mockResolvedValue(found([], [GRIPS]));
    await openSale();
    await searchFor("grips");
    expect(screen.getByText("Lock-on grips").parentElement).toHaveTextContent(
      /^Lock-on grips: none recorded at Shop floor\.$/,
    );
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.queryByText(/Count it in/)).toBeNull();
  });

  it("Count it in counts one in and puts it on the sale", async () => {
    searchSaleableAction.mockResolvedValue(found([], [mine(GRIPS)]));
    countInAction.mockResolvedValue(counted(1));
    await openSale();
    await searchFor("grips");
    // Enter, pressed early or again, changes no stock.
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(countInAction).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: "Count it in Lock-on grips" }));
    });
    expect(asked()).toEqual([
      { requestId: expect.any(String), productId: PRODUCT, locationId: LOCATION, quantity: 1 },
    ]);
    expect(line()).toHaveTextContent("1 in stock at Shop floor");
    expect(screen.getByText("Lock-on grips: 1 in stock at Shop floor")).toBeInTheDocument();
    expect(recordButton()).toBeEnabled();
    expect(recordButton()).toHaveTextContent("30.00");
    expect(field()).toHaveValue("");
  });

  it("several at zero are listed; choosing one changes no stock until its line is counted in", async () => {
    searchSaleableAction.mockResolvedValue(found([], [mine(GRIPS), mine(TAPE)]));
    countInAction.mockResolvedValue(counted(1));
    await openSale();
    await searchFor("grip");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.click(screen.getByRole("option", { name: /^Lock-on grips/ }));
    expect(within(line()).getByText("None recorded at Shop floor.")).toBeInTheDocument();
    expect(recordButton()).toBeDisabled();
    expect(countInAction).not.toHaveBeenCalled();
    await press("Count it in Lock-on grips");
    expect(recordButton()).toBeEnabled();
  });

  it("several at zero cannot be chosen by who may not count them in", async () => {
    // Parts for jobs may have taken one below zero: here that is nothing too.
    searchSaleableAction.mockResolvedValue(found([], [GRIPS, { ...TAPE, onHand: -2 }]));
    await openSale();
    await searchFor("grip");
    for (const option of screen.getAllByRole("option")) {
      expect(option).toHaveAttribute("aria-disabled", "true");
      expect(option).toHaveTextContent("0 in stock at Shop floor");
    }
  });

  it("more than the count: who may adjust stock counts the rest in on the line", async () => {
    searchSaleableAction.mockResolvedValue(found([mine({ ...ROW, onHand: 10 })]));
    countInAction.mockResolvedValue(counted(11));
    const qty = await openWithProduct();
    fireEvent.change(qty, { target: { value: "10" } });
    expect(screen.queryByRole("button", { name: /^Count it in/ })).toBeNull();
    await press("Increase");
    expect(qty).toHaveValue("11");
    expect(screen.getByText("Only 10 at Shop floor.")).toBeInTheDocument();
    expect(recordButton()).toBeDisabled();
    await press("Count it in Inner tube 700c");
    expect(asked()).toMatchObject([{ quantity: 11 }]);
    expect(screen.queryByText("Only 10 at Shop floor.")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Count it in/ })).toBeNull();
    expect(recordButton()).toBeEnabled();
    // Several: the button says how many, so that a slip of the finger is seen.
    fireEvent.change(qty, { target: { value: "111" } });
    expect(screen.getByRole("button", { name: "Count in 100 more Inner tube 700c" })).toBeEnabled();
    // No line holds more than 999, counted in or not.
    fireEvent.change(qty, { target: { value: "1000" } });
    expect(screen.queryByRole("button", { name: /^Count i/ })).toBeNull();
  });

  it("without that right the quantity stops at the count, as before", async () => {
    searchSaleableAction.mockResolvedValue(found([{ ...ROW, onHand: 1 }]));
    const qty = await openWithProduct();
    await press("Increase");
    expect(qty).toHaveValue("1");
    fireEvent.change(qty, { target: { value: "2" } });
    expect(screen.getByText("Only 1 at Shop floor.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Count it in/ })).toBeNull();
  });

  it("a lost answer is said on the line and asked for again under the same id", async () => {
    searchSaleableAction.mockResolvedValue(found([], [mine(GRIPS)]));
    countInAction.mockRejectedValue(new TypeError("Failed to fetch"));
    await openSale();
    await searchFor("grips");
    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: "Count it in Lock-on grips" }));
    });
    expect(within(line()).getByRole("alert")).toHaveTextContent(UNREACHABLE);
    expect(recordButton()).toBeDisabled();

    // Refused, it is another request; so is another quantity.
    await press("Count it in Lock-on grips");
    countInAction.mockResolvedValue({ ok: false, error: "That location is inactive." });
    await press("Count it in Lock-on grips");
    expect(within(line()).getByRole("alert")).toHaveTextContent("That location is inactive.");
    await press("Count it in Lock-on grips");
    fireEvent.change(within(line()).getByLabelText(/^Quantity/), { target: { value: "2" } });
    countInAction.mockResolvedValue(counted(2));
    await press("Count in 2 Lock-on grips");
    const ids = asked().map((input) => input.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
    expect(new Set(ids).size).toBe(3);
    expect(asked().at(-1)).toMatchObject({ quantity: 2 });
    expect(recordButton()).toBeEnabled();
  });

  it("a colleague sold the last one while the sheet was open: it can be counted in where it was refused", async () => {
    // jsdom has no layout, and so nothing to scroll.
    Element.prototype.scrollIntoView = vi.fn();
    searchSaleableAction.mockResolvedValue(found([mine({ ...ROW, onHand: 1 })]));
    await openWithProduct();
    recordSaleAction.mockResolvedValue({
      ok: false,
      error: "There isn't that much stock at that location.",
      code: "insufficient_stock",
    });
    await press(/^Record sale/);
    expect(screen.getByText(/There isn't that much stock/)).toBeInTheDocument();
    countInAction.mockResolvedValue(counted(1));
    await press("Count it in Inner tube 700c");
    expect(asked()).toMatchObject([{ quantity: 1 }]);
    expect(screen.queryByText(/There isn't that much stock/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Count it in/ })).toBeNull();
    expect(recordButton()).toBeEnabled();
  });

  it("sold out between the page and Sell: the line is there, to be counted in", async () => {
    searchSaleableAction.mockResolvedValue(found([], [mine({ ...ROW, onHand: 0 })]));
    await openWithProduct();
    expect(screen.queryByText(/no longer available/)).toBeNull();
    expect(screen.getByText("None recorded at Shop floor.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Count it in Inner tube 700c" })).toBeEnabled();
    expect(countInAction).not.toHaveBeenCalled();
  });

  it("added again, a line takes the count of the newest search", async () => {
    searchSaleableAction.mockResolvedValue(found([{ ...ROW, onHand: 1 }]));
    const qty = await openWithProduct();
    searchSaleableAction.mockResolvedValue(found([{ ...ROW, onHand: 5 }]));
    await searchFor("tube");
    fireEvent.click(screen.getByRole("option", { name: /^Inner tube/ }));
    expect(qty).toHaveValue("2");
    expect(screen.queryByText(/^Only /)).toBeNull();
    expect(recordButton()).toBeEnabled();
  });
});

describe("RecordSaleSheet with the customer beside the screen", () => {
  const WITH_COST = { ...ROW, cost: "3.00" };
  const LUBE = {
    ...ROW,
    key: "lube",
    productId: "9a000000-0000-4000-8000-000000000011",
    title: "Dry chain lube",
    unitPrice: "16.00",
    cost: "7.00",
  };

  beforeEach(() => {
    searchSaleableAction.mockResolvedValue(found([WITH_COST, LUBE], [], "0.3"));
  });
  afterEach(() => window.localStorage.clear());

  async function openSale() {
    render(
      <ToastProvider>
        <RecordSaleButton viewCosts />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New sale" }));
    await add(/^Inner tube/);
  }
  async function add(name: RegExp) {
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "tube" } });
    fireEvent.click(await screen.findByRole("option", { name }));
  }

  it("keeps the search for the next item under the lines", async () => {
    await openSale();
    expect(screen.getByLabelText("Add another item")).toHaveValue("");
    await add(/^Dry chain lube/);
    const items = within(screen.getByRole("list", { name: "Items on this sale" }));
    expect(items.getAllByRole("listitem")).toHaveLength(2);
    expect(recordButton()).toHaveTextContent("24.00");
  });

  it("shows no cost, yield or Cult Commons until staff open it, and then remembers it", async () => {
    await openSale();
    const costs = screen.getByText("Cost and yield").closest("details")!;
    expect(costs.open).toBe(false);
    expect(screen.queryByText(/Preview: cost/)).toBeNull();
    costs.open = true;
    fireEvent(costs, new Event("toggle"));
    expect(window.localStorage.getItem("bicii.costs-open.v1")).toBe("1");
    expect(screen.getByRole("region", { name: "Preview" })).toHaveTextContent("$5.00");
  });

  it("names the selling price once the price differs from it", async () => {
    await openSale();
    expect(screen.queryByText(/^Selling price/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Price each/), { target: { value: "6.50" } });
    expect(screen.getByText("Selling price $8.00")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Price each/)).toHaveAccessibleDescription("Selling price $8.00");
  });
});
