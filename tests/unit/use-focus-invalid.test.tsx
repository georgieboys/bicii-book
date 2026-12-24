import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useActionState, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateLocation = vi.fn();
vi.mock("@/app/(staff)/settings/locations/actions", () => ({
  createLocation: vi.fn(),
  setLocationActive: vi.fn(),
  updateLocation: (...args: unknown[]) => updateLocation(...args),
}));

import { EditLocationButton } from "@/components/domain/location-controls";
import { Sheet } from "@/components/ui/sheet";
import { ToastProvider } from "@/components/ui/toast";
import { useFocusFirstInvalid } from "@/components/ui/use-focus-invalid";

const REFUSED = { ok: false, error: "Check the highlighted fields." };

/** Every kind of control whose shown value React keeps in state, and a typed one that it does not. */
function Everything({ save }: { save: (sent: Record<string, unknown>) => void }) {
  const [list, setList] = useState("first");
  const [tick, setTick] = useState(false);
  const [radio, setRadio] = useState("a");
  const [state, action] = useActionState(async (_: unknown, formData: FormData) => {
    save(Object.fromEntries(formData));
    return { ...REFUSED };
  }, null);
  const formRef = useFocusFirstInvalid(state);
  return (
    <form ref={formRef} action={action} noValidate>
      <select aria-label="List" name="list" value={list} onChange={(e) => setList(e.target.value)}>
        <option value="first">First</option>
        <option value="second">Second</option>
      </select>
      <input
        aria-label="Tick"
        type="checkbox"
        name="tick"
        checked={tick}
        onChange={(e) => setTick(e.target.checked)}
      />
      <input aria-label="Loose tick" type="checkbox" name="loose" />
      {["a", "b"].map((r) => (
        <input
          key={r}
          aria-label={`Radio ${r}`}
          type="radio"
          name="radio"
          value={r}
          checked={radio === r}
          onChange={() => setRadio(r)}
        />
      ))}
      <input aria-label="Typed" name="typed" aria-invalid={state ? true : undefined} />
      <button>Save</button>
    </form>
  );
}

describe("useFocusFirstInvalid", () => {
  it("a refused form stays as it was filled in, and the next press sends the same", async () => {
    const save = vi.fn();
    render(<Everything save={save} />);
    fireEvent.change(screen.getByLabelText("List"), { target: { value: "second" } });
    fireEvent.click(screen.getByLabelText("Tick"));
    fireEvent.click(screen.getByLabelText("Loose tick"));
    fireEvent.click(screen.getByLabelText("Radio b"));
    fireEvent.change(screen.getByLabelText("Typed"), { target: { value: "Rear wheel" } });
    const filledIn = { list: "second", tick: "on", loose: "on", radio: "b", typed: "Rear wheel" };

    for (const press of [1, 2, 3]) {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(save).toHaveBeenCalledTimes(press));
      // The refusal is on the screen, and with it React's reset has been.
      await waitFor(() => expect(screen.getByLabelText("Typed")).toHaveFocus());
      expect(save.mock.lastCall![0]).toEqual(filledIn);
      expect(screen.getByLabelText("List")).toHaveValue("second");
      expect(screen.getByLabelText("Tick")).toBeChecked();
      (document.activeElement as HTMLElement).blur();
    }
  });
});

describe("a refusal that marks no field", () => {
  const shown = vi.fn();
  beforeEach(() => {
    shown.mockReset();
    Element.prototype.scrollIntoView = function () {
      shown(this);
    };
  });

  it("is brought into view, each time; one that marks a field leaves it to the field", async () => {
    let mark = false;
    function Plain() {
      const [state, action] = useActionState(async () => ({ ok: false, mark }), null);
      const formRef = useFocusFirstInvalid(state);
      return (
        <form ref={formRef} action={action} noValidate>
          {state ? <p role="alert">You&apos;re signed out, so this wasn&apos;t saved.</p> : null}
          <input aria-label="Name" aria-invalid={state?.mark || undefined} />
          <button>Save</button>
        </form>
      );
    }
    render(<Plain />);
    for (const press of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(shown).toHaveBeenCalledTimes(press));
      expect(shown).toHaveBeenLastCalledWith(screen.getByRole("alert"));
    }
    mark = true;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it("in a sheet too that has no such form", () => {
    const sheet = (saving: boolean, refused: boolean) => (
      <Sheet open onOpenChange={() => {}} title="New label template" dismissible={!saving}>
        {refused ? <p role="alert">A label template with that name already exists.</p> : null}
        <button>Add template</button>
      </Sheet>
    );
    const { rerender } = render(sheet(false, false));
    rerender(sheet(true, false));
    expect(shown).not.toHaveBeenCalled();
    rerender(sheet(false, true));
    expect(shown).toHaveBeenCalledExactlyOnceWith(screen.getByRole("alert"));
  });

  it("a sheet without such a form gives the focus to the field that was marked", () => {
    const sheet = (saving: boolean, refused: boolean) => (
      <Sheet open onOpenChange={() => {}} title="Propose part" dismissible={!saving}>
        {refused ? <p role="alert">Check the highlighted fields.</p> : null}
        <input aria-label="Quantity" />
        <input aria-label="Sale price" aria-invalid={refused || undefined} />
        <button disabled={saving}>Propose</button>
      </Sheet>
    );
    const { rerender } = render(sheet(false, false));
    screen.getByRole("button", { name: "Propose" }).focus();
    rerender(sheet(true, false));
    rerender(sheet(false, true));
    expect(screen.getByLabelText("Sale price")).toHaveFocus();
    expect(shown).not.toHaveBeenCalled();
  });
});

describe("a location's kind", () => {
  beforeEach(() => updateLocation.mockReset());

  it("is not saved as the list's first one after a refused save", async () => {
    updateLocation
      .mockResolvedValueOnce({
        ok: false,
        error: "Check the highlighted fields.",
        fieldErrors: { name: ["Enter a name."] },
        values: { name: "", kind: "workshop", sortOrder: "10" },
      })
      .mockResolvedValueOnce({ ok: true, data: { id: "l1" } });
    render(
      <ToastProvider>
        <EditLocationButton
          location={{ id: "l1", name: "Stand 1", kind: "workshop", sortOrder: 10, active: true }}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit Stand 1" }));
    const name = screen.getByLabelText(/^Name/);
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a name.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Kind/)).toHaveValue("workshop");

    fireEvent.change(name, { target: { value: "Stand 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateLocation).toHaveBeenCalledTimes(2));
    const sent = updateLocation.mock.lastCall![1] as FormData;
    expect(sent.get("name")).toBe("Stand 2");
    expect(sent.get("kind")).toBe("workshop");
  });
});
