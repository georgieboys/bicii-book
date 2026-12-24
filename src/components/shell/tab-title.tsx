"use client";

import { useLayoutEffect } from "react";

/**
 * Names the browser tab after the record on screen ("J-000123 Giant TCR"),
 * so that open tabs and the history can be told apart. Never a customer's
 * name: the history of a shared iPad would show it.
 *
 * Not `generateMetadata`: Next runs that for a link it only fetches ahead,
 * which would read every record a list links to in full. The page has read
 * its record already; this only passes the name on. Next puts the page's
 * own title back whenever the page is read again (after a save), hence the
 * observer; it stops in the same commit that leaves the page.
 */
export function TabTitle({ children }: { children: string }) {
  // As document.title gives it back: single spaces, none at the ends.
  const title = `${children} · BICII Admin`.replace(/\s+/g, " ").trim();
  useLayoutEffect(() => {
    const name = () => {
      if (document.title !== title) document.title = title;
    };
    name();
    const observer = new MutationObserver(name);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
  return null;
}
