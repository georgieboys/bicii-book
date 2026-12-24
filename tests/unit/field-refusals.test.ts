// @vitest-environment node
import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DbError } from "@/lib/db-errors";
import { rethrowOnField } from "@/lib/domain/lines";

const refused = (
  error: ConstructorParameters<typeof DbError>[0],
  fields: Record<string, string>,
) => {
  try {
    rethrowOnField(new DbError(error), fields);
  } catch (err) {
    return err as { message: string; fieldErrors?: Record<string, string[]> };
  }
};

it("a name already taken stands on its field, as a rule's refusal does", () => {
  const taken = {
    code: "23505",
    message: 'duplicate key value violates unique constraint "services_active_name_key"',
  };
  const err = refused(taken, { services_active_name_key: "name" });
  expect(err?.fieldErrors).toEqual({ name: ["A service with that name already exists."] });
  // One that belongs to no field of the form keeps its own words.
  expect(refused(taken, {})?.fieldErrors).toBeUndefined();
  expect(
    refused({ code: "P0001", message: "reason_required" }, { reason_required: "reason" })
      ?.fieldErrors,
  ).toHaveProperty("reason");
});
