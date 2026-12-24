import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const voidLine = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  voidLine: (...args: unknown[]) => voidLine(...args),
}));

import { VoidLineControl } from "@/components/domain/void-line-control";
import { ToastProvider } from "@/components/ui/toast";
import { CONFIRM_GUARD_MS } from "@/components/ui/use-armed";

const LINE = "00000000-0000-4000-8000-0000000000c1";

beforeEach(() => {
  voidLine.mockReset();
  voidLine.mockResolvedValue({ ok: true, data: null });
});

const open = (props: Partial<Parameters<typeof VoidLineControl>[0]> = {}) => {
  render(
    <ToastProvider>
      <VoidLineControl lineId={LINE} description="Disc rotor" {...props} />
    </ToastProvider>,
  );
  // Named after its line: a job has one per line.
  fireEvent.click(screen.getByRole("button", { name: "Void Disc rotor" }));
};

describe("VoidLineControl", () => {
  it("says what goes back to stock on a part line", () => {
    open({ stockReturn: "2 to Shop floor" });
    expect(
      screen.getByText(
        "Voiding returns 2 to Shop floor (a reversal is recorded; nothing is deleted).",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/back to approved/)).not.toBeInTheDocument();
  });

  it("D160: on a fitted indent line it says the item goes back to approved, then what goes back to stock", () => {
    open({
      stockReturn: "2 to Shop floor",
      indent: { description: "Disc rotor", backTo: "approved" },
    });
    expect(
      screen.getByText(
        "Voiding puts Disc rotor back to approved: fit it again or cancel it before completing the job. Voiding returns 2 to Shop floor (a reversal is recorded; nothing is deleted).",
      ),
    ).toBeInTheDocument();
  });

  it("D160: an ordered item goes back to ordered; a fitting service has no stock sentence", async () => {
    open({ indent: { description: "Wheel True", backTo: "ordered" } });
    expect(
      screen.getByText(
        "Voiding puts Wheel True back to ordered: fit it again or cancel it before completing the job.",
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Not needed" } });
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20));
    fireEvent.click(screen.getByRole("button", { name: "Void line" }));
    await waitFor(() =>
      expect(voidLine).toHaveBeenCalledWith({ lineId: LINE, reason: "Not needed" }),
    );
    expect(await screen.findByText("Wheel True is back to ordered")).toBeInTheDocument();
  });

  it("takes a ready reason in one tap, with the keyboard left away, or a typed one", async () => {
    open();
    const reasons = within(screen.getByRole("group", { name: "Quick reasons" }));
    expect(reasons.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Wrong part",
      "Wrong quantity",
      "Not needed",
      "Customer changed their mind",
    ]);
    expect(reasons.getByRole("button", { name: "Wrong part" })).toHaveFocus();
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20));
    fireEvent.click(screen.getByRole("button", { name: "Void line" }));
    expect(screen.getByText("Give a reason.")).toBeInTheDocument();
    expect(voidLine).not.toHaveBeenCalled();

    const quantity = reasons.getByRole("button", { name: "Wrong quantity" });
    fireEvent.click(quantity);
    expect(quantity).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Give a reason.")).toBeNull();
    const reason = screen.getByRole("textbox");
    expect(reason).toHaveValue("Wrong quantity");
    fireEvent.change(reason, { target: { value: "Wrong quantity, 1 not 2" } });
    expect(quantity).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Void line" }));
    await waitFor(() =>
      expect(voidLine).toHaveBeenCalledWith({ lineId: LINE, reason: "Wrong quantity, 1 not 2" }),
    );
  });

  it("says a refusal above the reason, not in a message over it, until the next try", async () => {
    voidLine.mockResolvedValueOnce({ ok: false, error: "This job is no longer open." });
    open();
    const reason = screen.getByRole("textbox");
    fireEvent.change(reason, { target: { value: "Not needed" } });
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20));
    fireEvent.click(screen.getByRole("button", { name: "Void line" }));
    // One element, so not in a message too.
    const refusal = await screen.findByText("Line not voided. This job is no longer open.");
    expect(refusal).toHaveAttribute("role", "alert");
    expect(refusal.compareDocumentPosition(reason)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getAllByText(/no longer open/)).toHaveLength(1);
    expect(reason).toHaveValue("Not needed");

    let answer: (result: unknown) => void = () => {};
    voidLine.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByRole("button", { name: "Void line" }));
    await waitFor(() => expect(screen.queryByText(/no longer open/)).toBeNull());
    // Until it is answered, React counts every later save as still running.
    await act(async () => answer({ ok: true, data: null }));
  });

  it("without a connection it says so and keeps the reason for a second press", async () => {
    voidLine.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Not needed" } });
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_GUARD_MS + 20));
    fireEvent.click(screen.getByRole("button", { name: "Void line" }));
    expect(await screen.findByText(/Couldn't reach the server/)).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Not needed");
    fireEvent.click(await screen.findByRole("button", { name: "Void line" }));
    expect(await screen.findByText("Disc rotor voided")).toBeInTheDocument();
    expect(voidLine).toHaveBeenCalledTimes(2);
  });
});
