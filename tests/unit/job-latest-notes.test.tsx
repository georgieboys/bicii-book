import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(staff)/jobs/actions", () => ({
  addWorkOrderNote: vi.fn(),
  setApprovalFlag: vi.fn(),
  updateWorkOrderDetails: vi.fn(),
}));

import { LatestNotes } from "@/components/domain/job-latest-notes";
import { ToastProvider } from "@/components/ui/toast";
import type { TimelineEntry } from "@/lib/domain/workshop";

const NOW = new Date("2026-12-24T14:00:00Z"); // 10 pm in Singapore

const entry = (id: number, extra: Partial<TimelineEntry> = {}): TimelineEntry => ({
  id,
  type: "note_added",
  at: "2026-12-24T11:52:00Z",
  actorName: "Marcus Tan",
  title: "Note",
  detail: `Note ${id}`,
  tone: "neutral",
  ...extra,
});

const show = (entries: TimelineEntry[]) =>
  render(
    <ToastProvider>
      <LatestNotes workOrderId="00000000-0000-4000-8000-000000000001" entries={entries} now={NOW} />
    </ToastProvider>,
  );

describe("LatestNotes", () => {
  it("shows the newest two notes or diagnoses, who wrote them and when", () => {
    show([
      entry(5, { type: "status_changed", title: "In progress", detail: null }),
      entry(4, { type: "diagnosis_added", title: "Diagnosis", detail: "Chain worn" }),
      entry(3, { at: "2026-12-23T11:52:00Z", actorName: null, detail: "Rang\nno answer" }),
      entry(2),
    ]);
    const notes = within(screen.getByRole("list", { name: "Latest notes" }));
    expect(notes.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Chain wornMarcus Tan, 7:52 pm",
      "Rang\nno answerRecorded outside the app, 23 Dec 2026, 7:52 pm",
    ]);
  });

  it("offers Add note, and only that, also while there are no notes", () => {
    show([entry(1, { type: "checked_in", title: "Checked in", detail: null })]);
    expect(screen.queryByRole("list", { name: "Latest notes" })).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(screen.getByRole("dialog", { name: "Add note" })).toBeInTheDocument();
  });
});
