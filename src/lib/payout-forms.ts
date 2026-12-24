/**
 * Input schemas of the Payouts Server Actions (PLAN D276, D278;
 * src/app/(staff)/payouts/actions.ts). Pure, so they are unit-tested
 * directly; the RPCs check everything again.
 */
import { z } from "zod";

import { money } from "@/lib/inventory-forms";
import { parseMoney } from "@/lib/money";
import { REASON_MAX_LENGTH } from "@/lib/reasons";

const text = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `Keep the ${what} under ${max.toLocaleString("en-SG")} characters.` })
    .nullish()
    .transform((v) => (v ? v : null));

const positive = (what: string) =>
  money(what).refine((v) => parseMoney(v)!.greaterThan(0), {
    error: `The ${what} must be more than 0.`,
  });

const monthField = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-01$/, { error: "Choose the month." })
  .nullish()
  .transform((v) => v ?? null);

export const recordPayoutSchema = z
  .object({
    id: z.guid({ error: "Start the payment again." }),
    kind: z.enum(["mechanic_pay", "cult_commons", "reserve_labour", "reserve_transfer"], {
      error: "Unknown kind of payment.",
    }),
    amount: positive("amount paid"),
    month: monthField,
    staffId: z
      .union([z.guid({ error: "Unknown staff member." }), z.literal(""), z.null()])
      .optional()
      .transform((v) => v || null),
    payeeName: text(200, "name"),
    paidAt: z.iso
      .datetime({ offset: true, error: "Choose the date it was paid." })
      .nullish()
      .transform((v) => v ?? null),
    reference: text(200, "reference"),
    notes: text(2_000, "notes"),
  })
  .superRefine((v, ctx) => {
    if (v.kind !== "reserve_labour" && !v.month) {
      ctx.addIssue({ code: "custom", path: ["month"], message: "Choose the month." });
    }
    if (v.kind === "mechanic_pay" && !v.staffId) {
      ctx.addIssue({ code: "custom", path: ["staffId"], message: "Choose the mechanic." });
    }
    if (v.kind === "reserve_labour" && !v.staffId === !v.payeeName) {
      ctx.addIssue({
        code: "custom",
        path: ["payeeName"],
        message: "Choose a staff member or type a name, not both.",
      });
    }
  });

export const reversePayoutSchema = z.object({
  payoutId: z.guid({ error: "Unknown payment." }),
  reason: z
    .string({ error: "Say why the payment is reversed." })
    .trim()
    .min(1, { error: "Say why the payment is reversed." })
    .max(REASON_MAX_LENGTH, { error: `Keep the reason under ${REASON_MAX_LENGTH} characters.` }),
});

export const servicePayRuleSchema = z.object({
  staffId: z.guid({ error: "Choose the mechanic." }),
  monthlyCap: money("monthly cap"),
  effectiveFrom: z
    .string({ error: "Choose the month it starts." })
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: "Choose the month it starts." })
    .transform((v) => `${v}-01`),
});
