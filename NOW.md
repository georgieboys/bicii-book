# Current state

Updated: 2026-12-25 SGT (one last check of everything the December audit
changed; branch `fix/last-check`, migration
`20261225000300_counter_money_words`, see the pull request). Whole tasks were
walked through once more at the counter, in the workshop, in the office and in
Adventures, and what was wrong is put right. **Adventures:** a rider whose
supported date was cancelled can be moved to another from their booking, and
the cancelled date still lists them; what is typed on one card of a route's
draft stays when the other is saved, and **Publish** saves it first; what a
ride's staff wrote stands on the rider's review; a manager reads which
colleague it was, there and on a date; a tracker keeps its note.
**Customers' pages:** an answer sent to a quote that already has one says so,
and the words that take a button's place are read out. **Counter money:** the
messages name managers beside admins (D272), and a job paid only at the counter
is no longer told to refund in Stripe (words only, in the view
`payment_issues`). **Forms:** a refusal out of sight is brought into view.
**Buttons** spring when they are pressed, as DESIGN says; they used to jump.
**Less motion:** on a phone set to it, a message ("Bike added") no longer comes
down onto the button it should leave free, where it took the tap. No
figure, access or stock rule changes. Verified: unit tests for each, the
counter payments' database tests, the browser tests in Chromium and in
Safari's engine (see the pull request). Not verified: a real iPhone or iPad
([R-142](docs/RISKS.md#r-142--a-lost-connection-has-not-been-tried-on-a-real-iphone)).
First next action: the owner's open questions
([PLAN §6](docs/PLAN.md#6-open-decisions-for-the-owner)); the small faults left
are in
[R-144](docs/RISKS.md#r-144--small-faults-left-by-the-audit-of-december-2026).
Before that,
Updated: 2026-12-25 SGT (the browser tests in Safari's engine; PR #153, merged
as `08cea7f`, no migrations). The browser tests had
only ever run in Chromium, while the shop works on iPhones and iPads. They now
run in WebKit, the engine of Safari, too: every night, and by hand on a branch
([TESTING, End-to-end](docs/TESTING.md#end-to-end-spec-273)). Their first runs
found two faults, both put right: a message ("PO-000013 submitted") stayed for
good, on top of a button, when it came up under a mouse that was not moving, and
a code typed on Scan before the page was ready was gone when Open was pressed.
The rest were tests that asked for more than WebKit lets a test do. Verified:
a unit test for each; the whole suite in WebKit and in Chromium on the branch.
Not verified: a real iPhone or iPad
([R-142](docs/RISKS.md#r-142--a-lost-connection-has-not-been-tried-on-a-real-iphone)).
Before that,
Updated: 2026-12-25 SGT (the stock and sales screens; PR #152, merged as
`fd914f5`, migrations `20261225000100_find_jobs_not_by_a_size` and
`20261225000200_movement_sources`, applied to the hosted project by
`migrate.yml`). From the audit of every
screen. **An item's page** begins with what a customer asks: the price and
where it is. Costs, and what a consignor is owed, stay folded away there and on
a sale until staff open them; one setting per device. **Selling:** a
one-of-a-kind item has Sell on its product's page, New sale stands on the sale
just recorded, and an item the count misses is counted in on the sale itself by
who may adjust stock. **What came back** goes into stock from its sale, and the
refund sheet asks about it; a refund alone still puts nothing back (D7).
**Counting:** Adjust stock starts from how many are on the shelf, and a count
is not recorded over a sale made meanwhile. New product takes its opening count
and one photo button shows all its photos to customers. **Finding:** Inventory
and Search show price, count and place; a stock movement links its sale or
delivery. **Purchasing:** Add line stays open for the next line, and a
delivery's labels lead back to its order. No figure, access or stock rule
changes. Verified: unit tests for each, database tests for both migrations; the
pages and sheets looked at on a local production build, phone and iPad; CI and
E2E on the branch (see the pull request). Not verified: a real iPhone or iPad.
Before that,
Updated: 2026-12-25 SGT (the office's screens; PR #151, merged as `4158337`,
no migrations). From the audit of every screen.
**Today:** what needs attention comes right after the arrivals, and no first
screen says what a consignor is owed. **Appointments:** the day's list prints
what the customer wants done and the staff note; before its day the main
button is Confirm; a cancelled booking or a no-show books its new time from
its own page with everything filled in but the time. **Money:** paying a
consignor opens on what is owed, spread over the items; Payouts names the
month beside each amount left and has a solid button only where something is
owed; Reports and Payouts stand higher in the menu. **Reports on an iPad:**
every money column is in view, and one block of figures has one size of
print. A message to a customer names no amount while Stripe is still
confirming a payment. No figure, access or stock rule changes. Verified: unit
tests for each; the pages and sheets looked at on a local production build,
phone and iPad; `payouts.spec.ts`, the first browser test of Payouts and My
pay; CI and E2E on the branch (see the pull request). Not verified: a real
iPhone or iPad.
Before that,
Updated: 2026-12-25 SGT (the workshop's screens; PR #150, merged as
`e995eb8`, migrations `20261224001700_find_jobs_by_name` and
`20261224001900_change_line_quantity`, applied to the hosted project by
`migrate.yml`). From the audit of every screen. **Finding a job:** the search finds it by its customer or its bike, a
number may be typed short (`J28`), and a bike's and a customer's page begin
with what is in the shop. **Checking in:** a bike that is found goes straight
to the work, **Create job** is there as soon as the work is typed, and the app
says when the bike is in the shop already or the phone number is on file.
**On the job:** the work, the lead and the customer's answer show in the list;
"Take this job" gives a job a lead; the newest notes and the answer to a quote
stand near the top; **Quantity…** puts a line's number right without typing
the line again; a reason to void or reopen is one tap. **At the counter:** a
finished job says what is to pay, or that nothing is on the bill, and warns of
the same payment twice. **Every form stays as it was filled in** after a
refusal: a list or a tick used to go back to its first value on the screen and
in the next save, a workshop location becoming "Shop floor". No figure, access
or stock rule changes. Verified: unit tests for each, database tests for both
migrations; CI and E2E on the branch (see the pull request). Not verified: a
real iPhone or iPad.
Before that,
Updated: 2026-12-24 SGT (a lost connection; PR #149, merged as `c0f181d`, no
migrations). **The app stays open when the
Wi-Fi drops:** it says "No connection" under the header, and the page that
was tapped opens by itself when the connection is back, instead of the
browser's error page ([DESIGN, App
shell](docs/DESIGN.md#app-shell-srccomponentsshell),
`ServiceWorkerRegistration`). A search and a photo go on by themselves too. A
save does not (ADR-001 A7): it keeps what was typed and says that trying
again is safe. **Not lost any more:** a job's note when the page is left, the
sign-in's code step when the phone drops the page, what was typed when the
session had ended, and a quote or payment link closed by a stray tap. Tabs of
jobs, bikes, products and other records are named after the record (never
after a person). No rule, figure or access changes. Verified: unit tests for
each; the connection really cut on a local production build, phone and iPad
sizes (a tab, a reload, a search, a save, a photo, a note);
`connection.spec.ts`; CI and E2E on the branch (see the pull request). Not
verified: Safari on a real iPhone or iPad
([R-142](docs/RISKS.md#r-142--a-lost-connection-has-not-been-tried-on-a-real-iphone)).
Before that,
Updated: 2026-12-24 SGT (sheets and fields; PR #148, merged as `67d5bd4`, no
migrations). From the audit of every
screen on a phone and an iPad. **1.5 hours of labour typed at check-in
became 15:** the quantity field dropped the point; it now keeps what is
typed. **Nothing typed is lost by accident:** once something was entered, a
tap beside a sheet, a swipe or Android's Back leaves it open, and Return goes
to the next field instead of saving half a form. Entering a number selects
it, so typing replaces it. The search that found nobody fills in the new
customer, also while booking. The sale sheet keeps its search under the
items, and shows cost, yield and Cult Commons only once staff open them: the
screen faces the customer. No rule, figure or access changes. Verified: unit
tests for each; CI and E2E on the branch (see the pull request). Not
verified: a real iPhone or Android phone.
Before that,
Updated: 2026-12-24 SGT (the phone and iPad layout; PR #147, merged as
`dbd22b2`, no migrations).
**What somebody opens a page for starts higher on a phone**
([DESIGN, Phones](docs/DESIGN.md#phones)): the title and its main button
share a row, every record opens with the same header, a search box says in
itself what it finds, one row of filters replaces up to three, and a row
says a thing once. Rare steps moved out of the way: Change owner to a card
near the end of the product page, the job number into the board's Filters.
**Fixed buttons stay in reach:** New job, Receive, Reorder, Check in and an
appointment's actions share one bar above the tabs, which rises with the
keyboard, and a message never lies on it. On an iPad the report figures
stand three to a row; six ran out of their boxes. No rule, figure or access
changes. Verified: twelve pages compared before and after at 390 px, ten on
an iPad (local production build, test data), with no sideways scroll; CI
and E2E on the branch (see the pull request). Not verified: a real iPhone
with its keyboard up.
Before that,
Updated: 2026-12-24 SGT (the last round trips; PR #146, merged as `f5d3dec`,
migration `20261224001600_booking_slots_clock_change`, applied to the hosted
project by `migrate.yml`). **Every staff page starts its reads beside the staff check**
instead of after it (ADR-031, point 7): one trip to the database less on
nearly every tap, about 85 to 100 ms on the hosted app. An adventure, a
sale, a report's lines and a staff member are read in one round instead of
two to four. **A photo keeps its signed address for half of its life**, so
opening a record again takes its photos from the browser instead of
downloading them. Bookable times are right on the days a time zone's clocks
change (Singapore's never do). No rule, figure or access changes. Verified:
the changed readers against the ones they replace on generated data, field
by field (735 reads of records for seven kinds of staff sign-in, 70 of
reports for an admin and a manager); the new
`page-readers.stack.test.ts` through the real API; CI and E2E on the branch
(see the pull request). Not verified: how long production's Storage lets a browser
keep a signed photo.
Before that,
Updated: 2026-12-24 SGT (background work; PR #145, merged as `542e037`,
migration `20261224001500_background_work_due`, applied to the hosted
project by `migrate.yml`). **One cron, every minute** (`/api/cron/work`): it asks Postgres what
is due and runs only that, instead of three crons that ran everything
(about 12,400 database calls on an idle day, now about 1,500; counted from
the schedules). A stock change is online within about a minute instead of
up to five. **A stock change sends Shopify the price and the quantity**,
not the whole product with its photos (ADR-020, two amendments; D87,
R-046, R-140). Verified: what is due compared with every step's own claim
function in every state; the app's own sync on the real functions with the
stand-in for Shopify; CI and E2E on the branch (see the pull request);
after the release, in the hosted project's log: `background_work_due` once a
minute, 28 of 28 answered, and nothing else but the clean-ups at minute 7.
Not verified: a real store (a counter sale should lower the online quantity
within about two minutes).
Before that,
Updated: 2026-12-24 SGT (speed, lighter pages; PR #144, merged as
`2ca1d64`, no migrations). Two batches together. **Less
script:** zod no longer reaches a page, long fixed sentences are made on the
server, the label preview reads a small table of letter widths instead of
the three fonts, the print sheet and the Supabase client load when they are
needed, and the scanner's own reader reads QR codes only.
`tests/unit/client-imports.test.ts` keeps it so. A photo asks for its upload
link and its record in one request each way. **Feedback at once:** a tapped
link dims until its page is there (`TapLink`), an error or a missing page
keeps the header, menus and photo queue, and pages that could never show
anything are no longer fetched ahead. No rule, figure or access changes.
Verified: each batch built and reviewed on its own (old and new builds
compared page by page); CI and E2E on the branch (see the pull request).
Not verified: a real iPhone (scan one label, take one photo, print one
label there after the release).
Before that,
Updated: 2026-12-24 SGT (speed, the app half; PR #143, merged as `a0bd096`,
no migrations). The Admin now calls the functions of
the entry below: the job, product, unit, consigned item and order pages,
Today and the consigned items list read in one or two requests instead of
up to 36, and start reading beside the staff check (`requireStaffWith`).
Also fewer requests: a status change is one call, Appointments reads the
schedule once, intake reads a customer's bikes with their open jobs at
once. `SearchPicker` sends one search at a time, keeps the last matches in
place, and in a sheet gives its list room instead of clipping it; services
are searched in the browser. No rule, figure or access changes. Verified:
old and new pages compared field by field on generated data (ADR-031); the
app's own readers run on the documents the functions build, in the four
database test files; CI and E2E on the branch (see the pull request).
Not verified: a real iPhone with its keyboard up. Needs the eight
migrations below on the database it runs against.
Before that,
Updated: 2026-12-24 SGT (speed, the database half; PR #142, merged as
`02550c8`; migrations `20261224000100` to `20261224001400`, eight files,
applied to the hosted project by `migrate.yml` and read there afterwards:
a job page's document in 6 to 49 ms, a product's in 9 to 44). The owner asked for the whole Admin to
be made faster and its screens best in class. Measured first: a page waited
for its many requests, not for its queries, and one day's figures were
worked out for every day since the shop opened (R-059). Built here: one
function for each heavy screen, list and search (`job_page`, `product_page`,
`unit_page`, `consignment_item_page`, `purchase_order_page`, `today_lists`,
`list_consignment_items`, `part_options`, `product_options`,
`record_photos`, `record_labels`, `stock_movements`), a day's figures for
the days asked for only (`private.shop_day_figures`), the bookable times of
a range in one statement, and a mechanic's service pay without the whole
Reports set. No rule, figure or access changes; ADR-031, R-141, DATA-MODEL
§14 and §16, TESTING. Verified in CI: the whole database suite with five new
files that compare each part with its own query for each kind of sign-in;
before that, old and new read side by side on generated data. Also merged
since the entry below: D127 (PR #140) and CI in four parallel jobs
(PR #141).
Before that,
Updated: 2026-12-17 SGT (D127 shop suggestions; branch
`feat/shop-suggestions` off `main` at `cd39325`, migration
`20261217000300_shop_suggestions`, pushed, PR open, not merged, not
applied to the hosted project). The owner decided that visitors to
bicii.sg/shops may suggest a new shop or a correction, that the Suggest
links and /shops/suggest are public while the form shows only when signed
in ("Sign in to suggest" otherwise), and that staff review the
suggestions. Built: `private.shop_suggestions` (RLS on, no grants);
`submit_shop_suggestion(kind, shop_slug, shop_name, details)` for any
signed-in login (42501 `not_signed_in`, P0001 `shop_suggestion_invalid`,
P0001 `shop_suggestion_limit` past 10 in 24 hours); `list_shop_suggestions`
and `review_shop_suggestion` for admins and managers
(`require_admin_or_manager`); the **Shop suggestions** page
(`/shop-suggestions`, in More before Reports, admins and managers only:
filter To review / Done / Dismissed / All, Done and Dismiss). PLAN D127,
ADR-023 amendment, DATA-MODEL §11/§15/§16, PRODUCT, USER-GUIDE, TESTING,
R-138. Verified locally: `npm run check` (typecheck, eslint, prettier) and
`npm run test:unit` pass; `tests/db/shop-suggestions.test.ts` and the API
surface test run in CI only (no local Postgres here; the local database
is the hosted one): see the PR's CI run. Not verified: the page in a
browser against data. The public site's form (repository `BICII`) is
built against this contract separately. First next action: review the PR;
the owner approves the merge, which applies the migration (`migrate.yml`).
Before that,
Updated: 2026-12-17 SGT (D277 and D278; branch `feat/payouts-d277-d278`
off `main` at `ff08921`, migrations `20261217000100` and `20261217000200`,
pushed, PR open, not merged, not applied to the hosted project). The owner
answered the D276 build defaults: lead-mechanic attribution and
build-package labour stay (confirmed in PLAN D276, ADR-030, R-137,
PRODUCT); "Bobby sees his own" (D277) and the reserve "Include it" (D278).
Built: `private.payout_figures` holds the figures that `payout_summary`
(admins) and the new `my_service_pay` (any active staff member, the
caller's own mechanic row and service pay payouts only) both read; **My
pay** (`/my-pay`, in More after Payouts) and "Your service pay for
<month>" on Today; a `reserve_transfer` payout kind (its own enum
migration); the reserve's transfer due = own + other − pay, transferred,
outstanding, carry-over, the month's labour and the account balance (Σ
transfers − Σ labour); Total to transfer (and Today's "To pay this month")
now includes the reserve; the reserve card gets **Record transfer**.
`payout_summary` gains a `labour` column (dropped and recreated). Verified
locally: prettier, eslint, `next typegen` + `tsc --noEmit`, `vitest run
tests/unit`; CI (workflow_dispatch): see the PR for the green run. Not
verified: the pages in a browser against data. Owner action after the
merge deploys (`migrate.yml`): on Payouts, record November's reserve
transfer if it was moved (it shows as outstanding from the tracking
month on); Bobby can open More → My pay. First next action: review and
merge the PR.
Before that,
Updated: 2026-12-17 SGT (on `main` at `a4b6c02`; no migration). D276
month-end payouts is live: PR #136 merged as `2fa1e54`, `migrate.yml`
applied `20261128000100` (run green), and PR #137 (`a4b6c02`) opens
Payouts and the Today card on the first tracked month while last month is
before it. Bobby's service pay rule is set (S$3,000 a month from November
2026, through `set_service_pay_rule`). November is settled: service pay
S$126.00 and Cult Commons S$79.97 recorded on 30 Nov, consignors owe 0.
December so far (17 Dec): S$20.00 of service, so S$14.00 service pay and
S$4.82 Cult Commons. Not verified: the Payouts page in a browser while
signed in (the figures were read from `payout_summary` as the owner).
Repository tidy-up: the finished worktrees and their local branches are
removed (all merged; the local-only `audit/a04-unrecorded-online-orders`,
`2b19528`, was an early draft superseded by D262's `f3375f4`), and the 87
GitHub branches already merged into `main` are deleted (each restorable
from its PR). Left on GitHub, not merged: `handover/go-live`,
`wip/feat/p10-shopify`, `wip/feat/p6-consignment`. The one open job is
J-000007 (received 2026-11-22, not started). First next action: the
owner confirms the D276 build defaults (lead-mechanic attribution, build
labour counts as service, admin-only Payouts, the reserve outside the
total, staff-name order for several mechanics; PLAN §6, R-137).
Before that,
Updated: 2026-11-28 SGT (D276 month-end payouts; branch `feat/payouts`,
migration `20261128000100`, pushed, PR open, not merged). The owner asked
for "a simple system to tell me how much do i owe bobby for service,
consigners for stuff. cult commons etc." Built: `service_pay_rules`,
`payouts` and `payout_reversals` (admin-only RLS, append-only);
`set_service_pay_rule`, `record_payout` (idempotent by id with a
fingerprint), `reverse_payout`, `payout_summary` and `list_payouts`, all
`private.require_admin()`; the **Payouts** page (`/payouts`, admins only,
in More after Reports: total to transfer, each mechanic's service pay,
Cult Commons as on Reports, consignors linking to their own Record
payment, the services reserve with Pay ad hoc labour, payments recorded
with Reverse…, and Service pay rules); "To pay this month" on Today for
admins. PLAN D276 (build defaults marked), ADR-030, R-137, DATA-MODEL §19
"Month-end payouts", §15, §16. Verified locally: prettier, eslint,
`tsc --noEmit`, `vitest run tests/unit`; CI (workflow_dispatch) on
`1aac010`: check, test (unit + db, `tests/db/payouts.test.ts` 10 passed)
and build green, run 46038041455 (run 46037268082 on `d41aa79` failed
only on the generated types' layout). Review fixes on `fbfafbf`:
tracking starts at the first pay rule's month (payouts, reversed or not,
never move it), `payout_summary.carry_from` links "Still owed from earlier
months" to the earliest month still owed, ad hoc labour counts in the month
on screen, and Roles and limits lists Payouts as admin-only; CI run
46040479429 green (check, test with `payouts.test.ts` 11 passed, build).
Owner's amendment (2026-11-28, same branch, the migration edited in
place as it is unmerged): other service revenue pays ad hoc labour, then
tops the mechanic up to the cap: pay = greatest(least(cap, own +
greatest(other - labour, 0)), 0); reserve change = own + other - labour -
pay; the balance is the running sum of the changes (labour no longer
taken off twice); several mechanics are topped up in staff-name order.
`payout_summary` returns `top_up`; the reserve row carries the other
service and the labour. Verified locally: prettier, eslint, `tsc
--noEmit`, `vitest run tests/unit`; CI run 46042732526 on `034c81f`
green (check, test with `payouts.test.ts` 17 passed, build).
Review fix: a month before tracking starts counts as settled (its
mechanic and Cult Commons outstanding are 0 and out of the total, the
reserve has no change or balance there; the `total` row's `carry_from`
names the tracking month and the page says so); CI run 46044832000 on
`bdaeca7` green (check, test, build).
Not verified: the page in a browser against data.
Owner action after the merge deploys: open Payouts → Service pay and set
Bobby's cap (S$3,000) from the first month to track; confirm the D276
build defaults. Next: review and merge the PR.
Before that,
Updated: 2026-11-27 SGT (D275 the Shopify admin may frame the Admin;
branch `feat/shopify-embed`, no migration, pushed, no PR yet). Apps →
BICII Admin in the store admin showed a blank page (`X-Frame-Options:
DENY`); the owner chose "Allow inside Shopify". Built: an enforced
`Content-Security-Policy: frame-ancestors 'self' https://admin.shopify.com
https://<SHOPIFY_SHOP_DOMAIN>` (the rest of the CSP stays Report-Only,
A-25), no `X-Frame-Options`, the quote and payment pages framed by nobody;
on Vercel the session cookies `SameSite=None; Secure; Partitioned` under
`bicii-auth-token` in the server clients, the proxy and the browser client,
with the proxy carrying an old `sb-…-auth-token` session to the new name and
expiring the old cookies. R-136 records the CSRF reasoning (Server Actions'
Origin check; read-only Route Handlers; no mutation while rendering), the
separate session inside Shopify, and the Stripe, camera, Safari and App
Bridge limits. Verified locally: prettier, eslint, `tsc --noEmit`, `vitest
run tests/unit`; CI (workflow_dispatch) on `1e629e0`: check, test (unit +
db) and build green, run 45963406561. Not
verified: anything inside the live Shopify admin. Owner action after the
merge deploys: in the Dev Dashboard set the App URL to the Admin's address
with embedding on and release (RUNBOOK "Shopify: the custom app and its
webhooks", step 4), then open Apps → BICII Admin, sign in, and try a Server
Action, a photo upload and the scanner (R-136). Next: open the PR, merge.
Before that,
Updated: 2026-11-25 SGT (D274 Shopify Payments fees borne by Cult Commons;
branch `feat/shopify-fees-cc`, migration `20261125000100`, pushed, no PR
yet). The owner asked to include Shopify Payments fees too; the D273
answers apply. Built: `shopify_sale_fees` (insert-only, view_costs), the
order read (`orderTransactionFees`, Admin GraphQL `Order.transactions.fees`,
live and fake) through `record_shopify_fee_read` from the cron's new
`shopifyFees` sweep and once after `sale_recorded`; the split between a
sale and its build orders' jobs in Postgres; `shopify_fee` entries in
`financial_lines` (one floor per job with the Stripe fees); every cost
gate now `entry_kind = 'line'` and `sale_count` lines only; the Shopify
columns on the summary, Today, job totals and `work_order_yield`;
`sale_shopify_fees` for the sale list and the sale's Yield card; an admin
exception for a sale the sweep could not read. Verified: CI
(workflow_dispatch) on `4182ff8`: check and test (unit + db) green, run
45552534887; the earlier run 45551698262 failed and was fixed in `4182ff8`
(owner-rights split views, generated types, lines-only export count).
Review fixes (same branch): DB tests for a mixed order (frame, two build
orders, shipping: shares + the sale's rest = the fee), a charge below the
build orders' total, a cancelled linked job, reopen and re-completion on a
later day, and the completion, collection and check-in bases; the cron's
claim loop no longer reads fees (the sweep does); the sweep stops on a
throttle and lists sales within 60 days first; an order with 100
transactions is refused; the sale page, list and job totals tolerate the
schema before this migration; the exception's words follow the last
attempt and show in full; the build share note says when BICII bears it;
`sale_shopify_fees` in DATA-MODEL §16. Verified locally: prettier, eslint,
`tsc --noEmit`, `vitest run tests/unit`; CI on `bfaed16`: check and test (unit + db) green, run 45555851300 (run 45555431938 on `7165c84` failed only on a cancelled job's yield printing 0 as "0"; the test now compares amounts).
Owner action: add `read_orders` (if missing) and `read_all_orders` to the
Shopify app, release the version and press **Update** in the store
(RUNBOOK "Shopify: fees"). Next: open the PR, merge, watch `shopifyFees`
on the cron; check one real order's GST against the invoice (R-135).
Before that,
Updated: 2026-11-24 SGT (D273 Stripe fees borne by Cult Commons; branch
`feat/stripe-fees-cc`, migration `20261124000100`, pushed, no PR yet).
The owner decided a completed job's Cult Commons is its gross share less
the Stripe fees (less GST) on the job's Stripe payments, refunded and
duplicate ones included, never below 0 per job (BICII absorbs the rest
and all fees on cancelled jobs), with history restated. Built:
`stripe_payment_fees` (insert-only, view_costs), the fee read through
`record_stripe_read` (PaymentIntent with `latest_charge.balance_transaction`
expanded) from the integration cron's sweep and Check with Stripe, one
`stripe_fee` entry per completed job in `financial_lines`, the fee columns
on job totals, `work_order_yield` and the period summary, the Stripe fees
rows on the job and the tile on Reports. Review fixes (same branch): the
migration's unclosed `apply_stripe_payment_intent` body (it could not
have applied) is closed; Today shows the day's Stripe fees, the
provisional note and the fee entry as a deduction; fee entries reach
view_costs callers only; the line list and its export carry `stripe_fee`
and BICII's part (`after_cc`); failed fee reads back off
(`note_stripe_fee_read_failed`); the fee is read once on the customer's
Checkout return; the job panel says "Not reported yet" and "Not counted
(cancelled)". Verified locally: prettier, eslint, `tsc --noEmit`,
`vitest run tests/unit`; the migration and `tests/db/stripe-fees.test.ts`
(collection basis, series, failed-read backoff and fee-entry gating
added) run only in CI (the local database is the hosted one): not run
here. Owner action before the backfill reads anything: add
**Balance: Read** (`balance_read`) to the restricted key (RUNBOOK
"Stripe: restricted key"). Next: open the PR, CI green, merge; then
watch the cron's `stripeFees` for the 3 production payments (R-134).
Before that,
Updated: 2026-11-23 SGT (D272; branch `feat/manager-counter-payments`,
migration `20261123000600`). The owner decided managers also review and
void counter payments ("Yes, managers too"); a manager's or admin's own
payment needs no review, a mechanic's still waits on Today. Verified:
unit tests, lint and types locally; DB tests in CI only (the local
database is the hosted one). Next: the keep-moving plan items below.
Before that,
Updated: 2026-11-23 SGT (keep-moving batches merged; branch
`docs/keep-moving-status`, docs only). Merged and live in production
(migrations `20261123000100`–`20261123000500`, all applied by migrate.yml,
functions confirmed): #125 receive on use on jobs (D267/D268), #126 receive
on use at the counter, #128 add after complete (D269), #130 staff counter
payments with an admin review list (D270), #129 discounts spread across
lines (D271), #127 screen fixes (Add as labour line, New supplier/consignor
inline, Tell the customer, Pay owners on Today). Verified by CI (unit, DB,
types) and the reviews; not yet tried by hand in the live app. Open
trade-offs: R-132, R-133. Next from the keep-moving plan: one-press Fit all
and complete, change quantity / swap a line, cancel voids all lines,
staff-recorded quote answers, collect with payment, consigned stock counts.
Before that,
Updated: 2026-11-23 SGT (D267/D268 receive on use; branch
`feat/receive-on-use`, migration `20261123000100`). After the owner's
direction to stop putting blocks in front of operators, an operator-journey
review (mechanic, counter, manager; 67 frictions) produced a keep-moving
plan, and the owner decided D267–D271. This branch builds the biggest one:
Add part and Fit put a consigned part on the job even when BICII holds too
little of it, receiving the rest from the consignor (last amount owed, else
half the price) and listing it on Consignment for a manager to check.
Next batches: receive on use at the counter, D269 add after complete, D270
staff counter payments, D271 discounts, then the screen-only fixes.
Before that,
Updated: 2026-11-23 SGT (D266; branch `docs/d266-deposit-consigned`, docs
only). The owner decided a quote's deposit keeps counting consigned parts
the shop already holds (D151 unchanged). The consigned-stock sweep's fixes
are merged (#122 job side, #123 product side). Still open: split
consignments in Add part's preview and online orders, and a database guard
on proposing consigned parts without stock.
Before that,
Updated: 2026-11-23 SGT (consigned parts through the indent flow; branch
`fix/indent-consigned`, no migration). A sweep for shop-only assumptions
(29 verified findings, about 14 distinct) found, on the job side: Order
approved parts offered consigned parts (the whole order was refused); Fit
sent no location, so stock kept away from the default location could not
be fitted; a shop one-off proposed in stock was steered to Bought outside
BICII (stock counted twice); consigned items with no stock could be
proposed but never fitted; Propose part asked purchase cost and supplier
for consigned parts; the customer's quote said the shop orders every part.
All fixed here. The product side (receiving consigned stock onto an
existing product, sale price, reorder and refund wording) is on its own
branch. Left open: split consignments in Add part's preview and online
orders, and a database guard on proposing consigned parts without stock.
Before that,
Updated: 2026-11-23 SGT (Fit for consigned parts; branch
`fix/fit-consigned`, no migration). The owner fitting consigned parts on
J-000005 (Angelo) got the shop's Fit sheet: Bought outside BICII, "Never
ordered in BICII" and, with no default cost, "no cost yet". The database
already fits consigned stock (`fit_part_request` → `add_inventory_line`);
the sheet now says "Consigned stock: N in stock", offers no outside
purchase or cost check, and stops when there is too little stock.
Before that,
Updated: 2026-11-22 SGT (booking confirmation carries the address; branch
`fix/booking-email-address`, no migration). Bobby noticed the site's booked
notice gives the workshop's address but the customer's confirmation email
did not; it now has a Where line and a Google Maps link, the same words as
the site. Also today, on the owner's request, the last 8 shop-owned
products were changed to the owner's consignment in production (all 152
products are now consigned from the owner; the six proposed on J-000005
were received, 1 each, C-000068 to C-000073). Reports before that are not
restated.
Before that,
Updated: 2026-11-22 SGT (D264, one-off parts; branch `feat/one-off-parts`,
migration `20261122001800`). Add part has **New one-off item**: a part that
isn't in the system yet is made, taken into stock and put on the job in one
step, consigned (consignor offered first, amount owed each) or the shop's
(cost each), optionally charged on top of a build. The owner asked for it
after trying to add their own items to J-000005 without a separate page.
Propose part offers the same New one-off item (`propose_one_off_part`), and
consigned stock counted by quantity can now be proposed on a quote, then
fitted from stock (D265; never ordered).
Before that,
Updated: 2026-11-22 SGT (quick audit of the day's changes, fixes; branch
`fix/quick-audit-admin`, migrations `20261122001600` and `20261122001700`;
site branch `fix/quick-audit-site`). A stale edit sheet now refreshes
instead of dead-ending; an admin can unlink a Shopify customer
(`unlink_shopify_customer`, audited, R-131), after which none of that
Shopify customer's orders show in the account and the pair is never
matched by email again; a customer with a paid or unfinished adventure
booking or a tracker out cannot be archived; purchase-order refusals name
the waiting jobs. Open for the owner: Auth "Confirm email" must be on
(A-07), and whether Purchases totals should include shipping.
Before that,
Updated: 2026-11-22 SGT (Propose part points to Add part; branch
`fix/indent-in-stock`, no migration). The owner could not find consigned
stock (P-000019, 7 on RV Shop floor) because they searched Propose part,
which orders shop-owned parts only; its search now also shows matches
already in the shop as "In stock · use Add part" and says how many are on
hand, and Propose is disabled for them. Add part itself offers consigned
stock (checked in production in a rolled-back transaction).
Before that,
Updated: 2026-11-22 SGT (Inventory pages; branch
`feat/inventory-pagination`, no migration). The Inventory list is paged,
30 products a page with Previous, Next and "31 to 60 of 132", for All, Low
stock and Archived, so every product can be browsed; a search still
narrows on one page.
Before that,
Updated: 2026-11-22 SGT (D263, account purchases; branch
`feat/account-purchases` here and in BICII, migration `20261122001500`).
Customers signed in on bicii.sg see Purchases: in-store and online sales
with items, refunds and paid builds. A Store order joins the account when
its email is the customer's verified login email, which also links the
Shopify customer for staff (audited); a customer who signs in later is
linked from their latest matching order. Amends D86 for the customer's own
view (ADR-023 amendment; R-131 records the wrong-email case).
Before that,
Updated: 2026-11-22 SGT (front-end and copy audit, Admin fixes; branch
`fix/fe-admin`, migrations `20261122001300` and `20261122001400`). A
front-end audit of the Admin and the site (57 confirmed findings, each
checked by two reviewers) found wrong hints, stale or untrue text,
pluralisation, dead ends and a few broken actions. Admin fixes: the cancel
hint depends on how the booking was made; the timeline quotes only what
people wrote; a collected job's payment link no longer asks for a new link
(`balance_by_token` says collected or reopened); supported riders get
their own purchase emails (`adventure_notice.booking_kind`); refused quote
answers refresh the page; booking emails say how to change a time; a
purchase order line with indent parts on it refuses removal clearly;
revoking a certificate takes its pack off the packing list; reports, stock
and Health text and pluralisation fixed. Owner questions remain for six
findings (restocking counted refund lines, a link from quote and bill pages
to the account, purchases in the account, the contact privacy text, a
failed own-frame inspection, quoting every extra).
Before that,
Updated: 2026-11-22 SGT (D262, online stock holds, audit A-04; branch
`fix/a04-online-holds`, migration `20261122001200`). A paid Shopify order
BICII has not recorded keeps its units off sale online: the sync pushes the
ledger less the units on such orders (one delivery per order, at any age),
and recording, skipping or dismissing the order queues the product's sync
again. Amends D83 (ADR-020 amendment 2026-11-22).
Before that,
Updated: 2026-11-22 SGT (audit batch 5, operations; branch
`fix/audit-ops`, no migration). Devstack and test scripts refuse any
non-local database (A-14); the purchasing seed test no longer depends on
the wall clock (A-13); Node is pinned to 22.x (A-16); ESLint closes the
service-role import gaps (A-26); functions run in sin1 next to the
database and the Turbopack root is pinned (A-33); an unused dependency is
gone (A-34); migrations after `20261122001100` start with lock and
statement timeouts, and a failed `migrate.yml` opens an issue (A-12); the PR
template and RUNBOOK describe the real release flow (A-32). Owner items
remain (see the audit's owner list).
Before that,
Updated: 2026-11-22 SGT (audit batch 4, app; branch `fix/audit-app`, no
migration). A proposed part's new product is archived when the proposal
is refused (A-87); a client over its sign-in limit no longer spends an
email's bucket, and sign-out clears the intake draft and recent searches
(A-08, A-27); a failed Online Store publish keeps the push result (A-09);
edit sheets refuse to overwrite a row changed since they opened (A-11);
long reads page past 1,000 rows and the held-money export refuses rather
than truncates (A-28); the sale sheet takes whole quantities only (A-29);
CSV neutralises formulas behind leading spaces (A-30); the booking-email
cron route has tests (A-31); a Content-Security-Policy-Report-Only header
ships, not yet enforced (A-25).
Before that,
Updated: 2026-11-22 SGT (audit batch 3, database; branch `fix/audit-db`,
migrations `20261122000500` to `20261122001100`; merge after PRs #108 and
#109). From the 2026-11-13 audit: a non-admin can no longer reactivate
someone holding access they cannot grant (A-06); a stalled integration job
ends in needs attention after its attempts, and a deferred stock push is no
longer restarted by a newer change (A-17, A-19); booking emails use the
adventure outbox design: claim tokens, attempts counted on results,
releases, late successes kept (A-10, A-20, R-100), and the migration makes
rows given up in the last day due again; a purchase order with customer
indent parts ordered on it cannot be cancelled or cut below them (A-21); a
customer with open work cannot be archived (A-22); a customer's online
cancellation of a staff-made booking alerts the shop (A-23); staff can put
into the public bucket only copies of recorded internal photos (A-24).
Held back for the owner: A-04 (online stock held for unrecorded paid
orders changes D83).
Before that,
Updated: 2026-11-22 SGT (audit batch 2, Adventures; branch
`fix/audit-adventures`, migration `20261122000400`, merge after batch 1's
PR #108 so the migrations apply in order). An earlier tracker hire sold
after a later one is now checked through its own return and grace days; a
stale payment page on a replaced or cancelled booking is read back; a
rider's cancellation request no longer emails a false payment alert and
always counts in Health; a ride file whose result the database refuses is
marked unreadable instead of blocking the parse queue.
Before that,
Updated: 2026-11-22 SGT (backend audit, local-only `AUDIT-2026-11-22.md`;
batch 1 on branch `fix/audit-builds`, migration `20261122000300`). Build
RPCs no longer return line costs to staff without cost access; linking a
paid online build to a job that already has the package takes the price
paid; a package's own-frame and donor variants are never "unmapped" or
linkable to a product; a package on Shopify must be taken off before it is
archived; the Shopify runner's budget covers seven calls a job (90 s
routes); E2E blanks local Shopify and email keys; CI refuses a new
migration dated before main's newest. Build extras (D261, PR #107) are
live: migrations applied by `migrate.yml`, objects checked in production.
Before that,
Updated: 2026-11-22 SGT (build extras, D261, ADR-028 amendment; branch
`feat/build-extras`, migrations `20261122000100` and `20261122000200` apply
by `migrate.yml` on merge). On a job with a build package, a part (shop
stock, a unique item or a consigned item) can be charged on top: **Charge on
top** on its row in the build card, or the **Charge on top of the build
package** box in Add part. It keeps its own price (a fitted part goes back to
its shelf price), **Fit parts to budget** leaves it out, and the card lists
it under "Extras, charged on top"; it still takes stock, owes a consignor
and counts as product revenue. A one-off with no stock record is a manual
line; Add part links to one carrying the search. Verified locally:
typecheck, lint, format and unit tests (`job-build-extras.test.tsx`) pass;
the database tests (`tests/db/build-extras.test.ts`) and the types check run
in CI only, because `.env.local` points at production. First next action:
after merge and the migration, check a build job's card in the Admin.
Before that,
Updated: 2026-11-20 SGT (frame grades on Shopify and the base-price model,
D260 amendments; merged and live: bicii-book PR #105, BICII PRs #99 and
#100; migrations `20261120000200` and `20261120000300` applied by
`migrate.yml`). A grade is the frame itself, before any work done to it;
its price in `frame_grades` is a base, with work such as a disc conversion,
a repaint or kintsugi priced on top (the owner). The Admin offers the base
under Sale price with **Use it** and shows Frame grade only for frames; a
failed save keeps the grade. A graded product's Shopify title ends "· B+
frame", it is tagged "Grade B+" and its description ends with "Frame grade
B+ (C to S++, S best): the frame itself, before any work done to it. Not a
safety rating."; BICII owns the tags of products it made (R-130). In
production under the owner's admin claims, after the new Admin was live:
P-000144 Marin B, P-000145 KHS Descent B+, P-000146 KHS Comp B+. Verified:
the 5-minute integrations cron pushed all three (sync rows synced, jobs
done); the storefront's product JSON shows each title suffix, its one
"Grade" tag, the grade as the last paragraph, prices 470/490/525 unchanged
and photos 12/20/20 (none duplicated); P-000144's page on bicii.sg shows
"Frame grade B"; /builds carries the new grade wording. Before merge: two
independent reviews (no high or medium findings survived; the low ones are
fixed or recorded), CI green. Open: none for grades. Before that,
Updated: 2026-11-20 SGT (frame grades, D260, ADR-029; branch
`feat/frame-grades`, migration `20261120000200` applies on merge). A frame's
price is said as a grade, C to S++ (S best), each with a suggested price in
`frame_grades` (C S$200, C+ 250, C++ 300, B 400, B+ 500, B++ 600, A 800, A+
1,000, A++ 1,200, S 1,500, S+ 2,000, S++ 2,500). **Frame grade** on New
product and Edit details shows the suggestion under Sale price with **Use
it**; the price is never changed by itself. The grade shows on the product
page and in `reporting.public_items`; the site reads the grades with
`public_frame_grades`. Verified before merge: typecheck, lint, format and
the unit tests; the DB tests (`tests/db/frame-grades.test.ts`) run in CI.
First next action: grade the three consigned frames (P-000144 to P-000146).
Before that,
Updated: 2026-11-20 SGT (frame options and pictures on Shopify, D257-D259,
ADR-028 amendment; merged and live: bicii-book PR #101, BICII PR #93 for
the pictures; migration `20261120000100` applied by `migrate.yml`). Each
full build on Shopify has a **Frame** option: "Prepared frame from BICII"
(the original variant, so the site's cart links keep working), "My own
prepared frame (inspected first)" at the package price, and "Donor bike,
stripped and prepared (+S$185)" from the package's donor service, priced
in Postgres (`build_package_online_prices`). The description explains each
option. A package has a **Picture link**, pushed as its Shopify media; the
four use the site's `/builds/packages/<package>.png`, drawn in the site's
De Stijl grid. An order on any variant becomes a build order with its frame
option; linking a donor-bike order adds the S$185 strip as its own line and
prices the build at the rest. In production under the owner's admin claims:
each full build's donor service ("Donor bike strip and prep") and picture
set, then pushed with the Admin's push code run locally (the variant ids
recorded with `record_build_package_push`). Verified: CI green on #101
(unit, DB, types, e2e); the storefront's product JSON shows one picture and
the three options on all four (Classic S$485/485/670, Classic+ 785/785/970,
Restomod 1,075/1,075/1,260, Restomod+ 1,680/1,680/1,865); no order placed.
Open: what happens to the money when an own frame is refused (R-123, the
owner's wording); a donor price change needs Update on Shopify (R-124).
First next action: the owner's wording for a refused own frame. Before that,
Updated: 2026-11-17 SGT (build packages, D246-D256, ADR-028, merged and
live: bicii-book PRs #95 and #96, BICII PR #82, BICII PR #80 for the
hours sentence; migrations `20261117000100` to `20261117000400` applied by
`migrate.yml`). A full build (Classic S$485 since 2026-11-18, was S$390; Classic+ S$785, Restomod
S$1,075, Restomod+ S$1,680) sets a job's package: a S$180 labour line
(service revenue) and the rest as the parts budget; **Fit parts to
budget** prices the fitted parts down to it with one discount (never above
shelf price; parts under budget leave the difference to labour);
**Reprice** adjusts one part. Revenue counts at the job's completion. The
four full builds are untracked Shopify products (pushed 2026-11-17 with
the Admin's own push code, run locally because the production Admin needs
the owner's sign-in; ids recorded with `record_build_package_push`); a
frame's site page (`/q/P-000144` checked) offers each with a cart link
holding the frame and the build (checkout opened with 2 items, S$860,
nothing submitted). An order's package line becomes a build order (money
held); **Link online order** on the job's Build card puts it on the job at
the amount paid. Build-only packages (Full Send, Clean Slate from S$325,
Full Rebuild, named Strip and rebuild until 2026-11-20) are on the customer's bike page and the booking form.
Production data: service "Build package labour" (S$180, not public), service
"Donor bike strip and prep" (S$185, not public, added 2026-11-20 for a donor
bike with a full build) and
the seven packages. An independent review of PR #96 found six defects,
all fixed before merge. Open: refunds and unlinked orders (R-122); the
Marin's and the Descent's sizes are estimates awaiting the owner's
measurements. The site's opening hours already follow the Appointments
schedule; the sentence under them no longer names days. Before that,
Updated: 2026-11-16 SGT (three of the owner's frames consigned and listed,
in production under the owner's admin claims): P-000144 Marin Bolinas
Ridge (C-000029, asking 470), P-000145 KHS Montaña Descent (C-000030,
490) and P-000146 KHS Comp 13-inch (C-000031, 525), each a unique
consignment item of the owner's consignor at RV Shop floor with 200 owed
to him on sale, a researched description, the owner's photos (12, 20 and
20, uploaded to Storage and recorded with `record_attachment`), public and
published online. The Marin's description names its silver Kintsugi finish and both KHS frames their rust-converter treatment (the owner, same day). Verified by read-only queries: all three synced to Shopify at quantity 1 and the asking price after those edits. Before that,
Updated: 2026-11-15 SGT (product groups, D241-D245, ADR-027, merged:
bicii-book PR #91, BICII PR #51; migration `20261115000200` live in
production). The same day, in production under the owner's admin claims,
the shipment's colours were grouped: G-000001 Retro shock-absorbing saddle
(P-000111 to P-000115), G-000002 Vintage hollow saddle (P-000116 to
P-000119), G-000003 Jockey wheels 11T aluminium (pair) (P-000122 to
P-000126), option Colour. All are drafts, so nothing is on Shopify yet: the
first group published online is the first live group push. one
style in several colours or sizes stays one BICII product per colour
(stock, price, cost, labels, consignment unchanged) gathered in a product
group (G-######, Inventory → Groups; a product joins from its Group card).
Shopify shows each group as one product with a variant per member
(`bicii-g-<n>`); the public item page lists the group's colours. A product
already on Shopify alone keeps out of groups, and two batches of one
colour can't share a group (R-120). Verified locally: database
`tests/db/product-groups.test.ts` 6/6 (and `shopify-sync` with it), the
Shopify unit tests 19/19 in `shopify-sync`, e2e `product-groups.spec.ts`
and `inventory.spec.ts` on phone and iPad (10 passed), the site's item page
by hand with a local group. Before that,
2026-11-15 SGT (D240, PR #89, merged and live: a cancelled
purchase order's line and a cancelled or declined indent request no longer
block `reclassify_as_consignment`. The owner said the 2026-11-14 shipment
(PO-000001, new products P-000111 to P-000141) is his own goods consigned
to the shop and that every product on the site is his consignment. Done in
production that day under the owner's admin claims: PO-000001 cancelled
(its lines stay as the record of quantities and costs; take the goods in
as consignment intake when they arrive); 113 shop products reclassified to
the owner's consignor (only the Soul seatpost held stock, 1 unit); the two
with trading history moved the D45 way: the headset spacer P-000003 (19)
and the FUKC T-shirt P-000004 (8) counted out, archived with `-SHOP`
SKUs, and taken in again as P-000142 and P-000143 with their SKUs, prices
and costs as the amounts owed. P-000143 carries the T-shirt's photo (a
Storage copy), is public at `fukc-t-shirt-p-000143` and synced to Shopify
(`bicii-p-000143`, 8 at 35); P-000004's Shopify product is drafted at 0.
Every live product is now consigned. Verified by read-only queries.
Earlier, 2026-11-14 SGT (
the audit's low findings on branch
`fix/audit-low`, D232-D239: emails match their event and the rider's board
choice; late-registered devices get their positions; lock order; unused
signatures purged after 7 days; cancellation requests wait in Needs
attention; only facilitators go on dates; stale catalogue editors refused;
lists say when they're capped; waiver 2026-11-14.2 aligned and published,
closed days counting toward late fees (the owner's decisions); stale docs
corrected. Before that, PRs #86-#87 and BICII #48, the medium findings;
PR #87, evidence, names and Admin screens, D228-D231: file
reading gives back attempts that weren't the file's fault; evidence limits
hold on what arrives and unused objects leave Storage; board names refuse
hidden characters and shop words and stay locked after a take-down (the
owner's choice); no floods of repeat requests; the review radius in the
checkpoint editor; the hand-back sheet shows the late fee; sheets keep what
was typed after a refusal. Before that, PR #86, bookings and money,
D223-D227: cancelling a supported date
releases trackers, flags and tells riders, and they can be moved; stale
payments are read back from Stripe and cancelling expires the Stripe page;
trackers stay out of the pool through the grace day (the owner's choice);
returning a tracker closes a forgotten ride window; a decided ride's window
is fixed; the cancelled-booking refund line. Before that, PR #85: the five
high findings, D220-D222: a cancelled booking is never
reviewed or certified; one open checkout per rider per route, the newer
replacing the older; a supported date's trackers follow the date and its
riders are emailed; GPX read in linear time and the cron's steps isolated;
the tracker feed's watermark no longer stalls after a backlog. Verified
locally: unit 1,836, database 914, the 20 adventure e2e runs. Before that:
the owner's sales terms, D212-D219, PR #84, then BICII #47).
Riders sign a waiver before paying (typed full name, emergency contact,
five declarations; sealed versions an admin publishes; the first is
`docs/adventures/waiver-2026-11-14.md`, which needs a lawyer's review,
R-104); refundable until the ride is sent for review (D212); a tracker's
grace day, then 20 a day, recorded and settled at the shop (D213, R-105);
no retries, the pack a gift (D214); 125 km: 24 hours, no e-bikes (D216);
T-shirts S to XXL, collected from the shop (D217); the board name is the
rider's choice or none (D218); the owner's confirmations for flags, group
rides, sharing and supported rides (D219). Verified locally: `npm run
check`, unit 1,830, database 908 (7 new in `tests/db/rider-terms.test.ts`),
the 20 adventure e2e runs (phone and tablet, with the new
`adventures-terms.spec.ts`). Before that: Adventures built and checked
against the handoff's acceptance tests, every switch off in production
(PR #82, #83; BICII #45, #46; what stays partial is R-103).
**Production data changed outside a PR (2026-11-14, at the owner's
request):** BICII 125 revisions 3 and 4 were published in production by
calling the route editor's RPCs (`start_adventure_draft`,
`update_adventure_draft`, `set_adventure_offer`,
`publish_adventure_revision`) through SQL with the owner's admin claims:
maximum time 1,440 minutes (24 h, D216), 1 nominal day, and a
self-supported offer at S$49 with tracker hire at S$20 a day and the
inclusions sentence. Revision 4 is current and has no checkpoints. A
database built from migrations has none of this. Do not republish BICII
125 without starting from revision 4. Sales are still off.
Next, before any sale: the fixes from the 2026-11-14 audit, the lawyer's
review of the waiver, the 125 km checkpoints, then an admin switches sales on
([RUNBOOK](docs/RUNBOOK.md#switching-certified-ride-sales-on)).
Earlier: Adventures Phase A,
D164–D171; earlier the same day, PRs #61–#65:
Shopify connected and publishing to the Online Store, migrations only after
green CI, Next.js 16.4.6; earlier: D162 and the consigned cost in production,
PRs #50–#53, customer sign-up fixed, PRs #54–#55; no public active
appointment type yet). Earlier
evidence, 2026-10-24: `main` f120c6d; PR #45 (CI and label-run e2e green on
a666bef) merged as d30473d, `migrate.yml` run 20, the
hosted project read-only (75 migrations, the last `20261019000100`) and
Vercel's production build of f120c6d READY, all 2026-10-19; the hosted
project read-only again on 2026-10-24 (below). Earlier checkpoints with each
release's evidence:
[NOW.md at f120c6d](https://github.com/georgieboys/bicii-book/blob/f120c6d/NOW.md)
and the pull requests.

## Return in two minutes

- Purpose: the staff Admin for BICII's workshop, over one Supabase backend
  shared with the public site ([PRODUCT](docs/PRODUCT.md)).
- Current objective: booking emails (D163, the owner's request of
  2026-11-12): alerts to the shop and confirmations to the customer for
  online bookings and cancellations, queued in Postgres and sent by a
  minute cron through Resend
  ([R-096](docs/RISKS.md#r-096--booking-emails-can-fail-without-anyone-seeing)).
- Next action: merge it when CI and e2e are green, confirm `migrate.yml`
  applied `20261112000100`, set the recipients the owner named (the shop's
  mechanic and team mailbox) and check the first emails
  ([RUNBOOK](docs/RUNBOOK.md#booking-emails)). The owner: a public, active
  appointment type for online booking, the amounts owed still at 0.00,
  and the owner questions, first 38 (booking emails), 35, 36 and 30
  ([PRODUCT](docs/PRODUCT.md#open-assumptions-and-owner-questions)).
- Main blocker: no restore has been exercised and there is no staging project
  ([R-002](docs/RISKS.md#r-002--no-backups-monitoring-alerting-or-exercised-recovery),
  [R-001](docs/RISKS.md#r-001--nothing-is-deployed)).

## What is actually working

All of `main` runs in production: the Admin on Vercel (sin1), the database on
the hosted Supabase project (ap-southeast-1), migrations applied only by
`migrate.yml`. CI runs `check`, `unit`, `db` and `build` on every pull
request; the full e2e suite runs on the `e2e` label and nightly.

| Capability | Implemented | Verified | Deployed |
|---|---|---|---|
| Staff sign-in, roles, staff | Yes | CI, e2e; codes arrive via Resend (owner, 2026-10-15) | Production |
| Customers, bikes, jobs, Today, inventory, consignment, sales, purchasing, reporting | Yes (Phases 1–9) | CI, e2e | Production |
| Labels | Yes (Phase 8) | CI, e2e; the old alias's `/q` redirect and the retired scan base by unit tests | Production; QR address https://bicii.sg since the evening of 2026-10-28. The 29 product labels printed earlier that day carry the Admin's old alias and keep working: that alias redirects `/q/*` to the public site and the Admin scanner accepts it (this change; R-013) |
| Shopify | Yes (Phase 10), fake store only | CI, e2e ([R-047](docs/RISKS.md#r-047--the-live-shopify-adapter-is-unverified-against-a-real-store)) | Off: no store, no `CRON_SECRET` |
| Public site's backend | Yes (Phase 11) | DB tests; the site's journey 6 | Live and in use since 2026-10-28: the public site (https://bicii.sg) has its variables set, sign-in is open, hours show; no public, active appointment type yet, so no online booking |
| Indent quotes and deposits | Yes (Phases 13–14) | CI, e2e; a live deposit paid and refunded | Production; deposits at 100% |
| Payment links, counter payments | Yes (Phase 14 step 3) | CI, e2e with the fake Stripe | Production; none used yet (2026-10-24), no test-mode rehearsal |
| Audit fixes | Yes (PRs #38, #43–#45) | CI and label-run e2e | Production |
| Reclassify shop stock as consigned (D162) | Database, the admin-only Change owner, the item-id fix and a consigned product's cost as its amount owed (PRs #50–#53) | CI and full e2e green on PR #51; PR #52's unit test failed before it and passed after; `consigned-product-costs.test.ts` failed first and passes | Production since 2026-10-28 SGT (the owner's 25 products reclassified, checked read-only); the cost change since 2026-10-29 (`migrate.yml` run 22, Vercel's build of e201b34 READY; the products' costs checked read-only) |
| Adventures (D164–D211) | Catalogue, bookings, review and pack screens in the Admin; checkout, evidence, review, certificates and emails in the database; the rider's journey on the public site (BICII #43) | DB tests (`adventure-*.test.ts`), unit tests, `adventures-review.spec.ts` against the local stack; checkout and webhook end to end against the local stack | Catalogue in production (9 routes); every adventure switch off (sales, tracker hire, supported sales, live sharing, public profiles) |
| Booking emails (D163) | Yes: Postgres outbox, minute cron, Settings → Booking emails | `appointment-notices.test.ts` (9), unit (11) and the settings e2e locally; CI not run yet | Not deployed |

Commands and evidence: [ENGINEERING](docs/ENGINEERING.md#commands),
[TESTING](docs/TESTING.md).

## Work location and continuation

- georgieboys/bicii-book (public), `main` 9b52589 (PR #54). Use `origin/main`.
- `claude/brave-clarke-kfqhgt`: the go-live session's branch, restarted from
  `main` after each merge; its changes go through their own pull request.
- Paused: `wip/feat/p10-shopify` (8dbe6c4, an unreviewed refund-roles
  follow-up that conflicts with D108; the owner's call).
- The public site: georgieboys/BICII, with its own NOW.md.
- Local-only, git-ignored: `.env.local`, `.devstack/`, `test-results/`.
- A new migration sorts after `20261112000100_appointment_notices`.

## Attention and links

- Risks: [R-001](docs/RISKS.md#r-001--nothing-is-deployed),
  [R-002](docs/RISKS.md#r-002--no-backups-monitoring-alerting-or-exercised-recovery),
  [R-003](docs/RISKS.md#r-003--the-devstack-differs-from-hosted-supabase),
  [R-013](docs/RISKS.md#r-013--changing-the-qr-base-leaves-printed-labels-on-the-old-address),
  [R-093](docs/RISKS.md#r-093--mark-collected-is-allowed-while-stripe-is-confirming-a-payment),
  [R-095](docs/RISKS.md#r-095--consigned-stock-entered-as-shop-stock-needs-an-admins-correction).
- Before relying on payment links: RUNBOOK "Stripe: verify before go-live"
  steps 11 and 12 in test mode.
- Before online booking: shop hours are set (shown on the public site's
  `/contact`, 2026-10-28); no public, active appointment type yet
  ([RUNBOOK](docs/RUNBOOK.md#appointments-schedule-before-go-live)).
- Customer accounts: open on the public site since 2026-10-28 (its
  variables set, redeployed); the privacy notice and PDPA contact are still
  owed (R-016; [RUNBOOK](docs/RUNBOOK.md#the-public-site-customer-accounts)).
- Costs, backups, recovery: [OPERATIONS](docs/OPERATIONS.md).
