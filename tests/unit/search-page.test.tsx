/**
 * The stock a search finds: price, count and place come from part_options,
 * asked for beside the search, and never a cost. What it leaves out keeps the
 * search's own words. The page is called as the async function it is.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/auth/session", () => ({
  early: (reading: Promise<unknown>) => (reading.catch(() => {}), reading),
  requireStaffWith: async (reading: Promise<unknown>) => [{}, await reading],
}));
const logged = vi.fn();
vi.mock("@/lib/logger", () => ({ logger: { error: (...args: unknown[]) => logged(...args) } }));
const staffSearch = vi.fn();
vi.mock("@/lib/domain/search", () => ({
  staffSearch: (...args: unknown[]) => staffSearch(...args),
}));
const searchParts = vi.fn();
vi.mock("@/lib/domain/inventory", () => ({
  PART_HITS: 20,
  searchParts: (...args: unknown[]) => searchParts(...args),
}));

const { default: SearchPage } = await import("@/app/(staff)/search/page");

const hit = (kind: string, id: string, title: string, subtitle: string) => ({
  kind,
  id,
  title,
  subtitle,
  shortId: id,
  rank: 0.8,
});
const PADS = hit("product", "P-000001", "Brake pads", "SHI-L05A-RF · Shimano · 34 in stock");
const CRANK = hit("product", "P-000026", "Dura-Ace crankset", "Shimano · Unique item");
const counted = {
  kind: "product",
  productId: PADS.id,
  salePrice: "28.00",
  currency: "SGD",
  onHandTotal: 54,
  byLocation: [
    { locationId: "l1", name: "Shop floor", onHand: 34 },
    { locationId: "l2", name: "Workshop store", onHand: 20 },
  ],
};
const unit = (unitId: string, salePrice: string) => ({
  kind: "unit",
  productId: CRANK.id,
  unitId,
  salePrice,
  currency: "SGD",
  onHandTotal: 1,
  byLocation: [{ locationId: "l1", name: "Shop floor", onHand: 1 }],
});

/** The page for "shimano" when the search finds `hits` and part_options offers `parts`. */
async function results(hits: unknown[], parts: unknown[] | Error) {
  staffSearch.mockResolvedValue({ items: hits, more: false });
  if (parts instanceof Error) searchParts.mockRejectedValue(parts);
  else searchParts.mockResolvedValue(parts);
  render(await SearchPage({ searchParams: Promise.resolve({ q: "shimano" }) } as never));
  return screen.getAllByRole("link").map((link) => link.textContent);
}

beforeEach(() => vi.clearAllMocks());

describe("Search: products and units", () => {
  it("shows price, count and place, and asks for them without costs", async () => {
    expect(await results([PADS], [counted])).toEqual([
      "Brake pads$28.00P-00000134 at Shop floor · 54 totalSHI-L05A-RF · Shimano",
    ]);
    expect(searchParts).toHaveBeenCalledExactlyOnceWith({}, "shimano", { viewCosts: false });
  });

  it("shows how many of a unique product are available, and a unit's price beside its status", async () => {
    const available = hit("inventory_unit", "U-000004", CRANK.title, "Available · Shop floor");
    const sold = hit("inventory_unit", "U-000005", CRANK.title, "Sold · Shop floor");
    expect(await results([CRANK, available, sold], [unit("U-000004", "1250.00")])).toEqual([
      "Dura-Ace crankset$1,250.00P-0000261 availableShimano",
      "Dura-Ace crankset$1,250.00U-000004Available · Shop floor",
      "Dura-Ace cranksetU-000005Sold · Shop floor",
    ]);
  });

  it("says from what to what the units of one product sell", async () => {
    const parts = [unit("U-000004", "1250.00"), unit("U-000007", "990.00")];
    expect(await results([CRANK], parts)).toEqual([
      "Dura-Ace crankset$990.00 to $1,250.00P-0000262 availableShimano",
    ]);
  });

  it("keeps the search's words for what part_options leaves out or was not asked about", async () => {
    // The units before it take the 20 places part_options looks at.
    const units = Array.from({ length: 20 }, (_, i) =>
      hit("inventory_unit", `U-${i}`, CRANK.title, "Available · Shop floor"),
    );
    const inactive = hit(
      "product",
      "P-000016",
      "Old chain",
      "KMC-OLD · KMC · 0 in stock · Inactive",
    );
    const rows = await results([inactive, ...units, CRANK], [unit("U-3", "1250.00")]);
    expect(rows.slice(0, 2)).toEqual([
      "Old chainP-000016KMC-OLD · KMC · 0 in stock · Inactive",
      "Dura-Ace cranksetP-000026Shimano · Unique item",
    ]);
  });

  it("still shows what was found when the prices cannot be read", async () => {
    expect(await results([PADS], new Error("timeout"))).toEqual([
      "Brake padsP-000001SHI-L05A-RF · Shimano · 34 in stock",
    ]);
    expect(logged).toHaveBeenCalledOnce();
  });
});
