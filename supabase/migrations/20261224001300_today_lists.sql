set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- THE LISTS ON TODAY IN ONE READ (ADR-031). No table, rule or access changes.
--
-- Today sent up to 18 requests in five steps: the dashboard first, then one
-- request for each list under it. Each is a transaction, often on a new
-- connection. public.today_lists reads every list in one request, so the
-- page needs two that start together: the figures (today_dashboard) and the
-- lists.
--
--   public.today_lists              one document with a key for each list.
--   public.operational_exceptions   also says how many there are in all, so
--                                   nobody reads the exceptions a second
--                                   time only to count them.
--   public.work_order_activity_on   finds the day's jobs by a time range
--                                   and totals only those; it used to total
--                                   every job ever made.

-- ---------------------------------------------------------------------------
-- public.work_order_activity_on: the same rows. The day is a range of time,
-- so nothing is worked out for jobs outside it, and a job's total is read
-- for the jobs found (OFFSET 0 keeps the view from being totalled as a whole).
-- ---------------------------------------------------------------------------
create or replace function public.work_order_activity_on(on_day date default null)
returns table (
  work_order_id uuid,
  job_number text,
  status public.work_order_status,
  customer_id uuid,
  customer_label text,
  bike_id uuid,
  bike_title text,
  lead_mechanic_name text,
  checked_in_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  ready_for_collection_at timestamptz,
  collected_at timestamptz,
  cancelled_at timestamptz,
  checked_in_on_day boolean,
  started_on_day boolean,
  completed_on_day boolean,
  ready_on_day boolean,
  collected_on_day boolean,
  cancelled_on_day boolean,
  is_open boolean,
  is_overdue boolean,
  age_days integer,
  sale_total numeric,
  currency text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d date;
  day_from timestamptz;
  day_to timestamptz;
begin
  perform private.require_staff();
  d := coalesce(work_order_activity_on.on_day, private.shop_today());
  day_from := private.shop_day_start(d);
  day_to := private.shop_day_start(d + 1);

  return query
    select
      wa.work_order_id,
      wa.job_number,
      wa.status,
      wa.customer_id,
      private.customer_label(c.first_name, c.last_name, c.display_name, c.email::text, c.phone),
      wa.bike_id,
      (b.brand || ' ' || b.model || coalesce(' ' || b.variant, ''))::text,
      st.display_name::text,
      wa.checked_in_at,
      wa.started_at,
      wa.completed_at,
      wa.ready_for_collection_at,
      wa.collected_at,
      wa.cancelled_at,
      coalesce(wa.checked_in_at >= day_from and wa.checked_in_at < day_to, false),
      coalesce(wa.started_at >= day_from and wa.started_at < day_to, false),
      coalesce(wa.completed_at >= day_from and wa.completed_at < day_to, false),
      coalesce(wa.ready_for_collection_at >= day_from and wa.ready_for_collection_at < day_to, false),
      coalesce(wa.collected_at >= day_from and wa.collected_at < day_to, false),
      coalesce(wa.cancelled_at >= day_from and wa.cancelled_at < day_to, false),
      wa.is_open,
      wa.is_overdue,
      wa.age_days,
      coalesce(t.sale_total, 0)::numeric,
      wa.currency
    from reporting.work_order_activity wa
    join public.customers c on c.id = wa.customer_id
    join public.bikes b on b.id = wa.bike_id
    left join public.staff st on st.id = wa.lead_mechanic_id
    left join lateral (
      select x.sale_total
      from public.work_order_totals x
      where x.work_order_id = wa.work_order_id
      offset 0
    ) t on true
    where (wa.checked_in_at >= day_from and wa.checked_in_at < day_to)
       or (wa.started_at >= day_from and wa.started_at < day_to)
       or (wa.completed_at >= day_from and wa.completed_at < day_to)
       or (wa.ready_for_collection_at >= day_from and wa.ready_for_collection_at < day_to)
       or (wa.collected_at >= day_from and wa.collected_at < day_to)
       or (wa.cancelled_at >= day_from and wa.cancelled_at < day_to)
    order by wa.job_number;
end;
$$;

-- ---------------------------------------------------------------------------
-- public.operational_exceptions: the same rows and order, and the number of
-- exceptions the caller may see, counted before the list is cut
-- ---------------------------------------------------------------------------
drop function public.operational_exceptions(integer);

create function public.operational_exceptions(max_rows integer default 50)
returns table (
  kind text,
  severity text,
  entity_type text,
  entity_id uuid,
  entity_label text,
  subject_label text,
  days integer,
  quantity integer,
  since timestamptz,
  issue text,
  short_id text,
  title text,
  detail text,
  amount numeric,
  currency text,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
begin
  perform private.require_staff();

  return query
    with oe as materialized (
      select o.* from reporting.operational_exceptions o
    ),
    visible as (
      select k.kind from (select distinct oe.kind from oe) k where private.exception_visible(k.kind)
    )
    select oe.kind, oe.severity, oe.entity_type, oe.entity_id, oe.entity_label, oe.subject_label,
           oe.days, oe.quantity, oe.since,
           oe.issue, oe.short_id, oe.title, oe.detail, oe.amount, oe.currency,
           (count(*) over ())::integer
    from oe
    where oe.kind in (select v.kind from visible v)
    order by (oe.severity = 'danger') desc, oe.since asc nulls last, oe.kind, oe.entity_label, oe.entity_id
    limit greatest(1, least(coalesce(operational_exceptions.max_rows, 50), 200));
end;
$$;

comment on function public.operational_exceptions(integer) is
  'Active staff: operational exceptions (D34, extended D106-D108) the caller may see (private.exception_visible, D108), danger first, then oldest; max_rows clamped to 1..200. Phase 5''s nine columns, then issue, short_id, title, detail, amount and currency (amount: unsettled_consignment''s outstanding), and total_count: how many the caller may see in all, on every row.';

-- ---------------------------------------------------------------------------
-- public.today_lists
-- ---------------------------------------------------------------------------
create function public.today_lists(on_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
declare
  empty constant jsonb := '[]'::jsonb;
  today date;
  d date;
  parts text[] := array['entries', 'adjustments', 'activity', 'week'];
  part text;
  list jsonb;
  lists jsonb;
begin
  perform private.require_staff();
  today := private.shop_today();
  d := coalesce(today_lists.on_day, today);
  if d > today then
    raise exception using
      errcode = 'P0001',
      message = 'report_range_invalid',
      detail = 'Today shows today or an earlier day.';
  end if;
  if d = today then
    parts := parts || array['arrivals', 'low_stock', 'counter_review', 'payouts', 'my_pay', 'exceptions'];
  end if;
  lists := jsonb_build_object('day', d);

  -- The checks below only leave out what the caller has no use for: the
  -- functions they call decide access themselves, as they did when the page
  -- called each of them.
  foreach part in array parts loop
    list := null;
    begin
      case part
        -- What makes up the day's money (D32).
        when 'entries' then
          if private.has_permission('view_financial_reports') then
            select coalesce(jsonb_agg(to_jsonb(f) - 'ordinality' order by f.ordinality), empty) into list
            from public.financial_lines(d, d) with ordinality f;
          end if;

        when 'adjustments' then
          select coalesce(jsonb_agg(to_jsonb(a) - 'ordinality' order by a.ordinality), empty) into list
          from public.stock_adjustments_on(d) with ordinality a;

        when 'activity' then
          select coalesce(jsonb_agg(to_jsonb(w) - 'ordinality' order by w.ordinality), empty) into list
          from public.work_order_activity_on(d) with ordinality w;

        when 'week' then
          select coalesce(jsonb_agg(to_jsonb(s) order by s.day), empty) into list
          from public.daily_summary(d - 6, d) s;

        -- Booked or confirmed for today and not arrived yet (D41).
        when 'arrivals' then
          with expected as materialized (
            select a.id, a.starts_at, a.ends_at, a.status, a.created_at, t.name as type_name,
                   c.first_name, c.last_name, c.display_name, c.email, c.phone
            from public.appointments a
            join public.customers c on c.id = a.customer_id
            join public.appointment_types t on t.id = a.appointment_type_id
            where a.starts_at >= private.shop_day_start(d)
              and a.starts_at < private.shop_day_start(d + 1)
              and a.status in ('booked', 'confirmed')
          )
          select jsonb_build_object(
            'expected', (select count(*) from expected),
            'rows', coalesce(jsonb_agg(to_jsonb(f) order by f.starts_at, f.created_at), empty)
          ) into list
          from (select e.* from expected e order by e.starts_at, e.created_at limit 5) f;

        -- The largest shortfalls, and whether Reorder has anything to offer:
        -- only shop-owned stock is purchased (D62).
        when 'low_stock' then
          with low as materialized (
            select ls.*, row_number() over (order by ls.shortfall desc, ls.short_id) as place
            from reporting.low_stock ls
          )
          select jsonb_build_object(
            'rows', (select coalesce(jsonb_agg(to_jsonb(l) - 'place' order by l.place), empty)
                     from low l where l.place <= 5),
            'reorder', private.has_permission('manage_purchasing') and exists (
              select 1 from low l join public.products p on p.id = l.product_id
              where p.ownership_type = 'shop_owned')
          ) into list;

        -- D270, D272: counter payments a mechanic recorded, oldest first, for
        -- an admin or manager to review.
        when 'counter_review' then
          if private.can_record_refunds() then
            with waiting as materialized (
              select cp.id, cp.work_order_id, w.job_number, cp.kind, cp.amount, cp.currency, cp.method,
                     cp.received_at, cp.reference, st.display_name as recorded_by, cp.created_at
              from public.counter_payments cp
              left join public.work_orders w on w.id = cp.work_order_id
              left join public.staff st on st.id = cp.recorded_by
              where cp.needs_review
                and cp.reviewed_at is null
                and not exists (
                  select 1 from public.counter_payment_voids v where v.counter_payment_id = cp.id
                )
            )
            select jsonb_build_object(
              'total', (select count(*) from waiting),
              'rows', coalesce(jsonb_agg(to_jsonb(f) order by f.created_at), empty)
            ) into list
            from (select x.* from waiting x order by x.created_at limit 50) f;
          end if;

        -- D276: what the owner transfers for the month Payouts opens on, and
        -- who is owed for consigned items that sold (manage_consignments),
        -- which that figure includes, so an admin's are read once.
        when 'payouts' then
          if private.is_admin() then
            with f as materialized (select s.* from public.payout_summary() s)
            select jsonb_build_object(
              'to_pay', jsonb_build_object('month', t.period_month, 'total', t.owed, 'currency', t.currency),
              'owners', (
                select coalesce(jsonb_agg(jsonb_build_object(
                         'id', o.consignor_id, 'name', o.display_name,
                         'outstanding', o.outstanding, 'items', o.item_count)), empty)
                from f o where o.party = 'consignor')
            ) into list
            from f t where t.party = 'total';
          elsif private.has_permission('manage_consignments') then
            select jsonb_build_object(
              'to_pay', null,
              'owners', coalesce(jsonb_agg(jsonb_build_object(
                'id', l.consignor_id, 'name', l.display_name,
                'outstanding', l.outstanding, 'items', l.awaiting_settlement_items)), empty)
            ) into list
            from reporting.consignor_ledger l
            where l.outstanding > 0;
          end if;

        -- D277: the caller's own service pay; no rows without it.
        when 'my_pay' then
          select coalesce(jsonb_agg(to_jsonb(p) - 'ordinality' order by p.ordinality), empty) into list
          from public.my_service_pay() with ordinality p;

        when 'exceptions' then
          select jsonb_build_object(
            'total', coalesce(max(e.total_count), 0),
            'rows', coalesce(jsonb_agg(to_jsonb(e) - 'ordinality' order by e.ordinality), empty)
          ) into list
          from public.operational_exceptions(20) with ordinality e;
      end case;
    exception when others then
      -- One list that cannot be read must not take the others with it: the
      -- page says so in its place.
      list := jsonb_build_object('error', sqlstate);
    end;
    lists := lists || jsonb_build_object(part, list);
  end loop;

  return lists;
end;
$$;

comment on function public.today_lists(date) is
  'Active staff: every list on Today for on_day (null = today; a future day raises report_range_invalid) as one document (ADR-031): day, entries (financial_lines; null without view_financial_reports), adjustments (stock_adjustments_on), activity (work_order_activity_on) and week (daily_summary of the seven days to it); for today only also arrivals (the first 5 still expected, and how many), low_stock (the first 5, and whether Reorder has anything to offer, D62), counter_review (admins and managers: the first 50 counter payments to review, and how many, D272), payouts (admins: to_pay, the Payouts total for its default month, D276; manage_consignments: owners, the consignors still owed), my_pay (my_service_pay for its default month) and exceptions (the first 20 of operational_exceptions, and how many). A list that cannot be read is {"error": sqlstate}. The figures themselves come from today_dashboard.';

-- ---------------------------------------------------------------------------
-- Privileges (DATA-MODEL §15)
-- ---------------------------------------------------------------------------
revoke all on function
  public.operational_exceptions(integer),
  public.today_lists(date)
from public, anon, authenticated, service_role;

grant execute on function
  public.operational_exceptions(integer),
  public.today_lists(date)
to authenticated;
