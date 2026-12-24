"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { StepNav } from "@/components/ui/step-nav";
import { cn } from "@/lib/cn";

/**
 * Moving between shop days on Today: links to the previous day, today and
 * the next day (disabled on today), and a GET form with a date input. The
 * form works before hydration with "Go"; once hydrated, the router opens
 * the day, with the form dimmed until it is there, like the links, and
 * picking a date submits it (after a short pause, so typing a year digit by
 * digit does not jump to the year 2). `min` is the earliest day that can be
 * asked for (EARLIEST_SHOP_DAY; the server shows today for anything
 * earlier, so a "Go" before it never errors) and `max` the last: the
 * database's today when it is showing today (D35).
 */
export function DayNavigator({
  day,
  isToday,
  min,
  max,
  previousHref,
  nextHref,
}: {
  day: string;
  isToday: boolean;
  /** The earliest day that can be asked for (EARLIEST_SHOP_DAY). */
  min: string;
  max: string;
  /** Null on the earliest day. */
  previousHref: string | null;
  /** Null on today. */
  nextHref: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StepNav
        label="Days"
        previous={{ href: previousHref, label: "Previous day" }}
        next={{ href: nextHref, label: "Next day" }}
      >
        <ButtonLink
          href="/"
          prefetch={false}
          aria-current={isToday ? "page" : undefined}
          variant={isToday ? "solid" : "outline"}
          size="sm"
        >
          Today
        </ButtonLink>
      </StepNav>
      <form
        action="/"
        className={cn("flex items-center gap-2", pending && "pending-look")}
        onSubmit={(e) => {
          e.preventDefault();
          if (timer.current) clearTimeout(timer.current); // or it asks again
          const asked = new FormData(e.currentTarget).get("day");
          startTransition(() => router.push(`/?day=${asked}`));
        }}
      >
        <label htmlFor="today-day" className="sr-only">
          Show day
        </label>
        <input
          key={day}
          id="today-day"
          type="date"
          name="day"
          defaultValue={day}
          min={min}
          max={max}
          required
          onChange={(e) => {
            // Typing a year digit by digit passes through "0002-…": wait
            // for a pause and a full date from `min` before navigating.
            const input = e.currentTarget;
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => {
              if (
                input.value &&
                input.validity.valid &&
                input.value >= min &&
                input.value !== day
              ) {
                input.form?.requestSubmit();
              }
            }, 600);
          }}
          className="min-h-tap rounded-xl border border-hairline bg-card px-3 text-base tabular-nums"
        />
        {/* Picking a date is enough once hydrated; a phone has no room for more. */}
        <Button type="submit" variant="outline" size="sm" className="max-sm:hidden">
          Go
        </Button>
      </form>
    </div>
  );
}
