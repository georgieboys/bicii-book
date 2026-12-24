# ADR-030: Month-end payouts

Date: 2026-11-28.
Status: accepted (the owner's requirements 2026-11-28 SGT; amended
2026-12-17 by D277 and D278, when the owner confirmed lead-mechanic
attribution and build-package labour and changed visibility and the
reserve; the tracking start and the staff-name order stay build defaults).
Decision owner: Abhishek Cherian George (owner) for business meaning;
design by the build agent.

## Context

At month end the owner transfers money to Bobby (the mechanic) for
service, to consignors for what sold, and to Cult Commons. The owner asked
for "a simple system to tell me how much do i owe bobby for service,
consigners for stuff. cult commons etc. Then i can transfer and record the
payments."

His answers: "The first 3000 of service revenue done by him is his. After
cult commons share. example he does 5k in service revenue. amount after cc
is 3500. 3000 is owed to him. 500 goes into to services reserve. Services
reserver is used to pay ad hoc labour." It is BICII's cost after Cult
Commons, so Cult Commons, yield and every existing figure stay as they
are. Cult Commons is owed "The month's Cult Commons", net of the D273/D274
fees, and unpaid months carry over.

He then amended the pay rule (2026-11-28): "other service revenue is used to pay labour as needed. if there is balance then it can go to paying bobby to make up his 3k. But if he has already been paid then it goes into reserve."

Consignors already have a ledger with settlements and reversals (D46, D47);
nothing new is needed for them.

## Decision (D276)

