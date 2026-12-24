"use client";

import { useOptimistic, useState, useTransition, type ComponentProps } from "react";

import { putBackAction, recordRefundAction, restockUnitAction } from "@/app/(staff)/sales/actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/number-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { formatMoney, parseMoney, toDecimal } from "@/lib/money";
import {
  CONSIGNED_RESTOCK_NOTE,
  REFUND_NOT_RESTOCK,
  RETURN_REASONS,
  saleQuantity,
} from "@/lib/sales";
import { newId } from "@/lib/uuid";
import { callAction } from "@/lib/call-action";

import { ReasonConfirm } from "./reason-confirm";

type Place = { id: string; name: string };

/** A sale line that can go back into stock, for the person looking (the sale page decides). */
export type ReturnLine = {
  saleLineId: string;
  description: string;
  quantity: number;
  /** A single item (restock_unit); null: the shop's own counted stock (adjust_stock). */
  unit: { id: string; shortId: string; consigned: boolean } | null;
  soldFrom: string | null;
};

/** Where something goes back to unless staff say otherwise: where it was sold from. */
const placeFor = (soldFrom: string | null, locations: Place[]): Place | undefined =>
  locations.find((l) => l.id === soldFrom) ?? locations[0];

/** How many of a line came back, as typed; 0 when the line did not sell that many. */
function cameBack(line: ReturnLine, typed: string): number {
  const count = saleQuantity(typed) ?? 0;
  return count > line.quantity ? 0 : count;
}

const countError = (line: ReturnLine) => `Between 1 and ${line.quantity}.`;

/** One line back into stock through its own RPC, keyed by the line: sent again, it changes nothing. */
const putLineBack = (
  line: ReturnLine,
  quantity: number,
  locationId: string | null,
  reason: string,
) =>
  callAction<null>(() =>
    line.unit
      ? restockUnitAction({ unitId: line.unit.id, saleLineId: line.saleLineId, locationId, reason })
      : putBackAction({ saleLineId: line.saleLineId, quantity, locationId, reason }),
  );

/** How many came back; asked only when the line sold more than one. */
function HowMany({
  line,
  value,
  onValueChange,
}: {
  line: ReturnLine;
  value: string;
  onValueChange: (value: string) => void;
}) {
  return line.quantity > 1 ? (
    <Field
      label={
        <>
          How many <span className="sr-only">of {line.description}</span>
        </>
      }
      error={cameBack(line, value) ? undefined : countError(line)}
      className="max-w-60"
    >
      <NumberInput
        kind="quantity"
        stepper
        minValue={1}
        maxValue={line.quantity}
        value={value}
        onValueChange={onValueChange}
      />
    </Field>
  ) : null;
}

/** Where it goes back; asked only when there is a choice. */
function BackTo({
  what,
  locations,
  value,
  onValueChange,
}: {
  what: string;
  locations: Place[];
  value: string | null;
  onValueChange: (id: string) => void;
}) {
  return locations.length > 1 ? (
    <div className="flex flex-col gap-2">
      <span className="font-display text-xs font-bold tracking-wide uppercase">Back to</span>
      <SegmentedControl
        label={`Where ${what} goes back`}
        value={value ?? undefined}
        onValueChange={onValueChange}
        options={locations.map((l) => ({ value: l.id, label: l.name }))}
      />
    </div>
  ) : null;
}

/**
 * "Record refund" (admins and managers, D94 amending D49): opens
 * RefundSheet. The page renders it only for canRecordRefund; the action and
 * the RPC refuse anyone else. The button goes when nothing is left to
 * refund, the open sheet does not: it may still have something to say.
 */
