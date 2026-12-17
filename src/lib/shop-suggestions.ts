/**
 * Shop suggestions (PLAN D127; DATA-MODEL §11 "Shop suggestions"): what
 * signed-in riders and shop owners suggest for the bike shop directory on
 * bicii.sg/shops, reviewed on /shop-suggestions by admins and managers.
 * Pure and client-safe: the vocabulary, the DTO and the review action's
 * input schema.
 */
import { z } from "zod";

export type ShopSuggestionKind = "new" | "correction";
export type ShopSuggestionStatus = "new" | "done" | "dismissed";

export const SHOP_SUGGESTION_KIND_LABELS: Readonly<Record<ShopSuggestionKind, string>> = {
  new: "New shop",
  correction: "Correction",
};

export const SHOP_SUGGESTION_STATUS_LABELS: Readonly<Record<ShopSuggestionStatus, string>> = {
  new: "To review",
  done: "Done",
  dismissed: "Dismissed",
};

/** The filters on /shop-suggestions, in order; "all" shows every status. */
export const SHOP_SUGGESTION_FILTERS = ["new", "done", "dismissed", "all"] as const;
export type ShopSuggestionFilter = (typeof SHOP_SUGGESTION_FILTERS)[number];

/** `?status=` of /shop-suggestions; anything else is "new", the default. */
export function readShopSuggestionFilter(value: unknown): ShopSuggestionFilter {
  const v = Array.isArray(value) ? value[0] : value;
  return (SHOP_SUGGESTION_FILTERS as readonly unknown[]).includes(v)
    ? (v as ShopSuggestionFilter)
    : "new";
}

/** The listing's page on the public site. */
export const publicShopUrl = (slug: string) => `https://bicii.sg/shops/${slug}`;

export type ShopSuggestion = {
  id: string;
  kind: ShopSuggestionKind;
  shopSlug: string | null;
  shopName: string;
  details: string;
  status: ShopSuggestionStatus;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  /** The submitter's customer record, when their login is linked to one. */
  customer: { id: string; label: string } | null;
  /** The login's email. */
  email: string | null;
};

export const reviewShopSuggestionSchema = z.object({
  id: z.guid({ error: "Unknown suggestion." }),
  status: z.enum(["done", "dismissed"], { error: "Choose Done or Dismiss." }),
});
export type ReviewShopSuggestionInput = z.infer<typeof reviewShopSuggestionSchema>;
