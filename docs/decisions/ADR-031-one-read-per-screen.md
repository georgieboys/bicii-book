# ADR-031: One read per screen

Date: 2026-12-24.
Status: accepted (a build default; the owner asked for a faster app, not
for this design).
Decision owner: the build agent. No business rule, figure or access changes.

## Context

The owner asked on 2026-12-24 for the whole Admin to be made faster and more
efficient. What a page waited for, measured first:

- **Requests, not queries.** A page read its parts one request at a time:
  the job page 28, the product page up to 36 in six rounds, the unit page
  22 in seven, Today 18 in five, and every action on a record reads its page
  again. Each request is a transaction, and the data API rarely reuses a
  connection, so each starts cold: it loads the catalog and plans its query
  from nothing. On the hosted database the job page's reads took about 535 ms
  as separate requests and about 95 ms in one session.
- **Typing.** The Add part search sent 8 to 13 requests for every pause in
  typing, one of them per consigned item it found.
- **Days worked out and thrown away.** One day's figures were read from a
  view that worked out every day since the first activity, reading the shop's
  time zone again for each row (R-059: 6 to 9 seconds at a busy year's
  volume).

## Decision

1. **One function per heavy screen or search.** It returns everything the
   screen shows, read once: `job_page`, `product_page`, `unit_page`,
   `consignment_item_page`, `purchase_order_page` and `today_lists` each
   return one JSON document with a key for each part of the page;
   `part_options`, `product_options`, `saleable_stock` and
   `list_consignment_items` return one row for each thing found. A part that
   several pages show is a function of its own (`record_photos`,
   `record_labels`, `stock_movements`).
2. **The function never decides access by itself.** The five record pages'
   functions are `security invoker`: each part is read as the caller, through
   the same row policies, column grants, `_staff` views and checked functions
   the separate requests used, so a cost is missing from the document for
   exactly the people it was missing for before. A function that has to look
   past the caller's grants is `security definer` and begins with
   `private.require_staff()`: a search or a list then gates its cost or money
   column on the permission for it, and `today_lists` reads each list through
   the function that already checked who may have it.
3. **One snapshot.** The parts of a page can no longer disagree with each
   other, because one statement's snapshot serves them all.
4. **A part may fail alone where it could before.** Each list on Today, and
   on the job page the payments, the memo of unfitted parts and the consignor
   suggested for a one-off item, catch their own errors and come back as
   `{"error": sqlstate}` (the suggestion as null); the page logs the code,
   never the text, and shows the rest. The parts share one statement and so
   one time limit (R-141). `when others` does not catch running out of it;
   these handlers name `query_canceled` and return at once with what has been
   read, because the limit does not come a second time. So the job page reads
   these parts last, and Today is without the lists after the one it ran out
   in. Today's figures are a request of their own for the same reason.
5. **Figures of a day are worked out for the days asked for.**
   `private.shop_day_figures(from, to, …)` is the one definition;
   `reporting.daily_summary`, `public.daily_summary` and `today_dashboard`
   all read it. The time zone is read once for each statement.
6. **The app maps the document in the domain module that owns each part**
   (`src/lib/domain/`), into the DTOs the components already took.
