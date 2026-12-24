-- D272, R-144: the sentences of payment_issues, shown on Today, in Exceptions
-- and on the job's card, still sent managers to an admin to record counter
-- money as given back, which they do themselves since 20261123000600. And a
-- job paid only at the counter was told to refund the extra in Stripe, where
-- it has no payment: it says now how part of a counter payment is given back
-- (D161d: a payment is recorded as given back whole, and the part kept again).
--
-- Words only. The view is 20261014001300's (:610-911) with five messages
-- changed: the same columns, conditions and rights.

set local lock_timeout = '5s';
set local statement_timeout = '120s';

create or replace view public.payment_issues
with (security_invoker = on)
as
select p.id as payment_id, p.work_order_id, p.quote_id, x.issue, x.severity, x.since, x.message,
       null::uuid as counter_payment_id
from public.payments p
join public.work_orders w on w.id = p.work_order_id
cross join lateral (
  -- Money as the screens print it (formatMoney, en-SG: $1,234.50);
  -- payments are SGD only (payments_currency_check).
  select '$' || pg_catalog.to_char(coalesce(p.amount_received, p.amount) - p.refunded_amount,
                                   'FM999,999,990.00') as held,
         '$' || pg_catalog.to_char(p.amount, 'FM999,999,990.00') as asked,
         '$' || pg_catalog.to_char(p.amount_received, 'FM999,999,990.00') as received,
         '$' || pg_catalog.to_char(p.refunded_amount, 'FM999,999,990.00') as refunded,
         -- D159c: the counted refund (succeeded or failed, in the payment's
         -- currency and mode) whose outcome Stripe reported last, by when
         -- the apply recorded that status (status_changed_at; linking an
         -- unmatched refund leaves it alone). Its failure stands until a
         -- later refund succeeds ("Refund again in Stripe").
         (select case when lr.status = 'failed' then lr.status_changed_at end
          from public.payment_refunds lr
          where lr.payment_id = p.id and lr.status in ('succeeded', 'failed')
            and lr.currency = p.currency and (lr.livemode is null or lr.livemode = p.livemode)
          order by lr.status_changed_at desc, lr.created_at desc, lr.id
          limit 1) as refund_failed_at,
         -- Linked refunds that payment_refund_total never counts: another
         -- currency or mode (DATA-MODEL §19, step 1's apply_stripe_refund;
         -- one adopted by the completion is flagged on no event).
         (select pg_catalog.max(r.updated_at) from public.payment_refunds r
          where r.payment_id = p.id and r.status not in ('failed', 'canceled')
            and (r.currency <> p.currency or (r.livemode is not null and r.livemode <> p.livemode)))
           as uncounted_refund_at,
         -- R-082: what this deposit holds that its fitted parts do not
         -- account for: the net held (no more than was asked) less the
         -- fitted approved parts' share at the quote's percent, rounded as
         -- the deposit was (20261014000500 quotes_deposit_snapshot); never
         -- negative. A refund is taken from the unfitted share first.
         (select greatest(
                   least(coalesce(p.amount_received, p.amount) - p.refunded_amount, p.amount)
                   - coalesce(pg_catalog.round(
                       sum(i.line_total) filter (where r.status = 'fitted')
                       * pg_catalog.max(q.deposit_percent) / 100, 2), 0),
                   0)
          from public.quotes q
          join public.quote_items i on i.quote_id = q.id and i.kind = 'part' and i.decision = 'approved'
          join public.job_part_requests r on r.id = i.part_request_id
          where q.id = p.quote_id) as unfitted_amount,
         coalesce(p.amount_received, p.amount) - p.refunded_amount as held_amount,
         -- D161: when the quote's live counter deposit (the newest
         -- recorded) was taken, or null.
         (select cp.received_at
          from public.counter_payments cp
          where cp.quote_id = p.quote_id and cp.kind = 'deposit'
            and not exists (select 1 from public.counter_payment_voids v where v.counter_payment_id = cp.id)
          order by cp.created_at desc, cp.id desc
          limit 1) as counter_deposit_at
) h
cross join lateral (
  select '$' || pg_catalog.to_char(h.unfitted_amount, 'FM999,999,990.00') as unfitted,
         h.unfitted_amount >= h.held_amount as all_unfitted
) u
-- D161j: the job paid at least S$0.50 above its bill once it is completed,
-- ready or collected (net_paid: Stripe and counter), named only when the
-- job has a balance payment or live counter money (so a database with
-- neither reads as before), and not when paid_twice,
-- paid_online_and_counter or a deposit held for cancelled parts
-- (paid_parts_cancelled, Stripe or counter) or for parts not fitted
-- (paid_parts_not_fitted) already names the surplus: those name the same
-- money and ask for its refund. Once that deposit is refunded or voided,
-- what is still above the bill shows here (the paid_twice precedent).
left join lateral (
  select '$' || pg_catalog.to_char(t.held_over_total, 'FM999,999,990.00') as over,
         '$' || pg_catalog.to_char(t.job_total, 'FM999,999,990.00') as bill,
         (t.held_over_total >= 0.50
          and w.status in ('completed', 'ready_for_collection', 'collected')
          and (exists (select 1 from public.payments o
                       where o.work_order_id = w.id and o.kind = 'balance'
                         and o.status in ('paid', 'partially_refunded', 'refunded'))
               or exists (select 1 from public.counter_payments cp
                          where cp.work_order_id = w.id
                            and not exists (select 1 from public.counter_payment_voids v
                                            where v.counter_payment_id = cp.id)))
          and not exists (select 1 from public.payments o1
                          join public.payments o2 on o2.quote_id = o1.quote_id and o2.id <> o1.id
                          where o1.work_order_id = w.id and o1.kind = 'deposit' and o2.kind = 'deposit'
                            and o1.status in ('paid', 'partially_refunded')
                            and o2.status in ('paid', 'partially_refunded'))
          and not exists (select 1 from public.payments o
                          join public.counter_payments cp on cp.quote_id = o.quote_id and cp.kind = 'deposit'
                          where o.work_order_id = w.id and o.kind = 'deposit'
                            and o.status in ('paid', 'partially_refunded')
                            and not exists (select 1 from public.counter_payment_voids v
                                            where v.counter_payment_id = cp.id))
          -- paid_parts_cancelled (either source): a quote of the job holds a
          -- Stripe deposit paid or partly refunded, or a live counter
          -- deposit, and none of its approved parts is approved, ordered or
          -- fitted. Inline, not quote_deposits.state (which also needs the
          -- quote answered; the Stripe predicate does not).
          and not exists (
            select 1 from public.quotes q
            where q.work_order_id = w.id
              and (exists (select 1 from public.payments o
                           where o.quote_id = q.id and o.kind = 'deposit'
                             and o.status in ('paid', 'partially_refunded'))
                   or exists (select 1 from public.counter_payments cp
                              where cp.quote_id = q.id and cp.kind = 'deposit'
                                and not exists (select 1 from public.counter_payment_voids v
                                                where v.counter_payment_id = cp.id)))
              and not exists (select 1 from public.quote_items i
                              join public.job_part_requests r on r.id = i.part_request_id
                              where i.quote_id = q.id and i.kind = 'part' and i.decision = 'approved'
                                and r.status in ('approved', 'ordered', 'fitted')))
          -- paid_parts_not_fitted (a Stripe deposit on a job closed before
          -- D149b): the same predicate, with the same unfitted share > 0.
          and not exists (
            select 1 from public.payments o
            where o.work_order_id = w.id and o.kind = 'deposit'
              and o.status in ('paid', 'partially_refunded')
              and exists (select 1 from public.quote_items i
                          join public.job_part_requests r on r.id = i.part_request_id
                          where i.quote_id = o.quote_id and i.kind = 'part' and i.decision = 'approved'
                            and r.status in ('approved', 'ordered'))
              and (select greatest(
                            least(coalesce(o.amount_received, o.amount) - o.refunded_amount, o.amount)
                            - coalesce(pg_catalog.round(
                                sum(i.line_total) filter (where r.status = 'fitted')
                                * pg_catalog.max(q.deposit_percent) / 100, 2), 0),
                            0)
                   from public.quotes q
                   join public.quote_items i on i.quote_id = q.id and i.kind = 'part' and i.decision = 'approved'
                   join public.job_part_requests r on r.id = i.part_request_id
                   where q.id = o.quote_id) > 0)) as above_bill
  from public.work_order_payment_totals t
  where t.work_order_id = w.id
) b on true
cross join lateral (values
  ('paid_job_cancelled', 'danger', p.paid_at,
   pg_catalog.format('%s is held but this job is cancelled. Refund it in Stripe if it is due back.', h.held),
   p.status in ('paid', 'partially_refunded') and w.status = 'cancelled'),
  ('paid_parts_cancelled', 'danger', p.paid_at,
   pg_catalog.format('%s is held but every part it was for is cancelled. Refund it in Stripe, or agree with the customer that it counts towards the job.',
                     h.held),
   p.kind = 'deposit' and p.status in ('paid', 'partially_refunded') and w.status <> 'cancelled'
     and not exists (select 1 from public.quote_items i
                     join public.job_part_requests r on r.id = i.part_request_id
                     where i.quote_id = p.quote_id and i.kind = 'part' and i.decision = 'approved'
                       and r.status in ('approved', 'ordered', 'fitted'))),
  -- R-082, D149: the job was completed (or collected) while a part this
  -- deposit was for is still approved or ordered, so the part is not on the
  -- bill (D140) and money is held for nothing on it: the whole deposit, or
  -- (some of its parts fitted, or more received than asked) the share
  -- named second (u.unfitted). Clears when the part is fitted after a
  -- reopen, or cancelled (then paid_parts_cancelled asks for the refund
  -- when no approved part is left), or once refunds leave nothing held
  -- beyond the fitted parts' share. Since: the later of the completion and
  -- the payment. A fitted request whose line was voided counts as fitted
  -- here (R-083).
  ('paid_parts_not_fitted', 'danger', greatest(w.completed_at, p.paid_at),
   case
     when w.status = 'collected' and u.all_unfitted
       then pg_catalog.format('%s is held for parts that never went on this job. Cancel them and refund in Stripe, or agree with the customer how it counts.',
                              h.held)
     when w.status = 'collected'
       then pg_catalog.format('%s is held; %s of it is for parts that never went on this job. Cancel them and refund that share in Stripe, or agree with the customer how it counts.',
                              h.held, u.unfitted)
     when u.all_unfitted
       then pg_catalog.format('%s is held for parts that are not on this job. Reopen the job to fit them, or cancel them and refund in Stripe.',
                              h.held)
     else pg_catalog.format('%s is held; %s of it is for parts that are not on this job. Reopen the job to fit them, or cancel them and refund that share in Stripe.',
                            h.held, u.unfitted) end,
   p.kind = 'deposit' and p.status in ('paid', 'partially_refunded')
     and w.status in ('completed', 'ready_for_collection', 'collected')
     and h.unfitted_amount > 0
     and exists (select 1 from public.quote_items i
                 join public.job_part_requests r on r.id = i.part_request_id
                 where i.quote_id = p.quote_id and i.kind = 'part' and i.decision = 'approved'
                   and r.status in ('approved', 'ordered'))),
  ('paid_twice', 'danger', p.paid_at,
   pg_catalog.format('This deposit was paid twice (%s again). Refund one payment in Stripe.', h.held),
   p.kind = 'deposit' and p.status in ('paid', 'partially_refunded') and exists (
     select 1 from public.payments o
     where o.quote_id = p.quote_id and o.kind = 'deposit' and o.id <> p.id
       and o.status in ('paid', 'partially_refunded') and (o.paid_at, o.id) < (p.paid_at, p.id))),
  -- D161j, R-089: the deposit paid online while a counter deposit for the
  -- same quote is live (a Checkout tab left open, finished after the
  -- counter payment; D159b records it). Since: the later of the two.
  ('paid_online_and_counter', 'danger', greatest(p.paid_at, h.counter_deposit_at),
   pg_catalog.format('The deposit of %s was paid online and at the counter. Refund the online payment in Stripe, or, if the counter money was given back, an admin or manager records it as given back.',
                     h.asked),
   p.kind = 'deposit' and p.status in ('paid', 'partially_refunded') and h.counter_deposit_at is not null),
  -- D161j: on the job's newest paid Stripe payment (the counter branch
  -- below carries it when the job has none). Since: the later of the
  -- completion and that payment.
  ('paid_above_bill', 'danger', greatest(w.completed_at, p.paid_at),
   pg_catalog.format('%s more than this job''s bill of %s has been paid. Refund the extra in Stripe, or an admin or manager records counter money given back.',
                     b.over, b.bill),
   coalesce(b.above_bill, false)
     and p.status in ('paid', 'partially_refunded', 'refunded')
     and not exists (select 1 from public.payments o
                     where o.work_order_id = p.work_order_id
                       and o.status in ('paid', 'partially_refunded', 'refunded')
                       and (o.paid_at, o.id) > (p.paid_at, p.id))),
  ('amount_mismatch', 'danger', p.paid_at,
   case when p.amount_received is null
     then pg_catalog.format('Stripe took this payment in another currency, not the %s asked. Check it in Stripe.',
                            h.asked)
     else pg_catalog.format('Stripe received %s, not the %s asked. Check the payment in Stripe.',
                            h.received, h.asked) end,
   p.status in ('paid', 'partially_refunded') and p.amount_received is distinct from p.amount),
  ('refund_failed', 'danger', h.refund_failed_at,
   'A refund failed in Stripe and the money went back to the Stripe balance. Refund again in Stripe.',
   p.status <> 'refunded' and h.refund_failed_at is not null),
  ('refund_not_counted', 'danger', h.uncounted_refund_at,
   'Stripe reported a refund of this payment in another currency or mode (test or live), and BICII did not count it. Check it in Stripe.',
   h.uncounted_refund_at is not null),
  ('refund_exceeds_payment', 'danger', p.updated_at,
   pg_catalog.format('Stripe refunded %s, more than BICII recorded as paid. Check the payment in Stripe.',
                     h.refunded),
   p.refunded_amount > coalesce(p.amount_received, p.amount)),
  -- R-086: before Checkout completed, a read settles it (expired or
  -- paid); after it, Check with Stripe also reads the PaymentIntent, and a
  -- payment Stripe still has not decided is checked in the Dashboard.
  ('pending_unconfirmed', 'warning', p.stripe_session_expires_at,
   case when p.checkout_completed_at is null
     then pg_catalog.format('Stripe has not confirmed a payment of %s. Press Check with Stripe on the job.',
                            h.asked)
     else pg_catalog.format('The customer completed Checkout for %s, but Stripe has not confirmed the payment. Press Check with Stripe on the job; if it stays, look the payment up in the Stripe Dashboard.',
                            h.asked) end,
   p.status = 'pending' and p.stripe_session_expires_at < pg_catalog.now() - interval '15 minutes')
) as x (issue, severity, since, message, hit)
where x.hit

