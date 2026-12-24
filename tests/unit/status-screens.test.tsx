/**
 * The error, not-found, no-access and signed-out screens. Every page loads
 * their scripts, shown or not, so they must not bring next/link or
 * next/image along; and the ones that show inside the staff shell must not
 * reload it, or photos still uploading are lost. For the same reason the
 * shell's own reads must not take it down when they fail.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { forbidden, redirect } from "next/navigation";
import { Suspense, use, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const refresh = vi.fn();
let address = "/jobs";
/** Opens an address, for the hooks and for the window alike. */
function goTo(to: string) {
  address = to;
  window.history.replaceState(null, "", to);
}
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh }),
  usePathname: () => address.split("?")[0],
  useSearchParams: () => new URLSearchParams(address.split("?")[1]),
}));
vi.mock("@/app/(auth)/login/actions", () => ({ signOut: vi.fn() }));
const readStaff = vi.fn();
vi.mock("@/lib/auth/session", () => ({
  getStaff: async () => readStaff(),
  requireStaff: async () => readStaff(),
}));

import StaffError from "@/app/(staff)/error";
import ErrorPage from "@/app/error";
import Forbidden from "@/app/forbidden";
import NotFound from "@/app/not-found";
import Unauthorized from "@/app/unauthorized";
import { ProfileChip } from "@/components/shell/profile-chip";
import { StaffSideRail } from "@/components/shell/staff-side-rail";

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  readStaff.mockReset();
  goTo("/jobs");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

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

  // Next keeps the screen up until the path changes, so the router could not
  // take away a 403 that stands on Today: someone switched off, and on again.
  it.each(["/", "/#main"])("no access at %s: Today is loaded afresh", (at) => {
    goTo(at);
    render(<Forbidden />);
    expect(leftToBrowser(screen.getByRole("link", { name: "Go to Today" }))).toBe(true);
    expect(push).not.toHaveBeenCalled();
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

describe("a staff page that failed", () => {
  const error = Object.assign(new Error("x"), { digest: "d-2" });
  const reset = vi.fn();
  beforeEach(() => reset.mockReset());

  it("says what the error screen of the root says", () => {
    const read = (page: ReactNode) => {
      const { container, unmount } = render(page);
      const words = [...container.querySelectorAll("p, h1")].map((el) => el.textContent);
      unmount();
      return words;
    };
    const words = read(<StaffError error={error} retry={vi.fn()} reset={reset} />);
    expect(words).toContain("Something went wrong");
    expect(words).toContain("Reference: d-2");
    expect(words).toEqual(read(<ErrorPage error={error} retry={vi.fn()} />));
  });

  it("Try again asks for the page again and shows that it waits", async () => {
    let answer = () => {};
    const retry = vi.fn();
    function Page() {
      const [page, setPage] = useState<Promise<void> | null>(null);
      if (page) use(page);
      return (
        <StaffError
          error={error}
          retry={() => {
            retry();
            setPage(new Promise((resolve) => (answer = resolve)));
          }}
          reset={reset}
        />
      );
    }
    render(
      <Suspense fallback="The shell is gone">
        <Page />
      </Suspense>,
    );
    const button = screen.getByRole("button", { name: "Try again" });
    await act(async () => fireEvent.click(button));
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    // Pressed twice, it asks once.
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
    // Failed again: it can be pressed again.
    await act(async () => answer());
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button).toBeEnabled();
    expect(reset).not.toHaveBeenCalled();
  });

  it("another filter of the same page takes it away, and so does the way back", () => {
    goTo("/jobs?view=mine");
    const page = () => <StaffError error={error} retry={vi.fn()} reset={reset} />;
    const { rerender } = render(page());
    rerender(page());
    expect(reset).not.toHaveBeenCalled();
    goTo("/jobs");
    rerender(page());
    expect(reset).toHaveBeenCalledTimes(1);
    rerender(page());
    expect(reset).toHaveBeenCalledTimes(1);
    goTo("/jobs?view=mine");
    rerender(page());
    expect(reset).toHaveBeenCalledTimes(2);
  });

  it("its own menu entry, tapped again, asks for the page again", async () => {
    const retry = vi.fn();
    render(
      // As next/link does: the browser does not follow it.
      <nav onClick={(e) => e.preventDefault()}>
        <a href={window.location.href}>
          <b>This page</b>
        </a>
        <a href="/inventory">Another page</a>
        <StaffError error={error} retry={retry} reset={reset} />
      </nav>,
    );
    fireEvent.click(screen.getByText("Another page"));
    fireEvent.click(screen.getByRole("heading"));
    expect(retry).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByText("This page")));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["/jobs", true],
    ["/?day=2026-12-01", true],
    ["/", false], // Today itself failed: Try again is the way
  ])("at %s, Go to Today through the router: %s", (at, offered) => {
    goTo(at);
    render(<StaffError error={error} retry={vi.fn()} reset={reset} />);
    const today = screen.queryByRole("link", { name: "Go to Today" });
    expect(today !== null).toBe(offered);
    if (!today) return;
    expect(today).toHaveAttribute("href", "/");
    expect(leftToBrowser(today)).toBe(false);
    expect(push).toHaveBeenCalledExactlyOnceWith("/");
  });
});

describe("the shell's own reads", () => {
  it("one that fails leaves the chip empty and the rail without the admin's entries", async () => {
    readStaff.mockRejectedValue(new Error("my_staff_profile failed"));
    render(await ProfileChip());
    expect(screen.queryByRole("link")).toBeNull();
    expect((await StaffSideRail()).props).toEqual({ role: null });
  });

  // The layout is not rendered again for the next page, so nothing else
  // would bring the chip and the entries back before a reload.
  it("one that failed is made again with the next page, once for each", async () => {
    readStaff.mockRejectedValue(new Error("my_staff_profile failed"));
    const { rerender } = render(await ProfileChip());
    const move = async (to: string) => {
      goTo(to);
      rerender(await ProfileChip());
      rerender(await ProfileChip());
    };
    await move("/jobs?view=mine");
    expect(refresh).not.toHaveBeenCalled();
    await move("/bikes");
    expect(refresh).toHaveBeenCalledTimes(1);
    await move("/customers");
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("one that answers shows who is signed in", async () => {
    readStaff.mockResolvedValue({ displayName: "Ada Admin", role: "admin", active: true });
    expect((await ProfileChip()).props).toMatchObject({ "aria-label": "Your profile: Ada Admin" });
    expect((await StaffSideRail()).props).toEqual({ role: "admin" });
  });

  it.each([
    ["the way to sign-in", () => redirect("/login"), /^NEXT_REDIRECT/],
    ["the 403", () => forbidden(), /^NEXT_HTTP_ERROR_FALLBACK;403$/],
  ])("%s still goes through", async (_name, refuse, digest) => {
    vi.stubEnv("__NEXT_EXPERIMENTAL_AUTH_INTERRUPTS", "true");
    readStaff.mockImplementation(refuse);
    await expect(ProfileChip()).rejects.toMatchObject({ digest: expect.stringMatching(digest) });
    await expect(StaffSideRail()).rejects.toMatchObject({ digest: expect.stringMatching(digest) });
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
    "src/app/(staff)/error.tsx",
  ])("%s brings no second copy of next/link or next/image", (entry) => {
    const packages = packagesOf(entry);
    expect([...packages].filter((p) => p === "next/link" || p === "next/image")).toEqual([]);
  });

  it("would notice one (the check is live)", () => {
    expect(packagesOf("src/components/ui/page-nav.tsx")).toContain("next/link");
    expect(packagesOf("src/app/forbidden.tsx")).toContain("react-dom");
  });
});
