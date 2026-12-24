/**
 * Signing in, signing out and inviting on a weak connection: when no answer
 * comes, the screen stays, says so and keeps what was typed, instead of the
 * whole page turning into an error.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signInStep = vi.fn();
const signOut = vi.fn();
const inviteStaff = vi.fn();
vi.mock("@/app/(auth)/login/actions", () => ({
  signInStep: (...args: unknown[]) => signInStep(...args),
  signOut: (...args: unknown[]) => signOut(...args),
}));
vi.mock("@/app/(staff)/settings/staff/actions", () => ({
  inviteStaff: (...args: unknown[]) => inviteStaff(...args),
}));

import { LoginForm } from "@/app/(auth)/login/login-form";
import { InviteForm } from "@/app/(staff)/settings/staff/new/invite-form";
import { SignOutButton } from "@/components/shell/sign-out-button";

const LOST = new TypeError("Failed to fetch");
const NO_ANSWER = "Couldn't reach the server. Check the connection and try again.";
const CODE_STEP = { step: "code" as const, email: "mei@bicii.test", sentAt: 1 };

beforeEach(() => {
  signInStep.mockReset();
  signOut.mockReset();
  inviteStaff.mockReset();
});

describe("without an answer", () => {
  it("the email stays, and asking again sends it", async () => {
    signInStep.mockRejectedValueOnce(LOST).mockResolvedValueOnce(CODE_STEP);
    render(<LoginForm next="/jobs" />);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "mei@bicii.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(await screen.findByText(NO_ANSWER)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Email/)).toHaveValue("mei@bicii.test");

    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    const sent = signInStep.mock.lastCall![1] as FormData;
    expect(sent.get("email")).toBe("mei@bicii.test");
    expect(sent.get("next")).toBe("/jobs");
  });

  it("the code stays; a code that was refused does not", async () => {
    signInStep
      .mockRejectedValueOnce(LOST)
      .mockResolvedValueOnce({ ...CODE_STEP, error: "That code is wrong.", errorField: "code" });
    render(<LoginForm initial={CODE_STEP} />);
    fireEvent.change(screen.getByLabelText(/^Code/), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(NO_ANSWER)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/^Code/)).toHaveValue("123456"));

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("That code is wrong.")).toBeInTheDocument();
    expect((signInStep.mock.lastCall![1] as FormData).get("code")).toBe("123456");
    await waitFor(() => expect(screen.getByLabelText(/^Code/)).toHaveValue(""));
  });

  it("Sign out says that the session is still open, and the next press ends it", async () => {
    signOut.mockRejectedValueOnce(LOST).mockResolvedValueOnce(undefined);
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/you're still signed in/);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("an invitation keeps the name, the email and the role", async () => {
    inviteStaff.mockRejectedValueOnce(LOST);
    render(<InviteForm roles={["admin", "manager", "mechanic"]} />);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Siti" } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "siti@bicii.test" } });
    fireEvent.click(screen.getByRole("radio", { name: "Manager" }));
    fireEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByText(/Couldn't reach the server/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue("Siti");
    expect(screen.getByLabelText(/^Email/)).toHaveValue("siti@bicii.test");
    expect((inviteStaff.mock.lastCall![1] as FormData).get("role")).toBe("manager");
  });
});
