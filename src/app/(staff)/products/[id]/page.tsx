import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdjustStockButton } from "@/components/domain/adjust-stock-sheet";
import { ArchiveControl } from "@/components/domain/archive-control";
import { HistoryList, MovementList } from "@/components/domain/movement-list";
import { NoActiveLocation } from "@/components/domain/no-active-location";
import { PhotoGrid } from "@/components/domain/photo-grid";
import { ChangeOwnerButton } from "@/components/domain/change-owner-sheet";
import { ReceiveItemButton } from "@/components/domain/consignment-intake-sheet";
import { ConsignmentItemRow } from "@/components/domain/consignment-item-row";
import { CostDetails } from "@/components/domain/cost-details";
import { HeaderPrintLabel, LabelsCard } from "@/components/domain/labels-card";
import { ProductGroupButton } from "@/components/domain/product-group-controls";
import { EditProductButton } from "@/components/domain/product-sheet";
import { PUBLIC_PREVIEW_ID } from "@/components/domain/public-preview";
import { PublicationControls } from "@/components/domain/publication-card";
import { ProductPurchasingCard } from "@/components/domain/purchasing/product-purchasing-card";
import { RecordSaleButton } from "@/components/domain/record-sale-sheet";
import { OnlineCard } from "@/components/domain/shopify/online-card";
import { ShortId, ShortIdLink } from "@/components/domain/short-id";
import { SplitToUniqueButton } from "@/components/domain/split-to-unique-sheet";
import { StockBadge } from "@/components/domain/stock-badge";
import { StockTransferButton } from "@/components/domain/stock-transfer-sheet";
import { AddUnitButton } from "@/components/domain/unit-sheet";
import { TabTitle } from "@/components/shell/tab-title";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ChevronRightIcon } from "@/components/ui/icons";
import { RowList } from "@/components/ui/row-list";
import { RecordHeader } from "@/components/ui/record-header";
import { StatusPill } from "@/components/ui/status-pill";
import { TapLink } from "@/components/ui/tap-link";
import { hasPermission } from "@/lib/auth/permissions";
import { reconciliationHref } from "@/lib/reconciliation";
import { requireStaff, requireStaffWith } from "@/lib/auth/session";
import {
  CONSIGNED_LOW_STOCK_NOTE,
  CONSIGNED_PRICE_NOTE,
  CONSIGNED_STOCK_NOTE,
  canReceiveOntoProduct,
  consignmentStatusPill,
} from "@/lib/consignment";
import { resolvePrintPreset } from "@/lib/domain/labels";
import { getProductPage } from "@/lib/domain/product-page";
import { shopifyConnection } from "@/lib/integrations/shopify/client";
import {
  publicationLabel,
  publicationTone,
  signedQuantity,
  stockLabel,
  stockPlaces,
  unitStatusLabel,
  unitStatusTone,
} from "@/lib/inventory";
import { describeProductEvent } from "@/lib/inventory-history";
import { formatMoney, priceRange } from "@/lib/money";
import { parsePrintParams } from "@/lib/printing/print-sheet";
import { offlineReason, publishBlockedReason, relativeAgo } from "@/lib/shopify";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";

import { toIntakeContext } from "../../consignment/intake-context";

export const metadata: Metadata = { title: "Product" };

const plain = (n: number) => signedQuantity(n).replace(/^\+/, "");

