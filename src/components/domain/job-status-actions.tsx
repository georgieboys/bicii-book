"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";

import { setWorkOrderStatus } from "@/app/(staff)/jobs/actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useArmed, useArmedAfter } from "@/components/ui/use-armed";
import type { ActionResult } from "@/lib/actions";
import { cn } from "@/lib/cn";
import {
  CANCEL_UNSETTLED_REFUSAL,
  settleNeeded,
  type ClosingStatus,
  type PartRequestStatus,
} from "@/lib/indent";
import { reopenUnitNote } from "@/lib/inventory";
import { REASON_MAX_LENGTH } from "@/lib/reasons";
import {
  LINK_STOPS,
  STATUS_LABELS,
  allowedTransitions,
  isOpenStatus,
  primaryActions,
  type WorkOrderStatus,
} from "@/lib/workshop";
import { callAction } from "@/lib/call-action";

import { ReasonConfirm } from "./reason-confirm";
import { SettleItemsSheet, type SettleContext } from "./settle-items-sheet";

const REOPEN_REASONS = ["Completed by mistake", "More work found"] as const;

/** On Complete and before Collected, which locks the lines. Words only: free work goes on. */
const EMPTY_BILL = "Nothing is on its bill yet.";

/** The code the settle guard refuses a move with (D149b, D149c). */
const UNSETTLED = "work_order_has_unfitted_requests";

/** A cancel refused for what its checklist lists, items or live lines (D16): a stale page. */
const staleCancel = (code?: string) => code === UNSETTLED || code === "work_order_has_lines";

/**
 * A cancel refused for unsettled items (a stale page) says to cancel them,
 * not the mapped "Fit or cancel": a fitted line would stop the cancel too
 * (work_order_has_lines, D16), so the checklist for a cancel offers Cancel
 * only.
 */
function cancelRefusal<T>(result: ActionResult<T>): ActionResult<T> {
  return !result.ok && result.code === UNSETTLED
    ? { ...result, error: CANCEL_UNSETTLED_REFUSAL }
    : result;
}

/**
 * A job page's first lines and its status controls (D15, D16): the job
 * number and status (`badges`) with "Change" beside them for every allowed
 * move, with an optional note; what the page says about the job
 * (`children`); then the usual next steps as large one-tap buttons
 * (primaryActions). The database checks every move again; the page
 * refreshes after each.
 *
 * Double taps (DESIGN.md "Forms"): the refreshed page puts the next
 * status's button where the finger is, so the row stays disabled for
 * CONFIRM_GUARD_MS after every status change (useArmedAfter). Collected is
 * final, so it is never one tap: it opens a confirmation naming the job and
 * the customer, focus on Back, whose confirm button is armed after the same
 * guard. Cancelling and reopening need a reason (ReasonConfirm). Both ways
 * to Collected (the button and Change status) say what was paid, online
 * or at the counter, what is left to take and what Stripe is still
 * confirming (D154, D161).
 *
 * D149b, D149c(1): a move into completed, ready for collection, collected
 * or cancelled while an indent item is approved or ordered opens the settle
 * checklist instead (SettleItemsSheet: Fit and Cancel, Cancel only for
 * Cancel job), whichever way it was chosen; its button continues once none
 * is left, with the note typed in Change status, if any. Cancel job opens
 * it for live lines too (D16), which are voided in it. A stale page refused
 * by the database (work_order_has_unfitted_requests, work_order_has_lines)
 * refreshes, and opens it once the fresh page is there.
 */
