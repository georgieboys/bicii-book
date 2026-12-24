"use client";

import { useEffect, useRef } from "react";

/**
 * The cards of a draft are saved one by one, but published together, and a
 * published version is locked. So Publish first saves what is typed on a
 * card and not saved yet.
 */
export type DraftCard = {
  /** Something typed or chosen that is not saved. */
  unsaved: () => boolean;
  /** Saves it onto the draft as of `version`: the draft's new version, or why not. */
  save: (version: number) => Promise<{ version: number } | { refusal: string }>;
};

const cards = new Set<{ current: DraftCard }>();

/** Tells Publish about a card of the draft; the page's order is the order they are saved in. */
export function useDraftCard(card: DraftCard) {
  const latest = useRef(card);
  useEffect(() => {
    latest.current = card;
  });
  useEffect(() => {
    cards.add(latest);
    return () => {
      cards.delete(latest);
    };
  }, []);
}

export const draftIsSaved = () => [...cards].every((card) => !card.current.unsaved());

/** Saves every card with something unsaved; null, or the words of the first refusal. */
export async function saveDraftCards(version: number): Promise<string | null> {
  let at = version;
  for (const card of [...cards]) {
    if (!card.current.unsaved()) continue;
    const result = await card.current.save(at);
    if ("refusal" in result) return result.refusal;
    at = result.version;
  }
  return null;
}

/** Whether a field of the form differs from what it was given. */
export function isChanged(form: HTMLFormElement): boolean {
  return [...form.elements].some((field) => {
    if (field instanceof HTMLSelectElement) {
      return [...field.options].some((option) => option.selected !== option.defaultSelected);
    }
    if (field instanceof HTMLInputElement && field.type === "checkbox") {
      return field.checked !== field.defaultChecked;
    }
    return (
      (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
      field.type !== "hidden" &&
      field.value !== field.defaultValue
    );
  });
}
