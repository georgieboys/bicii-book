"use client";

import { useState } from "react";

import { searchCustomers } from "@/app/(staff)/customers/actions";
import { Button } from "@/components/ui/button";
import { PlusIcon } from "@/components/ui/icons";
import { SearchPicker, type PickerOption } from "@/components/ui/search-picker";
import { useToast } from "@/components/ui/toast";
import { searchWith } from "@/lib/call-action";

import { CustomerSheet } from "./customer-sheet";

/**
 * Find an active customer by name, phone or email (staff_search; archived
 * customers never appear, since they cannot receive bikes). Wrap in
 * <Field> for its label. With `allowCreate` (New sale, Book appointment;
 * U1-3) the list offers "New customer …", which opens the customer sheet
 * over this one, started with what was typed, and chooses the new customer,
 * as intake does, so nothing typed in the surrounding sheet is lost. With
 * "button" (Book appointment, where someone has to be chosen) it also stands
 * under the field until somebody is.
 */
export function CustomerPicker({
  name,
  value,
  onSelect,
  currentId,
  required,
  placeholder = "Search name, phone or email",
  allowCreate = false,
}: {
  name?: string;
  value?: PickerOption | null;
  onSelect?: (option: PickerOption | null) => void;
  /** Shown but not choosable (e.g. the bike's current owner). */
  currentId?: string | null;
  required?: boolean;
  placeholder?: string;
  /** Offer "New customer" from the list (opens the customer sheet), or with a button too. */
  allowCreate?: boolean | "button";
}) {
  const { toast } = useToast();
  // The customer sheet: closed, or started with what was typed here.
  const [creating, setCreating] = useState<string | null>(null);
  const search = async (q: string): Promise<PickerOption[]> => {
    const found = await searchWith(() => searchCustomers({ q }));
    return found.map((c) => ({
      ...c,
      disabled: c.id === currentId,
      meta: c.id === currentId ? "Current owner" : undefined,
    }));
  };
  return (
    <>
      <SearchPicker
        search={search}
        name={name}
        value={value}
        onSelect={onSelect}
        required={required}
        placeholder={placeholder}
        minChars={2}
        debounceMs={250}
        emptyMessage={
          allowCreate
            ? "No active customer matches. Add them as a new customer."
            : "No active customer matches. Create them under Customers first."
        }
        action={
          allowCreate
            ? { label: (q) => `New customer “${q}”`, onSelect: (q) => setCreating(q) }
            : undefined
        }
      />
      {allowCreate === "button" && !value ? (
        <Button
          variant="ghost"
          size="sm"
          icon={<PlusIcon className="size-4" />}
          onClick={() => setCreating("")}
          // Not beside the same offer at the end of the open list.
          className="-ml-4 self-start [:has([aria-expanded='true'])+&]:hidden"
        >
          New customer
        </Button>
      ) : null}
      {allowCreate ? (
        <CustomerSheet
          open={creating !== null}
          onOpenChange={() => setCreating(null)}
          typed={creating ?? ""}
          onCreated={(created) => {
            setCreating(null);
            // It may be somebody on file, and the one who can't be chosen here.
            if (created.id === currentId) toast({ title: `${created.label} is the current owner` });
            else onSelect?.({ id: created.id, label: created.label });
          }}
        />
      ) : null}
    </>
  );
}