export function JobStatusActions({
  workOrderId,
  jobNumber,
  customerLabel,
  status,
  heldUnits = [],
  collectedNotes = [],
  hasLink = false,
  emptyBill = false,
  settle = null,
  badges,
  children,
}: {
  workOrderId: string;
  jobNumber: string;
  customerLabel: string;
  status: WorkOrderStatus;
  /**
   * D154, D161: what the Collected confirmation says about money
   * (collectedNotes()), so staff take only what is left and never money
   * Stripe is still confirming.
   */
  collectedNotes?: readonly string[];
  /** The customer has a payment link, which a reopen stops (D156d). */
  hasLink?: boolean;
  /** No live line on the job. */
  emptyBill?: boolean;
  /**
   * U- numbers of the unique units on the job's live part lines: a reopen
   * puts them back on hold for the job (D25), which the reopen says.
   */
  heldUnits?: readonly string[];
  /**
   * D149b: the job's approved and ordered indent items, its live lines and
   * what else the settle checklist needs; null (or none) moves straight on.
   */
  settle?: SettleContext | null;
  /** The page's first line: the job number and its status, which Change sits beside. */
  badges?: ReactNode;
  /** What the page says about the job, between that line and the main buttons. */
  children?: ReactNode;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [moving, setMoving] = useState<WorkOrderStatus | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmingCollected, setConfirmingCollected] = useState(false);
  const [settling, setSettling] = useState<ClosingStatus | null>(null);
  // The Change status note, kept while the checklist (and, for Collected,
  // the confirmation) comes between; sent with the move.
  const [settleNote, setSettleNote] = useState<string | undefined>();
  const armed = useArmedAfter(status);
  const primary = primaryActions(status);
  const transitions = allowedTransitions(status);
  const items = settle?.items ?? [];
  const notes = emptyBill ? [EMPTY_BILL, ...collectedNotes] : collectedNotes;

  /** Say what the move did. */
  const moved = (to: WorkOrderStatus) =>
    toast({
      title: `${jobNumber}: ${STATUS_LABELS[to]}`,
      description: to === "completed" && emptyBill ? EMPTY_BILL : undefined,
      tone: "success",
    });

  /** Open the checklist for a move to `to`, keeping its note. */
  const startSettling = (to: ClosingStatus, note?: string) => {
    setSettleNote(note);
    setSettling(to);
  };

  /** Leave the checklist or the confirmation: the note goes with them. */
  const stopSettling = () => {
    setSettling(null);
    setSettleNote(undefined);
  };

  /** The database refused a stale page: say why, refresh, then show what is left. */
  const refusedUnsettled = (to: ClosingStatus, error: string, note?: string) => {
    toast({
      title: to === "cancelled" ? "Job not cancelled" : "Status not changed",
      description: error,
      tone: "error",
    });
    // All with the fresh page: on the stale one the checklist says "All settled."
    startTransition(() => {
      router.refresh();
      setSheetOpen(false);
      setConfirmingCollected(false);
      startSettling(to, note);
    });
  };

  const move = (to: WorkOrderStatus, note?: string) => {
    if (settleNeeded(to, items)) {
      startSettling(to, note);
      return;
    }
    setMoving(to);
    startTransition(async () => {
      const result = await callAction(() => setWorkOrderStatus({ workOrderId, status: to, note }));
      setMoving(null);
      if (!result.ok) {
        if (result.code === UNSETTLED && !isOpenStatus(to)) {
          refusedUnsettled(to as ClosingStatus, result.error, note);
          return;
        }
        toast({ title: "Status not changed", description: result.error, tone: "error" });
        return;
      }
      setConfirmingCollected(false);
      stopSettling();
      moved(to);
    });
  };

  /** Collected: the checklist first when items are left, then the confirmation. */
  const toCollected = () =>
    settleNeeded("collected", items) ? startSettling("collected") : setConfirmingCollected(true);

  const header = (
    <header className="flex flex-col gap-2 pt-4 sm:gap-3 sm:pt-6">
      <div className="flex flex-wrap items-center gap-2">
        {badges}
        {transitions.length > 0 && !confirmingCollected ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => setSheetOpen(true)}
            className="underline underline-offset-4"
          >
            <span>
              Change <span className="max-sm:sr-only">status</span>
            </span>
          </Button>
        ) : null}
      </div>
      {children}
    </header>
  );

  if (transitions.length === 0) return header;

  if (confirmingCollected) {
    return (
      <>
        {header}
        <CollectedConfirm
          jobNumber={jobNumber}
          customerLabel={customerLabel}
          notes={notes}
          pending={pending}
          onBack={() => {
            setConfirmingCollected(false);
            setSettleNote(undefined);
          }}
          onConfirm={() => move("collected", settleNote)}
        />
      </>
    );
  }

  return (
    <>
      {header}
      {primary.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {primary.map((action, i) => (
            <Button
              key={action.to}
              size="lg"
              variant={i === 0 ? "solid" : "outline"}
              pending={pending && moving === action.to}
              disabled={pending || !armed}
              onClick={() => (action.to === "collected" ? toCollected() : move(action.to))}
            >
              {action.to === "collected" || settleNeeded(action.to, items)
                ? `${action.label}…`
                : action.label}
            </Button>
          ))}
        </div>
      ) : null}
      {sheetOpen ? (
        <ChangeStatusSheet
          workOrderId={workOrderId}
          jobNumber={jobNumber}
          status={status}
          heldUnits={heldUnits}
          hasLink={hasLink}
          collectedNotes={notes}
          settleItems={items}
          hasLines={settle !== null && settle.lines.length > 0}
          onSettle={(to, note) => {
            setSheetOpen(false);
            startSettling(to, note);
          }}
          onRefused={refusedUnsettled}
          onMoved={(to) => {
            setSheetOpen(false);
            moved(to);
          }}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
      {settling && settle ? (
        <SettleItemsSheet
          jobNumber={jobNumber}
          jobStatus={status}
          target={settling}
          settle={settle}
          pending={pending}
          onBack={stopSettling}
          onContinue={() => {
            if (settling === "collected") {
              // The note waits for the confirmation's Mark collected.
              setSettling(null);
              setConfirmingCollected(true);
            } else {
              move(settling, settleNote);
            }
          }}
          onCancelJob={async (reason) => {
            const result = await callAction(() =>
              setWorkOrderStatus({
                workOrderId,
                status: "cancelled",
                note: reason,
              }),
            );
            if (!result.ok && staleCancel(result.code)) router.refresh();
            return cancelRefusal(result);
          }}
          onCancelled={stopSettling}
        />
      ) : null}
    </>
  );
}

