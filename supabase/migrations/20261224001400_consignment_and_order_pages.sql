set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- CONSIGNED ITEMS AND PURCHASE ORDERS IN ONE READ EACH (ADR-031). No table,
-- rule or access changes.
--
-- A purchase order sent up to 14 requests in five rounds, and the Receive
-- screen the same ones again; a consigned item sent 13 in three; the list of
-- consigned items asked for one whole statement for every consignor it showed.
-- Each is one request now:
--
--   purchase_order_page(id)            the order, and receiving on it
--   consignment_item_page(id)          one consigned item
--   list_consignment_items(q, …)       the list, searched or not
--
-- The two pages are SECURITY INVOKER, so nothing in them decides access: each
-- part is read as the caller, through the same row policies, column grants,
-- cost views and checked functions the separate requests used. The list looks
-- past the caller's grants like list_consignors, so it checks the caller and
-- masks the money itself.

-- ---------------------------------------------------------------------------
-- The consigned items list
-- ---------------------------------------------------------------------------

create function public.list_consignment_items(
  q text default null,
  item_status public.consignment_status default null,
  max_rows integer default 50
)
returns table (
  id uuid,
  short_id text,
  status public.consignment_status,
  quantity integer,
  remaining_qty integer,
  asking_price numeric,
  currency text,
  received_at timestamptz,
  consignor_id uuid,
  consignor_name text,
  product_name text,
  tracking_type public.tracking_type,
  unit_short_id text,
  outstanding numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  show_money boolean;
  term text := pg_catalog.left(pg_catalog.btrim(coalesce(list_consignment_items.q, '')), 200);
begin
  perform private.require_staff();
  show_money := private.can_view_consignment_money();

  return query
    -- The rows shown are picked first; only they are looked up in the ledger.
    with shown as materialized (
      select i.id, i.short_id, i.status, i.quantity, i.asking_price, i.currency, i.received_at,
             i.consignor_id, i.product_id, i.inventory_unit_id
      from public.consignment_items i
      where (list_consignment_items.item_status is null or i.status = list_consignment_items.item_status)
        and (
          term = ''
          or i.id in (select h.id from private.search_consignment_items(term, 50, false) h)
        )
      order by i.received_at desc, i.short_id desc
      limit greatest(1, least(coalesce(list_consignment_items.max_rows, 50), 200))
    )
    select
      s.id,
      s.short_id::text,
      s.status,
      s.quantity,
      case when p.tracking_type = 'quantity' then l.remaining_qty end,
      s.asking_price::numeric,
      s.currency::text,
      s.received_at,
      c.id,
      c.display_name,
      p.name,
      p.tracking_type,
      u.short_id::text,
      -- What is owed is consignment money (D48).
      case when show_money then l.outstanding end
    from shown s
    join public.consignors c on c.id = s.consignor_id
    join public.products p on p.id = s.product_id
    left join public.inventory_units u on u.id = s.inventory_unit_id
    cross join lateral (
      select il.remaining_qty, il.outstanding
      from reporting.consignor_item_ledger il
      where il.consignment_item_id = s.id
      offset 0
    ) l
    order by s.received_at desc, s.short_id desc;
end;
$$;

comment on function public.list_consignment_items(text, public.consignment_status, integer) is
  'Active staff: consigned items, newest intake first, of one status or all; q searches them as staff_search does (C- number, product, consignor; at most 50). remaining_qty is what the shop still holds of a counted item, NULL for a unique one. outstanding is NULL without manage_consignments or view_costs (D48). max_rows is at most 200; ask for one more than is shown to know whether there are more.';

-- ---------------------------------------------------------------------------
-- One consigned item
-- ---------------------------------------------------------------------------

create function public.consignment_item_page(consignment_item_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  target constant uuid := consignment_item_page.consignment_item_id;
  empty constant jsonb := '[]'::jsonb;
  see_money constant boolean := private.can_view_consignment_money();
  consigned record;
  item jsonb;
  statement jsonb;
  bike jsonb;
  sales jsonb;
  jobs jsonb;
  charges jsonb;
  events jsonb;
  levels jsonb := empty;
  locations jsonb := empty;
  staff jsonb;
  cult_commons_rate numeric;
begin
  select i.product_id, i.inventory_unit_id, p.tracking_type = 'quantity' as counted
  into consigned
  from public.consignment_items i
  join public.products p on p.id = i.product_id
  where i.id = target;
  if not found then
    return null;
  end if;

  select to_jsonb(x) into item
  from (
    select
      i.id, i.short_id, i.status, i.quantity, i.asking_price, i.currency, i.received_at,
      i.sold_at, i.returned_at, i.return_reason, i.agreement_notes, i.internal_notes,
      jsonb_build_object(
        'id', c.id, 'display_name', c.display_name, 'archived_at', c.archived_at
      ) as consignor,
      jsonb_build_object(
        'id', p.id, 'short_id', p.short_id, 'name', p.name, 'brand', p.brand,
        'tracking_type', p.tracking_type
      ) as product,
      case when u.id is not null then
        jsonb_build_object(
          'id', u.id, 'short_id', u.short_id, 'status', u.status,
          'serial_number', u.serial_number,
          'location', jsonb_build_object('id', l.id, 'name', l.name)
        )
      end as unit
    from public.consignment_items i
    join public.consignors c on c.id = i.consignor_id
    join public.products p on p.id = i.product_id
    left join public.inventory_units u on u.id = i.inventory_unit_id
    left join public.locations l on l.id = u.location_id
    where i.id = target
  ) x;

  -- Quantities for everyone, its money only to staff who may see it (D48).
  select to_jsonb(s) into statement
  from public.consignor_statement(target_item_id => target) s;

  -- D51: the bike this unit is.
  select jsonb_build_object(
    'id', b.id, 'short_id', b.short_id, 'brand', b.brand, 'model', b.model, 'variant', b.variant
  ) into bike
  from public.inventory_units u
  join public.bikes b on b.id = u.bike_id
  where u.id = consigned.inventory_unit_id;

  -- What took it (D44) ------------------------------------------------------
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', sl.id, 'sale_id', sl.sale_id, 'quantity', sl.quantity,
        'unit_sale_price_snapshot', sl.unit_sale_price_snapshot, 'sale_total', sl.sale_total,
        'restocked_at', sl.restocked_at, 'sale_number', s.sale_number,
        'recognized_at', s.recognized_at, 'sale_status', s.status
      )
      order by sl.created_at, sl.id
    ), empty) into sales
  from public.sale_lines sl
  join public.sales s on s.id = sl.sale_id
  where sl.consignment_item_id = target;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', li.id, 'quantity', li.quantity,
        'unit_sale_price_snapshot', li.unit_sale_price_snapshot, 'voided_at', li.voided_at,
        'work_order_id', w.id, 'job_number', w.job_number, 'completed_at', w.completed_at
      )
      order by li.created_at, li.id
    ), empty) into jobs
  from public.work_order_line_items li
  join public.work_orders w on w.id = li.work_order_id
  where li.consignment_item_id = target;

  -- D48: charges and the history carry the terms.
  if see_money then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), empty) into charges
    from (
      select ch.id, ch.description, ch.amount, ch.bearer, ch.currency, ch.created_by, ch.created_at,
             ch.voided_at, ch.voided_by, ch.void_reason
      from public.consignment_item_charges ch
      where ch.consignment_item_id = target
    ) x;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), empty) into events
    from (
      select e.id, e.event_type, e.payload, e.reason, e.actor_staff_id, e.created_at
      from public.consignment_item_events e
      where e.consignment_item_id = target
      order by e.created_at desc, e.id desc
      limit 100
    ) x;
  end if;

  -- D54: this item's own stock at each place (every consigned movement names
  -- its item), not the product's, which other consignors share.
  if consigned.counted then
    select coalesce(
      jsonb_agg(jsonb_build_object('location_id', m.location_id, 'on_hand', m.on_hand)), empty)
    into levels
    from (
      select im.location_id, sum(im.quantity_delta) as on_hand
      from public.inventory_movements im
      where im.consignment_item_id = target
      group by im.location_id
    ) m;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', l.id, 'name', l.name, 'kind', l.kind, 'active', l.active, 'sort_order', l.sort_order
        )
        order by l.active desc, l.sort_order, l.name
      ), empty) into locations
    from public.locations l;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'display_name', s.display_name)), empty)
  into staff
  from public.staff_directory() s;

  if private.has_permission('view_costs') then
    select r.rate into cult_commons_rate
    from public.cult_commons_rates r
    where r.cancelled_at is null and r.effective_from <= now()
    order by r.effective_from desc
    limit 1;
  end if;

  return jsonb_build_object(
    'item', item,
    'statement', statement,
    'bike', bike,
    'sales', sales,
    'jobs', jobs,
    'charges', charges,
    'events', events,
    'levels', levels,
    'locations', locations,
    'staff', staff,
    -- The listing's photos are the product's (D26); the agreement's are the
    -- item's own and carry its terms (D52).
    'listing_photos', public.record_photos('product', consigned.product_id),
    'agreement_photos', case when see_money then public.record_photos('consignment_item', target) end,
    'cult_commons_rate', cult_commons_rate
  );
