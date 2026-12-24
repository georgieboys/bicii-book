import type { ComponentProps, ReactNode } from "react";

import { ShortId } from "@/components/domain/short-id";
import { StockBadge } from "@/components/domain/stock-badge";
import { ChevronRightIcon } from "@/components/ui/icons";
import { RowLink } from "@/components/ui/row-list";
import { cn } from "@/lib/cn";
import { signedQuantity } from "@/lib/inventory";
import { priceRange } from "@/lib/money";

/**
 * A product or a unit as a row of Inventory and Search: what it is and what
 * it sells for, then its number and what `children` say, how many and where
 * first. The name is never cut: a size stands at its end. Customers at the
 * counter read these rows too, so never a cost.
 */
export function ProductRow({
  href,
  name,
  shortId,
  price,
  children,
}: {
  href: string;
  name: string;
  shortId: string | null;
  /** What it sells for, one price for each unit of a unique product. Left out where not read. */
  price?: { salePrices: readonly (string | null)[]; currency: string };
  children: ReactNode;
}) {
  const amount = price ? priceRange(price.salePrices, price.currency) : null;
  return (
    <RowLink href={href}>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 font-medium break-words">{name}</span>
          {price ? (
            // "$900.00 to $1,200.00" takes two lines rather than the name's room.
            <span
              className={cn(
                "max-w-[45%] shrink-0 text-right tabular-nums",
                amount ? "font-semibold" : "text-dust-500",
              )}
            >
              {amount ?? "No price"}
            </span>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-dust-500">
          {shortId ? <ShortId value={shortId} /> : null}
          {children}
        </span>
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
    </RowLink>
  );
}

/** "1,200", or "−2" with a real minus sign. */
const plain = (n: number) => signedQuantity(n).replace(/^\+/, "");

/**
 * How many there are and where, as a StockBadge: "9 at Shop floor", or "12 at
 * Shop floor · 20 total" when that is not all of it (`places` come in the
 * shop's order; the first with a count is named). None, fewer than none and
 * units keep the badge's own words. A long name of a place wraps.
 */
export function PlacedStock({
  places,
  ...stock
}: Omit<ComponentProps<typeof StockBadge>, "negativeLocations" | "label" | "className"> & {
  places: readonly { name: string; onHand: number }[];
}) {
  const first = places.find((p) => p.onHand !== 0);
  const total = first?.onHand === stock.onHand ? "" : ` · ${plain(stock.onHand)} total`;
  return (
    <StockBadge
      {...stock}
      negativeLocations={places.filter((p) => p.onHand < 0).length}
      label={
        first && stock.onHand > 0 && !stock.unique
          ? `${plain(first.onHand)} at ${first.name}${total}`
          : undefined
      }
      // Badge never wraps by itself; ! because its own class comes later in the sheet.
      className="max-w-full rounded-xl whitespace-normal!"
    />
  );
}
