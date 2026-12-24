import type { ComponentType, ReactNode, SVGProps } from "react";

import { cn } from "@/lib/cn";

import { ChevronRightIcon } from "./icons";
import { TapLink } from "./tap-link";

/**
 * An edge-to-edge list of tappable rows in a rounded panel (More, Settings,
 * Staff, and later jobs, products, customers).
 *
 * It does not clip (`overflow-hidden` would cut the focus ring and any
 * popup inside a row): the first and last rows round their own corners,
 * and rows use the inset focus ring (`focus-inset`), which stays inside the
 * row, so the ring is whole on every row at every width.
 */
export function RowList({
  label,
  className,
  children,
}: {
  /** Accessible name, e.g. "Staff members". Omit inside a labelled <nav>. */
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <ul
      aria-label={label}
      className={cn(
        "divide-y divide-hairline rounded-2xl border border-hairline bg-card",
        className,
      )}
    >
      {children}
    </ul>
  );
}

/**
 * One row of a RowList: the whole row is the link (≥ 64px tall, `compact`
 * ≥ 56px). `after` renders below the link inside the same row, for a
 * secondary link that cannot sit inside the first one (links never nest).
 */
export function RowLink({
  href,
  prefetch,
  label,
  compact = false,
  className,
  after,
  children,
}: {
  href: string;
  /** `false` when the page has no loading.tsx: nothing to show from it ahead. */
  prefetch?: false;
  /** The link's accessible name when its text alone would run together. */
  label?: string;
  /** Closer together: a card's short list, a panel on Today. */
  compact?: boolean;
  className?: string;
  after?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="group/row">
      <TapLink
        href={href}
        prefetch={prefetch}
        aria-label={label}
        className={cn(
          "flex items-center gap-4 px-4 focus-inset transition-colors hover:bg-dust-100",
          compact ? "min-h-14 py-2" : "min-h-16 py-3",
          // Inner radius of the panel's 16px corner minus its 1px border.
          "group-first/row:rounded-t-[15px] group-last/row:rounded-b-[15px]",
          className,
        )}
      >
        {children}
      </TapLink>
      {after}
    </li>
  );
}

/** A row of a menu page (More, Settings): what it is called and what is there. */
export function MenuRow({
  href,
  icon: Icon,
  label,
  description,
  prefetch,
}: {
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  description?: string;
  prefetch?: false;
}) {
  return (
    <RowLink href={href} prefetch={prefetch}>
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken"
      >
        <Icon className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-display text-base font-bold tracking-wide uppercase">{label}</span>
        {description ? (
          <span className="text-sm leading-snug text-dust-500">{description}</span>
        ) : null}
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-dust-500" />
    </RowLink>
  );
}
