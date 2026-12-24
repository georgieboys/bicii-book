set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- SERVICE PAY FROM THE SERVICE LINES ALONE, and the month the pay screens
-- open on. No figure changes: the D276 pay rule, the D278 reserve transfers
-- and D277 (a mechanic sees their own row, equal to the owner's) stay as they
-- are, to the cent.
--
-- Until now a mechanic's own figures were read out of private.payout_figures,
-- which works out every party: it built the whole Reports set for the Cult
-- Commons owed and the consignor ledger, only for my_service_pay to throw
-- both away.
--
-- 1. private.service_pay_figures(p_month) holds the service pay rule and
--    nothing else: one row per mechanic and one for the services reserve,
--    from the service lines, the pay rules and the payouts.
-- 2. private.payout_figures (behind payout_summary) reads it and adds Cult
--    Commons, the consignors and the total; my_service_pay reads the
--    caller's row of it. One function holds the rule, so the owner's page
--    and a mechanic's page cannot disagree (D277).
-- 3. payout_summary and my_service_pay take the month they open on when
--    p_month is left out: last month, or the month tracking starts when that
--    is later (private.payout_default_month). A given month works as before;
--    both return the month used in period_month.

-- ---------------------------------------------------------------------------
-- When tracking starts, and the month to open on
-- ---------------------------------------------------------------------------

-- The month payouts are tracked from: the earliest pay rule's. Payouts never
-- move it; with no rule at all it is the earliest non-reversed payout's
-- month, and with neither it is null.
create function private.payouts_tracked_from()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select min(r.effective_from) from public.service_pay_rules r),
    (select min(p.period_month) from public.payouts p
     where not exists (select 1 from public.payout_reversals x where x.payout_id = p.id))
  );
$$;

comment on function private.payouts_tracked_from() is
  'D276: the first month payouts are tracked: the earliest pay rule''s (payouts never move it); with no rule, the earliest non-reversed payout''s; null with neither.';

-- The month the pay screens open on as of an instant: last month in shop time
-- (it is month-end when the owner pays). When tracking starts after that,
-- last month would only say "settled", so it is the month tracking starts,
-- this month at the latest. The app worked it out itself until now, from the
-- pay rules alone: the one difference is a shop with payouts and no pay rule,
-- which now opens on the month tracking starts there too.
create function private.payout_default_month(as_of timestamptz)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  this_month constant date :=
    pg_catalog.date_trunc('month', private.shop_day(payout_default_month.as_of)::timestamp)::date;
  last_month constant date := (this_month - interval '1 month')::date;
  tracked constant date := private.payouts_tracked_from();
begin
  return case when tracked > last_month then least(tracked, this_month) else last_month end;
end;
$$;

comment on function private.payout_default_month(timestamptz) is
  'The month payout_summary and my_service_pay use when p_month is left out: last month in shop time, or the month tracking starts when that is later (this month at the latest).';

-- ---------------------------------------------------------------------------
-- private.service_pay_figures: the service pay rule (D276, D278)
-- ---------------------------------------------------------------------------