1. **Mechanic service pay.** Per shop month on the sale date basis, for
   each mechanic with a pay rule: own = Σ (sale_total − cult_commons_share)
   of the recognised service lines on the jobs they lead (confirmed by
   the owner 2026-12-17: "Lead mechanic (keep)"; build-package labour
   lines count as service: "Yes, counts (keep)"), from the line
   snapshots; other = the same over jobs led by someone without a pay
   rule, or by nobody; labour = the month's non-reversed ad hoc labour
   payouts. pay = greatest(least(cap, own + greatest(other − labour, 0)),
   0) (the owner's amendment): other service pays labour first, then tops
   the mechanic up to the cap. With more than one mechanic on pay, it tops
   them up in staff-name order (build default).
2. **Services reserve.** Its change for a month is own + other − labour −
   pay, and its balance is the running sum of those changes, so labour is
   counted once. Ad hoc labour goes to a staff member or a named person.
   A month whose labour is more than its other revenue takes the rest from
   the reserve; the balance may go below 0 and nothing is refused.
3. **Cult Commons owed** is the month's `cult_commons_share` from the same
   rows Reports sums (`private.report_rows`), so it equals
   `report_period_summary` for the month, fees included. No second
   figure is computed.
4. **Consignors** are listed from `reporting.consignor_ledger` and paid
   through their existing Record payment.
5. **Owed is derived live; payments are facts.** `payout_summary` derives
   every owed figure when it is read. `payouts` and `payout_reversals` are
   append-only, replay-safe by a client id with a request fingerprint, as
   consignment settlements are. A payout may exceed what is outstanding
   (operator first). Unpaid months carry over, and the page links the
   carry-over to the earliest month still owed. Tracking starts at the
   first month of the earliest pay rule (build default), so the months
   before the app was used never show as owed or in the reserve, viewed on
   their own or as carry-over (such a month shows as settled). Payouts
   never move it, so a payment recorded for an old month, or reversed,
   cannot turn settled months into carry-over.
6. **Pay rules** are append-only rows (staff, monthly cap, starting month).
   The rule in force for a month is the latest one starting on or before
   it, so a cap change never rewrites a past month. No row is seeded.
7. **Admins only.** The tables are readable by admins
   (RLS `private.is_admin()`) and every RPC calls `private.require_admin()`.
   Amended by D277 below: a staff member reads their own service pay.

Considered: storing a monthly statement when the owner pays (it would hide
a later reopen or a back-dated sale, which Reports would show; R-137);
paying the mechanic on every job he worked on, not just the jobs he led (the
data has no split of a job's labour between mechanics); a second
consignor payment path (two ways to record one payment); a configurable
start month for tracking (more to set up; the first pay rule's month marks
it well enough until the owner asks otherwise); starting at the earliest
payout too (one payment for an old month, even reversed, would turn
months settled outside the app into carry-over for every party).

## Consequences

- A reopened job, a back-dated sale or a late fee read changes a past
  month's owed figure, as it changes Reports. What was paid stays, so the
  month then shows an outstanding or "Over by" amount (R-137).
- A job's whole service revenue counts for its lead mechanic (R-137).
- Ad hoc labour recorded after the mechanic was paid lowers that month's
  pay, so the card shows "Over by $x"; nothing is refused (R-137).
- This records what is owed and paid. It is not payroll: no tax, CPF or
  payslips (SPEC lists payroll as out of scope; R-137).

## Amendment (2026-12-17): D277 and D278

The owner answered the D276 build defaults on 2026-12-17: lead-mechanic
attribution and build-package labour stay ("Lead mechanic (keep)", "Yes,
counts (keep)"); the staff-name order for several mechanics stays a build
default. Two changed.

**D277, "Bobby sees his own"** ("Bobby can see his own service pay and
what's been paid to him, but not Cult Commons, consignors or the
reserve."). The figures move into `private.payout_figures(p_month)`, with
no access check and no API grant; `payout_summary` (admins) and the new
`my_service_pay` (any active staff member, `private.require_staff()`) both
read it, so a mechanic's own figures can never differ from the owner's.
`my_service_pay` returns the caller's own mechanic row and their own
`mechanic_pay` payouts (reversed ones with the reason), and nothing when
they have no pay rule. **My pay** (`/my-pay`) shows it read-only, and
Today shows "Your service pay for <month>". `payout_summary`,
`list_payouts` and the tables stay admin-only.

Since 2026-12-24 (`20261224001200_service_pay.sql`) the shared function is
the service pay rule alone, `private.service_pay_figures(p_month)`: the
mechanics and the reserve, from the service lines. `private.payout_figures`
reads it and adds Cult Commons, the consignors and the total for
`payout_summary`; `my_service_pay` reads the caller's row of it. The rule
is still in one place, and a mechanic's page no longer works out the whole
shop's Reports rows to throw them away. No figure changed. Both RPCs may
also be called without a month and then use the one the pages open on
(`private.payout_default_month`).

**D278, "Include it"** ("Total includes the month's reserve top-up, for
when you move reserve money into a separate account each month."). The
reserve has its own account. Its transfer due for a month = own + other −
pay: the D276 change plus the month's ad hoc labour, because the labour is
paid out of that account. A new payout kind, `reserve_transfer` (a month,
no staff, no payee), records what was moved; the account balance = Σ
transfers − Σ labour, which equals D276's running balance once every
transfer is made. The reserve gets outstanding, carry-over and
"Still owed from earlier months" like the other parties, and Total to
transfer adds greatest(outstanding + carry-over, 0). The pay formula,
Cult Commons, yield and snapshots are unchanged.

Considered: a second RPC that recomputes a mechanic's pay (it could drift
from `payout_summary`); opening `payout_summary` to managers with columns
hidden (it would hand out Cult Commons and the reserve); keeping the
reserve change as the transfer (the labour would be paid twice, from the
shop's account and from the reserve account); clamping the due at 0 (it
is ≥ 0 by the formula unless a month's service after Cult Commons is
negative, and then "Over by" says so).

Consequences: the reserve card's "owed" is now the transfer due, and its
balance is the account's, which is below 0 while transfers lag (R-137).
Adding the enum value needs its own migration (`20261217000100`).

## Revisit trigger

The owner changes a build default (the staff-name order for several
mechanics, the tracking start), a second mechanic shares jobs, the reserve
stops having its own account, or payroll comes into scope.

## Evidence

`supabase/migrations/20261128000100_payouts.sql`;
`supabase/migrations/20261217000100_reserve_transfer_enum.sql`,
`supabase/migrations/20261217000200_my_service_pay.sql` (D277, D278);
`supabase/migrations/20261224001200_service_pay.sql` (the rule in one
function);
`tests/db/payouts.test.ts` (the owner's example and every rule above);
`tests/unit/payouts.test.ts`; DATA-MODEL §19 "Month-end payouts"; PLAN
D276; R-137.
