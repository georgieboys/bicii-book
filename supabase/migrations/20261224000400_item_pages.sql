set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- THE PRODUCT AND UNIT PAGES IN ONE READ EACH (ADR-031). No table, rule or
-- access changes.
--
-- The product page sent up to 36 requests in six rounds and the unit page 22
-- in seven, and every action on either sends them all again. product_page and
-- unit_page read the same rows in one request each, from one snapshot. Two
-- parts are functions of their own, because other pages show them too: a
-- record's labels (record_labels) and stock movements (stock_movements).
--
-- All four are SECURITY INVOKER, so nothing here decides access: each part is
-- read as the caller, through the same row policies, column grants, cost views
-- and checked functions the separate requests used. Someone who is not active
-- staff sees no product and no unit, so gets NULL.

-- ---------------------------------------------------------------------------
-- The selling price
-- ---------------------------------------------------------------------------

-- The same rule, written so that Postgres keeps its plans. As a single SQL
-- statement the whole rule, with the consigned stock it may have to look at,
-- was planned again by every statement that asked for a price: 1.9 ms each
-- time, up to four times for one public listing. Now a price is a lookup, and
-- consigned stock is only looked at for a consigned product.
create or replace function private.selling_price(product_id uuid, inventory_unit_id uuid)
returns public.money_amount
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  price public.money_amount;
  asking public.money_amount;
  consigned boolean;
begin
  -- A unit: its consignment's asking price, else its own, else the product's.
  if selling_price.inventory_unit_id is not null then
    select case
             when u.consignment_item_id is not null then
               coalesce(ci.asking_price, u.sale_price, p.default_sale_price)
             else coalesce(u.sale_price, p.default_sale_price)
           end
      into price
      from public.inventory_units u
      join public.products p on p.id = u.product_id
      left join public.consignment_items ci on ci.id = u.consignment_item_id
     where u.id = selling_price.inventory_unit_id and u.product_id = selling_price.product_id;
    return price;
  end if;

  select p.default_sale_price, p.ownership_type = 'consignment' into price, consigned
    from public.products p
   where p.id = selling_price.product_id;

  -- A consigned product: the asking price of the consignment that sells next (D45).
  if consigned then
    select i.asking_price into asking
      from public.consignment_items i
      join reporting.consignment_item_position pos on pos.consignment_item_id = i.id
     where i.product_id = selling_price.product_id and i.status = 'active' and pos.remaining_qty > 0
     order by i.received_at, i.short_id
     limit 1;
    return coalesce(asking, price);
  end if;
  return price;
end;
$$;

-- ---------------------------------------------------------------------------
-- A record's labels
-- ---------------------------------------------------------------------------

create function public.record_labels(kind public.label_kind, entity_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  target constant uuid := record_labels.entity_id;
  for_product constant boolean := record_labels.kind = 'product';
  for_unit constant boolean := record_labels.kind = 'unit';
  for_bike constant boolean := record_labels.kind = 'bike';
  content jsonb;
  refusal text;
  recent jsonb;
  templates jsonb;
  printers jsonb;
  last_printed jsonb;
begin
  -- What a label printed now would carry, or why there is none (D57). A
  -- unique product says so whatever else is wrong with it.
  if for_product and exists (
    select 1 from public.products p where p.id = target and p.tracking_type = 'unique'
  ) then
    refusal := 'label_unique_product_needs_unit';
  else
    begin
      content := public.label_preview(record_labels.kind, target);
    exception
      when no_data_found then
        refusal := 'label_entity_not_found';
      when raise_exception then
        refusal := sqlerrm;
    end;
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb)
  into recent
  from (
    select j.id, j.label_kind, j.product_id, j.inventory_unit_id, j.bike_id, j.short_id, j.content,
           j.quantity, j.profile_snapshot, j.adapter, j.status, j.error, j.requested_by, j.created_at
    from public.print_jobs j
    where (for_product and j.product_id = target)
       or (for_unit and j.inventory_unit_id = target)
       or (for_bike and j.bike_id = target)
    order by j.created_at desc, j.id desc
    limit 3
  ) x;

  if refusal is null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', t.id, 'name', t.name, 'kind', t.kind, 'width_mm', t.width_mm,
          'height_mm', t.height_mm, 'layout', t.layout, 'is_default', t.is_default,
          'active', t.active
        )
        order by t.is_default desc, t.name
      ), '[]'::jsonb) into templates
    from public.label_templates t
    where t.kind = record_labels.kind and t.active;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', p.id, 'name', p.name, 'adapter', p.adapter, 'config', p.config,
          'is_default', p.is_default, 'active', p.active, 'sort_order', p.sort_order
        )
        order by p.is_default desc, p.sort_order, p.name
      ), '[]'::jsonb) into printers
    from public.printer_profiles p
    where p.active;

    -- D58: the price on the newest label that was printed.
    select j.content into last_printed
    from public.print_jobs j
    where j.status = 'printed'
      and ((for_product and j.product_id = target)
        or (for_unit and j.inventory_unit_id = target)
        or (for_bike and j.bike_id = target))
    order by j.completed_at desc, j.id desc
    limit 1;
  end if;

  return jsonb_build_object(
    'refusal', refusal,
    'content', content,
    'recent', recent,
    'templates', templates,
    'printers', printers,
    'last_printed', last_printed
  );