/**
 * One product (SPEC §11, §12, §21): its P- number large, name, price and
 * where it is, SKU, brand, category and publication; stock by location with
 * the total (a low-stock note at or below the reorder point, "recount
 * needed" for a location below zero, D23); for a unique product its units
 * first; the selling price (public.selling_prices) and, only for view_costs
 * holders, cost (a consigned product: the amount owed on its next
 * consignment, D44), expected yield and Cult Commons (the DTO has none
 * otherwise); photos (internal or public, never customer); recent
 * movements; history; archive. Adjust stock needs adjust_stock, Transfer,
 * Edit details, Add unit and Archive need manage_inventory. The
 * publication card (D26) shows the status, the manual moves
 * (manage_inventory), what publishing needs, the QR URL and what the public
 * sees; "Split off as unique item" (D28) needs both adjust_stock and
 * manage_inventory and is offered on counted products.
 * Phase 6: Sell (any staff, D48) on an active counted product with stock,
 * shop-owned or consigned (its oldest consignment with stock first, D45),
 * and on a unique product with exactly one unit to sell.
 * Phase 8: Print label (any staff) in the header of a counted product and
 * the Labels card (D56–D59); a unique product's labels are its units'
 * (D57). `?print=1&qty=N&reprint={job}` opens the print sheet preset.
 * Phase 10: the "Online (Shopify)" card (every staff member sees the sync
 * status; manage_inventory switches Publish online and runs Sync now;
 * D84, D86).
 * D162: Change owner (admins only, the highest role) on an active shop
 * product counted by quantity makes its stock a consignor's.
 * Receive consigned stock (manage_consignments) on an active, unarchived
 * consignment product takes stock in on it (create_consignment_item with
 * its product_id), so a consigned product with no stock can be restocked.
 */
