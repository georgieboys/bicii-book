set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- A stock movement names its sale and its purchase order (SPEC §12; ADR-031;
-- DATA-MODEL §16 stock_movements). Until now it named only its job, so "who
-- sold this?" and "which delivery was it?" meant looking the sale or the
-- order up by its time.
--
-- Only this function changes: its arguments, its grants and every key it had
-- stay (create or replace keeps the grants). As before it is SECURITY
-- INVOKER: whoever may not read a sale or an order gets null for it. The app
-- runs without the two keys until this migration is applied, and
-- product_page and unit_page, which call it, carry them from then on.
create or replace function public.stock_movements(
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
        end,
        -- Of a sale in the shop or online, and of what came back from it.
        'sale', case when s.id is not null then
          jsonb_build_object('id', s.id, 'sale_number', s.sale_number)
        end,
        'purchase_order', case when o.id is not null then
          jsonb_build_object('id', o.id, 'po_number', o.po_number)
        end
      )
      order by m.id desc
    ), '[]'::jsonb) into movements
  from (
    select i.id, i.created_at, i.movement_type, i.quantity_delta, i.reason, i.created_by,
           i.currency, i.reversal_of_id, i.product_id, i.inventory_unit_id, i.location_id,
           i.work_order_id, i.sale_line_id, i.purchase_receipt_line_id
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
  left join public.sale_lines sl on sl.id = m.sale_line_id
  left join public.sales s on s.id = sl.sale_id
  left join public.purchase_receipt_lines rl on rl.id = m.purchase_receipt_line_id
  left join public.purchase_receipts pr on pr.id = rl.purchase_receipt_id
  left join public.purchase_orders o on o.id = pr.purchase_order_id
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
  'Active staff: stock movements, newest first, each with its product, unit, location, job, sale, purchase order and reversal links (ADR-031), optionally of one product, unit or location, of some kinds, and older than before_id. SECURITY INVOKER: unit_cost is NULL without view_costs (D30). max_rows is at most 500; ask for one more than is shown to know whether there are more.';
