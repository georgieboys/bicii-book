// @vitest-environment node
// What a phone downloads is decided by what the "use client" files import,
// however deep: one constant from a module that also holds a zod schema adds
// 30 KB to every visit of that page, and nothing in the code shows it. This
// follows those imports and fails when a heavy module reaches a client file
// that is not on its list.
//
// When it fails, look at the chain it prints, then: move what the client
// file needs into a module without the heavy import (as
// src/lib/form-limits.ts and src/lib/report-range.ts are), or let the server
// render the words and keep only the button in the browser (as
// src/components/domain/today/counter-review-list.tsx does), or, when the
// browser really does that work, add the file here with its reason. An
// import that is only a type must say so (`import type`).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

/**
 * The heavy modules (a package by its name, or a file of ours), and the
 * client files each may reach, with why. "folder/*" is every file directly
 * in it.
 */
const ALLOWED: Record<string, Record<string, string>> = {
  // 30 KB compressed. Forms are validated by their Server Action.
  zod: {
    "src/components/domain/label-settings.tsx":
      "checks a label layout while it is edited, so the preview only shows one that can be saved",
  },
  // 11 KB: the text of every refusal the database can answer with.
  "src/lib/db-errors.ts": {},
  // 3 KB: the generated Constants, every value of every enum. Types are free.
  "src/lib/database.types.ts": {},
  // 12 KB. To only show an amount, let the server format it.
  "decimal.js": {
    "src/components/ui/number-input.tsx": "typed amounts and quantities, and their steppers",
    "src/components/domain/*": "a record's sheets and cards: typed amounts, totals before saving",
    "src/components/domain/adventures/*": "the same, for adventures",
    "src/components/domain/payouts/*": "the same, for payouts",
    "src/components/domain/purchasing/*": "the same, for purchase orders",
    "src/components/domain/shopify/*": "the same, for online orders",
    "src/components/domain/reports/alert-days-control.tsx": "a number field, on Exceptions only",
    "src/app/(customer)/quote/[token]/quote-form.tsx": "adds up the parts a customer accepts",
    "src/app/dev/ui/demos.tsx": "the component gallery, off in production",
  },
  // 120 KB: every barcode format. src/lib/qr-reader.ts takes the four files a
  // QR code needs, each by its own path (which is not this name).
  "@zxing/library": {},
  "@zxing/browser": {},
  // 75 KB: the Supabase client. Its import() starts with a photo button;
  // the queue that asks for it is in the layout of every staff page.
  "@supabase/ssr": {
    "src/lib/supabase/browser.ts": "sends a photo straight to Storage, downloaded only for that",
  },
};

const allows = (entry: string, file: string) =>
  entry.endsWith("/*") ? path.posix.dirname(file) === entry.slice(0, -2) : entry === file;

type Module = { directive: string | undefined; imports: string[]; lazy: string[] };