union all

-- D161j: live counter payments (payment_id null, counter_payment_id set).
select null::uuid, c.work_order_id, c.quote_id, x.issue, x.severity, x.since, x.message, c.id
from public.counter_payments c
join public.work_orders w on w.id = c.work_order_id
cross join lateral (
  select '$' || pg_catalog.to_char(c.amount, 'FM999,999,990.00') as held
) h
-- paid_above_bill here only when no Stripe payment is in the paid group
-- (below), so paid_twice, paid_online_and_counter and
-- paid_parts_not_fitted cannot be on the job; a deposit held for cancelled
-- parts (paid_parts_cancelled, counter or Stripe) is skipped as in the
-- Stripe branch.
left join lateral (
  select '$' || pg_catalog.to_char(t.held_over_total, 'FM999,999,990.00') as over,
         '$' || pg_catalog.to_char(t.job_total, 'FM999,999,990.00') as bill,
         (t.held_over_total >= 0.50
          and w.status in ('completed', 'ready_for_collection', 'collected')
          and not exists (
            select 1 from public.quotes q
            where q.work_order_id = w.id
              and (exists (select 1 from public.payments o
                           where o.quote_id = q.id and o.kind = 'deposit'
                             and o.status in ('paid', 'partially_refunded'))
                   or exists (select 1 from public.counter_payments cp
                              where cp.quote_id = q.id and cp.kind = 'deposit'
                                and not exists (select 1 from public.counter_payment_voids v
                                                where v.counter_payment_id = cp.id)))
              and not exists (select 1 from public.quote_items i
                              join public.job_part_requests r on r.id = i.part_request_id
                              where i.quote_id = q.id and i.kind = 'part' and i.decision = 'approved'
                                and r.status in ('approved', 'ordered', 'fitted')))) as above_bill
  from public.work_order_payment_totals t
  where t.work_order_id = w.id
) b on true
cross join lateral (values
  -- Money held on a cancelled job (the Stripe kind of the same name).
  ('paid_job_cancelled', 'danger', c.received_at,
   pg_catalog.format('%s taken at the counter is held but this job is cancelled. Give it back and have an admin or manager record it as given back, or agree with the customer how it counts.',
                     h.held),
   w.status = 'cancelled'),
  -- A counter deposit whose parts are all cancelled (the Stripe predicate).
  -- No counter paid_parts_not_fitted: D149b settles every approved part
  -- before a job leaves the open statuses.
  ('paid_parts_cancelled', 'danger', c.received_at,
   pg_catalog.format('%s taken at the counter is held but every part it was for is cancelled. Give it back and have an admin or manager record it as given back, or agree with the customer that it counts towards the job.',
                     h.held),
   c.kind = 'deposit' and w.status <> 'cancelled'
     and not exists (select 1 from public.quote_items i
                     join public.job_part_requests r on r.id = i.part_request_id
                     where i.quote_id = c.quote_id and i.kind = 'part' and i.decision = 'approved'
                       and r.status in ('approved', 'ordered', 'fitted'))),
  -- paid_above_bill on the job's newest live counter payment, only when no
  -- Stripe payment of the job is in the paid group (else it sits there).
  ('paid_above_bill', 'danger', greatest(w.completed_at, c.received_at),
   pg_catalog.format('%s more than this job''s bill of %s has been paid. Give the extra back and have an admin or manager record the whole payment as given back, then record any part kept as a new counter payment; or agree with the customer how it counts.',
                     b.over, b.bill),
   coalesce(b.above_bill, false)
     and not exists (select 1 from public.payments o
                     where o.work_order_id = c.work_order_id
                       and o.status in ('paid', 'partially_refunded', 'refunded'))
     and not exists (select 1 from public.counter_payments o
                     where o.work_order_id = c.work_order_id and o.id <> c.id
                       and (o.created_at, o.id) > (c.created_at, c.id)
                       and not exists (select 1 from public.counter_payment_voids v
                                       where v.counter_payment_id = o.id)))
) as x (issue, severity, since, message, hit)
where x.hit
  and not exists (select 1 from public.counter_payment_voids v where v.counter_payment_id = c.id);
