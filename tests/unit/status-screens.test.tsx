/**
 * The error, not-found, no-access and signed-out screens. Every page loads
 * their scripts, shown or not, so they must not bring next/link or
 * next/image along; and the ones that show inside the staff shell must not
 * reload it, or photos still uploading are lost.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/app/(auth)/login/actions", () => ({ signOut: vi.fn() }));

import ErrorPage from "@/app/error";
import Forbidden from "@/app/forbidden";
import NotFound from "@/app/not-found";
import Unauthorized from "@/app/unauthorized";

beforeEach(() => push.mockReset());

/** Clicks the link; true when it is left to the browser (a full load, a new tab). */
function leftToBrowser(link: HTMLElement, init: MouseEventInit = {}): boolean {
  let left = false;
  const look = (e: Event) => {
    left = !e.defaultPrevented;
    e.preventDefault(); // jsdom cannot navigate
  };
  window.addEventListener("click", look, { once: true });
  fireEvent.click(link, init);
  return left;
}

describe("the ways out of a status screen", () => {
  it.each([
    ["not found", () => <NotFound />],
    ["no access", () => <Forbidden />],
  ])("%s goes to Today through the router, which keeps the shell", (_name, screenOf) => {
    render(screenOf());
    const link = screen.getByRole("link", { name: "Go to Today" });
    expect(link).toHaveAttribute("href", "/");
    expect(leftToBrowser(link)).toBe(false);
    expect(push).toHaveBeenCalledExactlyOnceWith("/");
  });

  it("leaves a tap that asks for a new tab or window to the browser", () => {
    render(<NotFound />);
    const link = screen.getByRole("link", { name: "Go to Today" });
    for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) {
      expect(leftToBrowser(link, { [key]: true })).toBe(true);
    }
    expect(push).not.toHaveBeenCalled();
  });

  it("the error screen outside the shell and the signed-out screen load the page afresh", () => {
    render(<ErrorPage error={Object.assign(new Error("x"), { digest: "d-1" })} retry={vi.fn()} />);
    expect(screen.getByText("d-1")).toBeInTheDocument();
    const today = screen.getByRole("link", { name: "Go to Today" });
    expect(today).toHaveAttribute("href", "/");
    expect(leftToBrowser(today)).toBe(true);

    render(<Unauthorized />);
    const signIn = screen.getByRole("link", { name: "Sign in" });
    expect(signIn).toHaveAttribute("href", "/login");
    expect(leftToBrowser(signIn)).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it("Reload this page renders it again", () => {
    const retry = vi.fn();
    render(<ErrorPage error={new Error("x")} retry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Reload this page" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

const ROOT = join(__dirname, "..", "..");

/** The project file an import names, or null for a package. */
function resolveImport(from: string, name: string): string | null {
  const base = name.startsWith("@/")
    ? join(ROOT, "src", name.slice(2))
    : name.startsWith(".")
      ? join(dirname(from), name)
      : null;
  if (!base) return null;
  const found = [base, `${base}.ts`, `${base}.tsx`].find((p) => /\.\w+$/.test(p) && existsSync(p));
  if (!found) throw new Error(`Cannot resolve ${name} from ${relative(ROOT, from)}`);
  return found;
}

/** Every package a file's scripts bring to the browser, through its imports. */
function packagesOf(entry: string): Set<string> {
  const packages = new Set<string>();
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || !/\.tsx?$/.test(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    // A Server Action's code stays on the server; the browser gets its id.
    if (/^\s*["']use server["']/.test(source)) return;
    for (const [, name] of source.matchAll(
      /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm,
    )) {
      const local = resolveImport(file, name);
      if (local) visit(local);
      else packages.add(name);
    }
  };
  visit(join(ROOT, entry));
  return packages;
}

describe("the scripts every page loads for these screens", () => {
  it.each([
    "src/app/error.tsx",
    "src/app/forbidden.tsx",
    "src/app/global-error.tsx",
    "src/app/not-found.tsx",
    "src/app/unauthorized.tsx",
    "src/app/(customer)/error.tsx",
  ])("%s brings no second copy of next/link or next/image", (entry) => {
    const packages = packagesOf(entry);
    expect([...packages].filter((p) => p === "next/link" || p === "next/image")).toEqual([]);
  });

  it("would notice one (the check is live)", () => {
    expect(packagesOf("src/components/ui/page-nav.tsx")).toContain("next/link");
    expect(packagesOf("src/app/forbidden.tsx")).toContain("react-dom");
  });
});
