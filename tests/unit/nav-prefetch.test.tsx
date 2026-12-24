/**
 * What the menus fetch ahead. Fetching a page before it is asked for only
 * brings its loading.tsx, and several pages have none on purpose (DESIGN.md
 * "Loading"): for those the request is wasted, on every screen. The flags
 * are held against the files, so a loading.tsx that is added or removed
 * later cannot leave one behind.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { render, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, prefetch, children }: ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/jobs", useRouter: () => ({}) }));
vi.mock("@/lib/auth/session", () => ({ requireStaff: async () => ({ role: "admin" }) }));
vi.mock("@/components/domain/photo-uploads", () => ({ UnsavedPhotos: () => null }));

import MorePage from "@/app/(staff)/more/page";
import { AdventuresSectionNav } from "@/components/domain/adventures/section-nav";
import { PurchasingNav } from "@/components/domain/purchasing/purchasing-nav";
import { AppHeader } from "@/components/shell/app-header";
import { MORE_ITEMS, TABS } from "@/components/shell/nav";
import { SideRail } from "@/components/shell/side-rail";
import { TabBar } from "@/components/shell/tab-bar";

const STAFF = path.resolve(__dirname, "../../src/app/(staff)");

/** Each page's address, and the folders down to it ("(browse)" is not in the address). */
const PAGES = new Map(
  readdirSync(STAFF, { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => file.split(path.sep).slice(0, -1))
    .map((folders) => [`/${folders.filter((f) => !f.startsWith("(")).join("/")}`, folders]),
);

/** Whether a loading.tsx shows for the page: in its own folder or in one above. */
function hasLoading(href: string): boolean {
  const folders = PAGES.get(href);
  if (!folders) throw new Error(`No page at ${href}`);
  for (let depth = folders.length; depth >= 0; depth--) {
    if (existsSync(path.join(STAFF, ...folders.slice(0, depth), "loading.tsx"))) return true;
  }
  return false;
}

/** A link's opening tag, as the source has it. */
const LINK = /<(?:TapLink|ButtonLink|RowLink|Link)\b(?:[^>]|=>)*>/g;

describe("what the menus fetch ahead", () => {
  it("knows both kinds of page", () => {
    expect(hasLoading("/jobs")).toBe(true);
    expect(hasLoading("/purchasing")).toBe(true); // in the (browse) group
    expect(hasLoading("/")).toBe(false);
    expect(hasLoading("/settings")).toBe(false);
  });

  it.each([...TABS, ...MORE_ITEMS])("nav.ts, $label", ({ href, prefetch }) => {
    expect(prefetch).toBe(hasLoading(href) ? undefined : false);
  });

  it.each<[string, () => ReactNode | Promise<ReactNode>]>([
    ["the tab bar", () => <TabBar />],
    ["the side rail and its mark", () => <SideRail role="admin" />],
    ["the header's mark", () => <AppHeader profile={null} />],
    ["More", () => MorePage()],
    ["Purchasing's sections", () => <PurchasingNav canReorder />],
    ["Adventures' sections", () => <AdventuresSectionNav current="/adventures" />],
  ])("%s: exactly the pages with a loading.tsx", async (_name, menu) => {
    render(await menu());
    for (const link of screen.getAllByRole("link")) {
      const href = link.getAttribute("href")!;
      expect(link.dataset.prefetch !== "false", href).toBe(hasLoading(href));
    }
  });
});

// The page is open, so its loading screen does not show again. The shared
// controls are rendered in tap-feedback.test.tsx; these links stand in the
// pages' own files.
it("a page's links to itself, for another month or search, are never fetched ahead", () => {
  const links = [...PAGES].flatMap(([address, folders]) => {
    const folder = path.join(STAFF, ...folders);
    return readdirSync(folder)
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) => readFileSync(path.join(folder, file), "utf8").match(LINK) ?? [])
      .filter((link) => link.includes(`href={\`${address}?`));
  });
  expect(links.join()).toContain("/my-pay?month="); // the scan does find them
  for (const link of links) expect(link).toContain("prefetch={false}");
});
