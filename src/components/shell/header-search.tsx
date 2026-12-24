"use client";

import Form from "next/form";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { SearchIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";
import { typedShortId } from "@/lib/ids";
import { rememberSearch } from "@/lib/recent-searches";
import { shortIdJump } from "@/lib/search";

const iconClasses = "pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink";

/**
 * The global search field in the header (SPEC §20): customers, bikes and
 * the jobs still in the shop by name, phone, email, serial number or B-
 * number, any job by J- number, and stock by P-/U- number, SKU, name, brand
 * or serial. Enter opens /search with the results (a GET form, so it works
 * before hydration too); a query that is a short ID ("p-000123", "J28")
 * opens the record straight away through /q (shortIdJump), remembered in
 * full; the icon is a spinner until the record is there. "/" focuses the
 * field from anywhere on a keyboard (iPad, desktop). On /search itself the
 * page has its own, larger field, so this one steps aside.
 */
export function HeaderSearch() {
  const pathname = usePathname();
  const router = useRouter();
  const [jumping, startJump] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const onSearchPage = pathname === "/search";

  useEffect(() => {
    if (onSearchPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onSearchPage]);

  if (onSearchPage) return <div className="min-w-0 flex-1" />;

  return (
    <Form
      action="/search"
      role="search"
      aria-label="Whole shop"
      className="relative min-w-0 flex-1 md:max-w-md"
      onSubmit={(e) => {
        const q = inputRef.current?.value ?? "";
        const jump = shortIdJump(q);
        // A recent search opens the results page, which finds no "B-7".
        rememberSearch((jump && typedShortId(q)) ?? q);
        if (jump) {
          e.preventDefault();
          if (inputRef.current) inputRef.current.value = "";
          inputRef.current?.blur();
          startJump(() => router.push(jump));
        }
      }}
    >
      <label htmlFor="header-search" className="sr-only">
        Search customers, bikes, jobs and stock
      </label>
      {jumping ? (
        <Spinner className={iconClasses} />
      ) : (
        <SearchIcon aria-hidden="true" className={iconClasses} />
      )}
      <input
        ref={inputRef}
        id="header-search"
        type="search"
        name="q"
        placeholder="Search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        className="min-h-tap w-full rounded-full border-2 border-ink bg-card pr-4 pl-11 text-base text-ink placeholder:text-dust-500"
      />
    </Form>
  );
}
