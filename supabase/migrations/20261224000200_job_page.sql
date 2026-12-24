set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- THE JOB PAGE IN ONE READ (ADR-031). No table, rule or access changes.
--
-- The job page sent 28 requests, and every action on a job sends them all
-- again. Each request is a transaction, often on a new connection, and most
-- of its time went on starting up and planning, not on reading. job_page
-- reads the same rows in one request, from one snapshot.
--
-- SECURITY INVOKER, so nothing here decides access: each part is read as the
-- caller, through the same row policies, column grants, _staff views and
-- checked functions the separate requests used. Someone who is not active
-- staff sees no job, so gets NULL.

-- ---------------------------------------------------------------------------
-- A record's photos
-- ---------------------------------------------------------------------------

-- Which stored objects belong to a record is a range of names, so the
-- storage index finds them; comparing the start of every name read them all,
-- each time any record with photos was shown.
create or replace function public.attachment_stray_objects(entity_type public.attachment_entity, entity_id uuid)
returns table (bucket text, path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  prefix text;
begin
  perform private.require_staff();
  if attachment_stray_objects.entity_type is null or attachment_stray_objects.entity_id is null then
    raise exception 'entity_type and entity_id are required' using errcode = '22004';
  end if;
  prefix := attachment_stray_objects.entity_type::text || '/' || attachment_stray_objects.entity_id::text || '/';

  return query
    select o.bucket_id::text, o.name::text
    from storage.objects o
    cross join lateral (
      select case
        when pg_catalog.substr(o.name, pg_catalog.length(prefix) + 1)
             ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]'
          then pg_catalog.substr(o.name, pg_catalog.length(prefix) + 1, 36)::uuid
      end as attachment_id
    ) k
    where o.bucket_id in ('media-internal', 'media-public')
      -- Everything that starts with the prefix: '0' is the character after '/'.
      and o.name collate "C" >= prefix
      and o.name collate "C" < pg_catalog.left(prefix, -1) || '0'
      and o.created_at < now() - interval '10 minutes'
      and not private.attachment_object_referenced(o.bucket_id, o.name)
      and (
        o.bucket_id = 'media-public'
        or o.created_at < now() - interval '1 day'
        or exists (
          select 1 from public.attachment_events e where e.attachment_id = k.attachment_id
        )
      )
    order by o.bucket_id, o.name
    limit 100;
end;
$$;

create function public.record_photos(entity_type public.attachment_entity, entity_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  photos jsonb;
  stray_objects jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at, p.id), '[]'::jsonb) into photos
  from (
    select a.id, a.entity_type, a.entity_id, a.storage_bucket, a.storage_path, a.visibility,
           a.caption, a.media_type, a.width, a.height, a.byte_size, a.created_at
    from public.attachments a
    where a.entity_type = record_photos.entity_type and a.entity_id = record_photos.entity_id
  ) p;

  -- Housekeeping: finding leftovers never stops a page.
  begin
    select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) into stray_objects
    from public.attachment_stray_objects(record_photos.entity_type, record_photos.entity_id) o;
  exception when others then
    stray_objects := '[]'::jsonb;
  end;

  return jsonb_build_object('photos', photos, 'stray_objects', stray_objects);
end;
$$;

comment on function public.record_photos(public.attachment_entity, uuid) is
  'Active staff: a record''s photos, oldest first, and its stray objects (attachment_stray_objects), read together (ADR-031). SECURITY INVOKER: anyone else gets two empty lists.';

-- ---------------------------------------------------------------------------
-- The job page
-- ---------------------------------------------------------------------------

create function public.job_page(work_order_id uuid, timeline_rows integer default 200)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  target constant uuid := job_page.work_order_id;
  empty constant jsonb := '[]'::jsonb;
  costs constant boolean := private.has_permission('view_costs');
  purchase_costs constant boolean := private.can_view_purchase_costs();
  job jsonb;
  customer uuid;
  assignments jsonb;
  timeline jsonb;
  staff jsonb;
  lines jsonb;
  totals jsonb;
  yield jsonb;
  photos jsonb;
  locations jsonb;
  requests jsonb;
  quote jsonb;
  unfitted jsonb;
  deposits jsonb := empty;
  payments jsonb;
  counter_payments jsonb;
  link jsonb;
  issues jsonb := empty;
  payment_totals jsonb;
  money jsonb;
  page jsonb;
  build jsonb;
  packages jsonb;
  build_orders jsonb;
  default_consignor jsonb;
