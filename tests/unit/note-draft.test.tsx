/**
 * What was typed as a note on a job is still there after Back, the edge swipe
 * or a page the phone dropped (src/lib/note-draft.ts, NoteButtons).
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const addWorkOrderNote = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  addWorkOrderNote: (...args: unknown[]) => addWorkOrderNote(...args),
  setApprovalFlag: vi.fn(),
  updateWorkOrderDetails: vi.fn(),
}));

import { NoteButtons } from "@/components/domain/job-notes";
import { ToastProvider } from "@/components/ui/toast";
import { readNoteDraft } from "@/lib/note-draft";

const JOB = "e1000000-0000-4000-8000-000000000001";
const OTHER = "e1000000-0000-4000-8000-000000000002";

function openNote(job = JOB, button = "Add note") {
  const page = render(<NoteButtons workOrderId={job} />, { wrapper: ToastProvider });
  fireEvent.click(screen.getByRole("button", { name: button }));
  return { ...page, field: screen.getByRole("textbox") as HTMLTextAreaElement };
}
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

beforeEach(() => {
  window.sessionStorage.clear();
  addWorkOrderNote.mockReset();
});

describe("a note not added yet", () => {
  it("is there again when the job is opened again, and only on that job and kind", () => {
    const first = openNote();
    type(first.field, "Rear hub has play");
    first.unmount(); // Back: the page goes, and the sheet with it.

    const other = openNote(OTHER);
    expect(other.field).toHaveValue("");
    other.unmount();
    const diagnosis = openNote(JOB, "Add diagnosis");
    expect(diagnosis.field).toHaveValue("");
    diagnosis.unmount();

    const again = openNote();
    expect(again.field).toHaveValue("Rear hub has play");
    expect(screen.getByText("Typed before, not added yet.")).toBeInTheDocument();
  });

  it("a tap beside the sheet does not close it on kept text; Cancel does, and drops the text", () => {
    const first = openNote();
    type(first.field, "Rear hub has play");
    first.unmount();

    const again = openNote();
    fireEvent.click(screen.getByRole("dialog").previousElementSibling as HTMLElement);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    again.unmount();
    expect(openNote().field).toHaveValue("");
  });

  it("goes once the note is added, and stays when it was refused", async () => {
    addWorkOrderNote.mockResolvedValueOnce({
      ok: false,
      error: "Try again.",
      values: { body: "Rear hub has play" },
    });
    const { field } = openNote();
    type(field, "Rear hub has play");
    const submit = () => fireEvent.submit(field.closest("form")!);
    submit();
    expect(await screen.findByText("Try again.")).toBeInTheDocument();
    expect(readNoteDraft(JOB, "note")).toBe("Rear hub has play");

    addWorkOrderNote.mockResolvedValueOnce({ ok: true, data: { id: 1 } });
    submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(readNoteDraft(JOB, "note")).toBe("");
  });
});
