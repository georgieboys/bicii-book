/**
 * The staff guard (src/lib/auth/session.ts) refuses an inactive person
 * whose session is still valid (PLAN D71). On hosted projects that verify
 * JWTs locally, a deactivated person's access token keeps working until it
 * expires (at most jwt_expiry); requireStaff / authorizeStaff answer 403
 * for that window even where no permission is needed (Today, the profile).
 * tests/e2e/staff.spec.ts drives the same window through the real app.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

class Forbidden extends Error {}
class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  forbidden: () => {
    throw new Forbidden("forbidden");
  },
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
/** Next keeps one headers object per request, for the action and the render after it. */
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders, cookies: vi.fn() }));

const createClient = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }));

import {
  authorizeStaff,
  early,
  requireAdmin,
  requireStaff,
  requireStaffWith,
} from "@/lib/auth/session";
import type { ServerSupabase } from "@/lib/supabase/server";

const USER = "c0000000-0000-4000-8000-000000000001";
const STAFF_ID = "c0000000-0000-4000-8000-000000000002";

type ProfileRow = {
  id: string;
  auth_user_id: string;
  display_name: string;
  email: string;
  role: "admin" | "manager" | "mechanic";
  active: boolean;
  permissions: string[];
};

function profile(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: STAFF_ID,
    auth_user_id: USER,
    display_name: "Wendy Window",
    email: "wendy@example.test",
    role: "mechanic",
    active: true,
    permissions: [],
    ...overrides,
  };
}

/** A client whose JWT verifies (getClaims) and whose my_staff_profile returns `row`. */
function client(row: ProfileRow | null, signedIn = true): ServerSupabase {
  return {
    auth: {
      getClaims: vi.fn(async () =>
        signedIn
          ? { data: { claims: { sub: USER, email: "wendy@example.test" } }, error: null }
          : { data: null, error: null },
      ),
    },
    rpc: vi.fn(async (name: string) => {
      expect(name).toBe("my_staff_profile");
      return { data: row ? [row] : [], error: null };
    }),
  } as unknown as ServerSupabase;
}

beforeEach(() => {
  createClient.mockReset();
  requestHeaders = new Headers();
});