begin
  select to_jsonb(j) into job
  from (
    select
      w.id, w.job_number, w.status, w.currency, w.requested_work, w.intake_notes,
      w.internal_notes, w.completion_notes, w.approval_flag, w.approval_note,
      w.checked_in_at, w.status_changed_at, w.started_at, w.completed_at,
      w.ready_for_collection_at, w.collected_at, w.cancelled_at, w.cancellation_reason,
      jsonb_build_object(
        'id', c.id, 'first_name', c.first_name, 'last_name', c.last_name,
        'display_name', c.display_name, 'email', c.email, 'phone', c.phone,
        'archived_at', c.archived_at
      ) as customer,
      jsonb_build_object(
        'id', b.id, 'short_id', b.short_id, 'brand', b.brand, 'model', b.model,
        'variant', b.variant, 'colour', b.colour, 'archived_at', b.archived_at
      ) as bike,
      -- D40: the appointment it was checked in from.
      case when t.id is not null then
        jsonb_build_object('id', a.id, 'starts_at', a.starts_at, 'type_name', t.name)
      end as appointment
    from public.work_orders w
    join public.customers c on c.id = w.customer_id
    join public.bikes b on b.id = w.bike_id
    left join public.appointments a on a.id = w.appointment_id
    left join public.appointment_types t on t.id = a.appointment_type_id
    where w.id = target
  ) j;
  if job is null then
    return null;
  end if;
  customer := (job -> 'customer' ->> 'id')::uuid;

  -- People and history ------------------------------------------------------
  select coalesce(jsonb_agg(to_jsonb(s) order by s.active desc, s.display_name), empty) into staff
  from public.staff_directory() s;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('staff_id', a.staff_id, 'role', a.role, 'assigned_at', a.assigned_at)
      order by a.assigned_at
    ), empty) into assignments
  from public.work_order_assignments a
  where a.work_order_id = target and a.unassigned_at is null;

  -- One more than asked, so the page can say that older events were left out.
  select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc, e.id desc), empty) into timeline
  from public.work_order_timeline(target, coalesce(job_page.timeline_rows, 200) + 1) e;

  -- Lines and totals --------------------------------------------------------
  -- The cost columns come from the _staff view, which is empty without
  -- view_costs (D30); a part's own figures never include a cost.
  select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at, l.id), empty) into lines
  from (
    select
      li.id, li.line_type, li.description_snapshot, li.quantity, li.unit_sale_price_snapshot,
      li.sale_total, li.currency, li.cost_pending, li.created_by, li.created_at,
      li.voided_at, li.voided_by, li.void_reason,
      case when lc.id is not null then
        jsonb_build_object(
          'unit_direct_cost', lc.unit_direct_cost_snapshot,
          'cost_total', lc.cost_total,
          'yield_total', lc.yield_total,
          'cult_commons_rate', lc.cult_commons_rate_snapshot,
          'cult_commons_share', lc.cult_commons_share
        )
      end as costs,
      case when p.product_id is not null then to_jsonb(p) end as part
    from public.work_order_line_items li
    left join public.work_order_line_items_staff lc on lc.id = li.id and lc.work_order_id = target
    left join lateral (
      select
        pr.id as product_id,
        li.source_inventory_unit_id as unit_id,
        case when li.source_inventory_unit_id is null then pr.short_id else u.short_id end as short_id,
        m.location_id,
        loc.name as location_name,
        case when m.location_id is not null then
          coalesce((
            select sl.on_hand from reporting.stock_levels sl
            where sl.product_id = pr.id and sl.location_id = m.location_id
          ), 0)
        end as on_hand,
        -- D44: the consignment it was drawn from, never its payout.
        case when ci.id is not null then
          jsonb_build_object('item_id', ci.id, 'short_id', ci.short_id, 'consignor_name', co.display_name)
        end as consigned
      from public.products pr
      left join public.inventory_units u on u.id = li.source_inventory_unit_id
      left join public.inventory_movements m
        on m.work_order_line_item_id = li.id and m.movement_type = 'job_consumption'
      left join public.locations loc on loc.id = m.location_id
      left join public.consignment_items ci on ci.id = li.consignment_item_id
      left join public.consignors co on co.id = ci.consignor_id
      where li.line_type = 'inventory' and pr.id = li.source_product_id
    ) p on true
    where li.work_order_id = target
  ) l;

  select to_jsonb(t) into totals
  from (
    select x.currency, x.line_count, x.sale_total
    from public.work_order_totals x where x.work_order_id = target
  ) t;

  if costs then
    select to_jsonb(y) into yield from public.work_order_yield(target) y;
  end if;

  -- Photos and locations ----------------------------------------------------
  photos := public.record_photos('work_order', target);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id, 'name', l.name, 'kind', l.kind, 'active', l.active, 'sort_order', l.sort_order
      )
      order by l.active desc, l.sort_order, l.name
    ), empty) into locations
  from public.locations l;

  -- Indent parts and the quote (D140-D147) ----------------------------------
  if exists (select 1 from public.job_part_requests r where r.work_order_id = target) then
    select jsonb_agg(to_jsonb(q) order by q.created_at, q.id) into requests
    from (
      select
        r.id, r.kind, r.status, r.description, r.quantity, r.unit_sale_price, r.line_total,
        r.currency, r.product_id, r.service_id, r.cancel_reason, r.work_order_line_item_id,
        r.created_at,
        pr.ownership_type,
        ar.purchase_order_id, ar.po_number, ar.arrived, ar.location_id as arrival_location_id,
        -- The location holding the most of it, which Fit takes it from.
        st.on_hand, st.location_id as stock_location_id, st.location_name as stock_location_name,
        -- D160: its latest part_request_unfitted entry.
        uf.bought_outside as unfitted_bought_outside,
        -- D24: whether Fit would find a cost (view_costs only).
        case when costs then pc.default_direct_cost is not null end as has_cost,
        -- D60, D147.
        case when purchase_costs then
          jsonb_build_object(
            'expected_unit_cost', rs.expected_unit_cost,
            'supplier_id', rs.supplier_id,
            'supplier_name', rs.supplier_name
          )
        end as purchase
      from public.job_part_requests r
      left join public.products pr on pr.id = r.product_id and r.kind = 'part'
      left join public.part_request_arrivals(target) ar on ar.request_id = r.id
      left join public.job_part_requests_staff rs on rs.id = r.id and rs.work_order_id = target
      -- By id: joined plainly, the view is read for every product.
      left join lateral (
        select x.default_direct_cost
        from public.product_costs x
        where x.product_id = pr.id
        offset 0
      ) pc on true
      left join lateral (
        select sl.on_hand, sl.location_id, loc.name as location_name
        from reporting.stock_levels sl
        join public.locations loc on loc.id = sl.location_id
        where sl.product_id = pr.id
        order by sl.on_hand desc, loc.sort_order, loc.name
        limit 1
      ) st on true
      left join lateral (
        select coalesce(e.payload -> 'bought_outside' = 'true'::jsonb, false) as bought_outside
        from public.work_order_events e
        where e.work_order_id = target
          and e.event_type = 'part_request_unfitted'
          and e.payload ->> 'request_id' = r.id::text
        order by e.created_at desc, e.id desc
        limit 1
      ) uf on true
      where r.work_order_id = target
    ) q;
  end if;

  select to_jsonb(x) into quote
  from (
    select q.id, q.status, q.channel, q.total, q.currency, q.sent_at, q.expires_at,
           q.answered_at, q.answered_name
    from public.quotes q
    where q.work_order_id = target
    order by q.sent_at desc
    limit 1
  ) x;

  -- The build package and online build orders (D247-D261) --------------------
  if exists (select 1 from public.work_order_builds b where b.work_order_id = target) then
    select to_jsonb(x) into build
    from (
      select
        s.build_package_id, s.name, s.kind, s.price, s.labour_amount, s.parts_budget,
        s.labour_line_id, s.parts_count, s.parts_list_total, s.parts_total, s.labour_total,
        s.package_total, s.difference, s.currency, s.extras_total,
        -- Each live line's list price: its price before the first repricing.
        (
          select jsonb_object_agg(li.id, coalesce(li.unit_list_price_snapshot, li.unit_sale_price_snapshot))
          from public.work_order_line_items li
          where li.work_order_id = target and li.voided_at is null
        ) as list_prices,
        (
          select jsonb_agg(e.line_id)
          from public.work_order_build_extras e
          join public.work_order_line_items li on li.id = e.line_id and li.voided_at is null
          where e.work_order_id = target
        ) as extra_line_ids
      from public.work_order_build_summary s
      where s.work_order_id = target
    ) x;
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.kind, x.sort_order, x.price, x.name), empty)
  into packages
  from (
    select
      p.id, p.kind, p.name, p.description, p.price, p.price_is_from, p.labour_amount,
      p.labour_service_id, p.currency, p.public, p.sort_order, p.archived_at, p.publish_online,
      p.shopify_product_id, p.shopify_variant_id, p.shopify_own_frame_variant_id,
      p.shopify_donor_variant_id, p.donor_service_id, p.image_url
    from public.build_packages p
    where p.archived_at is null
  ) x;

  -- This job's online build order, then those still waiting for a job that
  -- could be this customer's.
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), empty) into build_orders
  from (
    select
      o.id, o.shopify_order_name, o.build_package_id, o.amount, o.currency, o.customer_id,
      o.work_order_id, o.created_at, o.frame_source, o.donor_amount, p.name as package_name
    from public.build_orders o
    join public.build_packages p on p.id = o.build_package_id
    where o.work_order_id = target
       or (o.work_order_id is null and (o.customer_id is null or o.customer_id = customer))
    order by o.work_order_id nulls last, o.created_at, o.id
    limit 101
  ) x;

  -- The three parts left may fail alone and so come last: an error in one,
  -- or the caller's time running out in it, leaves the page what was read.
  page := jsonb_build_object(
    'job', job,
    'staff', staff,
    'assignments', assignments,
    'timeline', timeline,
    'lines', lines,
    'totals', totals,
    'yield', yield,
    'photos', photos,
    'locations', locations,
    'requests', coalesce(requests, empty),
    'quote', quote,
    'unfitted', null,
    'payments', null,
    'build', build,
    'packages', packages,
    'build_orders', build_orders,
    'default_consignor', null
  );

  -- Customer payments (D151-D161) -------------------------------------------
  -- Without them the page hides the card; the database rules hold whatever
  -- it shows.
  begin
    if exists (
      select 1 from public.quotes q where q.work_order_id = target and q.deposit_amount is not null
    ) then
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'quote_id', d.quote_id, 'sent_at', d.sent_at, 'answered_at', d.answered_at,
            'deposit_percent', d.deposit_percent, 'deposit_amount', d.deposit_amount,
            'currency', d.currency, 'state', d.state, 'part_request_ids', d.part_request_ids
          )
          order by d.sent_at
        ), empty) into deposits
      from public.quote_deposits d
      where d.work_order_id = target;
    end if;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), empty) into payments
    from (
      select
        p.id, p.kind, p.quote_id, p.amount, p.amount_received, p.refunded_amount, p.currency,
        p.status, p.checkout_completed_at, p.created_at, p.paid_at, p.checked_at,
        p.stripe_session_expires_at, p.stripe_payment_intent_id, p.livemode,
        exists (
          select 1 from public.payment_refunds r
          where r.payment_id = p.id and r.status in ('pending', 'requires_action')
        ) as refund_pending
      from public.payments p
      where p.work_order_id = target
    ) x;

    select coalesce(jsonb_agg(to_jsonb(x) order by x.received_at, x.created_at), empty)
    into counter_payments
    from (
      select
        c.id, c.kind, c.quote_id, c.amount, c.currency, c.method, c.received_at, c.reference,
        c.note, c.recorded_by, c.created_at, c.needs_review, c.reviewed_at,
        case when v.counter_payment_id is not null then
          jsonb_build_object(
            'kind', v.kind, 'reason', v.reason, 'voided_by', v.voided_by, 'voided_at', v.voided_at
          )
        end as voided
      from public.counter_payments c
      left join public.counter_payment_voids v on v.counter_payment_id = c.id
      where c.work_order_id = target
    ) x;

    -- Every issue is about a payment, so a job without one has none.
    if payments <> empty or counter_payments <> empty then
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'payment_id', i.payment_id, 'counter_payment_id', i.counter_payment_id,
            'issue', i.issue, 'severity', i.severity, 'message', i.message, 'since', i.since
          )
          order by i.since
        ), empty) into issues
      from public.payment_issues i
      where i.work_order_id = target;
    end if;

    -- The live link (one per job, balance_links_one_live), never its token.
    select to_jsonb(x) into link
    from (
      select l.id, l.channel, l.created_at, l.expires_at, l.valid_days, l.amount_at_send, l.sent_by
      from public.balance_links l
      where l.work_order_id = target and l.withdrawn_at is null
    ) x;

    select to_jsonb(x) into payment_totals
    from (
      select t.currency, t.paid_online, t.refunded_online, t.net_paid_online, t.job_total,
             t.balance_due, t.paid_ahead, t.held_over_total, t.paid_at_counter, t.net_paid,
             t.processing_online
      from public.work_order_payment_totals t
      where t.work_order_id = target
    ) x;

    money := jsonb_build_object(
      'deposits', deposits,
      'payments', payments,
      'counter_payments', counter_payments,
      'issues', issues,
      'link', link,
      'totals', payment_totals
    );
  exception
    when query_canceled then
      return page || jsonb_build_object('payments', jsonb_build_object('error', sqlstate));
    when others then
      money := jsonb_build_object('error', sqlstate);
  end;

  -- R-082: a job's requests are in its own currency, so one row: the memo
  -- under the total.
  if requests is not null then
    begin
      select to_jsonb(u) into unfitted
      from (
        select x.item_count, x.quoted_total, x.currency
        from public.work_order_unfitted_requests x
        where x.work_order_id = target
        limit 1
      ) u;
    exception
      when query_canceled then
        return page || jsonb_build_object(
          'payments', money, 'unfitted', jsonb_build_object('error', sqlstate));
      when others then
        unfitted := jsonb_build_object('error', sqlstate);
    end;
  end if;

  -- D264: the consignor offered first for a one-off item: the one with the
  -- most items for sale. Only a suggestion, so none when it cannot be read.
  if private.has_permission('manage_consignments') then
    begin
      select jsonb_build_object('id', c.id, 'label', c.display_name) into default_consignor
      from public.consignors c
      join (
        select i.consignor_id, count(*) as active_items
        from public.consignment_items i
        where i.status = 'active'
        group by i.consignor_id
      ) a on a.consignor_id = c.id
      where c.archived_at is null
      order by a.active_items desc, c.display_name, c.id
      limit 1;
    exception when query_canceled or others then
      default_consignor := null;
    end;
  end if;

  return page || jsonb_build_object(
    'payments', money, 'unfitted', unfitted, 'default_consignor', default_consignor);
end;
$$;

comment on function public.job_page(uuid, integer) is
  'Active staff: everything the job page shows, read once and from one snapshot (ADR-031), or NULL when there is no such job. SECURITY INVOKER: every part is read as the caller, so the cost figures (lines[].costs, yield, requests[].has_cost) come only to a view_costs holder and requests[].purchase only to a view_costs or manage_purchasing holder (D30, D60, D147). timeline holds up to timeline_rows + 1 events, newest first. payments or unfitted is {"error": sqlstate} when that part could not be read, also when the caller''s statement_timeout ran out in it.';

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.record_photos(public.attachment_entity, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.job_page(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_photos(public.attachment_entity, uuid) to authenticated;
grant execute on function public.job_page(uuid, integer) to authenticated;
