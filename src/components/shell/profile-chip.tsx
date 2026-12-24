import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { requireStaff } from "@/lib/auth/session";

import { RefreshOnNextPage } from "./refresh-on-next-page";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

/**
 * The signed-in staff member's avatar, linking to their profile. Rendered
 * inside <Suspense> in the staff layout, so the session check here does not
 * hold back the rest of the shell; it is also the layout's staff gate
 * (redirect to /login or 403). Pages still check for themselves.
 *
 * A read that fails leaves the chip empty until the next page. The page
 * makes the same read and shows the error inside the shell
 * ((staff)/error.tsx); thrown from here it would replace the shell, with
 * the photos still uploading.
 */
export async function ProfileChip() {
  const staff = await requireStaff().catch((error: unknown) => {
    unstable_rethrow(error); // the redirect and the 403
    return null;
  });
  if (!staff) {
    return (
      <>
        <ProfileChipSkeleton />
        <RefreshOnNextPage />
      </>
    );
  }
  return (
    <Link
      href="/settings/profile"
      className="flex size-tap items-center justify-center rounded-full"
      aria-label={`Your profile: ${staff.displayName}`}
    >
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-ink font-display text-sm font-bold text-paper"
      >
        {initials(staff.displayName)}
      </span>
    </Link>
  );
}

export function ProfileChipSkeleton() {
  return (
    <span className="flex size-tap items-center justify-center" aria-hidden="true">
      <span className="size-10 animate-pulse rounded-full bg-dust-200 motion-reduce:animate-none" />
    </span>
  );
}
