import type { Metadata } from "next";
import Link from "next/link";

import { PackStatusButtons } from "@/components/domain/adventures/booking-sheets";
import { ListPager } from "@/components/domain/adventures/list-pager";
import { AdventuresSectionNav } from "@/components/domain/adventures/section-nav";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { RouteIcon } from "@/components/ui/icons";
import { LinkSegments } from "@/components/ui/link-segments";
import { PageHeader } from "@/components/ui/page-header";
import { RowList } from "@/components/ui/row-list";
import { canManageAdventures, PACK_STATUS_LABELS, REVOKED_PACK_TEXT } from "@/lib/adventures";
import { requireStaffWith } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/dates";
import { listAdventurePacks } from "@/lib/domain/adventure-bookings";
import { decodeKeyset, encodeKeyset } from "@/lib/keyset";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Finisher packs" };

/**
 * Finisher packs (D179, D182): one per certificate. Open packs oldest
 * first (to pack, ready to collect, on hold), or the collected ones,
 * newest first, a page at a time (`after`: the last row's created_at and
 * id). manage_adventures moves a pack along.
 */
export default async function AdventurePacksPage({ searchParams }: PageProps<"/adventures/packs">) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const collected = params.show === "collected";
  const after = decodeKeyset(Array.isArray(params.after) ? params.after[0] : params.after);
  const [staff, { items: packs, next }] = await requireStaffWith(
    listAdventurePacks(supabase, { open: !collected, after }),
  );
  const manage = canManageAdventures(staff);
  const base = collected ? "/adventures/packs?show=collected" : "/adventures/packs";
  const page = (cursor: string) => `${base}${collected ? "&" : "?"}after=${cursor}`;

  return (
    <>
      <PageHeader title="Adventures" about="Finisher packs for certified riders." />
      <AdventuresSectionNav current="/adventures/packs" />
      <LinkSegments
        label="Show packs"
        options={[
          { key: "open", text: "Open", href: "/adventures/packs", current: !collected },
          {
            key: "collected",
            text: "Collected",
            href: "/adventures/packs?show=collected",
            current: collected,
          },
        ]}
      />
      {packs.length === 0 ? (
        <EmptyState
          icon={<RouteIcon />}
          title={collected ? "No packs collected yet" : "No packs to prepare"}
          description="A pack is added when a ride is certified."
        />
      ) : (
        <RowList label="Finisher packs">
          {packs.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 px-4 py-3 sm:px-5">
              <span className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/adventures/bookings/${p.bookingId}`}
                    className="tap-area font-medium underline"
                  >
                    {p.customerName}
                  </Link>
                  <span className="text-sm text-dust-500 tabular-nums">
                    {p.certificateReference}
                  </span>
                  <Badge
                    tone={
                      p.status === "fulfilled"
                        ? "done"
                        : p.status === "on_hold"
                          ? "danger"
                          : "waiting"
                    }
                  >
                    {PACK_STATUS_LABELS[p.status]}
                  </Badge>
                  {p.certificateRevoked ? <Badge tone="danger">Certificate revoked</Badge> : null}
                </span>
                <span className="text-sm text-dust-700">
                  {p.routeName} · {p.items.join(", ")}
                  {p.tshirtSize ? ` · T-shirt ${p.tshirtSize}` : ""} · certified{" "}
                  {formatDateTime(p.createdAt)}
                </span>
                {p.note ? <span className="text-sm text-dust-700">{p.note}</span> : null}
                {p.certificateRevoked && p.status !== "fulfilled" ? (
                  <span className="text-sm text-danger-deep">{REVOKED_PACK_TEXT}</span>
                ) : null}
              </span>
              {manage ? <PackStatusButtons fulfilmentId={p.id} status={p.status} /> : null}
            </li>
          ))}
        </RowList>
      )}
      <ListPager
        firstHref={after ? base : null}
        firstLabel={collected ? "Back to newest" : "Back to oldest"}
        nextHref={next ? page(encodeURIComponent(encodeKeyset(next))) : null}
        nextLabel="Show more packs"
      />
    </>
  );
}
