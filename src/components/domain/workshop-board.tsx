import { Badge } from "@/components/ui/badge";
import { ChevronRightIcon, CloseIcon } from "@/components/ui/icons";
import { RowLink } from "@/components/ui/row-list";
import { StatusPill } from "@/components/ui/status-pill";
import { TapLink } from "@/components/ui/tap-link";
import { cn } from "@/lib/cn";
import { shopDaysBetween } from "@/lib/dates";
import type { BoardJob } from "@/lib/domain/workshop";
import { STATUS_LABELS, formatAge, isOverdue, statusTone } from "@/lib/workshop";

import { ShortId } from "./short-id";

/**
 * Pieces of the workshop board (/jobs, SPEC §7.2). Server Components: the
 * filters are links, so the board works before hydration and every view
 * is a shareable URL. They stay on this page, whose loading.tsx does not
 * show again, so nothing is fetched ahead for them (`prefetch={false}`).
 */

/** The active filters as removable chips, and "Clear" to drop them all. */
export function ActiveFilterChips({
  chips,
  clearHref,
}: {
  chips: { key: string; text: string; removeHref: string }[];
  clearHref: string;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul aria-label="Active filters" className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <li key={c.key}>
            <TapLink
              href={c.removeHref}
              prefetch={false}
              replace
              scroll={false}
              aria-label={`Remove filter: ${c.text}`}
              className="inline-flex min-h-tap items-center gap-1.5 rounded-full bg-info-soft py-1 pr-3 pl-4 text-sm font-medium text-info-deep hover:bg-info-soft/70"
            >
              {c.text}
              <CloseIcon aria-hidden="true" className="size-4" />
            </TapLink>
          </li>
        ))}
      </ul>
      <TapLink
        href={clearHref}
        prefetch={false}
        replace
        scroll={false}
        className="inline-flex min-h-tap items-center px-2 text-sm font-semibold underline underline-offset-4"
      >
        Clear
      </TapLink>
    </div>
  );
}

/**
 * One job on the board: the whole row opens it. J- number, status (text
 * and tone), Overdue (D20) as a red badge with its word, and "Approved, to
 * fit" once the customer approved an item of a quote; bike, customer and
 * age; the work, and the lead or "Unassigned". Never any money. Three
 * lines, or two with the work and the lead in columns of their own where
 * the row itself is wide enough (an iPad lying down).
 */
export function JobRow({ job, now }: { job: BoardJob; now: Date }) {
  const overdue = isOverdue(job, now);
  return (
    <RowLink href={`/jobs/${job.id}`}>
      <span className="@container min-w-0 flex-1">
        <span className="flex flex-col gap-1 @xl:grid @xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)_minmax(0,2fr)] @xl:items-center @xl:gap-x-4">
          <span className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <ShortId value={job.jobNumber} />
              <StatusPill status={statusTone(job.status)}>{STATUS_LABELS[job.status]}</StatusPill>
              {overdue ? (
                <Badge tone="danger" emphasis="solid">
                  Overdue
                </Badge>
              ) : null}
              {job.toFit ? <Badge tone="done">Approved, to fit</Badge> : null}
            </span>
            {/* The age is here, not after the status: on a phone "Waiting on
                customer" leaves it no room up there. */}
            <span className="flex items-baseline gap-2">
              <span className="truncate font-medium">{job.bikeTitle}</span>
              <span className="max-w-1/2 truncate text-sm text-dust-500">{job.customerLabel}</span>
              <span className="ml-auto shrink-0 text-sm text-dust-500">
                <span className="sr-only">Age</span>{" "}
                {formatAge(shopDaysBetween(job.checkedInAt, now))}
              </span>
            </span>
          </span>
          <span className="flex justify-between gap-2 text-sm @xl:contents">
            <span className="line-clamp-1 break-words @xl:line-clamp-2">{job.work}</span>
            <span
              className={cn(
                "max-w-2/5 shrink-0 truncate @xl:max-w-none",
                job.leadName ? "text-dust-500" : "font-medium text-waiting-deep",
              )}
            >
              {job.leadName ?? "Unassigned"}
            </span>
          </span>
        </span>
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
    </RowLink>
  );
}
