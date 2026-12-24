"use client";

import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { useFieldControlProps } from "./field";
import { IconButton } from "./icon-button";
import { CloseIcon, SearchIcon } from "./icons";
import { controlClasses } from "./input";
import { SheetBodyContext } from "./sheet-context";
import { Spinner } from "./spinner";
import { CONFIRM_GUARD_MS } from "./use-armed";
import { putKeyboardAway } from "./use-keyboard-inset";

export type PickerOption = {
  /** Stable key; submitted under `name` when the picker is in a form. */
  id: string;
  label: string;
  /** Second line: phone number, serial, SKU… */
  description?: string;
  /** Right-aligned meta: stock on hand, short ID, price. */
  meta?: string;
  disabled?: boolean;
};

export type SearchPickerProps<T extends PickerOption = PickerOption> = {
  /**
   * Returns matches for the query. May be a Server Action. One search runs
   * at a time: text typed meanwhile is searched when it returns, and the
   * older answer is dropped. Matches returned directly (a list already in
   * the browser) show at once.
   */
  search: (query: string) => Promise<T[]> | T[];
  /** A choice was made, or (null) the selection was cleared. */
  onSelect?: (option: T | null) => void;
  /** The text as it is typed, e.g. to start a new record with it. */
  onQueryChange?: (text: string) => void;
  /** Controlled selection, shown in the input when not editing. */
  value?: T | null;
  /** Hidden input name: submits the selected option's id with the form. */
  name?: string;
  placeholder?: string;
  /** 0 for a list filtered in the browser: every keystroke searches. */
  debounceMs?: number;
  /** 0 offers everything as soon as the field is entered: short lists only. */
  minChars?: number;
  /** Shown when a search returns nothing. */
  emptyMessage?: ReactNode;
  /** Custom row; defaults to label / description / meta. */
  renderOption?: (option: T) => ReactNode;
  /**
   * The last option of the list, e.g. "Create new customer": reached with
   * the arrow keys and Enter like any result, or tapped. Receives the query.
   */
  action?: {
    label: (query: string) => ReactNode;
    onSelect: (query: string) => void;
  };
  /**
   * Whether the selection can be removed (clear button, emptying the
   * field, Escape on an empty field). Defaults to `!required`.
   */
  clearable?: boolean;
  disabled?: boolean;
  /** Takes the focus when it appears: a page that starts with a search. */
  autoFocus?: boolean;
  id?: string;
  "aria-describedby"?: string;
  required?: boolean;
  className?: string;
};

/**
 * How long Enter is ignored after a search's answer made the choice that an
 * earlier Enter asked for: whoever waited for it may well press again.
 */
const LATE_CHOICE_GUARD_MS = 1000;

type State<T> =
  | { kind: "idle" }
  /** `items`: the last answer, kept in place (dimmed, not choosable) meanwhile. */
  | { kind: "loading"; items: T[] }
  | { kind: "results"; items: T[] }
  | { kind: "error"; message: string };

/** An option brought into view with the arrow keys stops below the pinned field. */
const BELOW_FIELD = "scroll-mt-16 scroll-mb-2";

/**
 * Scrolls a sheet's body so that an open list can be read: all of it when it
 * fits, otherwise from its start, with the field and its label above it. A
 * list that already shows from its start over half the body stays put.
 */
function showList(body: HTMLElement, root: HTMLElement, popup: HTMLElement) {
  const { top, bottom, height } = body.getBoundingClientRect();
  const start = popup.getBoundingClientRect().top;
  const field = popup.offsetTop;
  if (root.offsetHeight <= height) root.scrollIntoView?.({ block: "nearest" });
  else if (start < top + field - 1 || bottom - start < height / 2)
    root.scrollIntoView?.({ block: "start" });
}

