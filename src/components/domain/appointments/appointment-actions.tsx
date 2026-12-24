"use client";

import {
  createContext,
  useContext,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type TransitionStartFunction,
} from "react";

import { cancelAppointment, markAppointmentStatus } from "@/app/(staff)/appointments/actions";
import { BookAppointmentButton, type BookAgain } from "@/components/domain/book-appointment-sheet";
import { ReasonConfirm } from "@/components/domain/reason-confirm";
import { ActionBar } from "@/components/ui/action-bar";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { StatusPill } from "@/components/ui/status-pill";
import { useToast } from "@/components/ui/toast";
import { useArmed, useArmedAfter } from "@/components/ui/use-armed";
import {
  APPOINTMENT_STATUS_LABELS,
  appointmentTone,
  availableActions,
  cancelHint,
  primaryAction,
  type AppointmentSource,
  type AppointmentStatus,
} from "@/lib/appointments/status";
import { callAction } from "@/lib/call-action";
import { shopToday } from "@/lib/dates";

/** What marks the appointment: the status it sets, its button and its toasts. */
const MARKS = {
  reinstate: {
    next: "arrived",
    label: "Reinstate as arrived",
    success: "Reinstated as arrived",
    failure: "Not reinstated",
  },
  arrive: {
    next: "arrived",
    label: "Arrived",
    success: "Marked as arrived",
    failure: "Not marked as arrived",
  },
  confirm: {
    next: "confirmed",
    label: "Confirm",
    success: "Appointment confirmed",
    failure: "Not confirmed",
  },
  noShow: {
    next: "no_show",
    label: "No-show…",
    success: "Marked as a no-show",
    failure: "Not marked as a no-show",
  },
} as const;

type Scope = {
  shown: AppointmentStatus;
  setShown: (status: AppointmentStatus) => void;
  pending: boolean;
  startTransition: TransitionStartFunction;
};

const StatusScope = createContext<Scope | null>(null);

function useScope(): Scope {
  const scope = useContext(StatusScope);
  if (!scope) throw new Error("Wrap the appointment page in <AppointmentStatusScope>.");
  return scope;
}

/**
 * Holds the appointment's status for its page, so the header's pill and
 * the action bar (which sticks above the tab bar, so it sits at the page
 * level) change together the moment staff tap (useOptimistic).
 */
