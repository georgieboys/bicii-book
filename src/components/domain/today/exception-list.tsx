import { ShortId } from "@/components/domain/short-id";
import { CheckIcon } from "@/components/ui/icons";
import { RowLink, RowList } from "@/components/ui/row-list";
import { StatusPill } from "@/components/ui/status-pill";
import { TapLink } from "@/components/ui/tap-link";
import { formatDate, formatDateTime, shopDaysBetween } from "@/lib/dates";
import { isShortId } from "@/lib/ids";
import {
  exceptionCopy,
  exceptionHref,
  exceptionKeys,
  exceptionLabel,
  exceptionsShownNote,
  exceptionSubjectIsSentence,
  type OperationalException,
} from "@/lib/reports";

/** A secondary link under a row (Phase 9: "Open stock reconciliation"). */
export type ExceptionRowAction = { href: string; label: string };

/**
 * Operational exceptions (server; D34), danger first as the database
 * orders them: a pill (tone and words), the record's short ID and subject,
 * and what is wrong in a sentence. A row opens its record when this build
 * has a page for it; an unknown kind from a later phase still renders.
 * `total` is the full count: when the list is capped below it, a line says
 * how many of how many are shown (most urgent first, as the database
 * orders them); with `moreHref` that line links to the full list. With
 * `first`, the rows after that many wait behind "Show N more" (no
 * JavaScript). Without any row it is one line.
 *
 * Phase 9 (/reports/exceptions) reuses it with optional props:
 *   * `detailed`: the pill says how serious ("Critical" or "Needs
 *     attention") because the page's section heading names the kind; the
 *     row adds the record's title, the database's detail when it says more
 *     than the subject, how long ago it started ("45 days", the date on
 *     hover and from md up) and what a consignor is owed, which Today
 *     leaves out: customers can read the top of it at the counter;
 *   * `action(row)`: a secondary link under the row;
 *   * `label`: the list's accessible name.
 */
export function ExceptionList({
  rows,
  total = rows.length,
  first = rows.length,
  moreHref,
  detailed = false,
  action,
  label = "Needs attention",
}: {
  rows: readonly OperationalException[];
  total?: number;
  first?: number;
  moreHref?: string;
  detailed?: boolean;
  action?: (row: OperationalException) => ExceptionRowAction | null;
  label?: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-dust-500">
        <CheckIcon className="size-5 shrink-0 text-done-deep" />
        Nothing needs attention.
      </p>
    );
  }
  const keys = exceptionKeys(rows);
  const shown = exceptionsShownNote(rows.length, total);
  const items = rows.map((r, i) => {
    const { text, tone } = exceptionCopy(r.kind, detailed ? r : { ...r, amount: null });
    const href = exceptionHref(r);
    const body = detailed ? (
      <DetailedBody row={r} text={text} tone={tone} />
    ) : (
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={tone}>{exceptionLabel(r.kind)}</StatusPill>
          {r.entityLabel ? (
            isShortId(r.entityLabel) ? (
              <ShortId value={r.entityLabel} />
            ) : (
              <span className="font-medium">{r.entityLabel}</span>
            )
          ) : null}
        </div>
        {r.subjectLabel ? <SubjectLine kind={r.kind} text={r.subjectLabel} /> : null}
        <p className="text-sm text-dust-700">{text}</p>
      </div>
    );
    const key = keys[i];
    const extra = action?.(r);
    const after = extra ? (
      <div className="px-4 pb-3">
        <TapLink
          href={extra.href}
          className="inline-flex min-h-tap items-center text-sm font-semibold underline"
        >
          {extra.label}
        </TapLink>
      </div>
    ) : undefined;
    return href ? (
      <RowLink key={key} href={href} after={after}>
        {body}
      </RowLink>
    ) : after ? (
      <li key={key}>
        <div className="flex min-h-16 items-center gap-4 px-4 py-3">{body}</div>
        {after}
      </li>
    ) : (
      <li key={key} className="flex min-h-16 items-center gap-4 px-4 py-3">
        {body}
      </li>
    );
  });
  const list = <RowList label={label}>{items.slice(0, first)}</RowList>;
  const more = items.slice(first);
  if (more.length === 0 && !shown) return list;
  return (
    <div className="flex flex-col gap-2">
      {list}
      {more.length > 0 ? (
        <details className="group">
          <summary className="flex min-h-tap cursor-pointer items-center rounded-2xl border border-hairline bg-card px-4 text-sm font-semibold focus-inset group-open:mb-2">
            <span className="group-open:hidden">Show {more.length} more</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <RowList label={`${label}, continued`}>{more}</RowList>
        </details>
      ) : null}
      {!shown ? null : moreHref ? (
        <TapLink
          href={moreHref}
          className="inline-flex min-h-tap items-center self-start text-sm text-dust-500 tabular-nums underline"
        >
          {shown}
        </TapLink>
      ) : (
        <p className="text-sm text-dust-500 tabular-nums">{shown}</p>
      )}
    </div>
  );
}

/**
 * The row's subject: one truncated line (a name or a place), except for the
 * kinds whose subject is the actionable sentence (customer payments, Stripe
 * deliveries, Shopify), which wrap so the whole sentence shows on a phone.
 */
function SubjectLine({ kind, text }: { kind: string; text: string }) {
  return exceptionSubjectIsSentence(kind) ? (
    <p className="text-sm break-words">{text}</p>
  ) : (
    <p className="truncate text-sm">{text}</p>
  );
}

/** The /reports/exceptions row: severity, short ID and title, the sentence, the detail and the age. */
function DetailedBody({
  row,
  text,
  tone,
}: {
  row: OperationalException;
  text: string;
  tone: ReturnType<typeof exceptionCopy>["tone"];
}) {
  const shortId = row.shortId ?? row.entityLabel;
  // "C-000012 · consignor" → "consignor": the short ID is already its own chip.
  const title =
    row.title && shortId && row.title.startsWith(`${shortId} · `)
      ? row.title.slice(shortId.length + 3)
      : row.title && row.title !== shortId
        ? row.title
        : null;
  const detail = row.detail && row.detail !== row.subjectLabel ? row.detail : null;
  const age = row.days ?? (row.since ? Math.max(0, shopDaysBetween(row.since, new Date())) : null);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={tone === "danger" ? "danger" : "waiting"}>
          {tone === "danger" ? "Critical" : "Needs attention"}
        </StatusPill>
        {shortId ? (
          isShortId(shortId) ? (
            <ShortId value={shortId} />
          ) : (
            <span className="font-medium">{shortId}</span>
          )
        ) : null}
        {title ? <span className="font-medium">{title}</span> : null}
      </div>
      {row.subjectLabel ? <SubjectLine kind={row.kind} text={row.subjectLabel} /> : null}
      <p className="text-sm text-dust-700">{text}</p>
      {detail ? <p className="text-sm text-dust-500">{detail}</p> : null}
      {row.since && age !== null ? (
        <p className="text-sm text-dust-500 tabular-nums">
          <time dateTime={row.since} title={formatDateTime(row.since)}>
            {age === 1 ? "1 day" : `${age} days`}
          </time>
          <span className="hidden md:inline"> · since {formatDate(row.since)}</span>
        </p>
      ) : null}
    </div>
  );
}
