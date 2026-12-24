import { Card } from "@/components/ui/card";
import { ChevronRightIcon } from "@/components/ui/icons";
import { RowLink, RowList } from "@/components/ui/row-list";
import { StatusPill } from "@/components/ui/status-pill";
import { formatDate } from "@/lib/dates";
import type { HistoryJob } from "@/lib/domain/workshop";
import { STATUS_LABELS, statusTone } from "@/lib/workshop";

import { ShortId } from "./short-id";

/**
 * The jobs a bike or customer has in the shop now, first on their page:
 * what somebody who scans the bike or rings up asks about. Nothing when
 * there is none.
 */
export function InTheShop({ jobs, showBike }: { jobs: HistoryJob[]; showBike?: boolean }) {
  if (jobs.length === 0) return null;
  return (
    <Card title="In the shop">
      <JobHistoryList label="In the shop" jobs={jobs} showBike={showBike} />
    </Card>
  );
}

/** The rows of a list that show at once. */
const SHOWN = 5;

/**
 * A bike's or customer's jobs, newest first (SPEC §21 "service history"):
 * J- number, status, the dates it has (checked in, completed, collected),
 * the first line of the requested work and the lead; each row opens the
 * job. With `showBike` (customer page) each row names the bike too. The
 * first five show; the rest wait in place behind "Show N more" (no
 * JavaScript), so a regular's history does not push the page away.
 */
export function JobHistoryList({
  label,
  jobs,
  showBike = false,
}: {
  label: string;
  jobs: HistoryJob[];
  showBike?: boolean;
}) {
  const rows = jobs.map((job) => (
    <RowLink key={job.id} href={`/jobs/${job.id}`}>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <ShortId value={job.jobNumber} />
          <StatusPill status={statusTone(job.status)}>{STATUS_LABELS[job.status]}</StatusPill>
        </span>
        {showBike ? <span className="truncate font-medium">{job.bikeTitle}</span> : null}
        <span className={showBike ? "truncate text-sm text-dust-700" : "truncate font-medium"}>
          {job.summary}
        </span>
        <span className="text-sm text-dust-500">
          {[
            `Checked in ${formatDate(job.checkedInAt)}`,
            job.completedAt ? `completed ${formatDate(job.completedAt)}` : null,
            job.collectedAt ? `collected ${formatDate(job.collectedAt)}` : null,
            job.leadName ? `lead ${job.leadName}` : "no lead",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
    </RowLink>
  ));
  const more = rows.slice(SHOWN);
  return (
    <div className="flex flex-col gap-2">
      <RowList label={label}>{rows.slice(0, SHOWN)}</RowList>
      {more.length > 0 ? (
        <details className="group rounded-2xl border border-hairline">
          <summary className="flex min-h-tap cursor-pointer items-center rounded-2xl px-4 text-sm font-semibold focus-inset">
            <span className="group-open:hidden">Show {more.length} more</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <ul aria-label="More jobs" className="divide-y divide-hairline border-t border-hairline">
            {more}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
