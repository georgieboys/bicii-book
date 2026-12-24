import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

import { TapLink } from "./tap-link";

export type PageHeaderProps = {
  title: ReactNode;
  eyebrow?: ReactNode;
  /** A fact about what is shown (a date, an address, since when), at every width. */
  description?: ReactNode;
  /**
   * What the page is for, in a sentence. Left out on a phone, where the
   * records it introduces would start below the fold (DESIGN.md "Phones").
   */
  about?: ReactNode;
  /**
   * Badges and buttons (`size="header"`): beside the title when they fit,
   * otherwise under it.
   */
  actions?: ReactNode;
  /** Related pages, as a line of quiet links under the title. */
  links?: readonly { href: string; text: string }[];
  className?: string;
};

/** The one h1 on a screen, with the public site's eyebrow-over-title rhythm. */
export function PageHeader({
  title,
  eyebrow,
  description,
  about,
  actions,
  links,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn("flex flex-col gap-1 pt-4 sm:gap-2 sm:pt-6 sm:pb-4", className)}>
      {/* It wraps rather than squeezing the title: a row of buttons too wide
          to share the line goes under it, never on top of it. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-full min-w-0 flex-col gap-1 sm:gap-2">
          {eyebrow ? <p className="eyebrow text-dust-500">{eyebrow}</p> : null}
          <h1 className="text-3xl sm:text-5xl">{title}</h1>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {description ? <p className="measure text-dust-700">{description}</p> : null}
      {about ? <p className="measure text-dust-700 max-sm:hidden">{about}</p> : null}
      {links ? (
        <p className="flex flex-wrap gap-x-5">
          {links.map((l) => (
            <TapLink
              key={l.href}
              href={l.href}
              className="relative inline-flex min-h-9 items-center text-sm font-medium text-dust-700 underline underline-offset-4 before:absolute before:-inset-x-2 before:-inset-y-1 hover:text-ink"
            >
              {l.text}
            </TapLink>
          ))}
        </p>
      ) : null}
    </header>
  );
}