7. **Every staff page starts its reads beside the staff check**, not after
   it (first the record pages, since later the same day all of them): asking
   who is signed in is a trip of its own, about 85 to 100 ms on the hosted
   app, and the database checks each read for itself anyway.
   `requireStaffWith(read, guard)` takes the page's first read and its own
   guard; `early(read)` starts one that a later part of the page awaits. The
   guard still answers first, so the sign-in and 403 screens keep their
   status, and a read's failure counts only where it is awaited. A page that
   needed the caller's permissions to know what to ask now asks for all of
   it where the database gives the others nothing (the `_staff` views, the
   Cult Commons rate, settlements, an online sale's fees). Where the database
   refuses instead (the financial part of Reports, admin settings), nobody
   reads the refusal; it stands in the database's log, a line for each. The
   staff record itself is read beside the check of the session, which on a
   server that has just started waits for the project's signing keys.

Rules for the next function of this kind:

- `search_path = ''`, revoked from every role, granted to `authenticated`.
- Read a part behind a permission only when the caller holds it, so nobody
  waits for what is thrown away.
- A `security_barrier` view (the `_staff` views, `product_costs`,
  `inventory_unit_costs`, `inventory_movement_costs`) joined on another
  table's column is read whole: name the page's own record in the join, or
  read it by id with `left join lateral (… offset 0)`.
- A price or a position asked for by many rows is read once for each thing
  that is shown: a materialized list, then `cross join lateral (… offset 0)`.
  A view such as `reporting.consignment_item_position` joined straight to
  other tables is worked out again for every row once a query joins more than
  eight relations.
- A rule asked about by many statements is `plpgsql`, whose plans last as
  long as the session (`private.selling_price`: 1.9 ms each time as SQL,
  because every statement planned it again).

## Alternatives considered

- **Embedding in PostgREST** (one request with nested selects). It fits
  tables; it cannot call the checked functions, follow the first consignment
  in line or let one part fail alone. Used on the simple pages (a sale's
  refunds and items, an adventure with its versions, checkpoints and offers).
- **Permissions inside the access token**, so that no page has to ask. A
  permission taken away would keep working until the token expires (D71
  closes exactly that window for people who leave).
- **Caching records between requests.** Counts, prices and money have to be
  what the database says now (ADR-001 A6).
- **Keeping connections open longer.** Not ours to set on the hosted API, and
  it would leave the number of trips as it was.
- **Tables or materialized views kept up to date by triggers.** A second copy
  of stock and money to keep true (D106 rejected one).

## Consequences

- A page needs one or two requests for its record, and saving something on a
  record re-reads it in one.
- A new field on one of these pages is added in the function, the mapper and
  the page. The function's test compares every part with its own plain query,
  so a part that drifts fails there.
- A new function reaches the hosted database only after `main`'s checks are
  green, while the app is deployed at the merge. A page may therefore call a
  new function only in a later pull request than the migration that adds it.
- The document of a page is not typed by the generated types (it is `Json`),
  so its shape is written in the domain module beside the mapper. The
  database tests run each page's own reader on the documents the functions
  build (`tests/db/app-client.ts`): a key the document does not have fails
  there, so a name changed on one side only does not reach a screen.
- One slow part makes its whole document slow (R-141).

## Revisit trigger

Another page sends more than about six requests for one record; the hosted API
starts to reuse connections; or one of these documents grows past what its
page shows.

## Evidence

Migrations `20261224000100_day_figures`, `…000200_job_page`,
`…000300_item_searches`, `…000400_item_pages`, `…001300_today_lists`,
`…001400_consignment_and_order_pages`. Tests: `tests/db/job-page.test.ts`,
`item-pages.test.ts`, `item-searches.test.ts`, `today-lists.test.ts`,
`order-pages.test.ts`. Measurements, 2026-12-24:

| Read | Before | After |
|---|---|---|
| Job page, hosted database, SQL time | about 535 ms in 28 requests | about 95 ms in one |
| Product page, hosted database, SQL time | up to 36 requests in 6 rounds | about 72 ms in one |
| One day's figures, a busy year's volume | 28.9 s | 0.08 s |
| A week's figures, the same data | 80.3 s | 0.19 s |
| `today_dashboard`, the same data | 38.2 s | 1.2 to 2.1 s |
| The sale search with 985 products | 5.5 to 13.8 s | 0.4 to 0.7 s |

The last four are from one overloaded laptop, old and new side by side, so
compare the columns, not the seconds with an earlier bench. That a page
starts its reads beside the check is held by `tests/unit/page-reads.test.ts`
(it names any staff page that does not), `session-guard.test.ts` (the guard
answers first, whatever became of the read) and
`tests/db/page-readers.stack.test.ts` (what a person may not see is missing
from the answer, through the real API).

Before the pages changed, old and new were read side by side on generated
data and compared field by field, for nine kinds of sign-in: the job page
(1,764 reads), the product and unit pages (1,313), the searches (2,569), the
day figures (5,187 rows) and Today's lists; for five kinds of staff: the
consigned item page (74 items), the order page (45 orders) and the consigned
items list (80 searches). Two things differed: someone who is not active
staff gets nothing where some of the old reads raised an error (the page
turns them away first), and a payment issue that is raised an hour after a
payment appeared between two runs.

For point 7 the changed readers were compared the same way, for seven kinds
of staff sign-in: sales, movements, the board, services, the intake's
context, consignors, suppliers, reorder suggestions and adventures (735
reads), and a report's series, breakdowns and exports for the two who may
see them (70). All the same.
