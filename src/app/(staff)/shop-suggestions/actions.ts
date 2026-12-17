"use server";

import { refresh } from "next/cache";

import { staffAction } from "@/lib/actions";
import { reviewShopSuggestion } from "@/lib/domain/shop-suggestions";
import { reviewShopSuggestionSchema } from "@/lib/shop-suggestions";

/**
 * Done or Dismiss on a shop suggestion (D127): an active admin or manager,
 * as the RPC checks again (private.require_admin_or_manager). The same
 * status again changes nothing.
 */
export const reviewShopSuggestionAction = staffAction(
  reviewShopSuggestionSchema,
  { name: "shop_suggestions.review", roles: ["admin", "manager"] },
  async (input, { supabase }) => {
    await reviewShopSuggestion(supabase, input);
    refresh();
    return null;
  },
);
