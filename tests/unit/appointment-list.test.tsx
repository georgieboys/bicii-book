/**
 * The notes in the appointment list (src/components/domain/appointments/
 * appointment-list.tsx): printed in the day's rows, a badge in the week's
 * narrow columns; and what a row says of a bike.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DayAppointments, WeekAgenda } from "@/components/domain/appointments/appointment-list";
import type { AppointmentListItem } from "@/lib/domain/appointments";

const NOW = new Date("2031-03-04T09:00:00+08:00");

const booking = (over: Partial<AppointmentListItem>): AppointmentListItem => ({
  id: "e2000000-0000-4000-8000-000000000001",
  startsAt: "2031-03-04T10:00:00+08:00",
  endsAt: "2031-03-04T10:30:00+08:00",
  status: "booked",
  source: "staff",
  capacityUnits: 1,
  customer: { id: "a0000000-0000-4000-8000-000000000001", label: "Ana Lim", phone: null },
  bike: null,
  type: { id: "e1000000-0000-4000-8000-000000000001", name: "Service drop-off" },
  customerNote: null,
  internalNote: null,
  job: null,
  scheduleWarning: null,
  ...over,
});

const row = (over: Partial<AppointmentListItem>) => {
  render(<DayAppointments appointments={[booking(over)]} now={NOW} />);
  return screen.getByRole("link");
};

describe("a day's row", () => {
  it("prints what the customer wants done, in their words", () => {
    const link = row({ customerNote: "Brake levers feel spongy" });
    expect(link).toHaveTextContent("“Brake levers feel spongy”");
    expect(link).not.toHaveTextContent("this appointment has a note");
  });

  it("prints a staff note as one, after the customer's when there are both", () => {
    const link = row({ customerNote: "Brake levers feel spongy", internalNote: "Bring the stand" });
    expect(link).toHaveTextContent("“Brake levers feel spongy” · Staff note: Bring the stand");
  });

  it("has no line for a note without one", () => {
    expect(row({})).not.toHaveTextContent("note");
  });

  it("says there is no bike yet only while one is still expected", () => {
    render(
      <DayAppointments
        appointments={[
          booking({ status: "confirmed" }),
          booking({ id: "e2000000-0000-4000-8000-000000000002", status: "cancelled" }),
        ]}
        now={NOW}
      />,
    );
    const [expected, cancelled] = screen.getAllByRole("link");
    expect(expected).toHaveTextContent("No bike yet");
    expect(cancelled).not.toHaveTextContent("No bike");
  });
});

describe("the week's columns", () => {
  it("only say that there is a note", () => {
    const appointments = [booking({ internalNote: "Bring the stand" })];
    render(
      <WeekAgenda
        days={[
          {
            day: "2031-03-04",
            closedAllDay: false,
            closedReason: null,
            customHours: null,
            stretches: [{ opens: "10:00", closes: "19:00" }],
            appointments,
            scheduled: 1,
            counts: { expected: 1, here: 0, done: 0, missed: 0, cancelled: 0 },
          },
        ]}
        today="2031-03-04"
        now={NOW}
      />,
    );
    const link = screen.getByRole("link", { name: /Ana Lim/ });
    expect(link).toHaveTextContent("Note: this appointment has a note");
    expect(link).not.toHaveTextContent("Bring the stand");
  });
});
