/**
 * A tap answers at once, also where no loading.tsx takes over: every link
 * that is a control marks itself while the page it opens is on its way, and
 * what moves with router.push (Today's date form, a short ID in the header,
 * Go to Today) waits in a transition and shows it.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Suspense, use, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What next/link tells the mark: whether its link was tapped and still waits. */
let waiting = false;
vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch,
    className,
    children,
    "aria-label": label,
    "aria-current": current,
  }: ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a
      href={href}
      data-prefetch={String(prefetch)}
      className={className}
      aria-label={label}
      aria-current={current}
    >
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: waiting }),
}));

/** A router that answers when told to (see Shell). */
let open: (href: string) => void;
let answer: () => void;
const opened: string[] = [];
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: (href: string) => open(href) }),
}));

import { RecentSearches } from "@/app/(staff)/search/recent-searches";
import { AdventuresSectionNav } from "@/components/domain/adventures/section-nav";
import { AppointmentWeekStrip } from "@/components/domain/appointments/appointment-list";
import { ArchivedFilter } from "@/components/domain/list-filter";
import { PurchasingNav } from "@/components/domain/purchasing/purchasing-nav";
import { BreakdownView, DimensionStrip } from "@/components/domain/reports/report-sections";
import { DayNavigator } from "@/components/domain/today/day-navigator";
import { StatTile } from "@/components/domain/today/stat-tile";
import { WeekStrip } from "@/components/domain/today/week-strip";
import { ActiveFilterChips } from "@/components/domain/workshop-board";
import { HeaderSearch } from "@/components/shell/header-search";
import { SideRail } from "@/components/shell/side-rail";
import { StatusLink } from "@/components/shell/status-link";
import { TabBar } from "@/components/shell/tab-bar";
import { ButtonLink } from "@/components/ui/button-link";
import { GroupChips, LinkSegments, type LinkOption } from "@/components/ui/link-segments";
import { PageHeader } from "@/components/ui/page-header";
import { RowLink } from "@/components/ui/row-list";
import { StepLabel, StepNav } from "@/components/ui/step-nav";
import { TapLink } from "@/components/ui/tap-link";
import type { WeekDay } from "@/lib/domain/appointments";
import type { BreakdownRow } from "@/lib/period-reports";
import { clearRecentSearches, readRecentSearches, rememberSearch } from "@/lib/recent-searches";

beforeEach(() => {
  waiting = false;
  opened.length = 0;
  rememberSearch("giant");
});
afterEach(() => {
  vi.useRealTimers();
  clearRecentSearches();
  window.history.replaceState(null, "", "/");
});

const mark = (el: Element) => el.querySelector("[data-pending]");

describe("TapLink", () => {
  it("dims from a mark inside it, without a box or a word of its own", () => {
    const { rerender } = render(
      <TapLink href="/jobs" className="underline">
        Jobs
      </TapLink>,
    );
    const link = screen.getByRole("link", { name: "Jobs" });
    expect(link).toHaveClass("has-data-pending:pending-look", "underline");
    expect(mark(link)).toBeNull();

    waiting = true;
    rerender(
      <TapLink href="/jobs" className="underline">
        Jobs
      </TapLink>,
    );
    expect(mark(link)).toHaveAttribute("hidden");
    expect(mark(link)).toBeEmptyDOMElement();
    expect(link).toHaveAccessibleName("Jobs");
    expect(link).toHaveTextContent(/^Jobs$/);
    expect(link).not.toHaveAttribute("aria-busy");
  });
});

const OPTIONS: LinkOption[] = [
  { key: "all", text: "All", href: "/jobs", current: true, count: 4 },
  { key: "mine", text: "My jobs", href: "/jobs?view=mine", current: false, count: 2 },
];
const WEEK: WeekDay[] = ["2026-12-21", "2026-12-22"].map(
  (day) => ({ day, scheduled: 1, closedAllDay: false, customHours: null }) as unknown as WeekDay,
);
const ROW = {
  key: "road",
  label: "Road",
  detail: null,
  lineCount: 2,
  quantity: null,
  saleTotal: "80.00",
  costTotal: null,
  yieldTotal: null,
  cultCommons: null,
  afterCc: null,
  currency: "SGD",
  href: "/reports/lines?by=category&key=road",
} as unknown as BreakdownRow;

