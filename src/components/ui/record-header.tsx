import type { ReactNode } from "react";

/**
 * The first lines of one record's page (a product, a bike, a sale): its
 * number and state, its name, what it belongs to, and what can be done
 * with it.
 *
 * The buttons (`size="header"`, the main one first and solid) sit beside
 * the text when they fit and go under it otherwise, never over it. A rare
 * or final step (Archive, Change owner) has its own card at the end of the
 * page instead.
 */
export function RecordHeader({
  badges,
  title,
  actions,
  children,
}: {
  /** The short ID (`large`) and the record's state, on one line. */
  badges?: ReactNode;
  /** The record's name, the page's h1. A page whose number is its name puts the h1 in `badges`. */
  title?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-4 sm:pt-6 sm:pb-2">
      <div className="flex max-w-full min-w-0 flex-col gap-2 sm:gap-3">
        {badges ? <div className="flex flex-wrap items-center gap-2">{badges}</div> : null}
        {title ? <h1 className="text-2xl break-words sm:text-4xl">{title}</h1> : null}
        {children}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
