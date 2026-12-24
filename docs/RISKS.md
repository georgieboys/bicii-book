# Known problems, compromises, and unknowns

Maintainer: the build agent, with the owner (Abhishek Cherian George).
Review trigger: the end of each phase, and before any hosted deployment.

The most consequential unresolved items come first. There is no issue
tracker in use (GitHub issues are only the alerts that workflows open,
[R-139](#r-139--a-red-ci-run-on-main-holds-back-the-database-migrations);
none by 2026-12-24): the backlog is the phases in
[PLAN §2](PLAN.md#2-phases) plus the next actions below, and [NOW.md](../NOW.md) names
the next action. Decisions referred to as Dn are in
[PLAN §6](PLAN.md#6-open-decisions-for-the-owner), with their records in
[decisions/](decisions/README.md).

This repository is public. Security weaknesses are recorded here only as a
non-exploitable summary with owner, status and next action; reproduction
steps, affected identifiers and incident evidence belong in an
access-controlled location outside the repository. No such location has
been set up yet, so any finding that needs one is recorded as "private
handoff pending" without details. Never put secret values, hosted keys or
URLs, or customer data in this file.

## R-001 — Nothing is deployed

- Category: operational gap.
- Status and owner: partly resolved 2026-10-12 (production is live; no
  staging); owner (accounts, a staging project), build agent (procedures).
- Trigger: any use by real staff or customers.
- Impact: the Admin now runs on the Vercel project `bicii-book` against
  one hosted Supabase project, which holds every migration (56 files,
  through `20261006103000_public_site`) and the first admin. The
  `bicii-staging` project named in
  [PLAN §4](PLAN.md#4-environment-and-secrets) and
  [RUNBOOK "Hosted Supabase projects"](RUNBOOK.md#hosted-supabase-projects-staging-and-production)
  was not created, so the owner tests on production data, migrations reach
  production first, and Vercel previews read production with the anon key
  (they cannot sign anyone in: the service-role key is Production only).
  Exercised on production: applying migrations (`migrate.yml`), the first
  admin, the Vercel environment, the Auth SMTP setting. Never exercised:
  key rotation, the code-only templates and Auth's rate limits against the
  RUNBOOK list ([R-039](#r-039--hosted-email-delivery-and-auth-settings-are-unverified)),
  backups and recovery ([R-002](#r-002--no-backups-monitoring-alerting-or-exercised-recovery)).
- Evidence and confidence: high. On 2026-10-12, read-only on the hosted
  project: 56 rows in `supabase_migrations.schema_migrations` (last
  `20261006103000`), one active admin in `public.staff`, the owner's code
  sign-in recorded by Auth; `migrate.yml` run 10 on `main` succeeded; the
  Vercel production deployment of `main` serves the sign-in page. No
  hosted URL, key or project reference is in the repository.
- Workaround or containment: test with data that can be deleted, and keep
  `supabase/seed.sql` off the hosted project (it never runs there:
  `migrate.yml` has no seed step). A migration added from now on must sort
  after the newest file on `main` (`HANDOVER.md` "Migrations after
  go-live"); since the refunded amounts on the customer's quote and bill
  (U2-11) that is `20261019000100_customer_refunded_amounts.sql` (PR #45,
  applied by `migrate.yml` run 20 on 2026-10-19 SGT; before it
  `20261018000300_search_indexes.sql` after the audit's database and
  security items, PR #43, run 19 on 2026-10-19 SGT;
  `20261018000100_profile_errors_without_row.sql` after the week-one
  fixes, PR #38, run 18;
  `20261014001500_payment_reports.sql` after Phase 14 step 3 PR A, PR #34,
  run 17; `20261014001100` after D160 in PR #30, `20261014000600` after
  PR #25, `20261014000700` after
  [R-082](#r-082--approved-indent-parts-can-be-left-unfitted-on-a-completed-or-collected-job)'s
  containment in PR #26, and `20261014000900` after D149a–c in PR #27).
- Next action: the owner decides whether to create a staging project
  before staff and customers use production; until then each migration
  is dry-run by `migrate.yml` before it applies.
- Revisit trigger: real staff start work on production; a staging project
  is created.
- Last checked: 2026-10-12, hosted project (read-only SQL), GitHub Actions,
  Vercel deployments.

## R-002 — No backups, monitoring, alerting or exercised recovery

- Category: operational gap.
- Status and owner: open, and now in play: production is live since
  2026-10-12 (R-001); owner with the build agent.
- Trigger: data loss, a bad migration, or a production error.
- Impact: there is no backup plan or restore exercise, no uptime or error
  monitoring and no alert recipient. Server errors are logged as pino JSON
  lines to stdout (`src/lib/logger.ts`, `src/instrumentation.ts`) with no
  log retention configured anywhere and no error tracker. A database restore
  would not cover Storage objects (photos), which live outside the
  database tables (inferred from Supabase's architecture; not exercised).
  A photo deleted by staff (`delete_attachment`) is therefore gone for
  good; only its metadata stays in `attachment_events`.
- Evidence and confidence: high for absence (no backup, monitoring or
  error-tracker configuration or dependency in the repository). The
  owner's Supabase organisation is on the Pro plan (read 2026-10-12),
  whose provider-managed daily database backups Supabase documents; they
  were not inspected in the dashboard, no restore has been tried, and
  they do not include Storage objects.
- Workaround or containment: until real records are entered, the owner's
  test data can be lost without harm; keep it that way until a restore has
  been exercised. Two alerts exist, both GitHub issues: a failed
  `migrate.yml` run opens one naming the commit and the pending files, and
  a CI run or nightly E2E run on `main` that is not green opens one naming
  the run ([R-139](#r-139--a-red-ci-run-on-main-holds-back-the-database-migrations)).
  New migrations start with `set local lock_timeout` / `statement_timeout`
  so a blocked one fails fast
  ([RUNBOOK "A migration failed half way"](RUNBOOK.md#a-migration-failed-half-way)).
  Neither has been exercised on a real failure yet.
- Next action: before staff enter real records, confirm the daily backups
  in the Supabase dashboard, decide how Storage is copied, exercise a
  restore into a separate project, and name an alert recipient.
- Revisit trigger: real staff start work on production.
- Last checked: 2026-10-12, the Supabase organisation's plan;
  2026-10-05, `package.json`, `src/lib/logger.ts`,
  `src/instrumentation.ts`.

## R-003 — The devstack differs from hosted Supabase

- Category: unverified assumption.
- Status and owner: accepted for development ([ADR-002](decisions/ADR-002-devstack.md));
  build agent.
- Trigger: behaviour that depends on platform roles, Auth settings, the
  Postgres major version or service versions.
- Impact: tests pass against a platform layer that is recreated locally,
  so a difference could surface only on a hosted project:
  - `supabase/devstack/roles.sql` recreates the platform roles and default
    grants that hosted Supabase provides;
  - Auth settings in `scripts/devstack/services.mjs` (sign-up enabled,
    mailer autoconfirm, mail to the local catcher instead of an SMTP
    provider, a 1-second per-address interval and raised rate limits) differ
    from the hosted settings RUNBOOK prescribes (sign-ups off, custom SMTP,
    60 seconds, sized limits;
    [R-039](#r-039--hosted-email-delivery-and-auth-settings-are-unverified));
  - the devstack and CI run Postgres 16, `supabase/config.toml` sets
    `major_version = 17` for the Docker CLI, and the hosted production
    project runs Postgres 17 (seen 2026-10-12; every migration applied
    there unchanged);
  - Auth 2.178.0, PostgREST 12.2.3 and Storage 1.79.31 are pinned, while
    hosted versions are managed by the provider;
  - Realtime and Edge Functions are not used, so their differences do not
    matter today.
- Evidence and confidence: the settings above read from the files on
  2026-10-05. On 2026-10-12 all 56 migrations, including the
  session-revocation migration that needs DELETE on Auth's session tables,
  applied to the hosted project without change, and the owner signed in
  with a code; the DB tests have not run against a hosted database. The
  first real difference was configuration, not code: the hosted Data API
  exposed only `public` (RUNBOOK step 4 was missed), so Inventory failed
  with a 500 until `reporting` was added the same day; the devstack's
  PostgREST and `supabase/config.toml` already list it.
- Why accepted: real Auth, PostgREST and Storage without Docker or staging
  credentials (ADR-002).
- Workaround or containment: the meta tests compare the reachable API
  surface with `tests/fixtures/api-surface.ts`; the Docker CLI path
  (Postgres 17) remains available.
- Next action: once a staging project exists (R-001), run the DB tests in
  existing-database mode against staging only, never production
  ([RUNBOOK](RUNBOOK.md#local-supabase-with-docker-supabase-cli) describes
  the mode) and compare.
- Revisit trigger: first staging project; a pinned version bump.
- Last checked: 2026-10-12 (hosted Postgres version and migrations);
  2026-10-05, `scripts/devstack/config.mjs`,
  `scripts/devstack/services.mjs`, `supabase/config.toml`, RUNBOOK.

## R-004 — Staff sign-in change pending (email OTP)

- Category: deliberate shortcut / unverified assumption.
- Status and owner: closed 2026-10-06 by the integration of
  `feat/auth-email-otp` into this line; what remains is tracked in R-035 to
  R-039.
- Trigger: any staff invitation (before the integration).
- Impact (as recorded on 2026-10-05): the owner changed staff sign-in to
  Supabase email OTP; this line still used email + password and the
  inviter saw the new login's temporary password (D11's residual risk).
- Resolution: staff now sign in with emailed codes (D10 rewritten,
  D70–D72, [ADR-019](decisions/ADR-019-staff-email-sign-in.md)); invites
  create no password and show none; RUNBOOK's hosted Auth step describes
  SMTP, the code templates, the rate limits and the REQUIRED password reset
  for logins created before the switch
  ([R-035](#r-035--logins-created-before-email-codes-keep-a-known-password-until-the-pre-deploy-reset));
  hosted email delivery is still unverified
  ([R-039](#r-039--hosted-email-delivery-and-auth-settings-are-unverified)).
  The owner's note "D11 changed" is read as the sign-in method, as the
  orchestrator's owner-decision list records.
- Evidence: `tests/e2e/auth.spec.ts`, `tests/e2e/staff.spec.ts`,
  `tests/db/stack.smoke.test.ts`, `tests/db/seed-logins.test.ts`; no test
  or helper signs in with a password (`grep` for the password grant and
  `signInWithPassword` finds none, 2026-10-06).
- Last checked: 2026-10-06, merge of `origin/feat/p7-purchasing` into
  `feat/auth-email-otp`.

## R-005 — Cost-pending lines overstate yield and Cult Commons

- Category: deliberate shortcut.
- Status and owner: accepted (owner-confirmed D14); owner.
- Trigger: a manual line added without a cost (always, for staff without
  `view_costs`).
- Impact: the line is stored with cost 0, so its yield is its whole sale and
  its Cult Commons share is 30% of the sale until a `view_costs` holder
  voids it and adds it again with the cost. Job, day and period figures are
  overstated meanwhile; they are flagged as provisional, not blocked.
- Evidence and confidence: high; `tests/db/work-order-lines.test.ts` asserts
  the stored 0.00 cost, `cost_pending` and `cost_pending_count`; reporting
  flags them (D32: `financial_lines.cost_pending`,
  `today_dashboard.cost_pending_lines`).
- Why accepted: a mechanic must be able to record work without seeing costs
  ([ADR-009](decisions/ADR-009-line-pricing-and-cost-pending.md)).
- Workaround or containment: "Cost pending" shows on the line for everyone;
  totals are labelled provisional for `view_costs` holders.
- Next action: owner chooses whether to keep the default or adopt one of the
  options in ADR-009 (block completion, enter a pending cost once, or
  exclude from reports).
- Revisit trigger: pending lines staying uncorrected in real use.
- Last checked: 2026-10-05, PLAN D14/D32 and the test above (passed in
  `npm test`).

## R-006 — No test proves a zero-price or zero-cost part is accepted

- Category: validation gap.
- Status and owner: resolved 2026-10-05 by Phase 6 step 1 (`feat/p6-consignment`,
  commit fe6ac53, local only); build agent. The heading is kept so links
  stay valid.
- Trigger: adding a part whose price or cost is 0 (a free part).
- Impact (before): the owner amended D24 on 2026-10-05: 0 is a known price
  or cost and only NULL counts as missing. `add_inventory_line` already did
  this, but no test covered the 0 cases.
- Evidence and confidence: high. `tests/db/consignment-job-parts.test.ts`
  "D24: a part priced 0 and a part costing 0 are accepted with 0 snapshots
  and are not cost_pending; so is a consigned part agreed at 0" (a
  shop-owned part priced 0, one costing 0, a 0 price override and a
  consigned part agreed at 0), and `tests/db/consignment.test.ts` "D24: an
  agreed amount of 0 and an asking price of 0 are known values, stored as
  0"; both pass in `npm test` (86 files, 1225 tests) on 2026-10-05.
- Workaround or containment: none needed.
- Next action: none. Phase 6 step 2 added the same 0 test for sale lines:
  `tests/db/sales.test.ts` "D24 (amended): a price of 0 and a cost of 0
  are known values, snapshotted as 0" (passed in `npm test` on
  2026-10-05).
- Revisit trigger: next change to `add_inventory_line` or a new part or
  sale path.
- Last checked: 2026-10-05, the tests above.

## R-007 — Consigned stock cannot be a job part yet

- Category: known defect (owner change not yet implemented).
- Status and owner: resolved 2026-10-05 by Phase 6 step 1 (`feat/p6-consignment`,
  commits 13fe3f3 and fe6ac53, local only; D44); build agent. The heading is
  kept so links stay valid.
- Trigger: staff use a consigned item as a part on a job.
- Impact (before): the owner changed D27 on 2026-10-05 so that consigned
  stock may be a job part, while `add_inventory_line` still refused it.
  Now `add_inventory_line` (replaced in
  `supabase/migrations/20261004003400_consignment_job_parts.sql`, same
  signature) accepts consigned stock under D44 and refuses only
  customer-owned stock (`ownership_not_saleable`), with the backstop
  trigger `work_order_line_items_consignment_rules` for every writer; the
  old comment saying Phase 6 keeps the refusal is gone with the replaced
  function, and PLAN's D27 row was rewritten in 34783d6.
- Evidence and confidence: high. `tests/db/consignment-job-parts.test.ts`
  (held on add, sold at completion with liability = the agreed amount,
  reopen and re-completion, void on the open job, FIFO quantity parts, no
  negative consigned stock, customer-owned refusals),
  `tests/db/consignment-concurrency.test.ts` (two completions create one
  liability; a unit on two jobs or on a job while it is returned has one
  winner); all pass in `npm test` on 2026-10-05.
- Workaround or containment: none needed. Since Phase 6 step 3 the Add
  part sheet offers consigned stock ("Consigned · <consignor>",
  `public.part_options`, read by `searchParts`), proven end to end by
  `tests/e2e/consignment.spec.ts` (a consigned bike added to a job and
  sold at completion).
- Next action: none.
- Revisit trigger: a change to `add_inventory_line` or
  `work_orders_sell_held_units`.
- Last checked: 2026-10-05, the migrations and tests above
  ([ADR-010](decisions/ADR-010-stock-and-units-on-jobs.md),
  [ADR-016](decisions/ADR-016-consignment-and-sales.md)).

## R-008 — Correcting a job whose sold bike reached its buyer is multi-step

- Category: deliberate shortcut.
- Status and owner: accepted (owner-confirmed D29, "revisit later"); owner.
- Trigger: a mistake on a completed job whose sold shop bike was already
  transferred to the customer.
- Impact: reopen and void are refused with `bike_with_customer`; staff must
  transfer the bike back to the shop (with a reason), reopen, correct,
  complete and transfer again.
- Evidence and confidence: high; `tests/db/inventory-ledger.test.ts` and
  `tests/db/inventory-publication.test.ts` cover the refusals.
- Why accepted: a correction must never make a customer's bike available or
  public again ([ADR-010](decisions/ADR-010-stock-and-units-on-jobs.md)).
- Workaround or containment: the five-step sequence above.
- Next action: none until the revisit trigger.
- Revisit trigger: proposed (the owner set none): the first time staff need
  the transfer-back workaround.
- Last checked: 2026-10-05, PLAN D29 and the tests above.

## R-009 — The seven-PR stack is unmerged and the purchasing track forks from PR #6

- Category: operational gap.
- Status and owner: mostly resolved; owner (merges), build agent
  (integration). The heading is kept so links stay valid.
- Trigger: integrating the parallel tracks into `main`.
- Impact: the stack (PRs #1–#7), the docs stack (#8), Phase 6 (#11),
  purchasing (#9), staff email sign-in (#10) and the staff roles (#13)
  are merged into `main` (`a1aebf6` on 2026-10-06). Labels (Phase 8,
  `feat/p8-labels`) and Shopify (Phase 10, `feat/p10-shopify`, stacked on
  labels) are not. Each merged `origin/main` on its own (merge commits, no
  rebase), and `feat/p8-labels` (with its "Print N labels" follow-up) is
  then merged into `feat/p10-shopify` (2026-10-06; local only until
  pushed), so `feat/p10-shopify` holds main, labels and Shopify. Every
  conflict kept both sides: the seed runs Phase 7's part after Phase 6's
  and before Phase 8's print jobs and Phase 10's Shopify part (Phase 7
  creates no products, so the Phase 10 short IDs P-000027 … P-000033 are
  unchanged); the labels risks that collided with purchasing's
  R-030–R-032 are R-075–R-077; the owner questions of labels and Shopify
  are rows 21–25 after main's 15–20; the API-surface allow-list holds the
  label, Shopify and purchasing grants; the service role's allow-list
  gained `note_sign_in_attempt`; and the labels E2E's signed-in customer
  gets its session through the API, because the login form now signs
  non-staff out (D70). No function, view, policy, grant, trigger or type
  is defined both by a labels or Shopify migration and by a purchasing,
  sign-in or roles migration ([DATA-MODEL](DATA-MODEL.md#authority-applied-state-and-implementation-status)
  "Authority"), so no reconciling migration was needed for the merge.
  Reporting (Phase 9) is on its own branch.
- Evidence and confidence: high; `git merge-base --all` before the merge
  (a1aebf6 and 3f09d22), the merge commit's parents; the gates on the
  merged tree are in [NOW.md](../NOW.md).
- Workaround or containment: each integration reruns every gate on the
  merged tree.
- Next action: push `feat/p8-labels` and `feat/p10-shopify` (the latter
  contains labels and main), open the labels PR against `main` and then
  the Shopify PR (or the Shopify PR alone, which contains labels), let CI
  and the `e2e` label run, and merge.
- Revisit trigger: the labels or Shopify PR merges.
- Last checked: 2026-10-06 (the merge of `feat/p8-labels` into
  `feat/p10-shopify`).

## R-010 — E2E is not a required check, and branch protection is unverified

- Category: validation gap.
- Status and owner: open; owner (repository settings), build agent (one
  green E2E run, below).
- Trigger: a pull request merged without the `e2e` label.
- Impact: `.github/workflows/e2e.yml` runs Playwright only on pull requests
  labelled `e2e`, nightly and on manual dispatch, so a PR can pass `check`,
  `unit`, `db` and `build` with a broken journey, and the nightly run is the
  first to see it, after it is live. RUNBOOK "CI" asks for branch protection
  on `main` requiring those four checks; it is not set (updates below).
- Evidence and confidence: CI check runs on 2026-10-05: PR #1 (7f04f99) has
  none (it predates CI); PRs #2–#7 heads (9106a01, 74fff3e, 8763e6b,
  9922441, d3e2101, b34bbcd) all show `check`, `test (unit + db)`, `build`
  and `e2e (Playwright)` = success (PR #7:
  https://github.com/abhishekcheriangeorge-ops/bicii-book/actions/runs/37276834195/job/111655595521).
  GitHub REST on 2026-10-05: 0 workflow runs with event `schedule` and 0
  with event `push`; `main` was 1594c78 (four files, no `.github/`). Both
  have run since the workflows reached `main` later that day.
- Workaround or containment: the `e2e` label was applied on PRs #2–#7 (their
  successful e2e runs were `pull_request` events).
- Next action: owner sets branch protection on `main` (see
  [RUNBOOK "CI"](RUNBOOK.md#ci)) and decides whether `e2e` should gate
  merges; build agent sees one full E2E run green with the changes of
  2026-12-24.
- Update (2026-11-13): branch protection is verified ABSENT (`gh api
  repos/georgieboys/bicii-book/branches/main/protection` → 404 "Branch not
  protected"; no rulesets). Since `migrate.yml` went live this also meant a
  merge applied migrations to production without waiting for CI.
  `migrate.yml` now runs only after CI succeeds for a push to `main`, from
  `main` only, in the `production-db` environment. Still owner actions:
  protect `main` (require a pull request and `check`, `unit`, `db`,
  `build`; block force pushes), restrict `production-db` to `main` and move
  `SUPABASE_DB_URL` into it, optionally gate Vercel production on `db push`.
- Update (2026-12-24): the nightly run works, and nobody was told when it
  was red. Of the 80 nightly runs since 2026-10-06, 47 were green, the last
  on 2026-11-21; then 31 failed and one stopped at its time limit, through
  28 merges. Three specs had not followed screens that changed on 23
  November; the fourth had found a real fault (the Fit sheet's lost warning
  against recording a second purchase, D160). All four are corrected from
  reading the source: their later steps have not run since 23 November, and
  the suite has not yet run in the four shards it is now split into, so one
  full green run is still to be seen. `watch-main.yml` now opens an issue
  when a nightly run ends in anything but success. One of the 31
  (2026-12-21) never reached a test: a package mirror refused while Chromium
  was being installed, which is tried twice now. Not corrected: twice
  (2026-11-22 and 2026-12-14) `roles.spec.ts` found a staff page a few
  pixels wider than a phone, because the spec's random one-word name was
  that wide; a real one-word name that long would do the same. Branch
  protection is still absent (404 "Branch not protected", no rulesets).
- Revisit trigger: the first nightly run with these changes.
- Last checked: 2026-12-24, GitHub REST API and the nightly runs' logs.

## R-011 — Shopify is not built and will be fixture-tested only

- Category: validation gap.
- Status and owner: open; build agent (Phase 10), owner (a development
  store).
- Trigger: Phase 10 and go-live of the online channel.
- Impact: Phase 10 step 1 built the inbound database side (webhook
  recording, the queue, order and refund processing, D80–D89) and step 2
  the outbound sync's database side (what to push, the queue, the results);
  step 3 the service layer (the GraphQL and fake adapters, the webhook and
  cron routes, the queue and sync runners); step 4 the screens (Phase 10
  is complete; E2E journey 5 runs against the in-memory fake only).
  Everything is tested against payloads written from Shopify's documented
  REST shapes (`tests/fixtures/shopify.ts`), never against a real store,
  so payload and API drift would not be caught: in particular whether a
  tax-inclusive store's refund line `subtotal` includes tax
  (`private.shopify_refund_line_amount`), whether refund transactions
  carry shop money, and the order-edit case of
  [R-044](#r-044--an-edited-order-with-a-discounted-line-records-a-lower-price).
- Evidence and confidence: high; `tests/db/shopify-webhooks.test.ts` uses
  only fixture payloads; no store credentials exist.
- Workaround or containment: unknown or malformed payloads fail safe:
  nothing is recorded and the event waits for an admin
  (`shopify_payload_invalid`, D82).
- Owner answers (2026-11-12): the shop's live Shopify store is up but not
  yet connected; the shop charges no GST, so the tax-inclusive refund
  question does not arise unless tax is turned on; Shopify POS is not used
  for now, and its sales should be counted in BICII if it is adopted
  (not built: POS orders are still skipped as `pos_order`).
- Next action: the owner connects the store (custom app, webhooks and the
  `SHOPIFY_*` variables, RUNBOOK "Shopify: the custom app and its
  webhooks"); with no development store, the build agent works through
  [RUNBOOK "Verify before go-live"](RUNBOOK.md#shopify-verify-before-go-live)
  (added in step 3) and records the results there; the outbound calls'
  own unverified assumptions are
  [R-047](#r-047--the-live-shopify-adapter-is-unverified-against-a-real-store).
- Revisit trigger: a development store is connected; Shopify's pinned API
  version changes.
- Last checked: 2026-11-12, owner answers on GST and POS.

## R-012 — Label printer hardware is unknown

- Category: unverified assumption.
- Status and owner: open; owner (printer models).
- Trigger: Phase 8 (labels) and Phase 12 (hardware adapter).
- Impact: [SPEC §16](SPEC.md#16-label-printing) forbids hard-coding a
  printer protocol before inspecting BICII's printers. Phase 8 shipped the
  `browser` and `pdf` adapters only (`network_raw` and `bluetooth` exist
  in the enum but `printer_profiles_adapter_available` refuses them) and
  58 × 40 mm built-in templates, a size not checked against BICII's label
  stock; a hardware adapter is Phase 12 and waits for the printer models.
- Evidence and confidence: high; `src/lib/printing/adapters/` (browser,
  pdf), `supabase/migrations/20261004003800_labels.sql`; journey 3 prints
  ten labels through the PDF adapter and journey 4 one through the browser
  adapter (`tests/e2e/inventory.spec.ts`,
  `tests/e2e/consignment-journey.spec.ts`, Phase 8 step 4).
- Workaround or containment: browser print (AirPrint on iPad/iPhone) or
  the PDF profile; admins add templates for other label sizes and offsets
  per printer in Labels and printers ([RUNBOOK "Label printers"](RUNBOOK.md#label-printers)).
- Next action: owner names the label printer models and label sizes;
  Phase 12 then builds the hardware adapter.
- Revisit trigger: the printer models are known, or Phase 12 starts.
- Last checked: 2026-10-05.

## R-013 — Changing the QR base leaves printed labels on the old address

- Category: compromise (D9 decided by Phase 8,
  [ADR-017](decisions/ADR-017-labels-and-qr-base.md)).
- Status and owner: open (residual); owner (the public address), build
  agent (procedures).
- Trigger: an admin changes `shop_settings.public_site_url` after labels
  were printed, or the public site moves.
- Impact: the QR base is now `shop_settings.public_site_url`, computed only
  by `private.qr_payload` with no fallback (decided 2026-10-05, Phase 8
  step 1). Labels already printed keep encoding the address they were
  printed with; after a change they open the old address unless the old
  site redirects `/q/{short_id}`, and the Admin scanner accepts them only
  if that base is still one of `scanBases()` (the database base and the
  environment's `NEXT_PUBLIC_PUBLIC_SITE_URL`). Until an admin sets a valid
  address nothing prints (`public_site_url_invalid`), which is intended.
- Evidence and confidence: high; `private.qr_payload` and
  `shop_settings_public_site_url_check` in
  `supabase/migrations/20261004003800_labels.sql`;
  `tests/db/labels.test.ts` ("QR payload (D9)"). Since Phase 8 step 2 the
  Admin displays QR URLs from the same column (`getQrBase()` / `qrUrl()`
  in `src/lib/qr.ts`, "QR address not set" when unusable) and scans both
  bases (`scanBases()`): `tests/unit/qr-base.test.ts` (parity with
  `tests/fixtures/qr-bases.ts`), `tests/unit/qr-base-sources.test.ts`, and
  `tests/e2e/print-view.spec.ts`, whose environment base
  (`http://localhost:4001`) differs from the seeded database base
  (`http://localhost:4000`): the product page shows the database URL and
  manual entry accepts both. Phase 8 step 4: journeys 3 and 4 assert every
  printed payload (print view and PDF link) equals the database base
  exactly (`tests/e2e/inventory.spec.ts`,
  `tests/e2e/consignment-journey.spec.ts`).
- Workaround or containment: keep the old public address redirecting
  `/q/*`, and keep the old address as the environment's
  `NEXT_PUBLIC_PUBLIC_SITE_URL` so the Admin scanner still accepts its
  labels; reprint labels after a move (Print again keeps the history).
- Next action: none in the app for the residual; the RUNBOOK says to set
  the address before the first print and not to change it casually. Earlier
  addresses are accepted by the scanner through the environment (one) and
  `RETIRED_QR_BASES` (a list in code, since 2026-10-28); a retired address
  also needs its host to redirect `/q/*` for customers.
- Revisit trigger: the public site's address changes; Phase 11 builds the
  public `/q` route.
- Status 2026-10-24 (read-only on the hosted project): the QR address is set,
  so labels print, but to the Admin's own address rather than the public
  site's. The Admin's `/q` route is staff-only (`requireStaff`), so a
  customer scanning a label printed now gets the staff sign-in instead of
  the public item page D125 describes (the public site's `/q` cannot show
  items yet either: its Supabase variables are unset). Owner: confirm the
  intended address before more labels are printed; changing it later leaves
  the labels already printed on the old one (the impact above).
- Status 2026-10-28 (read-only on the hosted project): nothing has been
  printed (no print jobs), so changing the address costs nothing yet. The
  public site now answers on https://bicii.sg with its Supabase variables
  set, so its `/q/{short_id}` shows published items and the "not listed"
  page, and sends a signed-in customer to their own bike. Recommended to the
  owner: set the QR address to https://bicii.sg (Settings → Labels and
  printers) before the first print, and `NEXT_PUBLIC_PUBLIC_SITE_URL` on the
  Admin's hosting to the same value.
- Status 2026-10-28, evening (read-only on the hosted project): the status
  above was wrong on one point. The owner set the QR address to
  https://bicii.sg that evening, but 29 product label jobs (21 printed, 8
  rendered, one label each) had been created between 16:30 and 20:18 SGT
  the same day, all encoding the Admin's old alias as their base (the read
  that reported no print jobs returned no rows; a later read returned 29).
  What the risk describes therefore happened on the first day of printing.
  Containment built (this change), so the labels work as printed: the old
  alias answers `/q/{short_id}` with a permanent redirect to the public
  site's item page (`next.config.ts`, host-conditioned; the Admin's own
  address keeps its staff-only `/q`), for any phone camera; and the Admin
  scanner accepts the old alias as a retired base (`RETIRED_QR_BASES` in
  `src/lib/scan.ts`, merged into `scanBases()`), because the scanner reads
  the QR text in the browser and never follows a redirect. Nothing is left
  to the owner; reprinting is optional (Print again keeps the history).
- Last checked: 2026-10-28, evening.

## R-014 — Camera scanning needs HTTPS or localhost

- Category: operational gap.
- Status and owner: accepted (browser rule); build agent.
- Trigger: opening Scan on a phone or iPad over plain HTTP on the LAN.
- Impact: the camera is unavailable and only manual entry works; testing on
  devices needs a TLS setup or a hosted preview (none exists, R-001).
- Evidence and confidence: high;
  [RUNBOOK "The camera scanner on phones and iPads"](RUNBOOK.md#the-camera-scanner-on-phones-and-ipads).
- Workaround or containment: manual entry; the RUNBOOK's LAN options.
- Next action: none beyond a hosted preview (R-001).
- Revisit trigger: a staging preview exists.
- Last checked: 2026-10-05, RUNBOOK.

## R-015 — The seed has published logins

- Category: security concern (non-exploitable summary).
- Status and owner: mitigated by procedure; operator.
- Trigger: running `supabase/seed.sql` on a hosted project.
- Impact: the seed creates staff logins (one of them an admin) and one
  customer login at published `.test` and `example.com` addresses, with
  fixed, published UUIDs. Since email codes (D10) none of them has a usable
  password (the hash of a random secret), so on a hosted project they
  would open nothing by themselves, but a seeded admin row would be an
  admin whose mailbox the shop does not control, and the demo data would
  mix with the shop's.
- Evidence and confidence: high; `tests/db/seed-logins.test.ts`; RUNBOOK
  "Hosted Supabase projects" step 5 says never to run the seed on a hosted
  project.
- Workaround or containment: create the first hosted admin as RUNBOOK
  describes.
- Next action: follow RUNBOOK when the first hosted project is created.
- Revisit trigger: R-001.
- Last checked: 2026-10-06, RUNBOOK, `supabase/seed.sql`.

## R-016 — No retention or deletion policy for customer personal data

- Category: unverified assumption.
- Status and owner: open; owner.
- Trigger: a customer asks for their data to be deleted, or a legal or
  business retention limit applies.
- Impact: customers, bikes and job history are archived or kept, never
  deleted (no DELETE through the API), and are kept indefinitely. Staff can
  delete individual photos, including customer and bike photos, with a
  reason: any active staff member may, the Storage object is removed and
  only the metadata stays in `attachment_events`
  ([DATA-MODEL "Lifecycle"](DATA-MODEL.md#authority-applied-state-and-implementation-status)).
  Neither the brief nor
  the docs set a retention or deletion policy, and whether any legal
  obligation applies has not been checked.
- Evidence and confidence: high for the behaviour
  (`20261004000600_customers.sql`: soft delete only;
  `20261004000900_attachments.sql` `delete_attachment` and
  `src/lib/domain/attachments.ts` `deletePhoto`: photo deletion); the policy
  question is open.
- Workaround or containment: none.
- Next action: owner decides a retention and deletion policy; the build
  agent then designs a deletion or anonymisation path that keeps financial
  snapshots intact. Consignors' personal and payout details have the same
  gap ([R-026](#r-026--consignor-personal-and-payout-details-are-kept-indefinitely-with-no-change-history)).
- Revisit trigger: before customers sign in (Phase 11).
- Phase 11 (2026-10-06): still open. Customers will create their own
  records on the public site, so the gap now covers self-registered
  customers too; D122 keeps that to people who book (a sign-in alone
  creates no record), which limits how much is collected.
- Last checked: 2026-10-06.

## R-017 — Appointments MVP has no reschedule and no customer messages

- Category: deliberate shortcut.
- Status and owner: accepted (D38 and the Phase 2 scope); owner.
- Trigger: a settings change leaves booked appointments outside the hours,
  or a customer needs another time.
- Impact: existing bookings never move; there is no reschedule (cancel and
  rebook), and nobody is told by itself that a settings change left their
  booking outside the hours, so staff must call those customers. (Online
  bookings have emails since D163, below.)
- Evidence and confidence: high; PLAN Phase 2 and
  [RUNBOOK "Appointments: schedule before go-live"](RUNBOOK.md#appointments-schedule-before-go-live).
- Why accepted: MVP scope ([ADR-013](decisions/ADR-013-appointments.md)).
- Workaround or containment: the screens flag affected appointments.
- Next action: none until requested.
- Revisit trigger: customer self-booking goes live (Phase 11).
- Phase 11 (2026-10-06): unchanged. The public site offers Cancel (until
  D37's cutoff) and a new booking; it says to cancel and book again to
  change a time, and sends nothing to the customer.
- D163 (2026-11-12, the owner's request): booking emails for online
  bookings. The shop gets an alert when a customer books or cancels
  online, and the customer gets a confirmation, and an email when they or
  the shop cancel. A customer's online cancellation of a booking staff
  made alerts the shop too (audit A-23, 2026-11-22). Otherwise still none
  for bookings staff make, for a settings
  change that leaves a booking outside the hours, and still no reschedule.
  Delivery: [R-096](#r-096--booking-emails-can-fail-without-anyone-seeing).
- Last checked: 2026-11-22 (`tests/db/appointment-notices.test.ts`, written; runs in CI).

## R-018 — Four sections are placeholder pages

- Category: known limitation.
- Status and owner: resolved 2026-10-06, when reporting joined `main`.
  Consignment stopped being a placeholder in Phase 6 step 3, Purchasing in
  Phase 7 (on the main line since the integration on
  `feat/p7-purchasing`), Labels in Phase 8 (the print history, printing
  from the record pages, and Labels and printers) and Reports, Exceptions
  and Stock reconciliation in Phase 9 (steps 2 and 4). No section is a
  placeholder any more. The heading is kept so links stay valid.
- Trigger: none left.
- Impact: none; the `ComingSoon` component
  (`src/components/shell/coming-soon.tsx`) is no longer used by any page.
- Evidence and confidence: high; `src/app/(staff)/labels/` and
  `src/app/(staff)/reports/` are built (`tests/e2e/labels.spec.ts`,
  `reports.spec.ts`, `exceptions.spec.ts`), and no page imports
  `ComingSoon`.
- Workaround or containment: none needed.
- Next action: none.
- Revisit trigger: a new section added as a placeholder.
- Last checked: 2026-10-06 (the merge of reporting into `main`).

## R-019 — ADR-001 names versions the code does not use

- Category: known defect (documentation).
- Status and owner: accepted; build agent.
- Trigger: reading ADR-001 A1 as the current stack.
- Impact: ADR-001 names Next.js 16.2 and the `qrcode` package;
  `package.json` has `next` 16.3.8 and `react` 19.2.8. `qrcode` is
  installed since Phase 8 step 2 (1.5.4, with `pdf-lib` 1.17.1 and
  `@pdf-lib/standard-fonts` 1.0.0), so only the version names differ.
  ADR-001 is kept as the historical record.
- Evidence and confidence: high; `package.json` on 2026-10-05 (Phase 8
  step 2; unchanged at the end of Phase 8, step 4).
- Workaround or containment: `package.json` is authoritative for versions;
  [ARCHITECTURE.md](ARCHITECTURE.md#current-system) states the installed
  versions, and ADR-001's status lines point to it and to the later
  decision records.
- Next action: none; a later decision record supersedes ADR-001 A1 only if
  the stack choice itself changes.
- Revisit trigger: the stack choice itself changes.
- Last checked: 2026-10-05.

## R-020 — A bike record consigned once cannot be consigned again

- Category: deliberate shortcut.
- Status and owner: accepted (D51, build default, owner to confirm); owner.
- Trigger: a consignor takes a consigned bike back (or buys it back) and
  later brings the same bike to be consigned again.
- Impact: a unit keeps its link to its bike for life, both ways
  (`inventory_units.bike_id`, `bikes.inventory_unit_id`), so the returned
  unit still holds the bike record and a new intake of that bike record is
  refused with `bike_already_linked` (D51). The same is true of a sold shop
  bike that comes back.
- Evidence and confidence: high; `create_consignment_item` applies Phase 4's
  bike rules (`supabase/migrations/20261004003300_consignment.sql`) and
  `tests/db/consignment.test.ts` "a consigned bike links a shop bike record
  both ways; a customer's, archived or already linked bike is refused"
  (D51) proves the link stays after a return and that the same bike record
  is then refused with `bike_already_linked`; it passes in `npm test` on
  2026-10-05 (commit 13fe3f3).
- Workaround or containment: register a new bike record for the second
  consignment (the old record keeps its history and photos).
- Next action: none until the revisit trigger; then decide whether a unit
  that left stock may release its bike link.
- Revisit trigger: the first bike consigned a second time.
- Last checked: 2026-10-05, the migration and test above.

## R-021 — Reports overstate net sales after a refund or restock

- Category: deliberate shortcut.
- Status and owner: accepted (D49, build default, owner to confirm; D85
  applies it to online refunds); owner, with Phase 9's refund-reporting
  row. Since 2026-10-06 decided as build default D102 REPORT-REFUNDS
  (Phase 9 step 1, [ADR-022](decisions/ADR-022-reporting.md)): refunds are
  reported as their own figure beside gross, never netted, with no Cult
  Commons claw-back; owner question 12 is still open, so the risk stays
  accepted until the owner confirms or changes D102.
- Trigger: an admin or a manager records a refund on a sale
  (`record_sale_refund`, D94), a Shopify refund is recorded
  (`process_shopify_refund`, Phase 10), or staff restock a sold unit
  (`restock_unit`).
- Impact: `reporting.financial_lines` and `reporting.daily_summary` (and so
  Today and the financial reports) keep every sale line at its snapshot:
  a refunded or restocked sale still counts in gross sales, yield and Cult
  Commons on its recognition day. Net sales, yield and the Cult Commons
  share are overstated by the refunded amount until Phase 9 decides
  netting and Cult Commons claw-back. The consignor ledger is not affected
  (a restock removes the liability; a refund alone does not change it,
  D46).
- Evidence and confidence: high; the sale branch of `financial_lines` in
  `supabase/migrations/20261004003700_consignment_reporting.sql` subtracts
  nothing; `tests/db/consignment-reporting.test.ts` asserts that S-000002
  keeps its full 28.00 entry after its 14.00 refund, and `SEED_DAYS` day 4
  includes it (passed in `npm test` on 2026-10-05). Since 2026-10-06 the
  period reports show `refunds_total` and `refund_count` beside gross on
  the sale basis (`report_period_summary`, `report_period_series`);
  `tests/db/period-reports.test.ts` ("Refunds are reported separately
  (D102)") proves a manager's refund counts on the day it is recorded and
  leaves the sale's gross, cost, yield and Cult Commons (restocked line
  included) unchanged.
- Phase 9 (built on `feat/p9-reporting`, steps 1–4): `/reports` shows
  "Refunds recorded: $x (n) — not deducted from the figures above" beside
  gross on the sale basis, and the series export carries a `refunds`
  column; gross, yield and Cult Commons stay un-netted as D102 says. This
  is the build default for owner question 12, which is still open, so the
  risk stays accepted until the owner confirms or changes D102.
- Workaround or containment: refunds and restocks show on the sale, in
  `list_sales` (`refunded_total`, `restocked_lines`) and on the consignor
  ledger; refunds are for admins and managers (D94) and capped at the sale
  total (D49). Since
  Phase 6 step 4 the sale page's Cost and yield says "Refunds and restocks do
  not change these figures yet", the Sales list marks Partly refunded /
  Refunded and Restocked, and `tests/e2e/sales.spec.ts` shows a partial
  refund on the sale and in the list.
- Next action: was "Phase 9 decides the refund-reporting row for retail
  and online refunds together" (done as D102, 2026-10-06). Now: the owner
  answers question 12 (netting, claw-back). Online refunds (D85) are
  `sale_refunds` rows, so with Shopify and reporting both on `main` the
  reports' `refunds_total` counts them too (`report_period_summary` sums
  `sale_refunds` with no source filter); `tests/db/shopify-webhooks.test.ts`
  proves an online refund leaves `financial_lines` unchanged.
- Revisit trigger: the first real refund, or the owner's answer to
  question 12.
- Last checked: 2026-10-06, `20261006001000_report_periods.sql`,
  `tests/db/period-reports.test.ts`, and the merge of reporting into
  `main`.

## R-022 — Agreement photos are hidden by the app, not by the database

- Category: uncertainty (access design).
- Status and owner: open; owner to confirm, build agent.
- Trigger: a staff member without Manage consignments or View costs reads
  a consignment item's agreement photos outside the item page (for
  example through the attachments API with their own session).
- Impact: agreement photos (D52) are internal, and `attachments` RLS lets
  every active staff member read internal photos. A signed agreement
  shows the amount owed to the consignor, which D48 otherwise reveals only
  to Manage consignments or View costs. The item page loads and shows
  agreement photos only to those staff (`consignment_item_page` leaves
  them out of its document for everyone else, ADR-031); the `attachments`
  policies do not enforce it.
- Evidence and confidence: high; `src/app/(staff)/consignment/items/[id]/page.tsx`
  ("Agreement photos" card), the attachments policies in
  `supabase/migrations/20261004000900_attachments.sql`;
  `tests/e2e/consignment.spec.ts` covers the admin path only
  (passed on 2026-10-05).
- Workaround or containment: the app never sends the photos to other
  staff; customers and anonymous users never read them (D52's trigger and
  CHECK keep them internal).
- Next action: owner decides whether agreement photos are consignment
  money (then a later migration gates `consignment_item` attachments by
  `private.can_view_consignment_money()`, a new D-row from D54) or ordinary
  internal photos (then the item page shows them to all staff).
- Revisit trigger: the owner's answer, or Phase 11's attachment access
  review.
- Phase 11's attachment access review (2026-10-06): customers never read
  consignment-item attachments. The customer Storage policy (D124) admits
  only bike and job photos marked customer or public, and D52 keeps
  agreement photos internal; the staff-side question above is unchanged.
- Last checked: 2026-10-06.

## R-023 — A consigned unit's cost preview leaves out shop-paid charges

- Category: known defect (display).
- Status and owner: open; build agent.
- Trigger: a View costs holder opens a consigned unit's or product's page
  after a shop-paid charge was added to its consignment.
- Impact: the unit page's "Cost and yield" reads `public.inventory_unit_costs`
  (Phase 4), whose cost is the unit's direct cost, the agreed amount
  only; D44 snapshots agreed amount plus shop-paid charges when it goes on
  a job or a sale. The preview overstates expected yield and Cult Commons
  by the charges; nothing stored is wrong. The consignment item page and
  the Add part sheet use agreed amount plus shop-paid charges.
- Evidence and confidence: high; the seeded C-000001 (agreed 2,400.00 and
  a 120.00 shop charge) shows cost $2,400.00 on its unit page (screenshot
  on 2026-10-05) against the 2,520.00 its line would snapshot; the rule
  that a shop charge raises the part's cost is proven by
  `tests/db/consignment-job-parts.test.ts` "a shop charge raises the
  part's cost (D4) …".
- Workaround or containment: read the consignment item's Money card. The
  sale sheet's "Below cost" warning and preview (Phase 6 step 4) also use
  agreed amount plus shop-paid charges (`saleable_stock`'s `unit_cost`, from
  `private.consigned_unit_cost`), so only the unit page's Phase 4 card is
  affected.
- Next action: a later migration adds shop-paid charges to
  `inventory_unit_costs` for consigned units (same columns).
- Revisit trigger: the next migration touching `inventory_unit_costs`, or
  Phase 9's reports.
- Last checked: 2026-10-05.

## R-024 — A consigned item can be sold below what the consignor is owed

- Category: unverified assumption (owner question).
- Status and owner: open; owner (D53's open question), build agent for
  any change.
- Trigger: any staff member lowers a consigned line's price in the sale
  sheet (D53 lets any active staff member override a price, with no
  database floor).
- Impact: a consigned item sold under its agreed amount plus shop-paid
  charges makes a loss for the shop: the consignor is still owed the
  agreed amount (D46), the line's yield is negative and its Cult Commons
  share is 0 (D1). Nothing is wrong in the ledger; the shop simply loses
  money on the sale.
- Evidence and confidence: high; `private.sell_line` in
  `supabase/migrations/20261004003500_sales.sql` takes any price of 0 or
  more; the sheet only warns ("Below the asking price" for everyone,
  "Below cost: this sale loses money" for View costs), proven by
  `tests/unit/sales.test.ts` (`priceWarnings`) and
  `tests/e2e/sales.spec.ts` (both warnings on a unique unit priced under
  its cost; only the first for a member without cost access).
- Workaround or containment: the warnings; the sale page shows the loss to
  View costs holders; a loss line contributes no Cult Commons.
- Next action: the owner answers D53's question (should a price below the
  agreed amount plus shop charges need `manage_consignments`?); if yes, a
  migration adds the check to `private.sell_line` with a new P0001 code.
- Revisit trigger: the owner's answer, or the first consigned sale at a
  loss.
- Last checked: 2026-10-05.

## R-025 — A transfer of consigned stock cannot choose whose stock moves

- Category: known limitation.
- Status and owner: open; owner (whether it matters), build agent.
- Trigger: staff move consigned quantity stock between locations when two
  or more consignors have the same product at the source location.
- Impact: since D54 every consigned movement names its consignment item,
  so each consignor's stock is known per location and a sale or job part
  is charged to the consignor whose stock is there. `transfer_stock` kept
  its signature (no item argument), so a transfer of consigned quantity
  stock moves the oldest active item that has the whole quantity at the
  source location; a quantity no single consignor has there is refused
  (`consignment_quantity_unavailable`: move one consignor's stock at a
  time). If staff physically move another consignor's goods, the books
  attribute the move to the older consignor; sales then follow the books,
  not the shelf, which matters only if the goods can be told apart.
- Evidence and confidence: high;
  `supabase/migrations/20261004003300_consignment.sql`
  (`private.consignment_item_on_hand`, the replaced `transfer_stock`, the
  D50 movement trigger), `tests/db/consignment-locations.test.ts`.
- Workaround or containment: sell or return by naming the item (the sale
  sheet lists each consignor at the location that holds their stock);
  move consignors' stock one at a time in FIFO order.
- Next action: if the owner wants staff to choose, add an optional item
  argument to `transfer_stock` (a new signature, so a migration, types,
  the API-surface fixture and the transfer sheet change).
- Revisit trigger: the first complaint that a transfer moved the wrong
  consignor's stock, or a second shop location.
- Last checked: 2026-10-05.

## R-026 — Consignor personal and payout details are kept indefinitely with no change history

- Category: unverified assumption (owner question) / operational gap.
- Status and owner: open; owner (retention decision), build agent.
- Trigger: a consignor asks for their data to be deleted, a legal or
  business retention limit applies, or someone needs to know who changed
  a consignor's bank or PayNow details.
- Impact: Phase 6 stores consignors' names, email, phone and
  `payout_details` (bank or PayNow details). Consignors are archived,
  never deleted (D47: there is no DELETE grant or policy), so this data is
  kept indefinitely. `payout_details` has no change history: the
  consignors table has triggers for `updated_at`, normalisation and the
  archive rules, and no event table, so a changed bank detail leaves no
  record of who changed it or what it was before. Read access is limited
  (D48: `manage_consignments` only, through a column grant and
  `consignor_payout_details`).
- Evidence and confidence: high for the behaviour;
  `supabase/migrations/20261004003300_consignment.sql` (the consignors
  table and its comment "Archived, never deleted", the column comment on
  `payout_details`, the grants without DELETE and the select/insert/update
  policies, the three consignors triggers); whether any legal obligation
  applies has not been checked.
- Workaround or containment: only `manage_consignments` holders read or
  write payout details; staff can blank them on an archived consignor.
- Next action: the owner decides retention for consignor data together
  with R-016; the build agent then adds an append-only consignor history
  (at least who changed `payout_details` and when, without storing the
  old value in clear) and a deletion or anonymisation path that keeps
  sales and settlements intact.
- Revisit trigger: before any hosted deployment with real consignors.
- Last checked: 2026-10-05.

## R-027 — A sale can be backdated without limit by any staff member

- Category: unverified assumption (owner question, D55).
- Status and owner: open; owner (D55's open question), build agent for
  any change.
- Trigger: a staff member records a sale with "Sold earlier?" dated days,
  weeks or months back.
- Impact: D55 refuses a date before the stock was with the shop
  (`sale_before_stock`: a consigned item's intake, a unit's latest
  restock) and after now + 5 minutes; otherwise any active staff member
  may date an in-store sale in the past. The sale is recognised on that
  shop day, so it changes that day's gross sales, yield and Cult Commons
  in reports and on Today, with the rate in force then. There is no
  period lock (the brief has none), no permission tier and no window, and
  shop-owned stock has no lower bound, because its registration date is
  when it was entered, not when it arrived.
- Evidence and confidence: high; `record_retail_sale` and
  `private.sell_line` in `supabase/migrations/20261004003500_sales.sql`;
  `tests/db/sales.test.ts` ("when a sale may be dated (D55 SALE-DATE)");
  the Phase 6 review reproduced a sale dated 400 days before its consigned
  item was received, now refused.
- Workaround or containment: the sale keeps who recorded it and when
  (`created_by`, `created_at`) next to its `recognized_at`; reports
  separate sale and recognition dates (SPEC §14, §22).
- Next action: the owner answers D55's question (should backdating beyond
  a window need `view_financial_reports` or admin?); if yes, a migration
  adds the check to `record_retail_sale` with a new P0001 code and the
  sheet hides "Sold earlier?" beyond it.
- Revisit trigger: the owner's answer, Phase 9 reporting, or the first
  closed-period request.
- Last checked: 2026-10-05.

## R-028 — The main-line decision range D43–D59 is exhausted

- Category: process gap.
- Status and owner: resolved 2026-10-06; orchestrator.
- Trigger: the next main-line phase needs a new D-row (for example
  Shopify, Phase 10, or Phase 9 reporting's refund row).
- Impact: [PLAN §6](PLAN.md#6-open-decisions-for-the-owner) reserved
  D43–D59 for this line and D60 and up for the purchasing track (D60–D66
  on `feat/p7-purchasing`). Phase 8 took D56–D59, the last four numbers,
  so there was no free main-line number; a later phase picking one on its
  own risked a collision at the integration step.
- Evidence and confidence: high. Resolved by the orchestrator's allocation
  of 2026-10-06, now stated in PLAN §6's introduction,
  [decisions/README.md](decisions/README.md), AGENTS.md's maintenance
  contract and [ENGINEERING.md](ENGINEERING.md): D60–D69 purchasing,
  D70–D79 staff email sign-in, D80–D89 Shopify (used by Phase 10, ADR-020),
  D90–D99 staff roles, D100–D119 Phase 9 reporting, D120–D139 Phase 11
  public site, D140 and up later; ADR-018 to ADR-023 likewise; and the
  RISKS ranges in AGENTS.md (R-028–R-029 labels, R-030–R-034 purchasing,
  R-035–R-039 email sign-in, R-040–R-049 Shopify, R-050–R-054 roles,
  R-055–R-064 reporting, R-065–R-074 public site). At the merge of `main`
  into `feat/p10-shopify` (2026-10-06) the D-rows and records met without a
  collision (D56–D59, D60–D66, D70–D72, D80–D89, D90–D94); the labels
  risks numbered R-030–R-032 before the ranges existed collided with
  purchasing's and became R-075–R-077, with every link updated.
- Workaround or containment: none needed.
- Next action: none; each phase uses only its own range.
- Revisit trigger: a phase exhausts its range.
- Last checked: 2026-10-06 (the merge of `feat/p8-labels` into
  `feat/p10-shopify`).

## R-029 — The purchase receive screen has no "Print N labels" shortcut yet

- Category: compromise (integration deferred).
- Status and owner: resolved at the merge of `main` into `feat/p8-labels`
  (2026-10-06); build agent. The heading is kept so links stay valid.
- Trigger: staff receive a purchase order and want labels for what came in.
- Impact: Phase 8 built labels where purchasing (Phase 7) did not exist.
  Now that both are on this branch, receiving returns to the order, and
  every line of the order's **Receipts** has "Print N labels" (N = the
  quantity received): the product page with its print sheet open at that
  count (`printLabelsPath`, the `?print=1&qty=N` deep link the record pages
  already read). A purchase line is always a counted product (D62), so the
  label is the product's; above 500 the sheet prints 500 and says how many
  remain (D56). Nothing is printed until staff press Print, so a receipt
  never creates a print job by itself. The lost-response banner of the
  receive screen ("This delivery was recorded …") links to the order, where
  the shortcut is.
- Evidence and confidence: high; `src/app/(staff)/purchasing/(browse)/orders/[id]/page.tsx`,
  `src/lib/printing/links.ts` (`tests/unit/printing/job.test.ts` "links");
  journey 3's receiving step in `tests/e2e/purchasing.spec.ts` clicks
  "Print 18 labels" on the receipt and finds the sheet at "Print 18
  labels".
- Workaround or containment: none needed.
- Next action: none.
- Revisit trigger: receiving gains unique items (a unit per label, D57).
- Last checked: 2026-10-06.

## R-030 — A wrong delivery cannot be reversed, only adjusted

- Category: known limitation (D65; owner question 16).
- Status and owner: open; owner (whether a reverse-receipt is wanted),
  build agent for any change.
- Trigger: staff record a delivery with the wrong count, the wrong product
  line or the wrong actual cost.
- Impact: receipts and their lines are immutable
  (`purchase_receipt_immutable`). A wrong count is corrected with a
  reasoned Phase 4 stock adjustment, and the PO line raised or lowered if
  the supplier will send more; the order's received figures keep the wrong
  count. A wrong actual cost has already become the product's cost and the
  supplier's last cost (D5, D63) and stays so until a `view_costs` holder
  edits the product cost or a later delivery sets it; nothing restores the
  earlier cost.
- Evidence and confidence: high; `supabase/migrations/20261005000300_purchase_receiving.sql`
  (header and `private.purchase_receipts_immutable`);
  `tests/db/purchasing.test.ts` (receipts refuse UPDATE and DELETE).
- Workaround or containment: the Receive screen shows what is still to
  come and the "Differs" flag before the commit; every receipt names who
  recorded it and when; the product's `cost_changed` event says which
  delivery set the cost.
- Next action: the owner answers question 16; if yes, a reverse-receipt
  RPC writing linked ledger reversals and restoring the earlier last cost.
- Revisit trigger: the first wrong delivery in use, or the owner's answer.
- Last checked: 2026-10-05.

## R-031 — Two staff can record the same delivery twice

- Category: known limitation (D65).
- Status and owner: open; build agent.
- Trigger: two people receive the same paper delivery note on two
  devices, each with its own submission.
- Impact: the idempotency key makes one submission's retries safe, not two
  submissions of one delivery. The second is refused only when it exceeds
  what is still to come (`purchase_over_receipt`); otherwise it adds stock
  again. The guard is soft: the Receive screen lists recent receipts and
  makes staff tick "This is a different delivery" when the delivery-note
  reference matches one already recorded on that order (any case); there
  is no database uniqueness on the reference, because suppliers reuse it
  for split deliveries.
- Evidence and confidence: high; `src/components/domain/purchasing/receive-form.tsx`
  (`duplicateReference`), `tests/e2e/purchasing.spec.ts` (the duplicate
  warning), PLAN D65.
- Workaround or containment: over-receipt is refused, so a duplicate can
  only use up what was still to come; a stock adjustment with a reason
  corrects it.
- Next action: none planned; revisit if it happens.
- Revisit trigger: the first duplicate delivery in use.
- Last checked: 2026-10-05.

## R-032 — Purchase movements carry the recording time, not the delivery time

- Category: known limitation (D64).
- Status and owner: open; build agent (Phase 9 reporting).
- Trigger: a delivery is back-dated (up to 30 days) when it is received.
- Impact: Phase 4's ledger has no effective-date column and is
  append-only, so a `purchase_received` movement's `created_at` is when it
  was recorded; its reason names the delivery time in shop time ("PO-000002
  received 2 Oct 2026 11:30"), and the receipt holds `received_at`. Stock
  reports by movement date place the stock on the recording day. The seed
  shows it: its receipts are back-dated, their movements carry seed time.
- Evidence and confidence: high; `private.record_receipt_movement` and
  `receive_purchase` in `20261005000300_purchase_receiving.sql`;
  `tests/db/purchasing-seed.test.ts`.
- Workaround or containment: purchasing reports and the last-cost order
  use `purchase_receipts.received_at`; Phase 5's daily summary and Today
  count no `purchase_received` movement.
- Next action: Phase 9 decides whether stock reports need the delivery
  date (join the receipt) or an effective-date column on the ledger.
- Revisit trigger: Phase 9 stock or valuation reports.
- Last checked: 2026-10-05.

## R-033 — Unique items bought from a supplier have no purchase order

- Category: known limitation (D62; owner question 17).
- Status and owner: open; owner (whether it is wanted), build agent.
- Trigger: the shop buys a frame, a bike or another unique item from a
  supplier.
- Impact: a PO holds counted products only
  (`purchase_line_unique_product`). A unique item is registered in Stock
  with `create_unique_unit` and its cost, so no supplier, order, delivery
  note or last cost is recorded for it, and "on order" never counts it.
- Evidence and confidence: high; `set_purchase_order_line` in
  `20261005000300_purchase_receiving.sql`; `tests/db/purchasing.test.ts`
  ("submit needs a line; lines order shop-owned quantity products once
  each").
- Workaround or containment: the unit's internal notes can name the
  supplier and invoice.
- Next action: the owner answers question 17; if yes, a unique-unit
  purchase flow (a PO line that registers units on receipt).
- Revisit trigger: the owner's answer.
- Last checked: 2026-10-05.

## R-034 — A manage_purchasing exception shows unit costs on purchasing screens

- Category: unverified assumption (D60; the owner was informed on
  2026-10-06 and has not objected).
- Status and owner: open; owner.
- Trigger: an admin grants `manage_purchasing` to a mechanic as a
  single-permission exception (managers hold `view_costs` through their
  role since the staff roles, D91, so this is the exception case).
- Impact: that mechanic sees purchase costs on purchasing screens: PO line
  costs and totals, actual receipt costs, supplier last costs, the cost
  prefill (the product's cost for products a PO can hold) and PO history.
  Because by D5 a receipt's cost becomes the product's cost, they in
  effect learn the unit cost of every orderable product. They still see no
  yield, margin, Cult Commons or report figure and no Phase 3/4/5 cost
  surface: the product page's "Suppliers & orders" card shows supplier
  last costs to `view_costs` holders only (decided in `product_page`, whose
  answer leaves them out otherwise; since the integration review, before it the
  card used the purchasing rule and showed them to the exception holder
  too). Since the staff roles (D90–D94; in the database on
  `feat/staff-roles`, `private.role_implies`), a manager holds
  `view_costs` and `manage_purchasing` through the role and an exception
  the role implies cannot exist (D92), so this applies only to a mechanic
  holding `manage_purchasing` as an exception.
- Evidence and confidence: high; `private.can_view_purchase_costs()` in
  `20261005000100_suppliers.sql`; `tests/db/purchasing-access.test.ts`
  ("manage_purchasing alone runs purchasing and sees purchase costs, but no
  Phase 3/4/5 cost surface" and the prefill test); `tests/db/item-pages.test.ts`
  (supplier costs in `product_page` for each kind of staff, and none for a
  mechanic who holds only the purchasing exception) and `order-pages.test.ts`
  (the order's costs, totals and history); `tests/db/staff-roles.test.ts` (an exception the
  role implies is refused).
- Workaround or containment: grant the exception only to people trusted
  with unit costs, or make a buyer who needs costs a manager; Settings →
  Staff shows each person's role and extra access, and the role-change
  sheet says what a person keeps.
- Next action: none unless the owner objects. The staff roles (D90–D94,
  built on `feat/staff-roles`) resolved the earlier next action: a
  manager now sees costs through the role, and a mechanic's exception is
  the only case left; hiding costs from it would make that buyer order
  blind.
- Revisit trigger: the owner objects to the exception case, or asks for a
  buyer role.
- Last checked: 2026-10-06 (staff roles, integration review).

## R-035 — Logins created before email codes keep a known password until the pre-deploy reset

- Category: security concern (non-exploitable summary; D10, D11).
- Status and owner: mitigated by procedure; operator.
- Trigger: deploying the release that switches sign-in to codes on a
  project whose staff logins were created by the old password flow.
- Impact: the Admin has no password form, but Supabase Auth's password
  grant stays callable with the public anon key while the Email provider
  is on (codes need it). A login invited before the switch has the
  temporary password its inviter saw, so the inviter could still sign in
  as that person, which was D11's residual risk. The hosted production
  project went live with codes, and its one login (the owner's) was
  created on 2026-10-06 through Auth's admin API without a password, which
  stores the hash of a random secret; the local seed's logins likewise
  have no usable password.
- Evidence and confidence: high for the mechanism (`tests/db/stack.smoke.test.ts`
  shows the seeded logins have no usable password; RUNBOOK "Hosted
  Supabase projects" step 2 holds the reset). On 2026-10-12, read-only on
  the hosted project: one Auth user, one staff row, and its only session
  signed in by code (`otp`). The reset SQL has not run there: it would
  only end the owner's code session.
- Workaround or containment: RUNBOOK's REQUIRED step replaces every staff
  login's password with the hash of a random secret and ends their
  sessions, after SMTP works and before the code release is deployed.
- Next action: none on production while every login joins by a code
  invitation. Run the step on any hosted project that gains a login with a
  password someone saw (a staging copy, a login made in the dashboard with
  a password), and record the row count.
- Revisit trigger: a login created with a password on a hosted project.
- Last checked: 2026-10-12, hosted project (read-only SQL), RUNBOOK.

## R-036 — Auth's password grant and password change stay reachable

- Category: security concern (non-exploitable summary; D10).
- Status and owner: accepted for MVP; build agent.
- Trigger: anyone holding a staff session, or Auth's API called directly
  with the public anon key.
- Impact: Supabase Auth serves codes and passwords through one Email
  provider, so its password grant and its password change endpoint stay
  on even though the Admin offers neither. With "Secure password change"
  on (config.toml `secure_password_change`, the devstack's
  `GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION`, RUNBOOK's
  hosted step), setting a password needs an emailed nonce once a session is
  more than 24 hours old; a session younger than 24 hours can set one
  without it. Someone who set a password could later sign in without the
  mailbox. Deactivation still blocks them (D71: `requireStaff`, RLS and the
  RPC guards check `staff.active`).
- Evidence and confidence: high; `tests/db/stack.smoke.test.ts` ("setting
  a password needs reauthentication once a session is a day old").
- Why accepted: the Email provider cannot serve codes without also
  serving passwords; staff are trusted with their own login.
- Workaround or containment: keep "Secure password change" on; deactivate
  people who leave.
- Next action: revisit if Supabase allows codes without the password grant,
  or if the owner wants passwords disabled by an Auth hook.
- Revisit trigger: an Auth version bump. (The staff roles, D90–D94, did
  not change this: roles decide what a signed-in person may do, not how
  they sign in; checked 2026-10-06.)
- Last checked: 2026-10-06, `scripts/devstack/services.mjs`,
  `supabase/config.toml`.

## R-037 — Auth's OTP endpoint reveals whether an address has a login

- Category: security concern (non-exploitable summary; D70).
- Status and owner: accepted for MVP; build agent.
- Trigger: a direct call to Supabase Auth's code request with the public
  anon key.
- Impact: Auth answers an unknown email differently from one with a login,
  so a direct API caller can learn whether an address has a login. The
  Admin's screens never show it (an unknown email gets the same "Check your
  email" screen and no account is created), and staff addresses are not
  secret.
- Evidence and confidence: high; `src/lib/auth/sign-in-errors.ts`
  (`otp_disabled` treated as sent), `tests/unit/sign-in-errors.test.ts`,
  `tests/e2e/auth.spec.ts`.
- Why accepted: it is Auth's behaviour, outside the Admin's control.
- Workaround or containment: none needed for staff addresses.
- Next action: revisit before Phase 11 signs customers in, whose addresses
  may be private.
- Revisit trigger: Phase 11; an Auth version that changes the answer.
- Phase 11 (2026-10-06): the public site asks for codes with
  `shouldCreateUser: true` (D120), so once sign-ups are on, every address
  gets a code and a login and the answer reveals nothing on that path.
  The staff path and a direct API call with `shouldCreateUser: false`
  behave as above. Until the owner turns sign-ups on, the public site
  shows one message for every refused address.
- Last checked: 2026-10-06.

## R-038 — A visitor who knows a staff email can delay its sign-in

- Category: security concern (non-exploitable summary; D72).
- Status and owner: accepted for MVP; build agent.
- Trigger: repeated code requests or verifications for one staff email, or
  from many client addresses at once.
- Impact: the Admin's own per-email limits (D72) can be used up by someone
  who knows the address, keeping its owner waiting up to 5 minutes at a
  time; many client addresses together can still fill Auth's shared
  per-IP limit, which counts the Admin's server. The per-client limits
  rely on the host setting the client's address in `x-forwarded-for` and
  overwriting what the client sent (Vercel does; another host might not).
  Since 2026-11-22 a client past its own limit is refused before the
  per-email counter is touched (`checkSignInAttempt` counts the two
  buckets in two calls, as `link-throttle.ts` does), so one client alone
  can no longer use up someone's per-email allowance; many clients
  together still can.
- Evidence and confidence: high for the design (`src/lib/auth/sign-in-limits.ts`,
  `tests/unit/sign-in-limits.test.ts`, `tests/unit/sign-in-throttle.test.ts`,
  `tests/db/sign-in-throttle.test.ts`); never observed in use.
- Why accepted: MVP; the window is short and staff can ask an admin.
- Workaround or containment: Auth's hosted per-IP limits sized well above
  the Admin's (RUNBOOK); logs show `auth.request_code` warnings.
- Next action: revisit if it is ever observed, or before moving off
  Vercel.
- Revisit trigger: a report of locked-out staff; a hosting change.
- Last checked: 2026-11-22.

## R-039 — Hosted email delivery and Auth settings are unverified

- Category: unverified assumption / operational gap (D10, D70, D71).
- Status and owner: resolved for delivery 2026-10-15 SGT: the shop's
  domain is verified in Resend and Auth sends from it (owner's report),
  so codes reach addresses other than the owner's. Resolved for the
  Confirm signup template 2026-10-29 SGT: the owner pasted
  `supabase/templates/confirmation.html` and reported that sign-up works
  (below). The rest of the Auth settings are still to be checked against
  RUNBOOK; owner (the Resend domain, the Auth dashboard), build agent
  (procedure).
- Trigger: inviting the first staff member; opening customer sign-in on
  the public site; any change of mail provider or sender.
- Impact: without working email nobody can sign in. Production's Auth
  sends through Resend (custom SMTP, set 2026-10-12). The shop's sending
  domain is waiting for Resend's verification, so the sender is Resend's
  test address, which delivers only to the Resend account's own address:
  the owner receives codes, nobody else would, so staff invitations and
  customer sign-in wait for the domain. With the shop's address as sender
  before verification, Resend refused every mail (550, domain not
  verified) and Auth answered `/otp` with 500, which the Admin shows as
  "Sign-in is unavailable right now"
  ([OPERATIONS](OPERATIONS.md#diagnosis-and-alerts)). The code-only
  templates, OTP length and expiry, the per-address interval, Auth's
  per-IP limits, sign-ups off and "Secure password change" are described
  in RUNBOOK and were not checked against it on production. A project that
  verifies JWTs locally accepts an access token already issued for up to
  `jwt_expiry` after deactivation (the guards refuse it). The Docker CLI
  path (`BICII_MAIL_KIND=mailpit`, Mailpit) was written from Mailpit's
  API documentation and has never run (no Docker here). Every sign-in also
  needs `SUPABASE_SERVICE_ROLE_KEY` (the D72 counters run first), so a
  missing or wrong key in Vercel locks everyone out while Auth's own log
  looks healthy; the login actions log the cause (`limit: "admin"`,
  `cause`), and RUNBOOK's deploy and rotation steps end with a code
  sign-in from a fresh browser.
- Evidence and confidence: high. On 2026-10-29 SGT the owner reported
  that a new customer signing in on the public site got "a link to
  confirm instead of code", and the link opened the Admin's staff sign-in.
  `signInWithOtp` sends the **Confirm signup** template, not Magic Link,
  to a login it has just created, and production's Confirm signup was
  still Supabase's default with its link (RUNBOOK's customer-accounts
  steps named only Magic Link). The default link goes to Auth's Site URL,
  the Admin. A read-only count that day: four logins created that day,
  each confirmed by its link, none signed in and none linked to a
  customer; they now get the Magic Link code on their next sign-in.
  After the owner set the Confirm signup template the same day, two new
  logins were created and signed in with a code within a minute
  (read-only count of `auth.users`, no addresses read). On 2026-10-12
  the owner signed in to the
  production Admin with an emailed code (Auth records an `otp` session;
  `private.sign_in_attempts` gained rows, so the D72 counters ran with the
  production key); the earlier failure is in the hosted Auth log as
  `gomail: could not send email` on `/otp`. The session-revocation
  migration applied on production (its DELETE grant was present). The
  devstack path is covered by `tests/db/stack.smoke.test.ts` and
  `tests/e2e/auth.spec.ts` through the mail catcher.
- Workaround or containment: RUNBOOK says to test with the owner's own
  address after any SMTP change. The staff sign-in page points customers
  to the public site's sign-in, so anyone who still follows such a link
  can find their way.
- Next action: check the remaining Auth settings (OTP length and expiry,
  the per-address interval, rate limits) against RUNBOOK "Hosted Supabase
  projects" step 2; optionally set the Admin's `NEXT_PUBLIC_PUBLIC_SITE_URL`
  to the public site's own address, so the staff sign-in's customer link
  skips the old alias's redirect.
- Revisit trigger: the domain is verified; a change of provider or sender.
- Last checked: 2026-10-29 SGT, the owner's report of the link, then of
  sign-up working after the template change, and the read-only counts of
  logins; 2026-10-15, the owner's report that Auth sends
  through Resend from the verified domain; 2026-10-12, hosted Auth log and
  read-only SQL, the owner's sign-in.

## R-040 — Shopify webhook payloads hold customer personal data until purged by hand

- Category: data protection gap.
- Status and owner: open; owner (retention), build agent.
- Trigger: any Shopify order or refund webhook.
- Impact: `integration_events.payload` keeps each order's body as
  received, with the buyer's name, email, addresses and phone, for as long
  as the row exists. Only admins can read it (D86, RLS), but nothing
  removes it automatically: the owner-only
  `private.purge_integration_events(older_than)` (at least 30 days) must be
  run by hand, and failed or pending events are never purged (D88). This
  adds to [R-016](#r-016--no-retention-or-deletion-policy-for-customer-personal-data).
  The payload is also what recognises a dismissed refund delivered again
  under a new webhook id (D87: a dismissal is final, matched on the
  refund id in the stored payload): after its payload is purged, such a
  redelivery of a refund of a recorded sale would be recorded. Orders are
  matched on the stored order gid, which a purge keeps. Shopify retries
  keep their webhook id, so this needs a new id at least 30 days later.
- Evidence and confidence: high;
  `supabase/migrations/20261004003900_shopify_integration.sql` (no cron);
  `tests/db/shopify-webhooks.test.ts` "Webhook evidence is immutable".
- Workaround or containment: admin-only access; the purge function;
  rejected deliveries never store a body.
- Next action: the owner decides a retention period (owner question 4);
  OPERATIONS then schedules the purge.
- Revisit trigger: go-live of the online channel; a deletion request.
- Last checked: 2026-10-06.

## R-041 — An online order for more consigned stock than one consignment holds fails

- Category: deliberate limitation (D45).
- Status and owner: accepted; owner.
- Trigger: an online order line for a consignment-owned quantity product
  whose quantity is more than any single active consignment has at the
  online location, although several consignments together would cover it.
- Impact: a sale line draws from exactly one consignment item (D45/D54),
  so `private.sell_line` refuses the line and the whole order is not
  recorded; it waits as `shopify_insufficient_stock` or
  `shopify_sale_refused` for an admin, who records it by hand as two sales
  lines or refunds it in Shopify (D82).
- Evidence and confidence: high; `tests/db/shopify-webhooks.test.ts`
  "Consignment sale creates correct liability and yield" (the second order
  of two jerseys when one is left).
- Workaround or containment: keep consigned quantity stock online only
  from one consignment at a time, or sell it in store.
- Next action: none unless it happens; revisit with D45.
- Revisit trigger: the first such order.
- Last checked: 2026-10-06.

## R-042 — Earlier online sales keep no customer after a Shopify customer is linked

- Category: deliberate limitation (D86).
- Status and owner: accepted; build agent (Phase 9 reports, the sales
  list).
- Trigger: an admin links a BICII customer to a Shopify customer who
  already has online sales.
- Impact: a recorded sale is immutable except its status (Phase 6,
  `sales_enforce_rules`), so the link applies only to orders recorded after
  it; earlier online sales keep `customer_id` null and carry only
  `sales.shopify_customer_id`. Any list or report keyed on
  `sales.customer_id` misses them until the screens join through
  `customers.shopify_customer_id` (step 4).
- Evidence and confidence: high; `link_shopify_customer` returns
  `earlier_online_sales`; `tests/db/shopify-webhooks.test.ts` "Customer
  linking is explicit".
- Workaround or containment: the link's result says how many earlier sales
  exist.
- Step 4 (built): the sale page shows "<customer> (linked through
  Shopify)" for such a sale, and the event inspector shows the linked
  customer through the same id. Not yet: the Sales list still says
  "Walk-in" for them, and the customer page does not list their online
  sales. The customer link is proven by the database tests and the unit
  tests of its wording, not by an E2E test (linking a seeded customer
  would be permanent across runs).
- Next action: the Sales list and the customer page join through
  `customers.shopify_customer_id`; Phase 9 reports join the same way.
- Revisit trigger: Phase 9 customer reports; staff asking why an online
  sale shows Walk-in.
- Last checked: 2026-10-06 (Phase 10 step 4).

## R-043 — Phase 9 must widen the integration exceptions function

- Category: integration debt.
- Status and owner: resolved 2026-10-06, when reporting joined `main`:
  Phase 9 kept the nine-column function and its view fills the appended
  columns for the integration rows itself (`issue` = the kind, `title` =
  `entity_label`, `detail` = `subject_label`; `20261006001300_operational_exceptions`),
  which is what
  [R-058](#r-058--phase-9s-exceptions-migration-must-be-re-verified-when-phase-10-merges)
  verified on the merged database.
- Trigger: Phase 9 appends its columns (`issue, short_id, title, detail,
  amount, currency`) to `reporting.operational_exceptions`.
- Impact: Phase 10 built `private.integration_exceptions()` in Phase 5's
  nine-column shape and added it to the view with `union all`; a Phase 9
  replacement of the view that widens only the other branches fails to
  create, or drops the integration rows if the branch is forgotten.
- Evidence and confidence: high;
  `supabase/migrations/20261004004000_shopify_order_processing.sql`,
  DATA-MODEL §14; Phase 9 is not built on this branch.
- Workaround or containment: none needed until Phase 9.
- Next action: none; `tests/db/shopify-webhooks.test.ts` "Integration
  failures are operational exceptions" and
  `tests/db/operational-exceptions.test.ts` keep it covered.
- Revisit trigger: any later change to `private.integration_exceptions()`
  or the view.
- Last checked: 2026-10-06 (the merge of reporting into `main`).

## R-044 — An edited order with a discounted line records a lower price

- Category: shortcut (D80), unverified against Shopify.
- Status and owner: open; build agent (step 3, with a development store).
- Trigger: an order edited in Shopify after payment so that a discounted
  line's `current_quantity` is below its `quantity`.
- Impact: BICII records `price × current_quantity − Σ the line's discount
  allocations`. If Shopify keeps the allocations of the original quantity,
  the recorded line total is lower than what the remaining items were
  charged, understating sales, yield and Cult Commons for that order (a
  fully removed line is ignored and correct).
- Evidence and confidence: medium; the rule is in
  `process_shopify_order_paid`; no real edited-order payload has been
  inspected (R-011).
- Workaround or containment: order edits after payment are rare; the sale
  shows Shopify's order name, so staff can compare with Shopify.
- Next action: inspect an edited order on a development store; if
  allocations are not adjusted, prorate them by `current_quantity /
  quantity` in the one place the line total is computed.
- Revisit trigger: a development store is connected.
- Last checked: 2026-10-06.

## R-045 — The Buy-online link follows overall availability, not online stock

- Category: deliberate shortcut (D84).
- Status and owner: accepted for now; build agent (Phase 11 decides how it
  shows the link), owner.
- Trigger: a published, synced product whose stock is only at a location
  other than the online location (e.g. all units in the workshop store).
- Impact: `reporting.public_items.availability` counts stock and units at
  every location, and `buy_online_url` follows the row's availability, so
  the public page can show **Buy online** while Shopify, which only sees
  the online location (D83), shows the item sold out. The shopper reaches
  a sold-out Shopify page; no sale is recorded wrongly (an order BICII
  cannot fulfil waits for an admin, D82). Since the Phase 10 review the
  link never sells something other than the page shows: a unit row gets
  it only when it is the unit an online order takes (the oldest
  available, non-customer-owned, non-archived unit at the online
  location, D81), and a unique product's row only when its shown price
  equals the online price. What remains is only this sold-out case, on a
  product (quantity) row.
- Evidence and confidence: high; the view definition in
  `20261004004100_shopify_product_sync.sql` and
  `tests/db/shopify-sync.test.ts` "Buy online link" and "links only what
  Shopify sells".
- Workaround or containment: keep online stock at the online location;
  staff move stock with a transfer.
- Next action: Phase 11 or the owner decides whether the link should
  require stock at the online location (a column change only, in the one
  view).
- Revisit trigger: Phase 11 builds the public `/q` page, or the shop keeps
  sellable stock at a second location.
- Last checked: 2026-10-06, Phase 10 review fixes.

## R-046 — The product-sync queue is coarse

- Category: deliberate shortcut (D83, D84).
- Status and owner: accepted for now; build agent (step 3 measures it).
- Trigger: busy online periods, frequent stock changes, products that were
  pushed and then unpublished.
- Impact: `product_sync_state.orders_in_flight` is shop-wide: any orders/paid
  event of the last 10 minutes that is pending (or failed with its job
  queued or running) reports an order in flight for every product, so the
  worker may defer stock pushes of unrelated products by up to a few
  minutes. A product pushed once keeps being queued on every change after
  it is unpublished (`private.enqueue_product_sync` queues anything pushed
  before), so the worker runs syncs that end `unchanged`. Neither records
  anything wrong; both cost Shopify API calls and delay.
- Evidence and confidence: medium; the rules are in
  `20261004004100_shopify_product_sync.sql`; no volume has been measured
  (no store, R-011).
- Workaround or containment: one queued job per product and the desired
  hash keep repeats cheap; the worker skips the push when the hash is
  unchanged.
  Step 3 measured the cost rather than volume: a sync whose desired hash
  equals the last push makes **no** Shopify call (proven in
  `tests/unit/shopify-sync.test.ts` and `tests/db/shopify.stack.test.ts`),
  so the repeat syncs of an unpublished, drafted product cost one
  `product_sync_state` read and one `record_product_sync_result` each.
  Every online order, though, costs one extra 2-minute deferral of its
  product's next push: the order lowers Shopify's count before BICII
  records it, so the push's compare quantity (the last pushed quantity) is
  stale once, and the worker waits before overwriting (D83, step 3's
  `runProductSync` step 7). The wait is taken once even when a newer
  change is queued during the run: the successor inherits the deferral's
  code and overwrites (audit A-19, `20261122000600_audit_integration_queue`;
  test in `tests/db/shopify-sync.test.ts`).
  A-04 (2026-11-22): an order that needs attention (for example a mixed
  order with an unlinked line) is not in flight, so the overwrite after
  the deferral used to put its units back on sale in Shopify.
  `product_sync_state.unrecorded_online_quantity` now holds back the
  variant's units on pending or failed orders/paid events, at any age,
  until the order is recorded or dismissed, and recording or dismissing it queues the product's sync again (D262; tests/db/shopify-sync.test.ts,
  tests/unit/shopify-desired-state.test.ts). Residual: a unit sold by hand
  while its order still needs attention is held back twice until the
  order is dismissed (the RUNBOOK says to dismiss it right after).
  Two gaps in what counts as unchanged, found on 2026-12-24 by running the
  sync from before and after the short push of a stock change (D87) over
  the same random events; both versions have them. (1) An online sale and an equal
  arrival before the product's next sync, or during its 2-minute wait,
  bring the quantity back to the one pushed last: the sync ends
  `unchanged` and Shopify shows too few until the next stock change or
  Sync now. (2) A product group's push that Shopify took but BICII could
  not record, undone in BICII before the retry, is not sent again: Shopify
  keeps the undone text until the group changes again, and an undone price
  until that member's next stock change or Sync now (which sends a member's
  price and quantity, not its group).
- Next action: compare Shopify's own count before ending `unchanged` after
  an online sale, and forget a group's hash before its push; otherwise
  kept as built in step 3 (no database change); revisit the
  in-flight scope (only orders naming the product's variant) and the
  per-order deferral (compare with Shopify's count less the order just
  recorded) after measuring on a development store.
- Revisit trigger: Shopify API throttling or visible delay in a development
  store.
- Last checked: 2026-10-06, Phase 10 step 3.

## R-047 — The live Shopify adapter is unverified against a real store

- Category: validation gap (D83, D84).
- Status and owner: open; build agent, owner (a development store).
- Trigger: the first connection to a real store; a Shopify API version
  upgrade.
- Impact: `src/lib/integrations/shopify/graphql-admin.ts` was written from
  Shopify's documentation without a store to run it against. Assumptions
  that could be wrong: the `productSet` input shape (`productOptions`,
  `variants[].optionValues`, the SKU on `inventoryItem.sku`, media through
  `files`); `inventorySetQuantities`' compare field `changeFromQuantity`
  (older versions: `compareQuantity` plus `ignoreCompareQuantity`), its
  stale-compare error codes (`CHANGE_FROM_QUANTITY_STALE`,
  `COMPARE_QUANTITY_STALE`) and the `@idempotent(key:)` directive; whether
  a product created by productSet is stocked at the online location before
  the first inventory write; whether productSet without a variant price
  keeps the price; the `locations` query's `isActive`. A wrong field name
  fails every push as `shopify_bad_response` (retried, then needs
  attention after 8 attempts); a wrong stale code would make a moved count
  a non-retriable `shopify_user_error` instead of the 2-minute deferral.
  No money or stock is recorded wrongly: the ledger never depends on a
  push. A further hazard is configuration: a Preview deployment runs on
  the staging database, whose short IDs and so Shopify handles
  (`bicii-<short id>`) repeat production's, and a product with no sync
  row is upserted by handle; with the live store's token, a preview's
  Publish online or Sync now would overwrite a live product with staging
  data. The RUNBOOK gives Preview no live-store values, and the client
  keeps the live adapter off when `VERCEL_ENV=preview` unless
  `SHOPIFY_ALLOW_PREVIEW=true` (set only for a development store;
  `tests/unit/shopify-fake-admin.test.ts` "which Shopify a deployment
  talks to").
- Evidence and confidence: medium; `tests/unit/shopify-graphql-admin.test.ts`
  proves what BICII sends and how it maps answers, against a mocked fetch
  only. The idempotency key is BICII's own: a UUID-shaped SHA-256 of the
  inventory item, desired hash, job id and phase (deviation from the
  brief's `${productId}:${hash}`, so Sync now and a retry after a moved
  count are not swallowed by Shopify's idempotency replay).
- Workaround or containment: the fake adapter for every test and E2E;
  Shopify is off until the variables are set.
- Update (2026-11-12): the owner's Dev Dashboard app has a client ID and
  secret, not a fixed token. The first live product sync was refused
  (`shopify_auth_failed`) because the token variable held them. The Admin
  now exchanges the ID and secret for a 24-hour token (ADR-020 amendment);
  that exchange is unit-tested only until the live sync succeeds.
- Update (2026-11-13): the exchange against
  `bicii-singapore-96e6wu6e.myshopify.com` returned HTTP 400
  `{"error":"app_not_installed","error_description":"The application is
  not installed on this shop."}`. The request is right; the Dev Dashboard
  app must be installed on the store (and belong to the store's
  organization) before the grant works. The Admin used to drop Shopify's
  reason; it now logs `error: error_description` with the HTTP status and
  shows staff an "app is not installed" message for that case
  (`tests/unit/shopify-access-token.test.ts`).
  After the owner installed the app the same day, the exchange returned
  HTTP 200 with a token (`expires_in: 86399`; scopes include
  `write_products`, `write_inventory`, `write_locations`), and that token
  answered read-only Admin GraphQL on `2026-10`: the shop, 9 products, and
  the Admin's `locations` query with one location, `isActive: true`. This
  is the live store, not a development store; no product or inventory
  write has been tried, so `productSet` and `inventorySetQuantities`
  remain unverified.
  The owner then pressed Retry: the sync succeeded (`synced`, price 35,
  quantity 8, `shopify_location_id` filled; Shopify read back ACTIVE,
  35.00, 8 available), which verifies `productSet`'s input shape, the SKU
  on `inventoryItem.sku` and `inventorySetQuantities` for a first push.
  It also showed that productSet does not publish to a sales channel: the
  product was not on the storefront. The sync now publishes to the Online
  Store (ADR-020 amendment 2026-11-13), which needs the
  `write_publications` scope. Still unverified: media through `files`,
  the stale-compare codes, `publishablePublish` on the live store.
  Later on 2026-11-13: the app's version `bicii-admin-2` added
  `read_publications` and `write_publications`, approved on the store.
  `publishablePublish` to the "Online Store" publication then worked on
  the live store (`publishedOnPublication: true`, no userErrors), and the
  product shows on `shop.bicii.sg/products/bicii-p-000004` at 35.00 SGD.
  The first Sync now after the deploy still ran the previous build: the
  staff page was loaded before the deploy, and Vercel keeps an open page's
  server actions on the build that served it, so that push did not
  publish. The publish was made directly with the same call. After a
  deploy that changes sync behaviour, reload the Admin before Sync now
  (RUNBOOK). Still unverified: media through `files`, the stale-compare
  codes.
- Next action: work through
  [RUNBOOK "Verify before go-live"](RUNBOOK.md#shopify-verify-before-go-live)
  on a development store and correct the documents and the tests together.
- Revisit trigger: a development store exists; `SHOPIFY_API_VERSION`
  changes; Preview deployments get Shopify variables.
- Last checked: 2026-10-06, Phase 10 review fixes.

## R-048 — The rejected-delivery limit is per server instance

- Category: deliberate shortcut (D88).
- Status and owner: accepted for now; build agent.
- Trigger: a burst of unsigned or wrongly signed POSTs to
  `/api/shopify/webhooks`.
- Impact: the limit of 30 stored rejected deliveries a minute is an
  in-memory sliding window in each server process
  (`SlidingWindowLimiter` in `webhooks.ts`). On Vercel every function
  instance has its own window and a cold start resets it, so a burst
  spread over many instances can store more than 30 a minute (each bad
  body is still one row with a delivery count, D88, and never a payload).
  Above the limit deliveries are only logged
  (`shopify_rejected_rate_limited`), so a real misconfiguration during a
  burst leaves fewer rows to inspect.
- Evidence and confidence: high; `tests/unit/shopify-webhook-handler.test.ts`
  "the 31st rejected delivery".
- Workaround or containment: the platform's own firewall or rate limiting
  in front of the route; the owner purges rejected rows by hand
  (`private.purge_integration_events`).
- Next action: if hosted logs show rejected bursts, move the limit into
  the database (a count of rejected rows in the last minute in
  `record_shopify_webhook`) or the platform firewall.
- Revisit trigger: hosted deployment; any rejected-delivery burst in the
  logs.
- Last checked: 2026-10-06, Phase 10 step 3.

## R-049 — Queued integration jobs wait for a trigger

- Category: operational dependency (D87).
- Status and owner: open; owner (the Vercel plan), build agent.
- Trigger: a Vercel Hobby plan; a missed cron run; a failed result write.
- Impact: nothing runs jobs on its own except the cron
  (`/api/cron/work`, every minute in `vercel.json` since 2026-12-24, every
  5 minutes before) and the work after each webhook (its own event, then up
  to 5 due jobs). So a sale at the counter leaves the online shop within
  about a minute, or two when a run is missed (Vercel does not promise
  every run), and a customer can still buy the last one online in that
  time (D82 then needs a person). Vercel's
  Hobby plan allows only crons that run at most once a day and **fails
  the deployment** of a more frequent one, so with `vercel.json` as
  committed the Admin cannot deploy on Hobby at all; the Hobby fallback is
  a daily schedule in `vercel.json` plus an external scheduler. Without
  that scheduler a retry backing off a minute, a deferred stock push
  (D83) or a refund waiting for its order can wait until the next
  webhook, staff action or the daily run. A runner claims a job only
  while that job's worst case (seven Shopify calls at the 10 s timeout plus
  5 s) still ends 5 s before the function's `maxDuration` (300 s), so a
  slow Shopify no longer runs a claimed job past the limit
  (`tests/unit/shopify-cron-route.test.ts` "the runner's time budget").
  A runner that dies also keeps the cron off the rest of the queue for 80
  seconds (`background_work_due`), and a webhook's or a staff action's job
  that is running when the cron asks makes the queue wait one minute more.
  If the platform stops the function anyway, or a runner cannot store a
  result (the database unreachable), the job stays `running` and is
  reclaimed only after 10 minutes, and only while it has attempts left:
  a job that stalls on every run ends as `needs_attention`
  (`integration_job_stalled`, its event failed) instead of looping
  (audit A-17, `20261122000600_audit_integration_queue`; test in
  `tests/db/shopify-webhooks.test.ts`).
- Evidence and confidence: high for the Hobby limit: Vercel's page
  "Cron jobs: usage and pricing" (last updated 2026-07-15) says
  expressions that run more than once a day fail during deployment on
  Hobby. The Admin's project has been deployed with a 5-minute cron since
  2026-10-06 ([OPERATIONS](OPERATIONS.md)), so its plan allows more than
  one run a day.
- Workaround or containment: a Pro plan, or on Hobby a daily schedule plus
  an external scheduler calling the cron route with the bearer every
  minute ([RUNBOOK](RUNBOOK.md#shopify-the-cron-and-the-queue)); staff
  Retry and Sync now run their job immediately.
- Next action: after the first deployment with the one cron, see in
  Vercel's log that `/api/cron/work` runs every minute and answers 200, and
  that a sale at the counter lowers the online quantity within about two
  minutes.
- Revisit trigger: the Vercel plan changes; a run reaches its 300 seconds.
- Last checked: 2026-12-24 (the one-minute cron and the 300-second runs,
  with a fake clock and a scratch database; not on Vercel).

## R-050 — Managers record refunds with no second approval

- Category: accepted compromise (D94, amending D49).
- Status and owner: accepted for MVP; owner.
- Trigger: a manager records a retail refund.
- Impact: money goes out on one person's decision. Before the roles only
  an admin could; now every manager can, up to the sale total minus
  earlier refunds, with a mandatory reason. No second person approves it
  and no daily limit applies. A refund is financial only (D7) and is
  replay-safe by its id.
- Evidence and confidence: high; `private.can_record_refunds()` and
  `public.record_sale_refund` in
  `20261006000200_staff_role_permissions.sql` (the body otherwise
  identical to `20261004003500_sales.sql`); `tests/db/sales.test.ts`
  ("only admins and managers refund (D94 amends D49) …");
  `tests/unit/session-guard.test.ts` (the `roles` requirement);
  `tests/e2e/roles.spec.ts` (a manager records a $6.00 refund).
- Why accepted: the owner decided on 2026-10-06 that managers may refund;
  the cap, the reason and the refund list on the sale page leave a trail.
- Workaround or containment: the sale page lists every refund with who
  recorded it and why; make someone a manager only if they may refund.
- Next action: revisit if the owner wants an approval step or a limit per
  refund or per day; Phase 9's refund reporting (owner question 12) will
  show refunds by person.
- Revisit trigger: a disputed refund; Phase 9 reporting.
- Last checked: 2026-10-06 (staff roles, integration review).

## R-051 — A role change reaches open pages only on their next request

- Category: accepted compromise (D90–D93).
- Status and owner: accepted for MVP; build agent.
- Trigger: an admin demotes someone, or removes their extra access, while
  that person has the Admin open.
- Impact: pages already on their screen keep showing what was rendered
  before the change (for example costs on a job page, or a Record refund
  button) until they navigate or refresh. Nothing they do afterwards goes
  through on the old role: every page request, Server Action, RLS policy
  and RPC reads the person's role and exceptions again
  (`my_staff_profile`, `private.has_permission`, `can_record_refunds`).
- Evidence and confidence: high for the mechanism; `getStaff()` in
  `src/lib/auth/session.ts` is memoised per request only;
  `tests/unit/session-guard.test.ts`; `tests/db/staff-roles.test.ts` (the
  role × permission matrix through `has_permission` and
  `my_staff_profile` takes effect in the same transaction as the change);
  `public/sw.js` caches no pages. Not observed in use.
- Why accepted: the same window as deactivation's open pages (D71); the
  data already on the screen was allowed when it was loaded.
- Workaround or containment: ask the person to close the Admin, or
  deactivate them when access must end at once (D71 ends their sessions).
- Next action: none planned.
- Revisit trigger: the owner wants a demotion to clear open screens at
  once.
- Last checked: 2026-10-06 (staff roles, integration review).

## R-052 — History written before the rename says "staff", not "mechanic"

- Category: compromise (D90).
- Status and owner: accepted; build agent.
- Trigger: anyone reading `staff_events` payloads written before
  `20261006000100_staff_role_values.sql` other than through the Admin, for
  example a SQL export or a future report.
- Impact: `created` and `role_changed` events keep the role text of the
  time, `"staff"`, because `staff_events` is append-only. The Admin labels
  it Mechanic (`roleLabel` in `src/lib/auth/permissions.ts`,
  `describeStaffEvent` in `src/lib/staff-events.ts`); a raw reader sees
  both spellings for the same role. Nothing is hosted (R-001), so only
  developer databases migrated step by step from before
  `20261006000100_staff_role_values.sql` have such rows; `db:reset` and
  the seed write "mechanic" (a fresh `bicii_dev_wt` had 0 such events).
- Evidence and confidence: high; `tests/unit/auth-helpers.test.ts`
  (the test that reads the legacy history value `"staff"` as Mechanic),
  `tests/unit/staff-roles-screens.test.ts`.
- Why accepted: rewriting append-only history would break its own rule;
  the rename itself is recorded in ADR-021.
- Workaround or containment: read history through `staff_history()` and
  the Admin, or map `"staff"` to mechanic in any export.
- Next action: Phase 9 maps the value if it reports on `staff_events`.
- Revisit trigger: a report or export of staff history.
- Last checked: 2026-10-06 (staff roles, integration review).

## R-053 — The staff roles build defaults D92 and D93 are unconfirmed

- Category: unverified assumption (D92, D93).
- Status and owner: open; owner.
- Trigger: the owner reads the roles differently from the build.
- Impact: four behaviours were chosen by the build within the owner's
  decision: (1) an exception the role already includes cannot exist, and
  a role change removes the exceptions the new role includes (D92); (2) a
  later demotion does not bring them back, so demoting a manager who was
  once a mechanic with `manage_purchasing` leaves them with no extra
  access; (3) a `manage_staff` holder who is not an admin acts on
  mechanics only, also for renaming, deactivating and reactivating (D93);
  (4) such a holder can still rename themselves, as before the roles. If
  the owner wanted otherwise, people would have more or less access than
  expected after a role change.
- Evidence and confidence: high for what is built;
  `20261006000200_staff_role_permissions.sql` (triggers
  `staff_permissions_refuse_implied`, `staff_role_drop_implied_exceptions`),
  `20261006000300_staff_role_administration.sql`;
  `tests/db/staff-roles.test.ts` ("promoting a mechanic to manager drops
  the exceptions the role implies, with history; … demoting brings
  nothing back", "a mechanic with manage_staff acts on mechanics within
  the ceiling, …" including the self-rename); the role-change sheet says
  so beforehand (`roleChangeSummary` in `src/lib/auth/role-change.ts`).
- Workaround or containment: the change-role sheet lists what is removed
  and that changing back does not restore it; History records every
  removal with the role change's reason.
- Next action: the owner answers
  [PRODUCT owner question 20](PRODUCT.md#open-assumptions-and-owner-questions).
- Revisit trigger: the owner's answer.
- Last checked: 2026-10-06 (staff roles, integration review).

## R-054 — The change-role sheet checks the role it showed, not the extra access

- Category: accepted compromise (D92, D93).
- Status and owner: accepted for MVP; build agent.
- Trigger: two admins work on the same person at once: one opens the
  change-role sheet, the other changes that person's extra access before
  the first confirms.
- Impact: the sheet's "What changes" lines were worked out from the extra
  access shown when the page loaded. The role itself is checked: the
  Admin sends the role the sheet showed (`update_staff` `expected_role`),
  and a role changed meanwhile is refused with "Someone changed their role
  in the meantime. Reload and try again." (`staff_role_changed`). An
  exception granted meanwhile is not checked, so the sheet may not list
  it among what the new role removes; the role change still removes it
  (D92) and History records that removal with the role change's reason.
- Evidence and confidence: high; `update_staff` in
  `20261006000300_staff_role_administration.sql`;
  `tests/db/staff-roles.test.ts` ("a role change confirmed against a role
  that changed meanwhile is refused …"); `ChangeRoleSheet` in
  `src/app/(staff)/settings/staff/[staffId]/staff-controls.tsx`. Not
  observed in use.
- Why accepted: it needs two admins acting on one person within seconds;
  nothing is lost silently (History has every removal), and removed extra
  access can be granted again.
- Workaround or containment: History on the person's page.
- Next action: none planned.
- Revisit trigger: the shop has several admins who administer staff at
  the same time, or a removal is reported as unexpected.
- Last checked: 2026-10-06 (staff roles, review fixes).

## R-055 — Past report periods change after a reopen, a back-dated sale or a back-dated receipt

- Category: deliberate design (D101 REPORT-RESTATEMENT).
- Status and owner: accepted (build default, owner to confirm, owner
  question 26); owner.
- Trigger: a completed job is reopened (D15) and completed again on a
  later day; a sale is recorded with an earlier `recognized_at` (D55); a
  purchase receipt is back-dated (D64, up to 30 days); a settlement is
  reversed (D47); since Phase 14 step 3, a counter payment is back-dated
  (D161h, up to 30 days) or voided as recorded in error (D161d, D154b).
- Impact: a period report run twice can give different figures for the
  same past days: the reopened job leaves its old completion day, the
  back-dated sale or receipt joins its past day, a reversed settlement
  leaves `settlements_paid_total`. The Customer payments figures
  (`report_payment_summary`, `report_payment_items`, D154) restate the
  same way: a back-dated counter payment joins its received day and a
  counter payment voided as recorded in error leaves it, like a reversed
  settlement; a counter payment given back stays on its day and the money
  handed back is its own movement on the void's day, as refunds sit beside
  gross (D102). The sales figures never change for a payment (the D154
  test). There is no period close and no stored
  total (SPEC §19.2, §30), so nothing records what a report said before.
- Evidence and confidence: high; the report RPCs read source records only
  (`20261006001000_report_periods.sql`); `tests/db/period-reports.test.ts`
  ("Voids restate the period (D101, D15, D32)") moves job B from Fri 7
  March to 11 March after a reopen and a void; `tests/db/payment-reports.test.ts`
  (pass on 2026-10-17, Phase 14 step 3 PR A) restates a counter payment's
  receipt day after a recorded-in-error void and keeps it, with a
  negative movement on the void's day, after a given-back void.
- Workaround or containment: an exported CSV (built in Phase 9 step 2) is
  a snapshot taken at export time; job and sale histories show every
  reopen, void and date; back-dated receipts are limited to 30 days (D64).
  The export's file name names the period and basis, not the time it was
  taken (`bicii-<kind>-<basis>-<from>_<to>.csv`); the download's own time
  is the only record of when.
  Phase 14 step 3's screens (PR B, merged in PR #36 and in production
  since 2026-10-18 SGT) show Customer payments by the day the money moved,
  whatever the basis, with "Recorded at the counter: only what an admin
  recorded in BICII; not the till's takings."; `/reports/payments` and
  the `payments` CSV show each counter row's received day and, beside it,
  when and by whom it was recorded, so a back-dated record is visible.
  The payments CSV is named by its period without a basis
  (`bicii-payments-<from>_<to>.csv`). Each "Held on jobs now" list's
  total is added up on screen from the rows Postgres returns (exact
  decimals, display only, never stored or exported), because
  `report_payments_held` returns no totals; a later migration could
  return them.
- Next action: the owner confirms D101 or asks for a period close (a new
  decision); if exports are kept as records, add the export time to the
  file (a header row or the name).
- Revisit trigger: an accountant or the owner needs closed periods, or a
  report is disputed after a restatement.
- Last checked: 2026-10-18 SGT (Phase 14 step 3 PR B: the Customer payments screens, merged in PR #36 and in production since 2026-10-18 SGT, where no counter payment exists yet; PR A: the payment reports' restatement; Phase 9 step 4 earlier).

## R-056 — Stock value uses each product's last cost, not the cost of the units on hand

- Category: deliberate simplification (D105, D5, D63).
- Status and owner: accepted (build default, owner to confirm, owner
  question 26); owner.
- Trigger: a quantity product's cost changes between deliveries (a receipt
  sets `products.default_direct_cost` to the latest cost, D63).
- Impact: `report_stock_value` values every unit of a quantity product on
  hand at its last cost, so after a price change the value differs from
  what was actually paid for the stock still on the shelf (higher after a
  rise, lower after a fall). Products with a NULL cost are counted in
  `uncosted_items` and not valued, so the value is understated until a
  cost is set; consigned and customer-owned stock is never valued.
  Locations below zero count as 0.
- Evidence and confidence: high; `20261006001100_report_stock_value.sql`;
  `tests/db/period-reports.test.ts` ("report_stock_value: last cost x
  positive on-hand ..."). The ledger has no cost layers, so FIFO or average
  cost is not derivable without a new design.
- Workaround or containment: the stock value is labelled "at last cost"
  on `/reports` ("Stock at cost now", step 2); unique units use their own cost; purchase receipts keep the
  actual cost of each delivery (`purchase_receipt_lines.unit_cost_actual`).
- Next action: the owner confirms D105 or asks for average or FIFO cost (a
  new decision and a ledger change).
- Revisit trigger: stock value is used for accounts or insurance, or costs
  move a lot between deliveries.
- Last checked: 2026-10-06 (Phase 9 step 4: the screens and exports built as described).

## R-057 — CSV exports stop at 50,000 rows and refuse when figures change mid-export

- Category: known limitation.
- Status and owner: accepted; build agent.
- Trigger: an export of more than 50,000 breakdown groups or lines (a long
  range on the job dimension, or every line of a busy year); or a job,
  sale or refund changes the period's lines while an export is paging.
- Impact: the export answers 413 "Too many rows to export. Choose a
  shorter range." instead of a file; or, when the groups' or lines' count
  disagrees with `report_period_summary` (or the group's `line_count`)
  twice in a row, 409 "Figures changed while exporting. Try again." Each
  page is its own PostgREST request and transaction, so the check is on
  integer line counts only: a change that keeps the count (an edited
  price on a line already counted) is not detected, and the file can mix
  rows read before and after it.
- Evidence and confidence: high for the behaviour
  (`src/lib/domain/period-reports.ts` `getAllBreakdownForExport`,
  `getAllLineItemsForExport`, `EXPORT_MAX_ROWS`; pages of 500 groups and
  1,000 lines, PostgREST's max-rows; `tests/db/period-report-exports.stack.test.ts`
  walks the keyset and checks the counts on the seed); medium for the
  limit being enough (the bench year has 61,029 lines,
  [DATA-MODEL §14](DATA-MODEL.md#14-reporting-views-schema-reporting), so a
  full year of lines exceeds it at that volume; a month does not).
- Phase 9 step 4's snapshot exports have their own limits, also refused
  rather than written short: `exceptions` lists at most 200 rows
  (`public.operational_exceptions` clamps to 200) and answers 413 when
  the list's own `total_count` says there are more; `stock` and `units` stop
  at the reconciliation RPCs' 1,000-row clamp and answer 413 at 1,000 rows
  (one row short of certain: exactly 1,000 is also refused). The screens
  show the same caps: "Showing the N most urgent of M" on Exceptions and
  "Showing the first 1,000. Choose a product to see the rest." on
  Reconciliation (the bench's 3,008 units reach it on Everything).
  `payments_held` reads `report_payments_held` in pages of 1,000 and
  answers 413 above 50,000 jobs.
- Workaround or containment: export a shorter range, or the breakdown
  instead of the lines; retry after a 409. For the snapshots, fix the most
  urgent exceptions first, or export Problems only or one product. The
  period-report screens are not limited.
- Next action: none until a real export hits the limit; then a streamed
  export from one database snapshot (one RPC returning the CSV, or a
  server-side cursor in a single transaction).
- Revisit trigger: a 413 or a repeated 409 reported by staff, or the shop
  needs year-long line exports.
- Last checked: 2026-10-06 (Phase 9 step 4).

## R-058 — Phase 9's exceptions migration must be re-verified when Phase 10 merges

- Category: integration risk (merge order).
- Status and owner: resolved 2026-10-06 by the go-live session, when
  reporting joined `main` after Shopify (both in one tree for the first
  time). See the last paragraph of Evidence.
- Trigger: `feat/p10-shopify` and `feat/p9-reporting` are merged into one
  branch, in either order.
- Impact: Phase 10's `20261004004000_shopify_order_processing.sql` sorts
  BEFORE Phase 9's `20261006001300_operational_exceptions.sql`. It creates
  `private.integration_exceptions()` (nine columns, admins only, D86) and
  replaces `reporting.operational_exceptions` with its nine-column
  `integration_failed` branch. Phase 9 must keep Phase 10's body and
  replace the view with fifteen columns. If the placeholder overwrote
  Phase 10's body, admins would never see a failed Shopify job; if the
  signatures differed, whichever migration ran second would fail.
- Evidence and confidence: high for this branch; medium-high for the
  merged one (simulated, not yet the real merge). On 2026-10-06 a scratch
  database built from this branch's migrations plus Phase 10's four files
  (`20261004003800`–`…4100`, read with `git show feat/p10-shopify:…`, so
  in merged filename order) and this branch's seed applied every
  migration; Phase 10's body of `private.integration_exceptions()` was
  kept (it reads `needs_attention`), the view had 15 columns, and a
  `needs_attention` product_sync job was listed for the admin as
  `integration_failed` (entity `integration_job`, issue
  `integration_failed`, title the P- ID, detail the error) and counted in
  their `exceptions_now` (4), while mechanic2 saw none (3); the scratch
  database was dropped. `20261006001300` creates the placeholder inside a
  `DO` block guarded by `to_regprocedure('private.integration_exceptions()')
  is null`, with exactly Phase 10's signature (read with `git show
  feat/p10-shopify:supabase/migrations/20261004004000_shopify_order_processing.sql`),
  and its view maps the appended columns itself;
  `tests/db/operational-exceptions.test.ts` checks the signature from the
  catalogue. Phase 10's other migrations (`…3900`, `…4100`) do not touch
  the view, `public.operational_exceptions` or `today_dashboard`. On the
  merged branch Phase 10's `src/lib/reports.ts` already labels
  integration_failed "Shopify needs attention"; its `integration_job`
  link must survive step 4's exceptions screen. Step 4 (2026-10-06) made
  that merge line-identical: `EXCEPTION_LABELS` has the same
  `integration_failed: "Shopify needs attention",` line after
  `currency_mismatch`, `exceptionCopy` the same `integration_failed` case
  ("Fix it in the Shopify queue") after `currency_mismatch`'s, the step's
  own cases sit before them, `exceptionHref` adds `consignment_item` and
  `sale` above `work_order_line` and leaves `integration_job` unlinked
  for Phase 10's case below it, and `tests/unit/reports.test.ts`' unknown
  kind became `purchase_overdue` exactly as on Phase 10 (the step's tests
  are in new files). The exceptions screen's "Shopify needs attention"
  section shows whatever rows the database returns, with no fake row.
  The real merge (2026-10-06, the go-live session): `npm run db:reset`
  applied all 56 migrations (`56|20261006103000`) with the seed;
  `tests/db/operational-exceptions.test.ts`, `reporting.test.ts`,
  `reporting-seed.test.ts`, `shopify-webhooks.test.ts`, `meta.test.ts`
  and `public-site.test.ts` passed together except one assertion written
  for the branch without Phase 10 ("no rows here"). That test now proves
  the merged behaviour: the function keeps Phase 10's nine-column
  signature and no API grant, the admin sees each seeded
  `needs_attention` job once as `integration_failed` (`issue`,
  `title` = `entity_label`, `detail` = `subject_label`, no amount), and
  mechanic2 sees none. `tests/unit/exception-kinds.test.ts` now expects
  `exceptionHref` to open `/shopify/queue?job=<id>` for an
  `integration_job`, Phase 10's link.
- Workaround or containment: none needed.
- Next action: none.
- Revisit trigger: any later change to `private.integration_exceptions()`
  or `reporting.operational_exceptions` (Shopify's unreviewed refund-roles
  follow-up on `wip/feat/p10-shopify` replaces the function: re-run these
  tests on it).
- Last checked: 2026-10-06 (the merge of reporting into `main`).

## R-059 — Today and the exception counts are slow at a busy year's volume

- Category: performance (measured).
- Status and owner: reduced 2026-12-24 (`20261224000100_day_figures`,
  `20261224001300_today_lists`, [ADR-031](decisions/ADR-031-one-read-per-screen.md));
  open for the exception counts only; build agent.
- What changed: the figures of a day are worked out for the days asked for,
  not for every day since the first activity. On the same volume, old and
  new side by side on one loaded laptop: one day 28.9 s to 0.08 s, a week
  80.3 s to 0.19 s, `today_dashboard(null)` 38.2 s to 1.2–2.1 s. What is
  left of `today_dashboard` is mostly the exceptions count, which Today no
  longer asks it for: `operational_exceptions` says how many there are.
- Trigger: a year of busy-shop data: the bench in
  `scripts/bench/report-volume.sql` (15,021 jobs, 51,025 work-order lines,
  10,004 sale lines, about 110,000 movements, 3,006 unique units, 1,503
  overdue or uncollected jobs).
- Impact: `today_dashboard(null)` took 8,837 ms against a 150 ms target.
  Almost all of it is Phase 5's `public.daily_summary(d, d)` for one day
  (6,400–8,400 ms measured alone, with and without JIT): it joins the day
  to `reporting.daily_summary`, which computes every day since the
  earliest activity before the day is picked. Phase 9 did not change it
  (the brief keeps `today_dashboard`'s body except the exceptions count).
  The exceptions count itself (`report_exception_counts()`, and the same
  query inside Today) took 257 ms against 150 ms; the list
  (`operational_exceptions(200)`) 390 ms, inside its 500 ms target. The
  seeded shop is far below this volume, and Today loads instantly there.
- Evidence and confidence: high for the measurements (DATA-MODEL §14
  "Reconciliation and exception timings", 2026-10-06, a throwaway clone
  of `bicii_dev_wt`, numbers noisy within about ±20% on the shared
  4-CPU machine); medium for how soon a real shop reaches this volume.
  Before two query fixes the counts took 585 ms and the list 973 ms: the
  currency_mismatch branches now read the shop currency once per query,
  and the reconciliation and exception RPCs run with `jit = off` (JIT
  compilation alone cost 100–250 ms per call).
- Step 4 re-ran the bench on 2026-10-06: Today 9,512 ms, the counts
  259 ms, the list 402 ms, reconciliation 48–90 ms (unchanged within the
  machine's noise). Step 4 adds two callers of the counts: the
  Exceptions page (beside the list, in parallel) and the count Badge on
  the `/reports` Exceptions link (in its own Suspense boundary, so the
  page never waits for it).
- Workaround or containment: none needed at today's volume. The
  reconciliation RPCs are well inside target (48–90 ms).
- Next action: none at today's volume. If the counts are ever felt, a
  trigger-maintained projection of them (the documented D106 follow-up),
  never a hand-maintained total.
- Revisit trigger: Today takes more than a second in use, or the shop's
  data approaches the bench volume.
- Last checked: 2026-12-24.

## R-065 — A mistyped customer email lets someone else claim that record

- Category: security concern (non-exploitable summary; D121).
- Status and owner: accepted for MVP; owner to confirm with question 30.
- Trigger: staff save a customer with an email address that belongs to
  someone else, and that person signs in on the public site.
- Impact: the website links their login to that record (D121), so they see
  its bikes, customer-visible photos, jobs and appointments, and can book
  under it. Costs, notes and other staff-only data stay hidden (ADR-003).
- Evidence and confidence: high; `claim_my_customer` in
  `20261006103000_public_site.sql`; `tests/db/public-site.test.ts` ("links
  the one unlinked record with the same email").
- Why accepted: the code email proves the person controls that address,
  which is the address the shop recorded; two records with one address
  link nothing (`customer_link_ambiguous`).
- Workaround or containment: staff check the email at intake; a wrong link
  is undone by clearing the record's login link in the database (no
  screen yet) and correcting the email.
- Next action: the owner answers question 30; if wanted, an Admin screen
  shows and removes a customer's website login.
- Revisit trigger: the first wrong link reported, or the owner's answer.
- Last checked: 2026-10-06.

## R-066 — Anyone can create a website login

- Category: accepted compromise (D120, D122).
- Status and owner: accepted for MVP; build agent.
- Trigger: the owner turns on "Allow new users to sign up" for the public
  site's accounts.
- Impact: anyone who can read a code sent to an address can create a
  Supabase Auth login. A login with no customer record sees nothing but the
  public pages, and the Admin refuses it (no staff row), but the logins
  accumulate in Auth, and every booking by a new login adds a customer
  record staff will see.
- Evidence and confidence: high for the behaviour; ADR-003's staff-only
  base tables and `requireStaff`; `claim_my_customer` creates records only
  with `create_if_missing` (`tests/db/public-site.test.ts`).
- Why accepted: SPEC §18 asks for customer sign-up; codes keep logins tied
  to real mailboxes, and Auth's rate limits and D37's booking limits bound
  the volume.
- Workaround or containment: archive unwanted customer records in the
  Admin; delete stray logins in the Supabase dashboard.
- Next action: none until abuse is seen; a captcha on the code request is
  the next step if it is.
- Revisit trigger: unexpected customer records or Auth sign-ups.
- Last checked: 2026-10-06.

## R-067 — The public site depends on this repository's RPC shapes

- Category: dependency.
- Status and owner: open; build agent.
- Trigger: a migration changes the columns or arguments of a `my_*` RPC,
  `available_slots`, `bookable_slots`, `public_appointment_types`,
  `public_shop_hours`, `claim_my_customer` or `reporting.public_items`.
- Impact: the public site (repository `bicii`) breaks on the next deploy or
  as soon as the migration is applied, because it is a second client of
  the same database with no copy of the schema.
- Evidence and confidence: high; DATA-MODEL "Integration contracts" and
  §15–§16 list the contract; the public site keeps its own row types for
  these calls.
- Workaround or containment: the contract functions only ever gain columns
  at the end and keep their arguments; journey 6 in the public site's CI
  runs against this repository's `main`.
- Next action: run the public site's CI after any change to these objects.
- Revisit trigger: any migration that touches them.
- Last checked: 2026-10-06.

## R-075 — Label output is unverified on a real label printer and on iOS

- Category: verification gap.
- Status and owner: open; owner (a test print on the shop's printer).
  Phase 8 step 3 added the record pages' print sheet and the printers'
  calibration offsets (editable in Labels and printers); still nothing has
  been printed on a printer.
- Trigger: the first real print on the shop's label printer, from an
  iPhone or iPad (browser print) or through the PDF (Share → Print).
- Impact: the label sheet and the PDF are tested in Chromium and in code
  (`tests/unit/printing/`: every element inside the label, the QR decoded
  back to the exact payload with ZXing from a rasterised SVG; the PDF's
  page size and link; `tests/e2e/print-view.spec.ts`: one label per page
  under print media; `tests/e2e/labels.spec.ts`: 10 labels with the exact
  payload, a 50 × 30 mm template's `@page` size, `window.print` stubbed;
  Phase 8 step 4's journey 3: ten labels through the PDF adapter, the PDF
  fetched as `application/pdf` with ten pages and ten identical link URIs,
  the PDF tab opened in Chromium and closed), never on a printer. Unknowns: whether iOS Safari
  honours `@page { size: 58mm 40mm; margin: 0 }` for a label printer or
  scales the page; whether the device draws "Helvetica, Arial" with the
  Helvetica metrics the layout was measured with (a wider substitute is
  clipped at the label edge, never spilled); how a 500-label job
  (`<use>` copies of one label) behaves on an older iPad.
- Evidence and confidence: medium; `src/lib/printing/compose.ts`,
  `label-svg.tsx`, `adapters/`; no printer in the build environment.
- Workaround or containment: the PDF profile (exact page size, standard
  fonts) when browser print scales; printer offsets (±5 mm, per profile)
  for a shifted print; staff confirm or fail every job (D59), so a bad
  print is recorded and reprinted.
- Next action: a test print of each built-in template on the shop's
  printer from an iPad, both profiles, before go-live; note the result in
  the RUNBOOK's labels section.
- Revisit trigger: the first real print, or Phase 12's hardware adapter.
- Last checked: 2026-10-05.

## R-076 — Print success is confirmed by hand

- Category: operational shortcut (D59, by design).
- Status and owner: open; owner (whether staff keep up with confirming),
  build agent (Phase 12's hardware adapter).
- Trigger: staff press Print (or Open PDF) and walk away without answering
  "Did all N labels print correctly?".
- Impact: a browser cannot report whether the printer succeeded
  (`window.print()` returns nothing; a PDF tab tells the app nothing), so a
  job stays `rendered` until someone marks it printed or failed. Unconfirmed
  jobs accumulate under Labels → To confirm; the record's "price changed
  since the last printed label" warning (D58) counts only confirmed
  (`printed`) jobs, so an unconfirmed reprint does not clear it.
- Evidence and confidence: high; `src/components/domain/print-job-controls.tsx`
  (Print then the confirmation), `listPrintJobs` filter `open`
  (`src/lib/domain/labels.ts`), `lastPrintedPrice` (status `printed`);
  journeys 3 and 4 (Phase 8 step 4) confirm their jobs by hand after Open
  PDF and Print.
- Workaround or containment: the confirmation appears on the print view
  right after Print and again on the job's page; To confirm lists every
  open job with who started it; nothing reprints automatically.
- Next action: owner decides whether To confirm needs a count on Today or
  a periodic clean-up; Phase 12's network adapter can report success
  itself.
- Revisit trigger: To confirm regularly holds more than a day's prints, or
  Phase 12.
- Last checked: 2026-10-05.

## R-077 — One Phase 8 commit is undocumented and fails E2E on its own

- Category: process gap (commit history, not code).
- Status and owner: open; the orchestrator (who opens the pull request).
- Trigger: `git bisect` or a review stepping through `feat/p8-labels`
  commit by commit.
- Impact: commit `41c1a5c` (step 3's screens: the print sheet, the Labels
  card, the record pages' Print label and `/settings/labels`) changes no
  file under `docs/` and not NOW.md, against the AGENTS.md contract (docs
  "in the same commit as the code"); the docs arrive in the next commit,
  `abe7e6c`. At `41c1a5c` `npm run test:e2e` is also red: the Labels card's
  `<ul aria-label="Units to label">` matches `getByRole("list", { name:
  "Units" })` (Playwright matches names as case-insensitive substrings) in
  `tests/e2e/inventory.spec.ts` and `sales.spec.ts`, a strict-mode
  failure; `abe7e6c` renames it "Unit labels". Business semantics are
  untouched and the branch head is complete and green.
- Evidence and confidence: high; `git show --stat 41c1a5c` (21 files, all
  under `src/` and `tests/`), `git show abe7e6c` (the docs and the rename),
  the Phase 8 review.
- Workaround or containment: none needed in the tree.
- Next action: when the pull request is opened, squash `41c1a5c` and
  `abe7e6c`, or say in its documentation-impact answer that `41c1a5c`'s
  documentation and the E2E selector fix are in `abe7e6c`, so bisecting
  does not stop on a red, undocumented commit.
- Revisit trigger: the Phase 8 pull request.
- Last checked: 2026-10-05.

## R-078 — Whoever holds a quote link can answer it

- Category: security concern (non-exploitable summary; D141–D143).
- Status and owner: open by design; the database limits (Phase 13 step 1)
  and the page's rate limit (step 3) are built; owner (accepts), build
  agent (limits).
- Trigger: a quote link forwarded, shown in a screenshot or read on a
  shared phone.
- Impact: the link is the only proof of who answers. Anyone holding it
  before it expires can approve or decline the items and type any name,
  and sees the job number, the bike and the customer's first name.
- Evidence and confidence: high for the mechanism; it is the design in
  [ADR-024](decisions/ADR-024-indent-parts-and-customer-quotes.md).
- Workaround or containment: 7-day expiry, one answer per quote, the
  token stored only as a hash, a new link on every send (the old one
  stops working), no contact details on the page, the answer recorded in
  the job timeline for staff to confirm by phone when in doubt.
- Evidence (2026-10-14, step 1): `tests/db/indent-parts.test.ts` shows
  the stored hash is exactly the token's SHA-256 and the token is stored
  nowhere, a second answer is refused, a resent quote's old link is
  withdrawn, an expired one is refused, and the page's data has no cost or
  contact field.
- Evidence (2026-10-14, step 3): the page and its action count each view
  (60) and answer (10) per client address and per token in five minutes
  before calling the database (since the audit of 2026-10-18 the token's
  counter only while the client is under its own limit, so made-up tokens
  past the limit add no row to the shared counter table;
  `tests/unit/link-throttle.test.ts`; `tests/unit/quote-page.test.ts` for the
  buckets: digests only, never the address or the token); they read and
  answer as anon even for a signed-in staff member (`createAnonClient`);
  `tests/e2e/indent.spec.ts` answers on the page signed out, checks the
  `no-referrer`, `noindex` and `no-store` headers, that the supplier's name
  is not on the page and that the answered page offers no second answer.
  The limit fails open (logged) when it cannot be counted, because the
  token cannot be guessed and a quote answers once.
- Next action: the owner confirms the 7-day expiry (PRODUCT question 31).
- Revisit trigger: a disputed answer; customers asked to sign in.
- Last checked: 2026-10-14, Phase 13 step 3.

## R-079 — Email quotes need the Resend domain and API key

- Category: operational gap (D144).
- Status and owner: resolved 2026-10-15 SGT: the owner verified the
  shop's domain in Resend and set `RESEND_API_KEY` and `EMAIL_FROM` in
  Vercel Production; production was redeployed, and a test quote emailed
  from a test job arrived (owner's report); owner (Resend domain, key in
  Vercel).
- Trigger: sending a quote by email.
- Impact: the Admin sends email through Resend's API, which needs the
  shop's domain verified and `RESEND_API_KEY` and `EMAIL_FROM` set in
  Vercel. Until then the Send quote sheet has no Email option and says
  why ("quote emails aren't set up yet"), and staff use WhatsApp or a
  copied link. Built in step 3: `src/lib/integrations/email/` (unit-tested
  against a stubbed `fetch`; no real email is sent by any test). The same domain is pending for Auth codes
  ([R-039](#r-039--hosted-email-delivery-and-auth-settings-are-unverified)).
- Evidence and confidence: high; Resend shows the domain as not verified
  (2026-10-12).
- Workaround or containment: WhatsApp and the copied link work without it.
- Next action: none. If an email ever fails, the sheet says so and the
  server log has Resend's status ([RUNBOOK](RUNBOOK.md#quote-emails)).
- Revisit trigger: a change of sending domain, key or provider.
- Last checked: 2026-10-15 SGT, the owner's test quote email; the
  redeployed production served `/login`, a quote page and the webhook
  route, so `EMAIL_FROM` passes env.ts.

## R-080 — Arrived indent stock is not held for its job

- Category: design shortcut (D146).
- Status and owner: accepted for the first build; build agent.
- Trigger: an indent part is received and, before it is fitted, the same
  product is sold or added to another job.
- Impact: receiving adds ordinary stock. The product page and the job show
  it as reserved for the job, but a sale or another job's Add part can use
  it, leaving the indent job short when Fit is pressed (Fit still works and
  may take stock below zero, D23).
- Evidence and confidence: high; hard reservation would need every sale
  and part line to respect a reservation in the ledger, which the movement
  rules (D23, D25) do not have.
- Workaround or containment: Fit soon after receiving; the reserved count
  is shown wherever the product's stock is.
- Next action: revisit if it happens; a reservation would be its own
  decision.
- Revisit trigger: a job short of its arrived part.
- Last checked: 2026-10-14, design.

## R-081 — Quote links appear in request logs and browser history

- Category: security concern (non-exploitable summary; D141, D143).
- Status and owner: accepted for the first build; build agent.
- Trigger: anyone who can read the hosting provider's request logs, or
  the browser history of a device the link was opened on.
- Impact: the token is part of the page's path, so it is in the Admin's
  request logs on the host and in the history of every browser that
  opened it. Whoever reads it before the quote is answered or expires can
  answer it ([R-078](#r-078--whoever-holds-a-quote-link-can-answer-it)).
- Evidence and confidence: high for the mechanism (a path is logged and
  kept in history by design). The app itself never logs the token: the
  limit counters hold its salted digest and the email failure log names
  only the quote id and Resend's status. Until the 2026-10-18 audit one
  exception existed: a server error on a customer page logged the request
  path with the token in it; the error log now masks the token segment
  and drops the query (`loggablePath`, `tests/unit/logger.test.ts`).
- Workaround or containment: `Referrer-Policy: no-referrer` (the token
  never leaves in a Referer), `Cache-Control: private, no-store`, a
  7-day expiry, one answer per quote, and Withdraw or Send again to kill a
  link at once.
- Next action: none unless the logs gain wider access; a token in the
  fragment would need the page to post it from the browser.
- Revisit trigger: log access granted beyond the owner; a disputed answer.
- Last checked: 2026-10-18 SGT, the audit's week-one fixes (the error
  log's path; merged in PR #38 as 8f07f53 and in production the same day).

## R-082 — Approved indent parts can be left unfitted on a completed or collected job

- Category: product gap (business process; D140, D149, D149b, D151, D154).
- Status and owner: mitigated 2026-10-15 SGT: contained by D149 (PR #26),
  then closed for new jobs by D149b, the owner's answer to the Complete
  question (block), and D149c(1) (`20261014000900`, in production since
  PR #27 merged on 2026-10-15); the jobs that closed before the guard
  (below) were checked the same day and none holds an item; build agent.
- Trigger: a job with an approved or ordered indent item is completed and
  collected without the item being fitted, for example because the part
  was bought outside BICII or never arrived, or because Fit was missed.
- Impact: by design an indent request reaches the bill only when it is
  fitted (D140, ADR-024), so the job's total, yield, Cult Commons and the
  reports never count the unfitted part. That is correct, but before this
  change nothing said so: a deposit paid for the part stayed held with no
  warning, the indent card showed a green "Approved" with no reason and no
  action, the Collected confirmation said only "take nothing more", the
  customer's quote page still said the shop would order the parts, and
  on the collected job the request could be neither fitted
  (`work_order_locked`) nor cancelled (`work_order_closed`). Complete is
  one tap and hides Fit.
- Evidence and confidence: high. The owner's live test in production on
  2026-10-15 SGT (job J-000002; no customer data recorded here): one
  indent part at S$2.00 proposed, quoted, approved and its 100% deposit
  paid through Stripe, then the job completed and collected without the
  part ordered or fitted. The bill and the yield showed S$0 and the
  S$2.00 sat held with no flag. The analysis matched every screen to the
  code (`set_work_order_status` never reads indent requests; the indent
  card hid every action on a job that is not open; `payment_issues` had
  no rule for this case). Reproduced locally by the new database tests
  and `tests/e2e/payments.spec.ts`.
- Workaround or containment (`20261014000700_indent_closed_jobs` and the
  screens, this commit):
  - the job page shows approved items not on the bill as a memo under the
    Lines total, "Approved, not on the bill yet: N items, $X. Fit them to
    bill them.", and once the job is completed "Approved but never
    fitted: $X (not billed)." (summed in Postgres by
    `work_order_unfitted_requests`; never in the total, yield or Cult
    Commons);
  - on a job that is no longer open the indent card marks such items
    "Not fitted", shows their deposit, and says to reopen and fit, or to
    cancel; a deposit held for them is the payment issue
    `paid_parts_not_fitted`, on the job's Customer payments card for every
    staff member and in Exceptions for admins and managers, naming only
    the share the fitted parts do not account for when some of the
    quote's parts were fitted;
  - both ways to Collected named the items not on the bill and tied money
    paid ahead to them (replaced by D149b's settle checklist, below: the
    Collected confirmation now carries only the paid-online sentence); a
    closed job shows what was paid above its bill (`held_over_total`);
  - D149: an active admin or manager cancels a request that was never
    fitted on a collected or cancelled job, with a reason, so its deposit
    can be refunded in Stripe (D155) and the problem clears; an item still
    on a quote left open (nobody can answer or withdraw it there, so it
    showed "Waiting for the customer" for good) is cancelled the same way,
    which withdraws that quote, and the card marks it "Not answered";
  - ordering refuses a job that is not open and withdrawing a quote
    refuses a closed one; the Fit sheet warns before fitting a part never
    ordered in BICII (stock may go below zero, D23) or one whose product
    has no cost (D24);
  - the quote page says "Ask the shop about your deposit." once the job
    closed without the parts.
  The containment covers approved and ordered requests only: a fitted
  request whose line was voided was
  [R-083](#r-083--a-fitted-indent-request-whose-line-was-voided-is-stuck-and-unflagged),
  fixed by D160 (the void puts it back to approved or ordered, so this
  containment and the fix below see it).
- The fix (D149b, D149c, `20261014000900`): no job can move into
  completed, ready for collection, collected or cancelled while a request
  is approved or ordered (`work_order_has_unfitted_requests`, a trigger
  for every writer); Complete, Ready, Collected and Cancel job open a
  checklist with Fit (including "Bought outside BICII", D149a,
  [R-084](#r-084--a-part-bought-outside-bicii-rests-on-a-typed-cost)) and
  Cancel item…; an open quote is withdrawn when its job is completed or
  cancelled (when it leaves the open statuses, D149c(2)), and the
  migration withdrew those already open on jobs that were not open
  (D149c(6)).
- Residual: jobs that left the workshop before the guard may still hold
  approved or ordered items. Completed and ready ones are settled at their
  next move (Ready or Collected opens the checklist: Cancel, or reopen and
  Fit). Collected and cancelled ones are final: D149's admin or manager
  cancel is the only way, and only those with a paid deposit are flagged
  (`paid_parts_not_fitted`); a job without a deposit shows its items as
  "Not fitted" on its page but in no list. RUNBOOK "Indent items on jobs
  closed before the guard" has a read-only query that lists them all.
- Next action: none now. Done on 2026-10-15 SGT: J-000002's request was
  cancelled with a reason (D149) and its S$2.00 refunded in Stripe (no
  payment issue left), and after `20261014000900` was applied the RUNBOOK
  query returned no rows (read-only). Later, if it is ever needed: an
  operational exception for every closed job with an approved or ordered
  item, not only those with a paid deposit.
- Revisit trigger: the RUNBOOK query finds rows; a deposit flagged
  `paid_parts_not_fitted` in production.
- Last checked: 2026-10-15 SGT, `tests/db/indent-close.test.ts` (the
  guard's 110 pairs for the RPC and direct writers; a job completed before
  the guard settled at Collected; J-000002's cancel), unit tests, E2E; in
  production, read-only: the RUNBOOK query (no rows) and J-000002
  (request cancelled, payment Refunded).

## R-083 — A fitted indent request whose line was voided is stuck and unflagged

- Category: product gap (business process; D140, D146, D149, D160).
- Status and owner: resolved by D160 (the owner's decision of 2026-10-15
  SGT: the first of the three options below), merged in PR #30 and in
  production since 2026-10-16 SGT (`migrate.yml` run 16); build agent
  (record). Found by the review of the R-082 containment on 2026-10-15
  SGT; the behaviour dated from `20261014000200_indent_parts` until
  then, and production held no request in that state.
- Trigger: an indent part or service is fitted (its request becomes
  `fitted`, linked to the new job line), then that line is voided on the
  open job (a wrong part, say), and the job is completed or collected.
- Impact (before D160): `void_line` reversed the line's stock and took it
  off the bill but never touched `job_part_requests`, and nothing moved a
  request out of `fitted`. So the request stayed `fitted`, pointing at a
  voided line:
  - Fit refused it (`part_request_fitted`: it is linked to another line),
    and Cancel refused it with "It is already on the job. Void the line
    instead.", advice already followed; on a collected or cancelled job
    the line could not be voided either (`work_order_locked`).
  - A deposit for it was in no payment issue: `paid_parts_not_fitted`
    looks only at approved and ordered requests, and
    `paid_parts_cancelled` counts `fitted` as live.
    `work_order_unfitted_requests` left it out, D149b's settle guard did
    not hold Complete for it, and the quote page counted it as ordered
    ("the shop has ordered your parts").
  - The money showed only as `paid_ahead` while the job was open, or
    `held_over_total` once it was collected or cancelled.
- Evidence and confidence: high for the mechanism, from the code
  (`public.void_line`, `20261004001900_inventory_jobs.sql`, never read or
  wrote requests; the only writer of `fitted` was `fit_part_request`;
  `job_part_requests_fitted_has_line` only required the line id to be
  set) and by test: with `20261014001100` moved out, 14 of the 15 tests in
  `tests/db/indent-unfit.test.ts` fail (the request stays `fitted`; in
  the committed race a job completes with a fitted request on a voided
  line); the one that passes is the negative case (voiding any other line
  changes no request). Not reproduced in production.
- The fix (D160, `20261014001000_part_unfitted_enum`,
  `20261014001100_indent_unfit_on_void`; ADR-024 amendment "Voiding a
  fitted indent line"; DATA-MODEL §5): a trigger on every void of a job
  line puts the fitted request that points at it back to `ordered` (on a
  purchase order line) or `approved`, clears its line, `fitted_at`,
  `fitted_by` and `outside_purchase_movement_id`, and records
  `part_request_unfitted` on the timeline, in the void's transaction. The
  void's stock reversal is unchanged: a part bought outside BICII keeps
  its receipt and is back in stock, and a re-fit takes it from there. The
  request can then be fitted again or cancelled; D149b holds Complete,
  Ready, Collected and Cancel job until it is; the memo, the quote page
  and `paid_parts_not_fitted` see it. A request is never linked to a
  voided line again (`part_request_line_voided`, so a stale Fit retried
  with the voided line's id cannot bring the state back), and the
  migration un-fits once any request already in it, with a NOTICE. On
  screen: the void's confirmation says "Voiding puts … back to approved:
  fit it again or cancel it before completing the job."; the indent card
  shows the item approved or ordered with Fit and Cancel and says its line
  was voided.
- Options the owner did not choose: D149's cancel also accepting a fitted
  request whose line is voided; a separate payment issue for such
  deposits that ignores a job with a live line of the same item.
- Residual: none in production. After `migrate.yml` run 16 (read-only,
  2026-10-16 SGT) there is no `part_request_unfitted` event, so the
  one-off un-fitted no request there, beside a hand re-add or on a closed
  job. Wherever it does un-fit one (another database the migration is
  applied to), its NOTICE reaches no `migrate.yml` log (`supabase db push`
  does not print server notices); RUNBOOK "Indent items on jobs closed
  before the guard" lists such items from the timeline. A request
  un-fitted on a job where staff had already added the part again by hand
  (R-083's workaround) is approved again beside that line: staff check the
  job and cancel the request only if the line was a hand re-add. One on a
  collected or cancelled job is closed by D149's admin or manager cancel.
- Next action: none; done 2026-10-16 SGT. After `migrate.yml` run 16,
  read-only on production: no `part_request_unfitted` event without an
  actor (the one-off put nothing back; its NOTICE is not printed by
  `supabase db push`, so RUNBOOK reads the timeline instead), no fitted
  request on a voided line, and the RUNBOOK closed-jobs query listed
  nothing.
- Revisit trigger: a fitted indent item found on a voided line; a
  `part_request_line_voided` refusal in production logs.
- Last checked: 2026-10-16 SGT: PR #30's CI and full e2e run on a325577,
  then read-only on production after `migrate.yml` run 16 applied
  `20261014001100` (the checks under Next action). Before that,
  2026-10-15 SGT on `claude/brave-clarke-kfqhgt`:
  `tests/db/indent-unfit.test.ts` (17 tests, red without
  `20261014001100`, green with it; a direct owner void un-fits too),
  `tests/db/indent-close.test.ts` (voiding a bought-outside line now
  leaves the request approved), unit tests and `tests/e2e/indent.spec.ts`
  (fit, void, back to approved with Fit, fitted again) on phone and iPad.

## R-084 — A part bought outside BICII rests on a typed cost

- Category: data quality and reporting gap (D149a, D149c(3)–(5), D5, D63,
  D105, D152).
- Status and owner: accepted for MVP (the owner's decision D149a and
  D149c, confirmed 2026-10-15 SGT, PRODUCT question 34); build agent
  (record). In production since PR #27 merged on 2026-10-15.
- Trigger: Fit → "Bought outside BICII" on an approved indent part never
  ordered in BICII (`fit_part_bought_outside`).
- Impact:
  - the cost is what staff type, with no supplier and no document beyond
    an optional free-text "Bought from" (shop and receipt number); a typo
    becomes the product's cost (D149c(4)) and the job's yield;
  - it is not a purchase receipt: D105's purchases ("purchase receipts",
    "units received") and supplier reporting leave it out; it shows in the
    product's movements as "Bought outside BICII" and in parts used on
    jobs;
  - a purchase receipt recorded later but back-dated before the outside
    purchase still overwrites the product's cost, because
    `receive_purchase`'s D63 check reads only receipt lines;
  - an ordered part later bought elsewhere has no clean path: it is
    refused (`part_request_ordered`), cancelling it keeps it on its
    purchase order, and there is no "un-order"; the other direction is
    closed: a purchase order is not cancelled, nor a line cut, while a
    job's ordered part on it has not arrived
    (`purchase_order_has_indent_requests`, 2026-11-22 audit A-21,
    `20261122000800`; `tests/db/indent-parts.test.ts`), so staff settle
    the job's item first;
  - it sidesteps D152's deposit gate (Fit was never gated), and a request
    is all bought outside or all from stock: it cannot be split.
- Evidence and confidence: high, by design and by test:
  `tests/db/indent-close.test.ts` (the movement, the cost and its
  `cost_changed` entry with the reason, reconciliation clean, not an
  adjustment, absent from `report_activity`'s purchase counts; a direct
  product cost edit racing it never splits the receipt's cost from the
  line's, because the products row is locked before the cost is read).
  The typed cost itself is what this risk is about: the database keeps it
  consistent, not correct.
- Workaround or containment: the permission (View costs or Manage
  purchasing, D149c(3)); the cost is prefilled with the expected cost
  given when the part was proposed; the movement's reason and the
  timeline name the job and the reference; the product's history names
  the job on the cost change.
- Next action: a purchases-report line for `outside_purchase`; an
  "un-order" for a request whose purchase order is still a draft; both
  need numbers from D160.
- Revisit trigger: staff asking for outside purchases in the purchases
  report or by supplier.
- Last checked: 2026-10-15 SGT, this branch.

## R-085 — Stripe keys and the webhook are new hosted secrets

- Category: operational gap / security concern (non-exploitable summary;
  D150, D153, D157).
- Status and owner: built against the fake (Phase 14 step 1); merged and
  deployed on 2026-10-14 (PR #24); the owner set the restricted key, the
  webhook secret and `ADMIN_ORIGIN` in Vercel Production the same day,
  and Stripe is on in production since the Admin's own domain served
  (2026-10-15 SGT). Verified live on 2026-10-15 on test job J-000002: a
  S$2.00 deposit paid through Checkout and applied from the signed
  `checkout.session.completed` webhook on its first delivery, then
  refunded in Stripe. The refund reached BICII only through *Check with
  Stripe* (a `read.refund`, `refund_recorded`): the webhook destination
  was subscribed to `charge.refunded`, which BICII stores and ignores
  (`type_not_handled`), and not to `refund.*`. The owner then subscribed
  it to the seven events in RUNBOOK "Stripe: account and webhook
  endpoint" (owner's report; no refund has happened since to show a
  `refund.*` delivery). The deposit percent is 100% (the owner's
  setting, 2026-10-15); owner (Stripe account and keys), build agent
  (procedure).
- Trigger: going live with Stripe; rotating a key; a leaked key.
- Impact: a secret key can create or expire Checkout Sessions and read
  refunds; a webhook secret proves events come from Stripe. Both live only
  in Vercel's Production server environment and never in Preview, the
  public site or the repository.
- Evidence and confidence: high. Database containment
  (`tests/db/stripe-payments.test.ts`, 32 tests, pass on 2026-10-14):
  only the service role can call `record_stripe_event` and
  `record_stripe_read`; a payment changes only while a verified Stripe
  event or read is applied, for the owner too (`payment_immutable`), and
  the event being applied (status `received`) can never be committed, so
  it cannot be cited later (a deferred constraint trigger refuses the
  commit, `stripe_event_immutable`, proved with a committed transaction).
  Per payment, exactly these are compared with the payment row: a
  session's id, its object's boolean `livemode` and, once the payment
  carries one, its payment intent (in that order; `session_mismatch`,
  `livemode_mismatch`); a refund's event `livemode` and the `livemode`
  and currency stored on its row (`livemode_mismatch`,
  `currency_mismatch`). A mismatch needs attention and changes nothing; a
  mismatched refund is kept and linked to the payment but never counted
  in `refunded_amount`, which sums only succeeded refunds in the
  payment's currency and mode. A refund recorded first by a server read
  has no mode (a Refund object carries none) and counts. Rejected
  deliveries are kept as evidence with no body; the stored copy never
  holds customer details or URLs (D159e). App containment
  (`tests/unit/stripe-signature.test.ts`, `stripe-config.test.ts`,
  `stripe-webhook-handler.test.ts`, `stripe-http-gateway.test.ts`,
  `stripe-limits.test.ts`, `env.test.ts` and `logger.test.ts`, pass on
  2026-10-14): the signature is checked on the raw bytes before
  anything is parsed, and a genuine one is never `ok` when the server's
  clock is not a finite number; `stripeConfig` keeps Stripe off for a key of the
  wrong mode (a test key in Production, a live key anywhere else), in
  Preview, and without the webhook secret, the service-role key or
  `ADMIN_ORIGIN`, naming the reason without failing the app; livemode is
  checked per delivery; any `v1` is accepted during the 24-hour secret
  roll; rejected deliveries are stored up to 30 a minute per instance
  (like R-048); the adapter's errors never carry the key or Stripe's
  message; logs never carry keys, signatures, URLs or bodies, and the
  logger redacts those keys.
- Workaround or containment: a restricted key with Checkout Sessions:
  Write, Charges: Read (`charge_read`, which covers listing refunds) and
  PaymentIntents: Read only, set in Production only and marked Sensitive;
  RUNBOOK "Stripe payments" covers setting, switching on and off, and
  rotating both. The review of 2026-10-14 corrected the permission
  previously named "Refunds: Read": Stripe files `GET /v1/refunds` under
  Charges, and a key without it makes *Check with Stripe* report the
  refunds unreadable (`incomplete: "permission"`, worded as the key's
  permissions only then; a network error, timeout, 409, 5xx or 429 says
  Stripe could not be reached, and any other answer that BICII could not use says so and
  points to the RUNBOOK),
  not fail the payment flow (webhooks
  need no key permission). `ADMIN_ORIGIN` may not be a loopback host in
  Production (`origin_invalid`), and the quote and job pages read
  Stripe's state through `stripeIsOn()`, which answers off rather than
  throwing when the server environment does not parse
  (`tests/unit/stripe-config.test.ts`).
- Residual: a leaked webhook secret would let a forger mark a pending
  payment paid (the forger needs its session and payment ids, not matching
  cents: an amount or currency that differs is recorded and flagged as
  `amount_mismatch` on the job and in Exceptions, D159b, not refused;
  corrected after the audit of 2026-10-18), which (from step 2) opens the
  D152 gate with no real deposit; detection is *Check with Stripe* (step 2),
  which shows Stripe's truth, and the response is rolling the secret. A
  leaked live key could create or expire Checkout Sessions.
- Next action: on the next refund, confirm in Settings → Customer
  payments (recent deliveries) that a `refund.*` event is applied without
  *Check with Stripe*; then a rotation drill (RUNBOOK "Stripe: rotating
  keys").
- Revisit trigger: any key exposure; a refund that shows only after
  *Check with Stripe*.
- Last checked: 2026-10-15 SGT, the live deposit and refund on J-000002
  (read-only on the hosted project: the payment, its refund and the
  `stripe_events` rows).

## R-086 — A payment stays pending until Stripe's webhook arrives

- Category: operational gap (D153, D159).
- Status and owner: accepted by design; contained in steps 1 and 2 (built
  against the fake); build agent.
- Trigger: a webhook delivery fails or is delayed, or storing it fails.
- Impact: a customer who paid sees Stripe's receipt while the job still
  shows the deposit as pending, and ordering waits for it (D152).
- Evidence and confidence: high for the mechanism. Step 1
  (`tests/unit/stripe-webhook-handler.test.ts`,
  `tests/db/stripe-payments.test.ts`, pass on 2026-10-14): record and
  apply run in one transaction before the answer, inside the 10 s
  Checkout waits, so the return usually already shows paid; a failure
  rolls back and answers 500, so Stripe retries for up to 3 days, and a
  `not_recorded` row is kept as evidence; a server read
  (`record_stripe_read`) applies Stripe's answer the same way, with one
  exception the final review found: an asynchronous payment that failed
  leaves its Checkout Session complete and unpaid, the same shape as one
  still processing, so a session read alone can never record the failure.
- Workaround or containment (step 2, built): the return page makes one
  verified re-read and then refreshes for 60 s; a Pay click on an open
  session re-reads it before reusing or replacing it
  (`tests/unit/stripe-checkout.test.ts`); staff have *Check with Stripe*
  on the job's Customer payments card, which re-reads the session, then,
  when Checkout completed unpaid, the PaymentIntent (back at
  `requires_payment_method` or `canceled` means the payment failed:
  `record_stripe_read` records it as `read.payment_intent` and the
  deposit is due again; `tests/db/stripe-payments.test.ts` "a
  PaymentIntent read records an asynchronous failure whose webhook was
  lost"), then lists its refunds, so a missed refund or async-failure
  event is recovered (`refreshPaymentFromStripe`, rate-limited per
  payment; a session it reads but whose intent or refunds the key cannot
  read is reported as `incomplete`); a
  `pending_unconfirmed` issue appears 15 minutes after the session
  expires and a `not_recorded` delivery shows to admins until a retry
  succeeds (`tests/db/indent-deposits.test.ts`, the views and exceptions);
  an admin or manager can order with a reason (D152,
  `tests/e2e/payments.spec.ts` test 2). Evidence on 2026-10-14:
  `tests/e2e/payments.spec.ts` passes on phone and tablet (a signed
  webhook marks the deposit paid and the job and the quote page show it;
  a cancelled Checkout is paid later with the same session; Check with
  Stripe answers "Nothing new from Stripe." for an open one).
- Residual: there is no scheduled backstop. A refund event Stripe gives up
  on after 3 days stays missing until someone presses *Check with
  Stripe*, and nothing prompts that for a paid payment; a cron sweep was
  judged not worth sharing the Shopify cron's 60 s budget. A bug that
  makes every apply fail answers 500 and Stripe retries for 3 days
  (Dashboard resend for 15 days, CLI for 30). A pending payment whose
  Checkout Session Stripe cannot return under the current key (the shop
  moved to another Stripe account while a deposit Checkout was open; or,
  locally, the in-memory fake restarted) stays pending: only Stripe's
  data moves a payment, so Pay deposit on that quote answers
  "unavailable" (logged `pending checkout session not found at stripe`,
  `tests/unit/stripe-checkout.test.ts`) and *Check with Stripe* says
  Stripe has no record of it, with no in-app way to close the row; the
  D152 override still lets an admin or manager order. RUNBOOK "Stripe:
  resolving problems" says to switch accounts only with no deposit
  pending; locally `npm run db:reset` clears it.
- Next action: none in the build; at go-live, rehearse a delayed webhook
  and *Check with Stripe* with the restricted test key (RUNBOOK "Stripe:
  verify before go-live" step 10). If a Stripe account move ever happens
  with deposits pending, add a recorded, service-role way to close a
  payment Stripe reports as not found (a decision with its own record).
- Revisit trigger: any `not_recorded` row, a payment pending for more
  than an hour, or a Stripe account change.
- Last checked: 2026-10-14, Phase 14 final review (fix commit).

## R-087 — Refunds are made by hand in Stripe

- Category: design shortcut (D155).
- Status and owner: accepted for the first build; owner.
- Trigger: a customer declines after paying a deposit, or the part cannot
  be supplied.
- Impact: staff refund in the Stripe dashboard; the Admin records it only
  when Stripe's refund event arrives (or *Check with Stripe* reads it).
- Evidence and confidence: high. Step 2 (pass on 2026-10-14): refunds are
  recorded per Stripe Refund and dated (`tests/db/stripe-payments.test.ts`);
  pending refunds are not counted and a failed refund puts the amount
  back; the live `payment_issues` `paid_job_cancelled`,
  `paid_parts_cancelled`, `paid_twice` and `refund_failed` reach admins
  and managers on the job's Customer payments card and as
  `payment_attention` in Exceptions and Today's count
  (`tests/db/indent-deposits.test.ts`, `tests/unit/exception-kinds.test.ts`);
  a partial refund made in Stripe shows on the card and the timeline by
  itself (`tests/e2e/payments.spec.ts`). Admins and managers get *Open in
  Stripe* on a payment.
- Workaround or containment: deposits held on open jobs and on cancelled
  parts or jobs are surfaced, now by these issues on the job and in
  Exceptions, and from step 3 by Reports' "held on jobs now"
  (`report_payments_held`, D154c, database built in step 3 PR A; the
  screen in PR B, in production since 2026-10-18 SGT): money paid above the bill on any job that is not open
  is its own list, to refund in Stripe or give back. Since step 3 the
  issues also cover counter money (D161): `paid_online_and_counter`,
  `paid_above_bill`, and counter `paid_job_cancelled` and
  `paid_parts_cancelled`. Money an admin records as given back at the
  counter (a `given_back` void, D161d) is cash handed back outside BICII,
  not a refund from the Admin: BICII still moves no money. Since
  [R-082](#r-082--approved-indent-parts-can-be-left-unfitted-on-a-completed-or-collected-job)'s
  containment (PR #26, in production since 2026-10-15), a deposit held for parts a
  completed or collected job never fitted is `paid_parts_not_fitted`, a
  closed job shows what was paid above its bill, and an admin or manager
  can cancel such a part on a collected job (D149) before refunding.
- Residual: a deposit on a quote whose approved parts are only *partly*
  cancelled raises no issue; Stripe keeps its fee on refunds.
- Next action: a refund action in the Admin if refunds become routine.
- Revisit trigger: more than a few refunds a month.
- Last checked: 2026-10-17, Phase 14 step 3 PR A (database; the held-now list and the counter issues).

## R-088 — The quote link is a payment capability that reaches Stripe

- Category: security concern (non-exploitable summary) and privacy
  (D143, D150, D158, D159e). Links
  [R-016](#r-016--no-retention-or-deletion-policy-for-customer-personal-data),
  [R-078](#r-078--whoever-holds-a-quote-link-can-answer-it),
  [R-081](#r-081--quote-links-appear-in-request-logs-and-browser-history).
- Status and owner: accepted for the first build; contained in steps 1
  and 2 (built against the fake); owner (privacy notice), build agent.
- Trigger: every Checkout (step 2).
- Impact: the success and cancel URLs contain the quote token. Stripe
  stores them on the session, so anyone with access to the Stripe
  Dashboard or its logs could open that quote (first name, job number,
  prices) and pay its deposit. Stripe also becomes a new processor of the
  payer's name, email and payment details.
- Evidence and confidence: high for the mechanism. Built in step 1
  (`tests/unit/stripe-config.test.ts`, `stripe-form.test.ts`,
  `logger.test.ts`, `tests/db/stripe-payments.test.ts`, pass on
  2026-10-14): `stripeConfig` validates `ADMIN_ORIGIN`'s shape (an https
  origin with no path, query, fragment or credentials; http only for
  localhost) and keeps Stripe off when it is missing or malformed;
  nothing builds a return URL yet. The Checkout body carries ids only in
  metadata and no `customer_email`; BICII's stored copies are an
  allow-listed projection with no customer details and no URLs, admins
  only; the logger redacts URL fields and Stripe modules never log URLs.
- Workaround or containment (step 2, built): return URLs are built only
  from `stripeConfig`'s validated origin, never from the request's Host,
  and since the 2026-10-18 audit so is the quote link itself whenever
  `ADMIN_ORIGIN` is set (`linkOrigin`, `src/lib/admin-origin.ts`,
  `tests/unit/admin-origin.test.ts`; before, it took the request's
  forwarded host, so a link sent from a non-canonical Admin address
  carried that address); a customer is redirected only to the `checkout.stripe.com` host (the
  fake: this Admin's quote page) (`tests/unit/stripe-checkout.test.ts`);
  the quote page keeps sending no-referrer, noindex and no-store, the
  return included (`tests/e2e/payments.spec.ts` checks
  `?deposit=returned`); Pay is rate-limited per client and per token
  (`tests/unit/quote-page.test.ts`); an answered quote cannot be
  re-answered; anon gains no RPC (api-surface fixture unchanged for anon);
  the E2E's stored webhook payload keeps neither customer details nor the
  success URL. Staff screens never show a quote token or a Stripe URL
  other than the Dashboard link for admins and managers.
- Residual: the redirect guard accepts `checkout.stripe.com` only, so a
  Checkout custom domain added in Stripe's Dashboard (it switches every
  new session's URL once its DNS verifies, and Stripe offers none in test
  mode, so the go-live rehearsal cannot catch it) would make every Pay
  deposit "unavailable", seen only as `checkout redirect refused` in the
  logs. It fails closed (no money moves, the session is expired); RUNBOOK
  "Stripe: account and webhook endpoint" step 5 says not to add one.
  `ADMIN_ORIGIN` is refused in Production when it is a loopback host, so
  a value copied from local setup cannot send paying customers to their
  own machine (`tests/unit/stripe-config.test.ts`).
- Done: Stripe is named in the privacy notice (the owner agreed on
  2026-10-17 SGT, question 32): the public site's privacy text names
  Stripe since 2026-10-17 SGT; Phase 14 step 3's PR B (PR #36, in
  production since 2026-10-18 SGT) adds the line "Payments are
  taken by Stripe on its own page, so Stripe's privacy policy applies to
  them; BICII never sees or keeps your card details." under every Pay on
  the Admin's two customer pages (the quote page's deposit and the payment
  page; `tests/unit/deposit-components.test.tsx`, `pay-page.test.tsx`,
  `tests/e2e/payments.spec.ts`); and the public site's "workshop quotes"
  was widened to "workshop quotes and bills" in georgieboys/BICII#2
  (merged as ea057ac, in production since 2026-10-18 SGT: the live
  `/contact` page reads "Online payments for workshop quotes and bills
  are taken by Stripe").
- Next action: keep Stripe Dashboard users few; if the shop wants a
  Checkout custom domain, allow its host explicitly first (an env value
  validated by `stripeConfig`). The public site still lacks a full
  privacy notice and a named PDPA contact (owner).
- Step 3 (D156, 2026-10-17): the balance link's payment page keeps
  token return URLs, as the quote page does; token-free return URLs
  (a done page by payment id) were considered and not taken. After a
  link expires (at most 30 days), is withdrawn (resent, the job reopened
  or collected) or its job is no longer completed or ready, the token in
  Stripe's stored session URLs reads only `{status, job_number}`
  (`balance_by_token`, pinned in `tests/db/balance-links.test.ts`). The
  same token also stays in WhatsApp, the email and the host's logs, so a
  done page would remove one copy of several, at the cost of a second
  anonymous route, a service-role RPC and another rate-limit bucket. The
  balance link's own risk is
  [R-091](#r-091--a-balance-link-is-a-payment-capability). PR B (PR #36,
  in production since 2026-10-18 SGT) builds the balance's return URLs from `ADMIN_ORIGIN` as
  `/pay/<token>?balance=returned|cancelled`, and `validateRedirect` takes
  each flow's own page prefix, so in fake mode the deposit flow refuses a
  `/pay/` page and the balance flow a `/quote/` page; it parses the URL
  and compares its origin and resolved path, so dot segments
  (`/pay/../quote/…`, `%2e%2e` too) cannot reach the other page (a review
  fix; `tests/unit/stripe-balance-checkout.test.ts`).
- Revisit trigger: a request for a Checkout custom domain; a leaked quote
  or balance link.
- Last checked: 2026-10-18 SGT, the audit's week-one fixes (the quote link built on `ADMIN_ORIGIN`; merged in PR #38 as 8f07f53 and in production the same day); before that Phase 14 step 3 PR B (the privacy line on both customer pages and the per-flow redirect check; merged in PR #36 as ed6a08a; the public site's widened privacy text in georgieboys/BICII#2, merged as ea057ac).

## R-089 — What BICII does not record or cannot apply from Stripe

- Category: operational and data-integrity gap (D159).
- Status and owner: accepted for the first build; owner (disputes in the
  Dashboard), build agent.
- Trigger: a card dispute; a Stripe event BICII cannot match; payments
  taken outside BICII's Checkout.
- Impact: not recorded at all: **card disputes** (`charge.dispute.*` is
  not subscribed, so a lost chargeback leaves a deposit shown as paid;
  PayNow has no disputes), Stripe fees and payouts, payments taken outside
  BICII's Checkout (the GST time of supply for deposits does not arise:
  the owner answered "not GST" on 2026-10-17 SGT, question 32).
  A deposit paid at the counter is one of those: after an admin or
  manager orders the parts with a reason (D152), the deposit stays due,
  and the customer's page keeps Pay deposit; from the final review it
  says the shop has ordered the parts and asks the customer to check with
  the shop before paying if they paid another way, but a second, online
  payment is still possible and is not flagged (`paid_twice` compares
  Stripe payments only); staff refund it in Stripe (D155). Recording
  counter payments: from D161 (the owner's decision of 2026-10-17 SGT)
  an admin records a payment taken at the counter, and it counts: the
  database is built in Phase 14 step 3 PR A (`counter_payments`, a counter
  deposit makes the deposit paid, opening D152's gate and closing the
  quote page's Pay; a deposit paid both online and at the counter is
  `paid_online_and_counter`), and the admin's screen came with PR B (PR
  #36, in production since 2026-10-18 SGT); none has been recorded in
  production yet (read-only, 2026-10-18 SGT: `counter_payments` no rows)
  ([R-090](#r-090--a-counter-payment-rests-on-an-admins-word)).
  Recorded and flagged to admins but not applied: an event for an unknown
  payment, a mismatched session or mode, a refund in another mode or
  currency than its payment (kept on the payment, not deducted),
  unreadable data; refunds of
  charges that are not BICII's stay unmatched and are visible to admins
  only. Open Checkout sessions are not expired when a job or part is
  cancelled (a window of at most 60 minutes; a payment that still arrives
  is recorded and, from step 2, flagged). A pending row created in another
  mode cannot be re-read (only locally, where the database is reset).
- Evidence and confidence: high; `tests/db/stripe-payments.test.ts`
  (identity guards: `payment_not_found`, `session_mismatch`,
  `livemode_mismatch`, `not_ours`, `type_not_handled` for
  `charge.refunded` and `charge.dispute.created`; refunds of another mode
  or currency, `livemode_mismatch` and `currency_mismatch`, recorded but
  not netted; unmatched refunds admins only), pass on 2026-10-14. The
  flags reach Exceptions in step 2. A refund in another currency that
  arrives before its payment is adopted by the completion without a flag
  on that event (its own event was `refund_unmatched`), so step 2's
  `payment_issues` must also list linked refunds whose currency or mode
  differs from the payment's. Built in step 2 as `refund_not_counted`
  (`tests/db/indent-deposits.test.ts`); a linked refund in another
  currency is listed once on Exceptions, as that payment issue, not also
  as a `currency_mismatch` Stripe event, and once it fails or is
  canceled, as one Stripe event row however many events repeat it
  (`20261014000600_payment_exception_dedupe`). A refund first recorded by a
  server read has no mode (a Refund object carries none) and counts;
  should a webhook of the other mode later arrive for the same refund id,
  that event is flagged `livemode_mismatch` but the row keeps its null
  mode and still counts. Refund ids are unique per Stripe account and mode,
  so this needs a test-mode and a live-mode refund sharing an id, which is
  not expected to happen.
- Workaround or containment: Stripe emails the owner about every dispute
  and the response happens in Stripe's Dashboard; the owner notes the
  outcome on the job (RUNBOOK "Stripe: resolving problems").
- Next action: add `charge.dispute.*` through the same apply path if a
  dispute occurs (Phase 14 step 3, PRs #34 and #36, did not add it; it
  would be its own change).
- Revisit trigger: the first dispute, the first `needs_attention` row, a
  customer who paid twice (counter and online), or BICII becoming
  GST-registered (the owner answered "not GST" on 2026-10-17 SGT).
- Last checked: 2026-10-18 SGT, Phase 14 step 3 PR B in production (the admin's Record counter payment, PR #36); 2026-10-17, PR A (counter payments recorded from D161's database).

## R-090 — A counter payment rests on an admin's word

- Category: deliberate design (D161, D161a–j). R-090 to R-094 are
  allocated as Stripe payments' later entries (R-085–R-089 is full);
  D161 was taken from "D160 and up later".
- Status and owner: accepted (D161 is the owner's decision of 2026-10-17
  SGT; its details are build defaults put to the owner as
  [PRODUCT question 35](PRODUCT.md#open-assumptions-and-owner-questions));
  owner.
- Trigger: an admin records a counter payment (`record_counter_payment`)
  or voids one (`void_counter_payment`).
- Impact: BICII holds no evidence that the money arrived: the amount, the
  method, the time received (up to 30 days back, D161h), the reference and
  the note are what the admin typed. The record moves the job's paid and
  still to pay, a deposit's state (so D152's ordering gate and the quote
  page's Pay) and the amount a balance link asks. "Recorded at the
  counter" in Reports is only what staff recorded, never the till's
  takings, and nothing reconciles the till. A record is corrected only by
  a void (recorded in error, or given back), never edited, by an admin or,
  since D272, a manager.
- Evidence and confidence: high; `tests/db/counter-payments.test.ts` (34
  tests: 30 written first and failing before `20261014001300`, 4 added by
  the review, all pass on 2026-10-17): an active admin only (a manager and
  a mechanic get 42501); append-only for every role, the owner included; a
  replayed id answers `replayed` before any other check, with the inputs
  as given (a NULL time replays and is fingerprinted as NULL, not as the
  stamped time; "200" and "200.00" replay; any other change or another
  job is `counter_payment_conflict`, the same id sent for two jobs at once
  included); the time bounds; a
  counter deposit equals the deposit exactly; the deposit's state and the
  D152 gate after recording and after each kind of void, a Stripe-refunded
  deposit included; `counter_payment_stripe_processing` while Stripe is
  confirming a payment on the job; every new `payment_issues` kind derives
  live and clears; races on two committed connections
  (`tests/db/lock-race.ts`).
- Workaround or containment: `private.require_admin()` first in both RPCs
  (not `can_record_refunds`); each record and void is on the job's
  timeline with its actor (amount, method, kind; never the reference or
  note); a void row keeps who, when, its kind and a required reason; a
  counter deposit must equal the deposit, any other amount counts towards
  the bill; Reports date a counter payment by when it was received and
  show when and by whom it was recorded beside it, so back-dating is
  visible ([R-055](#r-055--past-report-periods-change-after-a-reopen-a-back-dated-sale-or-a-back-dated-receipt)).
- Built in PR B (checked 2026-10-18 SGT; merged in PR #36 as ed6a08a and
  in production since 2026-10-18 SGT): **Record counter payment** and the two voids are offered
  to an active admin only (`canRecordCounterPayment`, mirroring
  `private.require_admin()`; the actions are `staffAction({ admin: true
  })`, `tests/unit/payment-actions.test.ts`, `consignment.test.ts`); the
  sheet repeats the amount and method before it records, fixes a
  deposit's amount and warns, never refuses
  (`tests/unit/payment-sheets.test.tsx`); the card, the line under Lines
  and the Collected confirmation count counter money
  (`tests/unit/payments.test.ts`, `job-status-actions.test.tsx`);
  Reports label the figure "Recorded at the counter" with "only what an
  admin recorded in BICII; not the till's takings", and the list shows
  when and by whom each counter row was recorded, beside its received
  day (`tests/unit/payment-sections.test.tsx`); end to end, an admin's
  counter deposit by PayNow unblocks the order sheet and its give-back
  makes the deposit due again (`tests/e2e/payments.spec.ts`), and the
  Reports figures move by exactly what was recorded and given back
  (`tests/e2e/reports.spec.ts`).
- Residual: a Checkout tab the customer opened before the counter payment
  can still be paid when its expiry at Stripe failed
  ([R-092](#r-092--open-checkout-tabs-can-still-be-paid-for-up-to-60-minutes));
  money taken at
  collection is not recorded (D161e), so the counter figure is a subset.
  No counter payment has been recorded in production yet (read-only,
  2026-10-18 SGT: `counter_payments` no rows), so the screens are proved
  by the tests above, not by a real record.
- D270 (owner, 2026-11-23; `20261123000400_staff_counter_payments`):
  any active staff member now records (`private.require_staff()`), so a
  record rests on a manager's or mechanic's word too. Containment: such a
  record is flagged `needs_review` and listed on Today for an admin's
  **Looks right** (`review_counter_payment`); it counts at once, since
  nothing waits for the review; voiding stays admin only, so a wrong one
  is corrected by an admin. Reports' note reads "only what staff
  recorded". Evidence: `tests/db/staff-counter-payments.test.ts` (CI
  only; not run locally, the local database is the hosted one). Residual:
  an unreviewed payment is listed only on Today (and offered for
  **Looks right** on its own job's card), which an admin must open.
- D272 (owner; `20261123000600`): a manager reviews and voids like an admin,
  and what a manager records needs no review. The messages that still sent
  managers to an admin say so since `20261225000300`.
- Next action: the owner answers question 35 (forks 1, 5 and 7; fork 2
  is D270).
- Revisit trigger: a request to reconcile the till; a disputed counter
  record; unreviewed counter payments piling up on Today.
- Last checked: 2026-10-18 SGT, Phase 14 step 3 PR B (the app; merged in PR #36 and in production since 2026-10-18 SGT; the database merged in PR #34 and in production since 2026-10-17 SGT).

## R-091 — A balance link is a payment capability

- Category: security concern (non-exploitable summary) and privacy (D156,
  D156a–h). Links
  [R-081](#r-081--quote-links-appear-in-request-logs-and-browser-history),
  [R-088](#r-088--the-quote-link-is-a-payment-capability-that-reaches-stripe).
- Status and owner: accepted (D156 confirmed 2026-10-17 SGT; the details
  are build defaults, question 35); build agent, owner.
- Trigger: any active staff member sends a balance link
  (`send_balance_link`) on a completed or ready-for-collection job.
- Impact: whoever holds the link sees the job number, the bike (brand,
  model and variant), the customer's first name, the bill's lines with
  their sale prices, what was paid and the balance, and can pay the
  balance through Stripe Checkout. A manual line's description is shown as
  staff typed it. The bearer link outlives a send in several places:
  Stripe's success and cancel URLs on each session (from PR B), Resend's
  stored message, the `wa.me` query string and the WhatsApp chat, host
  request logs and browser history.
- Evidence and confidence: high for the database;
  `tests/db/balance-links.test.ts` (36 tests: 33 written first and failing
  before `20261014001400`, 3 added by the review, all pass on 2026-10-17):
  only the SHA-256 of a
  43-character token is stored and no API role can read it; one live link
  per job; resending, reopening and Collected withdraw it (completed to
  ready keeps it; completing again does not revive it); the page's two key
  sets are pinned; it never shows a serial number, a unit's short id, a
  voided line, an id of any kind, a Stripe id or a URL (a unit line's
  description is cut before its short id, and shows the product's current
  name when it does not carry one, so the rest never shows).
- Workaround or containment: the hash only; one live link per job;
  1 to 30 days (7 by default); withdrawn, expired and closed links read
  only `{status, job_number}`; the amount is computed in Postgres at every
  read and every Pay, never stored for payment; PR B builds the page with
  no-referrer, noindex and no-store, a rate limit like the quote page's,
  return URLs from `ADMIN_ORIGIN` only and redirects only to
  `checkout.stripe.com` (the fake: the Admin's own `/pay/` path).
- Built in PR B (checked 2026-10-18 SGT; merged in PR #36 as ed6a08a and
  in production since 2026-10-18 SGT): `/pay/[token]` checks the 43-character shape before
  anything else, then a per-client and per-token view limit (60 per 5
  minutes; Pay 10 per 5 minutes; keys hashed with their own salt, failing
  open and logged when the service role is missing), then reads
  `balance_by_token` as anon; it sends Referrer-Policy `no-referrer`,
  X-Robots-Tag `noindex, nofollow` and Cache-Control `private, no-store`
  on the page and its `?balance=` return, in the metadata and as headers
  (`tests/unit/customer-headers.test.ts`, `pay-page.test.tsx`; end to end
  on the page and the return in `tests/e2e/payments.spec.ts`); a
  withdrawn, expired or closed link shows the job number and one sentence
  only; the bill shows no serial or unit number (the E2E bill holds a
  unique part with a serial); the link is built from `ADMIN_ORIGIN`,
  shown to staff once, emailed with the key `balance-<link id>` and never
  logged (the logger redacts `link`; `tests/unit/payment-actions.test.ts`,
  `balance-email.test.ts`, `logger.test.ts`); resending stops the old link
  and closes its open Checkout where it can. In production on 2026-10-18
  SGT, signed out: the payment page with a malformed token answers 200
  with the "link is not valid" page and `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private,
  no-cache, no-store, max-age=0, must-revalidate` (not exactly the
  `private, no-store` that `next.config.ts` sets, but it contains both
  `private` and `no-store`); no balance link exists
  there yet (read-only: `balance_links` no rows).
- Residual: until it expires (at most 30 days), a live link on a completed
  or ready job shows the current bill to whoever holds it; the limits fail
  open without the service-role key; the token stays in the copies listed
  under Impact.
- Next action: rehearse RUNBOOK "Stripe: verify before go-live" steps 11
  and 12 in Stripe's test mode before relying on links in production; on
  the first real link, check that its email and WhatsApp message arrive
  (both unit-tested only); the owner answers question 35. Done: PR B
  merged (PR #36) and the public site's privacy text widened to
  "workshop quotes and bills" (georgieboys/BICII#2), both in production
  since 2026-10-18 SGT.
- Revisit trigger: a leaked link; a request to pay a link after collection
  (question 35 fork 3), or a customer who paid on a tab left open across
  Collected or reopen and was told the link was stopped (R-092's residual:
  the return page makes no check on a stopped link).
- Last checked: 2026-10-18 SGT, Phase 14 step 3 PR B (the payment page; merged in PR #36 and in production since 2026-10-18 SGT, checked there signed out with a malformed token; the database merged in PR #34 and in production since 2026-10-17 SGT).

## R-092 — Open Checkout tabs can still be paid for up to 60 minutes

- Category: design limitation (D156g, D158, D159b, D161g).
- Status and owner: accepted, contained and detected; build agent.
- Trigger: a customer has a Checkout tab open (a deposit or a balance)
  when a counter payment is recorded, the balance link is sent again or
  withdrawn, the job is reopened, completed or collected, or another
  session is started.
- Impact: SQL cannot expire a Stripe session and nothing expires sessions
  on a status change, so a session stays payable at Stripe until it
  expires (60 minutes). Whatever Stripe confirms is recorded (D159b), so a
  customer can pay twice: the money shows as paid ahead or held above the
  bill, and is flagged.
- Evidence and confidence: high; `tests/db/balance-links.test.ts` and
  `tests/db/counter-payments.test.ts` (pass on 2026-10-17): under the job
  lock, a live or processing balance payment never sits beside any other
  live or processing Stripe payment on the job, and a job has at most one
  pending linked balance payment (`payments_one_open_balance`;
  `prepare_balance_checkout` answers `replace` and
  `record_balance_checkout` `existing`; the deposit Checkout RPCs answer
  `job_payment_processing`, `replace` or `existing` for a live or
  processing balance payment; two records racing on one job: one created,
  one existing). A row past its expiry whose answer from Stripe is not
  yet recorded holds up neither kind (pinned by a test): a session paid
  just before it expired is this risk's accepted case, recorded by D159b
  and flagged `paid_above_bill`. `open_checkouts` counts the sessions a
  counter payment leaves open; `paid_online_and_counter` and
  `paid_above_bill` derive live and clear; a tab paid after a counter
  payment is recorded and flagged `paid_above_bill`, and so is a balance
  Stripe alone took above the bill (an old tab and a new one), once, on
  the job's newest paid payment.
- Workaround or containment: the balance invariant (DATA-MODEL §19:
  live or processing rows, one pending linked balance per job); `replace`
  makes the app expire the other session
  before creating one; `record_counter_payment` returns `open_checkouts`
  so the app expires them, best effort; detection: `paid_online_and_counter`,
  `paid_above_bill` and `paid_twice` reach admins and managers as
  `payment_attention` on Exceptions and Today.
- Built in PR B (checked 2026-10-18 SGT; merged in PR #36 as ed6a08a and
  in production since 2026-10-18 SGT): `expireOpenCheckouts` closes the job's open Checkout
  sessions at Stripe and records each read, after an admin's counter
  payment (that quote's deposit and any balance, whenever
  `open_checkouts` is above 0, a replay of the same id included, so a
  retry after an expiry that did not finish closes the sessions too) and
  after a resend replaced a link (balance only); it never throws into the action,
  is skipped while Stripe is off and counts what it expired, what the
  customer paid first and what failed
  (`tests/unit/stripe-balance-checkout.test.ts`). The sheets say "An
  online payment for this job has just gone through; refund it in Stripe
  or record the counter money as given back." or "An online payment page
  may still be open for this job; use Check with Stripe."
  (`tests/unit/payment-actions.test.ts`, `payment-sheets.test.tsx`); the
  counter sheet stays open until Done so the sentence is read. The
  balance Pay replaces another session on the job before creating one,
  and the deposit Pay stops while a balance payment is being confirmed.
  Not run end to end with a tab open (the E2E counter deposit has no
  Checkout open), and not rehearsed against Stripe's test mode (RUNBOOK
  "Stripe: verify before go-live" steps 11 and 12).
- Residual: the time between the commit (a counter payment, or a resend
  that replaced a link) and the expiry; an expiry that fails (Stripe
  unreachable, or off while a session from before is open: the sheet then
  says a page may still be open); a deposit tab left open across
  Completed (R-089 accepts the cancel case); Stripe keeps its fee on the
  refund ([R-087](#r-087--refunds-are-made-by-hand-in-stripe)). A balance
  Checkout tab paid after its link was stopped (Collected, reopen, or a
  resend whose expiry lost the race) comes back to the stopped link's
  notice ("Your bike has been collected, …", "The shop reopened this
  job after sending this link, …" or "This payment link was replaced or
  stopped. …"): the page makes no
  check, and `confirmBalanceReturn` would return null because
  `prepare_balance_checkout` refuses a withdrawn link. The money is still
  recorded (D159b) and flagged; the customer is not told it went through.
  A possible fix is a service-role RPC that maps a withdrawn link's token
  to its newest payment on the job, read once on return.
- Next action: rehearse steps 11 and 12 in Stripe's test mode before
  relying on links in production (not done as of 2026-10-18 SGT; PR B is
  in production since that day, PR #36).
- Revisit trigger: the first `paid_above_bill` or `paid_online_and_counter`
  in production.
- Last checked: 2026-10-18 SGT, Phase 14 step 3 PR B (the expiry; merged in PR #36 and in production since 2026-10-18 SGT, where no balance link or counter payment exists yet; the database merged in PR #34 and in production since 2026-10-17 SGT).

## R-093 — Mark collected is allowed while Stripe is confirming a payment

- Category: design limitation (D154, D159b, D161e). Taken from R-090 to
  R-094, Stripe payments' later entries.
- Status and owner: open, contained in the wording only; build agent (a
  migration), owner (whether to refuse).
- Trigger: a job is marked collected while `processing_online` is above
  0: a Stripe payment (PayNow, usually) whose Checkout completed but that
  Stripe has not confirmed yet.
- Impact: money Stripe is still confirming is never in `net_paid` or
  `balance_due` (DATA-MODEL §19), so what is still to pay may already be
  covered by it. If staff take that amount at collection and Stripe then
  confirms the payment, the customer has paid twice. Money taken at
  collection is not recorded in BICII (D161e), so BICII sees the bill
  paid once and flags nothing; only the till shows the second payment.
  Nothing in the database refuses the status change while a payment is
  being confirmed, unlike `record_counter_payment`, which refuses with
  `counter_payment_stripe_processing`.
- Evidence and confidence: high. The review of PR B found the Collected
  confirmation said "Take only $Y" with the money being confirmed inside
  $Y. Since the review fix (in PR B, merged in PR #36 and in production
  since 2026-10-18 SGT) `collectedNotes` names no amount to take while
  `processing` is set: "Stripe is still confirming $Z paid online, so $Y
  still to pay may already be covered. Press Check with Stripe before
  taking anything.", also when nothing else is paid yet
  (`tests/unit/payments.test.ts`, `job-status-actions.test.tsx`); the
  card and the line under Lines show the figures as a status
  ("· $Z being confirmed by Stripe").
- Workaround or containment: the wording above, and USER-GUIDE "Take
  payment at collection": press **Check with Stripe** first and take
  nothing until the payment shows Paid. A PayNow payment that Stripe
  finally declines leaves the balance due, and the shop asks for it then.
- Next action: put to the owner whether Collected should be refused while
  a payment is being confirmed (a guard in a migration on the status
  change, like `record_counter_payment`'s refusal); it is not part of PR B,
  which changes no SQL. Awaiting the owner as of 2026-10-18 SGT.
- Revisit trigger: a customer charged twice at collection; the first
  PayNow payment in production that takes more than a few minutes to
  confirm.
- Last checked: 2026-10-18 SGT, Phase 14 step 3 PR B (the Collected
  wording from its review, merged in PR #36 and in production since
  2026-10-18 SGT; no database guard; the owner's decision still open).

## R-095 — Consigned stock entered as shop stock needs an admin's correction

- Category: data-entry error and its correction (D162). The first of the
  later entries, R-095 onward.
- Status and owner: contained. D162 is in production
  (`20261028000100_reclassify_as_consignment`, `migrate.yml` run 21 on
  2026-10-28 SGT), the owner's 25 products were reclassified that day
  (below), and admins have **Change owner** on the product page (the
  pull request after it); owner (confirm D162, set the amounts owed still
  at 0.00).
- Trigger: stock the shop holds for someone else is entered through
  Inventory → New product and counted in with stock adjustments, instead
  of through Consignment → Receive item.
- Impact: until it is corrected the stock counts as the shop's: a sale
  owes the consignor nothing, its yield and Cult Commons count the whole
  price less the entered cost as the shop's, and the consignor ledger and
  statements leave it out. D45 keeps a product's owner fixed once it has
  stock history, so before D162 the only correction was to count the stock
  out, archive the product and take it in again on a new product, with a
  new P- number and new labels.
- Evidence and confidence: high. On 2026-10-28 SGT the owner reported that
  25 products entered that day as shop stock were the owner's own items
  consigned to the shop. A read-only check of the hosted project the same
  day found all 25 shop-owned, quantity-tracked and active, with stock
  adjustments as their only movements, stock at one location each (one
  had none), and no sale, job line, purchase, supplier link, indent
  request or Shopify link; labels had been printed for some. Eleven had a
  cost of 0.00 or none, so their agreed amount owed starts at 0.00. After
  the migration, all 25 were reclassified in one transaction as the
  owner's admin login (RUNBOOK "Reclassifying shop stock as consigned"):
  24 consignment items received, one product with no stock changed owner
  only; a read-only check found every on-hand unchanged and no stock
  reconciliation issue. That evening the owner could not save **Edit
  terms** on one of them ("Check the highlighted fields." with nothing
  highlighted): the run had made the item ids with `md5(...)::uuid`, which
  Postgres takes but the app's `z.uuid()` checks refused (23 of 24 items;
  a read-only check against zod's rule). The app's id checks now use
  `z.guid()`, ESLint forbids `z.uuid()` in `src/`, and
  `tests/unit/consignment-forms.test.ts` "record ids made outside the app"
  failed before the change and passes after it. On 2026-10-29 the owner
  asked why an item's cost and its amount owed differ: sales and job lines
  already cost a consigned item at the amount owed (D44), but the product
  page still showed the cost entered as shop stock. Since
  `20261029000100_consigned_product_costs` the page shows the amount owed
  on the next consignment as the cost and Edit details offers no Cost for
  consigned products (`tests/db/consigned-product-costs.test.ts`).
- Workaround or containment: **Change owner** on the product page, admins
  only ([USER-GUIDE](USER-GUIDE.md#change-who-owns-a-product-admins));
  `reclassify_as_consignment` from SQL for many at once
  ([RUNBOOK](RUNBOOK.md#reclassifying-shop-stock-as-consigned)).
  It keeps the product, its P- number and its labels. A product with any
  trading history is corrected the D45 way. An agreed amount entered
  wrongly is changed with **Edit terms** on the item, with a reason,
  before the stock sells: a line already sold or on a job keeps its
  snapshot.
- Next action: the owner to confirm D162 and, with **Edit terms** on each
  item, set the amount owed on the eleven reclassified items still at
  0.00 before they sell
  ([PRODUCT question 37](PRODUCT.md#open-assumptions-and-owner-questions)).
- Revisit trigger: a product entered this way that sells or goes on a job
  before it is noticed; a request to move consigned stock back to the
  shop (the shop buying it), which D162 does not cover.
- Last checked: 2026-10-28 SGT (the production run and read-only checks
  above; `tests/db/reclassify-consignment.test.ts` in CI; the screen's
  `tests/e2e/change-owner.spec.ts`; the item-id fix and its unit test).

## R-096 — Booking emails can fail without anyone seeing

- Category: operational gap (D163). Taken from R-095 onward, the later
  entries.
- Status and owner: open, contained by retries; build agent (showing
  failed booking emails in the Admin), owner (the Resend account,
  `CRON_SECRET`, the privacy notice).
- Trigger: Resend refuses or is down, `RESEND_API_KEY` or `EMAIL_FROM` is
  unset or wrong, the Vercel cron stops running, or an address bounces.
- Impact: a shop alert or a customer's confirmation does not arrive. Each
  email is tried up to 5 times, waiting 5, 10, 15 and 20 minutes between
  attempts; after the fifth failure (about 50 minutes) it is marked failed
  in `private.appointment_notices` and nothing in the Admin shows it.
  Staff still see every booking on Today and Appointments. With email off
  the emails wait unsent and go out late once it is set. Resend accepts
  an email to a mailbox that later bounces, so a bounce is never retried
  or seen. The cron route answers anyone while `CRON_SECRET` is unset:
  a call only sends booking emails that are already due, each once, and
  never anything Postgres did not queue; with `CRON_SECRET` set (Vercel's
  cron sends it) it refuses other callers. Customers now get emails from
  the shop about their bookings, which the privacy notice should say
  ([R-016](#r-016--no-retention-or-deletion-policy-for-customer-personal-data)).
- Evidence and confidence: high for the mechanism
  (`tests/db/appointment-notices.test.ts`, `tests/unit/appointment-notices.test.ts`;
  the route's bearer check, "off" branch and 500 path in
  `tests/unit/appointment-notices-route.test.ts`);
  delivery in production is checked in
  [RUNBOOK "Booking emails"](RUNBOOK.md#booking-emails).
- Workaround or containment: RUNBOOK "Booking emails" lists failed emails
  with a read-only query and puts one back in the queue.
- Next action: show failed booking emails among Today's exceptions;
  the owner sets `CRON_SECRET` in Vercel and adds a line on booking emails
  to the public site's privacy notice.
- Revisit trigger: the first failed booking email; a customer or the shop
  saying an email did not arrive.
- Last checked: 2026-11-12 (built and tested; production setup in
  RUNBOOK).

## R-097 — One malformed integration variable stopped the whole Admin's server routes

- Category: operational incident, fixed for the shop domain.
- Status and owner: mitigated for `SHOPIFY_SHOP_DOMAIN`; build agent
  (the other strictly checked variables).
- Trigger: a server variable that `parseServerEnv` refuses is set in
  Vercel and the project is redeployed.
- Impact: on 2026-11-12 `SHOPIFY_SHOP_DOMAIN` was set to a value other
  than `<name>.myshopify.com`. After the redeploy every route that reads
  the server environment answered 500 for about 5 minutes, among them
  the booking-email cron, the Shopify webhook and the integrations cron;
  the sign-in page still loaded. Production was rolled back to the
  previous build, which restored them; queued booking emails waited and
  none were lost.
  The value had been stored as a Sensitive variable, so the owner could
  not see it and several edits did not replace it; deleting the entry and
  adding it again as a plain variable fixed it. RUNBOOK now keeps the
  shop domain plain.
- Evidence and confidence: high; the Vercel runtime log showed
  `EnvError: SHOPIFY_SHOP_DOMAIN: must be the shop's <name>.myshopify.com
  domain` on `/api/cron/appointment-notices`, `/api/cron/integrations`
  and `/api/shopify/webhooks`.
- Workaround or containment: `parseServerEnv` now drops a malformed shop
  domain and sets `SHOPIFY_SHOP_DOMAIN_INVALID`, so Shopify is off
  (webhooks answer 503 `shop_not_configured`), the rest of the Admin
  works, and the Shopify screen shows the refused value
  (`tests/unit/env.test.ts`). Stripe's variables were already checked
  this softly.
- Next action: check the remaining refused variables (`SHOPIFY_ADAPTER`
  combinations, `EMAIL_FROM`, the Supabase values) for the same failure,
  keeping a hard failure only where running without the value would be
  unsafe. After a Vercel rollback, new production builds are not put
  live until one is promoted (RUNBOOK).
- Revisit trigger: a new server variable is added to `src/lib/env.ts`.
- Last checked: 2026-11-12.

## R-098 — The public site's route list and the adventure catalogue can drift

- Category: known gap (two sources of truth, temporary).
- Status and owner: open, narrowed (2026-11-14 audit); build agent.
- Trigger: an admin edits or archives a route in the catalogue (Phase A)
  before the public site reads `public_adventures`.
- Impact: the catalogue is seeded from the public site's static list
  (`src/lib/content.ts` in georgieboys/BICII, 2026-11-13). Until the site's
  Adventures page reads the catalogue, a change made in the Admin does not
  reach bicii.sg, and a copy edit on the site does not reach the
  catalogue.
- Evidence and confidence: high; `20261113000200_adventure_catalogue.sql`
  seed, and the site's `src/app/adventures/page.tsx` reading `content.ts`.
- Workaround or containment: no adventure is sold in Phase A; the seed
  holds the same facts as the site.
- Next action: the site already reads `public_adventures`; what remains is the static fallback copy in the site's `content.ts`, which can drift from the catalogue. Remove it or mark it as a fallback only.
- Revisit trigger: the site's Adventures page reads the catalogue.
- Last checked: 2026-11-13.

## R-099 — Ride files are read by a third-party FIT library, not Garmin's SDK

- Category: dependency choice.
- Status and owner: accepted for now; owner (whether to accept Garmin's licence).
- Trigger: a rider's FIT file that the library reads wrongly or not at all;
  a vulnerability in the library.
- Impact: `fit-file-parser` (MIT, pinned 6.2.3) decodes FIT files
  (`src/lib/adventures/tracks.ts`). A misread file fails safely (the rider
  sees "could not be read" and can upload a GPX export instead); it never
  certifies anyone, because a reviewer decides. Garmin's own SDK would be
  the most complete reader, but its licence is a binding agreement with
  restrictions that BICII would accept.
- Evidence and confidence: medium; unit tests decode a FIT file built with
  the library's own encoder (`tests/unit/adventure-tracks.test.ts`), not
  yet real Garmin, Wahoo or Hammerhead exports (handoff §21.3 "Files").
- Workaround or containment: GPX is accepted too and read without any
  library; the version is pinned and older than two weeks when chosen.
- Next action: import representative real FIT files from the devices riders
  use before sales open; the owner decides on Garmin's SDK licence.
- Revisit trigger: a FIT file fails that Garmin Connect opens; a library
  advisory.
- 2026-11-14 (audit): GPX reading is now linear in the file's size whatever its shape, and each step of the adventure-work cron runs and is logged independently, so one rider's file can no longer hold up emails or the tracker feed (`tests/unit/adventure-tracks.test.ts`). The FIT library's resource use on hostile input is still unmeasured.
- Last checked: 2026-11-14.

## R-100 — The booking emails' outbox can give up on an email it never tried, or record a delivered one as failed

- Category: reliability.
- Status and owner: closed 2026-11-22 (audit A-10, A-20) by
  `20261122000700_audit_booking_notices.sql` and the sender change in
  `src/lib/appointment-notices.ts`; code.
- Trigger: Resend slow or hanging while booking emails are queued.
- Impact: `claim_appointment_notices` (D163) counts an attempt when it
  claims a row, holds the claim for 2 minutes, and the sender claims 20 rows
  in a 60-second function. When sends are slow, rows it never reached are
  claimed again and run out of attempts without a real try, and are marked
  failed; `finish_appointment_notice` accepts any run's result, and a
  success arriving after the sweep leaves the row failed. Customers can miss
  a confirmation, and nobody sees it (R-096).
- Evidence and confidence: high, from reading the SQL and the sender; not
  reproduced.
- Workaround or containment: the adventure emails (D184) use the corrected
  design: an attempt counts only when a result is recorded, claims last 5
  minutes and carry a token, unsent rows are released, a late success is
  recorded (`20261114000800_adventure_notices.sql`,
  `tests/db/adventure-notices.test.ts`).
- Next action: none. The booking emails now use the same design: an
  attempt counts only when a result is recorded, claims are counted
  separately (15 without a result is final), a claim lasts 5 minutes under
  a token and only that claim's result is recorded, a late success is
  recorded after the row was given up, and the sender claims 5 a run,
  starts no send after 40 seconds and releases the rest
  (`tests/db/appointment-notices.test.ts`,
  `tests/unit/appointment-notices.test.ts`; the database tests run in CI).
- Revisit trigger: a booking email marked failed with "No result was
  recorded after 15 claims".
- Last checked: 2026-11-22.

## R-101 — A lost or late tracker is the shop's loss unless staff recover it

- Category: business.
- Status and owner: accepted by the owner on 2026-11-14 (D185); owner.
- Trigger: a rider loses a tracker or keeps it past its return day.
- Impact: hire takes no deposit. Since D213 a late return records a fee
  (a grace day, then 20 a day) that the rider pays at the shop (R-105). A
  lost device leaves the fleet (`lost`) and its cost falls on the shop
  unless staff settle with the rider; a late one blocks later hires until
  it is back.
- Evidence and confidence: high; `return_adventure_tracker` records the
  condition and any late fee (`tests/db/tracker-hire.test.ts`,
  `tests/db/rider-terms.test.ts`).
- Workaround or containment: hire stays off until the owner turns it on
  (D186); the waiver riders sign (clause 4) says a lost or damaged tracker
  is settled with BICII.
- Next action: none for late returns; for losses, a replacement price in
  the terms if losses happen.
- Revisit trigger: the first lost tracker, or more than a handful of
  devices.
- Last checked: 2026-11-14.

## R-102 — The SPOT adapter has never read a real feed

- Category: integration.
- Status and owner: open; code, then the owner (a feed and a pilot ride).
- Trigger: the first real SPOT feed.
- Impact: the adapter follows SPOT's published feed format (field names,
  message types, the "no messages" code, sentinel coordinates, 50 a page,
  date filters) from the brief's research, not from a BICII feed. A
  difference would fail the feed visibly (Trackers → Feeds shows the
  error) or misread a field; it cannot certify anyone, because a reviewer
  decides and the rider's own recording can be uploaded instead.
- Evidence and confidence: medium; unit tests use synthetic SPOT-shaped
  JSON (`tests/unit/tracking-providers.test.ts`); the database side and the
  fake feed ran end to end on the local stack on 2026-11-14 (19 messages,
  12 attributed inside the ride window, the second call within the rate
  limit fetched nothing).
- Workaround or containment: hire is off (D186); the fake feed exercises
  everything but SPOT's wire format.
- Next action: with the first real feed, save a response (no customer data
  in the repository), compare it with the parser, and run the pilot ride
  the plan names as Phase C's release check.
- Revisit trigger: a feed error after adding the real feed.
- 2026-11-14 (audit): paging back through a full window now moves the watermark to the window's top, so a backlog cannot stall the feed, and Health shows feeds more than an hour behind (`tests/db/tracking-feed.test.ts`). Still untested against a real SPOT feed.
- Last checked: 2026-11-14.

## R-103 — Some of the handoff's acceptance checks are proven only in part

- Category: test coverage.
- Status and owner: open; code.
- Trigger: before switching on sales outside Singapore, live sharing, or
  real trackers.
- Impact: these checks have no complete test.
  - A15: every adventure date shows in Singapore time. Launch is the
    125 km route in Singapore only.
  - T02: the multi-page feed catch-up is tested piece by piece (cursor,
    watermark), not as one run across two pages.
  - S01: no test asserts that a handover creates no work order.
  - A14: the adventure staff specs use labelled controls on a phone, and
    axe-core (WCAG A/AA) found nothing on the twelve Admin adventure
    screens, on phone and tablet, on 2026-11-14 (after the tab bar was made
    opaque). There is still no keyboard-only run.
  - A01 and C06 on the public site: the signed-out buy path and the
    `?checkout=done` page have no end-to-end test there.
  - S02: not applicable, because handovers are not workshop appointments.
- Evidence and confidence: high. An audit on 2026-11-14 read every test
  against handoff §20.1–§20.5. The gaps that needed code (E02, E03, E09,
  S07, A09) were fixed with database tests (`tests/db/evidence-integrity.test.ts`).
  The §20.6 scenarios are in `tests/e2e/adventures-scenarios.spec.ts`.
- Workaround or containment: launch scope (one route, Singapore), and the
  switches stay off.
- Next action: before the first non-Singapore route, show dates in the
  route's zone with a test. Before real trackers, a two-page worker test
  using SPOT's saved response (R-102).
- Revisit trigger: any of the triggers above.
- Last checked: 2026-11-14.

## R-104 — The rider waiver has not been reviewed by a lawyer

- Category: legal.
- Status and owner: open; the owner.
- Trigger: before the first paid sale.
- Impact: the waiver (`docs/adventures/waiver-2026-11-14.md`, D215) was
  drafted without legal advice. Singapore law limits what a release can
  exclude: under the Unfair Contract Terms Act, liability for death or
  personal injury caused by negligence cannot be excluded, and other
  exclusions must be reasonable. A clause a court won't enforce protects
  nothing. The text says so (clause 7.4), but its wording, the business's
  legal name and the lost-tracker clause need a lawyer's review.
- Evidence and confidence: high that review is needed; the text is a
  reasonable starting point, not advice.
- Workaround or containment: sales stay off. A reviewed text is published
  as a new version (Settings → Adventure sales → Waiver) and chosen for
  sales; every booking keeps the version its rider signed.
- Next action: the owner has the text reviewed and publishes the result.
- Revisit trigger: any change to rides, trackers or supported dates.
- 2026-11-14: version `2026-11-14.2`, aligned with how the system works, is published and chosen at the owner's request (D239); it still needs the same review.
- Last checked: 2026-11-14.

## R-105 — Tracker late fees and lost trackers are collected by hand

- Category: money.
- Status and owner: open; the owner.
- Trigger: a tracker back after its grace day, or lost.
- Impact: BICII records the late fee (D213) and emails the rider, but
  can't charge it: there is no saved card, and riders pay at the shop. A
  rider who never comes back owes it with no way to collect online. A lost
  tracker's cost is settled by hand, with no amount in the system.
- Evidence and confidence: high; by design (D185, D213).
- Workaround or containment: owed fees show on the booking and in the
  rider's emails; an admin records each one paid or waived.
- Next action: if fees go unpaid, add a Stripe payment link for the fee
  (the balance-link pattern, D156).
- Revisit trigger: the first unpaid late fee.
- Last checked: 2026-11-14.

## R-120 — A product group can't hold two batches of one colour, or a product already sold online alone

- Category: catalogue.
- Status and owner: open; the owner.
- Trigger: a shop-bought batch arrives for a colour that is already a
  consigned product in a group (D45 keeps them separate products), or a
  product already on Shopify on its own should join a group.
- Impact: option values are unique in a group (Shopify can't show two
  "Black" variants), and a product with Shopify ids keeps its group
  (D242), so the second batch or the already-listed product stays out of
  the group, with its own page online.
- Evidence and confidence: high; by design (ADR-027).
- Workaround or containment: give the second batch a distinct value
  ("Black, shop stock") or add it once the first sells through and is
  archived under a renamed value; re-enter an already-listed product as a
  new product to group it.
- Next action: if this happens often, let a member leave its group by
  moving its Shopify variant (a Shopify-side delete and re-create).
- Revisit trigger: the first mixed-source colour or regroup request.
- Last checked: 2026-11-15.


## R-121 — A repriced build line shows only its final price

- Category: workshop money.
- Status and owner: open; the owner (process).
- Trigger: a part or labour line on a job with a build package is repriced
  (`reprice_build_line`, `fit_build_to_budget`, D248).
- Impact: the line row holds its final price and its first price
  (`unit_list_price_snapshot`); intermediate prices live only in the job's
  `line_repriced` and `build_fitted` events, so a report reading the line
  alone cannot show each step.
- Evidence and confidence: high; by design (ADR-028).
- Workaround or containment: the timeline lists every repricing with the
  before and after price.
- Next action: none unless a report needs the steps.
- Revisit trigger: a request to report build discounts over time.
- Last checked: 2026-11-17.

## R-122 — Online build orders: refunds, and orders not yet on a job

- Category: workshop money, Shopify.
- Status and owner: open; the owner (process), the build agent (code).
- Trigger: a customer who paid for a full build on Shopify is refunded or
  cancels, or an order's build order waits for a job.
- Impact: a Shopify refund of a package line is recorded on the order's
  sale (D85, D256): on a frame-and-build order it is capped at the sale
  total and lowers the frame's sales figures for money that was never a
  sale, while the build order still counts as paid on the job; on an order
  with only a package (a sale with no lines) it is "refund not allocated".
  A build order not yet linked to a job is money held that no job-based
  report lists; `payment_issues` does not flag Shopify money on a cancelled
  job.
- Evidence and confidence: high; by design for this step (ADR-028
  amendment).
- Workaround or containment: link each build order to its job when the
  customer books (the job's Build card lists those waiting); for a
  refunded build, take the package off the job and settle the order in
  Shopify; check unlinked orders on any job's Build card.
- Next action: a Build orders list with an unlink and refund path, and the
  build orders in the payment summary.
- Revisit trigger: the first refunded or cancelled online build.
- Last checked: 2026-11-17.

## R-123 — An own-frame build is paid before the frame is inspected

- Category: workshop money, Shopify, customer promise.
- Status and owner: open; the owner (the promise), the build agent (code).
- Trigger: a customer buys a full build on Shopify with "My own prepared
  frame (inspected first)" (D257), and the inspection finds the build
  can't be made to work on that frame.
- Impact: the customer has paid in full for a build BICII won't do. The
  product description says the frame is accepted only after an inspection
  and frame work is quoted separately, but not what happens to the money if
  the frame is refused; that is the owner's promise to make. A refund then
  follows R-122's path.
- Evidence and confidence: high; the option sells before the inspection by
  design.
- Workaround or containment: the job's Build card tells staff linking an
  own-frame order to inspect first; refund in Shopify and settle the job as
  in R-122.
- Next action: the owner decides the wording for a refused frame (for
  example a full refund), and it goes into the product description. On
  2026-11-20 the owner chose to decide later; until then a refused frame is
  settled case by case.
- Revisit trigger: the first own-frame order, or the owner's wording.
- Last checked: 2026-11-20.

## R-124 — A donor-bike option priced from a service that changes later

- Category: workshop money, Shopify.
- Status and owner: open; the build agent.
- Trigger: the donor service's price changes, or a package's donor service
  is cleared, after the package was pushed (D257, D258).
- Impact: Shopify keeps selling the donor variant at the old price until an
  admin presses Update on Shopify. An order is split at the donor amount
  that was pushed (`shopify_donor_amount`), so the job still adds up to
  what was paid, but the strip line uses that amount, not the service's new
  price. A donor variant still on Shopify after its package's donor service
  was cleared records orders without a service, and linking them refuses
  (`build_order_donor_service_missing`).
- Evidence and confidence: high; by design.
- Workaround or containment: after changing the donor service or its
  price, press Update on Shopify on each full build.
- Next action: queue a package re-push when its donor service changes.
- Revisit trigger: the first change to the strip's price.
- Last checked: 2026-11-20.

## R-130 — BICII replaces the tags of the products it made on Shopify

- Category: Shopify.
- Status and owner: open, accepted; the owner (process), the build agent
  (code).
- Trigger: someone adds a tag in Shopify to a product BICII put there (for
  a tag-based collection or a feed), or a frame's grade tag is used in a
  storefront tag URL.
- Impact: since D260 the sync sends a BICII-made product's tags with every
  push ("Grade B+" on a graded frame, none otherwise), so a tag added in
  Shopify is removed on the product's next sync, and the product drops out
  of a collection built on it. Since 2026-12-24 that is the next change of
  the product itself or Sync now: a stock change sends only the price and
  the quantity (D87). Shopify's tag handles drop "+", so "Grade
  B", "Grade B+" and "Grade B++" share the handle `grade-b`: an exact-value
  collection condition or filter tells them apart, a legacy tag URL does
  not. A grouped product's grade is not on Shopify at all (its listing is
  the group's).
- Evidence and confidence: high, by design (ADR-029 amendment). When it
  shipped, none of the 8 products on the storefront had tags; drafts were
  not checked from the storefront.
- Workaround or containment: tag BICII-made products only through BICII;
  build collections on product type or exact tag values.
- Next action: if Shopify-side tags are wanted, change the push to add and
  remove only "Grade …" tags (tagsAdd/tagsRemove) instead of replacing the
  list.
- Revisit trigger: the first tag-based collection or feed.
- Last checked: 2026-11-20.

## R-131 — An online order placed with someone else's email joins their account

- Category: Public site, Shopify.
- Status and owner: open, accepted; the owner (decision D263), the build
  agent (code).
- Trigger: someone checks out on the Store with an email that belongs to
  another person who has a verified login on bicii.sg.
- Impact: the order shows under that person's Purchases (items, amount,
  date) and, if neither side was linked, the buyer's Shopify customer is
  linked to them, so the buyer's later orders attach to them too until an
  admin corrects the link.
- Evidence and confidence: high, by design (D263). Shopify already emails
  the receipt to the same address, so the account shows nothing the
  address's owner does not already receive.
- Workaround or containment: the link is audited ("Matched by verified
  email (D263)"). An admin undoes it with **Unlink…** on the Customer card
  of any of that Shopify customer's orders (More → Shopify → Events;
  `unlink_shopify_customer`, reason required, audited `customer_unlinked`;
  `20261122001700_quick_audit_fixes`), and can then link the right
  customer. After an unlink the pair is never matched by email again, and
  the orders recorded for the wrong person while the link stood leave
  their Purchases (they keep `sales.customer_id` on the staff side, since
  sales are immutable). This record first said an admin could "see it
  under More → Shopify and relink"; that was wrong until this change: no
  in-app unlink or relink existed (`link_shopify_customer` refuses a
  customer who already has another id), so the only correction was SQL on
  production.
- Still open: nothing tells staff that a match was made by email, so a
  wrong one is found only when someone reports it; until it is unlinked
  the other person sees the buyer's orders. After the unlink, none of
  that Shopify customer's orders show in their account, by link or by
  email. The unlink is proved by `tests/db/account-purchases.test.ts`
  (CI); not exercised on the hosted project.
- Confirm email: D263 trusts a login's confirmed email, which proves
  control of the mailbox only while Auth's "Confirm email" is on. The
  owner confirmed it on in production on 2026-11-22; the RUNBOOK now
  requires it. Still open (audit A-07): whether a password sign-up made
  in someone's name before they first sign in with a code stays usable
  after they confirm the address; untested on hosted Auth.
- Next action: none unless it happens; if it does, add a staff-visible
  flag on matched links.
- Revisit trigger: the first wrong match reported.
- Last checked: 2026-11-22.


## R-132 — Stock received on use can be wrong until a manager checks it

- Category: Consignment, jobs, counter sales.
- Status and owner: open, accepted; the owner (decisions D267, D268), the
  build agent (code).
- Trigger: a mechanic or the counter uses a consigned part BICII holds too
  little of; the missing quantity is received from the product's latest
  consignor at its last amount owed, else half the price
  (`private.receive_for_use`).
- Impact: the consignor or the amount owed can be wrong (a product with two
  consignors, or a never-consigned product whose fair payout is not half
  its price). The line's payout snapshot is taken when it is used, so a
  later correction must be a settlement adjustment, not a rewrite; that
  adjustment is not built yet (no settlement exists in production).
- Evidence and confidence: high, by design. 122 of 155 products had no
  consignment received on 2026-11-23, so most first uses go this way.
- Workaround or containment: every such item is flagged
  `received_on_use` and listed on Consignment ("Received on use · to
  check") until a manager presses **Looks right**.
- Still open: the settlement adjustment for a wrong amount; the list does
  not show the amount owed (column-gated, D48), only the item page does;
  `receive_for_use` locks the consignor after the stock lock, so a use
  racing a consignor being archived can deadlock (one transaction aborts
  and is retried by the user). Counter sales still refuse a named
  consignment that went meanwhile (`consignment_item_not_active`) and a
  backdated sale whose only covering stock arrived later
  (`sale_before_stock`, D55); the sale sheet's note counts only the picked
  consignment, so it can say stock will be received when another
  consignment covers it.

## R-133 — Keep-moving changes that move totals or wait on an admin

- Category: Jobs, payments.
- Status and owner: open, accepted; the owner (D269–D271), the build agent.
- Trigger and impact:
  - D271: a discount on a job completed on an earlier shop day reopens and
    completes it again, so its sales move to today's shop day (the sheet
    says so). Overpayment after a discount is shown, not refunded.
  - D270: counter payments recorded by mechanics wait for an admin's or
    manager's **Looks right**; since D272 admins and managers both void
    and review (`20261123000600`), and a manager's own payment is not
    reviewed by anyone.
  - D269: a line added to a job completed on an earlier day goes on a
    follow-up job; if the follow-up can't be made (archived customer or
    bike, or the bike changed owner) the add is refused. Voiding a line on
    a completed job still needs a reopen.
- Evidence and confidence: high, from the reviews of PRs #126–#130.
- Workaround or containment: the sheets say what will happen before it
  does; review lists on Today.
- Still open: whether managers may review and void counter payments;
  whether a discount should go on a follow-up instead of moving totals.

## R-134 — Stripe fees borne by Cult Commons: what is left out

- Category: Payments, reporting.
- Status and owner: open, accepted; the owner (D273), the build agent.
- Trigger and impact:
  - Dispute (chargeback) fees are not read or recorded (no
    `charge.dispute.*` event is subscribed, R-089); a dispute's fee stays
    with BICII and Cult Commons is overstated by it.
  - Card-terminal fees on counter payments are not Stripe fees BICII can
    read: those payments' jobs keep their gross Cult Commons. (Shopify
    Payments fees are no longer out of scope: D274 deducts them, R-135.)
  - The backfill restates past days: every completed job paid through
    Stripe loses its fees from Cult Commons on its completion day once the
    sweep reads them (production held 3 Stripe payments on 2026-11-24, 1
    paid, 2 refunded). Until then the job and the period are flagged
    provisional.
  - The read needs the restricted key's **Balance: Read** (`balance_read`,
    RUNBOOK "Stripe: restricted key"); without it every fee stays pending
    and the cron reports `permission: true`. Payments are not affected.
  - A fee Stripe charged in another currency than SGD is not recorded; the
    payment stays pending and Exceptions says so (engineering).
  - Test-mode payments are swept only by a test key and live ones by a
    live key; a payment in the other mode stays pending. It keeps its job's
    `stripe_fee_pending_count` above 0, so the job, its day and Reports
    stay "Provisional" and Exceptions keeps the "fee not read" warning,
    which *Check with Stripe* cannot clear (the live key does not know a
    test session). The database does not store which mode the deployment
    runs in, so the pending count cannot filter on it; inferring it from
    the newest payment would hide live payments whenever a test-mode
    payment is created against the same database. Production held only
    live payments on 2026-11-24. Next action, if one appears: the owner
    decides whether other-mode payments leave the fee rule (a stored
    running mode, or marking the payment), and engineering adds it with a
    DB test.
- Evidence and confidence: high, from the build (`20261124000100`,
  `tests/db/stripe-fees.test.ts`); the restricted-key permission is from
  Stripe's permissions reference (`GET /v1/balance_transactions/{id}` →
  `balance_read`); that the same permission covers the expansion is
  inferred, not tried against a live key.
- Workaround or containment: provisional notes on the job and Reports; the
  Exceptions warning a day after payment; *Check with Stripe* reads a fee
  on demand.
- Still open: whether dispute fees should come off Cult Commons once
  disputes are recorded; card-terminal fees and adventures stay out.

## R-135 — Shopify Payments fees: what is unverified or left out

- Category: Shopify, reporting.
- Status and owner: open, accepted; the owner (D274), the build agent.
- Trigger and impact:
  - **The GST reading is unverified.** BICII takes `TransactionFee.amount`
    as the fee less GST and `taxAmount` as the GST on it (Shopify's
    documentation does not say whether `amount` includes the tax). If
    `amount` includes it, Cult Commons is understated by the GST. Both are
    stored raw (`shopify_sale_fees.fee_ex_tax`, `fee_tax`), so a fix is a
    view change. Next action: compare one real Singapore order's read with
    the Shopify Payments transactions CSV and the monthly invoice (GST
    column) before calling the figures final.
  - **Timing.** Nobody documents when `fees` is filled after `orders/paid`;
    a Shopify Payments charge with no fees yet is pending and read again
    (5 minutes doubling, at most a day, 20 tries, then an admin exception).
  - **The scopes and the app version.** The read needs `read_orders`
    (documented, but whether the live app version has it is not checked,
    R-047) and `read_all_orders` for orders older than 60 days. Until a
    new version with both is released and approved (**Update** in the
    store), every read is refused: the sweep stops, each sale stays
    pending, and a day on, admins see "Shopify refused to show this sale's
    order… Check the Shopify app has the read_orders and read_all_orders
    scopes". Sales within 60 days are read first, so an old order refused
    for lack of `read_all_orders` alone never holds back recent ones.
    Sales are never blocked.
  - **Orders with 100 or more transactions** are refused by the read (it
    asks for 100 and a fee row is never corrected), so such a sale stays
    pending and becomes an admin exception; none is expected at BICII's
    volumes.
  - **The live adapter has never run against a real store** (R-011,
    R-047): the query and the shape are from Shopify's reference, tried
    only against the fake.
  - **History is restated.** Every online sale that is not voided is
    pending until the sweep reads its order (5 a run); past days' Cult
    Commons go down as fees are read. Whether production has online sales
    was not checked.
  - **A dismissed order recorded by hand** (G3) is a retail sale with no
    Shopify order: its Shopify fee is never read, and BICII bears it.
  - **An order changed after payment** (G6): a later charge or capture
    has its own fee; the fee row is written once per sale and never re-read,
    so a later fee is BICII's.
  - **Rounding of the split.** A build order's share is truncated to the
    cent, so the sale's remainder may carry a cent more.
- Evidence and confidence: medium; from the build (`20261125000100`,
  `tests/db/shopify-fees.test.ts`) and Shopify's 2026-10 reference for
  `OrderTransaction.fees` and the access scopes; nothing tried against a
  live store.
- Workaround or containment: provisional notes on the sale, the job,
  Today and Reports; the exception for admins; the raw fee and tax kept.
- Still open: the GST reading; whether a later charge should be re-read.

## R-136 — The Admin inside the Shopify admin: what framing loosens

- Category: security, Shopify.
- Status and owner: open, accepted; the owner (D275), the build agent.
- Trigger and impact:
  - **Clickjacking surface.** Before D275 nobody could frame the Admin
    (`X-Frame-Options: DENY`; the CSP's `frame-ancestors 'none'` was only
    Report-Only, so XFO was the only guard). Now the enforced
    `frame-ancestors` names the Admin, `https://admin.shopify.com` and the
    shop's own `https://<SHOPIFY_SHOP_DOMAIN>`, so a page inside the
    Shopify admin can frame it. Anyone who can run code there already has
    Shopify admin access to the store (trusted). A malformed or missing
    `SHOPIFY_SHOP_DOMAIN` at build time leaves `admin.shopify.com` only.
    The domain is read when the app builds: a changed shop needs a
    redeploy. Customer pages (`/quote/…`, `/pay/…`) stay unframeable.
  - **SameSite=None removes the browser's implicit CSRF guard.** On Vercel
    the session cookies are `SameSite=None; Secure; Partitioned`, so a
    cross-site request to the Admin carries them. What still holds: Server
    Actions are POSTs whose Origin Next compares with the Host (inside the
    frame the document's origin is the Admin's, so its own actions pass;
    another site's fail); the cookie-authenticated Route Handlers
    (`/reports/export`, `/api/labels/[jobId]/pdf`) are read-only GETs whose
    responses another origin cannot read; no page or layout calls a
    mutating RPC while rendering (checked 2026-11-27 by searching
    `src/app` for mutating calls). The webhooks, the cron and the
    adventure checkout do not use the session cookie. A future
    cookie-authenticated Route Handler that changes state must check
    Origin itself.
  - **Partitioned session.** A partitioned cookie is keyed by the top-level
    site: the session inside Shopify and the one at the Admin's own address
    are separate, so staff sign in once in each, and signing out in one
    leaves the other. The cookie's name changed to `bicii-auth-token`
    (a browser keeps a partitioned and an unpartitioned cookie of one name
    side by side, and the server and the browser client would read
    different ones). On Vercel `src/proxy.ts` carries a session found only
    under the old `sb-<project>-auth-token` name to the new one and
    expires the old cookies, so the deploy signs nobody out at the Admin's
    own address (`tests/unit/proxy-session-cookies.test.ts`; not tried on
    a deploy).
  - **Browsers.** Chrome, Edge and Firefox accept a partitioned cookie in
    a cross-site frame. Whether Safari keeps the session inside the frame
    is not verified; if sign-in does not stick there, open the Admin at its
    own address.
  - **Stripe.** Stripe Checkout refuses to be framed. Only the customer's
    quote and payment pages navigate to it, and they are never in the
    frame; staff links to Stripe and to customer pages already open a new
    tab (`target="_blank"`). Not tried inside the frame.
  - **Camera scanner.** A cross-origin frame gets the camera only when the
    parent's `<iframe>` delegates it (`allow="camera"`); Shopify's admin
    frame is not BICII's to change, and the Admin's
    `Permissions-Policy: camera=(self)` cannot grant it. The scanner may
    not work embedded: type the code, or open the Admin at its own address.
    When the frame blocks it, the scanner says so (`cameraMessage`,
    `tests/unit/camera.test.ts`) instead of the Safari settings advice.
  - **New tabs.** A new top-level tab is outside the Shopify partition, so
    it does not carry the frame's session. Export CSV drops
    `target="_blank"` when framed (`src/lib/framed.ts`): the export is an
    attachment, so it downloads in place with the frame's session. A
    label's **Open PDF** (`/api/labels/[jobId]/pdf`, served inline) still
    opens a new tab, which asks for a sign-in once at the Admin's own
    address. Not tried inside the frame.
  - **App Bridge.** The Admin does not load Shopify App Bridge. Whether the
    Shopify admin shows a custom app's page without it, or waits on it, is
    not verified against the live store.
  - **The rest of the CSP is still Report-Only** (audit A-25):
    frame-ancestors is the only enforced directive.
- Evidence and confidence: medium; from the build
  (`tests/unit/csp-header.test.ts`, `tests/unit/customer-headers.test.ts`,
  `tests/unit/cookie-options.test.ts`,
  `tests/unit/proxy-session-cookies.test.ts`) and the installed `@supabase/ssr`
  0.12.7 and `cookie` 1.x (which serialize `partitioned`); nothing tried
  inside the live Shopify admin.
- Workaround or containment: open the Admin at its own address (the
  scanner, Safari, anything that misbehaves in the frame).
- Still open: a check inside the live store (sign-in, a Server Action,
  photo upload, realtime, the scanner) after the deploy.

## R-137 — Month-end payouts: what is derived live and left out

- Category: money, scope.
- Status and owner: open, accepted; the owner (D276, D277, D278), the build agent.
- Trigger and impact:
  - **Live restatement after payment.** What is owed (service pay, Cult
    Commons, the reserve) is derived from the Reports rows each time
    Payouts is read, never stored. A job reopened, a sale back-dated or a
    fee read late changes a month that was already paid, as it changes
    Reports (D100–D105). The payments stay as recorded, so that month then
    shows an outstanding amount or "Over by $x", and the next month
    carries it ("Still owed from earlier months" or "Paid ahead by").
  - **Labour recorded after paying restates pay.** Under the owner's
    amendment (2026-11-28) the month's ad hoc labour comes out of the
    other service revenue before it tops the mechanic up, so labour
    recorded (or reversed) after the mechanic was paid lowers (or raises)
    that month's pay. The card then shows "Over by $x" (overpaid), never
    refused (`tests/db/payouts.test.ts` "labour recorded after the
    mechanic was paid").
  - **The reserve account can go negative.** Since D278 the reserve has
    its own account: the month's transfer due (own + other − pay) is moved
    there, and ad hoc labour is paid from it, never refused. Its balance
    (Σ transfers − Σ labour) reads "Reserve overdrawn by $x" while
    transfers lag behind the labour, or when a month's labour is more than
    its other service and earlier transfers do not cover it (operator
    first). Labour recorded after the month's transfer raises
    that month's transfer due (by the pay it lowers), so the reserve then
    shows an outstanding amount to move. The due is never below 0 unless a
    month's service after Cult Commons is negative (`tests/db/payouts.test.ts` "D278").
  - **Several mechanics.** With more than one mechanic on pay (not
    expected), the other revenue tops them up in staff-name order (build
    default).
  - **Lead-mechanic attribution** (confirmed by the owner 2026-12-17,
    with build-package labour counting as service). A job's whole service revenue counts
    for its lead mechanic (`work_order_assignments` role lead, as the
    Mechanic breakdown on Reports); work by a second mechanic on the same
    job is not split. A job with no lead counts as other service: it pays
    labour, tops the mechanic up, and the rest goes to the reserve.
  - **Tracking start.** Carry-over and the reserve balance count from the
    first month of the earliest pay rule (build default); payouts never
    move it, reversed or not (`tests/db/payouts.test.ts` "where tracking
    starts"). A pay rule dated back to an earlier month deliberately
    brings that month's Cult Commons and reserve in too; the Service pay
    card states the start month. With no pay rule at all, the earliest
    non-reversed payout's month stands in.
  - **Carry-over is paid month by month.** Record payment fills in the
    month on screen only; "Still owed from earlier months" links to the
    earliest month still owed, and Total to transfer counts it until it is
    paid there.
  - **Visibility (D277).** Payouts stays admin-only. Every active staff
    member opens **My pay**, which shows only their own service pay row
    and the service pay recorded to them, through `my_service_pay`
    (`private.require_staff()`; their own staff row only). It reads the
    same `private.service_pay_figures` as `payout_summary`, so the figures
    agree; what it leaves out is Cult Commons, consignors, the reserve,
    other mechanics, ad hoc labour payees and the totals. Their own pay
    still reveals, by the formula, roughly what the other service after
    labour came to in a month they were topped up: an accepted
    consequence of showing them the top-up. A manager still sees the
    consignor balances on Consignment as before.
  - **Not payroll.** SPEC lists payroll as out of scope. D276 records what
    is owed and paid at month end. It does not cover tax, CPF, payslips,
    leave or employment terms, and the cap is the owner's rule, not a
    salary.
- Evidence: `tests/db/payouts.test.ts` (restatement follows the jobs; a
  negative reserve; a job led by nobody as other service; labour after
  paying; the D278 transfers, carry-over and total; D277's own row equal
  to `payout_summary`, own payouts only, no rule nothing; access).
- Workaround or containment: a past month that changed shows an
  outstanding or "Over by" amount on Payouts. Pay the difference or let
  the carry-over absorb it.
- Still open: the tracking start and the staff-name order for several
  mechanics remain build defaults (PLAN D276); the owner answered the rest
  on 2026-12-17 (D277, D278).

## R-138 — Shop suggestions: stored free text from signed-in visitors

- Category: privacy, abuse, scope.
- Status and owner: open, accepted; the owner (D127), the build agent.
- Trigger and impact:
  - **Personal data in free text.** A suggestion's shop name and details
    (up to 2,000 characters) are whatever the visitor typed: they may name
    people, give phone numbers or addresses, or describe a shop's staff.
    Each row also keeps the submitter's login, so staff see their customer
    record (when they have one) and email. No retention or deletion rule
    exists for suggestions, as for other customer data
    ([R-016](#r-016--no-retention-or-deletion-policy-for-customer-personal-data));
    a deleted login takes its suggestions with it (`on delete cascade`).
  - **Abuse.** Spam, insults or false claims about a shop can be sent by
    anyone who can sign in, and signing in only needs an email address
    (D120). The text is shown to staff as plain text (React escapes it;
    links are not made clickable), never on the site.
  - **Nothing checks the claims.** A correction can be wrong or made in
    bad faith (a rival shop "closing" a listing). Only a person's review
    stands between a suggestion and the directory.
- Mitigations: submitting needs a signed-in account (42501
  `not_signed_in`); at most 10 per login in 24 hours (P0001
  `shop_suggestion_limit`, under a per-login lock) and fixed field limits
  (`shop_suggestion_invalid`); the table is in `private` with RLS on and no
  grants, so nobody reads it except admins and managers through
  `list_shop_suggestions`; mechanics do not see it; staff review every
  suggestion and nothing is published automatically: the directory
  changes only when someone edits the public site's content.
- Evidence: `tests/db/shop-suggestions.test.ts` (not signed in, anon has no
  EXECUTE, each validation rule, the limit and its 24-hour window, no
  direct table access for customers, staff or anon, listing and review by
  admins and managers only); `tests/fixtures/api-surface.ts`.
- Workaround or containment: dismiss abusive or wrong suggestions; to
  remove one entirely, an admin deletes the row in the database (no
  screen), as for other customer data under R-016.
- Still open: a retention period for done and dismissed suggestions; the
  10-in-24-hours limit, the field limits and the review roles are build
  defaults (PLAN D127); a login can make several accounts with several
  email addresses, which the per-login limit does not stop.

## R-139 — A red CI run on `main` holds back the database migrations

- Category: operational gap.
- Status and owner: mitigated by `watch-main.yml` (built 2026-12-24); the
  build agent, and the owner for the setting named last.
- Trigger: the CI run for a push to `main` ends in anything but success: a
  failure, a test over its time limit, a cancelled run.
- Impact: Vercel deploys the merged Admin on its own, while `migrate.yml`
  waits for a green CI run and otherwise shows only as "skipped". The live
  Admin then runs without its newest migrations until a later CI run on
  `main` is green. Nothing told anybody before the watcher.
- Evidence (GitHub, read 2026-12-24): of 138 CI runs for a push to `main`,
  127 succeeded, 6 were cancelled and 5 failed, from 2026-11-21 to
  2026-11-23, each because one unit test went over its 5 s limit
  (`tests/unit/paging.test.ts`, which has had 20 s since d9c25c1). All five
  migration runs were skipped and no issue existed. One of the five merges
  (bcc8305) carried two migrations: its production deployment was created
  at 00:42 UTC on 2026-11-22 and they were applied at 00:50, after the next
  merge's CI run. Without that merge they would have gone on waiting.
- Workaround or containment: `.github/workflows/watch-main.yml` opens an
  issue naming the run, or comments on the open one, when a CI run for a
  push to `main` or a nightly E2E run ends in anything but success, and
  [RUNBOOK "CI"](RUNBOOK.md#ci) says to re-run it. Every app change is
  meant to tolerate the previous schema (the default rule); that is meant
  for minutes, not for a wait nobody knows about.
- Still open: the watcher's conditions and script were checked outside
  GitHub only; it runs from `main`, so its first real run comes after the
  merge. The owner can make Vercel wait for the migrations instead, by
  requiring the `db push` check in its Deployment Checks
  ([RUNBOOK](RUNBOOK.md#from-github-actions-the-hosted-project)).

## R-140 — Every push of a whole product sends its photos to Shopify again

- Category: Shopify, efficiency; unverified against a real store.
- Status and owner: open; the build agent (the check and the change), the
  owner (a test store).
- Trigger: any push of the whole product: its price, name, description,
  frame grade, photos, status or group changed, Sync now, or the push after
  a failure. Not a stock change since 2026-12-24 (only the price and the
  quantity are sent, D87).
- Impact: `productSet` gets every public photo as a file with an
  `originalSource` address (`graphql-admin.ts`, up to 20 for a frame).
  Shopify's documentation names an existing file by its id, which BICII
  does not store, and an address is for a new one; it does not say what the
  same address sent again does. So a changed price may make Shopify fetch
  and store every photo again: copies can pile up in the store's Files, and
  photos may be missing from the listing while they are processed. No wrong
  price, stock or order can follow from it.
- Evidence and confidence: high that every photo is sent each time (the
  code); low on what Shopify does with it. On 2026-11-20 three frames with
  12, 20 and 20 photos were pushed again and their product data showed none
  twice; the store's Files and the moments after a push were not looked at.
- Workaround or containment: none needed so far; unused copies can be
  deleted in Shopify under Content → Files.
- Next action: on a test store, press Sync now twice on a product with
  photos and compare its media ids and the Files list. If they change, keep
  a hash of the photo list with the sync state (one column) and leave
  `files` out of a push while it is the same, after checking there that a
  push without it keeps the photos.
- Revisit trigger: a test store is connected (R-011, R-047); photos missing
  or doubled in the online shop.
- Last checked: 2026-12-24 (the code and Shopify's documentation; nothing
  tried on a store).

## R-141 — The parts of a screen share one time limit

- Category: reliability trade-off.
- Status and owner: open, accepted; the build agent
  ([ADR-031](decisions/ADR-031-one-read-per-screen.md)).
- Trigger: one part of a page's document runs into the database's time limit
  for a request (8 seconds for signed-in staff on the hosted project, read
  2026-12-24).
- Impact: on Today the list it ran out in and those after it say "Couldn't
  load this. Refresh the page to try again." (To pay, My pay, the Reorder
  link and the exceptions count hide); the lists before it and the figures
  above them, a request of their own, still show. The job page says that
  the payments couldn't be loaded, in their place and beside Collected, or
  shows without the memo of unfitted parts or the suggested consignor, when
  it happens in one of those, which are read last. Anywhere
  else in a record page's document (job, product, unit, consigned item,
  order) the page shows the error screen with "Try again". Before 2026-12-24
  each part had the limit to itself, and took part of the page's 10 to 36
  requests to get it.
- Why accepted: the parts together now take a fraction of what one of them
  took before (hosted: the job page about 95 ms in all; a year's data on an
  overloaded laptop: `today_dashboard` 1.2 to 2.1 s, down from 38 s), and an
  ordinary error in a part that may fail alone is still contained to it.
- Evidence: `tests/db/today-lists.test.ts` and `job-page.test.ts`: a part
  whose relation cannot be read, and one that runs out of a two-second limit,
  come back as `{"error": …}` with what was read before them.
- Next action: if a page's own read is ever seen above two seconds in the
  API's logs, give its slowest part a call of its own.

## R-142 — A lost connection has not been tried on a real iPhone

- Category: unverified behaviour.
- Status and owner: open; the build agent, then whoever is at the shop with
  an iPhone and the counter's iPad.
- Trigger: Wi-Fi drops, or a phone or iPad wakes before its Wi-Fi does.
- Impact: in Chromium and in WebKit, the engine of Safari, the page stays,
  says "No connection", and what was tapped opens when it is back
  ([DESIGN](DESIGN.md#app-shell-srccomponentsshell),
  `ServiceWorkerRegistration`). Safari on an iPhone ends a service worker sooner than
  Chrome does, after a time Apple does not state. If it ends one that is
  still asking for a page, Next loads the page afresh: staff see the small
  "No connection" page instead, and photos not sent yet are gone. The phone's
  back-swipe with a sheet open leaves the record too, since Safari does not
  tell a page about it; a note being typed is kept, other forms are not.
- Evidence: `tests/e2e/connection.spec.ts` (Chromium and WebKit, phone and
  iPad sizes, the connection really cut by `tests/e2e/cable.ts`); nothing on
  a real device.
- Workaround or containment: a photo that could not be sent stands in the
  header as "1 photo not saved" on every screen until it is.
- Next action: on the shop's iPhone and iPad, installed on the Home Screen,
  turn Wi-Fi and mobile data off, tap another tab, wait a minute, and turn
  them on again; then leave the iPad asleep for ten minutes and wake it on
  Today.
- Last checked: 2026-12-24.

## R-143 — A count saved in the same moment as a sale is off by that sale

- Category: concurrency.
- Status and owner: accepted for now; the build agent.
- Trigger: somebody saves a count (Adjust stock, **Counted**) or presses
  **Count it in** in the fraction of a second in which the same item is sold,
  used on a job or counted elsewhere.
- Impact: `adjust_stock` records a difference, not a number. The sheet's own
  number is compared with the database just before the difference is sent, and
  an overtaken count is not recorded; a change after that comparison still
  slips through, and the shelf then says one item too many or too few. Two
  people pressing **Count it in** for the same item can both add it.
- Evidence: `adjustStock` and `countIn` in `src/lib/domain/inventory.ts` and
  `src/lib/domain/sales.ts`: the read and the change are two requests.
- Workaround or containment: the message after a count says the number the
  database has now, and "Stock moved as you saved, so this isn't the 12 you
  counted. Count it again." where it differs. Every change is on **Stock
  movements** with its reason.
- Next action: if it ever happens, give `adjust_stock` the number the count
  started from, so the database refuses it in the same transaction.
- Last checked: 2026-12-25.

## R-144 — Small faults left by the audit of December 2026

- Category: usability; none of them changes a figure, an access rule or stock,
  but for the late fee on a lost tracker (under Adventures), which is waived by
  hand.
- Status and owner: open, none urgent; the build agent takes one when it works
  on that screen anyway.
- Trigger and impact, by place:
  - **Search.** The results page and Labels' search need a number's zeros
    (`B-000007`); the search at the top also reads `B-7`.
  - **Jobs.** The list says "Approved, to fit" for a part that must still be
    ordered. A job page that stands open does not show a customer's answer
    until it is loaded again. When two people press **Take this job** in the
    same second, the later one leads.
  - **Check in.** The browser's Back button leaves it; what was filled in waits
    as a draft. A phone number is not compared with archived customers.
  - **Sales.** When a colleague took the stock meanwhile, the sale is refused
    without naming the line. The **Restocked** badge in the list does not count
    counted stock that was put back; the sale's own page shows it.
  - **Consignment.** A returned item's page still offers the camera.
  - **Money.** On Today, **Pay owners** stands under a total that already
    includes it. Giving back part of a counter payment takes two steps: the
    whole payment as given back, then the part kept as a new one (D161d).
  - **Adventures.** The eight sections fill two to three rows on a phone, and
    each is titled "Adventures". The figures under Health in its settings are
    links of 17px, 24px apart. A tracker taken back as **Lost** after its grace
    day is also charged the daily late fee, and its rider is thanked for
    bringing it back; D213 settles a lost one by hand, so waive the fee on the
    booking. **Add staff** on a date also lists who may not be put on it; the
    refusal says which permission they need.
  - **Keyboard.** When saving removes the button that opened a sheet, the focus
    goes to the top of the page.
- Evidence: the audit's walks of 2026-12-24 and 2026-12-25, each point read in
  the code on the date below.
- Workaround or containment: type the whole number; load the page again; the
  user guide says who may do what.
- Next action: fix the points of a screen with the next change to it, and take
  them off this list.
- Last checked: 2026-12-25.
