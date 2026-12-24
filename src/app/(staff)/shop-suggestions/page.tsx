import type { Metadata } from "next";
import Link from "next/link";

import { ShopSuggestionActions } from "@/components/domain/shop-suggestion-actions";
import { LinkSegments } from "@/components/domain/workshop-board";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { BagIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { RowList } from "@/components/ui/row-list";
import { StatusPill } from "@/components/ui/status-pill";
import { requireRole, requireStaffWith } from "@/lib/auth/session";
import { formatDayShort, formatTime } from "@/lib/dates";
import { listShopSuggestions } from "@/lib/domain/shop-suggestions";
import {
  SHOP_SUGGESTION_FILTERS,
  SHOP_SUGGESTION_KIND_LABELS,
  SHOP_SUGGESTION_STATUS_LABELS,
  publicShopUrl,
  readShopSuggestionFilter,
  type ShopSuggestionFilter,
  type ShopSuggestionStatus,
} from "@/lib/shop-suggestions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Shop suggestions" };

const FILTER_LABELS: Readonly<Record<ShopSuggestionFilter, string>> = {
  ...SHOP_SUGGESTION_STATUS_LABELS,
  all: "All",
};

const STATUS_TONE: Readonly<Record<ShopSuggestionStatus, "info" | "done" | "neutral">> = {
  new: "info",
  done: "done",
  dismissed: "neutral",
};

/**
 * Shop suggestions (PLAN D127): what signed-in riders and shop owners
 * suggested for the bike shop directory on bicii.sg/shops, a new shop or a
 * correction to a listing, newest first. Admins and managers (the RPCs'
 * require_admin_or_manager) read each one, change the directory in the
 * public site's content if it is right, then press Done, or Dismiss it.
 * Nothing here is published: the text is the submitter's own (R-138).
 */
export default async function ShopSuggestionsPage({
  searchParams,
}: PageProps<"/shop-suggestions">) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const filter = readShopSuggestionFilter(params.status);
  const [, { items, more }] = await requireStaffWith(listShopSuggestions(supabase, filter), () =>
    requireRole(["admin", "manager"]),
  );

  return (
    <>
      <PageHeader
        title="Shop suggestions"
        description="New shops and corrections suggested on bicii.sg/shops by signed-in visitors. Check each one before changing the directory; nothing here is published."
      />
      <LinkSegments
        label="Which suggestions"
        options={SHOP_SUGGESTION_FILTERS.map((f) => ({
          key: f,
          text: FILTER_LABELS[f],
          href: f === "new" ? "/shop-suggestions" : `/shop-suggestions?status=${f}`,
          current: filter === f,
        }))}
      />
      <section aria-labelledby="suggestion-results" className="flex flex-col gap-2">
        <h2 id="suggestion-results" className="eyebrow text-dust-500">
          {FILTER_LABELS[filter]}
        </h2>
        {more ? <p className="text-sm text-dust-700">Showing the latest {items.length}.</p> : null}
        {items.length === 0 ? (
          <EmptyState
            icon={<BagIcon />}
            title={filter === "new" ? "Nothing to review" : "No suggestions here"}
            description="Suggestions sent from the shop directory on bicii.sg appear here, newest first."
          />
        ) : (
          <RowList label="Shop suggestions">
            {items.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 p-4">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={s.kind === "new" ? "info" : "neutral"}>
                    {SHOP_SUGGESTION_KIND_LABELS[s.kind]}
                  </Badge>
                  <StatusPill status={STATUS_TONE[s.status]}>
                    {SHOP_SUGGESTION_STATUS_LABELS[s.status]}
                  </StatusPill>
                  <span className="text-sm text-dust-500">
                    <time dateTime={s.createdAt}>
                      {formatDayShort(s.createdAt)}, {formatTime(s.createdAt)}
                    </time>
                  </span>
                </span>
                <span className="font-display text-lg font-bold break-words">{s.shopName}</span>
                {s.shopSlug ? (
                  <a
                    href={publicShopUrl(s.shopSlug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="self-start text-sm break-all underline"
                  >
                    bicii.sg/shops/{s.shopSlug}
                  </a>
                ) : null}
                <p className="text-base break-words whitespace-pre-line">{s.details}</p>
                <span className="text-sm text-dust-700">
                  From{" "}
                  {s.customer ? (
                    <Link href={`/customers/${s.customer.id}`} className="underline">
                      {s.customer.label}
                    </Link>
                  ) : (
                    "a login with no customer record"
                  )}
                  {s.email ? ` · ${s.email}` : ""}
                  {s.reviewedAt ? (
                    <>
                      {" · "}
                      {SHOP_SUGGESTION_STATUS_LABELS[s.status]}{" "}
                      <time dateTime={s.reviewedAt}>{formatDayShort(s.reviewedAt)}</time>
                      {s.reviewedBy ? ` by ${s.reviewedBy}` : ""}
                    </>
                  ) : null}
                </span>
                <ShopSuggestionActions id={s.id} shopName={s.shopName} status={s.status} />
              </li>
            ))}
          </RowList>
        )}
      </section>
    </>
  );
}