/**
 * "Collected" is final (D15: no reopen, the job locks): a second step that
 * names the job, who collects it, what was paid and what to take (D154,
 * D161), focus on Back, and a confirm button that ignores presses for
 * CONFIRM_GUARD_MS. Approved indent items are never left by then: the
 * settle checklist comes first (D149b).
 */
function CollectedConfirm({
  jobNumber,
  customerLabel,
  notes,
  pending,
  onBack,
  onConfirm,
}: {
  jobNumber: string;
  customerLabel: string;
  /** collectedNotes(): what was paid and what to take. */
  notes: readonly string[];
  pending: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const armed = useArmed(true);
  const backRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => backRef.current?.focus(), []);
  return (
    <div
      key="confirm-collected"
      role="group"
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-xl bg-waiting-soft p-4"
    >
      <p id={titleId} className="font-medium text-waiting-deep">
        Mark {jobNumber} collected by {customerLabel}?
      </p>
      {notes.map((note) => (
        <p key={note} className="text-sm font-semibold text-waiting-deep">
          {note}
        </p>
      ))}
      <p className="text-sm text-waiting-deep">
        Collected is final: the job can&apos;t be reopened, and its lines and people are locked.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button key="back" ref={backRef} variant="outline" disabled={pending} onClick={onBack}>
          Back
        </Button>
        <Button
          key="confirm"
          variant="solid"
          disabled={!armed}
          pending={pending}
          pendingLabel="Saving…"
          onClick={onConfirm}
        >
          Mark collected
        </Button>
      </div>
    </div>
  );
}

