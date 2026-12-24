/**
 * The shop's schedule settings on screen (SPEC §6; PLAN D2, D35, D37, D38):
 * weekday names Monday first and the sentences the settings screens use.
 * Pure: pages, client sheets and unit tests share it. The input schemas are
 * in src/lib/schedule-forms.ts, so a sheet that shows a sentence does not
 * bring zod to the browser. There is no time zone or currency anywhere: the
 * shop's are fixed (Asia/Singapore, SGD; D35).
 */
import { formatShopDayShort } from "@/lib/dates";

import { MINUTES_PER_DAY } from "./appointments/time";

/** The week as the settings show it: Monday first; `weekday` as stored (0 = Sunday). */
export const WEEKDAYS: readonly { weekday: number; name: string }[] = [
  { weekday: 1, name: "Monday" },
  { weekday: 2, name: "Tuesday" },
  { weekday: 3, name: "Wednesday" },
  { weekday: 4, name: "Thursday" },
  { weekday: 5, name: "Friday" },
  { weekday: 6, name: "Saturday" },
  { weekday: 0, name: "Sunday" },
];

export function weekdayName(weekday: number): string {
  return WEEKDAYS.find((w) => w.weekday === weekday)?.name ?? "That day";
}

/** One opening interval, "HH:MM" (closes may be "24:00"). */
export type HoursInterval = { opens: string; closes: string };

/** "10:00–19:00", "09:00–12:30, 13:30–18:00" or "Closed". */
export function formatIntervals(intervals: readonly HoursInterval[], active: boolean): string {
  if (!active || intervals.length === 0) return "Closed";
  return intervals.map((i) => `${i.opens}–${i.closes}`).join(", ");
}

/** "30 minutes", "1 hour", "2 hours", "1 hour 30 minutes", "1 day", "7 days". */
export function formatDuration(minutes: number): string {
  if (minutes === 0) return "0 minutes";
  if (minutes % MINUTES_PER_DAY === 0) {
    const d = minutes / MINUTES_PER_DAY;
    return d === 1 ? "1 day" : `${d} days`;
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 0 ? "" : h === 1 ? "1 hour" : `${h} hours`;
  const mins = m === 0 ? "" : m === 1 ? "1 minute" : `${m} minutes`;
  return [hours, mins].filter(Boolean).join(" ");
}

/** D2 in one line: "Up to 2 bikes can be booked in for each 30-minute slot." */
export function capacitySentence(slotMinutes: number, capacityUnits: number): string {
  return `Up to ${capacityUnits} ${capacityUnits === 1 ? "bike" : "bikes"} can be booked in for each ${slotMinutes}-minute slot.`;
}

/** D37's online cancellation cutoff in words. */
export function cancelCutoffSentence(minutes: number): string {
  return minutes === 0
    ? "Customers can cancel online until the appointment starts."
    : `Customers can cancel online until ${formatDuration(minutes)} before.`;
}

/** A closure's kind and times in words: "Closed all day", "Closed 14:00–16:00", "Open 12:00–16:00". */
export function closureLabel(c: {
  kind: "closed" | "custom_hours";
  fromTime: string | null;
  toTime: string | null;
}): string {
  if (c.kind === "custom_hours") return `Open ${c.fromTime ?? "?"}–${c.toTime ?? "?"}`;
  return c.fromTime && c.toTime ? `Closed ${c.fromTime}–${c.toTime}` : "Closed all day";
}

/** "Wed, 11 Nov" or "Wed, 11 Nov – Fri, 13 Nov". */
export function closureDays(firstDay: string, lastDay: string): string {
  return firstDay === lastDay
    ? formatShopDayShort(firstDay)
    : `${formatShopDayShort(firstDay)} – ${formatShopDayShort(lastDay)}`;
}
