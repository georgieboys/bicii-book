set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- One read per type-ahead search (ADR-031).
--
-- The Add part sheet made 8 to 13 calls for every pause in typing: the
-- search, then the units, products, counts, prices, places and costs behind
-- its hits, then the consignments, then a statement per consignor. The sale
-- sheet asked for one statement per consigned item it listed, and the two
-- ordering sheets read their products step by step. PostgREST gives most
-- calls a connection of their own, so the waiting was in the calls, not in
-- the queries. Each search is now one function that returns everything its
-- list shows:
--
--   part_options(q)         Add part on a job                         (new)
--   product_options(q)      ordering: a job's parts, purchase orders  (new)
--   saleable_stock(q, n)    the sale sheet; + unit_cost
--
-- What is offered, in what order, and who sees a cost does not change.

-- What a job line or a sale of this stock would snapshot as its unit cost
-- (D30, D44). Shop stock: the unit's own cost, else its product's. Consigned
-- stock: the item's agreed amount, plus the charges the shop bears when it is
-- a unit. NULL for stock that has no cost. It does not check view_costs: the
-- searches below do, once for all their rows, and nobody else may call it.
create function private.stock_unit_cost(product_id uuid, inventory_unit_id uuid, consignment_item_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when stock_unit_cost.consignment_item_id is null then
      (select coalesce(u.direct_cost, p.default_direct_cost)::numeric
         from public.products p
         left join public.inventory_units u on u.id = stock_unit_cost.inventory_unit_id
        where p.id = stock_unit_cost.product_id)
    when stock_unit_cost.inventory_unit_id is null then
      (select i.agreed_amount_owed::numeric
         from public.consignment_items i
        where i.id = stock_unit_cost.consignment_item_id)
    else
      (select i.agreed_amount_owed::numeric + coalesce(
                (select sum(c.amount::numeric)
                   from public.consignment_item_charges c
                  where c.consignment_item_id = i.id and c.bearer = 'shop' and c.voided_at is null), 0)
         from public.consignment_items i
        where i.id = stock_unit_cost.consignment_item_id)
  end;
$$;

revoke all on function private.stock_unit_cost(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Add part (D23, D24, D27 as changed, D44, D45, D54, D267)
-- ---------------------------------------------------------------------------

-- The first 20 products and units staff_search finds for `q`, as what a job
-- can take from stock, in the order they were found:
--   - a counted product once, with its count at every active location;
--   - a unique product as its available units, oldest first; a unit once.
-- Left out: inactive and archived products, customer-owned stock, units that
-- are not available, and consigned units whose item is no longer active.
-- A consigned counted product names the consignment add_inventory_line draws
-- from first (D45: the oldest active item with stock left); with none it is
-- still offered, without an item: adding it receives it on use (D267).
-- unit_cost, for view_costs only, is what the line would snapshot.
create function public.part_options(q text)
returns table (
  kind text,
  product_id uuid,
  inventory_unit_id uuid,
  short_id text,
  title text,
  sku text,
  serial_number text,
  unit_price numeric,
  currency text,
  on_hand integer,
  -- [{"id", "name", "on_hand"}]: every active location, or a unit's own
  locations jsonb,
  default_location_id uuid,
  ownership_type public.ownership_type,
  consignment_item_id uuid,
  consignment_short_id text,
  consignor_name text,
  unit_cost numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sees_cost boolean;
  home uuid;
begin
  perform private.require_staff();
  sees_cost := private.has_permission('view_costs');
  -- Where a counted part comes from when nobody says (add_inventory_line).
  select l.id into home
  from public.locations l
  where l.active
  order by l.sort_order, l.name
  limit 1;

  return query
    with
    hits as materialized (
      select h.kind as h_kind, h.id as h_id, h.place
      from public.staff_search(part_options.q, array['product', 'inventory_unit'], 20)
        with ordinality as h(kind, id, title, subtitle, short_id, rank, place)
    ),
    units as (
      select distinct on (u.id)
             h.place, u.created_at, u.id, u.product_id, u.short_id, u.serial_number, u.location_id,
             u.consignment_item_id
      from hits h
      cross join lateral (
        select x.* from public.inventory_units x where h.h_kind = 'inventory_unit' and x.id = h.h_id
        union all
        select x.* from public.inventory_units x where h.h_kind = 'product' and x.product_id = h.h_id
      ) u
      where u.status = 'available'
        and u.archived_at is null
        and u.ownership_type in ('shop_owned', 'consignment')
      order by u.id, h.place
    ),
    offered as (
      select h.place, null::timestamptz as since, h.h_id as o_product_id, null::uuid as o_unit_id
      from hits h
      join public.products p on p.id = h.h_id and p.tracking_type = 'quantity'
      where h.h_kind = 'product'
      union all
      select u.place, u.created_at, u.product_id, u.id from units u
    )
    select
      case when u.id is null then 'product' else 'unit' end,
      p.id,
      u.id,
      coalesce(u.short_id, p.short_id)::text,
      p.name::text,
      p.sku::text,
      u.serial_number::text,
      private.selling_price(p.id, u.id)::numeric,
      p.currency::text,
      case when u.id is null then coalesce(stock.on_hand, 0) else 1 end,
      case when u.id is null then coalesce(stock.counts, '[]'::jsonb)
           else pg_catalog.jsonb_build_array(
             pg_catalog.jsonb_build_object('id', ul.id, 'name', ul.name, 'on_hand', 1)) end,
      case when u.id is null then home else u.location_id end,
      p.ownership_type,
      item.id,
      item.short_id::text,
      c.display_name::text,
      case when sees_cost then private.stock_unit_cost(p.id, u.id, item.id) end
    from offered o
    join public.products p on p.id = o.o_product_id
    left join units u on u.id = o.o_unit_id
    left join public.locations ul on ul.id = u.location_id
    left join lateral (
      select sum(s.qty)::integer as on_hand,
             pg_catalog.jsonb_agg(
               pg_catalog.jsonb_build_object('id', l.id, 'name', l.name, 'on_hand', coalesce(s.qty, 0))
               order by l.sort_order, l.name
             ) filter (where l.active) as counts
      from public.locations l
      left join (
        select m.location_id, sum(m.quantity_delta)::integer as qty
        from public.inventory_movements m
        where m.product_id = p.id
        group by m.location_id
      ) s on s.location_id = l.id
      where u.id is null
    ) stock on true
    -- Whose stock it is: a unit's own item, a counted product's first in line.
    left join lateral (
      select i.id, i.short_id, i.consignor_id
      from public.consignment_items i
      where i.id = u.consignment_item_id and i.status = 'active'
      union all
      (
        select i.id, i.short_id, i.consignor_id
        from public.consignment_items i
        join reporting.consignment_item_position pos on pos.consignment_item_id = i.id
        where u.id is null and p.ownership_type = 'consignment'
          and i.product_id = p.id and i.status = 'active' and pos.remaining_qty > 0
        order by i.received_at, i.short_id
        limit 1
      )
    ) item on true
    left join public.consignors c on c.id = item.consignor_id
    where p.active
      and p.archived_at is null
      and p.ownership_type in ('shop_owned', 'consignment')
      and (u.consignment_item_id is null or item.id is not null)
    order by o.place, o.since, o.o_unit_id;
end;
$$;

comment on function public.part_options(text) is
  'Add part on a job (ADR-031): the first 20 products and units staff_search finds, as what a job can take from stock, in the order found, with the count at every active location, the selling price, whose consignment it is (D44, D45) and, for view_costs, the cost the line would snapshot. Any active staff member.';

revoke all on function public.part_options(text) from public, anon, authenticated, service_role;
grant execute on function public.part_options(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Ordering parts (D62, D140, D265): Order part on a job, purchase orders
-- ---------------------------------------------------------------------------

-- The first 20 products staff_search finds for `q`, in the order found, that
-- are active, not archived and not customer-owned, with what BICII holds and
-- what submitted orders still bring. Which of them can be ordered is the
-- caller's rule. No cost. Runs as the caller, under the tables' own policies.
create function public.product_options(q text)
returns table (
  id uuid,
  short_id text,
  name text,
  sku text,
  currency text,
  tracking_type public.tracking_type,
  ownership_type public.ownership_type,
  default_sale_price numeric,
  on_hand integer,
  on_order integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id,
    p.short_id::text,
    p.name::text,
    p.sku::text,
    p.currency::text,
    p.tracking_type,
    p.ownership_type,
    p.default_sale_price::numeric,
    coalesce((select sum(m.quantity_delta) from public.inventory_movements m where m.product_id = p.id), 0)::integer,
    coalesce((select o.quantity_on_order from reporting.product_on_order o where o.product_id = p.id), 0)
  from public.staff_search(product_options.q, array['product'], 20)
    with ordinality as h(kind, id, title, subtitle, short_id, rank, place)
  join public.products p on p.id = h.id
  where p.active and p.archived_at is null and p.ownership_type <> 'customer_owned'
  order by h.place;
$$;

comment on function public.product_options(text) is
  'Ordering a part (ADR-031): the first 20 active products staff_search finds, in the order found, with the count on hand and on submitted purchase orders. Row level security applies; no costs.';

revoke all on function public.product_options(text) from public, anon, authenticated, service_role;
grant execute on function public.product_options(text) to authenticated;

-- ---------------------------------------------------------------------------
-- The sale sheet (D45, D54, D267)
-- ---------------------------------------------------------------------------

-- 20261123000200_counter_receive_on_use.sql's body, with one column more:
-- unit_cost, what the sale would snapshot (private.stock_unit_cost), so the
-- sheet no longer asks for a statement per consigned item. Prices and costs
-- are worked out for the rows that are returned, not for every row in stock,
-- and an item's position is read once (it was read once per item for every
-- item: 4 s with 460 consigned items). A new column needs a new function:
-- drop, create, the same grants.
drop function public.saleable_stock(text, integer);

create function public.saleable_stock(q text, max_results integer default 20)
returns table (
  kind text,
  product_id uuid,
  product_short_id text,
  inventory_unit_id uuid,
  unit_short_id text,
  title text,
  subtitle text,
  location_id uuid,
  location_name text,
  on_hand integer,
  unit_price numeric,
  ownership_type public.ownership_type,
  consignment_item_id uuid,
  consignment_short_id text,
  consignor_name text,
  rank real,
  unit_cost numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term text := pg_catalog.left(pg_catalog.btrim(coalesce(saleable_stock.q, '')), 200);
  n integer := greatest(1, least(coalesce(saleable_stock.max_results, 20), 50));
  terms text[];
  patterns text[];
  lq text;
  key text;
  sees_cost boolean;
begin
  perform private.require_staff();
  if term = '' then
    return;
  end if;
  sees_cost := private.has_permission('view_costs');
  terms := private.search_terms(term);
  patterns := array(select private.contains_pattern(t) from pg_catalog.unnest(terms) as t);
  lq := pg_catalog.lower(term);
  key := private.search_key(term);

  return query
    with
    stock as (
      select m.product_id, m.location_id, sum(m.quantity_delta)::integer as qty
      from public.inventory_movements m
      join public.products p on p.id = m.product_id
      where p.tracking_type = 'quantity'
      group by m.product_id, m.location_id
      having sum(m.quantity_delta) > 0
    ),
    -- D54: each consignor's quantity stock where it is (every consigned
    -- movement names its item; private.consignment_item_on_hand per row).
    item_stock as (
      select m.consignment_item_id, m.location_id, sum(m.quantity_delta)::integer as qty
      from public.inventory_movements m
      join public.products p on p.id = m.product_id
      where p.tracking_type = 'quantity' and p.ownership_type = 'consignment'
        and m.consignment_item_id is not null
      group by m.consignment_item_id, m.location_id
      having sum(m.quantity_delta) > 0
    ),
    -- What is left of each of those items, read once per item: joined to the
    -- rows below, the position of every item would be read again for each.
    items_left as materialized (
      select i.consignment_item_id, pos.remaining_qty
      from (select distinct ist.consignment_item_id from item_stock ist) i
      cross join lateral (
        select cp.remaining_qty
        from reporting.consignment_item_position cp
        where cp.consignment_item_id = i.consignment_item_id
        offset 0
      ) pos
      where pos.remaining_qty > 0
    ),
    candidates as (
      select 'unit'::text as c_kind, p.id as c_product_id, p.short_id::text as c_product_short_id,
             u.id as c_unit_id, u.short_id::text as c_unit_short_id, p.name::text as c_title,
             pg_catalog.concat_ws(
               ' · ', u.short_id, 'S/N ' || u.serial_number, l.name,
               case when ci.id is not null then ci.short_id || ' · consigned by ' || c.display_name end
             ) as c_subtitle,
             u.location_id as c_location_id, l.name::text as c_location_name, 1 as c_on_hand,
             null::numeric as c_unit_price, u.ownership_type as c_ownership,
             ci.id as c_item_id, ci.short_id::text as c_item_short_id, c.display_name::text as c_consignor,
             pg_catalog.lower(p.name || ' ' || coalesce(p.brand, '') || ' ' || coalesce(c.display_name, ''))
               as c_words,
             array[u.short_id, p.short_id, ci.short_id]::text[] as c_ids,
             p.sku_key as c_sku_key, u.serial_key as c_serial_key
      from public.inventory_units u
      join public.products p on p.id = u.product_id
      join public.locations l on l.id = u.location_id
      left join public.consignment_items ci on ci.id = u.consignment_item_id
      left join public.consignors c on c.id = ci.consignor_id
      where u.status = 'available' and u.archived_at is null and u.ownership_type <> 'customer_owned'
        and (ci.id is null or ci.status = 'active')
      union all
      select 'product', p.id, p.short_id::text, null::uuid, null::text, p.name::text,
             pg_catalog.concat_ws(' · ', p.short_id, p.sku, s.qty::text || ' at ' || l.name),
             s.location_id, l.name::text, s.qty, null::numeric, p.ownership_type,
             null::uuid, null::text, null::text,
             pg_catalog.lower(p.name || ' ' || coalesce(p.brand, '')),
             array[p.short_id]::text[], p.sku_key, null::text
      from public.products p
      join stock s on s.product_id = p.id
      join public.locations l on l.id = s.location_id
      where p.tracking_type = 'quantity' and p.ownership_type = 'shop_owned' and p.active and p.archived_at is null
      union all
      select 'product', p.id, p.short_id::text, null::uuid, null::text, p.name::text,
             pg_catalog.concat_ws(
               ' · ', p.short_id, ci.short_id || ' · consigned by ' || c.display_name,
               least(ist.qty, s.qty, pos.remaining_qty)::text || ' at ' || l.name
             ),
             ist.location_id, l.name::text, least(ist.qty, s.qty, pos.remaining_qty),
             coalesce(ci.asking_price, p.default_sale_price)::numeric, p.ownership_type,
             ci.id, ci.short_id::text, c.display_name::text,
             pg_catalog.lower(p.name || ' ' || coalesce(p.brand, '') || ' ' || c.display_name),
             array[p.short_id, ci.short_id]::text[], p.sku_key, null::text
      from public.products p
      join public.consignment_items ci on ci.product_id = p.id and ci.status = 'active'
      join item_stock ist on ist.consignment_item_id = ci.id
      join stock s on s.product_id = p.id and s.location_id = ist.location_id
      join public.locations l on l.id = ist.location_id
      join items_left pos on pos.consignment_item_id = ci.id
      join public.consignors c on c.id = ci.consignor_id
      where p.tracking_type = 'quantity' and p.ownership_type = 'consignment' and p.active and p.archived_at is null
      union all
      -- D267: a consigned quantity product with no consignment stock
      -- recorded anywhere, at the default location: received when sold.
      select 'product', p.id, p.short_id::text, null::uuid, null::text, p.name::text,
             pg_catalog.concat_ws(' · ', p.short_id, p.sku, 'Consigned · none recorded: received when sold'),
             dl.id, dl.name::text, 0,
             coalesce(
               (select i.asking_price from public.consignment_items i
                 where i.product_id = p.id order by i.received_at desc, i.short_id desc limit 1),
               p.default_sale_price
             )::numeric,
             p.ownership_type, null::uuid, null::text, null::text,
             pg_catalog.lower(p.name || ' ' || coalesce(p.brand, '')),
             array[p.short_id]::text[], p.sku_key, null::text
      from public.products p
      cross join lateral (
        select l.id, l.name from public.locations l where l.active order by l.sort_order, l.name limit 1
      ) dl
      where p.tracking_type = 'quantity' and p.ownership_type = 'consignment' and p.active and p.archived_at is null
        and not exists (
          select 1
          from public.consignment_items ci
          join items_left pos on pos.consignment_item_id = ci.id
          where ci.product_id = p.id and ci.status = 'active'
        )
    ),
    ranked as (
      select cd.*,
             greatest(
               case when key is not null and (
                      exists (select 1 from pg_catalog.unnest(cd.c_ids) x(sid) where pg_catalog.replace(x.sid, '-', '') = key)
                      or cd.c_sku_key = key or cd.c_serial_key = key
                    ) then 1.0 end,
               case when pg_catalog.length(key) >= 3 and exists (
                      select 1 from pg_catalog.unnest(cd.c_ids) x(sid)
                      where pg_catalog.replace(x.sid, '-', '') like '%' || key || '%'
                    ) then 0.6 end,
               case when pg_catalog.cardinality(terms) > 0 and cd.c_words like all (patterns)
                 then 0.45 + 0.4 * extensions.word_similarity(lq, cd.c_words) end
             )::real as c_rank
      from candidates cd
    ),
    kept as (
      select r.*
      from ranked r
      where r.c_rank is not null
      order by r.c_rank desc, r.c_title, r.c_kind, r.c_unit_short_id, r.c_location_name, r.c_item_short_id,
               r.c_product_short_id
      limit n
    )
    -- Prices and costs of the rows that are shown, not of the whole shop.
    select k.c_kind, k.c_product_id, k.c_product_short_id, k.c_unit_id, k.c_unit_short_id, k.c_title, k.c_subtitle,
           k.c_location_id, k.c_location_name, k.c_on_hand,
           case when k.c_kind = 'unit' or k.c_ownership = 'shop_owned'
                then private.selling_price(k.c_product_id, k.c_unit_id)::numeric
                else k.c_unit_price end,
           k.c_ownership, k.c_item_id, k.c_item_short_id, k.c_consignor, k.c_rank,
           case when sees_cost then private.stock_unit_cost(k.c_product_id, k.c_unit_id, k.c_item_id) end
    from kept k
    order by k.c_rank desc, k.c_title, k.c_kind, k.c_unit_short_id, k.c_location_name, k.c_item_short_id,
             k.c_product_short_id;
end;
$$;

comment on function public.saleable_stock(text, integer) is
  'Active staff: available units (shop-owned and consigned) and quantity stock per location (consigned: per active item and the location where that item has stock, D54, at its asking price) matching q, for the sale sheet; a consigned quantity product with no consignment stock recorded is offered at the default location with on hand 0 (D267: received when sold). unit_price is the single selling price (D45); unit_cost, for view_costs only, what the sale would snapshot (D44). Exact U-/P-/C- ID, SKU or serial first.';

revoke all on function public.saleable_stock(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.saleable_stock(text, integer) to authenticated;
