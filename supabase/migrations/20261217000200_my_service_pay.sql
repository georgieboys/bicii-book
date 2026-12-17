set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- D277 A MECHANIC SEES THEIR OWN SERVICE PAY and D278 THE SERVICES RESERVE
-- COUNTS IN TOTAL TO TRANSFER (the owner, 2026-12-17, confirming the D276
-- build defaults: "Bobby sees his own"; the reserve: "Include it"). PLAN §6
-- D277, D278; ADR-030 (amendment); DATA-MODEL §19 "Month-end payouts";
-- R-137.
--
-- Nothing here changes a line, a snapshot, yield or Cult Commons, or what a
-- mechanic is paid: the D276 pay formula is unchanged.
--
-- 1. The figures move into private.payout_figures(p_month), with no access
--    check, so payout_summary (admins) and my_service_pay (the caller's own
--    mechanic row) read the same numbers and can never disagree.
--
-- 2. D278: the owner keeps the services reserve in its own account. Each
--    month the shop transfers the reserve's money there, and ad hoc labour
--    is paid from that account. Per tracked month m:
--      transfer due (m) = Σ own + other - Σ pay
--                       = the D276 reserve change + the month's labour
--      transferred (m)  = Σ non-reversed reserve_transfer payouts for m
--      outstanding      = due - transferred (0 in a settled month)
--      carry-over       = Σ (due - transferred) of the tracked months before m
--      account balance  = Σ transfers - Σ labour of the tracked months up to
--                         and including m (once every transfer is made, the
--                         running Σ of the D276 changes)
--    Total to transfer adds greatest(reserve outstanding + carry-over, 0),
--    the rule for the mechanics and Cult Commons.
--
-- 3. D277: my_service_pay(p_month), for any active staff member: their own
--    payout_summary mechanic row (no Cult Commons, consignors, reserve,
--    other mechanics, ad hoc labour payees or totals) and their own
--    mechanic_pay payouts for the month. Nothing when they have no pay rule.

-- ---------------------------------------------------------------------------
-- reserve_transfer payouts: no staff and no payee, against a month
-- ---------------------------------------------------------------------------
alter table public.payouts drop constraint payouts_payee_check;
alter table public.payouts add constraint payouts_payee_check check (
  (kind = 'mechanic_pay' and staff_id is not null and payee_name is null)
  or (kind in ('cult_commons', 'reserve_transfer') and staff_id is null and payee_name is null)
  or (kind = 'reserve_labour' and ((staff_id is null) <> (payee_name is null)))
);

comment on type public.payout_kind is
  'D276, D278: what a payout pays: a mechanic''s service pay for a month, the month''s Cult Commons, ad hoc labour from the services reserve, or a transfer into the services reserve''s account for a month.';

comment on table public.payouts is
  'D276, D278: money the owner paid out at month end: a mechanic''s service pay, the month''s Cult Commons, ad hoc labour from the services reserve, or a transfer into the reserve''s account. Append-only; corrected by a reversal (payout_reversals). Admins only; a mechanic reads their own mechanic_pay rows through my_service_pay (D277).';