-- For the month of p_month: one 'mechanic' row per staff member with a pay
-- rule from before the next month, or paid, and one 'reserve' row (staff_id
-- null). For the reserve, service_revenue and service_after_cc are the other
-- service, owed is the transfer due and paid what was transferred. No access
-- check: payout_figures (admins, through payout_summary) and my_service_pay
-- (the caller's own row) are the only callers.
create function private.service_pay_figures(p_month date)
returns table (
  party text,
  staff_id uuid,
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
  labour numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_month date := pg_catalog.date_trunc('month', p_month::timestamp)::date;
  v_next date := (v_month + interval '1 month')::date;
  v_track date := coalesce(private.payouts_tracked_from(), v_month);
  v_start date := least(v_track, v_month);
  v_settled boolean := v_month < v_track;
  v_currency text := private.shop_currency();
  v_tz text := private.shop_timezone();
  v_from timestamptz := v_start::timestamp at time zone v_tz;
  v_to timestamptz := v_next::timestamp at time zone v_tz;
begin
  if p_month is null then
    raise exception 'p_month is required' using errcode = '22004';
  end if;

  return query
    with svc as materialized (
      -- The service lines Reports counts (the sale basis, D100): live lines
      -- of completed jobs in the shop's currency, by the shop month the job
      -- was completed in and the mechanic who led it (null: nobody did).
      select pg_catalog.date_trunc('month', wo.completed_at at time zone v_tz)::date as m,
             wo.lead_mechanic_id as sid,
             sum(l.sale_total::numeric) as revenue,
             sum(l.sale_total::numeric - l.cult_commons_share::numeric) as after_cc
      from public.work_orders wo
      join public.work_order_line_items l on l.work_order_id = wo.id
      where wo.completed_at >= v_from
        and wo.completed_at < v_to
        and l.voided_at is null
        and l.line_type = 'service'
        and l.currency::text = v_currency
      group by 1, 2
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
    )
    -- A month before tracking starts is settled: nothing in it is outstanding
    -- and the reserve account has no balance yet.
    select 'mechanic'::text, mr.sid, mr.revenue, mr.after_cc, mr.top_up, mr.cap, mr.owed, mr.paid,
           case when v_settled then 0.00 else mr.owed - mr.paid end,
           mr.carry, mr.carry_from, null::numeric, null::numeric
    from mech_rows mr
    union all
    select 'reserve', null, c.other_revenue, c.other, null, null, c.due, c.transferred,
           case when v_settled then 0.00 else c.due - c.transferred end,
           coalesce((select sum(e.due - e.transferred) from reserve_months e where e.m < v_month), 0.00),
           (select min(e.m) from reserve_months e where e.m < v_month and e.due - e.transferred > 0),
           -- The account: what was moved in less the labour paid from it.
           case when v_settled then 0.00
                else coalesce((select sum(e.transferred - e.labour) from reserve_months e), 0.00) end,
           c.labour
    from reserve_months c
    where c.m = v_month;
end;
$$;

comment on function private.service_pay_figures(date) is
  'D276, D277, D278: the service pay rule for the month of p_month, with no access check: one mechanic row per staff member on pay or paid, and the services reserve. Read by private.payout_figures (payout_summary, admins) and public.my_service_pay (the caller''s own row), so the two always agree. Reads the service lines, the pay rules and the payouts only.';

-- ---------------------------------------------------------------------------
-- private.payout_figures: every party, around service_pay_figures
-- ---------------------------------------------------------------------------
create or replace function private.payout_figures(p_month date)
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
  -- A month before tracking starts is settled: its figures show for
  -- reference, but nothing in it is outstanding and the total leaves it out.
  -- Payouts against it show as paid in that month only.
  v_track := coalesce(private.payouts_tracked_from(), v_month);
  v_start := least(v_track, v_month);
  v_settled := v_month < v_track;

  return query
    with sp as materialized (
      -- The mechanics and the services reserve (D276, D278).
      select f.* from private.service_pay_figures(v_month) f
    ),
    r as materialized (
      -- The Reports rows (D100 sale basis), shop currency, fee entries
      -- included for an admin (view_costs): Σ cult_commons_share per month
      -- is report_period_summary's cult_commons_share.
      select pg_catalog.date_trunc('month', x.recognized_day::timestamp)::date as m,
             sum(x.cult_commons_share) as cult_commons_share
      from private.report_rows(v_start, v_next - 1, 'sale') x
      group by 1
    ),
    po as (
      select p.period_month as m, p.amount::numeric as amount
      from public.payouts p
      where p.kind = 'cult_commons'
        and p.period_month < v_next
        and p.period_month >= v_start
        and p.currency::text = v_currency
        and not exists (select 1 from public.payout_reversals x where x.payout_id = p.id)
    ),
    cc as (
      select coalesce((select r.cult_commons_share from r where r.m = v_month), 0.00) as owed,
             coalesce((select sum(po.amount) from po where po.m = v_month), 0.00) as paid,
             coalesce((select sum(r.cult_commons_share) from r where r.m < v_month), 0.00)
               - coalesce((select sum(po.amount) from po where po.m < v_month), 0.00) as carry,
             (select min(x.m) from (
                select y.m from (
                  select r.m, r.cult_commons_share as amt from r where r.m < v_month
                  union all
                  select po.m, -po.amount from po where po.m < v_month
                ) y
                group by y.m
                having sum(y.amt) > 0
              ) x) as carry_from
    ),
    cons as (
      select l.consignor_id as cid, l.display_name as name, l.outstanding as outstanding,
             l.awaiting_settlement_items as items
      from reporting.consignor_ledger l
      where l.outstanding > 0
    ),
    total as (
      select coalesce((select sum(greatest(sp.owed - sp.paid + sp.carry_over, 0.00)) from sp
                       where not v_settled), 0.00)
             + coalesce((select greatest(c.owed - c.paid + c.carry, 0.00) from cc c where not v_settled), 0.00)
             + coalesce((select sum(cs.outstanding) from cons cs), 0.00) as amount
    ),
    out_rows as (
      select 1 as ord, sp.party as party, sp.staff_id as staff_id, null::uuid as consignor_id,
             st.display_name::text as display_name, sp.service_revenue as service_revenue,
             sp.service_after_cc as service_after_cc, sp.top_up as top_up, sp.monthly_cap as monthly_cap,
             sp.owed as owed, sp.paid as paid, sp.outstanding as outstanding, sp.carry_over as carry_over,
             sp.carry_from as carry_from, null::numeric as balance, null::numeric as labour,
             null::integer as item_count
      from sp
      join public.staff st on st.id = sp.staff_id
      where sp.party = 'mechanic'
      union all
      select 2, 'cult_commons', null, null, 'Cult Commons', null, null, null, null, c.owed, c.paid,
             case when v_settled then 0.00 else c.owed - c.paid end, c.carry, c.carry_from, null, null, null
      from cc c
      union all
      select 3, sp.party, null, null, 'Services reserve', sp.service_revenue, sp.service_after_cc, null, null,
             sp.owed, sp.paid, sp.outstanding, sp.carry_over, sp.carry_from, sp.balance, sp.labour, null
      from sp
      where sp.party = 'reserve'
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
  'D276, D277, D278: the figures of payout_summary for the month of p_month, with no access check: the mechanics and the reserve from private.service_pay_figures (which my_service_pay reads too), Cult Commons from the Reports rows, the consignors and the total. Called only by payout_summary (admins).';

-- ---------------------------------------------------------------------------
-- payout_summary (admin): p_month may be left out
-- ---------------------------------------------------------------------------
create or replace function public.payout_summary(p_month date default null)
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
  return query
    select f.*
    from private.payout_figures(coalesce(p_month, private.payout_default_month(pg_catalog.now()))) f;
end;
$$;

comment on function public.payout_summary(date) is
  'Admin (D276, D278): for the month of p_month (left out: last month, or the month tracking starts when that is later; period_month says which), one row per party: mechanic (each staff member with a service pay rule from before the next month, or paid: service_revenue and service_after_cc (own) of the service lines on jobs they led, top_up = their share of greatest(other service after CC - that month''s ad hoc labour, 0) in staff-name order, monthly_cap in force, owed = pay = greatest(least(cap, own + top_up), 0), paid, outstanding = owed - paid, carry_over = earlier months'' outstanding, carry_from = the earliest earlier month still owed), cult_commons (owed = report_period_summary''s cult_commons_share for the month, net of fees; paid, outstanding, carry_over, carry_from), reserve (service_revenue and service_after_cc = the other service, owed = the transfer due = own + other - pay, paid = transferred (reserve_transfer), outstanding = owed - paid, carry_over and carry_from as for the others, labour = the month''s ad hoc labour, balance = the reserve account = Σ transfers - Σ labour up to the month), consignors (owed = outstanding = Σ positive consignor balances now, item_count = how many), consignor (one per consignor owed, from reporting.consignor_ledger) and total (owed = outstanding = Σ greatest(outstanding + carry_over, 0) for mechanics, Cult Commons and the reserve, plus the consignors; carry_from = the month tracking starts). Carry-over and the reserve count from the earliest pay rule''s month (payouts never move it). A month before it is settled: mechanic, Cult Commons and reserve outstanding are 0 and left out of the total, and the reserve balance is 0. Derived live, never stored: a reopened job, a back-dated sale or ad hoc labour recorded after paying restates the month (R-137). The figures are private.payout_figures''.';

-- ---------------------------------------------------------------------------
-- my_service_pay (any active staff member, D277): p_month may be left out
-- ---------------------------------------------------------------------------
create or replace function public.my_service_pay(p_month date default null)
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
  v_track date;
begin
  -- No pay rule and never paid service pay: nothing at all.
  if not exists (select 1 from public.service_pay_rules r where r.staff_id = actor)
     and not exists (select 1 from public.payouts p where p.kind = 'mechanic_pay' and p.staff_id = actor) then
    return;
  end if;
  v_month := pg_catalog.date_trunc(
    'month', coalesce(p_month, private.payout_default_month(pg_catalog.now()))::timestamp)::date;
  v_track := coalesce(private.payouts_tracked_from(), v_month);

  -- Their payout_summary row, as it is: both read private.service_pay_figures.
  -- A month before their rule starts has no row there: its figures are null.
  return query
    select 'pay'::text, v_month, private.shop_currency()::text, v_track, v_month < v_track,
           mine.monthly_cap, mine.service_revenue, mine.service_after_cc, mine.top_up,
           mine.owed, mine.paid, mine.outstanding, mine.carry_over, mine.carry_from,
           null::uuid, null::numeric, null::timestamptz, null::text, null::boolean, null::text
    from (select 1) one
    left join private.service_pay_figures(v_month) mine
      on mine.party = 'mechanic' and mine.staff_id = actor;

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
  'Staff (D277): the caller''s own service pay for the month of p_month (left out: last month, or the month tracking starts when that is later; period_month says which). One row_kind ''pay'' row: their payout_summary mechanic row as it is (monthly_cap, service_revenue, service_after_cc (own), top_up, pay = owed, paid, outstanding, carry_over, carry_from; null before their rule starts), with tracked_from (where Payouts starts counting) and settled; then one row_kind ''payout'' row per mechanic_pay payment to them for the month, reversed or not (amount, paid_at, reference, reversed, reversal_reason). Nothing about Cult Commons, consignors, the reserve, other staff, ad hoc labour or the totals. Nothing at all when the caller has no pay rule and was never paid service pay.';

-- ---------------------------------------------------------------------------
-- Privileges: the new functions are private; the others keep theirs
-- ---------------------------------------------------------------------------
revoke all on function
  private.payouts_tracked_from(),
  private.payout_default_month(timestamptz),
  private.service_pay_figures(date)
from public, anon, authenticated, service_role;