/** Every shared control made of links. */
const CONTROLS: Record<string, ReactNode> = {
  "a row of a list": <RowLink href="/payouts">Payouts</RowLink>,
  "a button that is a link": <ButtonLink href="/jobs/new">New job</ButtonLink>,
  "a tile": <StatTile label="Waiting" value={3} href="/shopify/queue" />,
  "the board's segments": <LinkSegments label="Show jobs" options={OPTIONS} />,
  "the board's groups": <GroupChips label="Board groups" options={OPTIONS} />,
  "the active filters and Clear": (
    <ActiveFilterChips
      chips={[{ key: "age", text: "Age: Overdue", removeHref: "/jobs" }]}
      clearHref="/jobs"
    />
  ),
  "Active / Archived": (
    <ArchivedFilter basePath="/bikes" q="" archived={false} label="Show bikes" />
  ),
  "a recent search": <RecentSearches empty={null} />,
  "Today's day links": (
    <DayNavigator
      day="2026-12-22"
      isToday={false}
      min="2000-01-01"
      max="2026-12-24"
      previousHref="/?day=2026-12-21"
      nextHref="/?day=2026-12-23"
    />
  ),
  "Today's last seven days": (
    <WeekStrip
      days={[{ day: "2026-12-22", summary: null }]}
      selected="2026-12-22"
      showMoney={false}
      showCosts={false}
    />
  ),
  "the appointments' week": (
    <AppointmentWeekStrip days={WEEK} selected="2026-12-22" view="day" today="2026-12-22" />
  ),
  "the arrows through the months": (
    <StepNav
      label="Months"
      previous={{ href: "/payouts?month=2026-10", label: "Previous month" }}
      next={{ href: "/payouts?month=2026-12", label: "Next month" }}
    >
      <StepLabel>November 2026</StepLabel>
    </StepNav>
  ),
  "a page's way back and related pages": (
    <PageHeader
      title="Stock movements"
      back={{ href: "/inventory", text: "Inventory" }}
      links={[{ href: "/products/groups", text: "Groups" }]}
    />
  ),
  "a report's dimensions": <DimensionStrip params={{}} by="category" />,
  "a report's rows": (
    <BreakdownView rows={[ROW]} dimension="category" showCosts={false} caption="By category" />
  ),
  "Purchasing's sections": <PurchasingNav canReorder />,
  "Adventures' sections": <AdventuresSectionNav current="/adventures" />,
  "the side rail": <SideRail role="admin" />,
  "the tab bar": <TabBar />,
};

describe("the controls made of links", () => {
  it.each(Object.keys(CONTROLS))("%s: every link is marked while it waits", (name) => {
    waiting = true;
    render(CONTROLS[name]);
    for (const link of screen.getAllByRole("link")) {
      expect(mark(link), link.outerHTML).not.toBeNull();
    }
  });

  // Another filter, day or tab of the page that is open: its loading.tsx
  // does not show again, so fetching one ahead brings nothing.
  it.each([
    "the board's segments",
    "the board's groups",
    "the active filters and Clear",
    "Active / Archived",
    "a recent search",
    "Today's day links",
    "Today's last seven days",
    "the appointments' week",
    "the arrows through the months",
    "a report's dimensions",
    "a report's rows",
  ])("%s: nothing is fetched ahead", (name) => {
    render(CONTROLS[name]);
    for (const link of screen.getAllByRole("link")) {
      expect(link.dataset.prefetch, link.outerHTML).toBe("false");
    }
  });

  it("a report's rows by job are fetched ahead: a job has a loading screen", () => {
    render(
      <BreakdownView
        rows={[{ ...ROW, href: "/jobs/1" }]}
        dimension="job"
        showCosts={false}
        caption="By job"
      />,
    );
    for (const link of screen.getAllByRole("link")) {
      expect(link.dataset.prefetch).toBe("undefined");
    }
  });

  it("the tab bar marks the icon: Scan's disc dims, the others get a grey pill", () => {
    waiting = true;
    render(<TabBar />);
    expect(mark(screen.getByRole("link", { name: "Scan" }))).toHaveClass("pending-look");
    expect(mark(screen.getByRole("link", { name: "Jobs" }))).toHaveClass("bg-dust-200");
  });
});

