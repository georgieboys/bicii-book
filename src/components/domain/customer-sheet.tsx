"use client";

import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type RefObject,
} from "react";

import { createCustomer, searchCustomers, updateCustomer } from "@/app/(staff)/customers/actions";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useArmed } from "@/components/ui/use-armed";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";
import type { ActionResult } from "@/lib/actions";
import { contactKey, customerFromSearch, customerLabel } from "@/lib/people";
import { isStaleRefusal, STALE_TOAST } from "@/lib/stale-edit-toast";
import { newId } from "@/lib/uuid";
import { callAction } from "@/lib/call-action";

/** The fields a customer form edits (CustomerDetail has them all). */
export type CustomerFields = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  internalNotes: string | null;
  /** The row's updated_at when the sheet opened; the save is refused if it moved (audit A-11). */
  updatedAt: string;
};

type State = ActionResult<unknown> | null;

/** A customer as the sheet hands them on. */
type Chosen = { id: string; label: string };

/**
 * New or edit customer, in a sheet. A new customer's form carries its own
 * id (idempotency key, made when the sheet opens), so a repeated submit
 * cannot create the same person twice; saving opens their page. Failed
 * submissions keep what was typed (DESIGN.md "Forms"). Mounted only while
 * open, so every opening starts clean. With `onCreated` (intake), a new
 * customer is handed back and the sheet closes instead of opening their page.
 * `typed` is what staff had searched for: it starts the form. Somebody on
 * file with the same phone number or email can be taken instead (OnFile).
 */
export function CustomerSheet({
  open,
  onOpenChange,
  customer,
  typed,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this customer; omit for a new one. */
  customer?: CustomerFields;
  /** New customer: the search that did not find them (a name, phone or email). */
  typed?: string;
  /** New customer: receive them, or the one on file taken instead, rather than open their page. */
  onCreated?: (created: Chosen) => void;
}) {
  return open ? (
    <CustomerSheetBody
      onOpenChange={onOpenChange}
      customer={customer}
      typed={typed}
      onCreated={onCreated}
    />
  ) : null;
}

/** The name a new customer will be shown by, from the submitted form. */
function labelFromForm(formData: FormData): string {
  const get = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v : null;
  };
  return customerLabel({
    firstName: get("firstName"),
    lastName: get("lastName"),
    displayName: get("displayName"),
    email: get("email"),
    phone: get("phone"),
  });
}

/** A keyboard leaves a phone little to see: what appears under the field is brought into view. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest" });

/**
 * Who on file has the phone number or email address being typed, to be taken
 * with one tap. Words only: families share a number, so Create customer stays
 * as it is. Nor may the search get in its way (a tab's Server Actions run one
 * after another): it starts after a pause in typing, not on leaving the field,
 * which is often for that very button, one at a time, and never once the form
 * is sent. An answer that comes later than that is dropped.
 */
