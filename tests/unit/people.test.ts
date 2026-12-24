// @vitest-environment node
import { describe, expect, it } from "vitest";

import { contactKey, customerFromSearch, customerLabel, mailtoHref, telHref } from "@/lib/people";

describe("customerLabel (mirrors private.customer_label)", () => {
  it("prefers the display name, then first + last", () => {
    expect(
      customerLabel({ displayName: "Tan Wei Ming", firstName: "Wei Ming", lastName: "Tan" }),
    ).toBe("Tan Wei Ming");
    expect(customerLabel({ firstName: "Priya", lastName: "Ramasamy" })).toBe("Priya Ramasamy");
  });

  it("falls back to either name, then email, then phone", () => {
    expect(customerLabel({ firstName: "Priya" })).toBe("Priya");
    expect(customerLabel({ lastName: "Ong", email: "d@example.com" })).toBe("Ong");
    expect(customerLabel({ email: "d@example.com", phone: "+65 9000 0000" })).toBe("d@example.com");
    expect(customerLabel({ phone: "+65 9000 0000" })).toBe("+65 9000 0000");
    expect(customerLabel({})).toBe("Customer");
  });

  it("treats blank values as missing", () => {
    expect(customerLabel({ displayName: "  ", firstName: " Chloe ", lastName: "" })).toBe("Chloe");
  });
});

describe("telHref", () => {
  it("keeps a leading + and the digits", () => {
    expect(telHref("+65 9123 4567")).toBe("tel:+6591234567");
    expect(telHref("(65) 9123-4567")).toBe("tel:6591234567");
  });

  it("is null when there is nothing to dial", () => {
    expect(telHref("ask at desk")).toBeNull();
    expect(telHref("12")).toBeNull();
    expect(telHref(null)).toBeNull();
  });
});

describe("mailtoHref", () => {
  it("links an address and nothing else", () => {
    expect(mailtoHref(" chloe.lim@example.com ")).toBe("mailto:chloe.lim@example.com");
    expect(mailtoHref("not an email")).toBeNull();
    expect(mailtoHref(undefined)).toBeNull();
  });
});

describe("contactKey (whether two phone numbers or addresses are the same)", () => {
  it.each([
    // With and without the country code, however it is spaced.
    ["+65 9123 4567", "91234567"],
    ["91234567", "91234567"],
    ["(65) 9123-4567", "91234567"],
    // Not yet a number.
    ["9123 456", null],
    ["", null],
    [" Seng@Example.com ", "seng@example.com"],
    // Not yet an address, and never taken for the number it starts with.
    ["12345678@qq", null],
    ["12345678@qq.com", "12345678@qq.com"],
  ])("%s", (typed, key) => {
    expect(contactKey(typed)).toBe(key);
  });
});

describe("customerFromSearch (the search that found nobody starts the new customer)", () => {
  it.each([
    ["Priya Nair", { firstName: "Priya", lastName: "Nair" }],
    ["  priya   nair ", { firstName: "Priya", lastName: "Nair" }],
    ["anne-marie o'brien", { firstName: "Anne-Marie", lastName: "O'Brien" }],
    // Which part is the family name, staff decide.
    ["Tan Wei Ming", { firstName: "Tan Wei Ming" }],
    ["Ana", { firstName: "Ana" }],
    ["陈伟明", { firstName: "陈伟明" }],
    ["+65 9123 4567", { phone: "+65 9123 4567" }],
    ["91234567", { phone: "91234567" }],
    ["ana@example.com", { email: "ana@example.com" }],
    // A bike's number or serial, or half a phone number, is nobody's name.
    ["B-000123", {}],
    ["WSBC0123A", {}],
    ["9123", {}],
    ["", {}],
  ])("%s", (typed, start) => {
    expect(customerFromSearch(typed)).toEqual(start);
  });
});
