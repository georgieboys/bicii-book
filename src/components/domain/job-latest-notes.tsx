import { formatDateTime, formatTime, shopDaysBetween } from "@/lib/dates";
import type { TimelineEntry } from "@/lib/domain/workshop";

import { NoteButtons } from "./job-notes";

/**
 * The job's newest two notes or diagnoses, the first lines of each, and
 * "Add note", under the requested work: the Notes card and the timeline,
 * which has them all in full, are several screens down a phone.
 */
export function LatestNotes({
  workOrderId,
  entries,
  now,
}: {
  workOrderId: string;
  /** The job's timeline, newest first. */
  entries: TimelineEntry[];
  now: Date;
}) {
  const notes = entries
    .filter((e) => e.type === "note_added" || e.type === "diagnosis_added")
    .slice(0, 2);
  return (
    <div className="mt-3 flex flex-col gap-3">
      {notes.length > 0 ? (
        <ul aria-label="Latest notes" className="flex flex-col gap-3 border-t border-hairline pt-3">
          {notes.map((n) => (
            <li key={n.id}>
              <p className="line-clamp-3 break-words whitespace-pre-line">{n.detail}</p>
              <p className="text-sm text-dust-500">
                {n.actorName ?? "Recorded outside the app"},{" "}
                <time dateTime={n.at}>
                  {shopDaysBetween(n.at, now) === 0 ? formatTime(n.at) : formatDateTime(n.at)}
                </time>
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      <NoteButtons workOrderId={workOrderId} kinds={["note"]} />
    </div>
  );
}
