# BICII Admin — Runbook

Owner: Abhishek Cherian George. Audience: technical operator. Last
exercised, per section (as of 2026-10-12):

- Hosted sections, on the production project (there is no staging
  project, [R-001](RISKS.md#r-001--nothing-is-deployed)):
  - Applying migrations: first 2026-10-12, `migrate.yml` run 10 from
    GitHub Actions, 56 files; last 2026-10-19 SGT, run 20
    (`20261019000100`; 75 in all); the CLI from a
    workstation never.
  - Creating the first admin: 2026-10-12. The login was created through
    Auth's admin API without a password (the dashboard's step 1
    equivalent), then step 2's SQL returned one admin row, then the owner
    signed in with a code.
  - Vercel environment setup: 2026-10-06 (project linked, deploys `main`)
    and 2026-10-12 (the service-role key added, production redeployed).
  - Hosted Supabase projects, step 2 (Auth): only SMTP, 2026-10-12
    (Resend, its test sender until the shop's domain is verified,
    [R-039](RISKS.md#r-039--hosted-email-delivery-and-auth-settings-are-unverified));
    the templates, OTP settings, rate limits and URL configuration were
    not checked against this page.
  - Hosted Supabase projects, step 4 (Data API): missed at go-live and
    set on 2026-10-12 after Inventory failed with a 500 (`reporting` was
    not exposed, so `product_stock` answered 406 `PGRST106`); exposed
    schemas are now `public`, `graphql_public` and `reporting`, checked
    with an anon request to `reporting.public_items` (200). The pre-deploy password reset was not
    needed: the project's only login never had a known password
    ([R-035](RISKS.md#r-035--logins-created-before-email-codes-keep-a-known-password-until-the-pre-deploy-reset)).
  - Rotating keys and passwords, Shopify: never.
- Local Supabase with Docker (Supabase CLI): exercised 2026-11-13 on the
  owner's Mac (Colima): `npx supabase@2.119.0 start` applied all 80
  migrations and the seed; `scripts/dev-local.sh` served the Admin against
  it (Adventures screens checked by hand).
- The camera scanner on phones and iPads: not exercised (no LAN device
  test, no HTTPS dev server, no flag); `tests/e2e/scan.spec.ts` covers
  scanning on localhost with a stubbed camera and manual entry.
- Appointments: schedule before go-live: not run as a go-live procedure;
  its screens are exercised by `tests/e2e/appointment-settings.spec.ts`.
- Purchasing: suppliers and reorder points before go-live: not run as a
  go-live procedure; its screens are exercised by
  `tests/e2e/purchasing.spec.ts`.
- Labels (the QR address, label printers): the address and printing are
  exercised on localhost by `tests/e2e/labels.spec.ts`, `print-view.spec.ts`
  and journeys 3 and 4 with `window.print` stubbed or the PDF fetched;
  never on a real label printer
  ([R-075](RISKS.md#r-075--label-output-is-unverified-on-a-real-label-printer-and-on-ios)).
- Indent items on jobs closed before the guard: the query was last run
  read-only on production on 2026-10-16 SGT, after `20261014001100` was
  applied (no rows; on 2026-10-15 after `20261014000900`, no rows). The
  D160 one-off put nothing back there: no `part_request_unfitted` event
  without an actor, and no fitted indent item on a voided line.
- CI: the `e2e` label exists, and PRs #2–#7 carry it, each with a
  successful `e2e` workflow run (e.g.
  [PR #7 e2e](https://github.com/abhishekcheriangeorge-ops/bicii-book/actions/runs/37276834195/job/111655595521));
  `main` has no branch protection (read 2026-12-24;
  [R-010](RISKS.md#r-010--e2e-is-not-a-required-check-and-branch-protection-is-unverified)).

Environment overview, administration and recovery: [OPERATIONS.md](OPERATIONS.md).

Operational how-tos that are not part of day-to-day development. For the
everyday local setup (the Docker-free devstack) see [ENGINEERING.md](ENGINEERING.md).

- [Local Supabase with Docker (Supabase CLI)](#local-supabase-with-docker-supabase-cli)
- [Hosted Supabase projects: staging and production](#hosted-supabase-projects-staging-and-production)
- [Applying migrations to a hosted project](#applying-migrations-to-a-hosted-project)
- [Creating the first admin in a hosted project](#creating-the-first-admin-in-a-hosted-project)
- [Rotating keys and passwords](#rotating-keys-and-passwords)
- [Vercel environment setup](#vercel-environment-setup)
- [Appointments: schedule before go-live](#appointments-schedule-before-go-live)
- [Purchasing: suppliers and reorder points before go-live](#purchasing-suppliers-and-reorder-points-before-go-live)
- [Labels: the QR address before the first print](#labels-the-qr-address-before-the-first-print)
- [Indent items on jobs closed before the guard](#indent-items-on-jobs-closed-before-the-guard)
- [Label printers](#label-printers)
- [CI](#ci)

The demo data is relative to the shop day (Singapore) the database was
last reset with `npm run db:reset` or `supabase db reset`: reset again to
move the demo's "today" (Today, the daily summary and the board read it);
E2E global setup reads that anchor day once into `E2E_SEED_ANCHOR`.

Pin the CLI version the repo uses (`supabase@2.119.0`, the one that ran
`supabase init` and generates `src/lib/database.types.ts`). Every command
below is written as `npx supabase@2.119.0 …`; `supabase …` from a global
install of the same version is equivalent.

## Local Supabase with Docker (Supabase CLI)

Use this instead of the devstack on macOS or Windows, or wherever Docker is
available and you prefer the official stack. It reads `supabase/config.toml`
and serves the same URL layout on the same port (API on
`http://127.0.0.1:54321`), with the same well-known local demo keys.

```sh
npx supabase@2.119.0 start        # first run pulls images; applies migrations + seed.sql
npx supabase@2.119.0 status -o env  # API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL
npx supabase@2.119.0 db reset     # re-apply supabase/migrations and supabase/seed.sql
npx supabase@2.119.0 stop
```

`scripts/dev-local.sh` starts the Admin's dev server (port 3001, or
`PORT`) against this stack whatever `.env.local` says: it reads the URL and
keys from `supabase status`, and blanks every live Shopify, Stripe and
Resend variable so nothing reaches a real store or inbox (`.claude/launch.json`
config `bicii-admin-local`). Sign in as a seeded staff member, such as
`admin@bicii.test`, and read the code in Mailpit (`http://127.0.0.1:54324`).
Use it on a machine whose `.env.local` points at production.

Or point the app at it with `.env.local` (copy from `.env.example`):

```sh
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from status>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY from status>
NEXT_PUBLIC_PUBLIC_SITE_URL=http://localhost:4000
```

The scripts and tests do not read `.env.local`: give them the database in
the shell (`DATABASE_URL=…` or `BICII_TEST_DATABASE_URL=…` before the
command, as below), or they use the devstack default
(`postgres:postgres@127.0.0.1:5432/bicii_dev`). They refuse, before
connecting, any database that is not on this machine (loopback or a unix
socket): `db:reset`, `db:migrate`, the DB tests and Playwright stop with
"refusing to touch …". `BICII_ALLOW_REMOTE_DB=1` allows another host for a
disposable server; a hosted Supabase address is refused even then.

Differences from the devstack:

- **Do not run `npm run db:reset` or `devstack:*` against it.** Those build
  the platform layer themselves (roles, Auth and Storage migrations) and
  expect a real superuser. Use `supabase db reset` and `supabase migration
  up` instead.
- **DB tests** run in existing-database mode, inside rolled-back
  transactions; the tests that must commit or that consume sequence values
  (short IDs are never reused) skip themselves:
  `BICII_TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db`.
- **Types:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run db:types`
  (or `npx supabase@2.119.0 gen types typescript --local --schema public,reporting`,
  then `npx prettier --write src/lib/database.types.ts`). `-- --fresh`
  needs the devstack.
- **Sign-in codes:** Auth's emails (staff sign-in codes, PLAN D10) go to
  the CLI's Mailpit, not the devstack's mail catcher: open
  `http://127.0.0.1:54324` to read a code. `config.toml` gives it the same
  templates (`supabase/templates`), 6-digit codes valid for 600 s and raised
  local rate limits.
- **E2E:** `npx supabase@2.119.0 db reset && E2E_EXTERNAL_STACK=1 BICII_MAIL_KIND=mailpit npm run test:e2e`.
  Playwright then skips its own reset and devstack start and only checks
  that the seeded admin can sign in (and reads the seed's anchor day);
  `BICII_MAIL_KIND=mailpit` makes the tests read codes from Mailpit
  (`scripts/devstack/mail-client.mjs`; written from Mailpit's API
  documentation and not yet run, as there is no Docker in the build
  container).
- `config.toml` sets `[db] major_version = 17`, so Docker runs Postgres 17
  while the devstack and CI run 16. Keep migrations to SQL both accept.
  When the hosted projects exist, set `major_version` to theirs (`show
  server_version;`).

## Hosted Supabase projects: staging and production

Two projects (PLAN §4): `bicii-staging` (Vercel previews, manual testing)
and `bicii-prod`. The owner creates them; agents never see production keys.

1. supabase.com → New project, in the shop's organisation. Name
   `bicii-staging` (then repeat for `bicii-prod`). Region: Southeast Asia
   (Singapore). Generate a strong database password and store it in the
   password manager; it is needed for `supabase link` and `db push`.
2. Authentication: staff sign in with emailed one-time codes (PLAN D10,
   D70), so email delivery is part of signing in. Set up, in this order:
   - **Emails → SMTP Settings: a custom SMTP provider is REQUIRED.**
     Supabase's built-in sender only mails the project's team members and
     is heavily rate-limited, so staff would get no codes. Enter the
     provider's host, port, user, sender name and sender address; the SMTP
     password is typed into the dashboard only (never into the repository,
     an env file or a chat).
   - **Emails → Templates → Magic Link** (and **Confirm signup**): paste
     `supabase/templates/magic_link.html` (and `confirmation.html`), which
     contain `{{ .Token }}` and no link (codes only: a link would open in
     the mail app's browser, not the installed Admin). Subjects: "Your BICII
     sign-in code" (Magic Link) and "Your BICII code" (Confirm signup), as
     in `supabase/config.toml`.
   - **Sign In / Providers → Email**: enabled; **Confirm email ON**
     (REQUIRED: a login's email counts as verified only after its first
     code, and the site trusts a confirmed email to claim a customer record
     and to match Store orders, D263; the owner confirmed it on in
     production on 2026-11-22); OTP length **6**; OTP expiry
     **600** seconds (`OTP_LENGTH`, `OTP_EXPIRY_MINUTES` in
     `src/lib/auth/otp.ts`). Turn **off** "Allow new users to sign up" until
     the public site's customer accounts go live
     ([The public site: customer accounts](#the-public-site-customer-accounts)): invites create logins through the Auth admin API, which
     works with sign-ups off, and sign-in asks for a code with
     `shouldCreateUser: false`, so it never creates an account.
   - **Rate Limits**: the minimum interval between emails to one address
     **60** seconds (it matches "Send a new code", `RESEND_COOLDOWN_SECONDS`).
     The Admin asks Auth from its server, so Auth's per-IP limits count the
     Admin's server address for every staff member and visitor together:
     they are one shared bucket, not a per-person limit. The Admin applies
     its own per-client and per-email limits first (PLAN D72: per 5
     minutes, 10 code requests and 20 verifications per client address, 5
     and 10 per email), so set Auth's **sign-ins and sign-ups** and **token
     verifications** (per 5 minutes per IP) well above those, at least
     **150** each, so one visitor cannot fill them; emails per hour sized
     for the staff with headroom (the provider's own sending limit is the
     real ceiling). Auth's per-address interval and hourly email cap are
     shown on the sign-in screen as "Check your email" (only an address with
     a login can reach them, D70), and logged as warnings
     (`auth.request_code`, code `over_email_send_rate_limit`): watch for
     them if staff report missing codes.
   - **Sign In / Providers → Email → Secure password change: ON.** The
     Admin has no password path, but Auth's password change is reachable
     with any session; with this on, a session older than 24 h needs an
     emailed nonce to set a password (config.toml `secure_password_change`,
     the devstack's `GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION`).
   - The Admin's server must see each visitor's own address in
     `x-forwarded-for` (Vercel sets it and overwrites what the client sent).
     A host that passes on a client's own `x-forwarded-for` would let a
     visitor pick a fresh per-client bucket for every attempt (the
     per-email limits still hold).
   - **Configure SMTP and test it with the owner's own address BEFORE
     deploying the release that switches sign-in to codes**: on the Users
     page, "Send magic link" to the owner's login must deliver a mail with a
     6-digit code and no link. Without working email nobody can sign in.
   - **REQUIRED before deploying the release that switches sign-in to
     codes: replace every staff login's password and end its sessions.**
     The Admin has no password form, but Supabase Auth's password grant
     (`/auth/v1/token?grant_type=password`, callable with the public anon
     key while the Email provider is on, which codes need) still signs a
     login in with its password. Logins created by the old invite flow have
     the temporary password their inviter saw (PLAN D11). In the SQL editor
     (runs as `postgres`), once per project:

     ```sql
     begin;
     -- The hash of a random secret nobody holds, as the seed and Auth's
     -- own passwordless createUser store.
     update auth.users u
     set encrypted_password = extensions.crypt(
           encode(extensions.gen_random_bytes(48), 'base64'),
           extensions.gen_salt('bf', 10)),
         updated_at = now()
     where u.id in (select s.auth_user_id from public.staff s);
     -- Sessions signed in with an old password end; everyone signs in
     -- again with a code.
     delete from auth.sessions where user_id in (select auth_user_id from public.staff);
     delete from auth.refresh_tokens
     where user_id in (select auth_user_id::text from public.staff);
     commit;
     ```

     The update must report as many rows as there are staff (`select
     count(*) from public.staff;`). Run it after SMTP works (step above):
     everyone, the owner included, then signs in with a code.
   - Accepted residual risk (D70): Auth's own `/otp` endpoint, callable by
     anyone with the public anon key, answers an unknown email with 422
     `otp_disabled`, so a direct API caller can learn whether an address
     has a login. The Admin's screens never reveal it.
3. Authentication → URL Configuration: Site URL is the Admin's URL on that
   environment (production domain, or the staging alias). Add redirect URLs
   for Vercel previews on staging, e.g. `https://*-<vercel-team>.vercel.app/**`.
4. Data API: exposed schemas `public` and `reporting` (plus the default
   `graphql_public`); never `private`. Without `reporting`, Inventory,
   product pages, Today and Reports fail with a 500 (the API answers 406
   `PGRST106`, "Invalid schema: reporting"). Add the schema only: do not
   run the GRANT statements Supabase's "Using custom schemas" guide shows
   next to that setting; the migrations already grant exactly what is
   needed, and those statements would open every object in the schema. `reporting` is exposed from Phase 4
   because `reporting.public_items` is the anonymous surface of the public
   site's QR pages (DATA-MODEL §14, §15), and staff read the stock views
   (`stock_levels`, `product_stock`, `low_stock`) there; the migrations
   grant `authenticated` USAGE and `anon` USAGE (anon can select
   `public_items` only); the stock views are security_invoker over the
   staff-only tables and `public_items` is a definer view that shows
   published rows and public columns only, so nothing else in the schema
   is reachable. This is
   the same list as `supabase/config.toml` `[api] schemas` and the
   devstack's PostgREST `db-schemas`. Hosted Supabase
   grants ALL on every new `public` table, sequence and function to
   `anon`/`authenticated`/`service_role`; our migrations revoke and grant
   explicitly on every object so those defaults never reach the API. The
   devstack recreates the same defaults (`supabase/devstack/roles.sql`), and
   the meta DB tests ("API surface", `tests/db/meta.test.ts`) compare what
   `anon` and `authenticated` can reach with the allow-list in
   `tests/fixtures/api-surface.ts`, so a forgotten revoke fails CI instead of
   reaching production.
5. Do **not** run `supabase/seed.sql` on a hosted project: it is test data
   with fixed, published UUIDs and `.test` logins, not the shop's. Create
   the first admin as below.
   The inventory migration (`…1800_inventory`) inserts one stock location,
   'Shop floor' (SPEC §11: the MVP starts with one shop), so stock can be
   counted and parts used without the seed; add more in Settings →
   Locations.
6. Storage: do not create buckets by hand. The `…0800_media_storage`
   migration creates `media-internal` (private) and `media-public` (public),
   photo types only, 20 MiB, plus their `storage.objects` policies; it
   keeps an existing bucket of the same name as it is (`on conflict do
   nothing`), so a hand-made one would keep its own settings. After the
   first `db push`, check both under Storage → Buckets.
   `record_attachment` checks that an upload exists by reading
   `storage.objects` as the function owner (`postgres`), which relies on
   `postgres` bypassing RLS there, as it does on hosted Supabase:
   `select rolbypassrls from pg_roles where rolname = 'postgres';` → `t`.
   `media-public` has no select policy for anon on purpose (public URLs
   need none; one would let anyone list the bucket): if the Supabase
   advisor or a dashboard prompt offers to add "public read" there, don't.
   Staff can write to `media-public` only the copy of a recorded internal
   photo (the visibility move; `20261122001100_audit_public_bucket`):
   a manual upload there through the dashboard as staff is refused by
   design.
   Leftover objects from a failed Storage cleanup are removed by the app
   whenever the record is shown (`attachment_stray_objects`); to look for
   any by hand, as an admin in the SQL editor: `select o.bucket_id, o.name
   from storage.objects o where o.bucket_id in ('media-internal',
   'media-public') and not exists (select 1 from public.attachments a where
   a.storage_bucket = o.bucket_id and a.storage_path = o.name);` (recent
   ones may be uploads or moves still running).

## Applying migrations to a hosted project

From a clean checkout of the commit you are deploying (`main` for
production), after CI is green:

```sh
npx supabase@2.119.0 login                          # once per machine (access token)
npx supabase@2.119.0 link --project-ref <project-ref>   # prompts for the DB password
npx supabase@2.119.0 migration list                 # local vs remote history
npx supabase@2.119.0 db push --dry-run              # what would be applied
npx supabase@2.119.0 db push                        # apply pending migrations, in order
```

- `<project-ref>` is in the project URL (`https://<project-ref>.supabase.co`).
  `SUPABASE_DB_PASSWORD` can supply the password non-interactively.
- `db push` records each file in `supabase_migrations.schema_migrations`,
  the same table the devstack writes, so history agrees everywhere.
- Never pass `--include-seed`. Never edit an applied migration; add a new
  one.
- Order: staging first, check the app on a preview, then production.
  Deploy the app after the migration when the app needs the new schema;
  migrations should stay backward compatible with the running app.
- Re-link to switch projects (`supabase link --project-ref <other-ref>`), and
  check `migration list` before every push so you know which project you
  are pointed at.

### From GitHub Actions (the hosted project)

[`migrate.yml`](../.github/workflows/migrate.yml) runs the same `db push`
from GitHub, so nobody needs the database password on their machine. Since
2026-11-13 it runs only **after CI (`check`, `unit`, `db`, `build`)
succeeds for a push to `main`**, on the commit CI tested, and on manual
dispatch from `main` (Actions → "Migrate hosted database" → Run workflow);
a red or cancelled CI run applies nothing and opens a GitHub issue
([what to do](#ci)), and a dispatch from any other branch is skipped. One
run at a time. Each run prints the migration history, a `--dry-run`,
applies the pending files (a no-op when none are pending) and prints the
history again. Expect it about 4 minutes after the merge, once CI has
finished.

- The job runs in the GitHub Environment **`production-db`**. Owner setup,
  once: Settings → Environments → `production-db` → Deployment branches:
  `main` only; add the secret `SUPABASE_DB_URL` there; then delete the
  repository-level secret of the same name (Settings → Secrets and
  variables → Actions), so no other workflow or branch can read it. Until
  then the job still finds the repository secret.
- Vercel deploys `main` on its own, usually before this job finishes, so a
  new app version can briefly run against the previous schema. Either keep
  every app change tolerant of the previous schema (the default rule), or
  have Vercel wait: Vercel project → Settings → Deployment Checks → require
  the GitHub check **db push** before promoting to production.

- The owner sets one GitHub Actions secret, `SUPABASE_DB_URL`: the
  project's **session pooler** connection string (Project Settings →
  Database → Connection string → Session pooler), with the database
  password percent-encoded. It is never printed; never paste it into an
  issue, a pull request or a chat.
- It never passes `--include-seed` or `--include-all`. Hosted migrations
  are append-only: a file that sorts before the newest applied migration
  makes `db push` refuse. Rename such a file to a later timestamp (keeping
  the order among its siblings) and check every object it redefines against
  the live definition, then merge.
- After a run that applied something, check Storage buckets (step 6 above)
  and the Supabase advisors (security and performance).
- Every migration after `20261122001100_audit_public_bucket.sql` starts with
  `set local lock_timeout = '5s';` and `set local statement_timeout = '120s';`
  (tests/unit/migration-timeouts.test.ts), so one that waits behind a lock
  on a busy table fails within seconds instead of blocking the shop. Such
  a timeout is safe: that file rolls back and the run goes red; re-run the
  workflow outside shop hours.
- A failed run opens a GitHub issue ("Hosted migration failed at …") with
  the commit, the files that were pending and the run link.

### A migration failed half way

`db push` applies each pending file in its own transaction, in order, and
stops at the first error: the files before it stay applied, the failing
one and those after it are not, and Vercel has meanwhile deployed the app
written for all of them.

1. See what applied: re-run the workflow's history step, or locally
   `npx supabase@2.119.0 migration list --db-url "$SUPABASE_DB_URL"` (the
   session pooler string; never paste it anywhere).
2. Never edit or revert a file that applied. Fix forward: change the failed
   file only if it is not in the remote history, or add a new file with a
   later timestamp that completes or compensates, and merge it; the next
   green run applies it.
3. If the deployed app needs what did not apply, roll the app back in
   Vercel (Deployments → the previous production deployment → Promote)
   until the fix is applied.
4. Close the issue with the run that applied the fix.

### A migration file was reverted

Reverting a merged pull request removes a file that production's history
already lists, and the next `db push` refuses (remote versions missing
locally). Mark the version reverted, then undo its effect with a new
later-timestamped migration:

```bash
npx supabase@2.119.0 migration repair --status reverted <version> --db-url "$SUPABASE_DB_URL"
```

Only the owner runs this, against the hosted project, with the version
from `migration list`. Prefer a compensating migration over reverting a
merge that contains one.

### If `20261005005000_staff_session_revocation` refuses to apply

Deactivating a staff member deletes their Supabase Auth sessions at once
(PLAN D71). The trigger function that does it runs with the rights of the
role that applies migrations, so the migration checks first and fails
loudly, before it changes anything, with "role … cannot delete from
auth.sessions and auth.refresh_tokens" when that role lacks DELETE on
either table.

- Do not edit the migration, and do not drop the check. Resolve the grant
  with Supabase (support or the project's database settings) so the
  migration role (`postgres` on hosted projects) may delete from
  `auth.sessions` and `auth.refresh_tokens`, then run `db push` again. The
  migration runs in one transaction, so nothing half-applied is left
  behind.
- Until it is resolved, deactivation still blocks every page, Server
  Action and RPC for the deactivated person (`requireStaff` answers 403;
  RLS and the RPC guards check `staff.active`), but their devices can keep
  refreshing their session, so they keep seeing the 403 page instead of
  the sign-in page. Later migrations stay blocked behind this one.
- Even when it is applied, a hosted project that verifies JWTs locally
  (asymmetric signing keys) accepts an access token already issued until
  it expires: at most `jwt_expiry` (Authentication > Sessions, 3600 s
  here). The inactive check covers that window; nothing else needs doing.

## Creating the first admin in a hosted project

Every later staff member is invited from Settings → Staff by an admin. The
very first admin has to be created by hand:

1. Authentication → Users → Add user → Create new user. Enter the owner's
   email, tick **Auto Confirm User**, and give no usable password: staff
   sign in with emailed codes (PLAN D10). If the dashboard insists on a
   password, use a long random one and discard it without storing it.
2. SQL Editor (runs as `postgres`, which owns the tables, so RLS does not
   block it), with the same email:

   ```sql
   insert into public.staff (auth_user_id, display_name, email, role)
   select u.id, 'Owner Name', lower(u.email), 'admin'
   from auth.users u
   where u.email = lower('owner@example.com')
   returning id, display_name, email, role, active;
   ```

   One row must come back. Zero rows means the email does not match an
   Auth user; a unique violation means that login or email is already
   staff. The staff email must be the login's email (a trigger refuses
   anything else, `staff_email_mismatch`). The insert is recorded in staff
   history as "created" with no actor ("set up outside the app").
3. Sign in to the Admin with a code (enter the email, then the 6-digit
   code from the email; custom SMTP must already work, step 2 above), and
   invite everyone else from Settings → Staff.

The `staff_keep_an_active_admin` trigger then refuses any change that would
leave the shop without an active admin, so this is needed only once per
project.

## Rotating keys and passwords

Rotate on a schedule, when someone with access leaves, and immediately if a
key may have leaked. Order is always: create the new value, deploy it
everywhere it is used, verify, then revoke the old one.

| Secret | Used by | How to rotate |
|---|---|---|
| Service-role / secret API key | Vercel (server only), never CI | Project Settings → API Keys: create a new secret key (or, on legacy JWT keys, rotate the JWT secret, see below). Update `SUPABASE_SERVICE_ROLE_KEY` in Vercel for that environment, redeploy, then from a fresh private browser window sign in with an email code (every sign-in needs this key, D72: a missing or wrong key locks everyone out) and check Settings → Staff → Invite works; only then delete the old key. |
| Anon / publishable key | Vercel (public), the public site | New publishable key in API Keys; update `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel **and** the public site's env; redeploy both (the value is inlined at build time); then delete the old key. |
| JWT secret (legacy keys) | signs every session and the legacy anon/service keys | Rotating it invalidates the legacy anon and service-role keys and signs every user out. Prefer moving to asymmetric JWT signing keys and publishable/secret keys, which rotate one at a time. If you must, do it in a quiet hour and update both keys everywhere straight after. |
| Database password | `supabase link` / `db push` on admins' machines | Project Settings → Database → Reset database password. Store the new one; re-run `supabase link`. The app does not use it. |
| SMTP password (sign-in codes) | Supabase Auth's mailer (dashboard only) | Create a new credential at the mail provider, paste it in Authentication → Emails → SMTP Settings, send a code to the owner's address (Users → Send magic link) and check it arrives, then revoke the old credential. Until mail works nobody can sign in. |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Vercel | `openssl rand -base64 32`, set it, redeploy. Open browser tabs holding pages built before the deploy get a failed Server Action once and must reload. |
| Shopify tokens (Phase 10) | Vercel | Rotate the Admin API token and webhook secret in the Shopify custom app; update Vercel; redeploy. |
| `RESEND_API_KEY` (quote emails, Phase 13) | Vercel (server only) | Create a new sending-only key in Resend, set it in Vercel, redeploy, send a quote by email to your own address on a test job and check it arrives, then revoke the old key. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (Phase 14) | Vercel Production (server only) | See [Stripe: rotating keys](#stripe-rotating-keys): a new restricted key, deploy, check Settings → Customer payments says Live, then revoke the old key; the webhook secret through Stripe's 24-hour roll. |

Local devstack keys and the demo JWT secret are public, well-known values
and are never used outside a developer's machine or CI.

## Vercel environment setup

One Vercel project for the Admin, connected to this repository.

1. Framework preset Next.js; build command `npm run build`; install command
   `npm ci`; Node.js version 22.x (Settings → Build and Deployment).
2. Environment variables (Settings → Environment Variables). Production
   points at the hosted production project. There is no staging project
   yet (`bicii-staging` is planned, not created;
   [R-001](RISKS.md#r-001--nothing-is-deployed)), so Preview reads the
   production project with the anon key and has no service-role key, and
   the "Preview" column below is what to set once a staging project
   exists. Mark the server-only ones Sensitive.

   | Variable | Production | Preview | Notes |
   |---|---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | public |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | prod anon/publishable key | staging key | public |
   | `NEXT_PUBLIC_PUBLIC_SITE_URL` | public site production URL | public site URL | QR base (PLAN D9) |
   | `SUPABASE_SERVICE_ROLE_KEY` | prod service/secret key | staging key | Sensitive; server only; required: without it nobody can sign in (D72) |
   | `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | own value | own value | Sensitive; `openssl rand -base64 32` |
   | `LOG_LEVEL` | `info` | `debug` | optional |
   | `SHOPIFY_*` | see [Shopify](#shopify-environment-variables-and-fake-mode) | **unset**, or a separate Shopify development store's values with `SHOPIFY_ALLOW_PREVIEW=true`; never the live store's | `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_ADMIN_TOKEN` and `SHOPIFY_WEBHOOK_SECRET` Sensitive; `SHOPIFY_SHOP_DOMAIN` plain, not Sensitive, so its value stays visible (R-097); never `SHOPIFY_ADAPTER=fake` in Production |
   | `CRON_SECRET` | own value | own value | Sensitive; the cron routes' bearer |
   | `RESEND_API_KEY`, `EMAIL_FROM` | see [Quote emails](#quote-emails) | unset (no quote emails from previews) | the key Sensitive |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | see [Stripe payments](#stripe-environment-variables-and-fake-mode); live values only | **unset** (D157: no staging project; the code keeps Stripe off in Preview anyway) | Sensitive; never `STRIPE_ADAPTER=fake` in Production |
   | `ADMIN_ORIGIN` | `https://<admin host>` | unset | not secret; where Stripe returns customers, and the host of quote links and the Shopify webhook address |
   | `STORAGE_IMAGE_TRANSFORMS` | `true` | unset | not secret; photo grids load a 480 px rendition from Supabase Storage's image transformation (Pro plan; billed per distinct original image a month beyond the plan's allowance) instead of the 2048 px original; unset, grids show the original |

   Preview never gets the live store's `SHOPIFY_ADMIN_TOKEN` or
   `SHOPIFY_WEBHOOK_SECRET`. Preview runs on the staging database, whose
   short IDs (and so its Shopify handles `bicii-<short id>`) repeat
   production's: a preview build's first Publish online or Sync now would
   overwrite the live product with the same handle with staging data.
   The code keeps the live adapter off in Preview (`VERCEL_ENV=preview`)
   unless `SHOPIFY_ALLOW_PREVIEW=true`, which is set only when the Preview
   values belong to a development store
   ([R-047](RISKS.md#r-047--the-live-shopify-adapter-is-unverified-against-a-real-store)).

   The CLI equivalent is `vercel env add <NAME> production` (or `preview`).
   Do not `vercel env pull` into `.env.local` for everyday work: local
   development uses the devstack, not staging.
3. `NEXT_PUBLIC_*` values are inlined at build time: after changing one,
   redeploy (a new build, not a rollback).
4. Add the production domain and the staging alias to the matching Supabase
   project's Auth URL configuration (Site URL and redirect URLs).
5. Deploy order for a change with a migration (there is no staging): merge
   the pull request to `main` → Vercel builds and deploys `main` to
   production → CI (`check`, `unit`, `db`, `build`) goes green on `main` →
   [`migrate.yml`](#from-github-actions-the-hosted-project) applies the new
   files to the production database. The new app can therefore run for a
   few minutes against the previous schema: keep every app change tolerant
   of it, or require the **db push** check in Vercel's Deployment Checks.
   A red migrate run opens a GitHub issue; see
   [A migration failed half way](#a-migration-failed-half-way). So does a
   red CI run on `main`, which leaves the new files waiting: re-run it
   ([CI](#ci)).
6. After every deploy and every change to a server-only variable: from a
   fresh private browser window, sign in with an email code. Every sign-in
   counts its attempt with `SUPABASE_SERVICE_ROLE_KEY` first (PLAN D72), so
   a missing or wrong key shows "Sign-in is unavailable right now" to
   everyone ([OPERATIONS](OPERATIONS.md) incident table).

## The public site: customer accounts

Phase 11 (ADR-023, D120–D125). The public site (repository `bicii`, its own
Vercel project) signs customers in against this project's Auth and reads
the customer RPCs and public projections. Do these steps once per hosted
project, in this order, when the public site's account pages are deployed
against it. Until then the site's account pages show that online accounts
are not open, and nothing below affects staff.

1. Migrations: `20261006103000_public_site` must be applied (it is part of
   `main`; [Applying migrations](#applying-migrations-to-a-hosted-project)).
2. Authentication → Emails → Templates → **Magic Link**: paste the current
   `supabase/templates/magic_link.html` again. It now says "the BICII
   sign-in screen", because customers receive it too. **Confirm signup**
   too: paste `supabase/templates/confirmation.html`, subject "Your BICII
   code". A customer's first sign-in creates their login, and Auth sends a
   new login this template, not Magic Link; left at Supabase's default it
   sends a link instead of a code, and the link opens the Site URL, the
   Admin's staff sign-in (R-039, 2026-10-29). Check it by signing in on
   the public site with an address never used before: the email must hold
   a 6-digit code and no link.
3. Sign In / Providers → Email → **Allow new users to sign up: ON**
   (D120). Staff sign-in is unaffected: the Admin asks for codes with
   `shouldCreateUser: false`, and a login without an active staff row is
   refused by the Admin and sees nothing through RLS. The public site asks
   with `shouldCreateUser: true`, so a customer's first code creates their
   login.
4. Rate limits: no change. The public site calls Auth from each visitor's
   browser, so Auth's per-IP limits count each visitor separately.
5. URL configuration: no change. Emails carry codes only, never links
   (step 2's two templates).
6. The public site's Vercel project, Settings → Environment Variables
   (Production; Preview only if previews may use this project):
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (this
   project's URL and anon or publishable key, the same values the Admin
   uses), and `NEXT_PUBLIC_ADMIN_URL` (the Admin's production address, for
   the Staff link on item pages). **Never** give the public site the
   service-role key: it needs none. Redeploy after changing any of them
   (they are inlined at build time).
7. Check, from a private browser window on the public site: an item page
   `/q/<short ID>` of a published product shows it; an unknown ID shows
   "not listed"; sign in with a test address you control (a code arrives),
   book a time with your name, see it under your account, cancel it. Then
   archive the test customer in the Admin.

Customer support, in the Admin and the SQL editor:

- "We can't link your account" (`customer_link_ambiguous`, D121): two or
  more unarchived customers share the customer's email. Archive the
  duplicate or correct its email in the Admin; the customer signs in again.
- "Your account is closed" (`customer_archived`): the login belongs to an
  archived customer. Unarchive the customer in the Admin if they should be
  back.
- A login linked to the wrong customer
  ([R-065](RISKS.md#r-065--a-mistyped-customer-email-lets-someone-else-claim-that-record)):
  in the SQL editor, `update public.customers set auth_user_id = null where
  id = '<customer id>';`, then correct the customer's email in the Admin.
  There is no screen for this yet.

## The camera scanner on phones and iPads

The Scan screen (`/scan`) uses the camera, which browsers allow only in a
secure context: HTTPS, or `localhost` on the same machine. Over plain
`http://192.168.x.x:3000` the scanner says "The camera only works over a
secure connection" and only manual entry ("Or type the code on the label")
works; that is expected, not a bug. Production and Vercel previews are
HTTPS, so scanning works there once camera access is allowed (iPhone:
Settings → Safari → Camera → Allow).

To try scanning on an iPad or phone on the LAN:

- Easiest: a Vercel preview on staging (HTTPS end to end).
- Locally: `npx next dev --experimental-https -H 0.0.0.0` serves the app over
  HTTPS with a self-signed certificate (accept it on the device, or pass a
  trusted one with `--experimental-https-key` / `--experimental-https-cert`,
  e.g. made with mkcert and its CA installed on the device). The browser
  also refuses plain-http requests from an HTTPS page, so
  `NEXT_PUBLIC_SUPABASE_URL` must point at the devstack gateway through an
  HTTPS address the device can reach (a TLS proxy in front of
  `:54321`), not `http://127.0.0.1:54321`.
- Android Chrome only: `chrome://flags` → "Insecure origins treated as
  secure" with the LAN URL lets the camera work over http for testing.

Printed labels encode `{shop_settings.public_site_url}/q/{short_id}` (PLAN
D9, decided in Phase 8: [ADR-017](decisions/ADR-017-labels-and-qr-base.md));
the database computes it (`private.qr_payload`) and refuses to print
(`public_site_url_invalid`, "Labels are off until an admin sets a valid
public website address") while the address is unset or invalid. The
scanner accepts `NEXT_PUBLIC_PUBLIC_SITE_URL`, the Admin's own `/q/…` URLs
and bare short IDs, and shows anything else as "Not a BICII label" without
opening it; Phase 8 step 2 adds the database QR base to the accepted list
(`src/lib/qr.ts`), keeping the environment's base so earlier labels still
scan.

## Appointments: schedule before go-live

The seed's schedule is demo data. Before the shop takes real bookings
(staff or online), an admin sets, in the app under Settings:

1. **Shop hours and closures → Weekly hours.** Tap each weekday: switch
   "Open on <day>" and enter up to four stretches (a lunch break is two).
   A closing time of 00:00 means midnight.
2. **Booking capacity → Edit.** The slot length (5 to 240 minutes and
   dividing the day evenly, e.g. 15, 20, 30, 45 or 60; bookings start on
   that grid from midnight)
   and how many bikes the shop takes in per slot (one shared pool, PLAN
   D2). The online booking rules (D37): minimum notice (default 120
   minutes), how far ahead customers may book (60 days), how many upcoming
   online bookings one customer may hold (3; staff bookings never count)
   and the online cancellation cutoff (120 minutes before the start; after
   it the customer calls the shop). Staff bookings ignore the online rules
   but never the hours, closures or capacity.
3. **Appointment types.** Name, description, duration (steps of 5
   minutes), capacity units (at most the shop's capacity), "Public"
   (customers can book it on the website) and Active. Types are never
   deleted: switch one off to stop new bookings.

**Closures and short days.** Settings → Shop hours and closures → Add
closure. "Closed" closes whole days (first to last day) or, with "Only part
of the day", a few hours of one day; "Short day" opens only the hours
given on those days, instead of the weekly hours. A reason is required
(staff see it; customers only see that no times are free). Deleting a
closure asks for a reason too and is kept in the schedule history.

**Existing bookings never move** (D38). Changing hours, closures, the slot
length, the capacity or a type's length or units leaves every appointment
already booked as it is. After a save the toast says how many upcoming
appointments no longer fit, with a link to the first such day; each
closure shows "N appointments affected"; the appointments day view marks
them "Outside opening hours" or "Shop closed" and its capacity bars turn
red over capacity. Call those customers, cancel, and press **Book a new
time** on the cancelled booking, which fills in everything but the time
(there is no reschedule; a customer who booked online gets an email that
the shop cancelled, nobody else gets a message by itself, D163).

**Fixed settings.** The shop's time zone is Singapore and its currency SGD
(D35): no screen or RPC changes them.

## Labels: the QR address before the first print

`shop_settings.public_site_url` is the QR base (D9): every label encodes
`{public_site_url}/q/{short_id}`, and nothing prints while it is unset or
invalid. Before the first real label, an admin sets it to the public
site's address (http or https, a host and an optional path, no `?` or `#`,
at most 200 characters; for example `https://bicii.sg`) in Settings →
Labels and printers → Change address (it calls `update_shop_settings`,
which checks the same rule).
The seed sets `http://localhost:4000`. Do not change it casually: labels
already printed keep the old address
([R-013](RISKS.md#r-013--changing-the-qr-base-leaves-printed-labels-on-the-old-address));
after a move, keep the old site redirecting `/q/*` or reprint. The
migration ships the default 58 × 40 mm templates and the "This device
(browser print)" and "PDF download" printers, so a new database can print
once the address is set.

The product, unit and bike pages show "QR address not set" or a disabled
Print label with the reason while the address is unusable ("Labels are off
until an admin sets the public website address in Labels and printers
settings."). The QR address is that setting only: the environment's
`NEXT_PUBLIC_PUBLIC_SITE_URL` never changes what is printed or shown; it
only adds an address the Admin scanner accepts. After a move, put the OLD
address there so its labels still open in the Admin, and keep the old
public site redirecting `/q/*`; for more than one earlier address, add it
to `RETIRED_QR_BASES` in `src/lib/scan.ts`. One such address exists: the
Admin's old alias `bicii-book.vercel.app`, the QR base of the labels
printed on 2026-10-28 before the address was set (R-013). It is in
`RETIRED_QR_BASES`, and it answers `/q/{short_id}` with a permanent
redirect to the public site (`next.config.ts`); the Admin's own address
keeps its staff-only `/q`.

Hosted projects: the public side of a label (an anonymous scan) reads
`reporting.public_items`, so `reporting` stays in the Data API's exposed
schemas ([step 4 above](#hosted-supabase-projects-staging-and-production),
required since Phase 4). Phase 8 adds no other anonymous surface.

## Quote emails

Staff send an indent quote's link by WhatsApp, by copying it, or by email
(Phase 13 step 3, D144). Email is the Admin's own: it calls Resend's API,
not Supabase's SMTP settings, so it needs its own two variables in Vercel
Production. Without both, the Send quote sheet offers no Email and says
"quote emails aren't set up yet".

1. In Resend, verify the shop's sending domain (the same domain that Auth's
   sign-in codes wait for,
   [R-039](RISKS.md#r-039--hosted-email-delivery-and-auth-settings-are-unverified)).
2. Create an API key with sending access only.
3. In Vercel → `bicii-book` → Settings → Environment Variables, Production:
   `RESEND_API_KEY` (Sensitive) and `EMAIL_FROM` (the sender on that
   domain, for example a name and an address such as
   `BICII <workshop@your-domain>`; env.ts refuses anything that is not an
   address). Leave both unset in Preview.
4. Redeploy production.
5. Verify: on a test job whose customer has your own email address,
   propose a part, **Send quote** → **Email** → **Create link**. The sheet
   says "Emailed to …" and the email arrives with the link; open it and
   check the quote page shows the items.

If an email fails, the quote still exists and the sheet says "The email
didn't go out. Copy the link and send it another way."; the server log
has `quote email not sent` with Resend's HTTP status (never the address
or the link). A 401 or 403 is the key or an unverified domain; a 422 is
usually `EMAIL_FROM` or the customer's address.


## Booking emails

Postgres queues booking emails with each online booking and cancellation
(D163, DATA-MODEL §3 "Booking emails"); the Admin sends them through
Resend from its Vercel cron every minute (`/api/cron/work`, which starts
with the emails). Staff bookings send nothing.

1. Email: `RESEND_API_KEY` and `EMAIL_FROM` in the Admin's Vercel
   Production (the same as [Quote emails](#quote-emails)); `ADMIN_ORIGIN`
   puts a link to the appointment in each shop alert. While email is off
   the emails wait in the queue and go out once it is on.
2. The cron: `vercel.json` deploys it with the Admin. Without
   `CRON_SECRET` it sends the booking emails and does nothing else; once
   `CRON_SECRET` is set in Vercel Production, Vercel sends it, the route
   refuses other callers, and the other background work runs too
   ([the cron](#shopify-the-cron-and-the-queue)).
3. Recipients: Settings → Shop hours and closures → **Booking emails**
   (admin; [USER-GUIDE](USER-GUIDE.md#choose-who-gets-booking-emails-admins)).
   Staff members get alerts at the email they sign in with, active ones
   only.
4. Check what was sent (Supabase SQL editor on the hosted project, read
   only):

   ```sql
   select n.kind, n.audience, n.status, n.attempts, n.claims, n.last_error,
          n.created_at, n.sent_at
   from private.appointment_notices n
   order by n.created_at desc
   limit 20;
   ```

   `pending` with attempts 0 for more than a couple of minutes means the
   cron is not running or email is off; `failed` means five attempts
   failed (`last_error` gives Resend's reason and status), or "No result
   was recorded after 15 claims" (the sender kept stopping before it
   recorded anything: look at the cron's logs). A run sends at most 5
   emails and releases the ones it did not reach by 40 seconds, so a
   backlog drains 5 a minute.
5. Put a failed email back in the queue, once the cause is fixed (owner,
   SQL editor; the notice id from the query above with `n.id` added):

   ```sql
   update private.appointment_notices
   set status = 'pending', attempts = 0, claims = 0, next_attempt_at = now(),
       claimed_until = null, claim_token = null, last_error = null
   where id = '<notice id>' and status = 'failed';
   ```

   It goes out within a minute. Resend keeps each notice id as an
   idempotency key for 24 hours, so an email Resend had already accepted
   is not sent twice within that time.

### Switching certified ride sales on

Before the first sale (D212-D219): the waiver reviewed by a lawyer
([R-104](RISKS.md#r-104--the-rider-waiver-has-not-been-reviewed-by-a-lawyer)),
and the 125 km route's current version with its checkpoints, a maximum
time of 24 hours (1,440 minutes) and "No e-bikes" in its rules (Adventures
→ Routes → BICII 125 → edit, then publish). Then, as an admin:

1. Settings → Adventure sales → **Waiver**: **Publish a new version** with
   the reviewed text (or keep `2026-11-14`). A published version never
   changes.
2. **Certified rides → Change**: tick **Sell certified rides**, choose the
   waiver, **Save**. The site shows that waiver and riders sign it before
   paying.
3. Optional switches on the same page: **Tracker hire** (once real
   trackers are in service, D186), **Supported ride sales** (D219) and
   **Rider sharing** (live-share links and public profiles).

Switching sales off stops new purchases only; paid bookings, reviews and
fees carry on.

### A ride file that could not be read

The file reader gives an attempt back whenever the trouble is not the
file's own (Storage, the database, a slow download), so a "could not be
read" is normally a real export problem: ask the rider to export the ride
again and upload it. If you believe a file failed for another reason, staff
who verify or manage adventures can have it read again while the rider's
version is not yet sent (`requeue_adventure_file`, D228).

### Adventure emails

The same cron also sends the adventure emails (D183, D184): to riders, and
to the same booking alert recipients. They need `CRON_SECRET`,
`RESEND_API_KEY` and `EMAIL_FROM`; without email the rows wait and are not
claimed. `ADMIN_ORIGIN` puts the Admin's links in the shop alerts; the
public site's address in shop settings puts the ride page's link in the
riders' emails.

```sql
select n.kind, n.audience, n.status, n.attempts, n.claims, n.last_error,
       n.created_at, n.sent_at
from private.adventure_notices n
order by n.created_at desc
limit 20;
```

`pending` with attempts 0 and claims rising means sends are not finishing
(Resend slow, or the function cut short); `failed` means five refused or
failed sends, or 15 claims with no result. Once the cause is fixed, an
admin presses **Retry failed emails** (Settings → Adventure sales →
Health), which puts back the failed emails of the last 14 days (D211,
D232).
## Indent items on jobs closed before the guard

From `20261014000900_indent_settle_and_outside_purchase` (D149b, D149c) no
job can be completed, made ready, collected or cancelled while one of its
indent items is approved or ordered: the screens open a checklist (Fit or
Cancel item…), and the database refuses the move otherwise
(`work_order_has_unfitted_requests`). Jobs that changed status before it
reached the hosted project may still hold such items
([R-082](RISKS.md#r-082--approved-indent-parts-can-be-left-unfitted-on-a-completed-or-collected-job)).
Only those with a paid deposit are flagged (`paid_parts_not_fitted`, below);
this read-only query lists them all. It is for the owner, run once after
the migration is applied (Supabase SQL editor on the hosted project, read
only; it changes nothing):

```sql
select w.job_number, w.status as job_status, r.status as item_status, count(*) as items
from public.job_part_requests r
join public.work_orders w on w.id = r.work_order_id
where r.status in ('approved', 'ordered')
  and w.status in ('completed', 'ready_for_collection', 'collected', 'cancelled')
group by 1, 2, 3
order by 1;
```

For each job listed:

- **Completed or ready for collection:** its next move (Ready, Collected)
  opens the checklist: press **Cancel item…** with a reason, or **Change
  status** → **Reopen job…**, fit it, and complete again.
- **Collected or cancelled:** final. An admin or manager opens the job and
  presses **Cancel** on each item with a reason (D149); refund any deposit
  in Stripe ([Stripe: resolving problems](#stripe-resolving-problems)).

The same migration withdrew, once, every quote still open on a job that
was no longer open (D149c(6)); from then on a quote is withdrawn when its
job leaves the open statuses.

**After `20261014001100_indent_unfit_on_void` (D160) is applied:** it
puts back to approved or ordered, once, every indent item still marked
fitted whose job line was voided
([R-083](RISKS.md#r-083--a-fitted-indent-request-whose-line-was-voided-is-stuck-and-unflagged));
from then on voiding a fitted item's line does it at once. The one-off
raises a NOTICE with its counts, but `supabase db push` (the
`migrate.yml` run) does not print server notices, so it is not in the
run's log. Read the result from the timeline instead: the one-off records
`part_request_unfitted` with no actor for each item it puts back (a
staff void records the staff member). Read only, as above:

```sql
select w.job_number, w.status as job_status,
       e.payload->>'description' as item, e.payload->>'status' as back_to,
       e.created_at
from public.work_order_events e
join public.work_orders w on w.id = e.work_order_id
where e.event_type = 'part_request_unfitted'
  and e.actor_staff_id is null and e.actor_user_id is null
order by e.created_at;
```

No rows: nothing changed (production, 2026-10-16 SGT, after `migrate.yml`
run 16: no rows). Otherwise, for each item this query lists, open its job
and check whether the part was added again by hand after the void (a
line of the same part or service, added after the voided one, that no
indent item is on). If it was, press **Cancel** on the item with a reason
("Added by hand"; on a collected or cancelled job an admin or manager
does it); otherwise fit it again or settle it as above. Items on jobs
that are not open are also among the rows of this section's first query.

## Shopify

The integration (Phase 10, decisions D80–D89 in
[ADR-020](decisions/ADR-020-shopify.md)) is built and tested only against
the in-memory fake Shopify; nothing has run against a real store
([R-011](RISKS.md#r-011--shopify-is-not-built-and-will-be-fixture-tested-only),
[R-047](RISKS.md#r-047--the-live-shopify-adapter-is-unverified-against-a-real-store)).
Work through [Verify before go-live](#shopify-verify-before-go-live) on a
development store before connecting the shop.

### Shopify: the custom app and its webhooks

1. Shopify no longer lets a store create an admin-made custom app with a
   fixed token. Create the app in Shopify's **Dev Dashboard**, in the same
   organization as the store ("BICII Admin"), with the Admin API scopes
   `write_products`, `write_inventory`, `read_locations`, `read_orders`,
   `read_all_orders`, `write_publications` (write includes read;
   publications put a synced product on the Online Store sales channel,
   ADR-020 amendment 2026-11-13; `read_orders` and `read_all_orders` let
   BICII read the Shopify Payments fee on an order, the second for orders
   older than 60 days, D274, [Shopify: fees](#shopify-fees-d274)) on its
   version, release that version, and install it on
   the store. A changed scope list needs a new released version, which the
   store then approves: open the app from the store admin (Apps → BICII
   Admin) and press **Update** on the permissions screen; until then the
   exchanged token keeps the old scopes. After deploying a change to the
   sync, reload the Admin before pressing **Sync now**: an Admin page
   loaded before the deploy runs its actions on the previous build
   (Vercel skew protection). Put
   its **client ID** into `SHOPIFY_CLIENT_ID` and its **client secret**
   (password manager first) into `SHOPIFY_CLIENT_SECRET`; leave
   `SHOPIFY_ADMIN_TOKEN` unset, because a set token is used instead. The
   Admin exchanges them for a 24-hour Admin API token (client credentials
   grant, `src/lib/integrations/shopify/access-token.ts`) and renews it
   itself. A store that still has a legacy admin-made custom app may put
   its `shpat_` token into `SHOPIFY_ADMIN_TOKEN` instead.
2. Webhook subscriptions (the app's configuration or Settings →
   Notifications → Webhooks): `orders/paid` and `refunds/create`, format
   JSON, URL `https://<admin host>/api/shopify/webhooks`, API version the
   pinned `SHOPIFY_API_VERSION` (`src/lib/integrations/shopify/config.ts`,
   currently 2026-10). Do not subscribe `orders/cancelled` (D85). The
   signing secret goes into `SHOPIFY_WEBHOOK_SECRET`: for webhooks made
   under Settings → Notifications, the key that page shows; for webhooks
   the Dev Dashboard app subscribes, the app's client secret.
3. `SHOPIFY_SHOP_DOMAIN` is the store's own `<name>.myshopify.com` (lower
   case, with no `https://`, path or custom domain such as the
   storefront's own; a delivery naming any other shop is refused and kept
   as `shop_domain_mismatch` evidence). Any other value switches Shopify
   off, and **More → Shopify** shows the refused value (R-097). It also
   names the shop in the enforced `frame-ancestors` (D275), read when the
   app builds: after changing it, redeploy.
4. **Opening the Admin from Shopify (D275).** In the Dev Dashboard, on the
   app's version: **App URL** `https://app.bicii.sg` (the Admin's
   production address, no path), **Embed app in Shopify admin** on;
   release the version. Apps → BICII Admin in the store admin then shows
   the Admin inside the Shopify admin; staff sign in there once (that
   session is separate from the one at the Admin's own address). If the
   page stays blank: open the browser console; a "Refused to frame" error
   naming `frame-ancestors` means the frame's parent is not
   `admin.shopify.com` or the shop's own address (check
   `SHOPIFY_SHOP_DOMAIN` and redeploy); a sign-in that does not stick
   means the browser refuses the partitioned cookie (Safari is unverified,
   R-136): open the Admin at its own address instead. The camera scanner
   may not work inside the frame (R-136); type the code. Export CSV
   downloads inside the frame; a label's **Open PDF** opens a new tab,
   which asks staff to sign in once at the Admin's own address (the frame's
   session does not travel to a new tab).
5. In the Admin, an admin sets the online location and the storefront URL
   (**More → Shopify → Settings**, which calls `set_shopify_settings`; the
   Connection card there shows the webhook address to give Shopify, the
   pinned API version and whether the webhook secret is set). The storefront URL drives the public Buy-online
   link (`storefront_url/products/<handle>`, D84) and nothing else.
   `accept_test_orders` stays **off** in production: Shopify's test
   notifications are then stored as skipped `test_order` evidence and
   record nothing (D89).

What each response means (`src/lib/integrations/shopify/webhooks.ts`):
200 stored (a repeat answers `duplicate: true` and changes nothing); 401
bad signature or another shop; 400 missing Shopify headers or a body that
is not a JSON object; 413 over 1 MiB (not stored); 503 the secret or shop
domain is not configured; 500 the database could not store it (Shopify
retries). Rejected deliveries keep only capped headers, size and SHA-256,
never the body; above 30 a minute per server instance they are only
logged (`shopify_rejected_rate_limited`;
[R-048](RISKS.md#r-048--the-rejected-delivery-limit-is-per-server-instance)).

### Shopify: environment variables and fake mode

| Variable | Where | Notes |
|---|---|---|
| `SHOPIFY_SHOP_DOMAIN` | Vercel Production (the live store); Preview only a development store's | `<name>.myshopify.com`; anything else switches Shopify off, and More → Shopify shows the refused value (R-097) |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | Vercel Production (the secret Sensitive); Preview only a development store's | the Dev Dashboard app's client ID and secret, exchanged for a 24-hour token |
| `SHOPIFY_ADMIN_TOKEN` | unset, unless the store has a legacy admin-made custom app (Sensitive) | that app's `shpat_` token; used instead of the client ID and secret when set |
| `SHOPIFY_WEBHOOK_SECRET` | Vercel Production, Sensitive; Preview only a development store's | the webhook signing secret |
| `SHOPIFY_ALLOW_PREVIEW` | Vercel Preview only, and only with a development store's values | `true` lets the live adapter run in Preview; unset, Shopify is off there |
| `SHOPIFY_ADAPTER` | unset in Production and Preview | `fake` only for local development, CI and E2E |
| `CRON_SECRET` | Vercel (Production, Preview), Sensitive | the cron routes' bearer (below) |

With none set, Shopify is off: webhooks answer 503 (kept as rejected
evidence) and product syncs wait, retried with backoff, with "Shopify is
not connected". `SHOPIFY_ADAPTER=fake` swaps in the in-memory Shopify
(one per server process, deterministic ids matching the seed); env.ts
refuses it together with `SHOPIFY_ADMIN_TOKEN` and when `VERCEL_ENV` is
`production`. E2E sets it with the fixtures' secret and shop
(`playwright.config.mts`). Never point a fake-mode deployment at a
database that a real store also writes to.

### Shopify: the cron and the queue

`vercel.json` schedules one cron, `GET /api/cron/work`, every minute (D87).
It asks Postgres what is due and runs only that: Shopify jobs, booking and
adventure emails, fee reads, tracker feeds, ride files
([ARCHITECTURE](ARCHITECTURE.md#background-work)). Vercel sends
`Authorization: Bearer <CRON_SECRET>`; a missing or wrong bearer gets 401.
Without `CRON_SECRET` it sends the booking emails only and logs
"CRON_SECRET is not set: only booking emails run".

The answer is `{due, ran, failed}`: the names Postgres gave (`null` when it
gave none and every step was tried; the log then says "could not ask what
is due; running every step"), each step's own summary, and the steps that
failed (then the status is 500; the others still ran, and each failure is a
log line `background work step failed` with its step, error class and
code). A quiet minute answers `{"due":[],"ran":{},"failed":[]}` and logs
nothing. The queue's summary (`jobs`) is `{claimed, done, failed,
needsAttention, deferred}`.

A run takes up to 100 due jobs. A claimed job always runs to its end, so a
runner claims one only while that job's worst case (`MAX_JOB_MS`: seven
Shopify calls at the 10 s timeout plus 5 s, 75 s) still ends 5 s before the
routes' `maxDuration` of 300 s, that is during its first 220 s
(`lastClaimAt` in `config.ts`). While such a run is going, the ones Vercel
starts each minute leave the queue alone: a job locked in the last 80 s
means another runner has it. Every webhook also runs its own event's job
and up to 5 due jobs after it has answered (the same claim window, counted
from the request), and Publish online / Sync now / Retry run exactly the
job the RPC returned.

**Choose the Vercel plan before the first deployment.** Vercel's Hobby
plan allows only cron expressions that run at most once a day and
**fails the deployment** of any other ("Hobby accounts are limited to
daily cron jobs"), so with `vercel.json` as committed (`* * * * *`)
the Admin cannot deploy on Hobby at all. On Pro, keep it. On Hobby,
change the schedule in `vercel.json` to a daily one (for example
`"0 5 * * *"`, 13:00 Singapore) in the deploying branch, and have an
external scheduler call the cron route with the bearer every minute
(the `curl` below). Without that scheduler, emails, stock changes, retries
and deferred syncs wait until the next webhook, a staff Retry or Sync now,
or the daily run
([R-049](RISKS.md#r-049--queued-integration-jobs-wait-for-a-trigger)).
To run what is due by hand: `curl -H "Authorization: Bearer $CRON_SECRET"
https://<admin host>/api/cron/work`. Until a later release removes them,
the three routes it replaced do their own part whether it is due or not:
`/api/cron/integrations` (the queue and both fee sweeps),
`/api/cron/appointment-notices` (booking emails) and
`/api/cron/adventure-work` (adventure payments, emails, feeds, ride files
and the clean-ups).

Every five minutes the run also reads Shopify Payments fees
(`shopify_fees` in its JSON answer; [Shopify: fees](#shopify-fees-d274))
beside the jobs and the Stripe fee sweep.

**Deploy order.** The Admin tolerates the schema before
`20261224001500_background_work_due.sql` (the default rule above): until
`migrate.yml` applies it, each run tries every step of its minute, as the
three crons did, and stops claiming jobs after 40 seconds instead of 220;
a push of a whole product logs "could not forget the last push" and goes
on. The migration then clears every product's stored hash once, so a push
that stopped half way before it is not taken for a finished one: each
product's next sync sends the whole product, and nothing is queued for it.

Reading the queue: `/shopify/queue` and `/shopify/events` show each job's
status, attempts, next attempt and the human message, and the event
inspector shows each delivery (admins only: payloads hold customer data,
D86). Integration failures also appear in Today's exceptions for admins.
Logs: every webhook logs `{correlationId, topic, webhookId, eventId,
duplicate, status, outcome}` and every sync `{correlationId, productId,
jobId, mode, outcome, durationMs}`; the correlation id is stored on the
event row. A job whose result could not be stored stays `running` and is
reclaimed after 10 minutes, at most until its attempts run out (8 by
default); then it needs attention with "The last runs did not finish"
(code `integration_job_stalled`, its event failed). Check the function
logs for the timeout or crash, fix it, then Retry (three more attempts)
or Dismiss with a reason.

### Shopify: fees (D274)

Cult Commons bears the Shopify Payments fees (less GST) on an online
order, never below 0 per sale or job: the order's fee is split by amount
between its build orders' jobs (deducted when the job completes) and the
sale (the rest, shipping included); BICII bears the rest, and the share of
an unlinked build order or a cancelled job
([DATA-MODEL §19](DATA-MODEL.md#shopify-payments-fees-borne-by-cult-commons-d274)).
The fee is Shopify's fact, read with the app's token:

- **Owner action before anything is read:** in the Dev Dashboard, add the
  scopes `read_orders` (if the live version lacks it) and `read_all_orders`
  to the BICII Admin app, **release a new version**, then in the store
  admin open Apps → BICII Admin and press **Update** to approve it. Until
  then every read is refused. The Admin's exchanged token keeps the old
  scopes until it is renewed (at most 24 hours; a redeploy renews it at
  once).
- **Deploy order.** The app tolerates the schema before
  `20261125000100_shopify_fees.sql` (the default rule above): until
  `migrate.yml` applies it, a sale shows its Cult Commons without the
  Shopify fee lines and a job's totals without the Shopify columns; the
  cron's fee sweep fails its own step only and the Shopify jobs still run.
- Every five minutes the cron reads up to 5 online sales with no fee,
  sales of the last 60 days first, never-tried and newest first, starting
  none after 20 seconds (`shopify_fees`: `recorded`, `pending`, `failed`,
  `permission`, `throttled`; null while Shopify is off). The first runs
  after the deploy are the restated history (every earlier online sale).
  When the webhook's own run records a sale it also reads that sale's fee
  once; the cron's queue run does not (its fee sweep does).
- `throttled: true`: Shopify asked BICII to slow down; the sweep stopped
  for this run and tries again next run (not counted against the sale).
- `permission: true`: Shopify refused the read ("Shopify refused to show
  the order…"): the app version lacks orders access. Release and approve
  it as above; the sweep backs off on each refused sale (at most a day)
  and then reads it.
- `pending`: Shopify had not put the fee on the charge yet; the sweep reads
  again (5 minutes doubling, at most a day, 20 tries). Reports, Today, the
  sale and the job say "Provisional: Shopify has not reported the fee…".
- `failed`: Shopify or the database failed for one sale (a refusal, an
  unknown order, a timeout), noted and backed off (no limit).
- Exceptions (admins, **Shopify needs attention**, the sale), a day after
  a sale the sweep tried (warning), worded by the last attempt: "Shopify
  has not reported the fee on this online sale yet… BICII keeps reading
  it" (wait; nothing to change), "Shopify refused to show this sale's
  order… Check the Shopify app has the read_orders and read_all_orders
  scopes" (release and approve the app version as above), "Shopify no
  longer has this sale's order… Ask engineering", or "BICII could not read
  this sale's order from Shopify… BICII keeps trying" (Shopify or the
  database failed; it retries with the backoff). Or a fee in another currency / data BICII could
  not read / still not reported after 20 reads (danger: ask engineering,
  R-135).
- Not covered: card-terminal, dispute and adventure fees (R-134); a later
  charge on an edited order; a dismissed order recorded by hand (R-135).
  Verify the GST reading against one real order and the monthly invoice
  (R-135).

### Shopify: resolving problems

- **An online order needs attention** (unmapped variant, not enough stock
  at the online location, a refused line; D82): either link the variant
  (an admin, with a reason) or fix the stock, then Retry; or refund the
  order in Shopify and Dismiss the job with a reason. Its waiting refunds
  and any other delivery of the same order then close themselves.
  Nothing was recorded, so nothing is undone. A dismissal is final
  (D87): the same order or refund delivered again, even under a new
  webhook id, is skipped ("Earlier delivery closed, not recorded").
  Dismiss only an order you have refunded in Shopify or recorded by hand.
  While it needs attention, its units stay off sale in Shopify (A-04:
  the sync pushes the ledger quantity less them); recording or
  dismissing it queues the product's sync, which puts them back (D262).
- **The same order failed under two webhook ids**: fix the cause and
  Retry one; recording it closes the other as a duplicate of the same
  sale, so Today keeps no stale row.
- **A product that already exists in Shopify**: link its variant
  (`link_shopify_variant`, admin and reason). BICII then pushes only that
  variant's price and stock level once it is published online, never the
  title, description, photos, options or other variants, and shows no
  Buy-online link for it (D84).
- **Why a consigned item sells online at its asking price**: the online
  price is `private.selling_price` through `private.shopify_online_price`
  (D58, D81), the same price as its label and public page. A unique
  product whose units are priced differently refuses to sync until they
  match ("Unit U-… is priced differently…").
- **Shopify's stock differs from BICII's**: BICII is the stock truth for
  the online location (D83). A sync waits once (2 minutes) when Shopify's
  count moved since the last push, in case an order webhook is on its
  way, then overwrites it with the ledger quantity.

### Shopify: API version upgrade

1. Bump `SHOPIFY_API_VERSION` in `src/lib/integrations/shopify/config.ts`
   and read Shopify's release notes for the mutations BICII uses
   (`productSet`, `productVariantsBulkUpdate`, `inventorySetQuantities`,
   `locations`).
2. `npm run test:unit` (the GraphQL documents and error mapping are in
   `tests/unit/shopify-graphql-admin.test.ts`).
3. Verify on a development store (the checklist below), then change the
   webhook subscriptions' version.
4. Deploy. The version is part of every product's desired-state hash, so
   every published product re-pushes once; the version is stored on each
   sync row and each event.

### Shopify: rotating secrets

- Admin API token: in Shopify, rotate or reinstall the custom app, put the
  new token in Vercel, redeploy. Until then each sync that calls Shopify
  needs attention at once with `shopify_auth_failed` ("Shopify refused
  the access token…"; not retriable, so the cron does not back off and
  retry it) and shows on Today as "Shopify needs attention". After the new
  token is deployed, Retry them in `/shopify/queue`, or let the next
  change of each product supersede them.
- Webhook secret: set the new value in Vercel and redeploy at the same
  time as Shopify starts signing with it; deliveries signed with the old
  one are refused (401) and kept as `hmac_invalid` evidence. Shopify
  retries refused webhooks for a while, so a short gap loses nothing;
  check the event inspector afterwards.
- `CRON_SECRET`: change it in Vercel and redeploy (Vercel sends the
  current value).

### Shopify: verify before go-live

On a development store with the custom app, `SHOPIFY_ADAPTER` unset and
`accept_test_orders` temporarily on (with a reason), check and record here
(date, store, result):

1. The GraphQL documents in `graphql-admin.ts` validate against the pinned
   version's schema: `productSet` (identifier by handle and id,
   `synchronous: true`, `productOptions`, `variants[].optionValues`,
   `variants[].inventoryItem.sku` and `tracked`, `files[].originalSource`
   / `contentType: IMAGE`), `productVariantsBulkUpdate`, and `locations`.
2. `inventorySetQuantities`: the compare field (`changeFromQuantity`; older
   versions used `compareQuantity` with `ignoreCompareQuantity`), that
   `null` skips the check, the stale error code
   (`CHANGE_FROM_QUANTITY_STALE` or `COMPARE_QUANTITY_STALE` are mapped),
   and the `@idempotent(key:)` directive.
3. A product BICII creates is stocked at the online location so the first
   `inventorySetQuantities` succeeds (otherwise add `inventoryActivate` or
   productSet's `inventoryQuantities` on create).
4. productSet without a variant price (unpublishing a product with no
   price) keeps the existing price.
5. Whether a refund line's `subtotal` includes tax in a tax-inclusive
   store (`private.shopify_refund_line_amount`).
6. That Shopify's test notifications carry `X-Shopify-Test: true` or a
   payload `test: true` (D89).
7. The store's `taxes_included` setting (D89: tax-exclusive orders with
   tax are refused).
8. With `accept_test_orders` on: a Bogus-gateway order → `orders/paid`
   records one online sale; replay it from the Shopify admin → one sale;
   a refund → `refunds/create` records one refund. Then turn
   `accept_test_orders` off again.
9. The Vercel plan: Pro with `vercel.json` unchanged, or Hobby with the
   daily schedule and an external scheduler every minute (the cron section
   above); the first deployment succeeds and `/api/cron/work` answers 200
   with the bearer.
10. Preview deployments have no live-store `SHOPIFY_*` values (unset, or a
    development store's with `SHOPIFY_ALLOW_PREVIEW=true`).

### Shopify: purging old webhook data

Shopify webhook bodies hold customer names, emails and addresses
(`integration_events.payload`, admins only). Nothing removes them
automatically (D88, [R-040](RISKS.md#r-040--shopify-webhook-payloads-hold-customer-personal-data-until-purged-by-hand)).
The owner runs, by hand, as the database owner (SQL editor of the hosted
project, or `psql` locally):

```sql
select * from private.purge_integration_events(interval '90 days');
```

It deletes rejected deliveries last seen more than that long ago and
clears the payload of processed or skipped events processed before then
(the row, its outcome and its result stay); it refuses anything under 30
days and never touches failed or pending events or events with an open
job. No API role can run it and there is no cron.

## Stripe payments

Adventure ride files (D176) are read by the Vercel cron (`/api/cron/work`,
[above](#shopify-the-cron-and-the-queue)) every minute one waits, at most 3
a run and after its other work; they wait while `CRON_SECRET` is unset. A
file that cannot be read shows the rider a plain reason; one whose run died
is retried, and fails visibly after three attempts.

Tracking feeds (D190): the same cron reads tracker positions. To add the
shop's SPOT feed once trackers exist:

1. In SPOT's account, create a shared feed covering the trackers and copy
   its feed ID (and set a password if wanted).
2. In the Admin's Vercel Production, add `TRACKING_FEED_SHOP` with the feed
   ID (and `TRACKING_FEED_SHOP_PASSWORD` if it has one), then redeploy.
3. Adventures → Trackers → **Feeds** → **Add feed** (admin): SPOT, the
   variable name `TRACKING_FEED_SHOP`, **Read this feed** ticked.
4. Within a few minutes the feed shows "Reading" and a last read time;
   "Failing" shows the reason (an unset variable, a wrong ID, SPOT
   unavailable). Requests are at least 150 seconds apart per feed.

Positions belong to a ride only between the rider's Start Ride and Finish
Ride while they hold the tracker; a missed Start is corrected by verifying
staff with a reason (`correct_adventure_capture`).

Once an hour, at 7 minutes past, the same cron deletes what has expired, at
most one batch of each: tracker messages that belong to no ride, 30 days
after they arrive (1,000; D203), waiver signatures never used for a
booking, after 7 days (500; D236), and the stored files of removed or
abandoned uploads (200; D230). Settings → Adventure sales → Health is the
first place to look when something seems stuck.

Adventure certifications (Adventures Phase B, D167) use the same Stripe
account, webhook endpoint (`/api/stripe/webhooks`), signing secret and
events: nothing changes in the Stripe Dashboard. Their Checkout Sessions
carry `bicii_subject=adventure` and land in `adventure_payments`, never in
a job's payments. The public site starts them through the Admin's
`POST /api/adventures/checkout`, which needs `NEXT_PUBLIC_PUBLIC_SITE_URL`
(the return pages). Nothing is sold until an admin turns adventure sales on
with the published waiver riders sign (`set_adventure_sales`; Settings →
Adventure sales → Certified rides).

Customer payments through Stripe Checkout (Phase 14, D150–D159 in
[ADR-025](decisions/ADR-025-stripe-payments.md)). Steps 1 and 2 (the
database, the adapter, the webhook route, the quote page's deposit,
Settings → Customer payments and the job's Customer payments card) are
built and tested against the in-memory fake; step 3 (payment links for a
job's balance, an admin's counter payments and Reports' Customer
payments) is in production, its database since 2026-10-17 SGT (PR #34)
and its app since 2026-10-18 SGT (PR #36), and its balance flow has not
yet been rehearsed in Stripe's test mode (steps 11 and 12 of
[Stripe: verify before go-live](#stripe-verify-before-go-live)). Stripe
stays **off** in production until every variable below is set and right
for the deployment (D157); while it is
off the webhook route answers 503 and keeps each delivery as rejected
evidence, and nothing else changes. Once step 2's migration is applied
the deposit percent is 0, so no quote asks for a deposit and nothing is
gated; if the hosted database lacks the step 2 views, the job page says
that it couldn't load what is paid rather than failing. Work through
[Stripe: verify before go-live](#stripe-verify-before-go-live) with test
keys before switching on.

### Stripe: account and webhook endpoint

1. A Stripe account for the shop's Singapore entity (the owner created it;
   live since 2026-10-15).
2. In the Dashboard, Settings → Payment methods: **Cards** and **PayNow**
   on; **Adaptive Pricing off** (so amounts stay in SGD). BICII never sends
   `payment_method_types`; the Dashboard decides the methods.
3. Developers → Webhooks → Add endpoint: URL
   `https://<admin host>/api/stripe/webhooks`, API version
   **`2026-09-30.endive`** (snapshot payloads; the version pinned in
   `src/lib/integrations/stripe/config.ts`), subscribed to exactly these 7
   events: `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`,
   `refund.created`, `refund.updated`, `refund.failed`. Anything else is
   stored and ignored (`type_not_handled`). Stripe's own suggestion for
   refunds, `charge.refunded`, is one of those: with it alone a refund
   reaches the job only when someone presses *Check with Stripe* (seen in
   the live test of 2026-10-15), so check that the three `refund.*`
   events are selected.
4. Reveal the endpoint's **signing secret** (`whsec_…`) and put it into
   Vercel Production as `STRIPE_WEBHOOK_SECRET` (Sensitive). Test mode and
   live mode endpoints have different secrets.
5. **No Checkout custom domain.** Do not add one under Settings → Checkout
   and Payment Links → Custom domains: once its DNS verifies, Stripe
   switches every new session's URL to it, and BICII sends customers only
   to `https://checkout.stripe.com` (an open-redirect guard), so every Pay
   deposit would answer "unavailable" (logged as `checkout redirect
   refused`). Stripe does not offer custom domains in test mode, so the
   rehearsal below cannot catch it. If the shop wants one, engineering
   must first allow its host
   ([R-088](RISKS.md#r-088--the-quote-link-is-a-payment-capability-that-reaches-stripe)).

What each response means (`src/lib/integrations/stripe/webhooks.ts`): 200
stored and applied (a repeat answers `duplicate: true` and changes
nothing); 400 a bad or stale signature, a body that is not a JSON event,
or a test event on a live endpoint (or the reverse); 413 over 1 MiB (not
stored); 503 Stripe is off here; 500 storing or applying failed and
everything rolled back (Stripe retries for up to 3 days, and a
`not_recorded` row is kept). Rejected deliveries keep only capped headers,
size and SHA-256, never the body; above 30 a minute per server instance
they are only logged (`stripe_rejected_rate_limited`).

### Stripe: restricted key

Developers → API keys → Create restricted key ("BICII Admin") with
exactly four permissions, as Stripe's permissions reference
(docs.stripe.com/keys/permissions-reference) names them:

| Dashboard resource | Access | Permission | What BICII calls with it |
|---|---|---|---|
| Checkout Sessions | Write | `checkout_session_write` (includes read) | create, retrieve and expire a session |
| Charges | Read | `charge_read` | list a payment's refunds (`GET /v1/refunds`: Stripe files refunds under Charges) |
| PaymentIntents | Read | `payment_intent_read` | *Check with Stripe* on a Checkout that completed unpaid ([R-086](RISKS.md#r-086--a-payment-stays-pending-until-stripes-webhook-arrives)), and the fee read below |
| Balance | Read | `balance_read` | D273: the fee Stripe charged, read as the PaymentIntent with `latest_charge.balance_transaction` expanded (`GET /v1/balance_transactions/{id}` is `balance_read` in the reference; the expansion reaches the same object). **Owner action**: add it to the existing key (Edit key → Balance: Read), no redeploy needed |

Nothing else. Copy it once (`rk_live_…`) into Vercel Production as
`STRIPE_SECRET_KEY` (Sensitive). A full secret key (`sk_…`) also works
but grants far more; prefer the restricted one. A missing Charges or
PaymentIntents permission does not stop payments (webhooks need no key
permission), but *Check with Stripe* then says Stripe's payment or its
refunds couldn't be read because Stripe refused the key; add the
permission to the key in the Dashboard.

### Stripe: environment variables and fake mode

| Variable | Where | Notes |
|---|---|---|
| `STRIPE_SECRET_KEY` | Vercel Production only, Sensitive; locally a test key or unset | `sk_`/`rk_`; live only in Production, test only elsewhere |
| `STRIPE_WEBHOOK_SECRET` | the same | the endpoint's `whsec_…` |
| `STRIPE_ADAPTER` | unset in Production and Preview | `fake` only for local development, CI and E2E |
| `ADMIN_ORIGIN` | Vercel Production `https://<admin host>`; locally `http://localhost:3000` | the Admin's own origin, no path; never derived from the request |

`stripeConfig` (`src/lib/integrations/stripe/client.ts`) checks them in
this order and names the first problem as the reason Stripe is off
(Settings → Customer payments shows it in words, and the `stripe off`
warning in the logs carries the code). None of these stops the app:

| Reason | Means | Fix |
|---|---|---|
| `preview` | a Vercel Preview deployment | none: Stripe never runs in Preview (no staging database, D157) |
| `not_configured` | no `STRIPE_SECRET_KEY` (and no fake) | set the key |
| `key_invalid` | not an `sk_`/`rk_` test or live key | paste the key again (a publishable `pk_` key is wrong) |
| `test_key_in_production` | a test key with `VERCEL_ENV=production` | use the live restricted key |
| `live_key_outside_production` | a live key anywhere but Production | use a test key locally; never copy the live key elsewhere |
| `webhook_secret_missing` | no `STRIPE_WEBHOOK_SECRET` | set the endpoint's signing secret |
| `webhook_secret_invalid` | not `whsec_…` | paste the signing secret again (not the endpoint id) |
| `service_role_missing` | no `SUPABASE_SERVICE_ROLE_KEY` | set it (sign-in needs it too) |
| `origin_invalid` | `ADMIN_ORIGIN` unset, not https (http only for localhost), with a path, query or hash, or a loopback host (`localhost`, `127.0.0.1`) in Production | set `https://<admin host>` |

`STRIPE_ADAPTER=fake` swaps in the in-memory Stripe (one per server
process): Pay deposit returns straight to the success URL, and payments
are confirmed by posting signed events to `/api/stripe/webhooks`
(`tests/fixtures/stripe.ts` builds and signs them). env.ts refuses the
fake together with `STRIPE_SECRET_KEY` and when `VERCEL_ENV` is
`production`.

### Stripe: switching on

1. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `ADMIN_ORIGIN` in
   Vercel Production (the keys Sensitive) and redeploy.
2. Check that Settings → Customer payments says **Live** and shows the
   webhook endpoint to paste into the Dashboard.
3. From the Dashboard's endpoint page, send a test delivery: expect it kept
   as rejected `livemode_mismatch` evidence (a test event on a live
   endpoint) or, for a live event of another type, `type_not_handled`.
4. Do [the go-live rehearsal](#stripe-verify-before-go-live) with test keys
   locally, if not done already.
5. Raise the deposit in Settings → Customer payments (D151's build
   default is 50%; the owner set 100% in production on 2026-10-15 SGT):
   its **Change** refuses anything above 0 while Stripe is off.
6. Make one live deposit yourself before any customer does: on a test
   job, quote one cheap part to your own phone (the deposit must come to
   S$0.50 or more), approve it, press Pay deposit and pay. Check that the
   job's Customer payments card shows it paid, refund it in the
   Dashboard, and check that the card shows it refunded. Then cancel the
   part (with a reason) and the test job; don't complete or collect a test
   job with the part unfitted (that is how the 2026-10-15 test ended, R-082;
   if it happens, follow "Payment issues" below). If anything is wrong, set
   the deposit back to 0 (below) and follow
   [Stripe: resolving problems](#stripe-resolving-problems).

**Switching off:** set the deposit to 0 first (so no quote asks for a
payment nobody can make), then remove the keys and redeploy.

### Stripe: fees (D273)

Cult Commons of a completed job bears the Stripe fees (less GST) on the
job's paid Stripe payments, never below 0 per job; BICII bears the rest
and every fee on a cancelled job ([DATA-MODEL §19](DATA-MODEL.md#stripe-fees-borne-by-cult-commons-d273)).
The fee is Stripe's fact, read by BICII with its own key:

- Every five minutes the cron (`/api/cron/work`) reads up to 5 paid
  payments with no fee, oldest first, beside the Shopify jobs, starting
  none after 20 seconds (`stripe_fees` in its JSON answer: `recorded`,
  `pending`, `failed`, `permission`). The first runs
  after the deploy are the backfill of every earlier payment
  (production had 3 on 2026-11-24): past days' Cult Commons restate (D101).
- **Check with Stripe** on a paid payment reads its fee too, and so does
  the customer's return from a deposit or balance Checkout that finds the
  payment paid (once, best effort: a failure there is only logged).
- `failed`: Stripe or the database failed on that payment (a 404 after a
  key or account change, a refused request, a timeout). The sweep notes it
  (`note_stripe_fee_read_failed`) and backs off on that payment (5 min
  doubling, at most a day, no limit), reading never-tried payments first,
  so one stuck payment never blocks the rest.
- `pending` means Stripe had no balance transaction yet (cards settle
  within minutes; PayNow after the payment); the sweep backs off (5 min
  doubling, at most a day, 20 tries). The job's totals and Reports say
  "Provisional: Stripe has not reported the fee…" until it is read.
- `permission: true`, or *Check with Stripe* saying Stripe refused the
  key: the key lacks **Balance: Read** ([Stripe: restricted key](#stripe-restricted-key)).
  Add it; the next run reads the fees. Payments are never blocked.
- Exceptions (admins): "Stripe's fee on a payment for this job has not
  been read yet…" (warning, a day after payment) or "Stripe charged this
  payment's fee in another currency…" (danger; nothing is recorded: ask
  engineering, R-134).
- Not covered: dispute fees, card-terminal fees on counter payments,
  adventure payments (R-134). Shopify Payments fees: [Shopify: fees](#shopify-fees-d274) (D274).

### Stripe: rotating keys

- Secret key: create a new restricted key with the same four permissions,
  set it in Vercel, redeploy, check Settings → Customer payments says
  Live, then roll or delete the old key in Stripe.
- Webhook secret: use the endpoint's **Roll secret** with a 24-hour
  expiry. During the roll Stripe signs with both secrets and BICII accepts
  any matching `v1`, so put the new secret in Vercel and redeploy within
  the 24 hours: there is no downtime.

### Stripe: resolving problems

- **A customer says they paid but the job shows the deposit due.** Press
  *Check with Stripe* on the job's Customer payments card: the server
  re-reads the session (and, when Checkout completed unpaid, its
  PaymentIntent) and its refunds, and applies what Stripe says. Otherwise
  find the delivery: the `stripe_events` row by the request's correlation
  id (admins only), and the endpoint's delivery log in the Dashboard (a
  500 there means Stripe is retrying; a 400 means the signature or mode is
  wrong).
- **"Being confirmed" for days.** An asynchronous payment that failed
  leaves its session complete and unpaid; only
  `checkout.session.async_payment_failed`, or the PaymentIntent, says it
  failed. *Check with Stripe* reads the PaymentIntent and records the
  failure, which puts the deposit back to due. If it still shows "Being
  confirmed", look the payment up in the Dashboard; a lost
  `async_payment_failed` can also be resent from the endpoint's event list
  (for 15 days).
- **"Stripe has no record of this Checkout."** *Check with Stripe* (and
  Pay deposit, which answers "unavailable") cannot find the pending
  session under the current key: the shop moved to another Stripe account
  while a deposit Checkout was open, or, locally, the fake restarted. The
  payment stays pending and blocks Pay deposit on that quote; an admin or
  manager can still order with a reason. Before switching Stripe accounts,
  make sure no deposit payment is pending (the job cards show "Checkout
  open" or "Being confirmed"). Locally, `npm run db:reset` clears it. In
  production, ask engineering: there is no in-app way to close such a row
  ([R-086](RISKS.md#r-086--a-payment-stays-pending-until-stripes-webhook-arrives)).
- **"Stripe's payment or its refunds couldn't be read."** The session was
  checked and recorded, but the payment's PaymentIntent or its refunds
  were not. The rest of the line gives one reason; when both reads
  failed, the worse of the two (in this order):
  - "Stripe refused the key. An admin should check the Stripe key's
    permissions": Stripe answered 401 or 403 (`stripe_auth_failed` in the
    logs), so the restricted key lacks Charges: Read or PaymentIntents:
    Read ([Stripe: restricted key](#stripe-restricted-key)); add it in the
    Dashboard.
  - "BICII could not use Stripe's answer": Stripe answered, but with a
    400, a not found or a response BICII could not read
    (`stripe_request_failed`, `stripe_not_found`, `stripe_bad_response`).
    Trying again will not help: ask engineering, giving the job number
    and when *Check with Stripe* was pressed. The screen shows no request
    id; engineering finds the server log line `stripe call failed` (`op`
    `refresh_intent` or `refresh_refunds`, with the payment id, the code
    and the status, never the key).
  - "Stripe could not be reached; try again in a few minutes": a network
    error or timeout, a 409, a 5xx or a 429 (`stripe_unavailable`,
    `stripe_rate_limited`), which a
    later Check with Stripe usually clears; if it persists, check
    Stripe's status page and then ask engineering in the same way.
- **`not_recorded` deliveries.** Storing or applying raised; Stripe
  retries. Look at the logs for the correlation id; once a retry succeeds
  the verified row exists and nothing more is needed.
- **Events needing attention** (admins, on Exceptions):
  `payment_not_found` (paid metadata naming no BICII payment),
  `session_mismatch` (another session for the same payment),
  `livemode_mismatch` (a session or refund of the other mode),
  `currency_mismatch` (a refund in another currency),
  `read_mismatch` (a read that is not the payment's session or payment),
  `unexpected_payment_status`. Each Stripe object is listed once per
  problem, however many events or *Check with Stripe* reads repeat it,
  dated from the first in the last 30 days. A refund in another currency
  or stored mode that BICII would otherwise count (linked to its payment,
  not failed or canceled) is listed only as the payment issue below
  (`refund_not_counted`); once it fails or is canceled it moves here, so
  it is never dropped. Each is Stripe's record kept as evidence; check
  the session or refund in the Dashboard and refund there if the money is
  not the shop's to keep.
- **Payment issues** (on the job's Customer payments card for every
  staff member, and in Exceptions for admins and managers): paid on a cancelled job or cancelled parts, paid twice, a
  different amount, a refund that failed or exceeds the payment, a refund
  in another currency or mode than the payment (recorded, not deducted:
  `refund_not_counted`), a payment still pending after its session
  expired. BICII records them and never refunds on its own (D155, D159);
  check each in the Dashboard and decide there.
- **"$… is held for parts that are not on this job" / "…that never went
  on this job"** (`paid_parts_not_fitted`,
  [R-082](RISKS.md#r-082--approved-indent-parts-can-be-left-unfitted-on-a-completed-or-collected-job)):
  the job was completed or collected with an approved part never fitted,
  so the part is not on the bill (only a job closed before
  `20261014000900`'s guard can be in this state, or one whose fitted item
  `20261014001100`'s one-off put back to approved, D160:
  [Indent items on jobs closed before the guard](#indent-items-on-jobs-closed-before-the-guard)).
  If the job is completed or ready for collection and the part was
  supplied: **Change status** → **Reopen job…**, **Fit** it, then
  complete again; the issue clears. Otherwise
  (or once the job is collected or cancelled): an admin or manager
  presses **Cancel** on the item, gives the reason (D149: only they can
  on a collected or cancelled job; the job stays closed), then refunds the
  deposit in the Dashboard (*Open in Stripe*). The issue becomes "…every
  part it was for is cancelled…" and clears when Stripe's refund arrives
  (press *Check with Stripe* if it shows "Refund pending"). When other
  parts of the same quote were fitted, the sentence reads "$… is held; $…
  of it is for parts…": refund only that second amount (the rest pays for
  the fitted parts, which are on the bill); after the cancel there is no
  "every part … cancelled" issue, and on a collected job the card's "…was
  paid online above this job's bill…" shows what is still held beyond the
  bill. If the customer agrees the money counts towards other work, note
  that on the job's timeline instead of refunding. An item left on a
  quote the customer never answered ("Not answered") holds no deposit; on
  a collected or cancelled job an admin or manager cancels it the same
  way, which withdraws the quote. The production test job of
  2026-10-15 (J-000002) is closed out this way once the change is
  deployed.
- **"The deposit of $… was paid online and at the counter."**
  (`paid_online_and_counter`, Phase 14 step 3, D161): staff recorded
  the deposit at the counter and the customer also paid it online. Decide
  with the customer which to keep: refund the online payment in the
  Dashboard (*Open in Stripe*), or, if the counter money was handed back,
  an admin or manager presses **Given back…** on the counter row. The issue clears
  when either lands.
- **"$… more than this job's bill of $… has been paid."**
  (`paid_above_bill`, D161): a completed, ready or collected job holds at
  least S$0.50 above its bill (online and counter together). Refund the
  extra in the Dashboard, or give the counter money back at the counter
  and have an admin or manager record it: **Given back…** on the counter payment,
  then, for a partial give-back, a new counter payment for the amount
  kept, dated today (not back-dated, or that day counts twice). If the
  customer agrees the money counts towards other work, note that on the
  job's timeline instead.
- **An open Stripe page after a counter payment** ("An online payment
  page may still be open for this job; use Check with Stripe.", or "…has
  just gone through…";
  [R-092](RISKS.md#r-092--open-checkout-tabs-can-still-be-paid-for-up-to-60-minutes)):
  recording a counter payment, or sending a new link, closes the job's
  open Checkout sessions at Stripe where it can. When it could not (Stripe
  unreachable or off), the customer's page stays payable until its
  session expires (60 minutes at most). Press *Check with Stripe* on the
  card's "Checkout open" payment; if the customer paid anyway, the card
  shows it paid and one of the issues above: refund it in Stripe or give
  the counter money back.
- **A payment link the customer says stopped working**: it was replaced,
  the job was reopened or collected, or it expired (the card shows the
  live link's line, or none). Send a new one from the card. A link is
  shown once; a lost link cannot be read back.
- **Refunds** are made in the Stripe Dashboard and appear on the job on
  their own from `refund.*` events (D155). **Counter money is given back
  outside BICII** (cash from the till, the shop's terminal or its own
  PayNow): BICII moves no money; an admin or manager then records it with
  **Given back…** on the counter row, on the day the money went back (D161d).
- **Disputes** are handled in the Dashboard; BICII does not record them
  ([R-089](RISKS.md#r-089--what-bicii-does-not-record-or-cannot-apply-from-stripe)).
  Note the outcome on the job.
- **Purge.** Rejected deliveries hold no body, only headers, size and a
  hash. The owner may delete old ones by hand, as the database owner:

  ```sql
  select private.purge_stripe_events(interval '90 days');
  ```

  It refuses anything under 30 days and never deletes verified events or
  reads. No API role can run it and there is no cron.

### Stripe: verify before go-live

Locally, with **test** keys (`sk_test_`/`rk_test_`), `STRIPE_ADAPTER`
unset, `ADMIN_ORIGIN=http://localhost:3000`, and the Stripe CLI forwarding
events: `stripe listen --forward-to localhost:3000/api/stripe/webhooks
--latest` (its printed `whsec_…` is `STRIPE_WEBHOOK_SECRET`). Record each
here (date, result):

1. An S$0.50 deposit is paid by card and the payment shows paid.
2. Replaying the event (`stripe events resend <evt_id>`) changes nothing.
3. A partial refund from the Dashboard shows as partly refunded.
4. A PayNow payment completes (and what `payment_status` it has at
   `checkout.session.completed`).
5. A refund that succeeds then fails (test card 4000000000005126) puts the
   amount back.
6. A forged signature (any body with a made-up `Stripe-Signature`) gets
   400 and is kept as `signature_invalid`.
7. The logged `payment_method_types` of a new session includes `paynow`.
8. Refund ids start `re_` (cards) or `pyr_` (PayNow).
9. With Adaptive Pricing off, `amount_total` stays in SGD.
10. With the **restricted** test key (`rk_test_…`, the three permissions
    above), *Check with Stripe* on a paid test payment that has a refund
    reports no error (it lists the refunds), and on a Checkout left
    "Being confirmed" it reads the PaymentIntent.
11. A balance rehearsal (Phase 14 step 3, D156): complete a test job,
    **Send payment link** with **Copy link**, open it in a private window
    (the page and its `?balance=returned` return answer with
    `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex` and
    a `Cache-Control` containing `private` and `no-store`, as
    `tests/e2e/payments.spec.ts` checks), pay by card in test mode, and
    check that the card shows the balance **Paid** and the page "Nothing
    is left to pay. Thank you."; the session's metadata names
    `bicii_kind: balance` and no quote.
12. On another test job, press Pay on the link and leave Stripe's page
    open; send a new link: the old link reads "replaced or stopped" and
    the Dashboard shows its session expired. Press Pay again on the new
    link, leave it open, then record a counter payment as an admin: that
    session is expired too, and the sheet says nothing more (or says why).

## Label printers

Phase 8 prints through the browser or a PDF; there is no printer driver
or hardware adapter until Phase 12
([R-012](RISKS.md#r-012--label-printer-hardware-is-unknown)). Nothing below
has been tried on the shop's printer yet
([R-075](RISKS.md#r-075--label-output-is-unverified-on-a-real-label-printer-and-on-ios)).

1. Prerequisite: the public website address is set (previous section);
   until then every Print label is disabled.
2. Browser print ("This device (browser print)", the default printer):
   add the label printer to the iPad or iPhone through AirPrint (or to a
   desktop's printers). In the print dialog choose that printer, paper 58
   × 40 mm (or the template's size), margins None, scale 100%, and no
   headers or footers. Each label prints on its own page.
3. PDF ("PDF download"): for a printer without AirPrint, or when Safari
   scales the page. Open PDF opens the job's PDF (exact page size,
   standard fonts) in a new tab; then Share → Print, or print from the
   printer's own app, at 100%.
4. Calibration: print one label and compare. If it is shifted, Settings →
   Labels and printers → the printer → offsets (0.5 mm steps, −5 to 5 mm,
   per printer); print again. Other label stock: add a template with its
   size (the editor's preview refuses a layout that does not fit).
5. Confirm every job: "Yes, all printed" or "Something went wrong…" with
   the reason. Unconfirmed jobs wait under Labels → To confirm
   ([R-076](RISKS.md#r-076--print-success-is-confirmed-by-hand)). A wrong
   print is marked failed and printed again from the record (Print again
   makes a new job); a finished job's PDF answers 409 by design.

Record the first real test print of each built-in template, with both
printers, here (date, device, printer model, result).

## Purchasing: suppliers and reorder points before go-live

The seed's suppliers and purchase orders (Velo Parts, Tropic Tyre, Old
Spoke; PO-000001 to PO-000005) are demo data and never reach a hosted
project. Before the shop orders through the Admin:

1. **Who buys.** Give the people who order and receive Manage purchasing
   (Settings → Staff); it shows them purchase costs on purchasing screens
   (D60; [OPERATIONS](OPERATIONS.md#product-administration)).
2. **Suppliers.** Purchasing → Suppliers → New supplier for each real
   supplier: name, contact, phone, email, website and BICII's account
   number with them.
3. **Links and reorder points.** On each counted, shop-owned product the
   shop buys: Suppliers & orders → Add supplier (supplier SKU, lead days,
   Preferred), and a reorder point on the product (Edit), so Reorder can
   suggest quantities (D66). Consigned products are never linked or
   ordered.
4. **Opening costs.** A product's cost becomes the actual cost of its
   latest delivery (D5, D63); check the costs entered before go-live,
   because the first deliveries overwrite them.

## Reclassifying shop stock as consigned

For a product entered as shop stock that is really a consignor's (D162,
[R-095](RISKS.md#r-095--consigned-stock-entered-as-shop-stock-needs-an-admins-correction)).
An admin does this with **Change owner** on the product page
([USER-GUIDE](USER-GUIDE.md#change-who-owns-a-product-admins)). For many
products at once, or if the page is unavailable, an admin runs
`reclassify_as_consignment` from the Supabase SQL editor as themselves:
the function checks the caller's staff role, so it must run as the
admin's login, not as `postgres`. Find the consignor's id first
(Consignment → the consignor; the address bar ends with it), make one new
item id per product and keep it, so a re-run replays instead of taking
the stock in twice:

```sql
begin;
select set_config('request.jwt.claims', json_build_object(
  'sub', (select auth_user_id from public.staff
          where email = lower('admin@example.com') and role = 'admin' and active),
  'role', 'authenticated')::text, true);
set local role authenticated;
select * from public.reclassify_as_consignment(
  item_id => '00000000-0000-4000-8000-000000000000',  -- gen_random_uuid(), kept
  product_id => (select id from public.products where short_id = 'P-000000'),
  consignor_id => '00000000-0000-4000-8000-000000000000',
  agreed_amount_owed => 10.00,                        -- per unit
  reason => 'Entered as shop stock; the consignor''s items');
commit;
```

One row comes back with the new C- number and the quantity taken in (no
C- number when the product had no stock). An error names what stops it
(DATA-MODEL §16); nothing is changed then. Check the product's page: its
stock is unchanged and a **Consignments** card lists the new item. A
wrong agreed amount is fixed on the item with **Edit terms** before it
sells.

Production, 2026-10-28 SGT (after `migrate.yml` run 21 applied
`20261028000100`): the owner's 25 products entered that day were
reclassified in one transaction this way, as the owner's admin login, at
the owner's request. 24 items were received (one product had no stock, so
only its owner changed), each dated when its product was entered, with
the amount owed = the cost entered (0.00 where none was entered) and the
asking price = the product's price. Checked read-only afterwards: every
product's on-hand unchanged, consignment-owned, its item active with
those amounts, and no stock reconciliation issue. The run made each item
id from `md5(...)::uuid` (so a re-run would replay), which carries no RFC
4122 version: 23 of the 24 items then failed every Admin form that sends
an item id ("Check the highlighted fields." with nothing highlighted, the
owner's Edit terms that evening) until the app's id checks moved to
`z.guid()` (R-095). Use `gen_random_uuid()` and keep the ids if you run
this again.

## When reconciliation or exceptions show a problem

Reports → Exceptions and Inventory → Reconcile stock (Phase 9, D106–D108)
are read only: they never fix anything, and an exception clears by itself
once its cause is fixed. Fix through the record the row opens. Stock
movements are the ledger, so a correction is always a new movement with a
reason, never an edit.

| Issue (code) | Means | Likely cause | Fix in the app |
|---|---|---|---|
| Stock below zero (`negative_on_hand`, exception `negative_stock`) | The ledger has fewer than zero at a location | A part used on a job before the stock was received (allowed, D23) | Count the shelf; receive the missing delivery, or Adjust stock with a reason |
| `unit_count_mismatch` | A unique product's items in stock at a location differ from the ledger's count | A unit's status or location changed outside a movement | Open the product with **Open stock reconciliation**: the Unique items rows name the item; follow that item's row |
| `unique_movement_without_unit` | A movement of a unique product names no item | Data entered outside the app | Report it (an RPC or data defect) |
| `ledger_out_of_range` | The ledger counts one item more than once, or in two places | Data entered outside the app | Report it with the item's movement history |
| `sale_without_sold_status` | The ledger says sold, the item is not marked sold | A status changed outside a sale | Report it; do not re-sell |
| `sold_without_sale` | Marked sold with no sale or completed job | A status changed outside a sale | Report it |
| `held_without_open_job` | Held for a customer, but the ledger's last movement is not an open job's | A hold the job flows did not make | Report it (a plain stale hold, the item held with no open job using it, is the separate `unit_hold_stale`: open the item and release it, or use it on the job) |
| `in_stock_without_ledger` | Marked in stock, but the ledger says it left | A status changed back without a movement | Report it; count the item first |
| `ledger_without_stock_status` | The ledger has it in stock, the item says otherwise | A status changed without a movement | Report it with the item's movement history |
| `location_mismatch` | The item's location is not where the ledger last moved it | A location edited outside a transfer | Report it; a transfer moves both together, so it does not repair a mismatch |
| `consignment_status_mismatch` | The consignment record and the item disagree (sold or returned) | A return or sale recorded on only one side | Open the consignment item; report it |
| Unsettled consignment (`unsettled_consignment`) | Money owed to a consignor longer than the threshold after the latest sale | A payout not recorded | Consignment → the consignor → Record a payment (settle), or restock if the sale was undone |
| Lines in another currency (`currency_mismatch`) | A job or sale line not in the shop currency is left out of every total (D104) | A product or price set in another currency | Void the line and add it again in SGD, or correct the product |

- **A unit or stock issue that persists after the right fix is an RPC
  bug.** Every path the app offers keeps the records and the ledger in
  step (`tests/db/stock-reconciliation.test.ts`), and Phase 4's deferred
  trigger refuses most unit drift at commit, so an item issue means
  something bypassed the app (a restore, a hand fix in SQL). Report it to the build
  agent with the item's short ID, the issue code from the CSV (Unique
  items → Export CSV) and its movement history (the item page's History
  and Inventory → Movements); never hand-edit the database to clear it.
- **Exports.** Every table on these pages has Export CSV, a snapshot of
  the moment. Exceptions export at most 200 rows and reconciliation 1,000;
  more is refused ("Fix the most urgent… first", "Choose Problems only or
  one product"); period exports stop at 50,000 rows
  ([R-057](RISKS.md#r-057--csv-exports-stop-at-50000-rows-and-refuse-when-figures-change-mid-export)).
  The link opens a new window (`target=_blank`): in the iPhone or iPad
  app, use Share → Save to Files.
- **The unsettled-consignment threshold.** An admin changes it on the
  Exceptions page (Change, 1–365 shop days, 30 by default; D107). It is
  stored in `shop_settings.consignment_settlement_alert_days`, changed only
  through `set_consignment_settlement_alert_days`, and recorded in the
  schedule history.
- **Shopify (Phase 10).** "Shopify needs attention" stays empty on this
  branch. When Phase 10 merges, its `private.integration_exceptions()`
  supplies the rows (admins only, D86/D108); Phase 9 creates a placeholder
  only when the function is absent, so Phase 10's body is kept
  ([R-058](RISKS.md#r-058--phase-9s-exceptions-migration-must-be-re-verified-when-phase-10-merges)).

## CI

`.github/workflows/ci.yml` runs `check`, `unit`, `db` and `build` side by
side on every pull request and every push to `main`.
`.github/workflows/e2e.yml` runs `e2e` on manual dispatch, nightly, and on
pull requests labelled `e2e`, in four shards on four machines: the checks
`e2e (Playwright) (chromium, 1)` to `(chromium, 4)`, and nightly `(webkit, 1)`
to `(webkit, 4)` too, the engine of Safari. Neither needs secrets: the jobs that need a
database (all but `unit` and `build`) have a Postgres 16 service container
and the devstack with its local demo keys. See TESTING.md "CI" for what
each job checks.

- **CI is red on `main`: re-run it, because migrations are waiting.**
  `migrate.yml` applies nothing until a CI run for a push to `main` is
  green, while Vercel has already deployed the new Admin. Open the newest
  red run (Actions → CI) and press **Re-run failed jobs** (**Re-run all
  jobs** if it was cancelled); once it is green the migrations follow by
  themselves. If it fails again, take it as real: merge a fix, and the
  fix's own run applies everything that waits. A new CI run started by hand
  (**Run workflow**) does not start the migrations. If a later run on
  `main` is already green, nothing is waiting.
- **The nightly E2E run is red.** It holds nothing back, but something
  staff or customers do may be broken on the live system. Each failed
  shard's artifact has the Playwright report, screenshots and traces.
  Compare the screen with what USER-GUIDE.md promises before changing a
  spec: of the four specs that were red for a month in 2026, three were out
  of date and one had found a real fault
  ([R-010](RISKS.md#r-010--e2e-is-not-a-required-check-and-branch-protection-is-unverified)).
  Then prove the fix with a run by hand (Actions → E2E → Run workflow, on
  the branch, in the browser engine that failed). A step at the end of each
  shard prints what was on the page where a test failed. Red only in
  `webkit`: take it for something that fails on the shop's iPhones and iPads
  until the page shows that the test asked for more than WebKit lets a test
  do ([TESTING "End-to-end"](TESTING.md#end-to-end-spec-273)).
- `.github/workflows/watch-main.yml` opens a GitHub issue for either
  ([R-139](RISKS.md#r-139--a-red-ci-run-on-main-holds-back-the-database-migrations)):
  "CI on main did not pass: new database migrations wait for a green run"
  and "The nightly E2E run on main did not pass". While an issue is open,
  the next such run is a comment on it. Close it when `main` is green again;
  nothing closes it by itself. A CI run that a newer push replaced ends
  `cancelled` and is not reported: the newer run answers for both.
- Create the label once: `gh label create e2e --description "Run Playwright in CI"`.
- Branch protection on `main`: require `check`, `unit`, `db` and `build`.
  (Until 2026-12-24 `unit` and `db` were one job, `test (unit + db)`: a rule
  that still required that name would wait for it forever.) They live in
  `ci.yml`, which never runs on `labeled`: a label-triggered run would post
  *skipped* check runs under those names on the head commit, and GitHub
  treats a skipped required check as passing. Keep it that way; anything
  label-driven goes in its own workflow with its own job names.
- Adding other labels while `e2e` runs does not cancel it (they get their
  own concurrency group); a new push, or removing and re-adding `e2e`,
  restarts it.
- The devstack components (about 1 GB, mostly Storage's `node_modules`) are
  cached under a key made of their pinned versions
  (`scripts/devstack/cache-key.mjs`) and a hash of `setup.mjs`. Bumping a
  version in `scripts/devstack/config.mjs` rebuilds the cache on the next
  run (a few minutes).
- Each failed `e2e` shard uploads the Playwright HTML report, traces and
  devstack logs as an artifact of its own, for 14 days
  (`playwright-<run>-<attempt>-<engine>-<shard>`). The other shards run on.
