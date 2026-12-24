import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const assignStaff = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  assignStaff: (...args: unknown[]) => assignStaff(...args),
  unassignStaff: vi.fn(),
}));

import { AssignmentsCard, JobLead } from "@/components/domain/assignments-card";
import { ToastProvider } from "@/components/ui/toast";

const JOB = "00000000-0000-4000-8000-000000000001";
const NUR = { id: "00000000-0000-4000-8000-0000000000a1", name: "Nur Aisyah" };
const MARCUS = { id: "00000000-0000-4000-8000-0000000000a2", name: "Marcus Tan" };
type Assignments = Parameters<typeof JobLead>[0]["assignments"];
const marcusLeads: Assignments = [{ staffId: MARCUS.id, name: MARCUS.name, role: "lead" }];
const nurHelps: Assignments = [{ staffId: NUR.id, name: NUR.name, role: "additional" }];

beforeEach(() => {
  assignStaff.mockReset();
  assignStaff.mockResolvedValue({ ok: true, data: { role: "lead" } });
});

describe("JobLead", () => {
  const ui = (assignments: Assignments, editable = true) => (
    <ToastProvider>
      <JobLead
        workOrderId={JOB}
        jobNumber="J-000028"
        assignments={assignments}
        me={NUR.id}
        editable={editable}
      />
    </ToastProvider>
  );

  it("names the lead, with nothing to press, also on a closed job", () => {
    const { container, rerender } = render(ui(marcusLeads));
    expect(container).toHaveTextContent("Lead: Marcus Tan");
    expect(screen.queryByRole("button")).toBeNull();
    rerender(ui(marcusLeads, false));
    expect(container).toHaveTextContent("Lead: Marcus Tan");
  });

  it("offers a job without a lead to whoever is signed in, helper or not", async () => {
    render(ui(nurHelps));
    expect(screen.getByText("No lead")).toBeInTheDocument();
    // Nobody is assigned until the button is pressed: service pay follows the lead (D276).
    expect(assignStaff).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Take this job" }));
    expect(await screen.findByText("You lead J-000028")).toBeInTheDocument();
    expect(assignStaff.mock.calls).toEqual([[{ workOrderId: JOB, staffId: NUR.id, role: "lead" }]]);
  });

  it("says why it was refused and stays there to press again", async () => {
    assignStaff.mockResolvedValue({ ok: false, error: "This job is closed." });
    render(ui([]));
    fireEvent.click(screen.getByRole("button", { name: "Take this job" }));
    expect(await screen.findByText("Not assigned")).toBeInTheDocument();
    expect(screen.getByText("This job is closed.")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Take this job" })).toBeEnabled(),
    );
  });

  it("shows nothing on a closed job nobody led", () => {
    render(ui(nurHelps, false));
    expect(screen.queryByText("No lead")).toBeNull();
    expect(screen.queryByRole("button", { name: "Take this job" })).toBeNull();
  });
});

describe("AssignmentsCard", () => {
  it("lists the signed-in person first in Assign, as Me, with who is on the job", () => {
    render(
      <ToastProvider>
        <AssignmentsCard
          workOrderId={JOB}
          assignments={[...marcusLeads, ...nurHelps]}
          staff={[{ id: "00000000-0000-4000-8000-0000000000a3", name: "Asha Admin" }, MARCUS, NUR]}
          me={NUR.id}
          editable
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Assign" }));
    const who = screen.getByRole("radiogroup", { name: "Who" });
    const chips = within(who).getAllByRole("radio");
    expect(chips.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Me (Nur Aisyah) (on the job)",
      "Asha Admin",
      "Marcus Tan (lead)",
    ]);
    expect(chips[0]).toHaveTextContent("Me (on the job)");
  });
});
