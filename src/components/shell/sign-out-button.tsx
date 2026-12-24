"use client";

import { useState, type ReactNode } from "react";

import { signOut } from "@/app/(auth)/login/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { callAction } from "@/lib/call-action";
import { clearSignedInDeviceData } from "@/lib/device-data";

/**
 * "Sign out": removes what this device keeps for the person signed in (the
 * intake draft and recent searches, src/lib/device-data.ts) as the form
 * posts, then the signOut Server Action ends the session. Without an answer
 * it says that the session is still open: whoever hands a shared iPad on
 * must know.
 */
export function SignOutButton({ icon }: { icon?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const end = async () => {
    setFailed(false);
    const result = await callAction(async () => ({ ok: true as const, data: await signOut() }));
    if (!result.ok) setFailed(true);
  };
  return (
    // On the server the action itself, so that the form posts without JavaScript too.
    <form
      action={typeof window === "undefined" ? signOut : end}
      onSubmit={clearSignedInDeviceData}
      className="flex flex-col items-start gap-2"
    >
      <SubmitButton variant="outline" icon={icon} pendingLabel="Signing out…">
        Sign out
      </SubmitButton>
      {failed ? (
        <p role="alert" className="text-sm font-medium text-danger-deep">
          Couldn&apos;t reach the server, so you&apos;re still signed in. Try again when the
          connection is back.
        </p>
      ) : null}
    </form>
  );
}
