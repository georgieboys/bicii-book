import type { Metadata } from "next";

import { PlacedStock, ProductRow } from "@/components/domain/product-row";
import { SearchField } from "@/components/domain/search-field";
import { ShortId } from "@/components/domain/short-id";
import { EmptyState } from "@/components/ui/empty-state";
import { ChevronRightIcon, SearchIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { RowLink, RowList } from "@/components/ui/row-list";
import { early, requireStaffWith } from "@/lib/auth/session";
import { PART_HITS, searchParts, type PartOption } from "@/lib/domain/inventory";
import { staffSearch } from "@/lib/domain/search";
import { logger } from "@/lib/logger";
import { groupHits, hrefForHit, type SearchHit } from "@/lib/search";
import { readQuery } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

import { RecentSearches, RememberOnOpen } from "./recent-searches";

export const metadata: Metadata = { title: "Search" };

const isStock = (hit: SearchHit) => hit.kind === "product" || hit.kind === "inventory_unit";

/**
 * Global search (SPEC §20) over staff_search: customers by name, phone or
 * email; bikes by B- number, serial number (ignoring case, spaces and
 * dashes), brand, model, colour or owner; jobs by J- number and, until they
 * are collected or cancelled, by their customer or bike (either puts Jobs
 * first); products by P- number, SKU, name or brand with their stock ("N in
 * stock", from the RPC's subtitle) and units by U- number, serial or product
 * name with their status. Otherwise exact short IDs, SKUs and serial numbers
 * come first. Later kinds join as their phases land.
 */
export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const q = readQuery(params.q);
  // Price, count and place of the stock found: asked for beside the search, not after it.
  const stock = early(q ? searchParts(supabase, q, { viewCosts: false }) : Promise.resolve([]));
  // Nothing typed answers nothing, without asking.
  const [, { items: hits, more }] = await requireStaffWith(staffSearch(supabase, q));
  const parts = await stock.catch((err) => {
    logger.error({ err }, "search: prices and places failed to load");
    return [];
  });
  // Of a product further down, `parts` may know only some units.
  const asked = hits.filter(isStock).slice(0, PART_HITS);
  const groups = groupHits(hits);

  return (
    <>
      <PageHeader title="Search" />
      <SearchField
        label="Search customers, bikes, jobs and stock"
        placeholder="Name, phone, serial, SKU or number"
        autoFocus={!q}
        remember
      />
      {!q ? (
        <RecentSearches
          empty={
            <EmptyState
              icon={<SearchIcon />}
              title="Find a customer, bike, job or stock"
              description="Type part of a name, the last digits of a phone number, a serial number, a SKU, or a B-, J-, P- or U- number. Jobs still in the shop are found by their customer or bike too."
            />
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<SearchIcon />}
          title={`Nothing matches “${q}”`}
          description="Check the spelling, try fewer words, or search by phone digits, serial number, SKU, or a B-, J-, P- or U- number. Archived records are not searched; find them under Customers, Bikes or Inventory."
        />
      ) : (
        <RememberOnOpen q={q}>
          {more ? (
            <p className="text-sm text-dust-700">
              Showing the {hits.length} best matches; there are more. Add more of the name, phone,
              serial number or B- number to narrow it down.
            </p>
          ) : null}
          {groups.map((group) => (
            <section
              key={group.kind}
              aria-labelledby={`results-${group.kind}`}
              className="flex flex-col gap-2"
            >
              <h2 id={`results-${group.kind}`} className="eyebrow text-dust-500">
                {/* Cut off: a count would read as the total. */}
                {more ? group.label : `${group.label} (${group.hits.length})`}
              </h2>
              <RowList label={group.label}>
                {group.hits.map((hit) =>
                  isStock(hit) ? (
                    <StockRow key={hit.id} hit={hit} parts={asked.includes(hit) ? parts : []} />
                  ) : (
                    <RowLink key={hit.id} href={hrefForHit(hit)}>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="line-clamp-2 font-medium break-words">{hit.title}</span>
                        {hit.subtitle ? (
                          <span className="truncate text-sm text-dust-500">{hit.subtitle}</span>
                        ) : null}
                      </span>
                      {hit.shortId ? <ShortId value={hit.shortId} /> : null}
                      <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
                    </RowLink>
                  ),
                )}
              </RowList>
            </section>
          ))}
        </RememberOnOpen>
      )}
    </>
  );
}

/**
 * A product or a unit found. What the shop can use or sell has its price,
 * and a product its count and place, from `parts`; anything else (inactive,
 * sold, on a job) has the search's own words. A unit's begin with its status.
 */
function StockRow({ hit, parts }: { hit: SearchHit; parts: readonly PartOption[] }) {
  const product = hit.kind === "product";
  const found = parts.filter((p) => (product ? p.productId : p.unitId) === hit.id);
  const [first] = found;
  return (
    <ProductRow
      href={hrefForHit(hit)}
      name={hit.title}
      shortId={hit.shortId}
      // Units of one product may each have a price: then only their own rows say it.
      price={found.every((p) => p.salePrice === first?.salePrice) ? first : undefined}
    >
      {product && first ? (
        <>
          <PlacedStock
            onHand={first.onHandTotal}
            places={first.byLocation}
            unique={first.kind === "unit"}
            availableUnits={found.length}
          />
          {/* "SKU · brand · 34 in stock" without the count, which the badge says. */}
          <span className="min-w-0 break-words">
            {hit.subtitle?.split(" · ").slice(0, -1).join(" · ")}
          </span>
        </>
      ) : (
        <span className="min-w-0 break-words">{hit.subtitle}</span>
      )}
    </ProductRow>
  );
}
