/**
 * The booking sheet started from a cancelled booking or a no-show ("Book a
 * new time", src/components/domain/book-appointment-sheet.tsx): everything
 * but the time is already there, and what can no longer be booked is not
 * swapped for something else unseen.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const bookAppointment = vi.fn();
const loadSchedule = vi.fn();
vi.mock("@/app/(staff)/appointments/actions", () => ({
  bookAppointment: (...args: unknown[]) => bookAppointment(...args),
  loadSchedule: (...args: unknown[]) => loadSchedule(...args),
}));
const listIntakeBikes = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  listIntakeBikes: (...args: unknown[]) => listIntakeBikes(...args),
}));
vi.mock("@/app/(staff)/customers/actions", () => ({
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
  searchCustomers: vi.fn(),
}));

import { BookAppointmentButton, type BookAgain } from "@/components/domain/book-appointment-sheet";
import { ToastProvider } from "@/components/ui/toast";
import { shiftShopDay, shopToday } from "@/lib/dates";

const CUSTOMER = { id: "a0000000-0000-4000-8000-000000000001", label: "Ana Lim" };
const FIT = "e1000000-0000-4000-8000-000000000001";
const DROP_OFF = "e1000000-0000-4000-8000-000000000002";
const BROMPTON = "b0000000-0000-4000-8000-000000000001";
const GIANT = "b0000000-0000-4000-8000-000000000002";
const TOMORROW = shiftShopDay(shopToday(), 1);

const type = (id: string, name: string) => ({
  id,
  name,
  description: null,
  durationMinutes: 30,
  capacityUnits: 1,
  public: true,
  active: true,
});
const bike = (id: string, title: string) => ({
  id,
  shortId: `B-00000${id.at(-1)}`,
  title,
  colour: null,
  openJob: null,
});

beforeEach(() => {
  push.mockReset();
  bookAppointment.mockReset();
  bookAppointment.mockImplementation(async (input: { id: string; startsAt: string }) => ({
    ok: true,
    data: { id: input.id, startsAt: input.startsAt },
  }));
  loadSchedule.mockReset();
  loadSchedule.mockImplementation(async ({ from, days }: { from: string; days: number }) => ({
    ok: true,
    data: {
      from,
      days,
      asOf: new Date().toISOString(),
      settings: {
        timezone: "Asia/Singapore",
        slotMinutes: 30,
        capacityUnits: 2,
        minNoticeMinutes: 0,
        horizonDays: 60,
      },
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opens: "10:00",
        closes: "12:00",
        active: true,
      })),
      closures: [],
      appointments: [],
      types: [type(FIT, "Bike fit"), type(DROP_OFF, "Service drop-off")],
    },
  }));
  listIntakeBikes.mockReset();
  listIntakeBikes.mockResolvedValue({
    ok: true,
    data: [bike(BROMPTON, "Brompton C Line"), bike(GIANT, "Giant TCR")],
  });
});

const AGAIN: BookAgain = {
  typeId: DROP_OFF,
  typeName: "Service drop-off",
  bikeId: GIANT,
  customerNote: "Brake levers feel spongy",
  internalNote: null,
};

function openSheet(again: BookAgain) {
  render(
    <ToastProvider>
      <BookAppointmentButton
        label="Book a new time"
        presetCustomer={CUSTOMER}
        lockCustomer
        presetDate={TOMORROW}
        again={again}
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Book a new time" }));
  return within(screen.getByRole("dialog", { name: "Book appointment" }));
}

const book = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
  });

describe("BookAppointmentSheet with a booking to make again", () => {
  it("opens filled in on that booking's day, with only the time left to choose", async () => {
    const sheet = openSheet(AGAIN);
    expect(sheet.getByText("Ana Lim")).toBeInTheDocument();
    expect(await sheet.findByRole("radio", { name: /^Service drop-off/ })).toBeChecked();
    expect(await sheet.findByRole("radio", { name: /^Giant TCR/ })).toBeChecked();
    expect(sheet.getByLabelText("Or pick a date")).toHaveValue(TOMORROW);
    expect(sheet.getByLabelText("Customer's note")).toHaveValue("Brake levers feel spongy");
    expect(sheet.getByLabelText("Internal note")).toHaveValue("");

    fireEvent.click(sheet.getByRole("radio", { name: /^10:30/ }));
    await book();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(bookAppointment).toHaveBeenCalledWith({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      customerId: CUSTOMER.id,
      appointmentTypeId: DROP_OFF,
      startsAt: new Date(`${TOMORROW}T10:30:00+08:00`).toISOString(),
      bikeId: GIANT,
      customerNote: "Brake levers feel spongy",
      internalNote: "",
    });
  });

  it("says when its type is gone, instead of booking another one", async () => {
    const sheet = openSheet({
      ...AGAIN,
      typeId: "e1000000-0000-4000-8000-000000000009",
      typeName: "Winter storage",
    });
    const gone = "Winter storage can no longer be booked. Choose a type.";
    expect(await sheet.findByText(gone)).toBeInTheDocument();
    expect(sheet.getByRole("radio", { name: /^Bike fit/ })).not.toBeChecked();
    expect(sheet.getByText("Choose a type to see the free times.")).toBeInTheDocument();
    await book();
    expect(bookAppointment).not.toHaveBeenCalled();
    expect(sheet.getByText(gone)).toBeInTheDocument();

    fireEvent.click(sheet.getByRole("radio", { name: /^Bike fit/ }));
    expect(sheet.queryByText(gone)).toBeNull();
    expect(sheet.queryByText("Choose the type of appointment.")).toBeNull();
    fireEvent.click(sheet.getByRole("radio", { name: /^10:00/ }));
    await book();
    await waitFor(() => expect(bookAppointment).toHaveBeenCalledTimes(1));
    expect(bookAppointment.mock.calls[0][0].appointmentTypeId).toBe(FIT);
  });

  it("decides at check-in when its bike is no longer the customer's", async () => {
    const sheet = openSheet({ ...AGAIN, bikeId: "b0000000-0000-4000-8000-000000000009" });
    expect(await sheet.findByRole("radio", { name: /^Decide at check-in/ })).toBeChecked();
    fireEvent.click(await sheet.findByRole("radio", { name: /^10:00/ }));
    await book();
    await waitFor(() => expect(bookAppointment).toHaveBeenCalledTimes(1));
    expect(bookAppointment.mock.calls[0][0].bikeId).toBeNull();
  });

  it("reads the bikes again when they could not be loaded, and still has the booking's", async () => {
    listIntakeBikes.mockRejectedValueOnce(new Error("offline"));
    const sheet = openSheet(AGAIN);
    const bikes = within(sheet.getByRole("group", { name: "Bike" }));
    expect(await bikes.findByText("Couldn't load the bikes.")).toBeInTheDocument();
    fireEvent.click(bikes.getByRole("button", { name: "Try again" }));
    expect(await bikes.findByRole("radio", { name: /^Giant TCR/ })).toBeChecked();
    expect(bikes.queryByText("Couldn't load the bikes.")).toBeNull();
  });

  it("does not say there are no types when they could not be loaded", async () => {
    loadSchedule.mockRejectedValueOnce(new Error("offline"));
    const sheet = openSheet(AGAIN);
    const types = within(sheet.getByRole("group", { name: /^Type/ }));
    expect(await types.findByText(/^They load with the times/)).toBeInTheDocument();
    expect(types.queryByText(/No active appointment types/)).toBeNull();
    const times = within(sheet.getByRole("group", { name: /^Time/ }));
    fireEvent.click(times.getByRole("button", { name: "Try again" }));
    expect(await types.findByRole("radio", { name: /^Service drop-off/ })).toBeInTheDocument();
  });
});