create or replace function public.record_payout(
  p_id uuid,
  p_kind public.payout_kind,
  p_amount public.money_amount,
  p_period_month date default null,
  p_staff_id uuid default null,
  p_payee_name text default null,
  p_paid_at timestamptz default null,
  p_reference text default null,
  p_notes text default null
)
returns table (payout_id uuid, replayed boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := private.require_admin();
  v_payee text := nullif(pg_catalog.btrim(p_payee_name), '');
  v_month date;
  fingerprint text;
  header public.payouts;
  err_state text;
  err_constraint text;
  err_table text;
  err_schema text;
  err_column text;
  err_message text;
begin
  -- (1) Shape.
  if p_id is null or p_kind is null or p_amount is null then
    raise exception 'p_id, p_kind and p_amount are required' using errcode = '22004';
  end if;
  if p_paid_at > pg_catalog.now() + interval '5 minutes' then
    raise exception using
      errcode = 'P0001',
      message = 'payout_paid_in_future',
      detail = 'A payment cannot be dated in the future.';
  end if;
  if p_kind = 'reserve_labour' then
    v_month := pg_catalog.date_trunc(
      'month', coalesce(p_period_month, private.shop_day(coalesce(p_paid_at, pg_catalog.now())))::timestamp
    )::date;
  elsif p_period_month is null then
    raise exception using
      errcode = 'P0001',
      message = 'payout_month_required',
      detail = 'Choose the month this payment is for.';
  else
    v_month := pg_catalog.date_trunc('month', p_period_month::timestamp)::date;
  end if;
  if (p_kind = 'mechanic_pay' and (p_staff_id is null or v_payee is not null))
     or (p_kind = 'reserve_labour' and ((p_staff_id is null) = (v_payee is null))) then
    raise exception using
      errcode = 'P0001',
      message = 'payout_payee_required',
      detail = case when p_kind = 'mechanic_pay'
                    then 'Choose the mechanic this pay is for.'
                    else 'Choose a staff member, or type the name of the person paid.' end;
  end if;
  if p_kind in ('cult_commons', 'reserve_transfer') and (p_staff_id is not null or v_payee is not null) then
    raise exception using
      errcode = 'P0001',
      message = 'payout_payee_unexpected',
      detail = case when p_kind = 'cult_commons'
                    then 'A Cult Commons payment has no payee to choose.'
                    else 'A transfer to the services reserve has no payee to choose.' end;
  end if;
  if p_staff_id is not null and not exists (select 1 from public.staff s where s.id = p_staff_id) then
    raise exception 'staff % not found', p_staff_id using errcode = 'P0002';
  end if;
  fingerprint := private.payout_request_fingerprint(
    p_kind, p_amount, v_month, p_staff_id, v_payee, p_paid_at, p_reference, p_notes
  );

  -- (2) Idempotency: the request's own row.
  begin
    insert into public.payouts as p (
      id, kind, period_month, staff_id, payee_name, amount, currency, paid_at, reference, notes,
      request_fingerprint, created_by
    )
    values (
      p_id, p_kind, v_month, p_staff_id, v_payee, p_amount, private.shop_currency(),
      coalesce(p_paid_at, pg_catalog.now()), p_reference, p_notes, fingerprint, actor
    )
    on conflict (id) do nothing
    returning p.* into header;
  exception
    when check_violation or not_null_violation then
      get stacked diagnostics
        err_state = returned_sqlstate, err_constraint = constraint_name, err_table = table_name,
        err_schema = schema_name, err_column = column_name, err_message = message_text;
      perform private.raise_without_row(err_state, err_constraint, err_table, err_schema, err_column, err_message);
  end;
  if header.id is null then
    select p.* into header from public.payouts p where p.id = p_id;
    if header.request_fingerprint is not distinct from fingerprint then
      return query select header.id, true;
      return;
    end if;
    raise exception using
      errcode = 'P0001',
      message = 'payout_conflict',
      detail = 'That payment id is already used for another payment.';
  end if;
  return query select header.id, false;
end;
$$;

comment on function public.record_payout(uuid, public.payout_kind, public.money_amount, date, uuid, text, timestamptz, text, text) is
  'Admin (D276, D278): record a month-end payment: mechanic_pay (p_staff_id, p_period_month), cult_commons (p_period_month), reserve_transfer (p_period_month: money moved into the services reserve''s account) or reserve_labour (p_staff_id or p_payee_name; the month of p_paid_at unless given). It may be more than is outstanding (operator first). Replay-safe by id with a request fingerprint (payout_conflict otherwise).';

-- ---------------------------------------------------------------------------
-- private.payout_figures: what payout_summary returns, with no access check.
-- Called only by payout_summary (admins) and my_service_pay (the caller's
-- own mechanic row), so the two always agree.
-- ---------------------------------------------------------------------------
drop function public.payout_summary(date);

create function private.payout_figures(p_month date)
returns table (
  party text,
  staff_id uuid,
  consignor_id uuid,
  display_name text,
  period_month date,
  currency text,
  service_revenue numeric,
  service_after_cc numeric,
  top_up numeric,
  monthly_cap numeric,
  owed numeric,
  paid numeric,
  outstanding numeric,
  carry_over numeric,
  carry_from date,
  balance numeric,
  labour numeric,
  item_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_month date;
  v_next date;
  v_track date;
  v_start date;
  v_settled boolean;
  v_currency text := private.shop_currency();
begin
  if p_month is null then
    raise exception 'p_month is required' using errcode = '22004';
  end if;
  v_month := pg_catalog.date_trunc('month', p_month::timestamp)::date;
  v_next := (v_month + interval '1 month')::date;
  -- Tracking starts at the earliest pay rule's month; payouts never move it
  -- (with no rule at all, the earliest non-reversed payout's month). A
  -- month before it is settled: its figures show for reference, but nothing
  -- in it is outstanding, the reserve account has no balance yet, and the
  -- total leaves it out. Payouts against it show as paid in that month only.
  v_track := coalesce(
    (select min(r.effective_from) from public.service_pay_rules r),
    (select min(p.period_month) from public.payouts p
     where not exists (select 1 from public.payout_reversals x where x.payout_id = p.id)),
    v_month
  );
  v_start := least(v_track, v_month);
  v_settled := v_month < v_track;

  return query
    with r as materialized (
      -- The Reports rows (D100 sale basis), shop currency, fee entries
      -- included for an admin (view_costs): Σ cult_commons_share per month
      -- is report_period_summary's cult_commons_share. Service lines are
      -- entry_kind 'line', the same for every caller.
      select pg_catalog.date_trunc('month', x.recognized_day::timestamp)::date as m,
             x.source, x.entry_kind, x.line_type, x.lead_mechanic_id,
             x.sale_total, x.cult_commons_share
      from private.report_rows(v_start, v_next - 1, 'sale') x
    ),
    svc as (
      select r.m, r.lead_mechanic_id as sid,
             sum(r.sale_total) as revenue,
             sum(r.sale_total - r.cult_commons_share) as after_cc
      from r
      where r.source = 'work_order' and r.entry_kind = 'line' and r.line_type = 'service'
      group by r.m, r.lead_mechanic_id
    ),
    rules_in_force as (
      select k.m, k.sid,
             (select pr.monthly_cap::numeric
              from public.service_pay_rules pr
              where pr.staff_id = k.sid and pr.effective_from <= k.m
              order by pr.effective_from desc, pr.created_at desc, pr.id desc
              limit 1) as cap
      from (
        select g::date as m, s.sid
        from pg_catalog.generate_series(v_start::timestamp, v_month::timestamp, interval '1 month') g
        cross join (select distinct pr.staff_id as sid from public.service_pay_rules pr) s
      ) k
    ),
    po as (
      select p.kind, p.period_month as m, p.staff_id as sid, p.amount::numeric as amount
      from public.payouts p
      where p.period_month < v_next
        and p.period_month >= v_start
        and p.currency::text = v_currency
        and not exists (select 1 from public.payout_reversals x where x.payout_id = p.id)
    ),
    own as (
      -- Each mechanic with a rule in force in the month, with their own
      -- service after CC (0 when they led no service that month).
      select ru.m, ru.sid, ru.cap,
             coalesce(s.revenue, 0.00) as revenue, coalesce(s.after_cc, 0.00) as own
      from rules_in_force ru
      left join svc s on s.m = ru.m and s.sid = ru.sid
      where ru.cap is not null
    ),
    months as (
      -- other = every service line not counted as a mechanic's own;
      -- labour = the month's ad hoc labour from the reserve.
      select g::date as m,
             coalesce((select sum(s.revenue) from svc s where s.m = g::date), 0.00)
               - coalesce((select sum(o.revenue) from own o where o.m = g::date), 0.00) as other_revenue,
             coalesce((select sum(s.after_cc) from svc s where s.m = g::date), 0.00)
               - coalesce((select sum(o.own) from own o where o.m = g::date), 0.00) as other,
             coalesce((select sum(o.own) from own o where o.m = g::date), 0.00) as own_total,
             coalesce((select sum(po.amount) from po where po.kind = 'reserve_labour' and po.m = g::date), 0.00)
               as labour,
             coalesce((select sum(po.amount) from po where po.kind = 'reserve_transfer' and po.m = g::date), 0.00)
               as transferred
      from pg_catalog.generate_series(v_start::timestamp, v_month::timestamp, interval '1 month') g
    ),
    alloc as (
      -- room = how much top-up takes the mechanic to the cap; the pool
      -- (other - labour, never below 0) fills it in staff-name order.
      select o.m, o.sid, o.cap, o.revenue, o.own,
             greatest(o.cap - o.own, 0.00) as room,
             coalesce(sum(greatest(o.cap - o.own, 0.00)) over (
               partition by o.m order by st.display_name, o.sid
               rows between unbounded preceding and 1 preceding), 0.00) as room_before
      from own o
      join public.staff st on st.id = o.sid
    ),
    topped as (
      select a.m, a.sid, a.cap, a.revenue, a.own,
             least(a.room, greatest(greatest(mo.other - mo.labour, 0.00) - a.room_before, 0.00)) as top_up
      from alloc a
      join months mo on mo.m = a.m
    ),
    pay as (
      select t.m, t.sid, t.revenue, t.own as after_cc, t.top_up,
             greatest(least(t.cap, t.own + t.top_up), 0.00) as pay
      from topped t
    ),
    reserve_months as (
      -- D278: the transfer due = own + other - pay (the D276 change plus
      -- the labour, which is paid out of the reserve account).
      select mo.m, mo.other_revenue, mo.other, mo.labour, mo.transferred,
             mo.own_total + mo.other
               - coalesce((select sum(pa.pay) from pay pa where pa.m = mo.m), 0.00) as due
      from months mo
    ),
    mech as (
      select pr.staff_id as sid from public.service_pay_rules pr where pr.effective_from < v_next
      union
      select po.sid from po where po.kind = 'mechanic_pay'
    ),
    mech_rows as (
      select me.sid,
             coalesce((select sum(s.revenue) from svc s where s.sid = me.sid and s.m = v_month), 0.00) as revenue,
             coalesce((select sum(s.after_cc) from svc s where s.sid = me.sid and s.m = v_month), 0.00) as after_cc,
             coalesce((select sum(pa.top_up) from pay pa where pa.sid = me.sid and pa.m = v_month), 0.00) as top_up,
             (select ru.cap from rules_in_force ru where ru.sid = me.sid and ru.m = v_month) as cap,
             coalesce((select sum(pa.pay) from pay pa where pa.sid = me.sid and pa.m = v_month), 0.00) as owed,
             coalesce((select sum(po.amount) from po
                       where po.kind = 'mechanic_pay' and po.sid = me.sid and po.m = v_month), 0.00) as paid,
             coalesce((select sum(pa.pay) from pay pa where pa.sid = me.sid and pa.m < v_month), 0.00)
               - coalesce((select sum(po.amount) from po
                           where po.kind = 'mechanic_pay' and po.sid = me.sid and po.m < v_month), 0.00)
               as carry,
             -- The earliest earlier month still owed (the page links to it).
             (select min(x.m) from (
                select y.m from (
                  select pa.m, pa.pay as amt from pay pa where pa.sid = me.sid and pa.m < v_month
                  union all
                  select po.m, -po.amount from po
                  where po.kind = 'mechanic_pay' and po.sid = me.sid and po.m < v_month
                ) y
                group by y.m
                having sum(y.amt) > 0
              ) x) as carry_from
      from mech me
    ),
    cc as (
      select coalesce((select sum(r.cult_commons_share) from r where r.m = v_month), 0.00) as owed,
             coalesce((select sum(po.amount) from po where po.kind = 'cult_commons' and po.m = v_month), 0.00)
               as paid,
             coalesce((select sum(r.cult_commons_share) from r where r.m < v_month), 0.00)
               - coalesce((select sum(po.amount) from po where po.kind = 'cult_commons' and po.m < v_month), 0.00)
               as carry,
             (select min(x.m) from (
                select y.m from (
                  select r.m, r.cult_commons_share as amt from r where r.m < v_month
                  union all
                  select po.m, -po.amount from po where po.kind = 'cult_commons' and po.m < v_month
                ) y
                group by y.m
                having sum(y.amt) > 0
              ) x) as carry_from
    ),
    res as (
      select c.other_revenue, c.other, c.labour, c.due, c.transferred,
             coalesce((select sum(e.due - e.transferred) from reserve_months e where e.m < v_month), 0.00)
               as carry,
             (select min(e.m) from reserve_months e
              where e.m < v_month and e.due - e.transferred > 0) as carry_from,
             -- The account: what was moved in less the labour paid from it.
             case when v_settled then 0.00
                  else coalesce((select sum(e.transferred - e.labour) from reserve_months e), 0.00)
             end as balance
      from reserve_months c
      where c.m = v_month
    ),
    cons as (
      select l.consignor_id as cid, l.display_name as name, l.outstanding as outstanding,
             l.awaiting_settlement_items as items
      from reporting.consignor_ledger l
      where l.outstanding > 0
    ),
    total as (
      select coalesce((select sum(greatest(mr.owed - mr.paid + mr.carry, 0.00)) from mech_rows mr
                       where not v_settled), 0.00)
             + coalesce((select greatest(c.owed - c.paid + c.carry, 0.00) from cc c where not v_settled), 0.00)
             + coalesce((select greatest(rs.due - rs.transferred + rs.carry, 0.00) from res rs
                         where not v_settled), 0.00)
             + coalesce((select sum(cs.outstanding) from cons cs), 0.00) as amount
    ),
    out_rows as (
      select 1 as ord, 'mechanic'::text as party, mr.sid as staff_id, null::uuid as consignor_id,
             st.display_name::text as display_name, mr.revenue as service_revenue,
             mr.after_cc as service_after_cc, mr.top_up as top_up, mr.cap as monthly_cap,
             mr.owed as owed, mr.paid as paid,
             case when v_settled then 0.00 else mr.owed - mr.paid end as outstanding, mr.carry as carry_over, mr.carry_from as carry_from,
             null::numeric as balance, null::numeric as labour, null::integer as item_count
      from mech_rows mr
      join public.staff st on st.id = mr.sid
      union all
      select 2, 'cult_commons', null, null, 'Cult Commons', null, null, null, null, c.owed, c.paid,
             case when v_settled then 0.00 else c.owed - c.paid end, c.carry, c.carry_from, null, null, null
      from cc c
      union all
      select 3, 'reserve', null, null, 'Services reserve', rs.other_revenue, rs.other, null, null,
             rs.due, rs.transferred,
             case when v_settled then 0.00 else rs.due - rs.transferred end,
             rs.carry, rs.carry_from, rs.balance, rs.labour, null
      from res rs
      union all
      select 4, 'consignors', null, null, 'Consignors', null, null, null, null,
             coalesce((select sum(cs.outstanding) from cons cs), 0.00), null,
             coalesce((select sum(cs.outstanding) from cons cs), 0.00), null, null, null, null,
             (select count(*) from cons)::integer
      union all
      select 5, 'consignor', null, cs.cid, cs.name::text, null, null, null, null, cs.outstanding, null,
             cs.outstanding, null, null, null, null, cs.items::integer
      from cons cs
      union all
      -- carry_from on the total row = the month tracking starts.
      select 6, 'total', null, null, 'Total to transfer', null, null, null, null, t.amount, null, t.amount,
             null, v_track, null, null, null
      from total t
    )
    select o.party, o.staff_id, o.consignor_id, o.display_name, v_month, v_currency,
           o.service_revenue, o.service_after_cc, o.top_up, o.monthly_cap, o.owed, o.paid, o.outstanding,
           o.carry_over, o.carry_from, o.balance, o.labour, o.item_count
    from out_rows o
    order by o.ord, o.outstanding desc nulls last, o.display_name;
end;
$$;

comment on function private.payout_figures(date) is
  'D276, D277, D278: the figures of payout_summary for the month of p_month, with no access check. Called only by payout_summary (admins) and my_service_pay (the caller''s own mechanic row), so the two always agree. See payout_summary for the rows.';

-- ---------------------------------------------------------------------------
-- payout_summary (admin), now with the reserve's transfer (D278)
-- ---------------------------------------------------------------------------
create function public.payout_summary(p_month date)
returns table (
  party text,
  staff_id uuid,
  consignor_id uuid,
  display_name text,
  period_month date,
  currency text,
  service_revenue numeric,
  service_after_cc numeric,
  top_up numeric,
  monthly_cap numeric,
  owed numeric,
  paid numeric,
  outstanding numeric,
  carry_over numeric,
  carry_from date,
  balance numeric,
  labour numeric,
  item_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query select f.* from private.payout_figures(p_month) f;
end;
$$;

comment on function public.payout_summary(date) is
  'Admin (D276, D278): for the month of p_month, one row per party: mechanic (each staff member with a service pay rule from before the next month, or paid: service_revenue and service_after_cc (own) of the service lines on jobs they led, top_up = their share of greatest(other service after CC - that month''s ad hoc labour, 0) in staff-name order, monthly_cap in force, owed = pay = greatest(least(cap, own + top_up), 0), paid, outstanding = owed - paid, carry_over = earlier months'' outstanding, carry_from = the earliest earlier month still owed), cult_commons (owed = report_period_summary''s cult_commons_share for the month, net of fees; paid, outstanding, carry_over, carry_from), reserve (service_revenue and service_after_cc = the other service, owed = the transfer due = own + other - pay, paid = transferred (reserve_transfer), outstanding = owed - paid, carry_over and carry_from as for the others, labour = the month''s ad hoc labour, balance = the reserve account = Σ transfers - Σ labour up to the month), consignors (owed = outstanding = Σ positive consignor balances now, item_count = how many), consignor (one per consignor owed, from reporting.consignor_ledger) and total (owed = outstanding = Σ greatest(outstanding + carry_over, 0) for mechanics, Cult Commons and the reserve, plus the consignors; carry_from = the month tracking starts). Carry-over and the reserve count from the earliest pay rule''s month (payouts never move it). A month before it is settled: mechanic, Cult Commons and reserve outstanding are 0 and left out of the total, and the reserve balance is 0. Derived live, never stored: a reopened job, a back-dated sale or ad hoc labour recorded after paying restates the month (R-137). The figures are private.payout_figures''.';

-- ---------------------------------------------------------------------------
-- list_payouts (admin): a reserve transfer is paid to the services reserve
-- ---------------------------------------------------------------------------
create or replace function public.list_payouts(p_month date)
returns table (
  id uuid,
  kind public.payout_kind,
  period_month date,
  staff_id uuid,
  payee text,
  amount numeric,
  currency text,
  paid_at timestamptz,
  reference text,
  notes text,
  created_by_name text,
  created_at timestamptz,
  reversed_at timestamptz,
  reversal_reason text,
  reversed_by_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_month date;
begin
  perform private.require_admin();
  if p_month is null then
    raise exception 'p_month is required' using errcode = '22004';
  end if;
  v_month := pg_catalog.date_trunc('month', p_month::timestamp)::date;
  return query
    select p.id, p.kind, p.period_month, p.staff_id,
           case p.kind
             when 'cult_commons' then 'Cult Commons'
             when 'reserve_transfer' then 'Services reserve'
             else coalesce(s.display_name::text, p.payee_name)
           end,
           p.amount::numeric, p.currency::text, p.paid_at, p.reference, p.notes,
           cb.display_name::text, p.created_at, x.created_at, x.reason, xb.display_name::text
    from public.payouts p
    left join public.staff s on s.id = p.staff_id
    left join public.staff cb on cb.id = p.created_by
    left join public.payout_reversals x on x.payout_id = p.id
    left join public.staff xb on xb.id = x.created_by
    where p.period_month = v_month
    order by p.paid_at desc, p.created_at desc, p.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- my_service_pay (any active staff member, D277): the caller's own row
-- ---------------------------------------------------------------------------
create function public.my_service_pay(p_month date)
returns table (
  -- 'pay': the month's figures (one row); 'payout': a payment to the caller.
  row_kind text,
  period_month date,
  currency text,
  -- The month tracking starts (Payouts' start); before it a month is settled.
  tracked_from date,
  settled boolean,
  monthly_cap numeric,
  service_revenue numeric,
  service_after_cc numeric,
  top_up numeric,
  pay numeric,
  paid numeric,
  outstanding numeric,
  carry_over numeric,
  carry_from date,
  payout_id uuid,
  amount numeric,
  paid_at timestamptz,
  reference text,
  reversed boolean,
  reversal_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := private.require_staff();
  v_month date;
begin
  if p_month is null then
    raise exception 'p_month is required' using errcode = '22004';
  end if;
  v_month := pg_catalog.date_trunc('month', p_month::timestamp)::date;
  -- No pay rule and never paid service pay: nothing at all.
  if not exists (select 1 from public.service_pay_rules r where r.staff_id = actor)
     and not exists (select 1 from public.payouts p where p.kind = 'mechanic_pay' and p.staff_id = actor) then
    return;
  end if;

  -- Their payout_summary row, as it is. A month before their rule starts
  -- has no row there: its figures are null.
  return query
    with f as materialized (
      select * from private.payout_figures(v_month)
    ),
    mine as (
      select f.* from f where f.party = 'mechanic' and f.staff_id = actor
    ),
    t as (
      select f.carry_from as tracked from f where f.party = 'total'
    )
    select 'pay'::text, v_month, private.shop_currency()::text, t.tracked, v_month < t.tracked,
           mine.monthly_cap, mine.service_revenue, mine.service_after_cc, mine.top_up,
           mine.owed, mine.paid, mine.outstanding, mine.carry_over, mine.carry_from,
           null::uuid, null::numeric, null::timestamptz, null::text, null::boolean, null::text
    from t
    left join mine on true;

  return query
    select 'payout'::text, p.period_month, p.currency::text, null::date, null::boolean,
           null::numeric, null::numeric, null::numeric, null::numeric,
           null::numeric, null::numeric, null::numeric, null::numeric, null::date,
           p.id, p.amount::numeric, p.paid_at, p.reference, x.payout_id is not null, x.reason
    from public.payouts p
    left join public.payout_reversals x on x.payout_id = p.id
    where p.kind = 'mechanic_pay' and p.staff_id = actor and p.period_month = v_month
    order by p.paid_at desc, p.created_at desc, p.id;
end;
$$;

comment on function public.my_service_pay(date) is
  'Staff (D277): the caller''s own service pay for the month of p_month. One row_kind ''pay'' row: their payout_summary mechanic row as it is (monthly_cap, service_revenue, service_after_cc (own), top_up, pay = owed, paid, outstanding, carry_over, carry_from; null before their rule starts), with tracked_from (where Payouts starts counting) and settled; then one row_kind ''payout'' row per mechanic_pay payment to them for the month, reversed or not (amount, paid_at, reference, reversed, reversal_reason). Nothing about Cult Commons, consignors, the reserve, other staff, ad hoc labour or the totals. Nothing at all when the caller has no pay rule and was never paid service pay.';

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function private.payout_figures(date) from public, anon, authenticated, service_role;

revoke all on function
  public.payout_summary(date),
  public.my_service_pay(date)
from public, anon, authenticated, service_role;

grant execute on function
  public.payout_summary(date),
  public.my_service_pay(date)
to authenticated;
