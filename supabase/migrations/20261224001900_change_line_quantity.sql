-- A wrong quantity on a job's line is put right in one step. Until now that
-- meant voiding the line with a typed reason and adding it again by hand.
--
-- Lines stay immutable (SPEC §22, D14): this voids the line, with
-- "Quantity 1 to 2" as its reason, and adds it again with the right quantity
-- at the same price, both or neither. A part goes back to the shelf and is
-- taken again through the functions a person would have used, so its stock,
-- its consignment and its cost come out as if the two steps were done by
-- hand (D24, D44); a service or manual line keeps the cost it was given. The
-- Cult Commons rate is the one in force now, as for any line added now.
--
-- Not for a unique item (always one), a line a quoted item was fitted as
-- (the customer approved that quantity, D160) or a build's labour line (its
-- price is the package's, D248): those are voided and added as before.

set local lock_timeout = '5s';
set local statement_timeout = '120s';

create function public.change_line_quantity(
  line_id uuid,
  new_line_id uuid,
  quantity public.line_quantity
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_staff();
  wo_id uuid;
  wo public.work_orders;
  target public.work_order_line_items;
  why text;
  part_lines integer := 1;
  added uuid;
begin
  if change_line_quantity.line_id is null or change_line_quantity.new_line_id is null
     or change_line_quantity.quantity is null then
    raise exception 'line_id, new_line_id and quantity are required' using errcode = '22004';
  end if;

  select li.work_order_id into wo_id
  from public.work_order_line_items li where li.id = change_line_quantity.line_id;
  if not found then
    raise exception 'line % not found', change_line_quantity.line_id using errcode = 'P0002';
  end if;
  -- The job, then the line: the lock order of every line RPC.
  wo := private.lock_work_order(wo_id);
  select li.* into target
  from public.work_order_line_items li where li.id = change_line_quantity.line_id for update;

  why := 'Quantity ' || pg_catalog.trim_scale(target.quantity)::text
    || ' to ' || pg_catalog.trim_scale(change_line_quantity.quantity)::text;

  if target.voided_at is not null then
    -- A replay: this very change was made, and its line stands on the job.
    if target.void_reason = why and exists (
      select 1 from public.work_order_line_items li
      where li.id = change_line_quantity.new_line_id and li.work_order_id = wo.id
    ) then
      return change_line_quantity.new_line_id;
    end if;
    raise exception using
      errcode = 'P0001',
      message = 'line_voided',
      detail = 'That line was voided or changed meanwhile.';
  end if;
  perform private.require_open_work_order(wo.id);
  if target.quantity = change_line_quantity.quantity then
    return target.id;
  end if;

  if target.source_inventory_unit_id is not null
     or exists (select 1 from public.job_part_requests r where r.work_order_line_item_id = target.id)
     or exists (select 1 from public.work_order_builds b where b.labour_line_id = target.id) then
    raise exception using
      errcode = 'P0001',
      message = 'line_quantity_fixed',
      detail = 'The quantity of this line cannot change; void the line and add it again.';
  end if;
  if change_line_quantity.quantity <= 0
     or change_line_quantity.quantity > (case when target.line_type = 'inventory' then 999 else 9999 end)
     or (target.line_type = 'inventory'
         and change_line_quantity.quantity <> pg_catalog.trunc(change_line_quantity.quantity)) then
    raise exception using
      errcode = 'P0001',
      message = 'quantity_invalid',
      detail = 'That quantity is not allowed on this line.';
  end if;
  if exists (select 1 from public.work_order_line_items li where li.id = change_line_quantity.new_line_id) then
    raise exception using
      errcode = 'P0001',
      message = 'line_conflict',
      detail = 'That line id is already used for another line.';
  end if;

  perform public.void_line(target.id, why);

  if target.line_type = 'inventory' then
    -- Taken from where it was taken before. Consigned stock may need more
    -- than one line: one consignment each, oldest first (D54, D267).
    select p.line_count into part_lines
    from private.add_part_lines(
      wo, change_line_quantity.new_line_id, target.source_product_id,
      change_line_quantity.quantity::integer,
      (select m.location_id from public.inventory_movements m
       where m.work_order_line_item_id = target.id and m.movement_type = 'job_consumption'),
      target.unit_sale_price_snapshot
    ) p;
  else
    insert into public.work_order_line_items (
      id, work_order_id, line_type, source_service_id, description_snapshot, quantity,
      unit_sale_price_snapshot, unit_direct_cost_snapshot, cost_pending, cult_commons_rate_snapshot,
      currency, created_by
    )
    values (
      change_line_quantity.new_line_id, wo.id, target.line_type, target.source_service_id,
      target.description_snapshot, change_line_quantity.quantity, target.unit_sale_price_snapshot,
      target.unit_direct_cost_snapshot, target.cost_pending,
      private.cult_commons_rate_at(pg_catalog.clock_timestamp()), wo.currency, actor
    );
  end if;

  for n in 1..part_lines loop
    -- The ids private.add_part_lines gives its lines.
    added := case when n = 1 then change_line_quantity.new_line_id
      else pg_catalog.md5(change_line_quantity.new_line_id::text || ':' || n::text)::uuid end;
    -- What it cost before a discount or a package's fitting (D248, D271).
    if target.unit_list_price_snapshot is not null then
      perform private.reprice_line(added, target.unit_sale_price_snapshot, target.unit_list_price_snapshot);
    end if;
    -- Charged on top of the build's package, as before (D261).
    if exists (select 1 from public.work_order_build_extras e where e.line_id = target.id) then
      insert into public.work_order_build_extras (line_id, work_order_id, marked_by)
      values (added, wo.id, actor);
    end if;
  end loop;

  return change_line_quantity.new_line_id;
end;
$$;

comment on function public.change_line_quantity(uuid, uuid, public.line_quantity) is
  'Any active staff member: voids an open job''s line with "Quantity 1 to 2" as the reason and adds it again with that quantity at the same price, in one transaction. new_line_id makes a retry safe. Refuses a unique item, a line fitted from a quote and a build''s labour line (line_quantity_fixed), and a line somebody else voided or changed (line_voided).';

revoke all on function public.change_line_quantity(uuid, uuid, public.line_quantity)
  from public, anon, authenticated, service_role;
grant execute on function public.change_line_quantity(uuid, uuid, public.line_quantity) to authenticated;