/**
 * Searchable picker for large catalogs (SPEC §22: never giant dropdowns).
 *
 * WAI-ARIA 1.2 combobox with a listbox popup and list autocomplete: focus
 * stays in the input, `aria-activedescendant` points at the highlighted
 * option. Keys: ↓/↑ move (wrapping, through the results and then the
 * `action` row), Enter selects, Escape closes, then clears the query, then
 * (clearable) the selection; Tab closes. Emptying the field and leaving it
 * also clears a clearable selection. Wrap in <Field> for a label.
 *
 * A search that failed says why, with "Try again" under it: a tap, or Enter
 * in the field. Once the connection is back it runs again by itself.
 *
 * Typed text is not a choice yet, so Enter never submits the form from it.
 * Enter before the answer is there (a fast typist, a barcode scanner)
 * selects the match when it arrives and is the only one. The Enter pressed
 * again out of impatience does not submit the form with that choice.
 *
 * In a sheet the results take space in the flow and the sheet scrolls them,
 * with the field kept at its top; closing the list puts the sheet back.
 */
export function SearchPicker<T extends PickerOption = PickerOption>({
  search,
  onSelect,
  onQueryChange,
  value,
  name,
  placeholder = "Search…",
  debounceMs = 200,
  minChars = 1,
  emptyMessage = "No matches",
  renderOption,
  action,
  clearable,
  disabled = false,
  autoFocus = false,
  className,
  ...rest
}: SearchPickerProps<T>) {
  const wiring = useFieldControlProps(rest);
  const canClear = clearable ?? !wiring.required;
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State<T>>({ kind: "idle" });
  const [active, setActive] = useState(-1);
  /** What a screen reader hears of a choice: focus stays in the field. */
  const [said, setSaid] = useState("");
  const [innerSelected, setInnerSelected] = useState<T | null>(null);
  const selected = value !== undefined ? value : innerSelected;
  /** What was searched last: what "Try again" runs. */
  const searched = useRef("");
  // Which text the answer on its way belongs to: every change of the text
  // bumps it, so only the latest text's answer is shown.
  const requestSeq = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  // The browser runs Server Actions one after another. A search per pause in
  // typing would keep the wanted one, and the next tap, waiting behind all
  // the stale ones: so one runs, and only the latest text waits for it.
  const running = useRef(false);
  const waiting = useRef<string | null>(null);
  // Enter came before the answer.
  const entered = useRef(false);
  // Until when Enter only belongs to the choice just made.
  const enterGuard = useRef(0);
  // Runs just after an answer replaced rows that were on screen: a tap
  // already on its way was aimed at the row that stood there before.
  const rowsGuard = useRef<number | undefined>(undefined);

  const cancelSearch = () => {
    window.clearTimeout(timer.current);
    requestSeq.current++;
    waiting.current = null;
    entered.current = false;
  };
  useEffect(() => cancelSearch, []);

  const startSearch = (q: string) => {
    if (running.current) {
      waiting.current = q;
      return;
    }
    const show = (found: T[]) => {
      if (entered.current && found.length === 1 && !found[0].disabled) {
        latest.current.select(found[0], LATE_CHOICE_GUARD_MS);
        return;
      }
      entered.current = false;
      setState({ kind: "results", items: found });
      // Nothing typed, nothing highlighted: a stray Enter chooses nothing.
      setActive(q ? found.findIndex((i) => !i.disabled) : -1);
    };
    const answer = latest.current.search(q);
    if (Array.isArray(answer)) {
      show(answer);
      return;
    }
    running.current = true;
    const seq = requestSeq.current;
    const settle = (then: () => void) => {
      running.current = false;
      const next = waiting.current;
      waiting.current = null;
      if (next !== null) latest.current.startSearch(next);
      else if (seq === requestSeq.current) then();
    };
    answer.then(
      (found) =>
        settle(() => {
          if (latest.current.items.length > 0) {
            window.clearTimeout(rowsGuard.current);
            rowsGuard.current = window.setTimeout(() => {
              rowsGuard.current = undefined;
            }, CONFIRM_GUARD_MS);
          }
          show(found);
        }),
      (err: unknown) =>
        settle(() => {
          setState({
            kind: "error",
            message: err instanceof Error ? err.message : "Search failed",
          });
          setActive(-1);
        }),
    );
  };

  // Debounced search, driven from the input's events.
  const runSearch = (raw: string, afterMs = debounceMs) => {
    cancelSearch();
    const q = raw.trim();
    searched.current = q;
    setActive(-1);
    if (q.length < minChars) {
      setState({ kind: "idle" });
      return;
    }
    setState((s) => ({ kind: "loading", items: "items" in s ? s.items : [] }));
    if (afterMs === 0) startSearch(q);
    else timer.current = window.setTimeout(() => latest.current.startSearch(q), afterMs);
  };

  // Opens the list without a word typed: a short list whole, otherwise what
  // matches the current choice, whose label stays in the field.
  const openList = (label = selected?.label ?? "") => {
    setOpen(true);
    if (editing) return;
    setEditing(true);
    setQuery(label);
    runSearch(minChars === 0 ? "" : label);
  };

  const loading = state.kind === "loading";
  const items = "items" in state ? state.items : [];
  const expanded = open && state.kind !== "idle";
  const failed = expanded && state.kind === "error";
  const sheetBody = useContext(SheetBodyContext);
  const inSheet = sheetBody !== null;
  const rootRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  // In a sheet the results take space in the flow (see SheetBodyContext).
  // Closed again, the sheet stands where it did before they opened, showing
  // what was above the field, the choice and what has the focus.
  useLayoutEffect(() => {
    const body = sheetBody?.current;
    if (!body || !expanded) return;
    const before = body.scrollTop;
    return () => {
      body.scrollTop = before;
      const focused = document.activeElement;
      if (body.contains(focused)) focused?.scrollIntoView?.({ block: "nearest" });
    };
  }, [sheetBody, expanded]);
  useLayoutEffect(() => {
    const body = sheetBody?.current;
    if (body && expanded) showList(body, rootRef.current!, popupRef.current!);
  }, [sheetBody, expanded, state]);
  const optionId = (i: number) => `${listId}-opt-${i}`;
  // The action row is the option after the last result.
  const showAction =
    Boolean(action) &&
    (state.kind === "results" || state.kind === "error" || (loading && items.length > 0));
  const actionIndex = showAction ? items.length : -1;
  const optionCount = loading ? 0 : items.length + (showAction ? 1 : 0);
  const isEnabled = (i: number) =>
    i === actionIndex || (items[i] !== undefined && !items[i].disabled);

  const close = () => {
    cancelSearch();
    setEditing(false);
    setOpen(false);
    setQuery("");
    setState({ kind: "idle" });
    setActive(-1);
    setSaid("");
  };

  const clear = () => {
    if (!selected) return;
    setInnerSelected(null);
    onSelect?.(null);
  };

  const select = (option: T, guardMs = CONFIRM_GUARD_MS) => {
    enterGuard.current = Date.now() + guardMs;
    setInnerSelected(option);
    close();
    setSaid(`${option.label} chosen`);
    onSelect?.(option);
    // Nothing more to type: the choice, and what comes after it, can be read.
    // A frame later, when the field has left its search.
    window.requestAnimationFrame(() => putKeyboardAway(inputRef.current));
  };

  const choose = (option: T) => {
    if (!option.disabled && !loading) select(option);
  };

  const runAction = () => {
    if (!action || loading) return;
    const q = query.trim();
    close();
    action.onSelect(q);
  };

  /** A tap that lands just as the rows change chooses nothing. */
  const tapped = (run: () => void) => {
    if (rowsGuard.current === undefined) run();
  };

  const searchAgain = () => runSearch(searched.current, 0);

  // What an answer or a release arriving later calls: this render's props and state.
  const latest = useRef({ search, select, startSearch, searchAgain, close, items });
  useEffect(() => {
    latest.current = { search, select, startSearch, searchAgain, close, items };
  });

  // The connection is back while a failed search is still on screen.
  useEffect(() => {
    if (!failed) return;
    const again = () => latest.current.searchAgain();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [failed]);

  // Closing a sheet's list on the press that leaves the field would move what is
  // being pressed (on a phone the sheet's own X), and the tap would miss it:
  // so the list closes once the press is over and its click has gone through.
  const pressed = useRef(false);
  useEffect(() => {
    if (!inSheet || !expanded) return;
    const press = () => {
      pressed.current = true;
    };
    const release = () => {
      pressed.current = false;
      window.setTimeout(() => {
        if (document.activeElement !== inputRef.current) latest.current.close();
      });
    };
    document.addEventListener("mousedown", press, true);
    document.addEventListener("mouseup", release, true);
    return () => {
      pressed.current = false;
      document.removeEventListener("mousedown", press, true);
      document.removeEventListener("mouseup", release, true);
    };
  }, [inSheet, expanded]);

  const move = (delta: 1 | -1) => {
    if (optionCount === 0) return;
    // Up from nothing highlighted goes to the last one.
    let i = active < 0 && delta < 0 ? 0 : active;
    for (let n = 0; n < optionCount; n++) {
      i = (i + delta + optionCount) % optionCount;
      if (isEnabled(i)) {
        setActive(i);
        // Keep the highlighted option in view in a long list
        document.getElementById(optionId(i))?.scrollIntoView?.({ block: "nearest" });
        return;
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // The key still belongs to an input method (Chinese, Japanese…); 229 is
    // all Safari says of the Enter that ends the composition.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key !== "Enter") enterGuard.current = 0;
    else if (e.repeat || Date.now() < enterGuard.current) {
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
        e.preventDefault();
        if (!open) openList();
        else move(e.key === "ArrowDown" ? 1 : -1);
        return;
      case "Enter": {
        // While there is text to look up or a row to take, Enter is not the
        // form's: the row it takes is still to be looked at.
        const typed = editing && query.trim() !== "";
        const highlighted = expanded && !loading && active >= 0;
        if (typed || highlighted || failed) e.preventDefault();
        if (loading) entered.current = typed;
        else if (highlighted && active === actionIndex) runAction();
        else if (highlighted && items[active]) choose(items[active]);
        else if (failed) searchAgain();
        return;
      }
      case "Escape":
        if (expanded) {
          e.preventDefault();
          entered.current = false;
          setOpen(false);
        } else if (query) {
          e.preventDefault();
          setQuery("");
          runSearch("");
        } else if (canClear && selected) {
          e.preventDefault();
          clear();
        }
        return;
      case "Tab":
        setOpen(false);
        return;
    }
  };

  const inputValue = editing ? query : (selected?.label ?? "");

  return (
    <div ref={rootRef} className={cn("relative", inSheet && "scroll-mt-8", className)}>
      <div className={inSheet && expanded ? "sticky top-0 z-10 bg-paper pb-2" : "relative"}>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-4 flex h-12 items-center text-dust-500"
        >
          <SearchIcon />
        </span>
        <input
          {...wiring}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          aria-busy={loading || undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          value={inputValue}
          onChange={(e) => {
            setEditing(true);
            setOpen(true);
            setQuery(e.target.value);
            onQueryChange?.(e.target.value);
            runSearch(e.target.value);
          }}
          // A choice is replaced, not edited: its label is selected, so typing
          // starts over. Tapping the field also (re)opens the list. A refused
          // field gets the focus back without its list, which would hide why.
          onFocus={(e) => {
            if (selected && !editing) e.currentTarget.select();
            else if (minChars === 0 && !wiring["aria-invalid"]) openList();
          }}
          onClick={(e) => {
            if (selected && !editing) e.currentTarget.select();
            if (editing || minChars === 0) openList();
          }}
          onBlur={() => {
            // Emptying the field and leaving it removes the choice.
            if (editing && query.trim() === "" && canClear) clear();
            if (pressed.current) cancelSearch();
            else close();
          }}
          onKeyDown={onKeyDown}
          className={cn(controlClasses, "min-h-12 pr-12 pl-12")}
        />
        {loading ? (
          <span className="pointer-events-none absolute top-0 right-4 flex h-12 items-center text-dust-500">
            <Spinner className="size-4" />
          </span>
        ) : canClear && selected && !editing && !disabled ? (
          <span className="absolute top-0 right-0.5 flex h-12 items-center">
            <IconButton
              aria-label={`Clear ${selected.label}`}
              icon={<CloseIcon className="size-4" />}
              onClick={() => {
                clear();
                inputRef.current?.focus();
                if (minChars === 0) openList("");
              }}
            />
          </span>
        ) : null}
      </div>
      {name ? <input type="hidden" name={name} value={selected?.id ?? ""} /> : null}

      <div
        ref={popupRef}
        hidden={!expanded}
        className={cn(
          "overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-[0_12px_32px_rgb(5_7_7/0.14)]",
          inSheet ? "relative" : "absolute inset-x-0 top-full z-40 mt-2",
        )}
        // Keep focus in the input when tapping inside the popup (blur closes it)
        onMouseDown={(e) => e.preventDefault()}
      >
        {state.kind === "results" && items.length === 0 ? (
          <p className="px-4 py-3 text-sm text-dust-500">{emptyMessage}</p>
        ) : null}
        {state.kind === "error" ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 py-2">
            <p className="py-1 text-sm font-medium text-danger-deep">{state.message}</p>
            {/* Not a stop for Tab, which leaves the field: Enter does the same. */}
            <Button variant="outline" size="sm" tabIndex={-1} onClick={searchAgain}>
              Try again
            </Button>
          </div>
        ) : null}
        <ul
          id={listId}
          role="listbox"
          aria-label="Search results"
          className={cn(
            "p-1 empty:hidden",
            !inSheet && "max-h-[min(22rem,60dvh)] overflow-y-auto overscroll-contain",
            loading && "opacity-50",
          )}
        >
          {items.map((option, i) => (
            <li
              key={option.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              aria-disabled={option.disabled || loading || undefined}
              onClick={() => tapped(() => choose(option))}
              onMouseMove={() => !option.disabled && !loading && i !== active && setActive(i)}
              className={cn(
                "flex min-h-tap cursor-pointer items-center gap-3 rounded-xl px-3 py-2",
                inSheet && BELOW_FIELD,
                i === active && "bg-dust-100",
                option.disabled && "cursor-not-allowed opacity-50",
              )}
            >
              {renderOption ? (
                renderOption(option)
              ) : (
                <>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{option.label}</span>
                    {option.description ? (
                      <span className="truncate text-sm text-dust-500">{option.description}</span>
                    ) : null}
                  </span>
                  {option.meta ? (
                    <span className="shrink-0 text-dense text-dust-700 tabular-nums">
                      {option.meta}
                    </span>
                  ) : null}
                </>
              )}
            </li>
          ))}
          {showAction && action ? (
            <li
              id={optionId(actionIndex)}
              role="option"
              aria-selected={active === actionIndex}
              aria-disabled={loading || undefined}
              onClick={() => tapped(runAction)}
              onMouseMove={() => !loading && active !== actionIndex && setActive(actionIndex)}
              className={cn(
                "flex min-h-tap cursor-pointer items-center gap-2 rounded-xl px-3 py-2 font-display text-sm font-bold tracking-wide uppercase",
                items.length > 0 && "mt-1 border-t border-hairline",
                inSheet && BELOW_FIELD,
                active === actionIndex && "bg-dust-100",
              )}
            >
              {action.label(query.trim())}
            </li>
          ) : null}
        </ul>
        {loading ? (
          <p
            className={
              items.length === 0
                ? "px-4 py-3 text-sm text-dust-500"
                : // Over the dimmed rows, and only when the answer takes a moment
                  "pointer-events-none absolute top-2 right-2 animate-[fade-in_150ms_250ms_both] rounded-full border border-hairline bg-card px-3 py-1 text-sm text-dust-700"
            }
          >
            Searching…
          </p>
        ) : null}
      </div>
      <span className="sr-only" aria-live="polite">
        {!expanded
          ? said
          : loading
            ? "Searching…"
            : state.kind === "error"
              ? state.message
              : `${items.length} result${items.length === 1 ? "" : "s"}`}
      </span>
    </div>
  );
}
