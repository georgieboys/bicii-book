import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Field } from "@/components/ui/field";
import { SearchPicker, type PickerOption } from "@/components/ui/search-picker";
import { Sheet } from "@/components/ui/sheet";
import { CONFIRM_GUARD_MS } from "@/components/ui/use-armed";

const parts: PickerOption[] = [
  { id: "p1", label: "Chain 12-speed", meta: "4 in stock" },
  { id: "p2", label: "Chainring 50t", meta: "1 in stock" },
  { id: "p3", label: "Chain checker", meta: "0 in stock", disabled: true },
  { id: "p4", label: "Chain lube", meta: "9 in stock" },
];

function setup(props: Partial<Parameters<typeof SearchPicker>[0]> = {}) {
  const search = vi.fn(async (q: string) =>
    parts.filter((p) => p.label.toLowerCase().includes(q.toLowerCase())),
  );
  const onSelect = vi.fn();
  render(
    <form data-testid="form">
      <Field label="Part">
        <SearchPicker
          search={search}
          onSelect={onSelect}
          name="product_id"
          debounceMs={200}
          {...props}
        />
      </Field>
    </form>,
  );
  const input = screen.getByRole("combobox", { name: "Part" });
  return { search, onSelect, input };
}

async function type(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  // Let the debounce elapse and the search promise resolve
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
  });
}

