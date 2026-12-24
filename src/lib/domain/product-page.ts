import "server-only";

import { unwrap } from "@/lib/db-errors";
import { qrUrl } from "@/lib/qr";
import type { ServerSupabase } from "@/lib/supabase/server";

import { toPhotos, type RecordPhotos } from "./attachments";
import {
  toProductConsignment,
  type ProductConsignment,
  type ProductConsignmentRow,
} from "./consignment";
import { toIndentReservation, type IndentReservation, type IndentReservationRow } from "./indent";
import {
  toFrameGrade,
  toLocationList,
  toProductDetail,
  type FrameGrade,
  type FrameGradeRow,
  type LocationList,
  type LocationRow,
  type ProductCategory,
  type ProductDetail,
  type ProductDetailRows,
} from "./inventory";
import { toLabelContext, type LabelContext, type LabelRows } from "./labels";
import {
  toJoinableGroup,
  toProductGrouping,
  type JoinableGroup,
  type ProductGrouping,
  type ProductGroupRow,
} from "./product-groups";
import {
  toProductPurchasing,
  type ProductPurchasing,
  type ProductPurchasingRows,
} from "./purchasing";
import { toProductOnline, type ProductOnline, type ProductSyncRow } from "./shopify";

/**
 * The product page in one read (ADR-031). public.product_page returns every
 * part of the page as one document, read as the signed-in staff member, so
 * row policies, column grants and permissions decide what is in it exactly
 * as they did when each part was its own request. The parts are turned into
 * the page's DTOs by the module that owns each of them.
 */
type ProductPageRows = Omit<ProductDetailRows, "product"> & {
  product: ProductDetailRows["product"] & {
    shopify_product_id: string | null;
    shopify_variant_id: string | null;
    option_value: string | null;
    product_group: ProductGroupRow | null;
  };
  /** staff_directory(): everyone who ever worked here. */
  staff: { id: string; display_name: string }[];
  locations: LocationRow[];
  photos: RecordPhotos;
  labels: LabelRows;
  public_site_url: string | null;
  online: ProductSyncRow | null;
  online_location: string | null;
  /** Null for a product that is not bought on purchase orders. */
  purchasing: ProductPurchasingRows | null;
  consignments: ProductConsignmentRow[];
  reservations: IndentReservationRow[];
  categories: ProductCategory[];
  frame_grades: FrameGradeRow[];
  product_groups: ProductGroupRow[];
  cult_commons_rate: number | null;
};

export type ProductPage = {
  product: ProductDetail;
  locations: LocationList;
  labels: LabelContext;
  /** The product's QR URL; null while the QR address is not set. */
  qr: string | null;
  online: ProductOnline;
  /** Its product group (D241) and whether it is on Shopify. */
  grouping: ProductGrouping;
  /** Purchasing (Phase 7): shop-owned counted products only (D62), else null. */
  purchasing: ProductPurchasing | null;
  /** A consignment product's consignments, newest intake first. */
  consignments: ProductConsignment[];
  /** Phase 13 (D146): arrived indent parts waiting to be fitted on a job. */
  reserved: IndentReservation[];
  /** For staff whose sheets offer them (manage_inventory, or receiving onto it). */
  categories: ProductCategory[];
  /** manage_inventory only, like the groups it could join. */
  frameGrades: FrameGrade[];
  groups: JoinableGroup[];
  /** The Cult Commons rate in force, for receiving onto a consigned product (view_costs only). */
  ccRate: string | null;
};

/** Everything the product page shows; null when the caller sees no such product. */
export async function getProductPage(
  supabase: ServerSupabase,
  id: string,
): Promise<ProductPage | null> {
  const page = unwrap(
    await supabase.rpc("product_page", { product_id: id }),
  ) as ProductPageRows | null;
  if (!page) return null;

  const names = new Map(page.staff.map((s) => [s.id, s.display_name]));
  const locations = toLocationList(page.locations);
  return {
    product: toProductDetail(page, {
      names,
      locations: locations.locations,
      photos: await toPhotos(supabase, page.photos),
    }),
    locations,
    labels: toLabelContext(page.labels, names, {
      status: page.product.publication_status,
      isPublic: page.listing !== null,
    }),
    qr: qrUrl(page.public_site_url, page.product.short_id),
    online: toProductOnline(page.online, page.product, page.online_location),
    grouping: toProductGrouping(page.product),
    purchasing: page.purchasing && toProductPurchasing(page.purchasing),
    consignments: page.consignments.map(toProductConsignment),
    reserved: page.reservations.map(toIndentReservation),
    categories: page.categories,
    frameGrades: page.frame_grades.map(toFrameGrade),
    groups: page.product_groups.map(toJoinableGroup),
    ccRate: page.cult_commons_rate === null ? null : String(page.cult_commons_rate),
  };
}
