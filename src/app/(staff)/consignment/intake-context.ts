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

type IntakeReading = {
  locations: LocationList;
  categories: ProductCategory[];
  ccRate: string | null;
};

/** The Receive item sheet's context from what a page has read. */
export function toIntakeContext(
  { locations, categories, ccRate }: IntakeReading,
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
 * What the Receive item sheet needs: the locations, the product categories
 * and the Cult Commons rate in force for the yield preview (the database
 * gives it to view_costs holders only). A page starts it beside the staff
 * check and makes the context of it for staff who may receive.
 */
export async function readIntake(supabase: ServerSupabase): Promise<IntakeReading> {
  const [locations, categories, ccRate] = await Promise.all([
    listLocations(supabase),
    listProductCategories(supabase),
    currentCultCommonsRate(supabase),
  ]);
  return { locations, categories, ccRate };
}
