// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { dateToMoveFrom, type BookingSeat } from "@/lib/domain/departures";

const seat = (over: Partial<BookingSeat> = {}): BookingSeat => ({
  departure_id: "d1",
  left_at: null,
  left_reason: null,
  hold_until: null,
  departure: { status: "scheduled" },
  booking: { status: "confirmed" },
  ...over,
});
/** As cancel_adventure_departure leaves it. */
const lost = (over: Partial<BookingSeat> = {}) =>
  seat({
    left_at: "2026-12-20T02:00:00Z",
    left_reason: "Departure cancelled",
    departure: { status: "cancelled" },
    ...over,
  });

describe("the date a booking moves from (D223)", () => {
  it("is the one it is on, never one only held while paying", () => {
    expect(dateToMoveFrom([seat(), lost({ departure_id: "d0" })])).toBe("d1");
    expect(dateToMoveFrom([seat({ hold_until: "2026-12-20T02:30:00Z" })])).toBeNull();
    expect(dateToMoveFrom([])).toBeNull();
  });

  it("is the cancelled one a paid booking lost its place on", () => {
    expect(dateToMoveFrom([lost()])).toBe("d1");
    expect(dateToMoveFrom([lost({ booking: { status: "cancelled" } })])).toBeNull();
  });

  it("is none after the rider left the date themselves", () => {
    expect(
      dateToMoveFrom([seat({ left_at: "2026-12-20T02:00:00Z", left_reason: "Left by the rider" })]),
    ).toBeNull();
  });
});
