/**
 * How a customer is named and reached on screen. Pure: safe in Client
 * Components and unit tests.
 */

export type CustomerName = {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  email?: string | null;
  phone?: string | null;
};

const clean = (value: string | null | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/**
 * The name to show for a customer. Mirrors private.customer_label (the
 * customers migration), which staff_search uses for its titles: display
 * name, else first + last, else either, else email, else phone.
 */
export function customerLabel(c: CustomerName): string {
  const first = clean(c.firstName);
  const last = clean(c.lastName);
  return (
    clean(c.displayName) ??
    (first && last ? `${first} ${last}` : null) ??
    first ??
    last ??
    clean(c.email) ??
    clean(c.phone) ??
    "Customer"
  );
}

/**
 * A `tel:` link for a phone number as staff typed it ("+65 9123 4567"),
 * keeping only a leading + and the digits; null when there are too few
 * digits to dial.
 */
export function telHref(phone: string | null | undefined): string | null {
  const raw = phone?.trim() ?? "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 3) return null;
  return `tel:${raw.startsWith("+") ? "+" : ""}${digits}`;
}

/** A `mailto:` link, or null for anything that is not an address. */
export function mailtoHref(email: string | null | undefined): string | null {
  const raw = email?.trim() ?? "";
  if (!/^[^@\s]+@[^@\s]+$/.test(raw)) return null;
  return `mailto:${raw}`;
}

/**
 * What makes two contact details the same: a whole email address, whatever
 * its capitals, or a phone number's last eight digits, with or without the
 * country code. Null while it is less than that.
 */
export function contactKey(typed: string): string | null {
  const text = typed.trim().toLowerCase();
  if (text.includes("@")) return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text) ? text : null;
  const digits = text.replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(-8) : null;
}

/** "priya nair", typed into a search box on a phone, is Priya Nair. */
const asName = (text: string) =>
  text === text.toLowerCase() ? text.replace(/(^|[\s'-])(\p{L})/gu, (m) => m.toUpperCase()) : text;

/**
 * What staff typed to find a customer, as the start of a new one: an email
 * address, a phone number or a name. Only two words are split into a first
 * and a last name: which part of "Tan Wei Ming" is which, staff decide.
 * Anything else with a digit in it (a serial or a B- number) is nobody's
 * name, and gives nothing.
 */
export function customerFromSearch(
  typed: string,
): Pick<CustomerName, "firstName" | "lastName" | "email" | "phone"> {
  const text = typed.trim().replace(/\s+/g, " ");
  if (text.includes("@")) return { email: text };
  if (/^\+?[\d\s().-]+$/.test(text) && text.replace(/\D/g, "").length >= 6) return { phone: text };
  if (text === "" || /\d/.test(text)) return {};
  const words = asName(text).split(" ");
  return words.length === 2
    ? { firstName: words[0], lastName: words[1] }
    : { firstName: words.join(" ") };
}
