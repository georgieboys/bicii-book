import "server-only";

import { unwrap } from "@/lib/db-errors";
import type {
  ReviewShopSuggestionInput,
  ShopSuggestion,
  ShopSuggestionFilter,
  ShopSuggestionKind,
  ShopSuggestionStatus,
} from "@/lib/shop-suggestions";
import type { ServerSupabase } from "@/lib/supabase/server";

/**
 * Shop suggestions (PLAN D127; DATA-MODEL §11 "Shop suggestions"). Admins
 * and managers only: both RPCs call private.require_admin_or_manager(), and
 * the table is in `private` with no grants. The public site submits them
 * (submit_shop_suggestion); the Admin only lists and reviews.
 */

type Fn = import("@/lib/database.types").Database["public"]["Functions"];
/** A row as the RPC really returns it: the generated types call every column non-null. */
type Nullable<T> = { [K in keyof T]: T[K] | null };

/** The page's limit: newest first, at most this many. */
export const SHOP_SUGGESTIONS_LIMIT = 200;

export async function listShopSuggestions(
  supabase: ServerSupabase,
  filter: ShopSuggestionFilter,
): Promise<{ items: ShopSuggestion[]; more: boolean }> {
  const rows = (unwrap(
    await supabase.rpc("list_shop_suggestions", {
      ...(filter === "all" ? {} : { p_status: filter }),
      p_limit: SHOP_SUGGESTIONS_LIMIT + 1,
    }),
  ) ?? []) as Nullable<Fn["list_shop_suggestions"]["Returns"][number]>[];
  const items = rows.slice(0, SHOP_SUGGESTIONS_LIMIT).map((r): ShopSuggestion => ({
    id: r.id ?? "",
    kind: (r.kind ?? "new") as ShopSuggestionKind,
    shopSlug: r.shop_slug,
    shopName: r.shop_name ?? "",
    details: r.details ?? "",
    status: (r.status ?? "new") as ShopSuggestionStatus,
    createdAt: r.created_at ?? "",
    reviewedAt: r.reviewed_at,
    reviewedBy: r.reviewed_by_name,
    customer:
      r.submitter_customer_id && r.submitter_name
        ? { id: r.submitter_customer_id, label: r.submitter_name }
        : null,
    email: r.submitter_email,
  }));
  return { items, more: rows.length > SHOP_SUGGESTIONS_LIMIT };
}

export async function reviewShopSuggestion(
  supabase: ServerSupabase,
  { id, status }: ReviewShopSuggestionInput,
): Promise<void> {
  unwrap(await supabase.rpc("review_shop_suggestion", { p_id: id, p_status: status }));
}
