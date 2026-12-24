"use client";

import { useLayoutEffect } from "react";

/**
 * Brings the card that the address names (`#receipts`) into view, on a page
 * with a loading.tsx. Next looks for it as soon as the loading screen
 * stands, does not find it and gives up (InnerScrollHandler, next 16.4), so
 * the page would open at its top; this looks again once the page is there.
 */
export function ScrollToHash() {
  useLayoutEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
  }, []);
  return null;
}
