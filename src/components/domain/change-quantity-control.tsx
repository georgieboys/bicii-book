"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { changeLineQuantity } from "@/app/(staff)/jobs/actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/number-input";
import { useToast } from "@/components/ui/toast";
import { useArmed } from "@/components/ui/use-armed";
import { callAction } from "@/lib/call-action";
import type { Line } from "@/lib/domain/lines";
import { overdrawWarning } from "@/lib/inventory";
import { formatMoney, formatQuantity, lineTotal, toDecimal } from "@/lib/money";
import { newId } from "@/lib/uuid";

/** What the field holds as a quantity this line may have, or null. */
function readQuantity(text: string, part: boolean): number | null {
  if (!(part ? /^\d{1,3}$/ : /^\d{1,4}(\.\d{1,2})?$/).test(text.trim())) return null;
  return Number(text) > 0 ? Number(text) : null;
}

/**
 * A line's quantity put right in place (change_line_quantity: the line is
 * voided and added again at the same price, in one step, so the reason
 * writes itself). The number starts as it is and the keyboard stays away
 * until the field is tapped. Not for a unique item, a line fitted from a
 * quote or a build's labour line (LineTable leaves it out there).
 */
export function ChangeQuantityControl({ line }: { line: Line }) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  /** Set while it is open: the id the changed line gets, whatever is pressed twice. */
  const [newLineId, setNewLineId] = useState<string | null>(null);
  const open = newLineId !== null;
  const armed = useArmed(open);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const groupRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (open) groupRef.current?.focus();
    else if (closed) startRef.current?.focus();
  }, [open]);

  if (!open) {
    return (
      <Button
        ref={startRef}
        variant="ghost"
        size="sm"
        aria-label={`Quantity of ${line.description}`}
        onClick={() => {
          setText(formatQuantity(line.quantity));
          setError(undefined);
          setNewLineId(newId());
        }}
      >
        Quantity…
      </Button>
    );
  }

  const { part } = line;
  const was = formatQuantity(line.quantity);
  const quantity = readQuantity(text, part !== undefined);
  const more = quantity === null ? 0 : quantity - Number(line.quantity);
  const here = part?.onHandAtLocation ?? null;
  const place = part?.locationName ?? "the shelf";
  const missing = here === null ? 0 : more - Math.max(here, 0);

  const save = () => {
    // A double tap on "Quantity…" must not close it; a number once changed saves at once.
    if (!armed && more === 0) return;
    if (quantity === null) {
      setError(part ? "Enter a whole number from 1 to 999." : "Enter a quantity like 1 or 1.5.");
      return;
    }
    if (more === 0) {
      setNewLineId(null);
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const result = await callAction(() =>
        changeLineQuantity({ lineId: line.id, newLineId, quantity: String(quantity) }),
      );
      if (result.ok) {
        wasOpen.current = false;
        setNewLineId(null);
        toast({
          title: `${line.description}: quantity ${formatQuantity(quantity)}`,
          tone: "success",
        });
      } else if (result.code === "line_voided") {
        // This row is about to go: the message must outlive it.
        toast({ title: "Quantity not changed", description: result.error, tone: "error" });
        router.refresh();
      } else {
        setError(result.fieldErrors?.quantity?.[0] ?? result.error);
      }
    });
  };

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={`Quantity of ${line.description}`}
      tabIndex={-1}
      className="flex min-w-52 flex-col gap-3 rounded-xl bg-sunken p-3 outline-none"
    >
      <Field label="How many?" error={error} required>
        <NumberInput
          kind="quantity"
          decimals={part ? 0 : 2}
          stepper
          minValue={1}
          maxValue={part ? 999 : 9999}
          value={text}
          onValueChange={(value) => {
            setText(value);
            setError(undefined);
          }}
        />
      </Field>
      {quantity !== null ? (
        <p className="tabular-nums">
          {formatQuantity(quantity)} × {formatMoney(line.unitSalePrice, line.currency)} ={" "}
          <span className="font-semibold">
            {formatMoney(
              lineTotal(quantity, toDecimal(line.unitSalePrice), line.currency),
              line.currency,
            )}
          </span>
        </p>
      ) : null}
      {part && here !== null && missing > 0 ? (
        <p role="status" className="rounded-xl bg-waiting-soft p-3 text-sm text-waiting-deep">
          {part.consigned
            ? `${missing} not recorded at ${place}: it is received from the consignor with this change, and a manager checks it later.`
            : overdrawWarning(more, here, place)}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={pending} onClick={() => setNewLineId(null)}>
          Keep {was}
        </Button>
        <Button size="sm" pending={pending} pendingLabel="Changing…" onClick={save}>
          {quantity !== null && more !== 0 ? `Change to ${formatQuantity(quantity)}` : "Change"}
        </Button>
      </div>
    </div>
  );
}
