"use client";

import { useEffect, useRef } from "react";

/** One function for every form, so that adding it to the same form again does nothing. */
const keepEntries = (e: Event) => e.preventDefault();

/**
 * After a refused save: the first field it marks takes the focus. One that
 * marks none (signed out, no connection) is brought into view: it stands at
 * the top, and the button that led to it at the foot.
 */
export function showRefusal(within: HTMLElement | null) {
  const marked = within?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (marked) marked.focus();
  else within?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: "nearest" });
}

/**
 * For a form with an action: pass the action's state, attach the ref to the
 * <form>.
 *
 * After a refusal the focus goes to the first invalid control (Field marks
 * it aria-invalid), so keyboard and screen-reader users land on what needs
 * fixing. One that marks no field is brought into view.
 *
 * And the form stays as it was filled in. React resets a form after every
 * action, a refused one too: a list then showed its first option and a tick
 * where it stood when the form opened, whatever their state said, and the
 * next press saved that ("Shop floor" for a workshop location). React's own
 * onReset does not run for that reset, so this listens on the element.
 */
export function useFocusFirstInvalid<T extends { ok: boolean } | null>(state: T) {
  const formRef = useRef<HTMLFormElement>(null);
  // After every render: a form that was mounted again is another element.
  useEffect(() => {
    formRef.current?.addEventListener("reset", keepEntries);
  });
  useEffect(() => {
    if (state && !state.ok) showRefusal(formRef.current);
  }, [state]);
  return formRef;
}
