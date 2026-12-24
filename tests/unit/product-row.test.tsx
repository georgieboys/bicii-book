/**
 * A product as a row of Inventory and Search: price beside the name, how many
 * there are and where first under it.
 */
import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";

import { PlacedStock, ProductRow } from "@/components/domain/product-row";

const FLOOR = "Shop floor";
const STORE = "Workshop store";

/** The badge's words and its tone. */
function badge(props: Partial<ComponentProps<typeof PlacedStock>>) {
  const { container } = render(<PlacedStock onHand={0} places={[]} {...props} />);
  const el = container.firstElementChild!;
  return [el.textContent, /bg-(\w+)-soft/.exec(el.className)?.[1]];
}

describe("PlacedStock", () => {
  it("names the place, and the total when another place has some too", () => {
    const places = [
      { name: FLOOR, onHand: 9 },
      { name: STORE, onHand: 0 },
    ];
    expect(badge({ onHand: 9, places })).toEqual(["9 at Shop floor", "done"]);
    expect(badge({ onHand: 9, places, reorderPoint: 10 })).toEqual(["9 at Shop floor", "waiting"]);
    expect(
      badge({
        onHand: 1220,
        places: [
          { name: FLOOR, onHand: 1200 },
          { name: STORE, onHand: 20 },
        ],
      }),
    ).toEqual(["1,200 at Shop floor · 1,220 total", "done"]);
    expect(
      badge({
        onHand: 4,
        places: [
          { name: FLOOR, onHand: 0 },
          { name: STORE, onHand: 4 },
        ],
      }),
    ).toEqual(["4 at Workshop store", "done"]);
    // The rest is at a location no longer in use, which a search leaves out.
    expect(badge({ onHand: 12, places })[0]).toBe("9 at Shop floor · 12 total");
  });

  it("keeps the words for none and for a count to redo, and marks one place below zero", () => {
    expect(badge({ onHand: 0, places: [{ name: FLOOR, onHand: 0 }] })).toEqual([
      "Out of stock",
      "danger",
    ]);
    expect(badge({ onHand: -2, places: [{ name: FLOOR, onHand: -2 }] })).toEqual([
      "−2 (recount needed)",
      "danger",
    ]);
    expect(
      badge({
        onHand: 8,
        places: [
          { name: FLOOR, onHand: -2 },
          { name: STORE, onHand: 10 },
        ],
      }),
    ).toEqual(["−2 at Shop floor · 8 total", "danger"]);
  });

  it("counts the units of a unique product", () => {
    const places = [{ name: FLOOR, onHand: 1 }];
    expect(badge({ onHand: 1, places, unique: true, availableUnits: 1 })).toEqual([
      "1 available",
      "done",
    ]);
    expect(badge({ onHand: 1, places, unique: true })).toEqual(["None available", "danger"]);
  });
});

describe("ProductRow", () => {
  const row = (price?: ComponentProps<typeof ProductRow>["price"]) =>
    render(
      <ProductRow
        href="/products/p1"
        name="Road disc brake pads, resin (pair)"
        shortId="P-000001"
        price={price}
      >
        <span>34 at Shop floor</span>
      </ProductRow>,
    );

  it("is one link that reads name, price, number, count", () => {
    row({ salePrice: "28.00", currency: "SGD" });
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/products/p1");
    expect(link).toHaveTextContent(
      "Road disc brake pads, resin (pair)$28.00P-00000134 at Shop floor",
    );
  });

  it("says when there is no price, and nothing where it was not read or units differ", () => {
    row({ salePrice: null, currency: "SGD" });
    expect(screen.getByRole("link")).toHaveTextContent("No price");
    row();
    row({ salePrice: undefined, currency: "SGD" });
    const [, notRead, differ] = screen.getAllByRole("link");
    expect(notRead).not.toHaveTextContent(/price|\$/);
    expect(differ).not.toHaveTextContent(/price|\$/);
  });
});