// A directive comes before any statement; comments may come before it.
const DIRECTIVE = /^(?:\s|\/\/.*\n|\/\*(?:[^*]|\*(?!\/))*\*\/)*"(use \w+)";/;
// Prettier's own layout: a statement starts its line, uses double quotes and
// ends with a semicolon, and only a comment may follow it there.
const FROM = /^(?:import|export)\s+(?:([^"';]*?)\s+from\s+)?"([^"]+)";(?: *\/[/*].*)?$/gm;
// import("x"), but not the type import("x").Name.
const LAZY = /\bimport\("([^"]+)"\)(?!\.[A-Z])/g;

/** Whether any imported name is a value: `type` ones are gone after the build. */
function bringsValues(clause: string | undefined): boolean {
  if (clause === undefined) return true;
  if (/^type\s/.test(clause)) return false;
  return clause
    .replace(/[{}]/g, ",")
    .split(",")
    .some((name) => name.trim() !== "" && !name.trim().startsWith("type "));
}

function parse(source: string): Module {
  return {
    directive: DIRECTIVE.exec(source)?.[1],
    imports: [...source.matchAll(FROM)].filter((m) => bringsValues(m[1])).map((m) => m[2]),
    lazy: [...source.matchAll(LAZY)].map((m) => m[1]),
  };
}

const modules = new Map<string, Module>();
function read(file: string): Module {
  let parsed = modules.get(file);
  if (!parsed) modules.set(file, (parsed = parse(readFileSync(path.join(ROOT, file), "utf8"))));
  return parsed;
}

/** A file of ours as "src/…"; a package's as it is named. */
function resolve(from: string, specifier: string): string {
  const base = specifier.startsWith("@/")
    ? path.posix.join("src", specifier.slice(2))
    : specifier.startsWith(".")
      ? path.posix.join(path.posix.dirname(from), specifier)
      : undefined;
  if (base === undefined) return specifier;
  const file = [".ts", ".tsx", "/index.ts", "/index.tsx", ""]
    .map((ending) => base + ending)
    .find((candidate) => /\.\w+$/.test(candidate) && existsSync(path.join(ROOT, candidate)));
  if (!file) throw new Error(`${from} imports "${specifier}", which is not a file`);
  return file;
}

/** The shortest way from `root` to each module it brings to the browser. */
function reached(root: string): Map<string, string[]> {
  const chains = new Map([[root, [root]]]);
  for (const [file, chain] of chains) {
    if (!file.startsWith("src/") || !/\.tsx?$/.test(file)) continue;
    const { directive, imports } = read(file);
    // The browser only gets a reference to a Server Action.
    if (directive === "use server") continue;
    for (const specifier of imports) {
      const to = resolve(file, specifier);
      if (!chains.has(to)) chains.set(to, [...chain, to]);
    }
  }
  return chains;
}

/**
 * Every root of the browser's code, with what it reaches: the "use client"
 * files, and what they load later with import(), which is a download too.
 */
function clientGraph(): Map<string, Map<string, string[]>> {
  const roots = new Set(
    readdirSync(path.join(ROOT, "src"), { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => path.posix.join("src", name.replaceAll("\\", "/")))
      .filter((file) => read(file).directive === "use client"),
  );
  const graph = new Map<string, Map<string, string[]>>();
  for (const root of roots) {
    const chains = reached(root);
    graph.set(root, chains);
    for (const file of chains.keys()) {
      if (!file.startsWith("src/") || !/\.tsx?$/.test(file)) continue;
      const { directive, lazy } = read(file);
      if (directive === "use server") continue;
      for (const specifier of lazy) {
        const to = resolve(file, specifier);
        if (to.startsWith("src/")) roots.add(to);
        else if (!chains.has(to)) chains.set(to, [...chains.get(file)!, to]);
      }
    }
  }
  return graph;
}

describe("what the client files import", () => {
  const graph = clientGraph();

  it("reads the imports that stay after the build, and only those", () => {
    expect(
      parse(
        [
          '"use client";',
          'import "a";',
          'import { b, type B } from "b";',
          'import c, { type C } from "c";',
          'import * as d from "d";',
          'import type { E } from "e";',
          'import { type F, type G } from "f";',
          'export { h } from "h";',
          "import {",
          "  i,",
          "  type I,",
          '} from "i";',
          'type J = import("j").J;',
          'const k = () => import("k").then((m) => m.K);',
        ].join("\n"),
      ),
    ).toEqual({
      directive: "use client",
      imports: ["a", "b", "c", "d", "h", "i"],
      lazy: ["k"],
    });
  });

  it("reads past comments", () => {
    const source = [
      "// Why this one runs in the browser.",
      "/** And",
      ' * "use server"; is not what it says. */',
      '"use client";',
      'import { a } from "a"; // for the form',
      'import "b"; /* once */',
      '// import { c } from "c";',
    ].join("\n");
    expect(parse(source)).toEqual({ directive: "use client", imports: ["a", "b"], lazy: [] });
    expect(parse('import { a } from "a";\n"use client";').directive).toBeUndefined();
  });

  it("finds the client files and follows them (the check is live)", () => {
    expect(graph.size).toBeGreaterThan(100);
    // Through a component: the settings sheets reach it by their number field.
    expect(graph.get("src/components/domain/schedule-settings.tsx")!.get("decimal.js")).toEqual([
      "src/components/domain/schedule-settings.tsx",
      "src/components/ui/number-input.tsx",
      "src/lib/money.ts",
      "decimal.js",
    ]);
  });

  it.each(Object.keys(ALLOWED))("%s reaches only the client files on its list", (heavy) => {
    const entries = Object.keys(ALLOWED[heavy]);
    const found = [...graph]
      .filter(([, chains]) => chains.has(heavy))
      .map(([file, chains]) => ({ file, chain: chains.get(heavy)!.join(" -> ") }));
    expect(
      found.filter(({ file }) => !entries.some((e) => allows(e, file))).map(({ chain }) => chain),
    ).toEqual([]);
    // An entry nothing needs any more would hide the next one.
    expect(entries.filter((e) => !found.some(({ file }) => allows(e, file)))).toEqual([]);
  });
});
