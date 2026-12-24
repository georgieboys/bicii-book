import { cn } from "@/lib/cn";

/**
 * The look of a one-of-few choice, shared by SegmentedControl (buttons) and
 * LinkSegments (links): one pill, 48px tall like an input or a button, so
 * that they line up on a row. On a phone it takes the width there is and
 * its segments share it (set tighter, so that four words fit 375px); from
 * `sm` up it is as wide as they are, and where a form's column stretches it
 * they share that width too, so that no part of the pill is dead.
 */
export const segmentTrackClasses =
  "flex max-w-full [scrollbar-width:none] overflow-x-auto rounded-full border-2 border-ink bg-card p-1 max-sm:w-full sm:inline-flex sm:gap-1";

/**
 * One segment: drawn 36px tall, a target of the pill's whole height
 * (`tap-area`). The focus ring is inset: the pill scrolls sideways when its
 * segments do not fit, and so clips.
 */
export function segmentClasses({
  current,
  disabled = false,
}: {
  current: boolean;
  disabled?: boolean;
}): string {
  return cn(
    "tap-area inline-flex min-h-9 shrink-0 grow items-center justify-center gap-2 rounded-full px-1.5 font-display text-xs font-bold whitespace-nowrap uppercase focus-inset max-[374px]:px-1 sm:px-4 sm:tracking-wide",
    "transition-colors duration-150",
    // One branch per state: cn() does not resolve conflicting utilities, so
    // stacking them leaves the winner to CSS order.
    current ? "bg-ink text-paper" : disabled ? "text-dust-500" : "text-ink hover:bg-dust-100",
  );
}
