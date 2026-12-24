import { TapLink } from "@/components/ui/tap-link";
import { cn } from "@/lib/cn";

import { segmentClasses, segmentTrackClasses } from "./segment-classes";

/**
 * One-of-few choices made of links, so every view is a URL and works
 * before hydration.
 */
export type LinkOption = {
  key: string;
  text: string;
  href: string;
  current: boolean;
  count?: number;
  /** Of a page of its own (`pages`): `false` when it has no loading.tsx to show. */
  prefetch?: false;
};

/**
 * A choice as links (the board's All / My jobs / Unassigned), styled like
 * SegmentedControl; the current one has aria-current. The links filter the
 * page they are on: they take its place in the history, keep the scroll
 * position and fetch nothing ahead (its loading.tsx does not show again).
 * With `pages` they are a section's own pages (Purchasing's Orders and
 * Suppliers), which open like any other link.
 */
export function LinkSegments({
  label,
  options,
  pages = false,
}: {
  label: string;
  options: readonly LinkOption[];
  pages?: boolean;
}) {
  return (
    <nav aria-label={label} className="max-w-full min-w-0">
      <ul className={segmentTrackClasses}>
        {options.map((o) => (
          <li key={o.key} className="flex shrink-0 max-sm:grow">
            <TapLink
              href={o.href}
              {...(pages ? { prefetch: o.prefetch } : FILTER_LINK)}
              aria-current={o.current ? "page" : undefined}
              className={segmentClasses({ current: o.current })}
            >
              {o.text}
            </TapLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A link that changes only what its own page shows. */
const FILTER_LINK = { prefetch: false, replace: true, scroll: false } as const;

/**
 * One of several, as links, with a count each where it has one (the
 * board's groups, SPEC §7.2; the kinds of stock movement; a report's
 * dimensions). They wrap, on a phone too, so that every one is in view
 * without a hidden sideways scroll (U1-8). A chip is drawn 36px tall and
 * takes a tap 44px tall (`tap-area`). `pages` as for LinkSegments
 * (Adventures' sections).
 */
export function GroupChips({
  label,
  options,
  pages = false,
}: {
  label: string;
  options: readonly LinkOption[];
  pages?: boolean;
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-x-1.5 gap-y-2 py-1">
        {options.map((o) => (
          <li key={o.key} className="flex shrink-0">
            <TapLink
              href={o.href}
              {...(pages ? { prefetch: o.prefetch } : FILTER_LINK)}
              aria-current={o.current ? "page" : undefined}
              className={cn(
                "tap-area inline-flex min-h-9 items-center gap-1.5 rounded-full border-2 px-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
                o.current
                  ? "border-ink bg-ink text-paper"
                  : "border-hairline bg-card text-ink hover:border-ink",
              )}
            >
              {o.text}
              {o.count !== undefined ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    o.current ? "bg-paper/20" : "bg-dust-100",
                  )}
                >
                  {o.count}
                </span>
              ) : null}
            </TapLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
