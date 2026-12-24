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
  /** A save is under way, or answered while the page is still being read again. */
  saving: boolean;
  /**
   * Saves it onto the draft as of `version`. While it is `saving`, that save
   * is the answer: a second one would be refused, as somebody else's change.
   */
  save: (version: number) => Promise<DraftSave>;
};

/** The draft's new version, or why it was not saved. */
export type DraftSave = { version: number } | { refusal: string };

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

const toSave = (card: { current: DraftCard }) => card.current.saving || card.current.unsaved();

export const draftIsSaved = () => ![...cards].some(toSave);

/** Saves every card with something unsaved: the version the draft then has, or the first refusal. */
export async function saveDraftCards(version: number): Promise<DraftSave> {
  let at = version;
  // The one being saved first: the others go onto the version it makes.
  const order = [...cards].sort((a, b) => Number(b.current.saving) - Number(a.current.saving));
  for (const card of order) {
    if (!toSave(card)) continue;
    const result = await card.current.save(at);
    if ("refusal" in result) return result;
    at = result.version;
  }
  return { version: at };
}

/** A form sends a line break as CR LF; a textarea that is given one gives back LF. */
const sameBreaks = (text: string) => text.replaceAll("\r\n", "\n");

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
      sameBreaks(field.value) !== sameBreaks(field.defaultValue)
    );
  });
}