describe("authorizeStaff (Server Actions)", () => {
  it("admits active staff with a verified session", async () => {
    const { staff } = await authorizeStaff(client(profile()));
    expect(staff).toMatchObject({ staffId: STAFF_ID, active: true });
  });

  it("refuses an inactive person whose session is still valid, with no permission required", async () => {
    await expect(authorizeStaff(client(profile({ active: false })))).rejects.toBeInstanceOf(
      Forbidden,
    );
    // Even an inactive admin: the active check, not a permission, refuses it.
    await expect(
      authorizeStaff(client(profile({ role: "admin", active: false }))),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("refuses a login that is not staff, and sends a signed-out caller to /login", async () => {
    await expect(authorizeStaff(client(null))).rejects.toBeInstanceOf(Forbidden);
    await expect(authorizeStaff(client(profile(), false))).rejects.toThrow(new Redirect("/login"));
  });
});

describe("requireStaff and requireAdmin (pages)", () => {
  it("admit active staff and an active admin", async () => {
    createClient.mockResolvedValue(client(profile()));
    await expect(requireStaff()).resolves.toMatchObject({ staffId: STAFF_ID });
    createClient.mockResolvedValue(client(profile({ role: "admin" })));
    await expect(requireAdmin()).resolves.toMatchObject({ role: "admin" });
  });

  it("answer 403 to an inactive person whose session is still valid (D71's hosted window)", async () => {
    createClient.mockResolvedValue(client(profile({ active: false })));
    await expect(requireStaff()).rejects.toBeInstanceOf(Forbidden);
    createClient.mockResolvedValue(client(profile({ role: "admin", active: false })));
    await expect(requireAdmin()).rejects.toBeInstanceOf(Forbidden);
  });
});

describe("the session check and the staff record", () => {
  /** A client whose session check answers only when told to. */
  function slowCheck(row: ProfileRow | null, signedIn = true) {
    const c = client(row, signedIn);
    const claims = c.auth.getClaims;
    let answer = () => {};
    const asked = new Promise<void>((resolve) => {
      answer = resolve;
    });
    c.auth.getClaims = vi.fn(async () => {
      await asked;
      return claims();
    }) as typeof claims;
    return { client: c, answer };
  }

  it("are asked for together: the record does not wait for the signing keys", async () => {
    for (const ask of [
      (c: ServerSupabase) => {
        createClient.mockResolvedValue(c);
        return requireStaff();
      },
      (c: ServerSupabase) => authorizeStaff(c).then(({ staff }) => staff),
    ]) {
      const { client: c, answer } = slowCheck(profile());
      const staff = ask(c);
      await vi.waitFor(() => expect(c.rpc).toHaveBeenCalledWith("my_staff_profile"));
      answer();
      await expect(staff).resolves.toMatchObject({ staffId: STAFF_ID });
    }
  });

  it("a signed-out caller goes to /login, whatever became of the record", async () => {
    for (const read of [
      async () => ({ data: [profile()], error: null }),
      async () => ({ data: null, error: { code: "PGRST301", message: "JWT expired" } }),
      () => Promise.reject(new Error("fetch failed")),
    ]) {
      const { client: c, answer } = slowCheck(profile(), false);
      c.rpc = vi.fn(read) as unknown as ServerSupabase["rpc"];
      answer();
      createClient.mockResolvedValue(c);
      await expect(requireStaff()).rejects.toThrow(new Redirect("/login"));
      await expect(authorizeStaff(c)).rejects.toThrow(new Redirect("/login"));
    }
  });

  it("a record that cannot be read is an error for someone signed in, not a refusal", async () => {
    const c = client(profile());
    c.rpc = vi.fn(async () => ({
      data: null,
      error: { code: "57014", message: "timed out" },
    })) as unknown as ServerSupabase["rpc"];
    createClient.mockResolvedValue(c);
    await expect(requireStaff()).rejects.toThrow("my_staff_profile failed: 57014 timed out");
    await expect(authorizeStaff(c)).rejects.toThrow("my_staff_profile failed: 57014 timed out");
  });
});

describe("requireStaffWith (a page whose read already started)", () => {
  it("hands over the staff record and what was read", async () => {
    createClient.mockResolvedValue(client(profile()));
    await expect(requireStaffWith(Promise.resolve("page"))).resolves.toEqual([
      expect.objectContaining({ staffId: STAFF_ID }),
      "page",
    ]);
  });

  it("lets the guard answer first, even when the read fails before it", async () => {
    createClient.mockResolvedValue(client(profile(), false));
    await expect(requireStaffWith(Promise.resolve("page"))).rejects.toThrow(new Redirect("/login"));
    createClient.mockResolvedValue(client(profile({ active: false })));
    await expect(requireStaffWith(Promise.reject(new Error("refused")))).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  it("reports a failed read to someone who may see the page", async () => {
    createClient.mockResolvedValue(client(profile()));
    await expect(requireStaffWith(Promise.reject(new Error("database down")))).rejects.toThrow(
      "database down",
    );
  });

  it("takes the page's own, stricter guard", async () => {
    createClient.mockResolvedValue(client(profile({ role: "manager" })));
    await expect(
      requireStaffWith(Promise.reject(new Error("refused")), requireAdmin),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      requireStaffWith(Promise.resolve("page"), () => requireStaff("manage_purchasing")),
    ).resolves.toEqual([expect.objectContaining({ role: "manager" }), "page"]);
  });
});

describe("early (a read nobody may come to await)", () => {
  it("gives back the same read, and its failure to whoever awaits it", async () => {
    // Without early() the first of these would end the test run as an
    // unhandled rejection.
    const unread = early(Promise.reject(new Error("refused")));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(unread).rejects.toThrow("refused");
    await expect(early(Promise.resolve("page"))).resolves.toBe("page");
  });
});

describe("the page rendered after an action", () => {
  const reads = (c: ServerSupabase) => vi.mocked(c.rpc).mock.calls.length;

  it("reuses the record the action was authorised with, and checks the session itself", async () => {
    const page = client(profile({ display_name: "Read again" }));
    createClient.mockResolvedValue(page);
    await authorizeStaff(client(profile()));
    await expect(requireStaff()).resolves.toMatchObject({ displayName: "Wendy Window" });
    expect(reads(page)).toBe(0);
    expect(page.auth.getClaims).toHaveBeenCalled();
    // What the page requires is checked against that record.
    await expect(requireStaff("view_costs")).rejects.toBeInstanceOf(Forbidden);
    await expect(requireAdmin()).rejects.toBeInstanceOf(Forbidden);
  });

  it("reads it again in another request or for another login", async () => {
    const fresh = () => {
      const c = client(profile({ display_name: "Read again" }));
      createClient.mockResolvedValue(c);
      return c;
    };
    await authorizeStaff(client(profile()));
    requestHeaders = new Headers();
    let page = fresh();
    await requireStaff();
    expect(reads(page)).toBe(1);

    await authorizeStaff(client(profile({ auth_user_id: "c0000000-0000-4000-8000-0000000000ff" })));
    page = fresh();
    await expect(requireStaff()).resolves.toMatchObject({ displayName: "Read again" });
    expect(reads(page)).toBe(1);
  });

  it("is refused when the session no longer verifies, and never reuses a refused record", async () => {
    await authorizeStaff(client(profile()));
    createClient.mockResolvedValue(client(profile(), false));
    await expect(requireStaff()).rejects.toThrow(new Redirect("/login"));

    requestHeaders = new Headers();
    await authorizeStaff(client(profile({ active: false }))).catch(() => {});
    const page = client(profile());
    createClient.mockResolvedValue(page);
    await requireStaff();
    expect(reads(page)).toBe(1);
  });
});

describe("role requirements (D94 refunds, admin-only settings)", () => {
  it("roles: a manager and an admin pass [admin, manager]; a mechanic gets 403", async () => {
    const refunders = { roles: ["admin", "manager"] as const };
    await expect(
      authorizeStaff(client(profile({ role: "manager" })), refunders),
    ).resolves.toMatchObject({ staff: { role: "manager" } });
    await expect(
      authorizeStaff(client(profile({ role: "admin" })), refunders),
    ).resolves.toMatchObject({ staff: { role: "admin" } });
    await expect(authorizeStaff(client(profile()), refunders)).rejects.toBeInstanceOf(Forbidden);
  });

  it("roles: no exception satisfies a role requirement", async () => {
    const everything = [
      "view_costs",
      "manage_inventory",
      "adjust_stock",
      "manage_consignments",
      "manage_purchasing",
      "manage_staff",
      "view_financial_reports",
    ];
    await expect(
      authorizeStaff(client(profile({ permissions: everything })), {
        roles: ["admin", "manager"],
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("roles: an inactive manager gets 403", async () => {
    await expect(
      authorizeStaff(client(profile({ role: "manager", active: false })), {
        roles: ["admin", "manager"],
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("admin: still refuses a manager (admin-only settings stay admin-only)", async () => {
    await expect(
      authorizeStaff(client(profile({ role: "manager" })), { admin: true }),
    ).rejects.toBeInstanceOf(Forbidden);
    createClient.mockResolvedValue(client(profile({ role: "manager" })));
    await expect(requireAdmin()).rejects.toBeInstanceOf(Forbidden);
  });

  it("permission: a manager holds what the role implies, not manage_staff", async () => {
    await expect(
      authorizeStaff(client(profile({ role: "manager" })), { permission: "view_costs" }),
    ).resolves.toMatchObject({ staff: { role: "manager" } });
    await expect(
      authorizeStaff(client(profile({ role: "manager" })), { permission: "manage_staff" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      authorizeStaff(client(profile({ role: "manager", permissions: ["manage_staff"] })), {
        permission: "manage_staff",
      }),
    ).resolves.toMatchObject({ staff: { role: "manager" } });
  });
});
