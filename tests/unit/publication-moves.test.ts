// @vitest-environment node
/**
 * Publishing in one press (setPublicationStatus, D26): a draft goes to
 * internal only and then to public, through the same function of the
 * database as every other move. What the product is now is read first, so a
 * page that is out of date neither takes down a listing that is public by
 * now nor brings back an archived one.
 */
import { describe, expect, it, vi } from "vitest";

import type { PublicationStatus } from "@/lib/inventory";

import { fakeDatabase } from "./fake-database";

vi.mock("server-only", () => ({}));
const { setPublicationStatus } = await import("@/lib/domain/inventory");

/** The moves asked of the database for `to` while the product is `from`. */
async function moves(from: PublicationStatus, to: PublicationStatus, refused?: PublicationStatus) {
  const asked: string[] = [];
  const { client, names } = fakeDatabase(({ name, calls }) => {
    if (name === "products") return { data: { publication_status: from } };
    const { status } = calls[0][1] as { status: PublicationStatus };
    asked.push(status);
    return status === refused
      ? { error: { code: "P0001", message: "publication_requires_photo" } }
      : { data: { publication_status: status, public_slug: null } };
  });
  const result = await setPublicationStatus(client, "p1", to).then(
    (r) => r.status,
    (e: Error) => e.message,
  );
  return { asked, result, reads: names().filter((n) => n === "products").length };
}

describe("setPublicationStatus", () => {
  it("publishes a draft by both its moves", async () => {
    expect(await moves("draft", "public")).toMatchObject({
      asked: ["internal_only", "public"],
      result: "public",
    });
  });

  it("stops at internal only when the second is refused", async () => {
    const { asked, result } = await moves("draft", "public", "public");
    expect(asked).toEqual(["internal_only", "public"]);
    expect(result).toContain("publication_requires_photo");
  });

  it.each(["internal_only", "public", "archived"] as const)(
    "asks for public alone when the product is %s by now",
    async (from) => {
      expect((await moves(from, "public")).asked).toEqual(["public"]);
    },
  );

  it.each(["internal_only", "archived"] as const)("makes a draft %s in one", async (to) => {
    expect(await moves("draft", to)).toMatchObject({ asked: [to], result: to, reads: 0 });
  });
});
