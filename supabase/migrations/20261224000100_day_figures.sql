set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- FASTER DAY FIGURES (ADR-031; RISKS R-059). The same columns, figures,
-- rules and access as before: only how they are read changes.
--
-- Until now reporting.daily_summary built every day from the first activity
-- to today and threw all but the asked days away, it read the recognised
-- entries three times (today_dashboard three times more), and it turned each
-- timestamp into a shop day with private.shop_day(), which reads the shop's
-- settings again for every row (R-059: 6 to 8 seconds for one day at a
-- year's volume).
--
--   private.first_activity_day   the first day of the summary series.
--   private.shop_day_figures     the figures of the asked days: the time
--                                zone and the range are read once, the
--                                entries once, through their time indexes,
--                                and money is not read for a caller who may
--                                not see it.
--   public.daily_summary, reporting.daily_summary, public.today_dashboard
--                                read it, so there is still one definition.
--   reporting.work_order_activity, reporting.appointment_daily and
--   public.financial_lines       the time zone read once per query.
--
-- daily_summary and today_dashboard run with jit = off, like the exception
-- functions (DATA-MODEL §14): compiling these wide plans took longer than
-- running them.

-- ---------------------------------------------------------------------------
-- The first day of the summary series
-- ---------------------------------------------------------------------------
create function private.first_activity_day()
returns date
language sql
stable
set search_path = ''
as $$
  -- least() ignores nulls; today when there is no activity at all.
  select private.shop_day(least(
    (select min(wo.checked_in_at) from public.work_orders wo),
    (select min(fl.recognized_at) from reporting.financial_lines fl),
    (select min(m.created_at) from public.inventory_movements m),
    (select min(a.starts_at) from public.appointments a),
    pg_catalog.now()
  ));
$$;

comment on function private.first_activity_day() is
  'The shop day the summary series starts on: the earliest check-in, recognised entry, stock movement or appointment, or today when there is none (D35).';

-- ---------------------------------------------------------------------------
-- Job activity: the time zone read once per query (appointment counts: below)
-- ---------------------------------------------------------------------------
create or replace view reporting.work_order_activity
with (security_invoker = true)
as
  select
    a.work_order_id,
    a.job_number,
    a.status,
    a.customer_id,
    a.bike_id,
    a.lead_mechanic_id,
    a.appointment_id,
    a.currency,
    a.checked_in_at,
    a.started_at,
    a.completed_at,
    a.ready_for_collection_at,
    a.collected_at,
    a.cancelled_at,
    a.checked_in_day,
    a.started_day,
    a.completed_day,
    a.ready_day,
    a.collected_day,
    a.cancelled_day,
    a.is_open,
    -- D20: open more than 7 days after check-in.
    a.is_open and (pg_catalog.now() - a.checked_in_at) > interval '7 days' as is_overdue,
    case
      when a.is_open then a.today - a.checked_in_day
      else coalesce(a.completed_day, a.cancelled_day) - a.checked_in_day
    end as age_days,
    a.started_day - a.checked_in_day as days_to_start,
    a.completed_day - a.checked_in_day as days_to_complete,
    case
      when a.status in ('completed', 'ready_for_collection') then a.today - a.completed_day
      when a.status = 'collected' then a.collected_day - a.completed_day
    end as days_awaiting_collection,
    a.completed_at - a.checked_in_at as time_to_complete
  from (
    select
      wo.id as work_order_id,
      wo.job_number,
      wo.status,
      wo.customer_id,
      wo.bike_id,
      wo.lead_mechanic_id,
      wo.appointment_id,
      wo.currency::text as currency,
      wo.checked_in_at,
      wo.started_at,
      wo.completed_at,
      wo.ready_for_collection_at,
      wo.collected_at,
      wo.cancelled_at,
      (wo.checked_in_at at time zone k.tz)::date as checked_in_day,
      (wo.started_at at time zone k.tz)::date as started_day,
      (wo.completed_at at time zone k.tz)::date as completed_day,
      (wo.ready_for_collection_at at time zone k.tz)::date as ready_day,
      (wo.collected_at at time zone k.tz)::date as collected_day,
      (wo.cancelled_at at time zone k.tz)::date as cancelled_day,
      wo.status = any (k.open_statuses) as is_open,
      k.today
    from public.work_orders wo
    -- One row, read once per query (OFFSET 0 keeps the planner from copying
    -- the calls into every row).
    cross join (
      select
        private.shop_timezone() as tz,
        private.shop_today() as today,
        array(
          select s.status
          from pg_catalog.unnest(pg_catalog.enum_range(null::public.work_order_status)) s(status)
          where private.work_order_status_is_open(s.status)
        ) as open_statuses
      offset 0
    ) k
  ) a;

-- ---------------------------------------------------------------------------
-- The figures of the asked days
-- ---------------------------------------------------------------------------
create function private.shop_day_figures(p_from date, p_to date, p_fin boolean, p_costs boolean)
returns table (
  day date,
  jobs_checked_in integer,
  jobs_started integer,
  jobs_completed integer,
  jobs_ready_for_collection integer,
  jobs_collected integer,
  jobs_cancelled integer,
  currency text,
  lines_recognised integer,
  gross_sales numeric,
  cogs numeric,
  yield_total numeric,
  cult_commons_share numeric,
  bicii_yield_after_cc numeric,
  loss_lines integer,
  loss_total numeric,
  parts_consumed_qty integer,
  parts_consumed_lines integer,
  parts_returned_qty integer,
  stock_adjustments integer,
  significant_stock_adjustments integer,
  appointments_scheduled integer,
  appointments_arrived integer,
  appointments_no_show integer,
  consignment_sales integer,
  consignment_sales_total numeric,
  new_consignor_liability numeric,
  cost_pending_lines integer,
  stripe_fees numeric,
  stripe_fees_borne numeric,
  stripe_fee_pending_jobs integer,
  shopify_fees numeric,
  shopify_fees_borne numeric,
  shopify_fee_pending_sales integer,
  shopify_fee_pending_jobs integer
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_tz text := private.shop_timezone();
  v_currency text := private.shop_currency();
  v_today date := private.shop_today();
  v_start timestamptz := private.shop_day_start(p_from);
  v_end timestamptz := private.shop_day_start(p_to + 1);
  v_first date := p_from;
begin
  -- The series starts on the first activity day. Any check-in, movement or
  -- appointment before p_from means that day is not after p_from; only a
  -- range that starts earlier than all of them needs the exact day, which
  -- also reads the recognised entries.
  if not exists (select 1 from public.work_orders wo where wo.checked_in_at < v_start)
     and not exists (select 1 from public.inventory_movements m where m.created_at < v_start)
     and not exists (select 1 from public.appointments a where a.starts_at < v_start) then
    v_first := private.first_activity_day();
  end if;

  return query
    with
    flows as (
      -- D31: jobs by their CURRENT stamps.
      select
        (f.stamped_at at time zone v_tz)::date as d,
        count(*) filter (where f.kind = 'checked_in') as checked_in,
        count(*) filter (where f.kind = 'started') as started,
        count(*) filter (where f.kind = 'completed') as completed,
        count(*) filter (where f.kind = 'ready') as ready,
        count(*) filter (where f.kind = 'collected') as collected,
        count(*) filter (where f.kind = 'cancelled') as cancelled
      from (
        select 'checked_in'::text, wo.checked_in_at from public.work_orders wo
          where wo.checked_in_at >= v_start and wo.checked_in_at < v_end
        union all
        select 'started', wo.started_at from public.work_orders wo
          where wo.started_at >= v_start and wo.started_at < v_end
        union all
        select 'completed', wo.completed_at from public.work_orders wo
          where wo.completed_at >= v_start and wo.completed_at < v_end
        union all
        select 'ready', wo.ready_for_collection_at from public.work_orders wo
          where wo.ready_for_collection_at >= v_start and wo.ready_for_collection_at < v_end
        union all
        select 'collected', wo.collected_at from public.work_orders wo
          where wo.collected_at >= v_start and wo.collected_at < v_end
        union all
        select 'cancelled', wo.cancelled_at from public.work_orders wo
          where wo.cancelled_at >= v_start and wo.cancelled_at < v_end
      ) f(kind, stamped_at)
      group by 1
    ),
    -- The recognised entries of the range in the shop's currency, read once
    -- and only for a caller who may see money (D30).
    entries as materialized (
      select
        (fl.recognized_at at time zone v_tz)::date as d,
        fl.source, fl.entry_kind, fl.source_line_id, fl.document_id, fl.consignment_item_id,
        fl.quantity, fl.sale_total, fl.cost_total, fl.yield_total, fl.cult_commons_share,
        fl.bicii_yield_after_cc, fl.is_loss, fl.cost_pending,
        fl.stripe_fee, fl.stripe_fee_pending, fl.shopify_fee, fl.shopify_fee_pending
      from reporting.financial_lines fl
      where p_fin
        and fl.recognized_at >= v_start
        and fl.recognized_at < v_end
        and fl.currency = v_currency
    ),
    money as (
      select
        e.d,
        -- A fee entry is not a line (D273, D274).
        count(*) filter (where e.entry_kind = 'line') as lines_recognised,
        sum(e.sale_total) as gross_sales,
        sum(e.cost_total) as cogs,
        sum(e.yield_total) as yield_total,
        -- D1: the sum of the entries' own shares.
        sum(e.cult_commons_share) as cult_commons_share,
        sum(e.bicii_yield_after_cc) as bicii_yield_after_cc,
        count(*) filter (where e.is_loss) as loss_lines,
        sum(e.yield_total) filter (where e.is_loss) as loss_total,
        -- D14.
        count(*) filter (where e.cost_pending) as cost_pending_lines,
        -- D273: the day's Stripe fee entries.
        sum(e.stripe_fee) filter (where e.entry_kind = 'stripe_fee') as stripe_fees,
        -sum(e.cult_commons_share) filter (where e.entry_kind = 'stripe_fee') as stripe_fees_borne,
        count(*) filter (where e.entry_kind = 'stripe_fee' and e.stripe_fee_pending) as stripe_pending,
        -- D274: the day's Shopify fee entries (sales and completed jobs).
        sum(e.shopify_fee) filter (where e.entry_kind = 'shopify_fee') as shopify_fees,
        -sum(e.cult_commons_share) filter (where e.entry_kind = 'shopify_fee') as shopify_fees_borne,
        count(*) filter (
          where e.entry_kind = 'shopify_fee' and e.shopify_fee_pending and e.source = 'sale'
        ) as shopify_pending_sales,
        count(*) filter (
          where e.entry_kind = 'shopify_fee' and e.shopify_fee_pending and e.source = 'work_order'
        ) as shopify_pending_jobs
      from entries e
      group by e.d
    ),
    -- D44, D46: the entries that sold consigned stock, with their source
    -- line's payout snapshot.
    consigned as (
      select
        e.d,
        count(distinct e.document_id) as sales,
        sum(e.sale_total) as sales_total,
        sum(round(e.quantity * coalesce(sl.consignor_payout_snapshot, li.consignor_payout_snapshot), 2)) as liability
      from entries e
      left join public.sale_lines sl on e.source = 'sale' and sl.id = e.source_line_id
      left join public.work_order_line_items li on e.source = 'work_order' and li.id = e.source_line_id
      where e.consignment_item_id is not null
      group by e.d
    ),
    stock as (
      select
        (m.created_at at time zone v_tz)::date as d,
        -sum(m.quantity_delta) filter (where m.movement_type = 'job_consumption') as consumed_qty,
        count(distinct m.work_order_line_item_id) filter (where m.movement_type = 'job_consumption') as consumed_lines,
        sum(m.quantity_delta) filter (
          where m.movement_type = 'reversal' and o.movement_type = 'job_consumption'
        ) as returned_qty,
        count(*) filter (where m.movement_type in ('stock_adjustment', 'damaged')) as adjustments,
        -- D33 decides; only an adjustment can be a significant one, so the
        -- rule is not called for the other movements.
        count(*) filter (
          where case when m.movement_type in ('stock_adjustment', 'damaged') then
            private.is_significant_adjustment(
              m.movement_type,
              m.quantity_delta,
              m.inventory_unit_id is not null,
              coalesce(m.unit_cost_snapshot, p.default_direct_cost, 0)::numeric
            )
          end
        ) as significant
      from public.inventory_movements m
      join public.products p on p.id = m.product_id
      left join public.inventory_movements o on o.id = m.reversal_of_id
      where m.created_at >= v_start and m.created_at < v_end
      group by 1
    )
    select
      g.d,
      coalesce(f.checked_in, 0)::integer,
      coalesce(f.started, 0)::integer,
      coalesce(f.completed, 0)::integer,
      coalesce(f.ready, 0)::integer,
      coalesce(f.collected, 0)::integer,
      coalesce(f.cancelled, 0)::integer,
      case when p_fin then v_currency end,
      case when p_fin then coalesce(mo.lines_recognised, 0) end::integer,
      case when p_fin then coalesce(mo.gross_sales, 0) end::numeric,
      case when p_costs then coalesce(mo.cogs, 0) end::numeric,
      case when p_costs then coalesce(mo.yield_total, 0) end::numeric,
      case when p_costs then coalesce(mo.cult_commons_share, 0) end::numeric,
      case when p_costs then coalesce(mo.bicii_yield_after_cc, 0) end::numeric,
      case when p_costs then coalesce(mo.loss_lines, 0) end::integer,
      case when p_costs then coalesce(mo.loss_total, 0) end::numeric,
      coalesce(s.consumed_qty, 0)::integer,
      coalesce(s.consumed_lines, 0)::integer,
      coalesce(s.returned_qty, 0)::integer,
      coalesce(s.adjustments, 0)::integer,
      coalesce(s.significant, 0)::integer,
      -- D41, D44, D46: NULL, not 0, on a day outside the series.
      case when g.in_series then coalesce(ad.booked, 0) end::integer,
      case when g.in_series then coalesce(ad.arrived, 0) end::integer,
      case when g.in_series then coalesce(ad.no_shows, 0) end::integer,
      case when p_fin and g.in_series then coalesce(c.sales, 0) end::integer,
      case when p_fin and g.in_series then coalesce(c.sales_total, 0) end::numeric,
      case when p_costs and g.in_series then coalesce(c.liability, 0) end::numeric,
      case when p_fin then coalesce(mo.cost_pending_lines, 0) end::integer,
      case when p_costs then coalesce(mo.stripe_fees, 0.00) end::numeric,
      case when p_costs then coalesce(mo.stripe_fees_borne, 0.00) end::numeric,
      case when p_costs then coalesce(mo.stripe_pending, 0) end::integer,
      case when p_costs then coalesce(mo.shopify_fees, 0.00) end::numeric,
      case when p_costs then coalesce(mo.shopify_fees_borne, 0.00) end::numeric,
      case when p_costs then coalesce(mo.shopify_pending_sales, 0) end::integer,
      case when p_costs then coalesce(mo.shopify_pending_jobs, 0) end::integer
    from (
      -- Counted, not stepped: an infinite date is refused (22008) instead of
      -- being stepped to forever.
      select p_from + n as d, p_from + n between v_first and v_today as in_series
      from pg_catalog.generate_series(0, p_to - p_from) n
    ) g
    left join flows f on g.in_series and f.d = g.d
    left join money mo on g.in_series and mo.d = g.d
    left join consigned c on g.in_series and c.d = g.d
    left join stock s on g.in_series and s.d = g.d
    left join reporting.appointment_daily ad on g.in_series and ad.day = g.d
    order by g.d;
end;
$$;

comment on function private.shop_day_figures(date, date, boolean, boolean) is
  'The figures of each shop day from p_from to p_to (inclusive), zero-filled: the 27 reporting.daily_summary columns, then cost_pending_lines (D14) and the day''s Stripe and Shopify fee figures (D273, D274). No access check: p_fin (view_financial_reports) and p_costs (p_fin and view_costs) say what the caller may see; a figure they may not see is NULL and, without p_fin, no money is read (D30). Days before the first activity or after today have 0 flows and NULL appointment and consignment columns. Read by public.daily_summary, public.today_dashboard and reporting.daily_summary.';

-- ---------------------------------------------------------------------------
-- reporting.daily_summary: the same 27 columns, read from the function
-- ---------------------------------------------------------------------------
create or replace view reporting.daily_summary
with (security_invoker = true)
as
  select
    f.day,
    f.jobs_checked_in,
    f.jobs_started,
    f.jobs_completed,
    f.jobs_ready_for_collection,
    f.jobs_collected,
    f.jobs_cancelled,
    f.currency,
    f.lines_recognised,
    f.gross_sales,
    f.cogs,
    f.yield_total,
    f.cult_commons_share,
    f.bicii_yield_after_cc,
    f.loss_lines,
    f.loss_total,
    f.parts_consumed_qty,
    f.parts_consumed_lines,
    f.parts_returned_qty,
    f.stock_adjustments,
    f.significant_stock_adjustments,
    f.appointments_scheduled,
    f.appointments_arrived,
    f.appointments_no_show,
    f.consignment_sales,
    f.consignment_sales_total,
    f.new_consignor_liability
  from private.shop_day_figures(private.first_activity_day(), private.shop_today(), true, true) f;

-- Replaced after the view above, as every reader takes them (Today and the
-- reports read work_order_activity, then daily_summary, then this one), so
-- that applying this file cannot deadlock with a page being read.
create or replace view reporting.appointment_daily
with (security_invoker = true)
as
  select (a.starts_at at time zone (select private.shop_timezone()))::date as day,
         (count(*) filter (where a.status <> 'cancelled'))::integer as booked,
         (count(*) filter (where a.status in ('booked', 'confirmed')))::integer as expected,
         (count(*) filter (where a.status in ('arrived', 'checked_in', 'completed')))::integer as arrived,
         (count(*) filter (where a.status in ('checked_in', 'completed')))::integer as checked_in,
         (count(*) filter (where a.status = 'no_show'))::integer as no_shows,
         (count(*) filter (where a.status = 'cancelled'))::integer as cancelled
  from public.appointments a
  group by 1;

-- ---------------------------------------------------------------------------
-- public.daily_summary: the same checks and columns
-- ---------------------------------------------------------------------------
create or replace function public.daily_summary(from_day date default null, to_day date default null)
returns table (
  day date,
  jobs_checked_in integer,
  jobs_started integer,
  jobs_completed integer,
  jobs_ready_for_collection integer,
  jobs_collected integer,
  jobs_cancelled integer,
  currency text,
  lines_recognised integer,
  gross_sales numeric,
  cogs numeric,
  yield_total numeric,
  cult_commons_share numeric,
  bicii_yield_after_cc numeric,
  loss_lines integer,
  loss_total numeric,
  parts_consumed_qty integer,
  parts_consumed_lines integer,
  parts_returned_qty integer,
  stock_adjustments integer,
  significant_stock_adjustments integer,
  appointments_scheduled integer,
  appointments_arrived integer,
  appointments_no_show integer,
  consignment_sales integer,
  consignment_sales_total numeric,
  new_consignor_liability numeric
)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
declare
  fin boolean;
  costs boolean;
  first_day date;
  last_day date;
begin
  perform private.require_staff();
  fin := private.has_permission('view_financial_reports');
  costs := fin and private.has_permission('view_costs');

  first_day := coalesce(daily_summary.from_day, daily_summary.to_day, private.shop_today());
  last_day := coalesce(daily_summary.to_day, daily_summary.from_day, private.shop_today());
  if first_day > last_day then
    raise exception using
      errcode = 'P0001',
      message = 'report_range_invalid',
      detail = 'The start day is after the end day.';
  end if;
  if last_day - first_day > 365 then
    raise exception using
      errcode = 'P0001',
      message = 'report_range_invalid',
      detail = 'A daily summary covers at most 366 days.';
  end if;

  return query
    select
      f.day,
      f.jobs_checked_in,
      f.jobs_started,
      f.jobs_completed,
      f.jobs_ready_for_collection,
      f.jobs_collected,
      f.jobs_cancelled,
      f.currency,
      f.lines_recognised,
      f.gross_sales,
      f.cogs,
      f.yield_total,
      f.cult_commons_share,
      f.bicii_yield_after_cc,
      f.loss_lines,
      f.loss_total,
      f.parts_consumed_qty,
      f.parts_consumed_lines,
      f.parts_returned_qty,
      f.stock_adjustments,
      f.significant_stock_adjustments,
      f.appointments_scheduled,
      f.appointments_arrived,
      f.appointments_no_show,
      f.consignment_sales,
      f.consignment_sales_total,
      f.new_consignor_liability
    from private.shop_day_figures(first_day, last_day, fin, costs) f
    order by f.day;
end;
$$;

-- ---------------------------------------------------------------------------
-- public.today_dashboard: the same checks and columns; the day's figures are
-- read once. Counting what needs attention reads every exception, about 40%
-- of the call, and Today lists the exceptions anyway (public.today_lists):
-- with_exceptions false leaves the count out (null).
-- ---------------------------------------------------------------------------
drop function public.today_dashboard(date);

create function public.today_dashboard(on_day date default null, with_exceptions boolean default true)
returns table (
  day date,
  is_today boolean,
  generated_at timestamptz,
  can_see_financials boolean,
  can_see_costs boolean,
  jobs_checked_in integer,
  jobs_started integer,
  jobs_completed integer,
  jobs_ready_for_collection integer,
  jobs_collected integer,
  jobs_cancelled integer,
  currency text,
  lines_recognised integer,
  gross_sales numeric,
  cogs numeric,
  yield_total numeric,
  cult_commons_share numeric,
  bicii_yield_after_cc numeric,
  loss_lines integer,
  loss_total numeric,
  parts_consumed_qty integer,
  parts_consumed_lines integer,
  parts_returned_qty integer,
  stock_adjustments integer,
  significant_stock_adjustments integer,
  appointments_scheduled integer,
  appointments_arrived integer,
  appointments_no_show integer,
  consignment_sales integer,
  consignment_sales_total numeric,
  new_consignor_liability numeric,
  received_now integer,
  waiting_now integer,
  ready_to_start_now integer,
  in_progress_now integer,
  awaiting_collection_now integer,
  open_jobs_now integer,
  overdue_now integer,
  low_stock_now integer,
  exceptions_now integer,
  cost_pending_lines integer,
  stripe_fees numeric,
  stripe_fees_borne numeric,
  stripe_fee_pending_jobs integer,
  shopify_fees numeric,
  shopify_fees_borne numeric,
  shopify_fee_pending_sales integer,
  shopify_fee_pending_jobs integer
)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
declare
  fin boolean;
  costs boolean;
  today date;
  d date;
  snap_received integer;
  snap_waiting integer;
  snap_ready integer;
  snap_in_progress integer;
  snap_awaiting integer;
  snap_open integer;
  snap_overdue integer;
  snap_low_stock integer;
  snap_exceptions integer;
begin
  perform private.require_staff();
  fin := private.has_permission('view_financial_reports');
  costs := fin and private.has_permission('view_costs');
  today := private.shop_today();
  d := coalesce(today_dashboard.on_day, today);
  if d > today then
    raise exception using
      errcode = 'P0001',
      message = 'report_range_invalid',
      detail = 'The dashboard shows today or an earlier day.';
  end if;

  -- D31: the current snapshot, from status, for today only (grouped as
  -- BOARD_GROUPS in src/lib/workshop.ts).
  if d = today then
    select
      coalesce(sum(s.jobs) filter (where s.status in ('received', 'diagnosing')), 0)::integer,
      coalesce(sum(s.jobs) filter (where s.status in ('awaiting_customer', 'awaiting_parts', 'paused')), 0)::integer,
      coalesce(sum(s.jobs) filter (where s.status = 'ready_to_start'), 0)::integer,
      coalesce(sum(s.jobs) filter (where s.status = 'in_progress'), 0)::integer,
      coalesce(sum(s.jobs) filter (where s.status in ('completed', 'ready_for_collection')), 0)::integer,
      coalesce(sum(s.jobs) filter (where private.work_order_status_is_open(s.status)), 0)::integer
    into snap_received, snap_waiting, snap_ready, snap_in_progress, snap_awaiting, snap_open
    from (
      select wo.status, count(*) as jobs from public.work_orders wo group by wo.status
    ) s;

    select count(*)::integer into snap_overdue from reporting.work_order_activity wa where wa.is_overdue;
    select count(*)::integer into snap_low_stock from reporting.low_stock ls;
    if today_dashboard.with_exceptions then
      -- D108: only the kinds this caller may see (the visibility of each
      -- kind is decided once, by private.exception_visible).
      with oe as materialized (
        select o.kind from reporting.operational_exceptions o
      )
      select count(*)::integer into snap_exceptions
      from oe
      where oe.kind in (
        select k.kind from (select distinct x.kind from oe x) k where private.exception_visible(k.kind)
      );
    end if;
  end if;

  return query
    select
      d,
      d = today,
      pg_catalog.now(),
      fin,
      costs,
      f.jobs_checked_in,
      f.jobs_started,
      f.jobs_completed,
      f.jobs_ready_for_collection,
      f.jobs_collected,
      f.jobs_cancelled,
      f.currency,
      f.lines_recognised,
      f.gross_sales,
      f.cogs,
      f.yield_total,
      f.cult_commons_share,
      f.bicii_yield_after_cc,
      f.loss_lines,
      f.loss_total,
      f.parts_consumed_qty,
      f.parts_consumed_lines,
      f.parts_returned_qty,
      f.stock_adjustments,
      f.significant_stock_adjustments,
      f.appointments_scheduled,
      f.appointments_arrived,
      f.appointments_no_show,
      f.consignment_sales,
      f.consignment_sales_total,
      f.new_consignor_liability,
      snap_received,
      snap_waiting,
      snap_ready,
      snap_in_progress,
      snap_awaiting,
      snap_open,
      snap_overdue,
      snap_low_stock,
      snap_exceptions,
      f.cost_pending_lines,
      f.stripe_fees,
      f.stripe_fees_borne,
      f.stripe_fee_pending_jobs,
      f.shopify_fees,
      f.shopify_fees_borne,
      f.shopify_fee_pending_sales,
      f.shopify_fee_pending_jobs
    from private.shop_day_figures(d, d, fin, costs) f;
end;
$$;

comment on function public.today_dashboard(date, boolean) is
  'Active staff: one row for on_day (null = today; a future day raises report_range_invalid): the daily summary (gated by D30) plus, for today only, the current job snapshot grouped as BOARD_GROUPS, overdue (D20), low stock and, unless with_exceptions is false, the exceptions the caller may see (D31, D108: private.exception_visible), and the day''s cost-pending entries (D14; NULL without view_financial_reports). D273, view_costs (NULL otherwise): the day''s stripe_fees (less GST), stripe_fees_borne (what Cult Commons bore; cult_commons_share is already net of it) and stripe_fee_pending_jobs (jobs completed that day whose Stripe fee is not read yet: provisional). D274, view_costs: shopify_fees (the day''s sales'' and completed jobs'' shares of their orders'' Shopify Payments fees, less GST), shopify_fees_borne, shopify_fee_pending_sales and shopify_fee_pending_jobs (not read yet: provisional).';

-- ---------------------------------------------------------------------------
-- public.financial_lines: the same rows; the shop day is worked out with the
-- time zone read once (private.shop_day reads the settings for every row)
-- ---------------------------------------------------------------------------
create or replace function public.financial_lines(from_day date, to_day date)
returns table (
  entry_key text,
  source text,
  entry_kind text,
  source_line_id uuid,
  document_id uuid,
  document_number text,
  channel text,
  recognized_at timestamptz,
  recognized_day date,
  line_type text,
  service_id uuid,
  product_id uuid,
  inventory_unit_id uuid,
  category_id uuid,
  ownership_type text,
  consignment_item_id uuid,
  customer_id uuid,
  bike_id uuid,
  lead_mechanic_id uuid,
  description text,
  quantity numeric,
  unit_sale_price numeric,
  unit_direct_cost numeric,
  cult_commons_rate numeric,
  sale_total numeric,
  cost_total numeric,
  yield_total numeric,
  cult_commons_share numeric,
  bicii_yield_after_cc numeric,
  is_loss boolean,
  currency text,
  cost_pending boolean,
  stripe_fee numeric,
  stripe_fee_pending boolean,
  shopify_fee numeric,
  shopify_fee_pending boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  costs boolean;
  first_day date;
  last_day date;
  v_tz text := private.shop_timezone();
begin
  perform private.require_permission('view_financial_reports');
  costs := private.has_permission('view_costs');

  first_day := coalesce(financial_lines.from_day, financial_lines.to_day, private.shop_today());
  last_day := coalesce(financial_lines.to_day, financial_lines.from_day, private.shop_today());
  if first_day > last_day then
    raise exception using
      errcode = 'P0001',
      message = 'report_range_invalid',
      detail = 'The start day is after the end day.';
  end if;
  if last_day - first_day > 30 then
    raise exception using
      errcode = 'P0001',
      message = 'report_range_invalid',
      detail = 'Financial lines cover at most 31 days at a time.';
  end if;

  return query
    select
      fl.entry_key,
      fl.source,
      fl.entry_kind,
      fl.source_line_id,
      fl.document_id,
      fl.document_number,
      fl.channel,
      fl.recognized_at,
      (fl.recognized_at at time zone v_tz)::date,
      fl.line_type,
      fl.service_id,
      fl.product_id,
      fl.inventory_unit_id,
      fl.category_id,
      fl.ownership_type,
      fl.consignment_item_id,
      fl.customer_id,
      fl.bike_id,
      fl.lead_mechanic_id,
      fl.description,
      fl.quantity,
      fl.unit_sale_price,
      case when costs then fl.unit_direct_cost end,
      case when costs then fl.cult_commons_rate end,
      fl.sale_total,
      case when costs then fl.cost_total end,
      case when costs then fl.yield_total end,
      case when costs then fl.cult_commons_share end,
      case when costs then fl.bicii_yield_after_cc end,
      case when costs then fl.is_loss end,
      fl.currency,
      fl.cost_pending,
      case when costs then fl.stripe_fee end,
      case when costs then fl.stripe_fee_pending end,
      case when costs then fl.shopify_fee end,
      case when costs then fl.shopify_fee_pending end
    from reporting.financial_lines fl
    where fl.recognized_at >= private.shop_day_start(first_day)
      and fl.recognized_at < private.shop_day_start(last_day + 1)
      and (costs or fl.entry_kind = 'line')
    order by fl.recognized_at, fl.document_number, fl.entry_kind, fl.source_line_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges (DATA-MODEL §15). The replaced views and functions keep theirs.
-- ---------------------------------------------------------------------------
revoke all on function
  private.first_activity_day(),
  private.shop_day_figures(date, date, boolean, boolean),
  public.today_dashboard(date, boolean)
from public, anon, authenticated, service_role;

grant execute on function public.today_dashboard(date, boolean) to authenticated;
