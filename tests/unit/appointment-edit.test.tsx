/**
 * "Change" on an appointment's bike (src/components/domain/appointments/
 * appointment-edit.tsx).
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const updateAppointment = vi.fn();
vi.mock("@/app/(staff)/appointments/actions", () => ({
  updateAppointment: (...args: unknown[]) => updateAppointment(...args),
}));
const listIntakeBikes = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  listIntakeBikes: (...args: unknown[]) => listIntakeBikes(...args),
}));

import { ChangeBikeButton } from "@/components/domain/appointments/appointment-edit";
import { ToastProvider } from "@/components/ui/toast";

const APPOINTMENT = "e2000000-0000-4000-8000-000000000001";
const GIANT = "b0000000-0000-4000-8000-000000000002";

it("reads the bikes again in place when they could not be loaded", async () => {
  updateAppointment.mockResolvedValue({ ok: true, data: null });
  listIntakeBikes.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
    ok: true,
    data: [{ id: GIANT, shortId: "B-000002", title: "Giant TCR", colour: null, openJob: null }],
  });
  render(
    <ToastProvider>
      <ChangeBikeButton
        appointmentId={APPOINTMENT}
        customerId="a0000000-0000-4000-8000-000000000001"
        bikeId={null}
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  expect(await screen.findByText("Couldn't load the bikes.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.queryByText("Couldn't load the bikes.")).toBeNull();
  fireEvent.click(await screen.findByRole("radio", { name: /^Giant TCR/ }));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });
  await waitFor(() =>
    expect(updateAppointment).toHaveBeenCalledWith({ appointmentId: APPOINTMENT, bikeId: GIANT }),
  );
});