export function AppointmentStatusScope({
  status,
  children,
}: {
  status: AppointmentStatus;
  children: ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(status);
  return (
    <StatusScope.Provider value={{ shown, setShown, pending, startTransition }}>
      {children}
    </StatusScope.Provider>
  );
}

/** The status as staff last set it (text and tone, never colour alone). */
export function AppointmentStatusPill() {
  const { shown } = useScope();
  return (
    <StatusPill status={appointmentTone(shown)}>{APPOINTMENT_STATUS_LABELS[shown]}</StatusPill>
  );
}

/**
 * The detail page's next steps (PLAN D36, D37, D39, D40). The next one is
 * first and solid (primaryAction): Arrived (one tap, shown at once with
 * useOptimistic and a toast), Confirm before the booking's day, Check in
 * (the check-in page), or "Reinstate as arrived" for a no-show on its own
 * shop day. Then the other steps, No-show (a confirmation without a reason:
 * focus on Cancel, the confirm button disabled for 400 ms) and Cancel
 * appointment (ReasonConfirm with a required reason). Completed is never
 * offered: it follows the job (D36). Cancelled is final and there is no
 * reschedule (D39): "Book a new time" opens the booking sheet with this
 * booking filled in, for a no-show too. Buttons are disabled for 400 ms
 * after every status change, so a double tap cannot reach the button the
 * first tap revealed. On phones the bar sticks above the tab bar.
 */
export function AppointmentActionBar({
  appointmentId,
  startsAt,
  source,
  now,
  customer,
  again,
}: {
  appointmentId: string;
  startsAt: string;
  /** How it was booked: cancelling an online booking emails the customer. */
  source: AppointmentSource;
  /** The server's render time (ISO), so the offered actions match the page. */
  now: string;
  /** Who a new time is booked for; null for an archived customer, who cannot be. */
  customer: { id: string; label: string } | null;
  again: BookAgain;
}) {
  const { toast } = useToast();
  const { shown, setShown, pending, startTransition } = useScope();
  const [confirmingNoShow, setConfirmingNoShow] = useState(false);
  const armed = useArmedAfter(shown);
  const at = new Date(now);
  const actions = availableActions(shown, startsAt, at);
  const primary = primaryAction(shown, actions, startsAt, at);
  // The next step first, the others in this order.
  const steps = (["checkIn", "reinstate", "arrive", "confirm"] as const)
    .filter((step) => actions[step])
    .sort((a, b) => Number(b === primary) - Number(a === primary));

  const mark = ({ next, success, failure }: (typeof MARKS)[keyof typeof MARKS]) =>
    startTransition(async () => {
      setShown(next);
      const result = await callAction(() => markAppointmentStatus({ appointmentId, status: next }));
      if (!result.ok) {
        toast({ title: failure, description: result.error, tone: "error" });
        return;
      }
      toast({ title: success, tone: "success" });
    });

  const busy = pending || !armed;
  const rebook = shown === "cancelled" || shown === "no_show" ? customer : null;

  if (steps.length === 0 && !rebook) return null;
  return (
    <ActionBar
      role="group"
      aria-label="Appointment actions"
      // It scrolls when its question is open, so nothing may stick out of it.
      className="-mx-1 flex max-h-[60dvh] flex-col gap-3 overflow-y-auto rounded-3xl p-1 before:hidden after:hidden md:static md:mx-0 md:max-h-none md:overflow-visible md:bg-transparent md:p-0"
    >
      <div className="flex flex-wrap items-center gap-2">
        {steps.map((step) => {
          const look =
            step === primary ? ({ size: "lg" } as const) : ({ variant: "outline" } as const);
          if (step === "checkIn") {
            return (
              <ButtonLink
                key={step}
                {...look}
                href={`/appointments/${appointmentId}/check-in`}
                aria-disabled={busy || undefined}
                onClick={(e) => busy && e.preventDefault()}
              >
                Check in
              </ButtonLink>
            );
          }
          return (
            <Button key={step} {...look} disabled={busy} onClick={() => mark(MARKS[step])}>
              {MARKS[step].label}
            </Button>
          );
        })}
        {actions.noShow && !confirmingNoShow ? (
          <Button variant="outline" disabled={busy} onClick={() => setConfirmingNoShow(true)}>
            {MARKS.noShow.label}
          </Button>
        ) : null}
        {rebook ? (
          <BookAppointmentButton
            label="Book a new time"
            size={primary ? "md" : "lg"}
            buttonVariant={primary ? "outline" : "solid"}
            disabled={busy}
            presetCustomer={rebook}
            lockCustomer
            presetDate={shopToday(startsAt)}
            again={again}
          />
        ) : null}
      </div>
      {actions.noShow && confirmingNoShow ? (
        <NoShowConfirm
          reinstates={availableActions("no_show", startsAt, at).reinstate}
          pending={pending}
          onCancel={() => setConfirmingNoShow(false)}
          onConfirm={() => {
            setConfirmingNoShow(false);
            mark(MARKS.noShow);
          }}
        />
      ) : null}
      {actions.cancel ? (
        <ReasonConfirm
          startLabel="Cancel appointment…"
          question="Why is the appointment cancelled?"
          hint={cancelHint(source)}
          confirmLabel="Cancel appointment"
          pendingLabel="Cancelling…"
          failureTitle="Appointment not cancelled"
          successTitle="Appointment cancelled"
          dismissLabel="Keep appointment"
          disabled={busy}
          onConfirm={(reason) => cancelAppointment({ appointmentId, reason })}
        >
          Cancelling frees its place.
          {customer ? " You can then book the new time with everything filled in." : null}
        </ReasonConfirm>
      ) : null}
    </ActionBar>
  );
}

/**
 * "Mark as a no-show?" in place: focus on Cancel, the confirm button
 * disabled for CONFIRM_GUARD_MS (DESIGN.md "Forms": a confirmation
 * without a reason).
 */
function NoShowConfirm({
  reinstates,
  pending,
  onCancel,
  onConfirm,
}: {
  /** Whether a no-show can still be put back to arrived (D39: only on its own day). */
  reinstates: boolean;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const armed = useArmed(true);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);
  return (
    <div key="no-show" className="flex flex-col gap-3 rounded-xl bg-danger-soft p-4">
      <p className="font-medium text-danger-deep">
        Mark as a no-show?{" "}
        {reinstates
          ? "If they turn up later today, you can still reinstate them as arrived."
          : "Its day has passed, so it can't be reinstated as arrived."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button key="cancel" ref={cancelRef} variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          key="confirm-no-show"
          variant="danger"
          disabled={!armed}
          pending={pending}
          pendingLabel="Saving…"
          onClick={onConfirm}
        >
          Mark no-show
        </Button>
      </div>
    </div>
  );
}