end;
$$;

comment on function public.record_labels(public.label_kind, uuid) is
  'Active staff: what a product, unit or bike page needs to offer labels (D56-D59, ADR-031): content (label_preview) or the refusal code that stands in its way, the three newest print jobs and, when a label can be printed, the active templates and printers and the content of the newest printed label. SECURITY INVOKER.';

-- ---------------------------------------------------------------------------
-- Stock movements
-- ---------------------------------------------------------------------------

create function public.stock_movements(
  product_id uuid default null,
  unit_id uuid default null,
  location_id uuid default null,
  types public.movement_type[] default null,
  before_id bigint default null,
  max_rows integer default 50
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  movements jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'created_at', m.created_at,
        'movement_type', m.movement_type,
        'quantity_delta', m.quantity_delta,
        'reason', m.reason,
        'created_by', m.created_by,
        'currency', m.currency,
        'reversal_of_id', m.reversal_of_id,
        -- At most one: a movement is reversed once.
        'reversed_by_id', r.id,
        -- The view is empty without view_costs (D30).
        'unit_cost', c.unit_cost_snapshot,
        'product', jsonb_build_object('id', p.id, 'short_id', p.short_id, 'name', p.name),
        'unit', case when u.id is not null then
          jsonb_build_object('id', u.id, 'short_id', u.short_id)
        end,
        'location', jsonb_build_object('id', l.id, 'name', l.name),
        'job', case when w.id is not null then
          jsonb_build_object('id', w.id, 'job_number', w.job_number)
        end
      )
      order by m.id desc
    ), '[]'::jsonb) into movements
  from (
    select i.id, i.created_at, i.movement_type, i.quantity_delta, i.reason, i.created_by,
           i.currency, i.reversal_of_id, i.product_id, i.inventory_unit_id, i.location_id,
           i.work_order_id
    from public.inventory_movements i
    where (stock_movements.product_id is null or i.product_id = stock_movements.product_id)
      and (stock_movements.unit_id is null or i.inventory_unit_id = stock_movements.unit_id)
      and (stock_movements.location_id is null or i.location_id = stock_movements.location_id)
      and (stock_movements.types is null or i.movement_type = any (stock_movements.types))
      and (stock_movements.before_id is null or i.id < stock_movements.before_id)
    order by i.id desc
    limit least(greatest(coalesce(stock_movements.max_rows, 50), 1), 500)
  ) m
  join public.products p on p.id = m.product_id
  join public.locations l on l.id = m.location_id
  left join public.inventory_units u on u.id = m.inventory_unit_id
  left join public.work_orders w on w.id = m.work_order_id
  left join public.inventory_movements r on r.reversal_of_id = m.id
  -- By id for the rows shown: joined plainly, the view is read for the whole
  -- ledger.
  left join lateral (
    select x.unit_cost_snapshot
    from public.inventory_movement_costs x
    where x.movement_id = m.id
    offset 0
  ) c on true;
  return movements;
