/**
 * What Return does in a form that records something: it goes on to the next
 * text field and, from the last one, to the button that saves. It never
 * saves by itself: on a phone Return lies under the thumb that types, and the
 * browser would submit the form with it, half filled in or not looked at.
 * Pressed again on the button, it saves.
 */

/** Inputs in which nothing is typed. */
const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Of those, the ones on which Return does something of its own. */
const PRESSED = new Set(["button", "color", "file", "image", "reset", "submit"]);

/** The words this file puts on a phone's Return key. */
const OURS = new Set(["next", "done"]);

export const isTyped = (el: Element) =>
  el instanceof HTMLTextAreaElement
    ? !el.disabled && !el.readOnly
    : el instanceof HTMLInputElement && !NOT_TYPED.has(el.type) && !el.disabled && !el.readOnly;

/** Out of sight, where no field can take the focus. */
const FOLDED = "[hidden], details:not([open])";

/** The next field to type in after `from`: in its own form, or else in `scope`. */
function nextField(from: HTMLInputElement, scope: HTMLElement): HTMLElement | null {
  const all = [...(from.form?.elements ?? scope.querySelectorAll("input, textarea"))];
  const rest = all.slice(all.indexOf(from) + 1);
  return (rest.find((el) => isTyped(el) && !el.closest(FOLDED)) as HTMLElement) ?? null;
}

const hintOf = (field: HTMLElement) => field.getAttribute("enterkeyhint") ?? "";

/** Says on a phone's Return key where it goes. Call before the keyboard shows. */
export function hintReturn(field: EventTarget | null, scope: HTMLElement): void {
  if (!(field instanceof HTMLInputElement) || !isTyped(field)) return;
  const hint = hintOf(field);
  // A search box, or a field that says itself what Return does there.
  if (hint !== "" && !OURS.has(hint)) return;
  field.setAttribute("enterkeyhint", nextField(field, scope) ? "next" : "done");
}

/**
 * Handles Return pressed in one of `scope`'s inputs (a text area keeps it for
 * a new line). `commit` is the button that saves where the inputs are in no
 * form. Listen where the fields' own handlers have run before: a picker takes
 * the key while it has something to look up or to choose.
 */
export function returnMovesOn(
  e: KeyboardEvent,
  scope: HTMLElement,
  commit?: () => HTMLElement | null | undefined,
): void {
  if (e.key !== "Enter" || e.defaultPrevented) return;
  // Still the input method's key; 229 is all Safari says of the last one.
  if (e.isComposing || e.keyCode === 229) return;
  const field = e.target;
  if (!(field instanceof HTMLInputElement) || !scope.contains(field) || PRESSED.has(field.type))
    return;
  const hint = hintOf(field);
  if (hint !== "" && !OURS.has(hint) && field.getAttribute("role") !== "combobox") return;
  e.preventDefault();
  if (e.repeat) return;
  const next = nextField(field, scope);
  if (next) {
    hintReturn(next, scope);
    next.focus();
    return;
  }
  const submit = [...(field.form?.elements ?? [])].find(
    (el) => el instanceof HTMLButtonElement && el.type === "submit",
  );
  const button = (submit as HTMLElement | undefined) ?? commit?.();
  if (button && !button.hasAttribute("disabled")) button.focus();
  // Nothing to press yet: the keyboard goes away, so what is missing shows.
  else field.blur();
}
