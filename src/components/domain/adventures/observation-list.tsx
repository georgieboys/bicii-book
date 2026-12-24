import { OBSERVATION_LABELS } from "@/lib/adventures";
import { formatDateTime } from "@/lib/dates";
import type { DepartureObservation } from "@/lib/domain/departures";

/** What the staff of a supported ride wrote (D199), on its date and beside a rider's evidence. */
export function ObservationList({
  observations,
  rider,
}: {
  observations: DepartureObservation[];
  /** Who a booking is, for an observation about one rider. */
  rider: (bookingId: string) => string;
}) {
  return (
    <ol aria-label="Observations" className="flex flex-col gap-3 text-sm">
      {observations.map((o) => (
        <li key={o.id} className="flex flex-col">
          <span>
            <span className="font-medium">{OBSERVATION_LABELS[o.kind]}</span>
            {o.bookingId ? ` · ${rider(o.bookingId)}` : " · whole group"}
            {o.staffName ? ` · ${o.staffName}` : ""}
          </span>
          <span className="whitespace-pre-wrap">{o.body}</span>
          <span className="text-dust-500">{formatDateTime(o.createdAt)}</span>
        </li>
      ))}
    </ol>
  );
}
