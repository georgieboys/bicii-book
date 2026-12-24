/**
 * The product sheet. The frame grade (D260): offered for frames only; its
 * base price goes into Sale price with Use it; a failed save keeps the chosen
 * grade and category (React asks to reset the form after every action, see
 * use-focus-invalid). A new product: what makes it sellable is on one sheet,
 * with how many are there already; the rest is folded away.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (href: string) => push(href), refresh: vi.fn() }),
}));

const updateProduct = vi.fn();
const createProduct = vi.fn();
const createUniqueItem = vi.fn();
vi.mock("@/app/(staff)/inventory/actions", () => ({
  createProduct: (_: unknown, formData: FormData) => createProduct(Object.fromEntries(formData)),
  createUniqueItem: (_: unknown, formData: FormData) =>
    createUniqueItem(Object.fromEntries(formData)),
  searchShopBikes: vi.fn(),
  updateProduct: (...args: unknown[]) => updateProduct(...args),
}));

import { ProductSheet, type ProductFields } from "@/components/domain/product-sheet";
import { ToastProvider } from "@/components/ui/toast";

const FRAMES = { id: "c0000000-0000-4000-8000-000000000001", name: "Frames & forks" };
const SADDLES = { id: "c0000000-0000-4000-8000-000000000002", name: "Saddles" };
const GRADES = [
  { grade: "B", suggestedPrice: "400.00", currency: "SGD" },
  { grade: "B+", suggestedPrice: "500.00", currency: "SGD" },
];

const frame = (overrides: Partial<ProductFields> = {}): ProductFields => ({
  id: "d0000000-0000-4000-8000-000000000144",
  name: "Marin Bolinas Ridge steel frame and fork",
  sku: null,
  brand: "Marin",
  categoryId: FRAMES.id,
  description: null,
  defaultSalePrice: "470.00",
  reorderPoint: null,
  active: true,
  trackingType: "unique",
  frameGrade: null,
  updatedAt: "2026-11-22T02:00:00.123456+00:00",
  ...overrides,
});

function open(product: ProductFields) {
  return render(
    <ToastProvider>
      <ProductSheet
        open
        onOpenChange={vi.fn()}
        product={product}
        categories={[FRAMES, SADDLES]}
        frameGrades={GRADES}
        locations={[]}
        defaultLocationId={null}
        viewCosts={false}
      />
    </ToastProvider>,
  );
}

beforeEach(() => {
  for (const mock of [push, updateProduct, createProduct, createUniqueItem]) mock.mockReset();
});

describe("ProductSheet frame grade (D260)", () => {
  it("offers the grade for a frame and puts its base price in with Use it", () => {
    open(frame());
    const price = screen.getByLabelText("Sale price") as HTMLInputElement;
    expect(price.value).toBe("470.00");
    fireEvent.change(screen.getByLabelText("Frame grade"), { target: { value: "B+" } });
    expect(screen.getByText(/Base price for B\+/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use it" }));
    expect(price.value).toBe("500.00");
  });

  it("does not offer a grade outside a frames category", () => {
    open(frame({ categoryId: SADDLES.id }));
    expect(screen.queryByLabelText("Frame grade")).toBeNull();
  });

  it("keeps the chosen grade through a failed save, and sends it again", async () => {
    updateProduct.mockResolvedValue({ ok: false, error: "Not saved.", fieldErrors: {} });
    open(frame());
    fireEvent.change(screen.getByLabelText("Frame grade"), { target: { value: "B+" } });
    const save = screen.getByRole("button", { name: "Save" });
    await act(async () => {
      fireEvent.click(save);
    });
    await waitFor(() => expect(updateProduct).toHaveBeenCalledTimes(1));
    expect((updateProduct.mock.calls[0][1] as FormData).get("frameGrade")).toBe("B+");
    await waitFor(() => expect(screen.getByText("Not saved.")).toBeTruthy());
    expect(screen.getByLabelText("Frame grade")).toHaveValue("B+");
    expect(screen.getByLabelText("Category")).toHaveValue(FRAMES.id);
    await act(async () => {
      fireEvent.click(save);
    });
    await waitFor(() => expect(updateProduct).toHaveBeenCalledTimes(2));
    expect((updateProduct.mock.calls[1][1] as FormData).get("frameGrade")).toBe("B+");
  });
});

describe("a new product", () => {
  const FLOOR = { id: "1c000000-0000-4000-8000-000000000001", name: "Shop floor", active: true };
  const STORE = { id: "1c000000-0000-4000-8000-000000000002", name: "Storage", active: true };
  const CLOSED = { id: "1c000000-0000-4000-8000-000000000003", name: "Old shed", active: false };

  const openNew = ({ adjustStock = true, locations = [FLOOR, STORE, CLOSED] } = {}) =>
    render(
      <ToastProvider>
        <ProductSheet
          open
          onOpenChange={vi.fn()}
          categories={[FRAMES, SADDLES]}
          frameGrades={GRADES}
          locations={locations}
          defaultLocationId={FLOOR.id}
          viewCosts
          adjustStock={adjustStock}
        />
      </ToastProvider>,
    );
  const type = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add product" }));
    });
  const saved = (countError: string | null = null) => ({
    ok: true,
    data: { id: "x", created: true, countError },
  });

  it("counts what is there already with the same save, and once however often it is sent", async () => {
    createProduct.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    openNew();
    expect(screen.getByLabelText(/^Name/)).toHaveFocus();
    type(/^Name/, "Chain lube");
    type("Category", SADDLES.id);
    type("Sale price", "12");
    expect(screen.getByLabelText("In stock now")).toHaveValue("0");
    expect(screen.queryByRole("radiogroup", { name: "Kept at" })).toBeNull();
    type("In stock now", "6");
    const places = screen.getByRole("radiogroup", { name: "Kept at" });
    expect(
      within(places)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["Shop floor", "Storage"]);
    fireEvent.click(within(places).getByRole("radio", { name: "Storage" }));

    await save();
    expect(screen.getByText(/^Couldn't reach the server/)).toBeInTheDocument();
    createProduct.mockResolvedValue(saved());
    await save();
    const [first, second] = createProduct.mock.calls.map(([sent]) => sent);
    expect(first).toMatchObject({
      trackingType: "quantity",
      name: "Chain lube",
      categoryId: SADDLES.id,
      inStock: "6",
      locationId: STORE.id,
    });
    expect(first.countId).not.toBe(first.id);
    expect(second).toEqual(first);
    expect(await screen.findByText("Product added")).toBeInTheDocument();
    expect(push).toHaveBeenCalledWith(`/products/${first.id}`);
  });

  it("opens the product when only its count was refused, and says what to do", async () => {
    createProduct.mockResolvedValue(saved("That location is inactive."));
    openNew();
    type(/^Name/, "Chain lube");
    type("In stock now", "6");
    await save();
    expect(
      await screen.findByText("Added. The count wasn't saved: use Adjust stock."),
    ).toBeInTheDocument();
    expect(screen.getByText("That location is inactive.")).toBeInTheDocument();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("asks for a count only who may adjust stock, and only with a place to keep it", () => {
    const { unmount } = openNew({ adjustStock: false });
    expect(screen.queryByLabelText("In stock now")).toBeNull();
    unmount();
    openNew({ locations: [CLOSED] });
    expect(screen.queryByLabelText("In stock now")).toBeNull();
    expect(screen.getByRole("button", { name: "Add product" })).toBeEnabled();
  });

  it("asks a unique one for its unit, and once for a price and a cost", async () => {
    createUniqueItem.mockResolvedValue({
      ok: true,
      data: { productId: "x", unit: { id: "u", shortId: "U-000007" }, unitError: null },
    });
    openNew();
    fireEvent.click(screen.getByRole("radio", { name: "Unique" }));
    expect(screen.queryByLabelText("In stock now")).toBeNull();
    expect(screen.queryByLabelText("Reorder point")).toBeNull();
    expect(screen.getAllByLabelText(/price$/i)).toHaveLength(1);
    expect(screen.getAllByLabelText(/cost$/i)).toHaveLength(1);
    type(/^Name/, "Frameset");
    type("Serial number", "SN-1");
    await save();
    const [sent] = createUniqueItem.mock.calls[0];
    expect(sent).toMatchObject({
      trackingType: "unique",
      serialNumber: "SN-1",
      locationId: FLOOR.id,
    });
    expect(sent).not.toHaveProperty("unitSalePrice");
    expect(await screen.findByText("Added U-000007")).toBeInTheDocument();
  });

  it("folds away what can wait, and opens it for a field to put right", async () => {
    createProduct.mockResolvedValue({
      ok: false,
      error: "Check the marked fields.",
      fieldErrors: { sku: ["Another product already has this SKU."] },
      values: { name: "Chain lube", sku: "LUBE-1" },
    });
    openNew();
    type(/^Name/, "Chain lube");
    for (const label of ["SKU", "Brand", "Description", "Reorder point"]) {
      expect(screen.getByLabelText(label)).not.toBeVisible();
    }
    fireEvent.click(screen.getByText("More details"));
    expect(screen.getByLabelText("SKU")).toBeVisible();
    type("SKU", "LUBE-1");
    fireEvent.click(screen.getByText("More details"));
    expect(screen.getByLabelText("SKU")).not.toBeVisible();
    await save();
    expect(createProduct.mock.calls[0][0]).toMatchObject({ sku: "LUBE-1" });
    const sku = screen.getByLabelText("SKU");
    expect(sku).toBeVisible();
    expect(sku).toHaveFocus();
    expect(sku).toHaveValue("LUBE-1");
  });
});
