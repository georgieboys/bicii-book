set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- The staff search finds a job by who brought it and by its bike (SPEC §20;
-- DATA-MODEL §16 staff_search). Until now only its number found it, so
-- "is my bike ready?" from a customer without the number led to their page
-- first, and the job was looked for there.
--
-- Matching by number stays as it was, in any status:
--   1.0   exact job number ("J-000004", "j000004", "J 000004"); new: without
--         its zeros too ("J-4", "j4"), as people type it
--   0.6   the job number contains q (at least 3 letters or digits)
-- New, for jobs that are not collected or cancelled (Completed and Ready for
-- collection are the ones customers call about):
--   0.92  the job's customer or bike is one that the customer or bike search
--         finds for the same words, newest check-in first. Above every match
--         by words (0.9 at most): the results page shows 30 hits, and a common
--         name alone has that many customers and bikes. Below an exact phone
--         number or email address (0.95).
-- A job found both ways is one row with its best rank.
--
-- Only this function changes: staff_search, the row shape and the grants
-- stay (create or replace keeps them).
create or replace function private.search_work_orders(q text, max_results integer, archived boolean)
returns table (kind text, id uuid, title text, subtitle text, short_id text, rank real)
language sql
stable
set search_path = ''
as $$
  with input as (
    select private.search_key(q) as key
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
          select c.id from private.search_customers(q, null, false) c
        ))
        or w.bike_id = any (array(
          select b.id
          from private.search_bikes(q, null, false) b, input i
          -- Not a bike found only by part of its B- number (its 0.6): the
          -- digits of J-000004 must not bring the job of B-000004.
          where (
            b.rank = 0.6::real and pg_catalog.replace(b.short_id, '-', '') like '%' || i.key || '%'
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