function ChangeStatusSheet({
  workOrderId,
  jobNumber,
  status,
  heldUnits,
  hasLink,
  collectedNotes: notes,
  settleItems,
  hasLines,
  onSettle,
  onRefused,
  onMoved,
  onClose,
}: {
  workOrderId: string;
  jobNumber: string;
  status: WorkOrderStatus;
  heldUnits: readonly string[];
  hasLink: boolean;
  /** The Collected confirmation's sentences, shown when Collected is picked. */
  collectedNotes: readonly string[];
  /** D149b: approved and ordered indent items; a move out of the open statuses settles them first. */
  settleItems: readonly { status: PartRequestStatus }[];
  /** D16: live lines, which the checklist voids before a cancel. */
  hasLines: boolean;
  /** Open the settle checklist for this move instead (this sheet closes), keeping the note. */
  onSettle: (to: ClosingStatus, note?: string) => void;
  /** The database refused the move for what the checklist settles (a stale page). */
  onRefused: (to: ClosingStatus, error: string, note?: string) => void;
  onMoved: (to: WorkOrderStatus) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const transitions = allowedTransitions(status);
  const forward = transitions.filter((t) => t.kind === "forward");
  const reopen = transitions.find((t) => t.kind === "reopen");
  const cancel = transitions.find((t) => t.kind === "cancel");
  // Nothing is chosen for the user: the submit stays disabled until a
  // status is picked.
  const [to, setTo] = useState<WorkOrderStatus | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  // While a reopen or cancel reason is open, the sheet's own submit is
  // hidden, so it cannot be taken for that confirmation's button.
  const [reopening, setReopening] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const reasonOpen = reopening || cancelling;

  const unsettled = settleItems.length > 0;

  const submit = () => {
    if (!to) return;
    if (settleNeeded(to, settleItems)) {
      onSettle(to, note);
      return;
    }
    startTransition(async () => {
      const result = await callAction(() => setWorkOrderStatus({ workOrderId, status: to, note }));
      if (!result.ok) {
        const fieldError = result.fieldErrors?.note?.[0];
        if (fieldError) setError(fieldError);
        else if (result.code === UNSETTLED && !isOpenStatus(to))
          onRefused(to as ClosingStatus, result.error, note);
        else toast({ title: "Status not changed", description: result.error, tone: "error" });
        return;
      }
      onMoved(to);
    });
  };

  const withReason = (target: WorkOrderStatus) => async (reason: string) => {
    const result = cancelRefusal(
      await callAction(() => setWorkOrderStatus({ workOrderId, status: target, note: reason })),
    );
    // The checklist takes the place of this sheet and of the refusal in it,
    // so a message says it; the reason was the cancel's own.
    if (!result.ok && target === "cancelled" && staleCancel(result.code)) {
      onRefused("cancelled", result.error);
    }
    return result;
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => (open ? null : onClose())}
      dismissible={!pending}
      title="Change status"
      description={`${jobNumber} is ${STATUS_LABELS[status].toLowerCase()}.`}
      footer={
        forward.length > 0 ? (
          <>
            <Button variant="outline" onClick={onClose} disabled={pending}>
              Close
            </Button>
            {reasonOpen ? null : (
              <Button
                type="submit"
                form={formId}
                pending={pending}
                pendingLabel="Saving…"
                disabled={!to}
              >
                Change status
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        {forward.length > 0 ? (
          <form
            id={formId}
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-display text-xs font-bold tracking-wide uppercase">
                Move to
              </legend>
              {forward.map((t) => (
                <label
                  key={t.to}
                  className={cn(
                    "flex min-h-tap cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-2",
                    to === t.to ? "border-ink bg-dust-100" : "border-hairline",
                  )}
                >
                  <input
                    type="radio"
                    name="status"
                    value={t.to}
                    checked={to === t.to}
                    onChange={() => setTo(t.to)}
                    className="size-5 accent-ink"
                  />
                  <span className="font-medium">{STATUS_LABELS[t.to]}</span>
                </label>
              ))}
              {to === "collected" ? (
                <div aria-live="polite" className="flex flex-col gap-2">
                  {notes.map((note) => (
                    <p key={note} className="text-sm font-semibold text-waiting-deep">
                      {note}
                    </p>
                  ))}
                  <p className="text-sm font-medium text-waiting-deep">
                    Collected is final: the job can&apos;t be reopened, and its lines and people are
                    locked.
                  </p>
                </div>
              ) : null}
            </fieldset>
            <Field label="Note" hint="Optional. Shown on the job's timeline." error={error}>
              <Textarea
                name="note"
                rows={2}
                maxLength={REASON_MAX_LENGTH}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  if (error) setError(undefined);
                }}
              />
            </Field>
          </form>
        ) : null}
        {reopen ? (
          <section className="flex flex-col gap-2">
            <h3 className="font-display text-xs font-bold tracking-wide uppercase">Reopen</h3>
            <p className="text-sm text-dust-700">
              Back to in progress, to change its lines or do more work. The completion time is
              cleared and set again when it is completed; the timeline keeps both.
              {hasLink ? ` ${LINK_STOPS}` : null}
            </p>
            <ReasonConfirm
              startLabel="Reopen job…"
              question="Why are you reopening this job?"
              hint="Kept on the job's timeline."
              quickReasons={REOPEN_REASONS}
              confirmLabel="Reopen job"
              pendingLabel="Reopening…"
              failureTitle="Job not reopened"
              successTitle={`${jobNumber} reopened`}
              dismissLabel="Back"
              onConfirm={withReason(reopen.to)}
              onConfirmingChange={setReopening}
              onDone={onClose}
            >
              {heldUnits.length > 0 ? reopenUnitNote(heldUnits) : undefined}
            </ReasonConfirm>
          </section>
        ) : null}
        {cancel ? (
          <section className="flex flex-col gap-2">
            <h3 className="font-display text-xs font-bold tracking-wide uppercase">Cancel</h3>
            <p className="text-sm text-dust-700">
              Cancelling is final. Void the job&apos;s lines first
              {unsettled ? ", and cancel its approved and ordered indent items" : ""}.
            </p>
            {unsettled || hasLines ? (
              // D149c(1), D16: the checklist first; its own Cancel job… asks why.
              <Button
                variant="outline"
                className="self-start"
                onClick={() => onSettle("cancelled")}
              >
                Cancel job…
              </Button>
            ) : (
              <ReasonConfirm
                startLabel="Cancel job…"
                question="Why is this job being cancelled?"
                hint="Kept on the job's timeline."
                confirmLabel="Cancel job"
                pendingLabel="Cancelling…"
                failureTitle="Job not cancelled"
                successTitle={`${jobNumber} cancelled`}
                dismissLabel="Keep job"
                onConfirm={withReason(cancel.to)}
                onConfirmingChange={setCancelling}
                onDone={onClose}
              />
            )}
          </section>
        ) : null}
      </div>
    </Sheet>
  );
}
