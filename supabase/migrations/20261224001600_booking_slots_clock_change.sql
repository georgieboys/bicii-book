set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Booking times on the days the clocks change (D37, D38; no rule changes).
-- 20261224001100 lists a range of days in one statement. With a shop time
-- zone that has daylight saving and a grid finer than the hour it skips,
-- that list failed on the day the clocks go forward ("range lower bound must
-- be less than or equal to range upper bound"), and could offer a start that
-- the booking check (private.appointment_slot_problem) calls off the grid.
-- The shop's own zone has no daylight saving, so nobody met this.
--
-- The same function with two changes, both marked below: a window's ends in
-- order, and no start that the clocks move off the grid. The signature, the
-- grants and the comment stay (create or replace keeps them).
create or replace function private.available_slots_between(
  from_day date,
  to_day date,
  appointment_type_id uuid,
  as_of timestamptz,
  for_staff boolean
)
returns table (slot_day date, slot_start timestamptz, slot_end timestamptz, remaining_units integer)
language sql
stable
security definer
set search_path = ''
-- The planner's default row estimates for generate_series make this look
-- expensive enough to JIT-compile on every call; it is small and fast.
set jit = off
as $$
  with shop as materialized (
    -- Read once: private.shop_day and private.shop_day_start would read the
    -- time zone again for every row.
    select private.shop_timezone() as tz
  ),
  rule as materialized (
    select shop.tz,
           st.intake_slot_minutes as step,
           pg_catalog.make_interval(mins => ty.duration_minutes) as duration,
           ty.capacity_units as units,
           coalesce(available_slots_between.for_staff, false) as staff,
           available_slots_between.as_of + pg_catalog.make_interval(mins => st.booking_min_notice_minutes) as first_start,
           available_slots_between.as_of + pg_catalog.make_interval(days => st.booking_horizon_days) as last_start,
           visible.last_day,
           available_slots_between.from_day::timestamp at time zone shop.tz as range_start,
           (visible.last_day + 1)::timestamp at time zone shop.tz as range_end
    from shop
    cross join public.shop_settings st
    cross join public.appointment_types ty
    cross join lateral (
      -- Only staff see past the horizon's last day.
      select case
               when coalesce(available_slots_between.for_staff, false) then available_slots_between.to_day
               else least(available_slots_between.to_day,
                          (available_slots_between.as_of at time zone shop.tz)::date + st.booking_horizon_days)
             end as last_day
    ) visible
    where st.id = 1
      and ty.id = available_slots_between.appointment_type_id
      and ty.active
      and (coalesce(available_slots_between.for_staff, false) or ty.public)
      and available_slots_between.from_day <= available_slots_between.to_day
      and available_slots_between.from_day <= visible.last_day
  ),
  closed as materialized (
    select private.closed_ranges(r.range_start, r.range_end) as ranges
    from rule r
  ),
  days as materialized (
    select d.day, private.shop_hours_ranges(d.day) - closed.ranges as open,
           d.day::timestamp at time zone r.tz as day_start,
           (d.day + 1)::timestamp at time zone r.tz as day_end
    from rule r
    cross join closed
    cross join lateral (
      select available_slots_between.from_day + g.i as day
      from pg_catalog.generate_series(0, r.last_day - available_slots_between.from_day) as g(i)
    ) d
  ),
  -- Every grid start of those days, with the intake window it opens (the
  -- windows of private.appointment_windows).
  grid as materialized (
    select d.day, d.open, g.m as minute,
           (d.day + pg_catalog.make_interval(mins => g.m)) at time zone r.tz as window_start,
           (d.day + pg_catalog.make_interval(mins => g.m + r.step)) at time zone r.tz as window_end
    from rule r
    cross join days d
    cross join pg_catalog.generate_series(0, 1440 - r.step, r.step) as g(m)
  ),
  live as materialized (
    select a.starts_at, a.ends_at, a.capacity_units
    from rule r
    cross join public.appointments a
    where a.status not in ('cancelled', 'no_show')
      and a.starts_at < r.range_end
      and a.ends_at > r.range_start
  ),
  -- By the day they touch, so a window is compared with its own day's only.
  taken as materialized (
    select d.day, a.starts_at, a.ends_at, a.capacity_units
    from days d
    join live a on a.starts_at < d.day_end and a.ends_at > d.day_start
  ),
  windows as materialized (
    select w.day, w.window_start, w.window_end,
           private.capacity_for_window(w.window_start, w.window_end)
             - coalesce(sum(a.capacity_units), 0) as free
    from grid w
    left join taken a
      on a.day = w.day
     and a.starts_at < w.window_end
     and a.ends_at > w.window_start
    -- least and greatest: when the clocks go forward a window can end before
    -- it starts, which a range refuses.
    where pg_catalog.tstzrange(least(w.window_start, w.window_end),
                               greatest(w.window_start, w.window_end), '[)') && w.open
    group by w.day, w.minute, w.window_start, w.window_end
  )
  select s.day, s.window_start, s.window_start + r.duration, min(w.free)::integer
  from rule r
  cross join grid s
  join windows w
    on w.day = s.day
   and w.window_start < s.window_start + r.duration
   and w.window_end > s.window_start
  where pg_catalog.tstzrange(s.window_start, s.window_start + r.duration, '[)') <@ s.open
    and case
          -- A time the clocks skip reads as a later one, which may be off the
          -- grid. (As a condition of its own this made the planner expect
          -- hardly any starts and compare every start with every window.)
          when extract(epoch from (s.window_start at time zone r.tz)::time)::integer % (r.step * 60) <> 0
            then false
          when r.staff then s.window_start + r.duration > available_slots_between.as_of
          else s.window_start >= r.first_start and s.window_start <= r.last_start
        end
  group by s.day, s.minute, s.window_start, r.duration, r.units
  -- As in private.appointment_capacity_exceeded: refused when a window would
  -- go over its capacity.
  having (min(w.free) < r.units) is not true
  order by s.window_start;
$$;