/**
 * Holds the screen as Next's router does: what a push opens suspends the
 * transition it runs in, until `answer()`. Outside a transition the
 * fallback would replace the screen.
 */
function Shell({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<Promise<void> | null>(null);
  useEffect(() => {
    open = (href) => {
      opened.push(href);
      setPage(new Promise((resolve) => (answer = resolve)));
    };
  }, []);
  if (page) use(page);
  return children;
}
const inShell = (children: ReactNode) =>
  render(
    <Suspense fallback="the old screen is gone">
      <Shell>{children}</Shell>
    </Suspense>,
  );

describe("what moves with the router", () => {
  const dayForm = () => screen.getByLabelText<HTMLInputElement>("Show day").form!;
  const showDay = (day: string) =>
    fireEvent.change(screen.getByLabelText("Show day"), { target: { value: day } });
  const today = (
    <DayNavigator
      day="2026-12-24"
      isToday
      min="2000-01-01"
      max="2026-12-24"
      previousHref="/?day=2026-12-23"
      nextHref={null}
    />
  );

  it("Today's date form dims until the day is there", async () => {
    inShell(today);
    expect(dayForm()).toHaveAttribute("action", "/"); // Go works before hydration
    showDay("2026-12-20");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Go" })));
    expect(opened).toEqual(["/?day=2026-12-20"]);
    expect(dayForm()).toHaveClass("pending-look");
    await act(async () => answer());
    expect(dayForm()).not.toHaveClass("pending-look");
  });

  it("picking a date opens it after a pause, once, and never a half-typed one", async () => {
    vi.useFakeTimers();
    inShell(today);
    showDay("0002-12-20");
    await act(async () => vi.advanceTimersByTime(600));
    expect(opened).toEqual([]);
    showDay("2026-12-19");
    await act(async () => vi.advanceTimersByTime(300));
    showDay("2026-12-20");
    await act(async () => vi.advanceTimersByTime(600));
    expect(opened).toEqual(["/?day=2026-12-20"]);
    expect(dayForm()).toHaveClass("pending-look");
  });

  it("Enter, or Go, right after picking a date opens it once", async () => {
    vi.useFakeTimers();
    inShell(today);
    showDay("2026-12-20");
    await act(async () => fireEvent.submit(dayForm()));
    await act(async () => vi.advanceTimersByTime(600));
    expect(opened).toEqual(["/?day=2026-12-20"]);
  });

  it("a short ID in the header turns the icon into a spinner until the record is there", async () => {
    inShell(<HeaderSearch />);
    const search = screen.getByRole("search");
    const spinner = () => search.querySelector(".animate-spin");
    const field = within(search).getByRole("searchbox");
    expect(spinner()).toBeNull();
    fireEvent.change(field, { target: { value: "p-000123" } });
    await act(async () => fireEvent.submit(search));
    expect(opened).toEqual(["/q/P-000123"]);
    expect(spinner()).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => answer());
    expect(spinner()).toBeNull();
  });

  it("a number typed short in the header is remembered in full, as the results page finds it", async () => {
    inShell(<HeaderSearch />);
    const search = screen.getByRole("search");
    fireEvent.change(within(search).getByRole("searchbox"), { target: { value: "b 7" } });
    await act(async () => fireEvent.submit(search));
    expect(opened).toHaveLength(1);
    expect(readRecentSearches()).toEqual(["B-000007", "giant"]);
  });

  it("Go to Today on a status screen dims until Today is there", async () => {
    window.history.replaceState(null, "", "/settings/staff");
    inShell(
      <StatusLink href="/" className="underline">
        Go to Today
      </StatusLink>,
    );
    const link = screen.getByRole("link", { name: "Go to Today" });
    await act(async () => fireEvent.click(link));
    expect(opened).toEqual(["/"]);
    expect(link).toHaveClass("pending-look", "underline");
    await act(async () => answer());
    expect(link).not.toHaveClass("pending-look");
  });
});
