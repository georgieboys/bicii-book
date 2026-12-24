import type { Metadata } from "next";
import Link from "next/link";

import { AdventuresSectionNav } from "@/components/domain/adventures/section-nav";
import {
  RegisterTrackerButton,
  TrackerStateButton,
  TrackingFeedButton,
} from "@/components/domain/adventures/tracker-sheets";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { RouteIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { RowList } from "@/components/ui/row-list";
import { canManageAdventures, TRACKER_STATE_LABELS } from "@/lib/adventures";
import { requireStaffWith } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/dates";
import { listTrackingDevices, listTrackingFeeds } from "@/lib/domain/trackers";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Trackers" };

/**
 * Trackers (D186, D188): BICII's GPS trackers, their state and who has each
 * now. Any staff member can look; manage_adventures adds them and changes
 * their state (never while someone has one).
 */
export default async function TrackersPage() {
  const supabase = await createClient();
  const [staff, [devices, feeds]] = await requireStaffWith(
    Promise.all([listTrackingDevices(supabase), listTrackingFeeds(supabase)]),
  );
  const manage = canManageAdventures(staff);
  const admin = staff.role === "admin";

  return (
    <>
      <PageHeader
        title="Adventures"
        about="GPS trackers riders can hire."
        actions={manage ? <RegisterTrackerButton /> : null}
      />
      <AdventuresSectionNav current="/adventures/trackers" />
      {devices.length === 0 ? (
        <EmptyState
          icon={<RouteIcon />}
          title="No trackers yet"
          description="Add each tracker with its label and device ID. Riders can hire one once it's in service and hire is on."
          action={manage ? <RegisterTrackerButton /> : undefined}
        />
      ) : (
        <RowList label="Trackers">
          {devices.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{d.label}</span>
                  <Badge
                    tone={
                      d.holder
                        ? "progress"
                        : d.serviceState === "in_service"
                          ? "done"
                          : d.serviceState === "lost"
                            ? "danger"
                            : "waiting"
                    }
                  >
                    {d.holder ? "With a rider" : TRACKER_STATE_LABELS[d.serviceState]}
                  </Badge>
                </span>
                <span className="text-sm text-dust-700">
                  {d.provider === "fake" ? "Test tracker" : "SPOT"} · {d.providerDeviceId}
                  {d.model ? ` · ${d.model}` : ""}
                </span>
                {d.holder ? (
                  <span className="text-sm">
                    <Link
                      href={`/adventures/bookings/${d.holder.bookingId}`}
                      className="tap-area underline"
                    >
                      {d.holder.riderName} ({d.holder.reference})
                    </Link>{" "}
                    since {formatDateTime(d.holder.issuedAt)}
                  </span>
                ) : null}
                {d.note ? <span className="text-sm text-dust-700">{d.note}</span> : null}
              </span>
              {manage && !d.holder ? (
                <TrackerStateButton
                  deviceId={d.id}
                  label={d.label}
                  state={d.serviceState}
                  note={d.note}
                />
              ) : null}
            </li>
          ))}
        </RowList>
      )}

      <div className="mt-6">
        <Card title="Feeds" actions={admin ? <TrackingFeedButton /> : null}>
          {feeds.length === 0 ? (
            <p className="text-sm text-dust-700">
              No feed yet. Positions are read from the trackers&apos; service (SPOT) through a feed
              an admin adds here.
            </p>
          ) : (
            <ul aria-label="Feeds" className="flex flex-col gap-3 text-sm">
              {feeds.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-3">
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{f.label}</span>
                      <Badge tone={!f.enabled ? "neutral" : f.lastError ? "danger" : "done"}>
                        {!f.enabled ? "Off" : f.lastError ? "Failing" : "Reading"}
                      </Badge>
                    </span>
                    <span className="text-dust-700">
                      {f.provider === "fake" ? "Test feed" : "SPOT"} · {f.configName} ·{" "}
                      {f.lastSuccessAt
                        ? `last read ${formatDateTime(f.lastSuccessAt)}`
                        : "not read yet"}
                    </span>
                    {f.lastError ? (
                      <span className="text-danger-deep">
                        {f.lastError}
                        {f.failures > 1 ? ` (${f.failures} times)` : ""}
                      </span>
                    ) : null}
                  </span>
                  {admin ? <TrackingFeedButton feed={f} /> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