end;
$$;

comment on function public.stock_movements(uuid, uuid, uuid, public.movement_type[], bigint, integer) is
  'Active staff: stock movements, newest first, each with its product, unit, location, job and reversal links (ADR-031), optionally of one product, unit or location, of some kinds, and older than before_id. SECURITY INVOKER: unit_cost is NULL without view_costs (D30). max_rows is at most 500; ask for one more than is shown to know whether there are more.';

-- ---------------------------------------------------------------------------
-- The product page
-- ---------------------------------------------------------------------------

create function public.product_page(product_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  target constant uuid := product_page.product_id;
  empty constant jsonb := '[]'::jsonb;
  see_costs constant boolean := private.has_permission('view_costs');
  manages constant boolean := private.has_permission('manage_inventory');
  receives constant boolean := private.has_permission('manage_consignments');
  item record;
  counted boolean;
  consigned boolean;
  product jsonb;
  staff jsonb;
  locations jsonb;
  levels jsonb;
  stock jsonb;
  units jsonb := empty;
  unit_photo_public boolean := false;
  costs jsonb;
  history jsonb;
  listing jsonb;
  online jsonb;
  online_location text;
  purchasing jsonb;
  consignments jsonb := empty;
  reservations jsonb := empty;
  categories jsonb := empty;
  frame_grades jsonb := empty;
  product_groups jsonb := empty;
  cult_commons_rate numeric;
begin
  select p.short_id, p.tracking_type, p.ownership_type,
         p.publication_status in ('public', 'sold') and p.archived_at is null as published
  into item
  from public.products p
  where p.id = target;
  if not found then
    return null;
  end if;
  counted := item.tracking_type = 'quantity';
  consigned := item.ownership_type = 'consignment';

  select to_jsonb(x) into product
  from (
    select
      p.id, p.short_id, p.sku, p.name, p.description, p.brand, p.tracking_type, p.ownership_type,
      p.publication_status, p.public_slug, p.default_sale_price, p.frame_grade, p.currency,
      p.reorder_point, p.active, p.archived_at, p.created_at, p.updated_at,
      p.shopify_product_id, p.shopify_variant_id, p.option_value,
      private.selling_price(p.id, null) as selling_price,
      case when c.id is not null then
        jsonb_build_object('id', c.id, 'name', c.name)
      end as category,
      case when g.id is not null then
        jsonb_build_object(
          'id', g.id, 'short_id', g.short_id, 'name', g.name, 'option_name', g.option_name
        )
      end as product_group
    from public.products p
    left join public.categories c on c.id = p.category_id
    left join public.product_groups g on g.id = p.product_group_id
    where p.id = target
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'display_name', s.display_name)), empty)
  into staff
  from public.staff_directory() s;

  -- Stock -------------------------------------------------------------------
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id, 'name', l.name, 'kind', l.kind, 'active', l.active, 'sort_order', l.sort_order
      )
      order by l.active desc, l.sort_order, l.name
    ), empty) into locations
  from public.locations l;

  select coalesce(
    jsonb_agg(jsonb_build_object('location_id', s.location_id, 'on_hand', s.on_hand)), empty)
  into levels
  from reporting.stock_levels s
  where s.product_id = target;

  select jsonb_build_object(
    'on_hand', s.on_hand, 'available_units', s.available_units, 'held_units', s.held_units,
    'negative_locations', s.negative_locations, 'below_reorder', s.below_reorder
  ) into stock
  from reporting.product_stock s
  where s.product_id = target;

  if not counted then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', u.id, 'short_id', u.short_id, 'status', u.status,
          'serial_number', u.serial_number, 'archived_at', u.archived_at,
          'selling_price', private.selling_price(target, u.id),
          'location', jsonb_build_object('id', l.id, 'name', l.name)
        )
        order by u.created_at, u.id
      ), empty) into units
    from public.inventory_units u
    join public.locations l on l.id = u.location_id
    where u.product_id = target;

    -- D26: a public photo of one of its units, or of the bike a unit is.
    unit_photo_public := exists (
      select 1
      from public.inventory_units u
      join public.attachments a
        on (a.entity_type = 'inventory_unit' and a.entity_id = u.id)
        or (a.entity_type = 'bike' and a.entity_id = u.bike_id)
      where u.product_id = target and a.visibility = 'public'
    );
  end if;

  if see_costs then
    select jsonb_build_object(
      'cost', c.default_direct_cost, 'effective_cost', c.effective_cost,
      'expected_yield', c.expected_yield, 'expected_cult_commons', c.expected_cult_commons
    ) into costs
    from public.product_costs c
    where c.product_id = target;
  end if;

  -- History -----------------------------------------------------------------
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), empty) into history
  from (
    select e.id, e.event_type, e.payload, e.reason, e.actor_staff_id, e.created_at
    from public.product_events e
    where e.product_id = target
    order by e.created_at desc, e.id desc
    limit 100
  ) x;

  -- What the public and Shopify see -----------------------------------------
  -- Only a published product can be in the view (its own first condition), and
  -- few are: the largest read of the page is skipped for the others.
  if item.published then
    select jsonb_build_object(
      'short_id', i.short_id, 'slug', i.slug, 'name', i.name, 'sale_price', i.sale_price,
      'currency', i.currency, 'availability', i.availability, 'condition', i.condition,
      'photo_count', jsonb_array_length(i.photos)
    ) into listing
    from reporting.public_items i
    where i.kind = 'product' and i.short_id = item.short_id;
  end if;

  select jsonb_build_object(
    'publish_online', s.publish_online, 'sync_status', s.sync_status,
    'shopify_origin', s.shopify_origin, 'last_pushed_at', s.last_pushed_at,
    'last_pushed_quantity', s.last_pushed_quantity, 'last_error', s.last_error
  ) into online
  from public.shopify_product_sync s
  where s.product_id = target;

  select l.name into online_location
  from public.shopify_settings s
  join public.locations l on l.id = s.online_location_id
  where s.id = 1;

  -- Buying it (D62: shop-owned counted products only) -----------------------
  if counted and item.ownership_type = 'shop_owned' then
    purchasing := jsonb_build_object(
      'suppliers', (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'supplier_id', sp.supplier_id, 'supplier_sku', sp.supplier_sku,
              'lead_days', sp.lead_days, 'preferred', sp.preferred,
              'name', s.name, 'archived_at', s.archived_at,
              -- The view is empty without view_costs or manage_purchasing;
              -- this page is not a purchasing screen, so view_costs only (D60).
              'costs', case when see_costs and sc.supplier_id is not null then
                jsonb_build_object(
                  'last_unit_cost', sc.last_unit_cost, 'currency', sc.currency,
                  'last_received_at', sc.last_received_at
                )
              end
            )
          ), empty)
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id
        left join public.supplier_products_staff sc
          on sc.supplier_id = sp.supplier_id and sc.product_id = sp.product_id
        where sp.product_id = target
      ),
      'on_order', (
        select jsonb_build_object(
          'quantity', o.quantity_on_order, 'next_expected_at', o.next_expected_at
        )
        from reporting.product_on_order o
        where o.product_id = target
      ),
      'open_orders', (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', po.id, 'po_number', po.po_number, 'status', po.status,
              'supplier_name', s.name, 'quantity_outstanding', pp.quantity_outstanding,
              'expected_at', pp.expected_at, 'is_overdue', pp.is_overdue
            )
            order by po.created_at desc, po.id
          ), empty)
        from reporting.purchase_order_progress pp
        join public.purchase_orders po on po.id = pp.purchase_order_id
        join public.suppliers s on s.id = po.supplier_id
        where pp.product_id = target
          and pp.po_status in ('draft', 'submitted', 'partially_received')
      )
    );
  end if;

  -- Whose it is, and who waits for it ---------------------------------------
  if consigned then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.received_at desc, x.id), empty)
    into consignments
    from (
      select i.id, i.short_id, i.status, i.received_at, c.display_name as consignor_name
      from public.consignment_items i
      join public.consignors c on c.id = i.consignor_id
      where i.product_id = target
      order by i.received_at desc, i.id
      limit 50
    ) x;
  elsif counted then
    -- D146: arrived indent parts waiting to be fitted on a job.
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'work_order_id', r.work_order_id, 'job_number', r.job_number, 'quantity', r.quantity
        )
        order by r.job_number
      ), empty) into reservations
    from public.indent_reservations(target) r;
  end if;

  -- What its sheets offer ---------------------------------------------------
  if manages or (receives and consigned) then
    select coalesce(
      jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort_order, c.name),
      empty) into categories
    from public.categories c
    where c.kind = 'product' and c.archived_at is null;
  end if;

  if manages then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'grade', g.grade, 'suggested_price', g.suggested_price, 'currency', g.currency
        )
        order by g.sort_order
      ), empty) into frame_grades
    from public.frame_grades g;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.name, x.id), empty) into product_groups
    from (
      select g.id, g.short_id, g.name, g.option_name
      from public.product_groups g
      where g.archived_at is null
      order by g.name, g.id
      limit 500
    ) x;
  end if;

  if see_costs and receives and consigned then
    select r.rate into cult_commons_rate
    from public.cult_commons_rates r
    where r.cancelled_at is null and r.effective_from <= now()
    order by r.effective_from desc
    limit 1;
  end if;

  return jsonb_build_object(
    'product', product,
    'staff', staff,
    'locations', locations,
    'levels', levels,
    'stock', stock,
    'units', units,
    'unit_photo_public', unit_photo_public,
    'costs', costs,
    -- One more than the page shows, so it can say there are more.
    'movements', public.stock_movements(product_id => target, max_rows => 21),
    'history', history,
    'photos', public.record_photos('product', target),
    'labels', public.record_labels('product', target),
    'listing', listing,
    'public_site_url', (select s.public_site_url from public.shop_settings s where s.id = 1),
    'online', online,
    'online_location', online_location,
    'purchasing', purchasing,
    'consignments', consignments,
    'reservations', reservations,
    'categories', categories,
    'frame_grades', frame_grades,
    'product_groups', product_groups,
    'cult_commons_rate', cult_commons_rate
  );
