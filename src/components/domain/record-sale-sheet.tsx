"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";

import { countInAction, recordSaleAction, searchSaleableAction } from "@/app/(staff)/sales/actions";
import { Badge } from "@/components/ui/badge";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { CloseIcon, PlusIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { SearchPicker, type PickerOption } from "@/components/ui/search-picker";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import { putKeyboardAway } from "@/components/ui/use-keyboard-inset";
import type { ActionResult } from "@/lib/actions";
import { cn } from "@/lib/cn";
import { onConnectionBack } from "@/lib/connection";
import { fromShopLocal, toShopLocal } from "@/lib/dates";
import type { SaleableRow, SaleLineInput } from "@/lib/domain/sales";
import { formatMoney, lineTotal, parseMoney, sumMoney } from "@/lib/money";
import { SALE_QUANTITY_MESSAGE, priceWarnings, previewSale, saleQuantity } from "@/lib/sales";
import { newId } from "@/lib/uuid";
import { callAction, searchWith, UNREACHABLE } from "@/lib/call-action";

import { CustomerPicker } from "./customer-picker";
import { ShortId } from "./short-id";
import { StockBadge } from "./stock-badge";
import { CostDetails } from "./cost-details";

/**
 * What a "Sell" entry point starts the sheet with: the sheet searches
 * `q` (a U-, P- or C- number) and adds the first row that matches.
 */
export type SalePreset = {
  q: string;
  unitId?: string;
  productId?: string;
  locationId?: string;
  consignmentItemId?: string;
};

type SalePick = PickerOption & { row: SaleableRow };

type Line = {
  row: SaleableRow;
  /** What staff typed; prefilled with the database selling price. */
  price: string;
  quantity: string;
  /** Being counted in up to `quantity`, or, with an error, why it was not. */
  counting?: { requestId: string; quantity: number; error?: string };
};

/** "U-000123", or the product's P- number. */
const shortIdOf = (row: SaleableRow) => row.unitShortId ?? row.productShortId;

/**
 * Consigned stock counted by quantity: what BICII holds too little of is
 * received from the consignor when the sale is recorded (D267).
 */
const receivesOnSale = (row: SaleableRow) =>
  row.kind === "product" && row.ownership === "consignment";

/** A consigned product with no consignment stock recorded anywhere. */
const noneRecorded = (row: SaleableRow) => receivesOnSale(row) && !row.consignment;

/**
 * "3 in stock at Shop floor", or "At Shop floor" for a unit (or nothing
 * recorded). A count that job parts took below zero (D23) reads as 0.
 */
const stockText = (row: SaleableRow) =>
  row.kind === "unit" || noneRecorded(row)
    ? `At ${row.locationName}`
    : `${Math.max(row.onHand, 0)} in stock at ${row.locationName}`;

const consignedText = (row: SaleableRow) =>
  row.consignment
    ? `Consigned · ${row.consignment.consignorName || "a consignor"}`
    : noneRecorded(row)
      ? "Consigned · none recorded: received when sold"
      : null;

/**
 * The most a line can come to: what the row holds, or any quantity when the
 * rest is received on sale or this person may count it in.
 */
const maxQuantity = (row: SaleableRow) =>
  receivesOnSale(row) || row.mayCountIn ? 999 : row.onHand;

/** Shop stock never goes below zero on a sale: more than is recorded has to be counted in first. */
const tooMany = (row: SaleableRow, qty: number | null) =>
  row.kind === "product" && !receivesOnSale(row) && qty !== null && qty > row.onHand;

const matches = (row: SaleableRow, p: SalePreset) =>
  (p.unitId === undefined || row.unitId === p.unitId) &&
  (p.productId === undefined || row.productId === p.productId) &&
  (p.locationId === undefined || row.locationId === p.locationId) &&
  (p.consignmentItemId === undefined || row.consignment?.itemId === p.consignmentItemId);

/** The price field's text for a row: its selling price, or empty when none is set. */
const prefill = (row: SaleableRow) => (row.unitPrice !== null ? row.unitPrice : "");

/**
 * "New sale" / "Sell": opens RecordSaleSheet, optionally preset with one
 * item (the consignment item page, the unit page, the product page).
 */
export function RecordSaleButton({
  viewCosts,
  preset,
  label = "New sale",
  variant = "solid",
  size = "header",
}: {
  viewCosts: boolean;
  preset?: SalePreset;
  label?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={variant}
        size={size}
        icon={preset ? undefined : <PlusIcon className="size-4" />}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open ? (
        <RecordSaleSheet viewCosts={viewCosts} preset={preset} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/**
 * The searchable picker over saleable_stock (any staff): U-, P- and C-
 * numbers, SKU, serial and name. Each result shows its short ID, where it
 * is and how many, its price and, for consigned stock, its consignor (a
 * consigned quantity row is one consignment, D45). Choosing a result hands
 * it to `onPick` and empties the field for the next item.
 *
 * When nothing is in stock, what matches at a count of zero is named: the
 * item may well be in staff's hand. One of them can be counted in and sold
 * from here (`onCountIn`, adjust_stock holders): the list's last row, so
 * that an early Enter never changes stock. Of several, choosing one adds it
 * to the sale, where its line says the same and has the button.
 */
export function SaleablePicker({
  onPick,
  onCountIn,
  onRate,
  taken,
}: {
  onPick: (row: SaleableRow) => void;
  onCountIn: (row: SaleableRow) => void;
  /** The Cult Commons rate the search returned (view_costs only). */
  onRate?: (rate: string | null) => void;
  /** Rows already on the sale (a unit can be on it once). */
  taken: ReadonlySet<string>;
}) {
  /** The only match, when nothing of it is recorded. */
  const [uncounted, setUncounted] = useState<SaleableRow | null>(null);
  const search = async (q: string): Promise<SalePick[]> => {
    setUncounted(null);
    const { rows, atZero, rate } = await searchWith(() => searchSaleableAction({ q }));
    onRate?.(rate);
    setUncounted(atZero.length === 1 ? atZero[0] : null);
    return (atZero.length > 1 ? atZero : rows).map((row) => ({
      id: row.key,
      label: row.title,
      description: [shortIdOf(row), stockText(row), consignedText(row)].filter(Boolean).join(" · "),
      meta: row.unitPrice !== null ? formatMoney(row.unitPrice) : "No price",
      disabled: row.kind === "unit" ? taken.has(row.key) : tooMany(row, 1) && !row.mayCountIn,
      row,
    }));
  };
  return (
    <SearchPicker<SalePick>
      search={search}
      value={null}
      onSelect={(option) => {
        if (option) onPick(option.row);
      }}
      placeholder="Name, SKU, U-, P- or C- number"
      emptyMessage={
        uncounted ? (
          <>
            <span className="font-medium break-words text-ink">{uncounted.title}</span>: none
            recorded at {uncounted.locationName}.
          </>
        ) : (
          "Nothing in stock matches. Sold, archived, inactive and customer-owned items are not offered."
        )
      }
      action={
        uncounted?.mayCountIn && !taken.has(uncounted.key)
          ? {
              label: () => (
                <>
                  Count it in <span className="sr-only">{uncounted.title}</span>
                </>
              ),
              onSelect: () => {
                putKeyboardAway(document.activeElement);
                onCountIn(uncounted);
              },
            }
          : undefined
      }
      renderOption={(o) => (
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center justify-between gap-2">
            <span className="font-medium break-words">{o.label}</span>
            <span className="shrink-0 text-sm tabular-nums">{o.meta}</span>
          </span>
          <span className="flex flex-wrap items-center gap-2 text-sm text-dust-500">
            <ShortId value={shortIdOf(o.row)} />
            {noneRecorded(o.row) ? (
              <span>{stockText(o.row)}</span>
            ) : (
              <StockBadge onHand={o.row.onHand} label={stockText(o.row)} />
            )}
            {consignedText(o.row) ? <Badge tone="info">{consignedText(o.row)}</Badge> : null}
            {o.disabled && o.row.kind === "unit" ? <span>Already on the sale</span> : null}
          </span>
        </span>
      )}
    />
  );
}

/**
 * Record an in-store sale (SPEC §13, §22; D1, D14, D24, D45, D48, D53;
 * record_retail_sale). Lines from SaleablePicker: each with its title and
 * short ID, where it is and how many ("3 in stock"), "Consigned ·
 * <consignor>" for consigned stock, a price prefilled with the database
 * selling price (any staff may change it, D53: "Below the asking price"
 * for everyone and, for view_costs holders, "Below cost: this sale loses
 * money"; it never blocks), a quantity capped at what the row holds, and
 * remove. Consigned stock may go past that: the rest is received from the
 * consignor when the sale is recorded (D267), and the line says so. Shop
 * stock may for adjust_stock holders: "Count it in" ("Count in 3 more") on
 * the line brings the count up to the quantity, and only then can the sale
 * be recorded. The
 * search for the next item stays under them. Optional customer; "Sold
 * earlier?" sets when it was sold (NULL, so now, while closed). The footer
 * shows the running total. View_costs holders can open a preview of cost,
 * yield and Cult Commons, in total and per line (CostDetails, closed: the
 * customer is looking on; display only: the database snapshots the real
 * figures). The commit names the total. The sale id is made when the sheet
 * opens and every value is held in state, so a retry records once; on an
 * error the lines stay, and a unit sold meanwhile is marked.
 */
function RecordSaleSheet({
  viewCosts,
  preset,
  onClose,
}: {
  viewCosts: boolean;
  preset?: SalePreset;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const formId = useId();
  const [saleId] = useState(newId);
  const [now] = useState(() => new Date());
  const [lines, setLines] = useState<Line[]>([]);
  const [rate, setRate] = useState<string | null>(null);
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const [earlier, setEarlier] = useState(false);
  const [soldAt, setSoldAt] = useState("");
  const [notes, setNotes] = useState("");
  /** Looking for the item "Sell" was pressed on; `failed`: why that did not work. */
  const [presetState, setPresetState] = useState<
    "idle" | "loading" | "missing" | { failed: string }
  >(preset ? "loading" : "idle");
  const [presetTry, setPresetTry] = useState(0);
  const [state, setState] = useState<ActionResult<{ saleId: string; saleNumber: string }> | null>(
    null,
  );
  const [pending, start] = useTransition();
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  // A refusal shows where it applies: the first marked field gets focus,
  // else the alert scrolls into view (the sheet may be scrolled down to
  // the footer button on a phone).
  const formRef = useFocusFirstInvalid(state);
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!state || state.ok) return;
    if (formRef.current?.querySelector('[aria-invalid="true"]')) return;
    alertRef.current?.scrollIntoView({ block: "nearest" });
    alertRef.current?.focus();
  }, [state, formRef]);

  // A "Sell" entry point: find its item when the sheet opens, and again
  // after that failed. Only an answer without the item means it is gone.
  useEffect(() => {
    if (!preset) return;
    let live = true;
    const lookUp = async () => {
      const result = await callAction(
        () => searchSaleableAction({ q: preset.q }),
        undefined,
        "No connection, so the item wasn't looked up.",
      );
      if (!live) return;
      if (!result.ok) return setPresetState({ failed: result.error });
      setRate(result.data.rate);
      // The last one was sold a moment ago: who may count one in still can.
      const row = [...result.data.rows, ...result.data.atZero.filter((r) => r.mayCountIn)].find(
        (r) => matches(r, preset),
      );
      setPresetState(row ? "idle" : "missing");
      if (!row) return;
      // Something else may have been added meanwhile.
      setLines((all) =>
        all.some((l) => l.row.key === row.key)
          ? all
          : [{ row, price: prefill(row), quantity: "1" }, ...all],
      );
    };
    void lookUp();
    return () => {
      live = false;
    };
    // The preset is fixed for the sheet's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetTry]);
  const presetFailed = typeof presetState === "object" ? presetState.failed : null;
  const findAgain = useCallback(() => {
    setPresetState("loading");
    setPresetTry((n) => n + 1);
  }, []);
  useEffect(() => {
    if (presetFailed !== null) return onConnectionBack(findAgain);
  }, [presetFailed, findAgain]);

  const taken = new Set(lines.map((l) => l.row.key));
  const add = (row: SaleableRow) => {
    setState(null);
    setLines((all) => {
      const existing = all.find((l) => l.row.key === row.key);
      if (existing) {
        // The same stock twice: one line with one more (never past what it
        // holds, as this search found it).
        if (row.kind === "unit") return all;
        return all.map((l) =>
          l.row.key === row.key
            ? {
                ...l,
                row,
                quantity: String(Math.min((saleQuantity(l.quantity) ?? 0) + 1, maxQuantity(row))),
              }
            : l,
        );
      }
      return [...all, { row, price: prefill(row), quantity: "1" }];
    });
  };
  const update = (key: string, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.row.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLines((all) => all.filter((l) => l.row.key !== key));

  /** Counts in what the record misses of `quantity`, so that the line can be sold. */
  const countIn = async (row: SaleableRow, quantity: number) => {
    const asked = lines.find((l) => l.row.key === row.key)?.counting;
    const requestId = asked?.quantity === quantity ? asked.requestId : newId();
    update(row.key, { counting: { requestId, quantity } });
    const result = await callAction(() =>
      countInAction({
        requestId,
        productId: row.productId,
        locationId: row.locationId,
        quantity,
      }),
    );
    if (result.ok) {
      const counted = { ...row, onHand: result.data.onHand };
      update(row.key, { row: counted, counting: undefined });
      setState(null);
      toast({ title: `${row.title}: ${stockText(counted)}`, tone: "success" });
      return;
    }
    // Only a lost answer is asked for again under the same id.
    const next = result.error === UNREACHABLE ? requestId : newId();
    update(row.key, { counting: { requestId: next, quantity, error: result.error } });
  };

  const qtyOf = (l: Line) => {
    if (l.row.kind === "unit") return 1;
    return saleQuantity(l.quantity);
  };
  const priceOf = (l: Line) => (l.price.trim() === "" ? null : parseMoney(l.price));
  const priced = lines.map((l) => ({ line: l, qty: qtyOf(l), price: priceOf(l) }));
  const complete = priced.every((p) => p.qty !== null && p.price !== null);
  const overStock = priced.some((p) => tooMany(p.line.row, p.qty));
  // Someone else took some of it since the search: the refusal does not say
  // of which line, and the sheet still shows the older count.
  const takenMeanwhile = state !== null && !state.ok && state.code === "insufficient_stock";
  const total = complete ? sumMoney(priced.map((p) => lineTotal(p.qty!, p.price!))) : null;
  const recognizedAt = earlier && soldAt ? (fromShopLocal(soldAt)?.toISOString() ?? null) : null;
  const badDate = earlier && soldAt !== "" && recognizedAt === null;
  // Set at submit (the clock moves while the sheet is open): a time after
  // now is refused here with the same words, before the server does.
  const [futureDate, setFutureDate] = useState(false);
  const dateError =
    badDate || futureDate
      ? "Enter a date and time that is not in the future."
      : errors?.recognizedAt?.[0];
  // Refusals the sheet has no field for (the lines as a whole), under the alert.
  const otherErrors = Object.entries(errors ?? {})
    .filter(([k]) => !["recognizedAt", "customerId", "notes"].includes(k) && !k.startsWith("line:"))
    .flatMap(([, v]) => v);

  const preview =
    viewCosts &&
    rate !== null &&
    lines.length > 0 &&
    complete &&
    lines.every((l) => l.row.cost != null)
      ? previewSale(
          priced.map((p) => ({
            quantity: p.qty!,
            unitSalePrice: p.price!,
            unitDirectCost: p.line.row.cost!,
            rate,
          })),
        )
      : null;

  const submit = (submittedAt: number) => {
    if (!complete || lines.length === 0 || overStock || badDate) return;
    if (recognizedAt !== null && Date.parse(recognizedAt) > submittedAt) {
      setFutureDate(true);
      return;
    }
    const input: {
      saleId: string;
      lines: SaleLineInput[];
      customerId: string | null;
      recognizedAt: string | null;
      notes: string | null;
    } = {
      saleId,
      lines: priced.map(({ line, qty, price }) =>
        line.row.kind === "unit"
          ? {
              kind: "unit" as const,
              key: line.row.key,
              unitId: line.row.unitId!,
              unitSalePrice: price!.toFixed(2),
            }
          : {
              kind: "product" as const,
              key: line.row.key,
              productId: line.row.productId,
              locationId: line.row.locationId,
              quantity: qty!,
              consignmentItemId: line.row.consignment?.itemId ?? null,
              unitSalePrice: price!.toFixed(2),
            },
      ),
      customerId: customer?.id ?? null,
      recognizedAt,
      notes: notes.trim() || null,
    };
    start(async () => {
      const result = await callAction(() => recordSaleAction(input));
      setState(result);
      if (result.ok) {
        toast({ title: `${result.data.saleNumber} recorded`, tone: "success" });
        router.push(`/sales/${result.data.saleId}`);
        onClose();
      }
    });
  };

  const commitLabel = total ? `Record sale · ${formatMoney(total)}` : "Record sale";

  return (
    <Sheet
      open
      onOpenChange={(next) => (next ? null : onClose())}
      dismissible={!pending}
      title="New sale"
      description={
        <span className="max-sm:sr-only">
          An in-store sale. The stock goes down when you record it.
        </span>
      }
      // "Sell" has its item already: nothing to type, so no field (and no
      // phone's keyboard) is opened over it.
      initialFocus={preset ? formRef : undefined}
      footer={
        <div className="flex w-full flex-col gap-3">
          <p className="flex items-baseline justify-between tabular-nums">
            <span className="text-sm text-dust-700">Total</span>
            <output aria-label="Sale total" className="text-lg font-bold">
              {total ? formatMoney(total) : "—"}
            </output>
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              pending={pending}
              pendingLabel="Recording…"
              disabled={lines.length === 0 || !complete || overStock || badDate}
            >
              {commitLabel}
            </Button>
          </div>
        </div>
      }
    >
      <form
        ref={formRef}
        id={formId}
        tabIndex={-1}
        className="flex flex-col gap-5 outline-none"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          // The event's own clock (epoch ms), read when the form is submitted.
          submit(performance.timeOrigin + e.timeStamp);
        }}
      >
        {state && !state.ok ? (
          <div className="flex flex-col gap-1">
            <p
              ref={alertRef}
              tabIndex={-1}
              role="alert"
              className="text-sm font-medium text-danger-deep outline-none"
            >
              {state.error}
            </p>
            {otherErrors.map((e) => (
              <p key={e} className="text-sm text-danger-deep">
                {e}
              </p>
            ))}
          </div>
        ) : null}
        {presetState === "loading" ? (
          <p role="status" className="text-sm text-dust-700">
            Finding the item…
          </p>
        ) : presetState === "missing" ? (
          <p role="status" className="rounded-xl bg-waiting-soft p-3 text-sm text-waiting-deep">
            That item is no longer available to sell. Search for another below.
          </p>
        ) : presetFailed !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-waiting-soft px-3 py-2">
            <p role="status" className="py-1 text-sm text-waiting-deep">
              {presetFailed}
            </p>
            <Button variant="outline" size="sm" onClick={findAgain}>
              Try again
            </Button>
          </div>
        ) : null}

        {lines.length > 0 ? (
          <ul aria-label="Items on this sale" className="flex flex-col gap-3">
            {priced.map(({ line, qty, price }) => {
              const row = line.row;
              const stale = errors?.[`line:${row.key}`]?.[0];
              const warnings =
                price !== null
                  ? priceWarnings({
                      price,
                      referencePrice: row.unitPrice,
                      cost: viewCosts ? (row.cost ?? null) : undefined,
                    })
                  : [];
              const lineTotalText =
                qty !== null && price !== null ? formatMoney(lineTotal(qty, price)) : "—";
              // The price is filled in: its own is only of interest once it differs.
              const priceNote =
                row.unitPrice === null
                  ? "No selling price set: enter what to charge."
                  : price?.eq(row.unitPrice)
                    ? null
                    : `Selling price ${formatMoney(row.unitPrice)}`;
              const priceNoteId = `${formId}-${row.key}-price`;
              const over = tooMany(row, qty);
              const counting = line.counting !== undefined && !line.counting.error;
              const here = Math.max(row.onHand, 0);
              // How many, so that a mistyped quantity is noticed here.
              const missing = (qty ?? 0) - here;
              const countLabel =
                missing > 1 ? `Count in ${missing}${row.onHand > 0 ? " more" : ""}` : "Count it in";
              const receiveNote =
                receivesOnSale(row) && qty !== null && qty > here
                  ? `${qty - here} not recorded at ${row.locationName}: it is received from the consignor when you record the sale, and a manager checks it later.`
                  : null;
              return (
                <li
                  key={row.key}
                  aria-label={row.title}
                  className={
                    stale
                      ? "flex flex-col gap-3 rounded-xl border-2 border-danger bg-danger-soft p-3"
                      : "flex flex-col gap-3 rounded-xl bg-sunken p-3"
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="font-medium break-words">{row.title}</span>
                      <span className="flex flex-wrap items-center gap-2 text-sm text-dust-700">
                        {/* Its chip has the card's colour: set the number under the name. */}
                        <ShortId value={shortIdOf(row)} className="-ml-2" />
                        <span>{stockText(row)}</span>
                        {consignedText(row) ? (
                          <Badge tone="info">{consignedText(row)}</Badge>
                        ) : null}
                      </span>
                    </div>
                    <IconButton
                      aria-label={`Remove ${row.title}`}
                      icon={<CloseIcon />}
                      onClick={() => remove(row.key)}
                      disabled={pending}
                    />
                  </div>
                  {stale ? <p className="text-sm font-medium text-danger-deep">{stale}</p> : null}
                  <div
                    className={cn(
                      "grid gap-3 sm:grid-cols-2",
                      // Side by side on a phone too, but for the narrowest.
                      row.kind === "product" && "min-[375px]:grid-cols-[minmax(0,1fr)_10.5rem]",
                    )}
                  >
                    <Field
                      label={row.kind === "unit" ? "Price" : "Price each"}
                      required
                      error={
                        line.price.trim() !== "" && price === null
                          ? "Enter an amount of 0 or more, like 12.50."
                          : undefined
                      }
                    >
                      <NumberInput
                        kind="money"
                        aria-describedby={priceNote ? priceNoteId : undefined}
                        value={line.price}
                        onValueChange={(v) => update(row.key, { price: v })}
                      />
                    </Field>
                    {row.kind === "product" ? (
                      <Field
                        label="Quantity"
                        required
                        error={
                          line.quantity.trim() !== "" && qty === null
                            ? SALE_QUANTITY_MESSAGE
                            : over && !counting
                              ? row.onHand > 0
                                ? `Only ${row.onHand} at ${row.locationName}.`
                                : `None recorded at ${row.locationName}.`
                              : undefined
                        }
                      >
                        <NumberInput
                          kind="quantity"
                          stepper
                          minValue={1}
                          maxValue={maxQuantity(row)}
                          value={line.quantity}
                          onValueChange={(v) => update(row.key, { quantity: v })}
                        />
                      </Field>
                    ) : null}
                  </div>
                  {row.mayCountIn &&
                  qty !== null &&
                  qty <= maxQuantity(row) &&
                  (over || takenMeanwhile) ? (
                    <div className="flex flex-col items-end gap-2">
                      {line.counting?.error ? (
                        <p role="alert" className="w-full text-sm font-medium text-danger-deep">
                          {line.counting.error}
                        </p>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`${countLabel} ${row.title}`}
                        // Behind a sale being recorded it would count in what was just sold.
                        disabled={pending}
                        pending={counting}
                        pendingLabel="Counting in…"
                        onClick={() => void countIn(row, qty)}
                      >
                        {countLabel}
                      </Button>
                    </div>
                  ) : null}
                  {priceNote ? (
                    <p id={priceNoteId} className="text-sm text-dust-700 tabular-nums">
                      {priceNote}
                    </p>
                  ) : null}
                  {receiveNote ? (
                    <p role="status" className="rounded-xl bg-info-soft p-3 text-sm text-info-deep">
                      {receiveNote}
                    </p>
                  ) : null}
                  {warnings.length > 0 ? (
                    <div role="status" className="flex flex-col gap-1">
                      {warnings.map((w) => (
                        <p
                          key={w}
                          className="rounded-lg bg-waiting-soft px-3 py-2 text-sm font-medium text-waiting-deep"
                        >
                          {w}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {row.kind === "product" ? (
                    <p className="flex items-baseline justify-between text-sm tabular-nums">
                      <span className="text-dust-700">Line total</span>
                      <span className="font-semibold">{lineTotalText}</span>
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {presetState === "loading" ? null : (
          <Field label={lines.length > 0 ? "Add another item" : "Add item"}>
            <SaleablePicker
              onPick={add}
              onCountIn={(row) => {
                add(row);
                void countIn(row, 1);
              }}
              onRate={setRate}
              taken={taken}
            />
          </Field>
        )}

        {preview ? (
          <CostDetails>
            <section aria-label="Preview" className="flex flex-col gap-2 text-sm tabular-nums">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                <dt className="text-dust-700">Cost</dt>
                <dd className="text-right">{formatMoney(preview.total.cost)}</dd>
                <dt className="text-dust-700">Yield</dt>
                <dd className="text-right">{formatMoney(preview.total.yield)}</dd>
                <dt className="text-dust-700">Cult Commons</dt>
                <dd className="text-right">{formatMoney(preview.total.ccShare)}</dd>
              </dl>
              {lines.length > 1 ? (
                <ul aria-label="Cost and yield per item" className="flex flex-col gap-1">
                  {preview.lines.map((l, i) => (
                    <li key={lines[i].row.key} className="border-t border-hairline pt-1">
                      <span className="font-medium">{lines[i].row.title}</span>
                      <span className="block text-dust-700">
                        Cost {formatMoney(l.cost)} · yield {formatMoney(l.yield)} · Cult Commons{" "}
                        {formatMoney(l.ccShare)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </CostDetails>
        ) : null}

        <Field
          label="Customer"
          hint="Optional. Leave empty for a walk-in."
          error={errors?.customerId?.[0]}
        >
          <CustomerPicker value={customer} onSelect={setCustomer} allowCreate />
        </Field>

        {earlier ? (
          <Field
            label="Sold at"
            hint="Shop time. Leave empty to record it as now."
            error={dateError}
          >
            <Input
              type="datetime-local"
              max={toShopLocal(now)}
              value={soldAt}
              onChange={(e) => {
                setSoldAt(e.target.value);
                setFutureDate(false);
              }}
            />
          </Field>
        ) : (
          <div>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-4 underline underline-offset-4"
              onClick={() => setEarlier(true)}
            >
              Sold earlier?
            </Button>
          </div>
        )}

        <Field label="Notes" hint="Optional. Kept with the sale." error={errors?.notes?.[0]}>
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Sheet>
  );
}
