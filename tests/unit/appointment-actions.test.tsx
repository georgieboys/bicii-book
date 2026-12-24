/**
 * The appointment page's bar (src/components/domain/appointments/
 * appointment-actions.tsx): which step comes first, on the booking's day
 * and before it, and "Book a new time" once it is cancelled or a no-show.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const markAppointmentStatus = vi.fn();
vi.mock("@/app/(staff)/appointments/actions", () => ({
  markAppointmentStatus: (...args: unknown[]) => markAppointmentStatus(...args),
  cancelAppointment: vi.fn(),
  bookAppointment: vi.fn(),
  loadSchedule: vi.fn(),
}));
vi.mock("@/app/(staff)/jobs/actions", () => ({ listIntakeBikes: vi.fn() }));
vi.mock("@/app/(staff)/customers/actions", () => ({
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
  searchCustomers: vi.fn(),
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
const YESTERDAY = "2031-03-03T02:00:00.000Z";
const ANA = { id: "a0000000-0000-4000-8000-000000000001", label: "Ana Lim" };

const page = (
  status: AppointmentStatus,
  startsAt: string,
  customer: { id: string; label: string } | null = ANA,
) => (
  <ToastProvider>
    <AppointmentStatusScope status={status}>
      <AppointmentActionBar
        appointmentId={ID}
        startsAt={startsAt}
        source="staff"
        now={NOW}
        customer={customer}
        again={{
          typeId: "e1000000-0000-4000-8000-000000000001",
          typeName: "Service drop-off",
          bikeId: null,
          customerNote: null,
          internalNote: null,
        }}
      />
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

  it("offers a cancelled booking a new time, after the same rest", async () => {
    const { rerender } = render(page("booked", FRIDAY));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Cancel appointment…" }));
    expect(
      screen.getByText(
        "Cancelling frees its place. You can then book the new time with everything filled in.",
      ),
    ).toBeInTheDocument();
    rerender(page("cancelled", FRIDAY));
    expect(names()).toEqual(["Book a new time"]);
    expect(solid()).toEqual(["Book a new time"]);
    expect(screen.getByRole("button", { name: "Book a new time" })).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Book a new time" })).toBeEnabled(),
    );
  });

  it("offers a no-show one beside Reinstate on its day, and alone after it", () => {
    const { rerender } = render(page("no_show", TODAY));
    expect(names()).toEqual(["Reinstate as arrived", "Book a new time"]);
    expect(solid()).toEqual(["Reinstate as arrived"]);
    rerender(page("no_show", YESTERDAY));
    expect(names()).toEqual(["Book a new time"]);
    expect(solid()).toEqual(["Book a new time"]);
  });

  it("promises a reinstatement only on the booking's own day (D39)", async () => {
    const ask = async (startsAt: string) => {
      const { unmount } = render(page("booked", startsAt));
      await waitFor(() => expect(screen.getByRole("button", { name: "Arrived" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "No-show…" }));
      const asked = screen.getByText(/^Mark as a no-show\?/).textContent;
      unmount();
      return asked;
    };
    expect(await ask(TODAY)).toBe(
      "Mark as a no-show? If they turn up later today, you can still reinstate them as arrived.",
    );
    expect(await ask(YESTERDAY)).toBe(
      "Mark as a no-show? Its day has passed, so it can't be reinstated as arrived.",
    );
  });

  it("has nothing for an archived customer, and does not promise it", async () => {
    const { rerender } = render(page("booked", YESTERDAY, null));
    await waitFor(() => expect(screen.getByRole("button", { name: "Arrived" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Cancel appointment…" }));
    expect(screen.getByText("Cancelling frees its place.")).toBeInTheDocument();
    rerender(page("cancelled", YESTERDAY, null));
    expect(screen.queryByRole("group", { name: "Appointment actions" })).toBeNull();
  });
});
