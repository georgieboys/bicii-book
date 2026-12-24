"use client";

import { useRef } from "react";

import { searchServiceOptions } from "@/app/(staff)/jobs/actions";
import {
  SearchPicker,
  type PickerOption,
  type SearchPickerProps,
} from "@/components/ui/search-picker";
import { callAction } from "@/lib/call-action";
import type { ServiceOption } from "@/lib/domain/services";
import { formatMoney } from "@/lib/money";
import { matchServices } from "@/lib/services";

export type ServicePick = PickerOption & { service: ServiceOption };

const picks = (services: ServiceOption[], q: string): ServicePick[] =>
  matchServices(services, q).map((s) => ({
    id: s.id,
    label: s.name,
    description: s.categoryName,
    meta: formatMoney(s.salePrice, s.currency),
    service: s,
  }));

/**
 * Chooses an active service: all of them, with category and price, as soon
 * as the field is entered, and typing narrows the list. The catalog is
 * small, so it is read once per open sheet and filtered in the browser; a
 * failed read is tried again at the next keystroke. Wrap in <Field>.
 */
export function ServicePicker(
  props: Pick<
    SearchPickerProps<ServicePick>,
    "name" | "value" | "onSelect" | "action" | "emptyMessage"
  >,
) {
  const services = useRef<ServiceOption[] | null>(null);
  const search = (q: string) =>
    services.current
      ? picks(services.current, q)
      : callAction(() => searchServiceOptions({})).then((result) => {
          if (!result.ok) throw new Error(result.error);
          services.current = result.data;
          return picks(result.data, q);
        });
  return (
    <SearchPicker<ServicePick>
      {...props}
      search={search}
      minChars={0}
      debounceMs={0}
      placeholder="Search services"
    />
  );
}
