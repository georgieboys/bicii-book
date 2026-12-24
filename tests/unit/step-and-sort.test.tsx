import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

import { SortSelect } from "@/components/ui/sort-select";
import { StepLabel, StepNav } from "@/components/ui/step-nav";

beforeEach(() => replace.mockReset());

describe("StepNav", () => {
  it("keeps an arrow that leads nowhere in its place, dimmed and out of the way", () => {
    render(
      <StepNav
        label="Months"
        previous={{ href: "/payouts?month=2026-11", label: "Previous month" }}
        next={{ href: null, label: "Next month" }}
      >
        <StepLabel>December 2026</StepLabel>
      </StepNav>,
    );
    const nav = screen.getByRole("navigation", { name: "Months" });
    expect(within(nav).getByRole("link", { name: "Previous month" })).toHaveAttribute(
      "href",
      "/payouts?month=2026-11",
    );
    const next = within(nav).getByRole("link", { name: "Next month" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).not.toHaveAttribute("href");
    expect(next).not.toHaveAttribute("tabindex");
    expect(within(nav).getByText("December 2026")).toHaveAttribute("aria-current", "page");
  });
});

describe("SortSelect", () => {
  const options = [
    { key: "name", text: "Name", href: "/inventory", current: true },
    { key: "low", text: "Low stock first", href: "/inventory?sort=low", current: false },
  ];

  it("opens the list in the order chosen, in place", async () => {
    render(<SortSelect label="Sort by" options={options} />);
    const select = screen.getByRole("combobox", { name: "Sort by" });
    expect(select).toHaveDisplayValue("Name");
    await act(async () => {
      fireEvent.change(select, { target: { value: "low" } });
    });
    expect(replace).toHaveBeenCalledExactlyOnceWith("/inventory?sort=low", { scroll: false });
  });

  it("follows the address when it changes some other way (Back)", () => {
    const { rerender } = render(<SortSelect label="Sort by" options={options} />);
    rerender(
      <SortSelect
        label="Sort by"
        options={options.map((o) => ({ ...o, current: o.key === "low" }))}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Sort by" })).toHaveDisplayValue("Low stock first");
  });
});
