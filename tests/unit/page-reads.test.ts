// @vitest-environment node
// A staff page does not wait for the staff check before it reads: that wait
// is one more trip to the database on every tap (ADR-031). It hands its
// first reads to requireStaffWith(), or starts them with early() before the
// guard. Both keep the guard's answer first, and the database checks every
// read for itself. This names the staff pages that do neither.
//
// When it fails for a new page: start what the page reads beside the guard,
// as its neighbours do, or, when it reads nothing, add it below.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const APP = path.resolve(__dirname, "../../src/app");

/** The staff pages that read nothing but who is signed in. */
const READ_NOTHING = [
  "(staff)/more",
  "(staff)/settings",
  "(staff)/settings/install",
  "(staff)/settings/profile",
  "(staff)/settings/staff/new",
];

const pages = ["(staff)", "(print)"].flatMap((group) =>
  readdirSync(path.join(APP, group), { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => path.posix.join(group, path.dirname(file.split(path.sep).join("/")))),
);

describe("staff pages start reading beside the staff check", () => {
  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThan(60);
    expect(pages).toEqual(expect.arrayContaining(READ_NOTHING));
  });

  it.each(pages)("%s", (page) => {
    const source = readFileSync(path.join(APP, page, "page.tsx"), "utf8");
    const beside = /\b(?:requireStaffWith|early)\(/.test(source);
    expect(beside, "reads beside the guard").toBe(!READ_NOTHING.includes(page));
  });
});