const key = (el: HTMLElement, k: string, more: KeyboardEventInit = {}) =>
  fireEvent.keyDown(el, { key: k, ...more });

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("SearchPicker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is a labelled combobox that starts collapsed", () => {
    const { input } = setup();
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("debounces: one search per pause in typing", async () => {
    const { input, search } = setup();
    fireEvent.change(input, { target: { value: "c" } });
    fireEvent.change(input, { target: { value: "ch" } });
    fireEvent.change(input, { target: { value: "cha" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(search).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("cha");
  });

  it("opens with results and highlights the first enabled option", async () => {
    const { input } = setup();
    await type(input, "chain");
    expect(input).toHaveAttribute("aria-expanded", "true");
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(4);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute("aria-activedescendant", options[0].id);
  });

  it("moves with arrow keys, skipping disabled options and wrapping", async () => {
    const { input } = setup();
    await type(input, "chain");
    const options = screen.getAllByRole("option");
    const activeId = () => input.getAttribute("aria-activedescendant");

    key(input, "ArrowDown");
    expect(activeId()).toBe(options[1].id);
    key(input, "ArrowDown"); // options[2] is disabled
    expect(activeId()).toBe(options[3].id);
    key(input, "ArrowDown"); // wraps
    expect(activeId()).toBe(options[0].id);
    key(input, "ArrowUp"); // wraps backwards
    expect(activeId()).toBe(options[3].id);
    expect(options[3]).toHaveAttribute("aria-selected", "true");
    expect(options[0]).toHaveAttribute("aria-selected", "false");
  });

  it("selects with Enter, closes, shows the label and fills the hidden input", async () => {
    const { input, onSelect } = setup();
    await type(input, "chain");
    key(input, "ArrowDown");
    key(input, "Enter");
    expect(onSelect).toHaveBeenCalledWith(parts[1]);
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Chainring 50t");
    const form = screen.getByTestId("form") as HTMLFormElement;
    expect(new FormData(form).get("product_id")).toBe("p2");
  });

  it("ArrowUp goes to the last row when nothing is highlighted yet, and opens a closed list", async () => {
    const { input } = setup({
      minChars: 0,
      debounceMs: 0,
      action: { label: () => "New", onSelect: vi.fn() },
    });
    act(() => input.focus());
    await pass(0);
    expect(input).not.toHaveAttribute("aria-activedescendant");
    key(input, "ArrowUp");
    expect(input).toHaveAttribute("aria-activedescendant", screen.getByText("New").id);
    key(input, "Escape");
    expect(input).toHaveAttribute("aria-expanded", "false");
    key(input, "ArrowUp");
    expect(input).toHaveAttribute("aria-expanded", "true");
  });

  it("Enter on a highlighted row only takes the row, also with nothing typed", async () => {
    const onAction = vi.fn();
    const { input, onSelect } = setup({
      minChars: 0,
      debounceMs: 0,
      action: { label: () => "New", onSelect: onAction },
    });
    act(() => input.focus());
    await pass(0);
    // Nothing highlighted: Enter is the form's.
    expect(key(input, "Enter")).toBe(true);
    key(input, "ArrowDown");
    expect(key(input, "Enter")).toBe(false);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(parts[0]);
    // The next one, once the choice has settled, is the form's again.
    await pass(CONFIRM_GUARD_MS + 1);
    expect(key(input, "Enter")).toBe(true);

    fireEvent.click(input);
    await pass(0);
    key(input, "ArrowUp");
    expect(key(input, "Enter")).toBe(false);
    expect(onAction).toHaveBeenCalledOnce();
  });

  it("an early Enter with nothing typed chooses nothing", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search, minChars: 0, debounceMs: 0 });
    act(() => input.focus());
    await pass(0);
    expect(key(input, "Enter")).toBe(true);
    await answer[""]([parts[0]]);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("reports the text as it is typed, whatever the search is doing", async () => {
    const onQueryChange = vi.fn();
    const { search } = byHand();
    const { input } = setup({ search, onQueryChange });
    await type(input, "Brooks");
    fireEvent.change(input, { target: { value: "Brooks saddle B17" } });
    expect(search).toHaveBeenCalledTimes(1); // the first is still out
    expect(onQueryChange).toHaveBeenLastCalledWith("Brooks saddle B17");
  });

  it("Escape closes the list, then clears the query", async () => {
    const { input } = setup();
    await type(input, "chain");
    key(input, "Escape");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("chain");
    key(input, "Escape");
    expect(input).toHaveValue("");
  });

  it("ArrowDown reopens a closed list", async () => {
    const { input } = setup();
    await type(input, "chain");
    key(input, "Escape");
    key(input, "ArrowDown");
    expect(input).toHaveAttribute("aria-expanded", "true");
  });

  it("does not select a disabled option on click", async () => {
    const { input, onSelect } = setup();
    await type(input, "checker");
    fireEvent.click(screen.getByRole("option", { name: /Chain checker/ }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("selects on click", async () => {
    const { input, onSelect } = setup();
    await type(input, "lube");
    fireEvent.click(screen.getByRole("option", { name: /Chain lube/ }));
    expect(onSelect).toHaveBeenCalledWith(parts[3]);
  });

  it("says so when nothing matches", async () => {
    const { input } = setup({ emptyMessage: "No parts match" });
    await type(input, "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("No parts match")).toBeInTheDocument();
  });

  /** A search answered (or failed) by hand, per query. */
  function byHand() {
    const answer: Record<string, (v: PickerOption[]) => Promise<void>> = {};
    const fail: Record<string, (message: string) => Promise<void>> = {};
    const search = vi.fn(
      (q: string) =>
        new Promise<PickerOption[]>((resolve, reject) => {
          answer[q] = (v) => act(async () => resolve(v));
          fail[q] = (message) => act(async () => reject(new Error(message)));
        }),
    );
    return { search, answer, fail };
  }

  it("runs one search at a time: the older answer is dropped, then the latest text is searched", async () => {
    const { search, answer } = byHand();
    const { input } = setup({ search });
    await type(input, "cha");
    await type(input, "chain");
    await type(input, "lube");
    // Server Actions queue in the browser: only the first is on its way.
    expect(search.mock.calls).toEqual([["cha"]]);
    await answer.cha(parts);
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    // "chain" was typed over meanwhile and is never searched.
    expect(search.mock.calls).toEqual([["cha"], ["lube"]]);
    await answer.lube([parts[3]]);
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("Chain lube");
  });

  it("searches the newer text when the running search fails, and shows no error for the older", async () => {
    const { search, answer, fail } = byHand();
    const { input } = setup({ search });
    await type(input, "cha");
    await type(input, "lube");
    await fail.cha("Search is unavailable");
    expect(screen.queryByText("Search is unavailable")).toBeNull();
    expect(search.mock.calls).toEqual([["cha"], ["lube"]]);
    await answer.lube([parts[3]]);
    expect(screen.getByRole("option")).toHaveTextContent("Chain lube");
  });

  it("does not search text that was typed over before the running search returned", async () => {
    const { search, answer } = byHand();
    const { input } = setup({ search });
    await type(input, "cha");
    await type(input, "chain");
    fireEvent.change(input, { target: { value: "lube" } }); // still inside the debounce
    await answer.cha(parts);
    expect(search.mock.calls).toEqual([["cha"]]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(search.mock.calls).toEqual([["cha"], ["lube"]]);
  });

  it("keeps the last results in place while the next search runs, not choosable", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search });
    // Shown, and heard: the sr-only region says it too.
    const searching = () => screen.queryAllByText("Searching…").length;
    await type(input, "chain");
    expect(searching()).toBe(2);
    await answer.chain(parts);
    expect(searching()).toBe(0);
    await type(input, "chain l");
    expect(input).toHaveAttribute("aria-busy", "true");
    expect(searching()).toBe(2);
    const [first] = screen.getAllByRole("option");
    expect(first).toHaveTextContent("Chain 12-speed");
    expect(first).toHaveAttribute("aria-disabled", "true");
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.click(first);
    expect(onSelect).not.toHaveBeenCalled();
    await answer["chain l"]([parts[3]]);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    // A tap that lands as the rows change was meant for another row.
    fireEvent.click(screen.getByRole("option", { name: /Chain lube/ }));
    expect(onSelect).not.toHaveBeenCalled();
    await pass(CONFIRM_GUARD_MS);
    fireEvent.click(screen.getByRole("option", { name: /Chain lube/ }));
    expect(onSelect).toHaveBeenCalledWith(parts[3]);
  });

  it("Enter before the answer selects the match when it is the only one", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search });
    // Typed or scanned, with Enter inside the debounce: it never submits the form.
    fireEvent.change(input, { target: { value: "lube" } });
    expect(key(input, "Enter")).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await answer.lube([parts[3]]);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(parts[3]);
    expect(input).toHaveValue("Chain lube");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Chain lube chosen")).toBeInTheDocument(); // heard
    // Pressed again while waiting: not the form's Enter, for a second.
    expect(key(input, "Enter")).toBe(false);
    await pass(900);
    expect(key(input, "Enter")).toBe(false);
    await pass(100);
    expect(key(input, "Enter")).toBe(true);
  });

  it("Enter before the answer shows the list when the only match that can be chosen is not the only one", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search });
    await type(input, "chain");
    key(input, "Enter");
    await answer.chain([parts[2], parts[3]]); // the first is already on the order, say
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(input).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1].id);
  });

  it("Escape calls off an Enter that came before the answer", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search });
    await type(input, "lube");
    key(input, "Enter");
    key(input, "Escape");
    await answer.lube([parts[3]]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(input).toHaveValue("lube");
  });

  it("leaves an input method its Enter", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search });
    await type(input, "lube");
    key(input, "Enter", { isComposing: true });
    key(input, "Enter", { keyCode: 229 }); // Safari, once the composition has ended
    await answer.lube([parts[3]]);
    key(input, "Enter", { isComposing: true });
    expect(onSelect).not.toHaveBeenCalled();
    key(input, "Enter");
    expect(onSelect).toHaveBeenCalledWith(parts[3]);
  });

  it("Enter before the answer only shows the list when several match, or the text changed", async () => {
    const { search, answer } = byHand();
    const { input, onSelect } = setup({ search });
    await type(input, "chain");
    key(input, "Enter");
    await answer.chain(parts);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    await type(input, "lub");
    key(input, "Enter");
    await type(input, "lube");
    await answer.lub([parts[3]]);
    await answer.lube([parts[3]]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Enter never submits typed text, and submits the form again once a choice is made", async () => {
    const { input } = setup();
    await type(input, "zzz");
    expect(key(input, "Enter")).toBe(false); // nothing matches
    await type(input, "lube");
    expect(key(input, "Enter")).toBe(false); // chooses
    expect(input).toHaveValue("Chain lube");
    // A double press, or the key held down, stays with the choice.
    expect(key(input, "Enter")).toBe(false);
    await pass(CONFIRM_GUARD_MS);
    expect(key(input, "Enter", { repeat: true })).toBe(false);
    expect(key(input, "Enter")).toBe(true); // the browser submits the form
  });

  it("keeps the action row in place while searching, but not runnable", async () => {
    const { search, answer } = byHand();
    const create = vi.fn();
    const { input } = setup({ search, action: { label: () => "Create new", onSelect: create } });
    await type(input, "chain");
    expect(screen.queryByText("Create new")).toBeNull();
    await answer.chain(parts);
    await type(input, "chainx");
    fireEvent.click(screen.getByText("Create new"));
    expect(create).not.toHaveBeenCalled();
    await answer.chainx([]);
    await pass(CONFIRM_GUARD_MS);
    fireEvent.click(screen.getByText("Create new"));
    expect(create).toHaveBeenCalledWith("chainx");
  });

  describe("a short list, offered whole (minChars 0)", () => {
    const local = vi.fn((q: string) =>
      parts.filter((p) => p.label.toLowerCase().includes(q.toLowerCase())),
    );
    const short = { search: local, minChars: 0, debounceMs: 0 };

    it("opens with everything on focus, nothing highlighted, and narrows with every key", () => {
      const { input } = setup(short);
      act(() => input.focus());
      expect(screen.getAllByRole("option")).toHaveLength(4);
      expect(input).not.toHaveAttribute("aria-activedescendant");
      expect(key(input, "Enter")).toBe(true); // a stray Enter chooses nothing
      fireEvent.change(input, { target: { value: "lu" } });
      expect(screen.getAllByRole("option")).toHaveLength(1); // no wait
      key(input, "Enter");
      expect(input).toHaveValue("Chain lube");
      expect(input).toHaveAttribute("aria-expanded", "false");
    });

    it("tapping a chosen field offers the whole list; leaving it keeps the choice", () => {
      const { input, onSelect } = setup(short);
      act(() => input.focus());
      fireEvent.click(screen.getByRole("option", { name: /Chain lube/ }));
      onSelect.mockClear();
      fireEvent.click(input);
      expect(input).toHaveValue("Chain lube");
      expect(screen.getAllByRole("option")).toHaveLength(4);
      fireEvent.blur(input);
      expect(input).toHaveValue("Chain lube");
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("does not open on focus alone once a choice is made", () => {
      const { input } = setup({ ...short, value: parts[3] });
      act(() => input.focus());
      expect(input).toHaveAttribute("aria-expanded", "false");
    });

    it("does not cover the message of a refused field that gets the focus back", () => {
      render(
        <Field label="Service" error="Choose a service.">
          <SearchPicker {...short} />
        </Field>,
      );
      const input = screen.getByRole("combobox", { name: "Service" });
      act(() => input.focus());
      expect(input).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(input);
      expect(input).toHaveAttribute("aria-expanded", "true");
    });

    it("offers the list again after the clear button", () => {
      const { input } = setup(short);
      act(() => input.focus());
      fireEvent.click(screen.getByRole("option", { name: /Chain lube/ }));
      fireEvent.click(screen.getByRole("button", { name: "Clear Chain lube" }));
      expect(input).toHaveValue("");
      expect(screen.getAllByRole("option")).toHaveLength(4);
    });
  });

  it("tapping the field reopens a list closed with Escape", async () => {
    const { input } = setup();
    await type(input, "chain");
    key(input, "Escape");
    fireEvent.click(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
  });

  it("shows a search error inline", async () => {
    const search = vi.fn(async () => {
      throw new Error("Search is unavailable");
    });
    const { input } = setup({ search });
    await type(input, "chain");
    expect(screen.getAllByText("Search is unavailable")).toHaveLength(2); // shown, and heard
  });

  describe("after a search that failed", () => {
    /** Fails the first time, then finds what was searched. */
    async function failOnce(props: Parameters<typeof setup>[0] = {}) {
      const search = vi.fn(async (q: string) => parts.filter((p) => p.label.includes(q)));
      search.mockRejectedValueOnce(new Error("No connection"));
      const { input, onSelect } = setup({ search, ...props });
      await type(input, "Chain l");
      expect(screen.getAllByText("No connection")).toHaveLength(2);
      return { search, input, onSelect };
    }

    it.each([
      ["Try again", () => fireEvent.click(screen.getByRole("button", { name: "Try again" }))],
      ["Enter", () => key(screen.getByRole("combobox"), "Enter")],
      ["the connection coming back", () => fireEvent(window, new Event("online"))],
    ])("%s runs it again, with what was typed", async (_, again) => {
      const { search } = await failOnce();
      again();
      await pass(0);
      expect(search.mock.calls).toEqual([["Chain l"], ["Chain l"]]);
      expect(screen.getByRole("option")).toHaveTextContent("Chain lube");
      expect(screen.queryByText("No connection")).toBeNull();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    });

    it("Enter does not send the form, in a list that opens without typing either", async () => {
      const search = vi.fn(async () => parts);
      search.mockRejectedValueOnce(new Error("No connection"));
      const { input } = setup({ search, minChars: 0 });
      fireEvent.focus(input);
      await pass(250);
      expect(key(input, "Enter")).toBe(false); // default prevented
      await pass(0);
      expect(screen.getAllByRole("option")).toHaveLength(parts.length);
    });

    it("leaves a closed list alone when the connection comes back", async () => {
      const { search, input } = await failOnce();
      key(input, "Escape");
      fireEvent(window, new Event("online"));
      await pass(250);
      expect(search).toHaveBeenCalledTimes(1);
    });
  });

  describe("in a sheet, whose body scrolls the results", () => {
    const onClose = vi.fn();
    const onSelect = vi.fn();
    beforeEach(() => {
      onClose.mockClear();
      onSelect.mockClear();
    });
    const search = async (q: string) =>
      parts.filter((p) => p.label.toLowerCase().includes(q.toLowerCase()));
    function inSheet() {
      render(
        <Sheet open onOpenChange={onClose} title="Add part">
          <Field label="Part">
            <SearchPicker search={search} onSelect={onSelect} />
          </Field>
          <input aria-label="Quantity" />
        </Sheet>,
      );
      return screen.getByRole("combobox", { name: "Part" });
    }
    const expanded = (input: HTMLElement) => input.getAttribute("aria-expanded") === "true";
    /** As the browser does it: press, the field loses the focus, release, click. */
    const press = (el: HTMLElement) => fireEvent.mouseDown(el);
    const release = (el: HTMLElement) => {
      fireEvent.mouseUp(el);
      fireEvent.click(el);
    };

    it("the tap that leaves the field reaches its target: the list closes after it", async () => {
      const input = inSheet();
      await type(input, "chain");
      const close = screen.getByRole("button", { name: "Close" });
      press(close);
      act(() => close.focus());
      expect(expanded(input)).toBe(true); // nothing moved under the finger
      release(close);
      expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
      await pass(0);
      expect(expanded(input)).toBe(false);
    });

    it("leaving the field with the keyboard closes the list at once", async () => {
      const input = inSheet();
      await type(input, "chain");
      act(() => screen.getByLabelText("Quantity").focus());
      expect(expanded(input)).toBe(false);
    });

    it("a field emptied and left by a tap has lost its choice at once", async () => {
      const input = inSheet();
      await type(input, "lube");
      key(input, "Enter");
      expect(onSelect).toHaveBeenLastCalledWith(parts[3]);
      await type(input, "chain");
      fireEvent.change(input, { target: { value: "" } });
      const quantity = screen.getByLabelText("Quantity");
      press(quantity);
      act(() => quantity.focus());
      expect(onSelect).toHaveBeenLastCalledWith(null);
    });

    it("puts the sheet back where it was when the list closes", async () => {
      const input = inSheet();
      const body = input.closest<HTMLElement>(".overflow-y-auto")!;
      body.scrollTop = 40;
      await type(input, "chain");
      body.scrollTop = 300; // down the list
      fireEvent.click(screen.getByRole("option", { name: /Chain lube/ }));
      expect(input).toHaveValue("Chain lube");
      expect(body.scrollTop).toBe(40);
    });
  });

  it("reaches the action row with the arrow keys and runs it with Enter", async () => {
    const create = vi.fn();
    const { input, onSelect } = setup({
      action: { label: (q) => `Create “${q}”`, onSelect: create },
    });
    await type(input, "lube");
    const options = screen.getAllByRole("option");
    expect(options.at(-1)).toHaveTextContent("Create “lube”");
    key(input, "ArrowDown"); // past "Chain lube" to the action row
    expect(input).toHaveAttribute("aria-activedescendant", options.at(-1)!.id);
    key(input, "Enter");
    expect(create).toHaveBeenCalledWith("lube");
    expect(onSelect).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-expanded", "false");
  });

  it("offers the action row when nothing matches", async () => {
    const create = vi.fn();
    const { input } = setup({ action: { label: () => "Create new", onSelect: create } });
    await type(input, "zzz");
    key(input, "ArrowDown");
    key(input, "Enter");
    expect(create).toHaveBeenCalledWith("zzz");
  });

  async function selectLube(input: HTMLElement) {
    await type(input, "lube");
    key(input, "Enter");
    expect(input).toHaveValue("Chain lube");
  }

  it("clears an optional selection with the clear button", async () => {
    const { input, onSelect } = setup();
    await selectLube(input);
    fireEvent.click(screen.getByRole("button", { name: "Clear Chain lube" }));
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(input).toHaveValue("");
    const form = screen.getByTestId("form") as HTMLFormElement;
    expect(new FormData(form).get("product_id")).toBe("");
  });

  it("clears an optional selection when the field is emptied and left", async () => {
    const { input, onSelect } = setup();
    await selectLube(input);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(input).toHaveValue("");
  });

  it("clears an optional selection with Escape on an empty, closed field", async () => {
    const { input, onSelect } = setup();
    await selectLube(input);
    key(input, "Escape");
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(input).toHaveValue("");
  });

  it("keeps a required selection: no clear button, and leaving an empty field restores it", async () => {
    const { input, onSelect } = setup({ required: true });
    await selectLube(input);
    expect(screen.queryByRole("button", { name: /Clear/ })).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onSelect).not.toHaveBeenCalledWith(null);
    expect(input).toHaveValue("Chain lube");
  });
});
