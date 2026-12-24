import { toneClasses } from "@/components/ui/badge";
import { ChevronRightIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import type { PartRequestStatus, QuoteState } from "@/lib/indent";
import type { EventDescription } from "@/lib/workshop-timeline";

/**
 * The customer's answer to a quote, under the status buttons of an open
 * job, while it leaves something to do: an approved item is not ordered,
 * fitted or cancelled yet; or nothing was approved, until the declined
 * items are cancelled or another quote is sent. Of several quotes' answers,
 * the newest that does. It leads down to the card.
 */
export function QuoteAnswerRow({
  entries,
  panel: { requests, quote },
}: {
  /** The job's timeline, newest first. */
  entries: readonly Pick<EventDescription, "answer">[];
  panel: {
    requests: readonly { status: PartRequestStatus }[];
    /** The newest quote. */
    quote: { state: QuoteState } | null;
  };
}) {
  const left = (status: PartRequestStatus) => requests.some((r) => r.status === status);
  const answers = entries.flatMap((e) => e.answer ?? []);
  const allDeclined = answers[0]?.approved === 0 && quote?.state === "answered" && left("declined");
  const answer = allDeclined ? answers[0] : left("approved") && answers.find((a) => a.approved > 0);
  if (!answer) return null;
  const { approved, declined } = answer;
  return (
    <a
      href="#indent-parts"
      className={cn(
        "flex min-h-tap items-center justify-between gap-3 rounded-2xl px-4 py-3 font-medium",
        toneClasses(approved > 0 ? "done" : "waiting"),
      )}
    >
      <span>
        Customer answered the quote: {approved} approved, {declined} declined
      </span>
      <ChevronRightIcon className="size-5 shrink-0" />
    </a>
  );
}