end;
$$;

comment on function public.product_page(uuid) is
  'Active staff: everything the product page shows, read once and from one snapshot (ADR-031), or NULL when there is no such product. SECURITY INVOKER: costs, purchasing.suppliers[].costs, movements[].unit_cost and cult_commons_rate come only to a view_costs holder (D30, D60); categories, frame_grades and product_groups only to staff whose sheets offer them.';

-- ---------------------------------------------------------------------------
-- The unit page
-- ---------------------------------------------------------------------------

create function public.unit_page(unit_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  target constant uuid := unit_page.unit_id;
  empty constant jsonb := '[]'::jsonb;
  unit jsonb;
  staff jsonb;
  locations jsonb;
  job jsonb;
  consignment jsonb;
  sale jsonb;
  costs jsonb;
  history jsonb;
  listing jsonb;
begin
  select to_jsonb(x) into unit
  from (
    select
      u.id, u.short_id, u.status, u.ownership_type, u.serial_number, u.condition,
      u.internal_notes, u.sale_price, u.sold_at, u.archived_at, u.created_at, u.updated_at,
      private.selling_price(u.product_id, u.id) as selling_price,
      jsonb_build_object(
        'id', p.id, 'short_id', p.short_id, 'name', p.name, 'sku', p.sku, 'currency', p.currency,
        'archived_at', p.archived_at, 'publication_status', p.publication_status
      ) as product,
      jsonb_build_object('id', l.id, 'name', l.name, 'active', l.active) as location,
      case when b.id is not null then
        jsonb_build_object(
          'id', b.id, 'short_id', b.short_id, 'brand', b.brand, 'model', b.model,
          'variant', b.variant
        )
      end as bike
    from public.inventory_units u
    join public.products p on p.id = u.product_id
    join public.locations l on l.id = u.location_id
    left join public.bikes b on b.id = u.bike_id
    where u.id = target
  ) x;
  if unit is null then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'display_name', s.display_name)), empty)
  into staff
  from public.staff_directory() s;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id, 'name', l.name, 'kind', l.kind, 'active', l.active, 'sort_order', l.sort_order
      )
      order by l.active desc, l.sort_order, l.name
    ), empty) into locations
  from public.locations l;

  -- D25: the job its live line is on (one at most, work_order_line_items_unit_once).
  select jsonb_build_object('id', w.id, 'job_number', w.job_number, 'status', w.status) into job
  from public.work_order_line_items li
  join public.work_orders w on w.id = li.work_order_id
  where li.source_inventory_unit_id = target and li.voided_at is null;

  -- D44, D48: whose it is; what is owed for it only to staff who may see
  -- consignment money (consignor_statement masks it).
  if unit ->> 'ownership_type' = 'consignment' then
    select jsonb_build_object(
      'item_id', i.id, 'short_id', i.short_id, 'currency', i.currency,
      'consignor_id', c.id, 'consignor_name', c.display_name,
      'agreed_amount_owed', (
        select s.agreed_amount_owed from public.consignor_statement(target_item_id => i.id) s
      )
    ) into consignment
    from public.inventory_units u
    join public.consignment_items i on i.id = u.consignment_item_id
    join public.consignors c on c.id = i.consignor_id
    where u.id = target;
  end if;

  if unit ->> 'status' = 'sold' then
    select jsonb_build_object(
      'sale_id', sl.sale_id, 'sale_number', s.sale_number, 'line_id', sl.id
    ) into sale
    from public.inventory_units u
    join public.sale_lines sl on sl.id = u.sold_sale_line_id
    join public.sales s on s.id = sl.sale_id
    where u.id = target;
  end if;

  -- The view is empty without view_costs (D30).
  select jsonb_build_object(
    'cost', c.direct_cost, 'effective_cost', c.effective_cost,
    'expected_yield', c.expected_yield, 'expected_cult_commons', c.expected_cult_commons
  ) into costs
  from public.inventory_unit_costs c
  where c.unit_id = target;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), empty) into history
  from (
    select e.id, e.event_type, e.payload, e.reason, e.actor_staff_id, e.created_at
    from public.inventory_unit_events e
    where e.unit_id = target
    order by e.created_at desc, e.id desc
    limit 100
  ) x;

  -- Only a published product's units can be in the view (see product_page).
  if unit #>> '{product,publication_status}' in ('public', 'sold')
    and unit #>> '{product,archived_at}' is null then
    select jsonb_build_object(
      'short_id', i.short_id, 'slug', i.slug, 'name', i.name, 'sale_price', i.sale_price,
      'currency', i.currency, 'availability', i.availability, 'condition', i.condition,
      'photo_count', jsonb_array_length(i.photos)
    ) into listing
    from reporting.public_items i
    where i.kind = 'unit' and i.short_id = unit ->> 'short_id';
  end if;

  return jsonb_build_object(
    'unit', unit,
    'staff', staff,
    'locations', locations,
    'job', job,
    'consignment', consignment,
    'sale', sale,
    'costs', costs,
    'movements', public.stock_movements(unit_id => target, max_rows => 50),
    'history', history,
    'photos', public.record_photos('inventory_unit', target),
    'labels', public.record_labels('unit', target),
    'listing', listing,
    'public_site_url', (select s.public_site_url from public.shop_settings s where s.id = 1)
  );
end;
$$;

comment on function public.unit_page(uuid) is
  'Active staff: everything the unit page shows, read once and from one snapshot (ADR-031), or NULL when there is no such unit. SECURITY INVOKER: costs and movements[].unit_cost come only to a view_costs holder (D30), consignment.agreed_amount_owed only to a view_costs or manage_consignments holder (D48).';

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.record_labels(public.label_kind, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.stock_movements(uuid, uuid, uuid, public.movement_type[], bigint, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.product_page(uuid) from public, anon, authenticated, service_role;
revoke all on function public.unit_page(uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_labels(public.label_kind, uuid) to authenticated;
grant execute on function public.stock_movements(uuid, uuid, uuid, public.movement_type[], bigint, integer)
  to authenticated;
grant execute on function public.product_page(uuid) to authenticated;
grant execute on function public.unit_page(uuid) to authenticated;
