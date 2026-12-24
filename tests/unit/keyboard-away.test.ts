/** Putting an on-screen keyboard away (src/components/ui/use-keyboard-inset.ts). */
import { afterEach, describe, expect, it, vi } from "vitest";

import { putKeyboardAway } from "@/components/ui/use-keyboard-inset";

function field(): HTMLInputElement {
  const input = document.body.appendChild(document.createElement("input"));
  input.focus();
  return input;
}

/** The screen with the lowest `px` of it covered. */
const cover = (px: number, scale = 1) =>
  vi.stubGlobal("visualViewport", { height: window.innerHeight - px, offsetTop: 0, scale });

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("putKeyboardAway", () => {
  it("leaves the field when a keyboard covers the screen", () => {
    cover(300);
    const input = field();
    putKeyboardAway(input);
    expect(input).not.toHaveFocus();
  });

  it.each([
    ["with a real keyboard", 0, 1],
    ["with an iPad's bar of shortcuts", 69, 1],
    ["zoomed in", 300, 2],
  ])("keeps the focus %s", (_when, px, scale) => {
    cover(px, scale);
    const input = field();
    putKeyboardAway(input);
    expect(input).toHaveFocus();
  });

  it("leaves another field alone", () => {
    cover(300);
    const first = field();
    const second = field();
    putKeyboardAway(first);
    expect(second).toHaveFocus();
  });
});
