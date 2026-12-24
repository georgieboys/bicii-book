/** The Adventures sheets' words, where a wrong one costs a rider or a note. */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/app/(staff)/adventures/actions", () => ({
  assignDepartureStaffAction: vi.fn(),
  cancelAdventureBookingAction: vi.fn(),
  cancelDepartureAction: vi.fn(),
  cancelTrackerHireAction: vi.fn(),
  checkInRiderAction: vi.fn(),
  claimAdventureReviewAction: vi.fn(),
  clearAdventureAttentionAction: vi.fn(),
  correctCaptureAction: vi.fn(),
  createDepartureAction: vi.fn(),
  hideBoardNameAction: vi.fn(),
  issueTrackerAction: vi.fn(),
  moveSeatAction: vi.fn(),
  publishWaiverAction: vi.fn(),
  recordObservationAction: vi.fn(),
  registerTrackingDeviceAction: vi.fn(),
  removeDepartureStaffAction: vi.fn(),
  replaceTrackerAction: vi.fn(),
  retryFailedNoticesAction: vi.fn(),
  returnTrackerAction: vi.fn(),
  revokeAdventureCertificateAction: vi.fn(),
  saveTrackingFeedAction: vi.fn(),
  setAdventurePackStatusAction: vi.fn(),
  setAdventureSalesAction: vi.fn(),
  setPublicSurfacesAction: vi.fn(),
  setSupportedSalesAction: vi.fn(),
  setTrackerHireAction: vi.fn(),
  setTrackingDeviceStateAction: vi.fn(),
  settleLateFeeAction: vi.fn(),
  unlockBoardNameAction: vi.fn(),
  updateDepartureAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { CancelDepartureButton } from "@/components/domain/adventures/departure-sheets";
import { ObservationList } from "@/components/domain/adventures/observation-list";
import { TrackerStateButton } from "@/components/domain/adventures/tracker-sheets";
import { ToastProvider } from "@/components/ui/toast";

it("cancelling a supported date never says that the tickets stand (D223)", () => {
  const said = (supported: boolean) => {
    const { unmount } = render(
      <ToastProvider>
        <CancelDepartureButton departureId="d1" supported={supported} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel date" }));
    const words = screen.getByRole("dialog", { name: "Cancel this date?" }).textContent;
    unmount();
    return words;
  };
  expect(said(true)).toContain("BICII will move or refund them");
  expect(said(true)).not.toContain("tickets stand");
  expect(said(false)).toContain("Their tickets stand");
});

it("a tracker's note is in the sheet that changes its state, so saving keeps it", () => {
  render(
    <ToastProvider>
      <TrackerStateButton
        deviceId="t1"
        label="SPOT 3"
        state="maintenance"
        note="Charger is in the grey box."
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /the state of SPOT 3$/ }));
  expect(screen.getByLabelText("Note")).toHaveValue("Charger is in the grey box.");
  expect(screen.getByLabelText(/^State/)).toHaveValue("maintenance");
});

it("an observation reads in the words it was chosen by", () => {
  const at = { createdAt: "2026-12-20T02:00:00Z", staffName: "Bobby" };
  render(
    <ObservationList
      observations={[
        { id: "o1", kind: "deviation", body: "Cut the Changi loop.", bookingId: "b1", ...at },
        { id: "o2", kind: "note", body: "Rain until noon.", bookingId: null, ...at },
      ]}
      rider={() => "Dana Rider"}
    />,
  );
  const [one, two] = screen.getAllByRole("listitem");
  expect(one).toHaveTextContent("Left the route · Dana Rider · BobbyCut the Changi loop.");
  expect(two).toHaveTextContent("Note · whole group · BobbyRain until noon.");
});
