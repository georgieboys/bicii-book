"use client";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";

import {
  purchaseCostDefaults,
  removePurchaseOrderLine,
  setPurchaseOrderLine,
} from "@/app/(staff)/purchasing/actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useArmed } from "@/components/ui/use-armed";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import type { ActionResult } from "@/lib/actions";
import { formatMoney, lineTotal, parseMoney } from "@/lib/money";
import {
  MAX_PURCHASE_QUANTITY,
  MAX_PURCHASE_UNIT_COST,
  costSourceHint,
  jobList,
  type PurchaseOrderStatus,
} from "@/lib/purchasing";
import { newId } from "@/lib/uuid";
import { callAction } from "@/lib/call-action";

import { ReasonConfirm } from "../reason-confirm";
import { ShortId } from "../short-id";
import { PurchaseProductPicker, type PurchaseProductOption } from "./purchase-product-picker";

/** A line as the sheet edits it (PurchaseOrderLine carries all of it). */
export type EditableLine = {
  id: string;
  product: { id: string; shortId: string; name: string; sku: string | null };
  ordered: number;
  received: number;
  expectedAt: string | null;
  notes: string | null;
  hasReceipts: boolean;
  /** A customer job's part was ordered on it: never removed. */
  hasJobParts: boolean;
  /** Jobs waiting for a part on it that has not arrived (A-21). */
  waitingJobs?: { id: string; jobNumber: string; quantity: number }[];
  /** The smallest quantity the line may have while they wait. */
  waitingQuantity?: number;
  /** manage_purchasing sees costs (D60), so an edited line always has one. */
  unitCost: string;
};

export type LineSheetOrder = {
  id: string;
  supplierId: string;
  status: PurchaseOrderStatus;
  currency: string;
  /** Products already on the order (not offered again, D62). */
  productIds: readonly string[];
};

type State = ActionResult<null> | null;

/**
 * The smallest quantity a line may have: what has arrived, what customer
 * jobs still wait for on it (A-21), and at least 1.
 */
export function minimumQuantity(received: number, waiting = 0): number {
  return Math.max(1, received, waiting);
}

/** Why the quantity cannot go lower, or undefined. */
export function quantityHint(
  line: Pick<EditableLine, "received" | "waitingJobs" | "waitingQuantity"> | undefined,
): string | undefined {
  if (!line) return undefined;
  const jobs = (line.waitingJobs ?? []).map((j) => j.jobNumber);
  const waiting = line.waitingQuantity ?? 0;
  if (jobs.length > 0 && waiting >= line.received) {
    return `${jobList(jobs)} ${jobs.length === 1 ? "is" : "are"} waiting for ${waiting} of these: the order can't be for fewer until they arrive or are cancelled on ${jobs.length === 1 ? "that job" : "those jobs"}.`;
  }
  return line.received > 0
    ? `${line.received} already received: the order can't be for fewer.`
    : undefined;
}

/**
 * Add a line (`line` omitted) or change one, manage_purchasing on an open
 * order. Add: PurchaseProductPicker ("On hand 7 · On order 2 · P-000123"),
 * then the unit cost prefilled from purchase_cost_defaults with a hint
 * naming where it came from. Both: quantity with steppers (never below
 * what has been received, D65), unit cost 0..99,999.99 (0 is a known
 * cost, D24 as amended), the line's own expected date, notes, a live line
 * total, and once the order is submitted an optional reason kept in its
 * history. Edit adds "Remove line" (two steps; a reason unless it is a
 * draft; impossible once anything was received). The line id is the
 * idempotency key (newId() for each line added).
 *
 * Adding goes on, since an order has many lines: a line that was added is
 * said at the top and the sheet stands empty for the next, the cursor in
 * the product search. A product chosen puts it in the quantity.
 */
