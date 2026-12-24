/**
 * CostDetails, WhenCostsOpen and ShowCostsButton
 * (src/components/domain/cost-details.tsx): costs start closed, and one
 * setting of the device opens them everywhere.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CostDetails, ShowCostsButton, WhenCostsOpen } from "@/components/domain/cost-details";
import { setCostsOpen } from "@/lib/costs-open";

afterEach(() => act(() => setCostsOpen(false)));

const fold = (label: string) => screen.getByText(label).closest("details");

describe("costs on a screen the customer may read", () => {
  it("start closed, in the fold and in a row", () => {
    render(
      <>
        <CostDetails>Cost $10.00</CostDetails>
        <WhenCostsOpen>Yield $5.00</WhenCostsOpen>
      </>,
    );
    expect(fold("Cost and yield")).not.toHaveAttribute("open");
    expect(screen.queryByText("Yield $5.00")).toBeNull();
  });

  it("open everywhere once one fold is opened", () => {
    render(
      <>
        <CostDetails>Cost $10.00</CostDetails>
        <CostDetails label="What we pay and keep">Owed $7.00</CostDetails>
        <WhenCostsOpen>Yield $5.00</WhenCostsOpen>
      </>,
    );
    // jsdom fires no toggle event: this is what the fold's own handler calls.
    act(() => setCostsOpen(true));
    expect(fold("Cost and yield")).toHaveAttribute("open");
    expect(fold("What we pay and keep")).toHaveAttribute("open");
    expect(screen.getByText("Yield $5.00")).toBeVisible();
  });

  it("open and close from a page that has rows only", () => {
    render(
      <>
        <ShowCostsButton />
        <WhenCostsOpen>Yield $5.00</WhenCostsOpen>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show costs" }));
    expect(screen.getByText("Yield $5.00")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Hide costs" }));
    expect(screen.queryByText("Yield $5.00")).toBeNull();
    expect(screen.getByRole("button", { name: "Show costs" })).toBeVisible();
  });
});
