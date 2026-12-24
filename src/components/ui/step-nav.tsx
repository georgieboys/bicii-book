import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { TapLink } from "./tap-link";

type Step = {
  /** Null when there is nothing that way: the arrow stays, dimmed. */
  href: string | null;
  /** The arrow's name, e.g. "Previous month". */
  label: string;
};

/**
 * Stepping through days, weeks or months, as links: an arrow back, what is
 * shown (`children`: the month, or a link to today) and an arrow on. The
 * arrows never move or disappear, so stepping several times is one thumb in
 * one place.
 */
export function StepNav({
  label,
  previous,
  next,
  className,
  children,
}: {
  /** Accessible name of the whole, e.g. "Months". */
  label: string;
  previous: Step;
  next: Step;
  className?: string;
  children: ReactNode;
}) {
  return (
    <nav aria-label={label} className={cn("flex items-center gap-1", className)}>
      <Arrow {...previous} icon={<ChevronLeftIcon className="size-6" />} />
      {children}
      <Arrow {...next} icon={<ChevronRightIcon className="size-6" />} />
    </nav>
  );
}

const arrowClasses = "inline-flex size-tap shrink-0 items-center justify-center rounded-full";

function Arrow({ href, label, icon }: Step & { icon: ReactNode }) {
  if (href === null) {
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={label}
        className={cn(arrowClasses, "text-dust-500 opacity-50")}
      >
        {icon}
      </span>
    );
  }
  return (
    <TapLink
      href={href}
      prefetch={false}
      aria-label={label}
      className={cn(arrowClasses, "transition-colors hover:bg-dust-100")}
    >
      {icon}
    </TapLink>
  );
}

/** What StepNav shows between its arrows when it is not a link: "December 2026". */
export function StepLabel({ children }: { children: ReactNode }) {
  return (
    <span
      aria-current="page"
      className="min-w-36 text-center font-display text-lg leading-tight font-bold"
    >
      {children}
    </span>
  );
}
