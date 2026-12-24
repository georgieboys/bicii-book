import "server-only";

import { unwrap } from "@/lib/db-errors";
import { qrUrl } from "@/lib/qr";
import type { ServerSupabase } from "@/lib/supabase/server";

import { toPhotos, type RecordPhotos } from "./attachments";
import { toUnitConsignment, type UnitConsignment, type UnitConsignmentRow } from "./consignment";
import {
  toLocationList,
  toUnitDetail,
  type LocationList,
  type LocationRow,
  type UnitDetail,
  type UnitDetailRows,
} from "./inventory";
import { toLabelContext, type LabelContext, type LabelRows } from "./labels";
import { toUnitSale, type UnitSale, type UnitSaleRow } from "./sales";

/**
 * The unit page in one read (ADR-031): public.unit_page, read as the
 * signed-in staff member, like the product page's (product-page.ts).
 */
type UnitPageRows = UnitDetailRows & {
  /** staff_directory(): everyone who ever worked here. */
  staff: { id: string; display_name: string }[];
  locations: LocationRow[];
  photos: RecordPhotos;
  labels: LabelRows;
  public_site_url: string | null;
  consignment: UnitConsignmentRow | null;
  sale: UnitSaleRow | null;
};

export type UnitPage = {
  unit: UnitDetail;
  locations: LocationList;
  labels: LabelContext;
  /** The unit's QR URL; null while the QR address is not set. */
  qr: string | null;
  /** D44: a consigned unit's consignment, else null. */
  consignment: UnitConsignment | null;
  /** The sale that sold it, or null. */
  sale: UnitSale | null;
};

/** Everything the unit page shows; null when the caller sees no such unit. */
export async function getUnitPage(supabase: ServerSupabase, id: string): Promise<UnitPage | null> {
  const page = unwrap(await supabase.rpc("unit_page", { unit_id: id })) as UnitPageRows | null;
  if (!page) return null;

  const names = new Map(page.staff.map((s) => [s.id, s.display_name]));
  return {
    unit: toUnitDetail(page, { names, photos: await toPhotos(supabase, page.photos) }),
    locations: toLocationList(page.locations),
    labels: toLabelContext(page.labels, names, {
      status: page.unit.product.publication_status,
      isPublic: page.listing !== null,
    }),
    qr: qrUrl(page.public_site_url, page.unit.short_id),
    consignment: page.consignment && toUnitConsignment(page.consignment),
    sale: page.sale && toUnitSale(page.sale),
  };
}
