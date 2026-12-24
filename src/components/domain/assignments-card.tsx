"use client";

import { useState, useTransition } from "react";

import { assignStaff, unassignStaff } from "@/app/(staff)/jobs/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChipRadioGroup } from "@/components/ui/chip";
import { PlusIcon } from "@/components/ui/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import type { AssignmentRole } from "@/lib/domain/workshop";
import { callAction } from "@/lib/call-action";

type Person = { staffId: string; name: string; role: AssignmentRole };

/**
 * Who is on a job (SPEC §7.2; D22): the lead and any additional staff,
 * each with Remove, and "Assign" (a sheet: an active staff member and the
 * role). Making someone lead replaces the current lead, who leaves the job.
 * Every change is in the timeline. Read-only once the job is collected or
 * cancelled.
 */
export function AssignmentsCard({
  workOrderId,
  assignments,
  staff,
  me,
  editable,
}: {
  workOrderId: string;
  assignments: Person[];
  /** Active staff, by name: who can be assigned. */
  staff: { id: string; name: string }[];
  /** The signed-in person's staff id: first in Assign, as "Me". */
  me: string;
  editable: boolean;
}) {
  const { toast } = useToast();
  const [assigning, setAssigning] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const lead = assignments.find((a) => a.role === "lead") ?? null;
  const additional = assignments.filter((a) => a.role === "additional");

  const remove = (person: Person) => {
    setRemoving(person.staffId);
    startTransition(async () => {
      const result = await callAction(() =>
        unassignStaff({ workOrderId, staffId: person.staffId }),
      );
      setRemoving(null);
      if (!result.ok) {
        toast({ title: `${person.name} not removed`, description: result.error, tone: "error" });
        return;
      }
      toast({ title: `${person.name} removed from the job`, tone: "success" });
    });
  };

  const row = (person: Person) => (
    <li key={person.staffId} className="flex min-h-tap items-center justify-between gap-3">
      <span className="font-medium">{person.name}</span>
      {editable ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Remove ${person.name}`}
          pending={removing === person.staffId}
          pendingLabel="Removing…"
          disabled={removing !== null}
          onClick={() => remove(person)}
        >
          Remove
        </Button>
      ) : null}
    </li>
  );

  return (
    <Card
      title="People"
      actions={
        editable ? (
          <Button
            variant="outline"
            size="sm"
            icon={<PlusIcon className="size-4" />}
            onClick={() => setAssigning(true)}
          >
            Assign
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="eyebrow text-dust-500">Lead</h3>
          {lead ? (
            <ul aria-label="Lead">{row(lead)}</ul>
          ) : (
            <p className="flex min-h-tap items-center font-medium text-waiting-deep">Unassigned</p>
          )}
        </div>
        {additional.length > 0 ? (
          <div>
            <h3 className="eyebrow text-dust-500">Also on the job</h3>
            <ul aria-label="Also on the job" className="divide-y divide-hairline">
              {additional.map(row)}
            </ul>
          </div>
        ) : null}
        {editable ? null : (
          <p className="text-sm text-dust-500">
            This job is closed; its people can&rsquo;t change.
          </p>
        )}
      </div>
      {assigning ? (
        <AssignSheet
          workOrderId={workOrderId}
          lead={lead}
          assignments={assignments}
          staff={staff}
          me={me}
          onClose={() => setAssigning(false)}
        />
      ) : null}
    </Card>
  );
}

/**
 * The lead under the job's customer, to be seen before work starts. Without
 * one, "Take this job" makes the signed-in person the lead. Nothing but that
 * press assigns them: service pay follows the lead (D276).
 */
export function JobLead({
  workOrderId,
  jobNumber,
  assignments,
  me,
  editable,
}: {
  workOrderId: string;
  jobNumber: string;
  assignments: Person[];
  /** The signed-in person's staff id. */
  me: string;
  editable: boolean;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const lead = assignments.find((a) => a.role === "lead");

  if (lead) {
    return (
      <p className="text-dust-700">
        Lead: <span className="font-medium text-ink">{lead.name}</span>
      </p>
    );
  }
  if (!editable) return null;

  const take = () =>
    startTransition(async () => {
      const result = await callAction(() =>
        assignStaff({ workOrderId, staffId: me, role: "lead" }),
      );
      toast(
        result.ok
          ? { title: `You lead ${jobNumber}`, tone: "success" }
          : { title: "Not assigned", description: result.error, tone: "error" },
      );
    });

  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-medium text-waiting-deep">No lead</span>
      <Button
        variant="outline"
        size="sm"
        pending={pending}
        pendingLabel="Assigning…"
        onClick={take}
      >
        Take this job
      </Button>
    </p>
  );
}

function AssignSheet({
  workOrderId,
  lead,
  assignments,
  staff,
  me,
  onClose,
}: {
  workOrderId: string;
  lead: Person | null;
  assignments: Person[];
  staff: { id: string; name: string }[];
  me: string;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [staffId, setStaffId] = useState<string | null>(null);
  const [role, setRole] = useState<AssignmentRole>(lead ? "additional" : "lead");
  const [error, setError] = useState<string | null>(null);
  const chosen = staff.find((s) => s.id === staffId) ?? null;
  const current = (id: string) => assignments.find((a) => a.staffId === id) ?? null;
  const ordered = [...staff.filter((s) => s.id === me), ...staff.filter((s) => s.id !== me)];

  const submit = () => {
    if (!chosen) {
      setError("Choose who to assign.");
      return;
    }
    startTransition(async () => {
      const result = await callAction(() => assignStaff({ workOrderId, staffId: chosen.id, role }));
      if (!result.ok) {
        setError(result.fieldErrors?.staffId?.[0] ?? result.error);
        return;
      }
      toast({
        title:
          role === "lead" ? `${chosen.name} is now the lead` : `${chosen.name} added to the job`,
        tone: "success",
      });
      onClose();
    });
  };

  return (
    <Sheet
      open
      onOpenChange={(next) => (next ? null : onClose())}
      dismissible={!pending}
      title="Assign"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} pending={pending} pendingLabel="Assigning…">
            Assign
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error ? (
          <p role="alert" className="text-sm font-medium text-danger-deep">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-2">
          <p id="assign-who" className="font-display text-xs font-bold tracking-wide uppercase">
            Who
          </p>
          <ChipRadioGroup
            labelledBy="assign-who"
            value={staffId ?? undefined}
            onChange={(id) => {
              setStaffId(id);
              setError(null);
            }}
            options={ordered.map((s) => {
              const role = current(s.id)?.role;
              const on = role ? ` (${role === "lead" ? "lead" : "on the job"})` : "";
              return {
                value: s.id,
                children: (
                  <>
                    {s.id === me ? "Me" : s.name}
                    {on ? <span className="text-xs font-normal opacity-80">{on}</span> : null}
                  </>
                ),
                label: `${s.id === me ? `Me (${s.name})` : s.name}${on}`,
              };
            })}
          />
          <p className="text-sm text-dust-500">Active staff only.</p>
        </div>
        <div className="flex flex-col gap-2">
          <p className="font-display text-xs font-bold tracking-wide uppercase">Role</p>
          <SegmentedControl<AssignmentRole>
            label="Role"
            options={[
              { value: "lead", label: "Lead" },
              { value: "additional", label: "Additional" },
            ]}
            value={role}
            onValueChange={setRole}
          />
          {role === "lead" && lead && lead.staffId !== staffId ? (
            <p className="rounded-xl bg-waiting-soft p-3 text-sm text-waiting-deep">
              Replaces {lead.name} as lead; they leave the job.
            </p>
          ) : null}
          {role === "additional" && chosen && current(chosen.id)?.role === "lead" ? (
            <p className="rounded-xl bg-waiting-soft p-3 text-sm text-waiting-deep">
              {chosen.name} stops being the lead and stays on the job; the job has no lead until you
              assign one.
            </p>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}