end;
$$;

comment on function public.consignment_item_page(uuid) is
  'Active staff: everything the consigned item page shows, read once and from one snapshot (ADR-031), or NULL when there is no such item. SECURITY INVOKER: the statement''s money, charges, events and agreement_photos come only to staff who may see consignment money (D48, D52), cult_commons_rate only to a view_costs holder; the others are NULL. levels and locations are empty for a unique item.';

-- ---------------------------------------------------------------------------
-- One purchase order, and receiving on it
-- ---------------------------------------------------------------------------

create function public.purchase_order_page(purchase_order_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  target constant uuid := purchase_order_page.purchase_order_id;
  empty constant jsonb := '[]'::jsonb;
  -- view_costs or manage_purchasing (D60).
  see_costs constant boolean := private.can_view_purchase_costs();
  purchase_order jsonb;
  lines jsonb;
  receipts jsonb;
  totals jsonb;
  events jsonb;
  event_products jsonb;
  locations jsonb;
  staff jsonb;
begin
  select to_jsonb(x) into purchase_order
  from (
    select
      po.id, po.po_number, po.status, po.expected_at, po.supplier_reference, po.currency, po.notes,
      po.created_at, po.created_by, po.submitted_at, po.submitted_by, po.received_at,
      po.cancelled_at, po.cancelled_by, po.cancellation_reason,
      jsonb_build_object('id', s.id, 'name', s.name, 'archived_at', s.archived_at) as supplier
    from public.purchase_orders po
    join public.suppliers s on s.id = po.supplier_id
    where po.id = target
  ) x;
  if purchase_order is null then
    return null;
  end if;

  -- Its lines, how far each has come, and the jobs waiting on it ------------
  with progress as materialized (
    select pp.purchase_order_line_id, pp.quantity_received, pp.quantity_outstanding,
           pp.quantity_cancelled, pp.is_overdue
    from reporting.purchase_order_progress pp
    where pp.purchase_order_id = target
  ),
  -- Empty without view_costs or manage_purchasing.
  costs as materialized (
    select c.purchase_order_line_id, c.unit_cost, c.ordered_total, c.received_value
    from public.purchase_order_lines_staff c
    where see_costs and c.purchase_order_id = target
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'quantity_ordered', l.quantity_ordered,
        'expected_at', l.expected_at,
        'notes', l.notes,
        'product', jsonb_build_object(
          'id', p.id, 'short_id', p.short_id, 'name', p.name, 'sku', p.sku
        ),
        'quantity_received', pp.quantity_received,
        'quantity_outstanding', pp.quantity_outstanding,
        'quantity_cancelled', pp.quantity_cancelled,
        'is_overdue', pp.is_overdue,
        'on_hand', s.on_hand,
        'costs', case when c.purchase_order_line_id is not null then
          jsonb_build_object(
            'unit_cost', c.unit_cost, 'ordered_total', c.ordered_total,
            'received_value', c.received_value
          )
        end,
        -- D145, A-21: job parts ordered on this line.
        'job_parts', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'id', r.id, 'work_order_id', r.work_order_id, 'job_number', w.job_number,
                'status', r.status, 'quantity', r.quantity, 'ordered_at', r.ordered_at,
                'created_at', r.created_at
              )
              order by r.created_at, r.id
            ), empty)
          from public.job_part_requests r
          join public.work_orders w on w.id = r.work_order_id
          where r.purchase_order_line_id = l.id
        )
      )
      order by l.created_at, l.id
    ), empty) into lines
  from public.purchase_order_lines l
  join public.products p on p.id = l.product_id
  join progress pp on pp.purchase_order_line_id = l.id
  left join costs c on c.purchase_order_line_id = l.id
  left join lateral (
    select ps.on_hand
    from reporting.product_stock ps
    where ps.product_id = l.product_id
    offset 0
  ) s on true
  where l.purchase_order_id = target;

  -- What has come -----------------------------------------------------------
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id, 'reference', r.reference, 'received_at', r.received_at,
        'received_by', r.received_by, 'notes', r.notes,
        'lines', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'id', rl.id, 'line_number', rl.line_number,
                'quantity_received', rl.quantity_received,
                'product', jsonb_build_object('id', p.id, 'short_id', p.short_id, 'name', p.name),
                'location', l.name,
                'costs', case when c.purchase_receipt_line_id is not null then
                  jsonb_build_object(
                    'unit_cost_actual', c.unit_cost_actual, 'received_total', c.received_total
                  )
                end
              )
              order by rl.line_number
            ), empty)
          from public.purchase_receipt_lines rl
          join public.products p on p.id = rl.product_id
          join public.locations l on l.id = rl.location_id
          left join public.purchase_receipt_lines_staff c
            on see_costs and c.purchase_receipt_id = r.id and c.purchase_receipt_line_id = rl.id
          where rl.purchase_receipt_id = r.id
        )
      )
      order by r.received_at desc, r.created_at desc, r.id
    ), empty) into receipts
  from public.purchase_receipts r
  where r.purchase_order_id = target;

  -- D60: totals, and the history, whose events carry costs ------------------
  if see_costs then
    select jsonb_build_object(
      'ordered_total', t.ordered_total, 'received_total', t.received_total,
      'outstanding_total', t.outstanding_total
    ) into totals
    from public.purchase_order_totals_staff t
    where t.purchase_order_id = target;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), empty) into events
    from (
      select e.id, e.event_type, e.purchase_order_line_id, e.payload, e.reason, e.actor_staff_id,
             e.created_at
      from public.purchase_order_events e
      where e.purchase_order_id = target
      order by e.created_at desc, e.id
      limit 500
    ) x;

    -- The products the events name: a removed line is only in the history.
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)), empty)
    into event_products
    from public.products p
    where p.id in (
      select (e.payload ->> 'product_id')::uuid
      from public.purchase_order_events e
      where e.purchase_order_id = target
    );
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id, 'name', l.name, 'kind', l.kind, 'active', l.active, 'sort_order', l.sort_order
      )
      order by l.active desc, l.sort_order, l.name
    ), empty) into locations
  from public.locations l;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'display_name', s.display_name)), empty)
  into staff
  from public.staff_directory() s;

  return jsonb_build_object(
    'order', purchase_order,
    'lines', lines,
    'receipts', receipts,
    'totals', totals,
    'events', events,
    'event_products', event_products,
    'locations', locations,
    'staff', staff
  );
end;
$$;

comment on function public.purchase_order_page(uuid) is
  'Active staff: everything the purchase order page and the Receive screen show, read once and from one snapshot (ADR-031), or NULL when there is no such order. SECURITY INVOKER: totals, events, event_products and the costs of lines and receipt lines come only to staff with view_costs or manage_purchasing (D60); NULL otherwise.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.list_consignment_items(text, public.consignment_status, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.consignment_item_page(uuid) from public, anon, authenticated, service_role;
revoke all on function public.purchase_order_page(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_consignment_items(text, public.consignment_status, integer)
  to authenticated;
grant execute on function public.consignment_item_page(uuid) to authenticated;
grant execute on function public.purchase_order_page(uuid) to authenticated;
