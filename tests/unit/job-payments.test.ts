// @vitest-environment node
/**
 * toJobPayments (src/lib/domain/payments.ts; Phase 14 steps 2 and 3;
 * D151, D154, D156, D159b, D161): what the job's Customer payments card and
 * the order sheet show, from job_page's `payments`. Money leaves as
 * Postgres computed it, formatted, never summed. What job_page returns is
 * tests/db/job-page.test.ts; a part that could not be read,
 * tests/unit/job-page.test.ts.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { toJobPayments } = await import("@/lib/domain/payments");
import type { PaymentRows } from "@/lib/domain/payments";

const QUOTE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const PAY = "11111111-2222-4333-8444-000000000001";
const COUNTER = "22222222-3333-4444-8555-000000000001";
const COUNTER_VOIDED = "22222222-3333-4444-8555-000000000002";
const LINK = "33333333-4444-4555-8666-000000000001";
const ADMIN = "44444444-5555-4666-8777-000000000001";
const GONE = "44444444-5555-4666-8777-000000000099";

const NAMES = new Map([[ADMIN, "Sam Admin"]]);

const ROWS: PaymentRows = {
  deposits: [
    {
      quote_id: QUOTE,
      sent_at: "2026-10-01T02:00:00Z",
      answered_at: "2026-10-02T02:00:00Z",
      deposit_percent: 50,
      deposit_amount: 120,
      currency: "SGD",
      state: "paid",
      part_request_ids: ["r1"],
    },
  ],
  payments: [
    {
      id: PAY,
      kind: "deposit",
      quote_id: QUOTE,
      amount: 120,
      amount_received: 120,
      refunded_amount: 20,
      currency: "SGD",
      status: "partially_refunded",
      checkout_completed_at: "2026-10-02T02:05:00Z",
      created_at: "2026-10-02T02:01:00Z",
      paid_at: "2026-10-02T02:05:00Z",
      checked_at: null,
      stripe_session_expires_at: "2026-10-02T03:01:00Z",
      stripe_payment_intent_id: "pi_1",
      livemode: false,
      refund_pending: true,
    },
  ],
  issues: [
    {
      payment_id: PAY,
      counter_payment_id: null,
      issue: "paid_twice",
      severity: "danger",
      message: "This deposit was paid twice ($120.00 again). Refund one payment in Stripe.",
      since: "2026-10-02T02:05:00Z",
    },
    // A counter row's issue (D161j) names its counter payment, not a Stripe one.
    {
      payment_id: null,
      counter_payment_id: COUNTER,
      issue: "paid_job_cancelled",
      severity: "danger",
      message: "$45.00 taken at the counter is held but this job is cancelled.",
      since: "2026-10-03T02:00:00Z",
    },
  ],
  counter_payments: [
    {
      id: COUNTER,
      kind: "balance",
      quote_id: null,
      amount: 45,
      currency: "SGD",
      method: "cash",
      received_at: "2026-10-03T02:00:00Z",
      reference: "R-12",
      note: null,
      recorded_by: ADMIN,
      created_at: "2026-10-03T02:01:00Z",
      needs_review: true,
      reviewed_at: null,
      voided: null,
    },
    {
      id: COUNTER_VOIDED,
      kind: "deposit",
      quote_id: QUOTE,
      amount: 120,
      currency: "SGD",
      method: "paynow",
      received_at: "2026-10-03T03:00:00Z",
      reference: null,
      note: "At the desk",
      recorded_by: GONE,
      created_at: "2026-10-03T03:01:00Z",
      needs_review: true,
      reviewed_at: "2026-10-04T01:00:00Z",
      voided: {
        kind: "given_back",
        reason: "Paid online as well",
        voided_by: ADMIN,
        voided_at: "2026-10-04T02:00:00Z",
      },
    },
  ],
  link: {
    id: LINK,
    channel: "whatsapp",
    created_at: "2026-10-17T02:00:00Z",
    expires_at: "2026-10-24T02:00:00Z",
    valid_days: 7,
    amount_at_send: 180,
    sent_by: ADMIN,
  },
  totals: {
    currency: "SGD",
    paid_online: 120,
    refunded_online: 20,
    net_paid_online: 100,
    job_total: 25,
    balance_due: 0,
    paid_ahead: 75,
    held_over_total: 75,
    paid_at_counter: 45,
    net_paid: 145,
    processing_online: 0,
  },
};

describe("toJobPayments", () => {
  it("maps every part, money formatted as Postgres computed it", () => {
    expect(toJobPayments(ROWS, NAMES)).toEqual({
      deposits: [
        {
          quoteId: QUOTE,
          sentAt: "2026-10-01T02:00:00Z",
          answeredAt: "2026-10-02T02:00:00Z",
          percent: 50,
          amount: "120.00",
          currency: "SGD",
          state: "paid",
          partRequestIds: ["r1"],
        },
      ],
      payments: [
        {
          id: PAY,
          kind: "deposit",
          quoteId: QUOTE,
          amount: "120.00",
          amountReceived: "120.00",
          refundedAmount: "20.00",
          currency: "SGD",
          status: "partially_refunded",
          processing: false,
          createdAt: "2026-10-02T02:01:00Z",
          paidAt: "2026-10-02T02:05:00Z",
          checkedAt: null,
          sessionExpiresAt: "2026-10-02T03:01:00Z",
          paymentIntentId: "pi_1",
          livemode: false,
          refundPending: true,
        },
      ],
      counterPayments: [
        {
          id: COUNTER,
          kind: "balance",
          quoteId: null,
          amount: "45.00",
          currency: "SGD",
          method: "cash",
          receivedAt: "2026-10-03T02:00:00Z",
          reference: "R-12",
          note: null,
          recordedBy: "Sam Admin",
          createdAt: "2026-10-03T02:01:00Z",
          awaitingReview: true,
          voided: null,
        },
        {
          id: COUNTER_VOIDED,
          kind: "deposit",
          quoteId: QUOTE,
          amount: "120.00",
          currency: "SGD",
          method: "paynow",
          receivedAt: "2026-10-03T03:00:00Z",
          reference: null,
          note: "At the desk",
          recordedBy: "A former colleague",
          createdAt: "2026-10-03T03:01:00Z",
          awaitingReview: false,
          voided: {
            kind: "given_back",
            reason: "Paid online as well",
            voidedBy: "Sam Admin",
            voidedAt: "2026-10-04T02:00:00Z",
          },
        },
      ],
      link: {
        id: LINK,
        channel: "whatsapp",
        sentAt: "2026-10-17T02:00:00Z",
        expiresAt: "2026-10-24T02:00:00Z",
        validDays: 7,
        amountAtSend: "180.00",
        sentBy: "Sam Admin",
      },
      issues: [
        {
          paymentId: PAY,
          counterPaymentId: null,
          issue: "paid_twice",
          severity: "danger",
          message: "This deposit was paid twice ($120.00 again). Refund one payment in Stripe.",
          since: "2026-10-02T02:05:00Z",
        },
        {
          paymentId: null,
          counterPaymentId: COUNTER,
          issue: "paid_job_cancelled",
          severity: "danger",
          message: "$45.00 taken at the counter is held but this job is cancelled.",
          since: "2026-10-03T02:00:00Z",
        },
      ],
      totals: {
        currency: "SGD",
        paidOnline: "120.00",
        refundedOnline: "20.00",
        netPaidOnline: "100.00",
        jobTotal: "25.00",
        balanceDue: "0.00",
        paidAhead: "75.00",
        heldOverTotal: "75.00",
        paidAtCounter: "45.00",
        netPaid: "145.00",
        processingOnline: "0.00",
      },
    });
  });

  it("a pending payment whose Checkout completed is processing; an unknown deposit state reads none", () => {
    const result = toJobPayments(
      {
        ...ROWS,
        deposits: [
          {
            ...ROWS.deposits[0],
            sent_at: null,
            answered_at: null,
            deposit_amount: 60.5,
            currency: null,
            state: "owed",
            part_request_ids: null,
          },
        ],
        payments: [
          {
            ...ROWS.payments[0],
            status: "pending",
            amount_received: null,
            refunded_amount: 0,
            paid_at: null,
            refund_pending: false,
          },
        ],
        counter_payments: [],
        link: null,
      },
      NAMES,
    );
    expect(result.deposits[0]).toMatchObject({
      amount: "60.50",
      currency: "SGD",
      state: "none",
      partRequestIds: [],
    });
    expect(result.payments[0]).toMatchObject({
      processing: true,
      amountReceived: null,
      refundPending: false,
    });
    expect(result.counterPayments).toEqual([]);
    expect(result.link).toBeNull();
  });

  it("a figure that does not apply stays null, never 0.00", () => {
    const { totals } = toJobPayments(
      {
        ...ROWS,
        totals: { ...ROWS.totals, balance_due: null, paid_ahead: null, held_over_total: null },
      },
      NAMES,
    );
    expect(totals).toMatchObject({ balanceDue: null, paidAhead: null, heldOverTotal: null });
  });
});