export function RecordRefundButton({
  refundable,
  ...sheet
}: Omit<ComponentProps<typeof RefundSheet>, "onClose">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {toDecimal(refundable).greaterThan(0) ? (
        <Button variant="outline" size="header" onClick={() => setOpen(true)}>
          Record refund
        </Button>
      ) : null}
      {open ? (
        <RefundSheet refundable={refundable} {...sheet} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/** What was ticked in the refund sheet. */
type Returning = { line: ReturnLine; quantity: number };

/**
 * Money back to the customer (SPEC §13; D7, D49; record_sale_refund): the
 * amount, defaulting to what is left to refund and capped at it, and a
 * reason through the two-step confirmation. It is financial only: what came
 * back is a second fact (D7), ticked by staff and never beforehand, and put
 * back with the same reason once the refund is recorded, each line through
 * its own RPC. If that fails, the sheet says so and offers only that part
 * again. The refund id is made when the sheet opens, so a retry records
 * once.
 */
function RefundSheet({
  saleId,
  saleNumber,
  refundable,
  currency,
  stockNote = REFUND_NOT_RESTOCK,
  returns,
  locations,
  onClose,
}: {
  saleId: string;
  saleNumber: string;
  /** What is left to refund (refundableAmount), fixed-2. */
  refundable: string;
  currency: string;
  /** What happens to stock (refundStockNote: consigned quantity lines can't be restocked). */
  stockNote?: string;
  /** The lines that can go back into stock. */
  returns: ReturnLine[];
  /** Active locations. */
  locations: Place[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [refundId] = useState(newId);
  const [amount, setAmount] = useState(refundable);
  /** Sale line id -> how many came back, as typed; no entry: not ticked. */
  const [counts, setCounts] = useState<Record<string, string | undefined>>({});
  /** The refund is recorded, and this did not go back into stock. */
  const [left, setLeft] = useState<{
    refund: string;
    reason: string;
    lines: (Returning & { error: string })[];
  } | null>(null);
  const [, startTransition] = useTransition();
  // Closed halfway, the sheet could not say what is left.
  const [saving, setSaving] = useOptimistic(false);

  const parsed = parseMoney(amount, { currency });
  const tooMuch = parsed !== null && parsed.greaterThan(toDecimal(refundable));
  const invalid = parsed === null || parsed.lessThanOrEqualTo(0) || tooMuch;
  const label = parsed && !invalid ? formatMoney(parsed, currency) : null;
  const ticked = returns.flatMap((line): Returning[] => {
    const typed = counts[line.saleLineId];
    return typed === undefined ? [] : [{ line, quantity: cameBack(line, typed) }];
  });
  const miscounted = ticked.find((t) => t.quantity === 0);

  /** Closes the sheet when everything went back; else keeps what did not. */
  const putBack = async (job: { refund: string; reason: string; lines: Returning[] }) => {
    const failed = await Promise.all(
      job.lines.map(async ({ line, quantity }) => {
        const place = placeFor(line.soldFrom, locations)?.id ?? null;
        const result = await putLineBack(line, quantity, place, job.reason);
        return result.ok ? [] : [{ line, quantity, error: result.error }];
      }),
    );
    const lines = failed.flat();
    if (lines.length > 0) setLeft({ ...job, lines });
    else onClose();
    return lines.length === 0;
  };

  if (left) {
    return (
      <Sheet
        open
        onOpenChange={(next) => (next ? null : onClose())}
        dismissible={!saving}
        title="Refund recorded"
        footer={
          <>
            <Button variant="outline" disabled={saving} onClick={onClose}>
              Close
            </Button>
            <Button
              pending={saving}
              pendingLabel="Putting back…"
              onClick={() =>
                startTransition(async () => {
                  setSaving(true);
                  if (await putBack(left)) toast({ title: "Back in stock", tone: "success" });
                })
              }
            >
              Put back in stock
            </Button>
          </>
        }
      >
        <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger-deep">
          <p className="font-medium">
            The refund of {left.refund} is recorded. Not put back in stock:
          </p>
          <ul className="mt-1 flex flex-col gap-1">
            {left.lines.map(({ line, error }) => (
              <li key={line.saleLineId} className="break-words">
                {line.description}: {error}
              </li>
            ))}
          </ul>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      open
      onOpenChange={(next) => (next ? null : onClose())}
      dismissible={!saving}
      title="Record refund"
      description={`Money back to the customer for ${saleNumber}.`}
    >
      <div className="flex flex-col gap-5">
        <Field
          label="Amount"
          required
          hint={`Up to ${formatMoney(refundable, currency)} is left to refund.`}
          error={
            amount.trim() !== "" && invalid
              ? tooMuch
                ? `At most ${formatMoney(refundable, currency)}.`
                : "Enter an amount above 0, like 12.50."
              : undefined
          }
        >
          <NumberInput kind="money" value={amount} onValueChange={setAmount} />
        </Field>
        {returns.length === 0 || stockNote !== REFUND_NOT_RESTOCK ? (
          <p role="note" className="rounded-xl bg-info-soft p-3 text-sm text-info-deep">
            {stockNote}
          </p>
        ) : null}
        {returns.length > 0 ? (
          <fieldset disabled={saving} className="flex min-w-0 flex-col break-words">
            <legend className="mb-1 font-display text-xs font-bold tracking-wide uppercase">
              What came back?
            </legend>
            <p className="text-sm text-dust-500">
              Only what you tick goes back in stock, with the same reason.
            </p>
            {returns.map((line) => {
              const typed = counts[line.saleLineId];
              const place = placeFor(line.soldFrom, locations);
              const count = (value: string | undefined) =>
                setCounts((c) => ({ ...c, [line.saleLineId]: value }));
              return (
                <div key={line.saleLineId}>
                  <Checkbox
                    checked={typed !== undefined}
                    onChange={(e) => count(e.target.checked ? String(line.quantity) : undefined)}
                    label={line.description}
                    description={`${line.unit?.shortId ?? `${line.quantity} sold`}${place ? ` · back to ${place.name}` : ""}`}
                  />
                  {typed !== undefined ? (
                    <div className="pb-2 pl-9">
                      <HowMany line={line} value={typed} onValueChange={count} />
                      {line.unit?.consigned ? (
                        <p className="text-sm text-dust-700">{CONSIGNED_RESTOCK_NOTE}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </fieldset>
        ) : null}
        <ReasonConfirm
          startLabel={label ? `Record refund of ${label}…` : "Record refund…"}
          startVariant="solid"
          disabled={invalid || miscounted !== undefined}
          question="Why is it being refunded?"
          hint="Kept with the refund."
          quickReasons={RETURN_REASONS}
          confirmLabel={label ? `Refund ${label}` : "Refund"}
          pendingLabel="Refunding…"
          failureTitle="Refund not recorded"
          successTitle={label ? `Refund of ${label} recorded` : "Refund recorded"}
          onConfirm={async (reason) => {
            // Said before the money is recorded, not after.
            if (miscounted) return { ok: false, error: countError(miscounted.line) };
            setSaving(true);
            const result = await callAction(() =>
              recordRefundAction({
                refundId,
                saleId,
                amount: parsed ? parsed.toFixed(2) : amount,
                reason,
              }),
            );
            if (result.ok) await putBack({ refund: label ?? amount, reason, lines: ticked });
            return result;
          }}
        >
          {`${saleNumber} stays recorded; the refund is added to it.`}
          {ticked.length > 0 ? " What you ticked goes back in stock." : null}
        </ReasonConfirm>
      </div>
    </Sheet>
  );
}

/**
 * Restock a unit that came back (adjust_stock; a consigned unit also
 * manage_consignments, D46; restock_unit). Always sends this line's id
 * (the replay key) and asks where it goes back (default: where it was
 * sold) and why. For a consigned unit it says the item goes back on sale
 * for the consignor and is no longer owed. The sale and its refunds stay
 * as they are (D7).
 */
export function RestockControl({
  unitId,
  unitShortId,
  saleLineId,
  consigned,
  defaultLocationId,
  locations,
}: {
  unitId: string;
  unitShortId: string;
  saleLineId: string;
  consigned: boolean;
  defaultLocationId: string | null;
  /** Active locations. */
  locations: Place[];
}) {
  const [confirming, setConfirming] = useState(false);
  const [locationId, setLocationId] = useState(placeFor(defaultLocationId, locations)?.id ?? null);
  return (
    <div className="flex flex-col gap-2">
      {confirming ? (
        <BackTo
          what={unitShortId}
          locations={locations}
          value={locationId}
          onValueChange={setLocationId}
        />
      ) : null}
      <ReasonConfirm
        startLabel="Restock…"
        startAccessibleName={`Restock… ${unitShortId}`}
        startSize="sm"
        question={`Why is ${unitShortId} going back into stock?`}
        quickReasons={RETURN_REASONS}
        confirmLabel="Restock"
        pendingLabel="Restocking…"
        failureTitle="Not restocked"
        successTitle={`${unitShortId} is back in stock`}
        onConfirmingChange={setConfirming}
        onConfirm={(reason) =>
          callAction(() => restockUnitAction({ unitId, saleLineId, locationId, reason }))
        }
      >
        {consigned
          ? `${unitShortId} is available again. ${CONSIGNED_RESTOCK_NOTE}`
          : `${unitShortId} is available again. The sale and any refund stay as they are.`}
      </ReasonConfirm>
    </div>
  );
}

/**
 * The shop's own counted stock of a sale line back into stock (adjust_stock,
 * putBackLine): RestockControl for what has no unit. Asks how many, where
 * (default: where it was sold from) and why. Once per line: the page then
 * shows who put it back instead. The sale and its refunds stay as they are
 * (D7).
 */
export function ReturnLineControl({ line, locations }: { line: ReturnLine; locations: Place[] }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState(String(line.quantity));
  const [locationId, setLocationId] = useState(placeFor(line.soldFrom, locations)?.id ?? null);
  const quantity = cameBack(line, typed);
  return (
    <div className="flex flex-col gap-2">
      {confirming ? (
        <>
          <HowMany line={line} value={typed} onValueChange={setTyped} />
          <BackTo
            what={line.description}
            locations={locations}
            value={locationId}
            onValueChange={setLocationId}
          />
        </>
      ) : null}
      <ReasonConfirm
        startLabel="Put back in stock…"
        startAccessibleName={`Put back in stock… ${line.description}`}
        startSize="sm"
        question="Why is it going back into stock?"
        quickReasons={RETURN_REASONS}
        confirmLabel="Put back"
        pendingLabel="Putting back…"
        failureTitle="Not put back"
        successTitle={`${line.description} is back in stock`}
        onConfirmingChange={setConfirming}
        onConfirm={async (reason) =>
          quantity
            ? putLineBack(line, quantity, locationId, reason)
            : { ok: false, error: countError(line) }
        }
      >
        It can be sold again. The sale and any refund stay as they are.
      </ReasonConfirm>
    </div>
  );
}
