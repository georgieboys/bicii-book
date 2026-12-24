"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";

import { cn } from "@/lib/cn";

/**
 * How a list is ordered, as a native select at the end of its heading row:
 * the phone's own picker, in the room of one word. Each option is an
 * address, so the order is part of the URL like the filters. The choice
 * shows at once and dims until the list has arrived in that order.
 */
export function SortSelect({
  label,
  options,
}: {
  /** Accessible name, e.g. "Sort by". */
  label: string;
  options: readonly { key: string; text: string; href: string; current: boolean }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chosen, choose] = useOptimistic(options.find((o) => o.current)?.key ?? "");
  return (
    <select
      aria-label={label}
      aria-busy={pending || undefined}
      value={chosen}
      onChange={(e) => {
        const option = options.find((o) => o.key === e.target.value);
        if (!option) return;
        startTransition(() => {
          choose(option.key);
          router.replace(option.href, { scroll: false });
        });
      }}
      className={cn(
        "min-h-tap max-w-full cursor-pointer select-arrow rounded-full border border-hairline bg-card pr-9 pl-4 text-base text-ink hover:border-ink",
        pending && "pending-look",
      )}
    >
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {o.text}
        </option>
      ))}
    </select>
  );
}
