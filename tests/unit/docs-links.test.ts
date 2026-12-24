// @vitest-environment node
/**
 * Links from screens to the runbook (src/lib/docs-links.ts): the
 * repository's current address, never the one it moved from. And the
 * documents' links to each other: a heading that is renamed leaves none
 * of them behind.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { REPOSITORY_URL, runbookHref } from "@/lib/docs-links";

describe("runbookHref", () => {
  it("points at docs/RUNBOOK.md on main in georgieboys/bicii-book", () => {
    expect(REPOSITORY_URL).toBe("https://github.com/georgieboys/bicii-book");
    expect(runbookHref("stripe-payments")).toBe(
      "https://github.com/georgieboys/bicii-book/blob/main/docs/RUNBOOK.md#stripe-payments",
    );
  });

  it("links only to headings the runbook has", () => {
    const anchors = headings(join(process.cwd(), "docs/RUNBOOK.md"));
    for (const anchor of ["stripe-payments", "shopify"]) expect(anchors, anchor).toContain(anchor);
  });
});

/** A document without its code blocks. */
const prose = (file: string) => readFileSync(file, "utf8").replace(/^```[\s\S]*?^```/gm, "");

/** The anchors GitHub gives a document's headings. */
function headings(file: string): Set<string> {
  const anchors = new Set<string>();
  for (const [, heading] of prose(file).matchAll(/^#{1,6} (.+)$/gm)) {
    const anchor = heading
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    let unique = anchor;
    for (let n = 1; anchors.has(unique); n++) unique = `${anchor}-${n}`;
    anchors.add(unique);
  }
  return anchors;
}

it("every link from one document to another finds its file and its heading", () => {
  const root = process.cwd();
  const files = [
    "README.md",
    "NOW.md",
    "AGENTS.md",
    ...readdirSync(join(root, "docs"), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(".md"))
      .map((f) => join("docs", f)),
  ];
  const known = new Map<string, Set<string>>();
  const dead: string[] = [];
  for (const file of files) {
    for (const [, href] of prose(join(root, file)).matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(href)) continue;
      const [path, anchor] = href.split("#");
      const target = path ? join(root, dirname(file), path) : join(root, file);
      if (!existsSync(target)) dead.push(`${file}: ${href}`);
      else if (anchor && target.endsWith(".md")) {
        if (!known.has(target)) known.set(target, headings(target));
        if (!known.get(target)!.has(anchor)) dead.push(`${file}: ${href}`);
      }
    }
  }
  expect(files.length).toBeGreaterThan(20);
  expect(dead).toEqual([]);
});
