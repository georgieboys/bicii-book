set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- BOOKING TIMES IN ONE PASS. No rule changes: D37 (who sees what, notice,
-- horizon), D38 (grid, hours, closures, capacity), D123 (a range of at most
-- 31 days) and the D2 extension point stay as they are.
--
-- Until now the bookable starts were worked out one start at a time:
-- available_slots_at asked private.appointment_slot_problem about every grid
-- start and then added the appointments up once more, and bookable_slots did
-- that for each day of the range. Each of those questions read the settings,
-- the time zone, the hours, the closures and the appointments again, so a
-- visitor waited for hundreds of small queries.
--
-- 1. private.available_slots_between answers a range of days in one
--    statement. It reads the settings, the type, the closures and the live
--    appointments once, private.shop_hours_ranges once a day, and asks
--    private.capacity_for_window (D2) once for each intake window.
-- 2. private.available_slots_at is one day of it and public.bookable_slots
--    one range of it: same signatures, results, errors and grants.
--
-- Booking still decides with private.appointment_slot_problem alone;
-- tests/db/appointment-slots.test.ts holds the list to that check.

-- ---------------------------------------------------------------------------
-- private.available_slots_between
-- ---------------------------------------------------------------------------

-- The bookable starts of the shop-local dates from_day..to_day (both
-- included) for one type, as of `as_of`, ordered by start. The type must be
-- active (and public unless for_staff), else nothing. A start is a time on
-- the shop's grid whose [start, start + duration)
--   * lies inside one open stretch of its date, with the closed blocks taken
--     out (a booking never crosses local midnight, because no opening does);
--   * for staff: has not ended (slot_end > as_of); for everyone else: is at
--     least the notice and at most the horizon ahead, and not on a day past
--     the horizon;
--   * overlaps only intake windows with room for the type's units.
-- remaining_units = the least free capacity over those windows, before this
-- booking. Nothing for a missing day, type or instant, or when to_day is
-- before from_day (public.bookable_slots refuses that by name).
create function private.available_slots_between(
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
    where pg_catalog.tstzrange(w.window_start, w.window_end, '[)') && w.open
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
          when r.staff then s.window_start + r.duration > available_slots_between.as_of
          else s.window_start >= r.first_start and s.window_start <= r.last_start
        end
  group by s.day, s.minute, s.window_start, r.duration, r.units
  -- As in private.appointment_capacity_exceeded: refused when a window would
  -- go over its capacity.
  having (min(w.free) < r.units) is not true
  order by s.window_start;
$$;

comment on function private.available_slots_between(date, date, uuid, timestamptz, boolean) is
  'The bookable starts of a range of shop days for one type, worked out in one statement (D37, D38, D123); asks private.capacity_for_window (D2) once per intake window. Called by private.available_slots_at (one day) and public.bookable_slots (a range). Offers exactly the starts private.appointment_slot_problem accepts.';

revoke all on function private.available_slots_between(date, date, uuid, timestamptz, boolean)
from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- private.available_slots_at: one day
-- ---------------------------------------------------------------------------

-- The bookable starts of one shop-local date: private.available_slots_between
-- for that day. public.available_slots and the TypeScript mirror
-- (src/lib/appointments/slots.ts) depend on this exact signature and result.
create or replace function private.available_slots_at(
  day date,
  appointment_type_id uuid,
  as_of timestamptz,
  for_staff boolean
)
returns table (slot_start timestamptz, slot_end timestamptz, remaining_units integer)
language sql
stable
security definer
set search_path = ''
set jit = off
as $$
  select s.slot_start, s.slot_end, s.remaining_units
  from private.available_slots_between(
    available_slots_at.day, available_slots_at.day, available_slots_at.appointment_type_id,
    available_slots_at.as_of, available_slots_at.for_staff) s
  order by s.slot_start;
$$;

-- ---------------------------------------------------------------------------
-- public.bookable_slots: a range
-- ---------------------------------------------------------------------------
create or replace function public.bookable_slots(from_day date, to_day date, appointment_type_id uuid)
returns table (slot_day date, slot_start timestamptz, slot_end timestamptz)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
declare
  staff boolean := private.is_staff();
begin
  if bookable_slots.from_day is null
     or bookable_slots.to_day is null
     or bookable_slots.appointment_type_id is null then
    raise exception 'from_day, to_day and appointment_type_id are required' using errcode = '22004';
  end if;
  if bookable_slots.to_day < bookable_slots.from_day then
    raise exception using
      errcode = 'P0001',
      message = 'slot_range_invalid',
      detail = 'to_day is before from_day.';
  end if;
  if bookable_slots.to_day - bookable_slots.from_day > 30 then
    raise exception using
      errcode = 'P0001',
      message = 'slot_range_too_long',
      detail = 'Ask for at most 31 days at a time.';
  end if;
  return query
    select s.slot_day, s.slot_start, s.slot_end
    from private.available_slots_between(
      bookable_slots.from_day, bookable_slots.to_day, bookable_slots.appointment_type_id,
      pg_catalog.now(), staff) s
    order by s.slot_start;
end;
$$;
