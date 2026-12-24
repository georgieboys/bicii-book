"use client";

import { createContext, type RefObject } from "react";

/**
 * The body of the Sheet around this component, or null outside one. The
 * body is a clipping scroll container (overflow-y-auto above a sticky
 * footer), so an absolutely positioned popup there adds no height and opens
 * into hidden scroll space behind the footer when the sheet is short.
 * Popups read this and take space in the flow instead, which the body then
 * scrolls (SearchPicker's results).
 */
export const SheetBodyContext = createContext<RefObject<HTMLElement | null> | null>(null);
