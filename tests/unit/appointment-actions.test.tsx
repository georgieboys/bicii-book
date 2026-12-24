/**
 * The appointment page's bar (src/components/domain/appointments/
 * appointment-actions.tsx): which step comes first, on the booking's day
 * and before it.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const markAppointmentStatus = vi.fn();
vi.mock("@/app/(staff)/appointments/actions", () => ({
  markAppointmentStatus: (...args: unknown[]) => markAppointmentStatus(...args),
  cancelAppointment: vi.fn(),
}));

import {
  AppointmentActionBar,
  AppointmentStatusScope,
} from "@/components/domain/appointments/appointment-actions";
import { ToastProvider } from "@/components/ui/toast";
import type { AppointmentStatus } from "@/lib/appointments/status";

const ID = "e2000000-0000-4000-8000-000000000001";
/** 10:20 on Tuesday 4 March 2031 in the shop. */
const NOW = "2031-03-04T02:20:00.000Z";
const TODAY = "2031-03-04T02:00:00.000Z";
const FRIDAY = "2031-03-07T02:00:00.000Z";

const page = (status: AppointmentStatus, startsAt: string) => (
  <ToastProvider>
    <AppointmentStatusScope status={status}>
      <AppointmentActionBar appointmentId={ID} startsAt={startsAt} source="staff" now={NOW} />
    </AppointmentStatusScope>
  </ToastProvider>
);

const controls = () => [
  ...screen.getByRole("group", { name: "Appointment actions" }).querySelectorAll("a, button"),
];
const names = () => controls().map((el) => el.textContent);
const solid = () =>
  controls()
    .filter((el) => el.classList.contains("bg-ink"))
    .map((el) => el.textContent);

beforeEach(() => {
  markAppointmentStatus.mockReset();
  markAppointmentStatus.mockResolvedValue({ ok: true, data: null });
});

describe("AppointmentActionBar", () => {
  it("puts Arrived first on the booking's day", () => {
    render(page("booked", TODAY));
    expect(names()).toEqual(["Arrived", "Check in", "Confirm", "No-show…", "Cancel appointment…"]);
    expect(solid()).toEqual(["Arrived"]);
  });

  it("puts Confirm first before that day, and nothing solid once it is confirmed", () => {
    const { rerender } = render(page("booked", FRIDAY));
    expect(names()).toEqual(["Confirm", "Check in", "Arrived", "Cancel appointment…"]);
    expect(solid()).toEqual(["Confirm"]);
    rerender(page("confirmed", FRIDAY));
    expect(names()).toEqual(["Check in", "Arrived", "Cancel appointment…"]);
    expect(solid()).toEqual([]);
  });

  it("rests every step after a change, so a double tap reaches none of them", async () => {
    const { rerender } = render(page("booked", FRIDAY));
    const confirm = screen.getByRole("button", { name: "Confirm" });
    await waitFor(() => expect(confirm).toBeEnabled());
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(markAppointmentStatus).toHaveBeenCalledWith({ appointmentId: ID, status: "confirmed" });
    rerender(page("confirmed", FRIDAY));
    const checkIn = screen.getByRole("link", { name: "Check in" });
    const arrived = screen.getByRole("button", { name: "Arrived" });
    expect(checkIn).toHaveAttribute("aria-disabled", "true");
    expect(arrived).toBeDisabled();
    await waitFor(() => expect(arrived).toBeEnabled());
    expect(checkIn).not.toHaveAttribute("aria-disabled");
  });
});