export default async function ProductPage({ params, searchParams }: PageProps<"/products/[id]">) {
  const [{ id }, query, supabase] = await Promise.all([params, searchParams, createClient()]);
  if (!isUuid(id)) {
    await requireStaff();
    notFound();
  }
  // One read holds the whole page (ADR-031). The preset is awaited only for
  // a product that exists: an unknown id is a 404, never the preset's error.
  const presetQuery = resolvePrintPreset(supabase, "product", id, parsePrintParams(query));
  presetQuery.catch(() => {});
  const [staff, page] = await requireStaffWith(getProductPage(supabase, id));
  if (!page) notFound();
  const {
    product,
    locations,
    labels,
    qr,
    online,
    grouping,
    purchasing,
    consignments,
    reserved,
    categories,
    frameGrades,
    groups,
    ccRate,
  } = page;
  const preset = await presetQuery;
  const viewCosts = hasPermission(staff, "view_costs");
  const manage = hasPermission(staff, "manage_inventory");
  const canAdjust = hasPermission(staff, "adjust_stock");
  // D50: consigned stock moves only through intake, sale, restock, a job,
  // return to the consignor and transfers.
  const consigned = product.ownershipType === "consignment";
  const counted = product.trackingType === "quantity";
  const archived = product.archivedAt !== null;
  const receive = canReceiveOntoProduct(
    { ownershipType: product.ownershipType, active: product.active, archived },
    hasPermission(staff, "manage_consignments"),
  );
  const intake = receive ? toIntakeContext({ locations, categories, ccRate }, staff) : null;
  // What the count misses can be sold too: consigned stock is received with
  // the sale (D267), the shop's own is counted in on it by who may adjust it.
  const sellable =
    counted &&
    !archived &&
    product.active &&
    product.ownershipType !== "customer_owned" &&
    (consigned || canAdjust || product.stock.some((s) => s.onHand > 0));
  const available = product.units.filter((u) => u.status === "available" && !u.archived);
  // The one unit there is to sell. Of several, each is sold from its own page.
  const only =
    available.length === 1 && product.ownershipType !== "customer_owned" ? available[0] : null;
  // Those that can be sold first.
  const units = [...available, ...product.units.filter((u) => !available.includes(u))];
  const sheetStock = product.stock.map((s) => ({
    locationId: s.locationId,
    name: s.name,
    active: s.active,
    onHand: s.onHand,
  }));
  const negative = product.stock.filter((s) => s.onHand < 0);
  // D162: only the highest role changes whose stock it is.
  const changeOwner =
    staff.role === "admin" &&
    counted &&
    !archived &&
    product.active &&
    product.ownershipType === "shop_owned";
  const others = [product.brand, product.category?.name].filter((v): v is string => !!v);
  const meta = product.sku ? [product.sku, ...others] : others;
  const money = (v: string | null | undefined) =>
    v === null || v === undefined ? "Not set" : formatMoney(v, product.currency);
  // What a customer asks first: what it costs and where it is. A unique
  // product's units may each have a price of their own.
  const priced = available.length > 0 ? available : product.units;
  const price = priceRange(
    priced.length > 0 ? priced.map((u) => u.salePrice) : [product.salePrice],
    product.currency,
  );
  const places = counted
    ? stockPlaces(product.stock)
    : stockPlaces(
        product.stock.map((s) => ({
          name: s.name,
          onHand: available.filter((u) => u.location.id === s.locationId).length,
        })),
        { unique: true },
      );

  return (
    <>
      <TabTitle>{`${product.shortId} ${product.name}`}</TabTitle>
      <RecordHeader
        badges={
          <>
            <ShortId value={product.shortId} large />
            <StatusPill status={publicationTone(product.publicationStatus)}>
              {publicationLabel(product.publicationStatus)}
            </StatusPill>
            {archived ? <Badge tone="waiting">Archived</Badge> : null}
            {!product.active ? <Badge>Inactive</Badge> : null}
            {product.frameGrade ? <Badge tone="info">Grade {product.frameGrade}</Badge> : null}
          </>
        }
        title={product.name}
        actions={
          manage || only || counted ? (
            <>
              {sellable || only ? (
                <RecordSaleButton
                  label="Sell"
                  viewCosts={viewCosts}
                  preset={
                    only
                      ? { q: only.shortId, unitId: only.id }
                      : { q: product.shortId, productId: product.id }
                  }
                />
              ) : null}
              {counted ? (
                <HeaderPrintLabel
                  kind="product"
                  entityId={product.id}
                  shortId={product.shortId}
                  ctx={labels}
                  preset={preset}
                />
              ) : null}
              {manage ? (
                <EditProductButton
                  product={{
                    id: product.id,
                    name: product.name,
                    sku: product.sku,
                    brand: product.brand,
                    categoryId: product.category?.id ?? null,
                    description: product.description,
                    defaultSalePrice: product.defaultSalePrice,
                    // A consigned product's cost is its consignments' amount
                    // owed (D44, Edit terms), so it offers no Cost field.
                    ...(viewCosts && !consigned ? { cost: product.cost ?? null } : {}),
                    reorderPoint: product.reorderPoint,
                    active: product.active,
                    trackingType: product.trackingType,
                    frameGrade: product.frameGrade,
                    updatedAt: product.updatedAt,
                  }}
                  consigned={consigned}
                  frameGrades={frameGrades}
                  categories={
                    // An archived category stays choosable for a product
                    // already filed under it, so saving keeps it.
                    product.category && !categories.some((c) => c.id === product.category?.id)
                      ? [
                          ...categories,
                          { id: product.category.id, name: `${product.category.name} (archived)` },
                        ]
                      : categories
                  }
                  viewCosts={viewCosts && !consigned}
                />
              ) : null}
            </>
          ) : null
        }
      >
        <p className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-xl font-bold tabular-nums">{price ?? "No price yet"}</span>{" "}
          <span className={places ? "font-medium" : "font-medium text-danger-deep"}>
            {places ?? (counted ? stockLabel(product.onHand) : "None available")}
          </span>
        </p>
        {meta.length > 0 ? (
          <p className="text-dust-700">
            {product.sku ? <span className="font-mono">{product.sku}</span> : null}
            {product.sku && others.length > 0 ? " · " : null}
            {others.join(" · ")}
          </p>
        ) : null}
        <p className="text-sm text-dust-500">
          {counted ? "Counted by quantity" : "Unique: each item has its own U- number"}
          {consigned ? " · Consigned stock" : ""}
        </p>
      </RecordHeader>

      {!counted ? (
        <Card
          title="Units"
          actions={
            manage && !archived && !consigned ? (
              <AddUnitButton
                productId={product.id}
                locations={locations.locations}
                defaultLocationId={locations.defaultLocationId}
                viewCosts={viewCosts}
              />
            ) : null
          }
        >
          {units.length === 0 ? (
            <p className="text-dust-700">
              No units yet.{manage && !consigned ? " Add the item itself with Add unit." : ""}
            </p>
          ) : (
            <ul aria-label="Units" className="-mx-2 flex flex-col">
              {units.map((u) => (
                <li key={u.id}>
                  <TapLink
                    href={`/units/${u.id}`}
                    className="flex min-h-tap items-center gap-3 rounded-xl px-2 py-2 hover:bg-dust-100"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <ShortId value={u.shortId} />
                        <StatusPill status={unitStatusTone(u.status)}>
                          {unitStatusLabel(u.status)}
                        </StatusPill>
                      </span>
                      <span className="truncate text-sm text-dust-700">
                        {u.location.name}
                        {u.serialNumber ? (
                          <>
                            {" · S/N "}
                            <span className="font-mono">{u.serialNumber}</span>
                          </>
                        ) : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      {money(u.salePrice)}
                    </span>
                    <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
                  </TapLink>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Stock"
          actions={
            counted && !archived && (canAdjust || manage) ? (
              <>
                {canAdjust && !consigned ? (
                  <AdjustStockButton
                    productId={product.id}
                    productName={product.name}
                    stock={sheetStock}
                    defaultLocationId={locations.defaultLocationId}
                    viewCosts={viewCosts}
                  />
                ) : null}
                {manage ? (
                  <StockTransferButton
                    subject={{
                      kind: "product",
                      productId: product.id,
                      name: product.name,
                      stock: sheetStock,
                    }}
                  />
                ) : null}
                {canAdjust && manage && !consigned ? (
                  <SplitToUniqueButton
                    sourceProductId={product.id}
                    productName={product.name}
                    defaultSalePrice={product.defaultSalePrice}
                    stock={sheetStock}
                  />
                ) : null}
              </>
            ) : null
          }
        >
          <dl aria-label="Stock by location" className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
            {product.stock.map((s) => (
              <div key={s.locationId} className="contents">
                <dt className={s.active ? undefined : "text-dust-500"}>
                  {s.name}
                  {s.active ? "" : " (inactive)"}
                </dt>
                <dd
                  className={
                    s.onHand < 0
                      ? "text-right font-semibold text-danger-deep tabular-nums"
                      : "text-right tabular-nums"
                  }
                >
                  {plain(s.onHand)}
                </dd>
              </div>
            ))}
            <div className="contents">
              <dt className="border-t border-hairline pt-2 font-semibold">Total</dt>
              <dd className="border-t border-hairline pt-2 text-right font-bold tabular-nums">
                {plain(product.onHand)}
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <StockBadge
              onHand={product.onHand}
              reorderPoint={product.reorderPoint}
              negativeLocations={product.negativeLocations}
              unique={!counted}
              availableUnits={product.availableUnits}
            />
            {!counted && product.heldUnits > 0 ? (
              <Badge tone="waiting">{product.heldUnits} on a job</Badge>
            ) : null}
          </div>
          {reserved.length > 0 ? (
            <div className="mt-3 text-sm text-dust-700">
              <p>
                <span className="font-semibold text-ink">
                  {plain(reserved.reduce((n, r) => n + r.quantity, 0))} reserved for jobs:
                </span>{" "}
                arrived for these jobs and not fitted yet. They are not held, so don&apos;t sell or
                use them elsewhere.
              </p>
              <ul aria-label="Reserved for jobs" className="mt-1 flex flex-wrap gap-2">
                {reserved.map((r) => (
                  <li key={r.workOrderId} className="flex items-center gap-1">
                    <ShortIdLink href={`/jobs/${r.workOrderId}`} value={r.jobNumber} />
                    <span className="tabular-nums">× {plain(r.quantity)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {negative.length > 0 ? (
            <p className="mt-3 text-sm text-danger-deep">
              Recount needed at {negative.map((s) => s.name).join(" and ")}: parts used on jobs took
              the count below zero.
            </p>
          ) : null}
          {counted && product.low && negative.length === 0 && product.reorderPoint !== null ? (
            <p className="mt-3 text-sm text-waiting-deep">
              Low stock: at or below the reorder point of {product.reorderPoint}.
              {consigned ? ` ${CONSIGNED_LOW_STOCK_NOTE}` : ""}
            </p>
          ) : null}
          {consigned ? <p className="mt-3 text-sm text-dust-700">{CONSIGNED_STOCK_NOTE}</p> : null}
          {counted && locations.defaultLocationId === null ? (
            <p className="mt-3 text-sm text-dust-700">
              <NoActiveLocation />
            </p>
          ) : null}
          {/* Phase 9 (D106): this product's records against the movement ledger. */}
          <Link
            href={reconciliationHref({ all: true, productId: product.id })}
            className="mt-3 inline-flex min-h-tap items-center text-sm font-semibold underline"
          >
            Check against the ledger
          </Link>
        </Card>

        <Card title="Prices">
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
            <dt>Selling price</dt>
            <dd className="text-right font-semibold tabular-nums">{money(product.salePrice)}</dd>
          </dl>
          {consigned ? <p className="mt-2 text-sm text-dust-700">{CONSIGNED_PRICE_NOTE}</p> : null}
          {viewCosts ? (
            <>
              <CostDetails className="mt-4">
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
                  <dt>{consigned ? "Amount owed per item" : "Cost"}</dt>
                  <dd className="text-right">{money(product.effectiveCost)}</dd>
                  <dt>Expected yield</dt>
                  <dd className="text-right">{money(product.expectedYield)}</dd>
                  <dt>Cult Commons share</dt>
                  <dd className="text-right">{money(product.expectedCultCommons)}</dd>
                </dl>
                {consigned ? (
                  <p className="mt-2 text-sm text-dust-700">
                    The cost of each sale: what the consignor is owed on the consignment that sells
                    next. Change it with Edit terms on the item.
                  </p>
                ) : null}
              </CostDetails>
              {/* Work to do, and no figure: it stays in sight. */}
              {product.cost === null && !consigned ? (
                <p className="mt-3 text-sm text-waiting-deep">
                  No cost yet: this product can&apos;t go on a job until it has one.
                </p>
              ) : null}
            </>
          ) : null}
        </Card>
      </div>

      <Card title="Photos">
        <PhotoGrid
          target={{ entityType: "product", entityId: product.id }}
          photos={product.photos}
          canAdd={!archived}
        />
      </Card>

      <Card title="Publication">
        <PublicationControls
          productId={product.id}
          status={product.publicationStatus}
          trackingType={product.trackingType}
          availableUnits={product.availableUnits}
          requirements={product.requirements}
          qrUrl={qr}
          isAdmin={staff.role === "admin"}
          preview={product.publicPreview}
          canManage={manage}
        />
      </Card>

      <OnlineCard
        productId={product.id}
        online={online}
        syncedAgo={online.lastPushedAt ? relativeAgo(online.lastPushedAt) : null}
        blockedReason={publishBlockedReason({
          canManage: manage,
          publishOnline: online.publishOnline,
          publicationStatus: product.publicationStatus,
          ownershipType: product.ownershipType,
          archived,
          // A unique product's online price is its oldest unit's (D81): the
          // database decides; a counted one needs its selling price.
          hasPrice: !counted || product.salePrice !== null,
        })}
        offlineReason={offlineReason({
          active: product.active,
          archived,
          ownershipType: product.ownershipType,
          publicationStatus: product.publicationStatus,
          trackingType: product.trackingType,
        })}
        canManage={manage}
        fakeMode={shopifyConnection().mode === "fake"}
      />

      <LabelsCard
        kind="product"
        entityId={product.id}
        shortId={product.shortId}
        ctx={labels}
        isAdmin={staff.role === "admin"}
        publicPreviewId={PUBLIC_PREVIEW_ID}
        units={product.units.map((u) => ({ id: u.id, shortId: u.shortId }))}
      />

      {consigned ? (
        <Card
          title="Consignments"
          eyebrow="Consigned stock"
          actions={
            receive && intake ? (
              <ReceiveItemButton
                context={intake}
                presetProduct={{
                  productId: product.id,
                  name: product.name,
                  trackingType: product.trackingType,
                }}
                label="Receive consigned stock"
                variant="outline"
              />
            ) : null
          }
        >
          {consignments.length === 0 ? (
            <p className="text-dust-700">
              No consignment on this product.
              {receive ? " Take stock in with Receive consigned stock." : ""}
            </p>
          ) : (
            <RowList label="Consignments">
              {consignments.map((c) => (
                <ConsignmentItemRow
                  key={c.id}
                  href={`/consignment/items/${c.id}`}
                  shortId={c.shortId}
                  name={c.consignorName}
                  pill={consignmentStatusPill(c.status, null)}
                  details={[]}
                />
              ))}
            </RowList>
          )}
        </Card>
      ) : null}

      {/* Purchasing (Phase 7): shop-owned counted products are bought on purchase orders (D62). */}
      {purchasing ? (
        <ProductPurchasingCard
          product={{ id: product.id, name: product.name, shortId: product.shortId }}
          purchasing={purchasing}
          canManage={hasPermission(staff, "manage_purchasing") && !archived}
        />
      ) : null}

      <Card
        title="Group"
        actions={
          manage && !archived ? (
            <ProductGroupButton
              productId={product.id}
              current={
                grouping.membership
                  ? {
                      groupId: grouping.membership.groupId,
                      optionValue: grouping.membership.optionValue,
                    }
                  : null
              }
              groups={groups.map((g) => ({
                id: g.id,
                label: `${g.name} (${g.shortId})`,
                optionName: g.optionName,
              }))}
              locked={grouping.onShopify && grouping.membership !== null}
            />
          ) : null
        }
      >
        {grouping.membership ? (
          <p className="text-dust-700">
            {grouping.membership.optionName}:{" "}
            <span className="font-medium text-ink">{grouping.membership.optionValue}</span> in{" "}
            <Link
              href={`/products/groups/${grouping.membership.groupId}`}
              className="font-medium underline-offset-2 hover:underline"
            >
              {grouping.membership.name}
            </Link>
            . Online it is one choice of that item.
          </p>
        ) : (
          <p className="text-sm text-dust-500">
            {grouping.onShopify
              ? "Not in a group. It is already on Shopify on its own, so it stays out of groups."
              : "Not in a group. Put colours or sizes of one style in a group to sell them online as one item."}
          </p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Recent movements"
          actions={
            <Link
              href={`/inventory/movements?product=${product.id}`}
              className="inline-flex min-h-tap items-center text-sm font-semibold underline underline-offset-4"
            >
              All movements
            </Link>
          }
        >
          {product.movements.length === 0 ? (
            <p className="text-dust-700">No stock has moved yet.</p>
          ) : (
            <MovementList movements={product.movements} showProduct={false} />
          )}
        </Card>
        <Card title="History">
          <HistoryList
            entries={product.history}
            describe={(e) =>
              describeProductEvent(e.type, e.payload, { currency: product.currency })
            }
          />
        </Card>
      </div>

      {product.description ? (
        <Card title="Description">
          <p className="whitespace-pre-line text-dust-700">{product.description}</p>
        </Card>
      ) : null}

      {changeOwner ? (
        <Card title="Owner">
          <p className="mb-3 text-sm text-dust-700">
            BICII owns this stock. If it was entered as the shop&apos;s but belongs to a consignor,
            change whose it is here.
          </p>
          <ChangeOwnerButton
            productId={product.id}
            productName={product.name}
            stock={product.stock}
            cost={viewCosts ? (product.cost ?? null) : null}
            salePrice={product.defaultSalePrice}
          />
        </Card>
      ) : null}

      {manage ? (
        <Card title="Archive">
          <ArchiveControl
            kind="product"
            id={product.id}
            name={product.shortId}
            archived={archived}
          />
        </Card>
      ) : null}
    </>
  );
}
