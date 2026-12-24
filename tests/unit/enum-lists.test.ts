// @vitest-environment node
import { describe, expect, it } from "vitest";

import { PERMISSIONS, STAFF_ROLES } from "@/lib/auth/permissions";
import { Constants } from "@/lib/database.types";
import { PUBLICATION_STATUSES, UNIT_STATUSES } from "@/lib/inventory";
import { COUNTER_METHODS, COUNTER_VOID_KINDS } from "@/lib/payments";
import { BASIS_VALUES, DIMENSION_VALUES } from "@/lib/period-reports";
import { PURCHASE_ORDER_STATUSES } from "@/lib/purchasing";
import { WORK_ORDER_STATUSES } from "@/lib/workshop";

// These lists run in the browser, where the generated Constants would bring
// every value of every enum with them, so they are written out. A value a
// migration adds fails here until the list has it, in the database's order
// (menus, filters and an admin's permissions follow the list).
describe("the lists of a database enum's values", () => {
  it.each([
    ["counter_payment_method", COUNTER_METHODS],
    ["counter_void_kind", COUNTER_VOID_KINDS],
    ["permission_key", PERMISSIONS],
    ["publication_status", PUBLICATION_STATUSES],
    ["purchase_order_status", PURCHASE_ORDER_STATUSES],
    ["report_date_basis", BASIS_VALUES],
    ["report_dimension", DIMENSION_VALUES],
    ["staff_role", STAFF_ROLES],
    ["unit_status", UNIT_STATUSES],
    ["work_order_status", WORK_ORDER_STATUSES],
  ] as const)("%s", (name, list) => {
    expect(list).toEqual(Constants.public.Enums[name]);
  });
});
