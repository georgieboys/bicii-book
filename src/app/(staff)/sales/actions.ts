"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { staffAction } from "@/lib/actions";
import { canViewSaleCosts, hasPermission } from "@/lib/auth/permissions";
import {
  countIn,
  putBackLine,
  recordRetailSale,
  recordSaleRefund,
  restockUnit,
  searchSaleable,
} from "@/lib/domain/sales";
import {
  countInSchema,
  putBackSchema,
  refundSchema,
  restockSchema,
  saleSchema,
} from "@/lib/sales-forms";
import { refreshWhenStale } from "@/lib/stale-edit";

/**
 * Sales actions (SPEC §13, §22; src/lib/domain/sales.ts). Each goes through
 * one domain function; the RPCs check again:
 *
 *   searchSaleableAction  any active staff (costs only for view_costs)
 *   countInAction         adjust_stock; what a sale needs and the count misses
 *   recordSaleAction      any active staff (D48)
 *   restockUnitAction     adjust_stock; a consigned unit also needs
 *                         manage_consignments, which the database checks
 *                         (D46)
 *   putBackAction         adjust_stock; the shop's own counted stock
 *   recordRefundAction    admins and managers (D94)
 *
 * Ids are made when a sheet or confirmation opens, so a retry has one effect.
 */

/** What the sale sheet can sell for `q`, with costs and the rate for view_costs. */
export const searchSaleableAction = staffAction(
  z.object({ q: z.string().trim().max(200) }),
  { name: "sales.search_saleable" },
  async ({ q }, { supabase, staff }) =>
    q
      ? searchSaleable(supabase, q, {
          viewCosts: canViewSaleCosts(staff),
          mayCountIn: hasPermission(staff, "adjust_stock"),
        })
      : { rows: [], atZero: [], rate: null },
);

export const countInAction = staffAction(
  countInSchema,
  { name: "sales.count_in", permission: "adjust_stock" },
  async (input, { supabase }) => {
    const result = await countIn(supabase, input);
    refresh();
    return result;
  },
);

export const recordSaleAction = staffAction(
  saleSchema,
  { name: "sales.record_sale" },
  async (input, { supabase }) => {
    const result = await recordRetailSale(supabase, input);
    refresh();
    return result;
  },
);

export const restockUnitAction = staffAction(
  restockSchema,
  { name: "sales.restock_unit", permission: "adjust_stock" },
  async (input, { supabase }) => {
    await restockUnit(supabase, input);
    refresh();
    return null;
  },
);

export const putBackAction = staffAction(
  putBackSchema,
  { name: "sales.put_back", permission: "adjust_stock" },
  async (input, { supabase }) => {
    await refreshWhenStale(() => putBackLine(supabase, input));
    refresh();
    return null;
  },
);

/** Refunds are recorded by an admin or a manager (D94, private.can_record_refunds()). */
export const recordRefundAction = staffAction(
  refundSchema,
  { name: "sales.record_refund", roles: ["admin", "manager"] },
  async (input, { supabase }) => {
    await recordSaleRefund(supabase, input);
    refresh();
    return null;
  },
);
