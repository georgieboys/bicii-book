import { cn } from "@/lib/cn";

/**
 * The look of a one-of-few choice, shared by SegmentedControl (buttons) and
 * LinkSegments (links): one pill, 48px tall like an input or a button, so
 * that they line up on a row. On a phone it takes the width there is and
 * its segments share it; from `sm` up it is as wide as they are.
 */
export const segmentTrackClasses =
  "flex max-w-full [scrollbar-width:none] gap-1 overflow-x-auto rounded-full border-2 border-ink bg-card p-1 max-sm:w-full sm:inline-flex";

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
    "tap-area inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-full px-2 font-display text-xs font-bold tracking-wide whitespace-nowrap uppercase focus-inset max-sm:grow sm:px-4",
    "transition-colors duration-150",
    // One branch per state: cn() does not resolve conflicting utilities, so
    // stacking them leaves the winner to CSS order.
    current ? "bg-ink text-paper" : disabled ? "text-dust-500" : "text-ink hover:bg-dust-100",
  );
}
