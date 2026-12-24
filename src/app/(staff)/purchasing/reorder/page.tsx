import type { Metadata } from "next";

import { PurchasingNav } from "@/components/domain/purchasing/purchasing-nav";
import { ReorderList } from "@/components/domain/purchasing/reorder-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireStaff, requireStaffWith } from "@/lib/auth/session";
import { getReorderSuggestions } from "@/lib/domain/purchasing";
import { getActiveSupplierRef } from "@/lib/domain/suppliers";
import { DEFAULT_CURRENCY } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";

export const metadata: Metadata = { title: "Reorder" };

/**
 * Reorder from low stock (SPEC §11, §14; PLAN D66 D-REORDER):
 * manage_purchasing only, with a real 403 (outside the (browse) group, no
 * loading.tsx above it). `?supplier=` presets the supplier; the list is
 * reorder_suggestions for it, with the draft's default costs (D60).
 */
export default async function ReorderPage({ searchParams }: PageProps<"/purchasing/reorder">) {
  const [{ supplier: raw }, supabase] = await Promise.all([searchParams, createClient()]);
  const supplierParam = Array.isArray(raw) ? raw[0] : raw;
  const read = async () => {
    const supplier = isUuid(supplierParam)
      ? await getActiveSupplierRef(supabase, supplierParam)
      : null;
    return { supplier, items: await getReorderSuggestions(supabase, supplier?.id ?? null) };
  };
  const [, { supplier, items }] = await requireStaffWith(read(), () =>
    requireStaff("manage_purchasing"),
  );

  return (
    <>
      <PurchasingNav canReorder />
      <PageHeader
        title="Reorder"
        description="Products at or below their reorder point. Tick what to order and make a draft order; change quantities and costs on the draft before submitting it."
      />
      <ReorderList
        key={supplier?.id ?? "none"}
        supplier={supplier}
        items={items}
        currency={DEFAULT_CURRENCY}
      />
    </>
  );
}
