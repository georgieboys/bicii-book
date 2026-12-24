set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- The staff search (DATA-MODEL §16 staff_search; SPEC §20): three digits
-- alone are a size or a model here (a 105 groupset, a 700 wheel, a 650
-- tyre). Since 20261224001700 a job is found by its customer and its bike,
-- above every match by words, so "105" put the job of somebody whose phone
-- number has those digits above the 105 parts themselves. Part of a phone or
-- serial number now brings jobs from four digits on ("the last four"); the
-- customer and the bike are still found by three, after the words. Names,
-- exact numbers and job numbers are as they were.
--
-- Only this function changes (create or replace keeps its grants).
create or replace function private.search_work_orders(q text, max_results integer, archived boolean)
returns table (kind text, id uuid, title text, subtitle text, short_id text, rank real)
language sql
stable
set search_path = ''
as $$
  with input as (
    select k.key, k.key ~ '^[0-9]{3}$' as size
    from (select private.search_key(q) as key) k
  ),
  -- The exact branch uses the job_number unique index.
  numbered as (
    select w.id, 1.0 as rank
    from public.work_orders w, input i
    where w.job_number
      = 'J-' || pg_catalog.lpad(pg_catalog.substring(i.key, '^J0*([0-9]{1,6})$'), 6, '0')
    union all
    select w.id, 0.6
    from public.work_orders w, input i
    where pg_catalog.length(i.key) >= 3
      and pg_catalog.replace(w.job_number, '-', '') like '%' || i.key || '%'
  ),
  named as (
    select
      w.id,
      -- staff_search puts equal ranks in order of title, so each job ranks a
      -- hair below the newer one. Its limit is 100: all stay above 0.9.
      0.92 - 0.0001 * (pg_catalog.row_number() over (order by w.checked_in_at desc, w.id) - 1) as rank
    from public.work_orders w
    where not private.work_order_status_is_closed(w.status)
      -- Every customer and bike found (limit null), not a page of them. As
      -- arrays, so that both sides use their index on work_orders.
      and (
        w.customer_id = any (array(
          select c.id
          from private.search_customers(q, null, false) c, input i
          -- Not a customer found only by three digits of their phone (their 0.6).
          where (c.rank = 0.6::real and i.size) is not true
        ))
        or w.bike_id = any (array(
          select b.id
          from private.search_bikes(q, null, false) b, input i
          -- Not a bike found only by part of its B- number (its 0.6): the
          -- digits of J-000004 must not bring the job of B-000004. Nor one
          -- found only by three digits of its serial number (its 0.7).
          where (
            (b.rank = 0.6::real and pg_catalog.replace(b.short_id, '-', '') like '%' || i.key || '%')
            or (b.rank = 0.7::real and i.size)
          ) is not true
        ))
      )
    order by 2 desc
    limit max_results
  ),
  matched as (
    select f.id, max(f.rank) as rank
    from (select * from numbered union all select * from named) f
    group by f.id
  )
  select
    'work_order'::text,
    w.id,
    b.brand || ' ' || b.model || coalesce(' ' || b.variant, ''),
    nullif(pg_catalog.concat_ws(
      ' · ',
      private.customer_label(c.first_name, c.last_name, c.display_name, c.email::text, c.phone),
      pg_catalog.left(w.requested_work, 80)
    ), ''),
    w.job_number,
    m.rank::real
  from matched m
  join public.work_orders w on w.id = m.id
  join public.bikes b on b.id = w.bike_id
  join public.customers c on c.id = w.customer_id
  where not search_work_orders.archived
  order by 6 desc, 3, 2
  limit max_results;
$$;
