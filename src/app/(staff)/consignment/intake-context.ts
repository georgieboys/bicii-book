import "server-only";

import type { IntakeContext } from "@/components/domain/consignment-intake-sheet";
import { canViewSaleCosts, type StaffDTO } from "@/lib/auth/permissions";
import {
  listLocations,
  listProductCategories,
  type LocationList,
  type ProductCategory,
} from "@/lib/domain/inventory";
import { currentCultCommonsRate } from "@/lib/domain/services";
import type { ServerSupabase } from "@/lib/supabase/server";

/** The Receive item sheet's context from what a page has read. */
export function toIntakeContext(
  {
    locations,
    categories,
    ccRate,
  }: { locations: LocationList; categories: ProductCategory[]; ccRate: string | null },
  staff: StaffDTO,
): IntakeContext {
  return {
    locations: locations.locations.filter((l) => l.active).map((l) => ({ id: l.id, name: l.name })),
    defaultLocationId: locations.defaultLocationId,
    categories,
    canViewSaleCosts: canViewSaleCosts(staff),
    ccRate,
  };
}

/**
 * What the Receive item sheet needs, loaded on the server for staff who
 * may receive (manage_consignments): the active locations in sort order
 * with the default, the product categories and, for view_costs only, the
 * Cult Commons rate in force for the yield preview.
 */
export async function loadIntakeContext(
  supabase: ServerSupabase,
  staff: StaffDTO,
): Promise<IntakeContext> {
  const [locations, categories, ccRate] = await Promise.all([
    listLocations(supabase),
    listProductCategories(supabase),
    canViewSaleCosts(staff) ? currentCultCommonsRate(supabase) : Promise.resolve(null),
  ]);
  return toIntakeContext({ locations, categories, ccRate }, staff);
}
