import { Badge } from "@/components/ui/badge";
import { ChevronRightIcon, CloseIcon } from "@/components/ui/icons";
import { RowLink } from "@/components/ui/row-list";
import { StatusPill } from "@/components/ui/status-pill";
import { TapLink } from "@/components/ui/tap-link";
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
 * and tone), bike, customer, lead or "Unassigned", age, and Overdue (D20)
 * as a red badge with its word. Never any money.
 */
export function JobRow({ job, now }: { job: BoardJob; now: Date }) {
  const overdue = isOverdue(job, now);
  return (
    <RowLink href={`/jobs/${job.id}`}>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <ShortId value={job.jobNumber} />
          <StatusPill status={statusTone(job.status)}>{STATUS_LABELS[job.status]}</StatusPill>
          {overdue ? (
            <Badge tone="danger" emphasis="solid">
              Overdue
            </Badge>
          ) : null}
        </span>
        <span className="truncate font-medium">{job.bikeTitle}</span>
        <span className="flex flex-wrap gap-x-2 text-sm text-dust-500">
          <span className="truncate">{job.customerLabel}</span>
          <span aria-hidden="true">·</span>
          <span className={job.leadName ? undefined : "font-medium text-waiting-deep"}>
            {job.leadName ?? "Unassigned"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <span className="sr-only">Age </span>
            {formatAge(shopDaysBetween(job.checkedInAt, now))}
          </span>
        </span>
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
    </RowLink>
  );
}
