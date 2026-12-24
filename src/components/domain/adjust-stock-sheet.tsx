"use client";

import { useActionState, useId, useState } from "react";

import { adjustStock } from "@/app/(staff)/inventory/actions";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { BoxIcon } from "@/components/ui/icons";
import { NumberInput } from "@/components/ui/number-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import type { ActionResult } from "@/lib/actions";
import { adjustmentPreview, signedQuantity } from "@/lib/inventory";
import { REASON_MAX_LENGTH } from "@/lib/reasons";
import { isStaleRefusal } from "@/lib/stale-edit-toast";
import { newId } from "@/lib/uuid";
import { callAction } from "@/lib/call-action";

import { NoActiveLocation } from "./no-active-location";

type State = ActionResult<{ movementId: number | null; onHand: number }> | null;

export type SheetLocation = { locationId: string; name: string; active: boolean; onHand: number };

/** A count says why by itself, with the first; what came or went has a cause. */
const COUNT_REASONS = ["Stock count correction", "Opening stock count"] as const;
const QUICK_REASONS = [
  "Stock count correction",
  "Found stock",
  "Damaged in workshop",
  "Opening stock count",
] as const;

const plain = (n: number) => signedQuantity(n).replace(/^\+/, "");

/** "Adjust stock" (adjust_stock permission): opens AdjustStockSheet. */
export function AdjustStockButton(props: {
  productId: string;
  productName: string;
  stock: SheetLocation[];
  defaultLocationId: string | null;
  viewCosts: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Adjust stock
      </Button>
      {open ? <AdjustStockSheet {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * A manual stock change with a reason (SPEC §12, §23; adjust_stock): the
 * location (the default one first), then how many were Counted there, which
 * is what staff have after looking at a shelf, or Add or Remove and how many;
 * the type when removing (Adjustment or Damaged), a required reason with
 * quick-fill chips (a count has one from the start), and a unit cost for
 * stock added (view_costs only, optional). The preview reads
 * "Shop floor: 34 → 31"; a result below zero is refused before submitting
 * (insufficient_stock: only a part used on a job may go below zero, D23).
 *
 * The request id made when the sheet opens makes a retry record once. When
 * stock moved while somebody counted, the count is not recorded: the sheet
 * stays open with it and says from what to what (domain adjustStock).
 */
function AdjustStockSheet({
  productId,
  productName,
  stock,
  defaultLocationId,
  viewCosts,
  onClose,
}: {
  productId: string;
  productName: string;
  stock: SheetLocation[];
  defaultLocationId: string | null;
  viewCosts: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const formId = useId();
  const [requestId, setRequestId] = useState(newId);
  // A typed count is compared with what the sheet said then, so that stays even
  // if the page refreshes under it (a photo has finished uploading). Null, before
  // that and after a refusal: the sheet says what the page says.
  const [shown, setShown] = useState<SheetLocation[] | null>(null);
  const active = (shown ?? stock).filter((l) => l.active);
  const [locationId, setLocationId] = useState(
    active.some((l) => l.locationId === defaultLocationId)
      ? (defaultLocationId as string)
      : (active[0]?.locationId ?? ""),
  );
  const [direction, setDirection] = useState<"counted" | "add" | "remove">("counted");
  // Null until typed: a count starts at what is recorded at the chosen place.
  const [count, setCount] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState<string | null>(null);
  const [cost, setCost] = useState("");
  const typeCount = (value: string) => {
    setCount(value);
    setShown((before) => before ?? stock);
  };
  const location = active.find((l) => l.locationId === locationId) ?? null;
  const counted = direction === "counted";
  const entered = counted ? (count ?? String(Math.max(0, location?.onHand ?? 0))) : quantity;
  const why = reason ?? (counted ? COUNT_REASONS[0] : "");
  const [state, formAction, pending] = useActionState<State, FormData>(async (prev, formData) => {
    const result = await callAction(() => adjustStock(prev, formData), formData);
    if (result.ok) {
      const { movementId, onHand } = result.data;
      const place = location?.name ?? "Location";
      // The database adds the difference: a sale in that same moment shows here.
      const missed = counted && onHand !== Number(entered);
      toast({
        title:
          movementId === null
            ? `${place} already says ${plain(onHand)}`
            : `Stock saved. ${place}: ${plain(onHand)}`,
        description: missed
          ? `Stock moved as you saved, so this isn't the ${entered} you counted. Count it again.`
          : undefined,
        tone: missed ? "error" : "success",
      });
      onClose();
    } else if (isStaleRefusal(result)) {
      // The page has the new number by now. The count stays, and saving it is
      // another change than the one that was asked for with this id.
      setShown(null);
      setCount((typed) => typed ?? entered);
      setRequestId(newId());
    }
    return result;
  }, null);
  const formRef = useFocusFirstInvalid(state);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  const belowZeroId = useId();

  const qty = /^\d+$/.test(entered.trim()) ? Number(entered) : null;
  const preview =
    location && qty !== null && (counted || qty > 0)
      ? adjustmentPreview(
          location.onHand,
          counted ? qty - location.onHand : direction === "add" ? qty : -qty,
        )
      : null;

  return (
    <Sheet
      open
      onOpenChange={(next) => (next ? null : onClose())}
      dismissible={!pending}
      title="Adjust stock"
      description={productName}
      footer={
        active.length > 0 ? (
          <>
            <Button variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              pending={pending}
              pendingLabel="Saving…"
              disabled={preview?.wouldGoNegative === true}
            >
              Save adjustment
            </Button>
          </>
        ) : undefined
      }
    >
      {active.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title="Nowhere to count stock"
          description={<NoActiveLocation />}
        />
      ) : (
        <form
          id={formId}
          ref={formRef}
          action={formAction}
          className="flex flex-col gap-5"
          noValidate
        >
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="productId" value={productId} />
          {counted ? <input type="hidden" name="recorded" value={location?.onHand ?? 0} /> : null}
          {state && !state.ok ? (
            <p role="alert" className="text-sm font-medium text-danger-deep">
              {state.error}
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <span className="font-display text-xs font-bold tracking-wide uppercase">Location</span>
            <SegmentedControl
              label="Location"
              name="locationId"
              value={locationId}
              onValueChange={setLocationId}
              options={active.map((l) => ({
                value: l.locationId,
                label: `${l.name} · ${plain(l.onHand)}`,
              }))}
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="font-display text-xs font-bold tracking-wide uppercase">Change</span>
            <SegmentedControl
              label="Change"
              name="direction"
              value={direction}
              onValueChange={setDirection}
              options={[
                { value: "counted", label: "Counted" },
                { value: "add", label: "Add" },
                { value: "remove", label: "Remove" },
              ]}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Field
              label={counted ? "On the shelf now" : "Quantity"}
              error={errors?.quantity?.[0]}
              required
            >
              <NumberInput
                kind="quantity"
                name="quantity"
                stepper
                minValue={counted ? 0 : 1}
                maxValue={100000}
                value={entered}
                onValueChange={counted ? typeCount : setQuantity}
                aria-invalid={preview?.wouldGoNegative === true || undefined}
                aria-describedby={preview?.wouldGoNegative ? belowZeroId : undefined}
              />
            </Field>
            {/* Right under the number: Save is disabled while the count would go
                below zero, so the reason sits next to its cause, in view. */}
            {preview && location ? (
              preview.wouldGoNegative ? (
                <p
                  id={belowZeroId}
                  role="alert"
                  className="rounded-xl bg-danger-soft p-3 text-sm text-danger-deep"
                >
                  {location.name} has {plain(location.onHand)}. A count can&apos;t go below zero by
                  hand; check the number.
                </p>
              ) : (
                <p className="flex items-baseline justify-between rounded-xl bg-sunken px-4 py-3 tabular-nums">
                  <span className="text-sm text-dust-700">After saving</span>
                  {/* One string: a refusal resets the form, which puts a new text into
                      an output, and React would go on writing into the old pieces. */}
                  <output className="text-lg font-bold">
                    {`${location.name}: ${plain(location.onHand)} → ${plain(preview.after)}`}
                  </output>
                </p>
              )
            ) : null}
          </div>
          {direction === "remove" ? (
            <div className="flex flex-col gap-2">
              <span className="font-display text-xs font-bold tracking-wide uppercase">Type</span>
              <SegmentedControl
                label="Type"
                name="type"
                options={[
                  { value: "stock_adjustment", label: "Adjustment" },
                  { value: "damaged", label: "Damaged" },
                ]}
              />
              <p className="text-sm text-dust-500">Damaged records why it left.</p>
              {errors?.type?.[0] ? (
                <p className="text-sm text-danger-deep">{errors.type[0]}</p>
              ) : null}
            </div>
          ) : null}
          <Field
            label="Reason"
            hint="Kept in the stock history."
            error={errors?.reason?.[0]}
            required
          >
            <div role="group" aria-label="Quick reasons" className="flex flex-wrap gap-2">
              {(counted ? COUNT_REASONS : QUICK_REASONS).map((r) => (
                <Chip key={r} pressed={why === r} onClick={() => setReason(r)}>
                  {r}
                </Chip>
              ))}
            </div>
            <Textarea
              name="reason"
              rows={2}
              maxLength={REASON_MAX_LENGTH}
              value={why}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          {viewCosts && direction === "add" ? (
            <Field
              label="Unit cost"
              hint="Staff with cost access only. Optional: the product's cost when empty."
              error={errors?.unitCost?.[0]}
            >
              <NumberInput kind="money" name="unitCost" value={cost} onValueChange={setCost} />
            </Field>
          ) : null}
        </form>
      )}
    </Sheet>
  );
}