export function PurchaseOrderLineSheet({
  order,
  line,
  onClose,
}: {
  order: LineSheetOrder;
  line?: EditableLine;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const formId = useId();
  const searchId = `${formId}-product`;
  const [id, setId] = useState(() => line?.id ?? newId());
  const [added, setAdded] = useState<{ productId: string; text: string }[]>([]);
  const [picked, setPicked] = useState<PurchaseProductOption | null>(null);
  const [quantity, setQuantity] = useState(line ? String(line.ordered) : "1");
  const [unitCost, setUnitCost] = useState(line?.unitCost ?? "");
  const [costHint, setCostHint] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const defaultsSeq = useRef(0);
  const prefill = useRef<Promise<string | undefined>>(undefined);
  // A cost typed after picking wins over a prefill that arrives later.
  const costTouched = useRef(false);
  const product = line?.product ?? picked?.product ?? null;
  const draft = order.status === "draft";
  const minQty = minimumQuantity(line?.received ?? 0, line?.waitingQuantity ?? 0);
  const last = added.at(-1);
  // With what was added here: the page behind follows a moment later.
  const productIds = [...new Set([...order.productIds, ...added.map((a) => a.productId)])];

  const [state, formAction, pending] = useActionState<State, FormData>(async (prev, formData) => {
    // Added before the prefill was there: its cost goes along.
    if (!costTouched.current && !formData.get("unitCost")) {
      formData.set("unitCost", (await prefill.current) ?? "");
    }
    const result = await callAction(() => setPurchaseOrderLine(prev, formData), formData);
    if (result.ok && line) {
      toast({ title: `${line.product.name} updated`, tone: "success" });
      onClose();
    } else if (result.ok && picked) {
      const text = `${formData.get("quantityOrdered")} × ${picked.product.name}`;
      setAdded((lines) => [...lines, { productId: picked.id, text }]);
      setId(newId());
      setPicked(null);
      setQuantity("1");
      setUnitCost("");
      costTouched.current = false;
      // Before the quantity goes, so that a phone keeps its keyboard up.
      document.getElementById(searchId)?.focus();
    }
    return result;
  }, null);
  const formRef = useFocusFirstInvalid(state);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  const values = state && !state.ok ? state.values : undefined;

  const costOf = async (productId: string) => {
    const seq = ++defaultsSeq.current;
    const result = await callAction(() =>
      purchaseCostDefaults({ supplierId: order.supplierId, productIds: [productId] }),
    );
    if (seq !== defaultsSeq.current) return;
    const found = result.ok ? result.data.find((d) => d.productId === productId) : undefined;
    if (found && !costTouched.current) setUnitCost(found.unitCost);
    setCostHint(costSourceHint(found?.source));
    return found?.unitCost;
  };

  const choose = (option: PurchaseProductOption | null) => {
    setPicked(option);
    setCostHint(null);
    // Not the cost of the product chosen before.
    if (!costTouched.current) setUnitCost("");
    if (option) prefill.current = costOf(option.id);
  };

  const qty = /^\d+$/.test(quantity.trim()) ? Number(quantity) : null;
  const cost = unitCost.trim() ? parseMoney(unitCost, { currency: order.currency }) : null;
  const preview =
    qty !== null && qty >= 1 && cost !== null
      ? formatMoney(lineTotal(qty, cost, order.currency), order.currency)
      : null;

  return (
    <Sheet
      open
      onOpenChange={(next) => (next ? null : onClose())}
      dismissible={!pending}
      title={line ? "Change line" : "Add line"}
      description={
        line || last
          ? undefined
          : "One line per product. Unique items are registered one by one in Stock instead."
      }
      footer={
        removing ? undefined : (
          <>
            <Button variant="outline" onClick={onClose} disabled={pending}>
              {last && !product ? "Done" : "Cancel"}
            </Button>
            <Button
              type="submit"
              form={formId}
              pending={pending}
              pendingLabel="Saving…"
              disabled={!product}
            >
              {line ? "Save line" : "Add line"}
            </Button>
          </>
        )
      }
    >
      <div role="status">
        {last ? (
          <p className="mb-5 rounded-xl bg-done-soft p-3 text-sm break-words text-done-deep">
            Added {last.text}. {productIds.length} {productIds.length === 1 ? "line" : "lines"} on
            this order.
          </p>
        ) : null}
      </div>
      <form
        id={formId}
        ref={formRef}
        action={formAction}
        className="flex flex-col gap-5"
        noValidate
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="purchaseOrderId" value={order.id} />
        <input type="hidden" name="productId" value={product?.id ?? ""} />
        {state && !state.ok ? (
          <p role="alert" className="text-sm font-medium text-danger-deep">
            {state.error}
          </p>
        ) : null}
        {line ? (
          <div className="flex flex-col gap-1">
            <span className="font-display text-xs font-bold tracking-wide uppercase">Product</span>
            <p className="font-medium">{line.product.name}</p>
            <p className="flex flex-wrap items-center gap-2 text-sm text-dust-500">
              <ShortId value={line.product.shortId} />
              {line.product.sku ? <span>{line.product.sku}</span> : null}
            </p>
          </div>
        ) : (
          <Field label="Product" id={searchId} error={errors?.productId?.[0]} required>
            <PurchaseProductPicker
              value={picked}
              onSelect={choose}
              required
              disabledIds={productIds}
            />
          </Field>
        )}
        {product ? (
          <>
            <Field
              key={product.id}
              label="Quantity"
              hint={quantityHint(line)}
              error={errors?.quantityOrdered?.[0]}
              required
            >
              <NumberInput
                kind="quantity"
                name="quantityOrdered"
                autoFocus={!line}
                stepper
                minValue={minQty}
                maxValue={MAX_PURCHASE_QUANTITY}
                value={quantity}
                onValueChange={setQuantity}
              />
            </Field>
            <Field
              label="Unit cost"
              hint={
                costHint ??
                (line ? "What the supplier charges for one. 0 is fine for free goods." : undefined)
              }
              error={errors?.unitCost?.[0]}
              required
            >
              <NumberInput
                kind="money"
                name="unitCost"
                maxValue={Number(MAX_PURCHASE_UNIT_COST)}
                value={unitCost}
                onValueChange={(v) => {
                  costTouched.current = true;
                  setUnitCost(v);
                }}
              />
            </Field>
            <p className="flex items-baseline justify-between rounded-xl bg-sunken px-4 py-3 tabular-nums">
              <span className="text-sm text-dust-700">Line total</span>
              <output className="text-lg font-bold">{preview ?? "—"}</output>
            </p>
            <Field
              label="Expected date"
              hint="Only if this line arrives on another day than the order."
              error={errors?.expectedAt?.[0]}
            >
              <Input
                type="date"
                name="expectedAt"
                defaultValue={values?.expectedAt ?? line?.expectedAt ?? ""}
              />
            </Field>
            <Field label="Notes" error={errors?.notes?.[0]}>
              <Textarea
                name="notes"
                rows={2}
                maxLength={500}
                defaultValue={values?.notes ?? line?.notes ?? ""}
              />
            </Field>
            {!draft ? (
              <Field
                label="Reason for the change"
                hint="Optional. Kept in the order's history, e.g. “Supplier minimum is 24”."
                error={errors?.reason?.[0]}
              >
                <Textarea
                  name="reason"
                  rows={2}
                  maxLength={500}
                  defaultValue={values?.reason ?? ""}
                />
              </Field>
            ) : null}
          </>
        ) : null}
      </form>
      {line ? (
        <RemoveLine line={line} draft={draft} onRemoved={onClose} onConfirming={setRemoving} />
      ) : null}
    </Sheet>
  );
}

/**
 * Remove a line: two steps. On a draft the confirmation needs no reason
 * (its button disabled for 400 ms); once submitted a reason is required
 * (ReasonConfirm). Never once part of the line has arrived (D65): lower its
 * quantity instead.
 */
function RemoveLine({
  line,
  draft,
  onRemoved,
  onConfirming,
}: {
  line: EditableLine;
  draft: boolean;
  onRemoved: () => void;
  onConfirming: (confirming: boolean) => void;
}) {
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const armed = useArmed(confirming);
  const startRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    onConfirming(confirming);
    const cancelled = wasConfirming.current && !confirming;
    wasConfirming.current = confirming;
    if (confirming) keepRef.current?.focus();
    else if (cancelled) startRef.current?.focus();
  }, [confirming, onConfirming]);

  if (line.hasReceipts || line.hasJobParts) {
    const waitingJobs = (line.waitingJobs ?? []).map((j) => j.jobNumber);
    return (
      <div className="mt-6 flex flex-col gap-2 border-t border-hairline pt-4">
        <Button variant="outline" disabled aria-describedby={`${line.id}-why`}>
          Remove line
        </Button>
        <p id={`${line.id}-why`} className="text-sm text-dust-700">
          {line.hasReceipts
            ? "Part of this line has been received, so it stays. Lower its quantity to what arrived instead."
            : waitingJobs.length > 0
              ? `${jobList(waitingJobs)} ${waitingJobs.length === 1 ? "is" : "are"} waiting for parts on this line, so it stays and can't go below ${line.waitingQuantity ?? 0}. Receive the parts, or cancel them on ${waitingJobs.length === 1 ? "that job" : "those jobs"} first.`
              : "Customer jobs ordered parts on this line, so it stays. Lower its quantity instead."}
        </p>
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="mt-6 border-t border-hairline pt-4">
        <ReasonConfirm
          startLabel="Remove line…"
          question="Why is this line being removed?"
          confirmLabel="Remove line"
          pendingLabel="Removing…"
          dismissLabel="Keep line"
          failureTitle="Line not removed"
          successTitle={`${line.product.name} removed from the order`}
          onConfirmingChange={onConfirming}
          onConfirm={(reason) => removePurchaseOrderLine({ lineId: line.id, reason })}
          onDone={onRemoved}
        >
          The order was already sent to the supplier: tell them too.
        </ReasonConfirm>
      </div>
    );
  }

  const remove = () => {
    start(async () => {
      const result = await callAction(() => removePurchaseOrderLine({ lineId: line.id }));
      if (!result.ok) {
        toast({ title: "Line not removed", description: result.error, tone: "error" });
        return;
      }
      wasConfirming.current = false;
      setConfirming(false);
      toast({ title: `${line.product.name} removed from the order`, tone: "success" });
      onRemoved();
    });
  };

  return (
    <div className="mt-6 border-t border-hairline pt-4">
      {confirming ? (
        <div key="confirm" className="flex flex-col gap-3 rounded-xl bg-danger-soft p-4">
          <p className="text-sm font-medium text-danger-deep">
            Remove {line.product.name} from this draft?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              key="keep"
              ref={keepRef}
              variant="outline"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Keep line
            </Button>
            <Button
              key="remove"
              variant="danger"
              disabled={!armed}
              pending={pending}
              pendingLabel="Removing…"
              onClick={remove}
            >
              Remove line
            </Button>
          </div>
        </div>
      ) : (
        <div key="start">
          <Button ref={startRef} variant="outline" onClick={() => setConfirming(true)}>
            Remove line…
          </Button>
        </div>
      )}
    </div>
  );
}

/** "Add line" on an open order (manage_purchasing). */
export function AddPurchaseOrderLineButton({ order }: { order: LineSheetOrder }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        icon={<PlusIcon className="size-4" />}
        onClick={() => setOpen(true)}
      >
        Add line
      </Button>
      {open ? <PurchaseOrderLineSheet order={order} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
