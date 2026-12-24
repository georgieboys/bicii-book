import { unstable_rethrow } from "next/navigation";

import { getStaff } from "@/lib/auth/session";

import { SideRail } from "./side-rail";

/**
 * The rail for the signed-in staff member: admin-only and role-limited
 * destinations only for an active member with that role. Rendered under
 * <Suspense> in the staff layout (the fallback is the rail without them),
 * so the session read does not hold back the shell. A read that fails
 * leaves the rail without them too, for the reason ProfileChip gives, and
 * the chip brings them back with the next page (RefreshOnNextPage).
 */
export async function StaffSideRail() {
  const staff = await getStaff().catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  return <SideRail role={staff && staff.active ? staff.role : null} />;
}