function OnFile({
  typed,
  sent,
  lastSearchRef,
  onUse,
}: {
  typed: string;
  /** The form is being saved, or was, or somebody's page is opening. */
  sent: boolean;
  /** The latest search, of either field: the next one waits for it. */
  lastSearchRef: RefObject<Promise<unknown>>;
  onUse: (customer: Chosen) => void;
}) {
  const key = contactKey(typed);
  const [found, setFound] = useState<{ key: string; customers: Chosen[] } | null>(null);
  const searched = found !== null && found.key === key;
  const known = searched ? found.customers : [];
  // They appear where the next field was: a tap meant for that one takes nobody.
  const armed = useArmed(known.length > 0);

  useEffect(() => {
    if (key === null || searched || sent) return;
    let live = true;
    const timer = setTimeout(async () => {
      const search = lastSearchRef.current.then(() =>
        live ? callAction(() => searchCustomers({ q: key })) : null,
      );
      lastSearchRef.current = search;
      const result = await search;
      if (!live || !result?.ok) return;
      const same = result.data.filter((c) =>
        c.description?.split(" · ").some((detail) => contactKey(detail) === key),
      );
      // The first few: the shop's own number may stand for many.
      setFound({ key, customers: same.slice(0, 3) });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, searched, sent, lastSearchRef]);

  return known.map(({ id, label }) => (
    <div
      key={id}
      ref={intoView}
      className="-mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
    >
      <p role="status" className="min-w-0 text-sm font-medium break-words text-waiting-deep">
        {label} already has this {key?.includes("@") ? "email address" : "number"}.
      </p>
      <Button
        variant="outline"
        size="sm"
        wrap
        disabled={!armed || sent}
        onClick={() => onUse({ id, label })}
      >
        <span className="truncate">Use {label}</span>
      </Button>
    </div>
  ));
}

function CustomerSheetBody({
  onOpenChange,
  customer,
  typed = "",
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  customer?: CustomerFields;
  typed?: string;
  onCreated?: (created: Chosen) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const formId = useId();
  const [id] = useState(() => customer?.id ?? newId());
  const [start] = useState<Partial<CustomerFields>>(() => customer ?? customerFromSearch(typed));
  const [phone, setPhone] = useState(start.phone ?? "");
  const [email, setEmail] = useState(start.email ?? "");
  // With the name there already, the phone number is what comes next.
  const phoneRef = useRef<HTMLInputElement>(null);
  const [opening, startOpening] = useTransition();
  // To whoever asked for a customer, or else to the customer's page.
  const handOn = (chosen: Chosen) => {
    if (!onCreated) return startOpening(() => router.push(`/customers/${chosen.id}`));
    onCreated(chosen);
    onOpenChange(false);
  };
  const [state, formAction, pending] = useActionState<State, FormData>(async (prev, formData) => {
    const result = customer
      ? await callAction(
          () => updateCustomer(prev as ActionResult<null> | null, formData),
          formData,
        )
      : await callAction(
          () => createCustomer(prev as ActionResult<{ id: string }> | null, formData),
          formData,
        );
    if (result.ok) {
      if (customer) {
        toast({ title: "Customer saved", tone: "success" });
        onOpenChange(false);
      } else {
        toast({ title: "Customer created", tone: "success" });
        handOn({ id, label: labelFromForm(formData) });
      }
    } else if (isStaleRefusal(result)) {
      // The action refreshed the page; this sheet still shows the old values.
      toast(STALE_TOAST);
      onOpenChange(false);
    }
    return result;
  }, null);
  const formRef = useFocusFirstInvalid(state);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  const values = state && !state.ok ? state.values : undefined;
  const value = (key: keyof Omit<CustomerFields, "id" | "updatedAt">) =>
    values?.[key] ?? start[key] ?? "";
  const sent = pending || opening || state?.ok === true;
  const lastSearchRef = useRef<Promise<unknown>>(Promise.resolve());
  const onFile = (detail: string) =>
    customer ? null : (
      <OnFile typed={detail} sent={sent} lastSearchRef={lastSearchRef} onUse={handOn} />
    );

  return (
    <Sheet
      open
      onOpenChange={onOpenChange}
      dismissible={!pending}
      title={customer ? "Edit customer" : "New customer"}
      initialFocus={!customer && start.firstName ? phoneRef : undefined}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} pending={pending} pendingLabel="Saving…">
            {customer ? "Save" : "Create customer"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        ref={formRef}
        action={formAction}
        className="flex flex-col gap-5"
        noValidate
      >
        <input type="hidden" name="id" value={id} />
        {customer ? (
          <input type="hidden" name="expectedUpdatedAt" value={customer.updatedAt} />
        ) : null}
        {state && !state.ok ? (
          <p role="alert" className="text-sm font-medium text-danger-deep">
            {state.error}
          </p>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="First name" error={errors?.firstName?.[0]}>
            <Input name="firstName" autoComplete="off" defaultValue={value("firstName")} />
          </Field>
          <Field label="Last name" error={errors?.lastName?.[0]}>
            <Input name="lastName" autoComplete="off" defaultValue={value("lastName")} />
          </Field>
        </div>
        <Field
          label="Display name"
          hint="Optional: how the shop knows them, if not first + last name."
          error={errors?.displayName?.[0]}
        >
          <Input name="displayName" autoComplete="off" defaultValue={value("displayName")} />
        </Field>
        <Field label="Phone" error={errors?.phone?.[0]}>
          <Input
            ref={phoneRef}
            type="tel"
            name="phone"
            inputMode="tel"
            autoComplete="off"
            placeholder="+65 9123 4567"
            defaultValue={value("phone")}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        {onFile(phone)}
        <Field label="Email" error={errors?.email?.[0]}>
          <Input
            type="email"
            name="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            autoComplete="off"
            defaultValue={value("email")}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        {onFile(email)}
        <Field
          label="Internal notes"
          hint="Staff only. Never shown to the customer."
          error={errors?.internalNotes?.[0]}
        >
          <Textarea name="internalNotes" rows={3} defaultValue={value("internalNotes")} />
        </Field>
        <p className="text-sm text-dust-500">A name, a phone number or an email is enough.</p>
      </form>
    </Sheet>
  );
}

export function NewCustomerButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="header" icon={<PlusIcon className="size-5" />} onClick={() => setOpen(true)}>
        New customer
      </Button>
      <CustomerSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

export function EditCustomerButton({ customer }: { customer: CustomerFields }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="header" variant="outline" onClick={() => setOpen(true)}>
        Edit
      </Button>
      <CustomerSheet open={open} onOpenChange={setOpen} customer={customer} />
    </>
  );
}
