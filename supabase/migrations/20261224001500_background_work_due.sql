set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Background work, asked for once a minute (D87 note of 2026-12-24; ADR-020;
-- DATA-MODEL §16). The Admin's three crons made about 12,400 database calls
-- a day, nearly all of which found nothing, and the Shopify queue waited up
-- to five minutes. One cron (/api/cron/work, every minute) now asks one
-- question, "what is due?", and runs only those steps.
--
--   background_work_due   the names of the steps with something to do. Reads
--                         only; each step's own claim function still decides
--                         what it hands out.
--   forget_product_push   clears the hash of a product's last complete push,
--                         so its next sync sends the whole product. A sync
--                         that finds only the quantity changed now sends only
--                         the price and the quantity; this keeps that safe when
--                         an earlier push stopped half way (see its comment).
--
-- It also clears every stored hash once (at the end), so that no hash from
-- before it is trusted.
--
-- Both are for the Admin's service-role client only. The app runs without
-- them until this migration is applied: with no answer to the question it
-- runs every step, as the three crons did.

-- ---------------------------------------------------------------------------
-- What is due
-- ---------------------------------------------------------------------------

-- Each condition is the claim function's own: it is true whenever that
-- function would hand out a row or change one (tests/db/background-work-due.test.ts
-- compares them over every state). Change a claim function and its condition
-- here together.
create function public.background_work_due(
  p_fees boolean default false,
  p_livemode boolean default null
)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.array_remove(array[
    -- claim_appointment_notices: hands out due rows with fewer than 15
    -- claims, and closes a row whose 15th claim lapsed without a result.
    case when exists (
      select 1 from private.appointment_notices q
      where q.status = 'pending'
        and (
          (q.claims < 15
           and q.next_attempt_at <= pg_catalog.now()
           and (q.claimed_until is null or q.claimed_until < pg_catalog.now()))
          or (q.claims >= 15 and q.claimed_until < pg_catalog.now())
        )
    ) then 'booking_emails' end,

    -- claim_adventure_notices: the same rules on the adventure emails.
    case when exists (
      select 1 from private.adventure_notices q
      where q.status = 'pending'
        and (
          (q.claims < 15
           and q.next_attempt_at <= pg_catalog.now()
           and (q.claimed_until is null or q.claimed_until < pg_catalog.now()))
          or (q.claims >= 15 and q.claimed_until < pg_catalog.now())
        )
    ) then 'adventure_emails' end,

    -- stale_adventure_payments: a payment page that expired over an hour ago
    -- with no event, or a day-old booking whose payment page never opened.
    case when exists (
      select 1 from public.adventure_payments p
      where p.status = 'pending'
        and p.stripe_checkout_session_id is not null
        and p.stripe_session_expires_at < pg_catalog.now() - interval '1 hour'
    ) or exists (
      select 1 from public.adventure_bookings b
      where b.status = 'pending_payment'
        and b.created_at < pg_catalog.now() - interval '1 day'
        and not exists (
          select 1 from public.adventure_payments p
          where p.booking_id = b.id and p.stripe_checkout_session_id is not null
        )
    ) then 'payments' end,

    -- claim_tracking_feed.
    case when exists (
      select 1 from public.tracking_feeds f
      where f.enabled
        and f.next_request_at <= pg_catalog.now()
        and (f.lease_until is null or f.lease_until < pg_catalog.now())
    ) then 'feeds' end,

    -- claim_adventure_parse_jobs: a file waiting to be read, or one whose
    -- reader stopped (read again, or failed after its third attempt).
    case when exists (
      select 1 from public.adventure_evidence_files f
      where f.kind = 'activity'
        and f.state in ('uploaded', 'parsing')
        and (f.state = 'uploaded' or f.claimed_until < pg_catalog.now())
    ) then 'files' end,

    -- claim_integration_jobs: a job that is due, or one whose runner stopped
    -- over ten minutes ago. Not while another runner is working: the longest
    -- a job can run is 75 seconds (MAX_JOB_MS in the Admin), so a job locked
    -- in the last 80 seconds means a runner is on it. That keeps one cron
    -- runner at a time when a run lasts longer than the minute to the next
    -- one: the first takes the rest too. A webhook or a staff action runs
    -- only a few jobs or its own; what it leaves is due the minute after.
    -- After 80 seconds a runner that died no longer holds the queue back; its
    -- own job is handed out again after ten minutes.
    case when exists (
      select 1 from public.integration_retry_queue r
      where (r.status = 'queued' and r.next_attempt_at <= pg_catalog.now())
         or (r.status = 'running' and r.locked_at < pg_catalog.now() - interval '10 minutes')
    ) and not exists (
      select 1 from public.integration_retry_queue r
      where r.status = 'running' and r.locked_at >= pg_catalog.now() - interval '80 seconds'
    ) then 'jobs' end,

    -- The two fee sweeps (D273, D274), asked for every five minutes.
    case when background_work_due.p_fees and exists (
      select 1 from public.stripe_fees_due(1, background_work_due.p_livemode)
    ) then 'stripe_fees' end,
    case when background_work_due.p_fees and exists (
      select 1 from public.shopify_fees_due(1)
    ) then 'shopify_fees' end
  ], null);
$$;

comment on function public.background_work_due(boolean, boolean) is
  'service_role (the Admin''s /api/cron/work, every minute): the names of the background steps with something to do, among booking_emails, adventure_emails, payments, feeds, files, jobs and, when p_fees, stripe_fees (for p_livemode; null while Stripe is off) and shopify_fees. Each condition is its claim function''s own, except that jobs is left out while a job was locked in the last 80 seconds (another runner is working). Reads only.';

revoke all on function public.background_work_due(boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.background_work_due(boolean, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- A push that may not finish
-- ---------------------------------------------------------------------------

-- shopify_product_sync.desired_hash says what Shopify holds after the last
-- complete push. The sync writes the product first and stores the hash last,
-- so in between, and after a push that failed, waited (D83) or stopped, the
-- old hash is out of date. Until now that did little harm: any difference
-- sent the whole product again. A sync that may send only the price and the
-- quantity needs the hash to be true, so it clears it before it writes a
-- product.
create function public.forget_product_push(p_product_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.shopify_product_sync s
  set desired_hash = null
  where s.product_id = forget_product_push.p_product_id
    and s.desired_hash is not null;
$$;

comment on function public.forget_product_push(uuid) is
  'service_role (the product sync): forget the hash of the product''s last complete push, so its next sync sends the whole product and not only the price and the quantity, as Sync now does. Called before a sync writes the product or its price in Shopify (a push that then fails, waits or stops half way is sent again in full), and after such a short push that failed or that a newer change or Sync now overtook. Changes nothing else; an unknown product changes nothing.';

revoke all on function public.forget_product_push(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.forget_product_push(uuid) to service_role;

-- Once, for every product: a hash stored before this may be out of date
-- already. The sync before this one left it in place when a push stopped or
-- waited after writing the product, and so does this one in the minutes it
-- runs without the function above. With the change then taken back, only the
-- quantity would seem to differ, and Shopify would keep the wrong name, text
-- or photos.
-- Nothing is queued: each product's next sync sends all of it, as every
-- stock change did until now.
update public.shopify_product_sync set desired_hash = null where desired_hash is not null;
