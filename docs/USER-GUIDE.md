# User guide

Audience: BICII staff and mechanics using the Admin on a phone in the
workshop or an iPad at the counter. Admins: shop settings, staff and
permissions are in [OPERATIONS.md](OPERATIONS.md#product-administration).

Applies to: `main` (production since 2026-10-12, through Phase 13's
indent parts and quotes and, since 2026-10-14, Phase 14 steps 1 and 2:
customer deposits through Stripe, deployed with the deposit percent at 0;
the owner set it to 100% in production on 2026-10-15 SGT, so every quote
sent since asks the full price of its approved parts; the build default is
50%) and the recheck (PR #25: Exceptions sentences in full, each Stripe
problem listed once, and why *Check with Stripe* could not read
everything), plus what happens to approved indent items a job is
completed without
([R-082](RISKS.md#r-082--approved-indent-parts-can-be-left-unfitted-on-a-completed-or-collected-job);
D149 and D149a–c, PRs #26 and #27, since 2026-10-15 SGT), voiding a
fitted indent item's line (D160, PR #30, since 2026-10-16 SGT) and Phase
14 step 3 (payment links D156, counter payments D161 and the Customer
payments report D154; PR #36, since 2026-10-18 SGT): its tasks below
("Send a payment link", "Take payment at collection", "Record a counter
payment", "Void a counter payment or record it as given back
(admins)", "Read Customer payments in Reports") apply in production. On
a developer machine:
http://localhost:3000. Staff sign in with an emailed code.

Last walkthrough: not walked through by a person. These flows are exercised
by the E2E specs in `tests/e2e/` (among them `auth`, `workshop`,
`workshop-board`, `inventory`, `inventory-publish`, `scan`,
`appointments`, `appointment-settings`, `today`, `customers-bikes`,
`staff`, `roles`, `consignment`, `consignment-journey`, `sales`,
`purchasing`, `print-view`, `labels`, `shopify`, `indent`, `payments` and `reports`), on an iPhone 13 and
an iPad viewport (counts and dates in [NOW.md](../NOW.md)); the most
recent green full E2E run recorded in [NOW.md](../NOW.md) is PR #36's
label-triggered
[`e2e (Playwright)` run](https://github.com/georgieboys/bicii-book/actions/runs/39060496580/job/117477299307)
on edd4603 (2026-10-18 SGT).
Where a step below is not covered by a spec, it says so.

## Your first useful result

1. Open the Admin (on a developer machine: http://localhost:3000). You see
   **Staff sign in**.
2. Enter your **Email** and press **Email me a code**. The screen says
   **Check your email**.
3. Open the email "Your BICII sign-in code" and type the 6-digit **Code**,
   then press **Sign in**. The code works once, for 10 minutes; only the
   newest code works. No password is needed, and there is none. On a
   developer machine only, the seeded logins work and their codes are read
   from the devstack's mail catcher
   ([ENGINEERING.md](ENGINEERING.md#clean-checkout-to-running-application));
   a real shop has its own logins, created by an admin's invite.
4. **Today** opens with a greeting and today's date. On a phone the tabs at
   the bottom are Today, Jobs, Scan, Inventory and More (Customers, Bikes,
   Appointments, Settings and the rest); on an iPad every section is in the
   rail on the left.

If it fails:

- No email: check the address and your spam folder, wait a minute, then
  press **Send a new code** (it unlocks 60 seconds after the last one) or
  **Use a different email**. The screen says "Check your email" for every
  address, also one without a login, so a typo shows no error.
- The phone closed the Admin while you read the email: open it again. It
  still asks for the code.
- "That code is wrong or has expired. Check your latest email or send a new
  code." (an older code stops working when a new one is sent).
- "This email doesn't have access to BICII Admin. Ask an admin to invite or
  reactivate you." (the code was right, but you are not active staff).
- "Too many attempts. Wait a minute and try again."
- "Sign-in is unavailable right now. Try again in a minute." (the service
  is down; tell whoever runs the system).

A link you opened before signing in takes you back there afterwards.

What you tap dims until its page is there. One tap is enough, also on slow
Wi-Fi.

A panel that opens over the page (New customer, Record sale, Adjust stock)
closes when you tap beside it, swipe down on its top edge or press Android's
Back, as long as you entered nothing. Once you did, those only make it
twitch: close it with its cross or **Cancel**. The keyboard's Return key goes
to the next field and never saves. A save that takes long says "Still saving.
The connection is slow; keep this open."

Without a connection the Admin stays open and says **No connection** under
its header. You can read what is on the screen; a page you tapped, a search
and photos you took go on by themselves when the connection is back. A save
does not: it says "Couldn't reach the server.", keeps what you typed, and
you press its button again. Nothing is saved twice, even if the first try
had arrived. (Two forms say "check the record before trying again" instead:
adding an adventure date, and an observation.) A note you were typing on a
job is still there when you press **Add note** again, also if you left the
page.

"You're signed out, so this wasn't saved.": copy what you typed if you need
it, then tap **Today** to sign in again.

A page that can't be shown says **Something went wrong** and a reference.
The menus stay, and photos you added keep uploading. Press **Try again**, or
open another page. If you had just saved a change, check the record before
you repeat it. If it keeps happening, give an admin the reference. (Not
covered by an E2E spec.)

From Shopify: in the store admin, open **Apps → BICII Admin** and the Admin
shows inside Shopify. Sign in once there; it keeps its own sign-in, apart
from the Admin opened at its own address. The camera scanner may not work
inside Shopify: type the code, or open the Admin at its own address (D275).
Export CSV downloads in place inside Shopify. A label's **Open PDF** opens
in a new tab, which asks you to sign in once at the Admin's own address.

Your own details, your role (Admin, Manager or Mechanic), what it lets you
do and **Sign out** are under Settings → Your profile: the card **Your role
and access** lists every permission you have, marks any given to you on top
of your role as **Extra access**, and lists **Record refunds** for admins and
managers.

## Routine tasks

### See what is in the workshop

- Before you start: nothing; every staff member sees every job.
- Steps: open **Jobs**. The jobs stand in groups (Received, Waiting, Ready,
  In progress, Completed, Ready for collection), the longest waiting first.
  A row says the job's number and status, the bike and its customer, how
  long ago it came in, what is to be done (the first line of the requested
  work) and who leads it, or **Unassigned**; **Overdue** marks a job open
  for more than 7 days, and **Approved, to fit** one where the customer
  approved something on a quote that is not ordered or fitted yet. Press a
  row to open the job.
  - **My jobs** shows the ones you lead or help on, **Unassigned** the ones
    without a lead.
  - A group's button shows that group alone; **Closed** has the jobs
    collected or cancelled in the last 30 days.
  - **Filters** narrows the list by status, mechanic, customer, bike,
    check-in date, age or job number; **Clear** drops them all.
- Success looks like: the next job is chosen without opening one after the
  other.
- If it fails: "No jobs match these filters" means that a filter is on:
  press **Clear**.

### Check a bike in as a new job

- Before you start: the customer's name (or find them by name, phone,
  email, B- number or serial).
- Steps:
  1. **Jobs** → **New job**. The intake has five steps and a review. A step
     that is answered already is skipped; **Back** (an arrow on a phone)
     leads to it.
  2. Customer: search, or **New customer** (First name, Last name; what you
     searched for is filled in) → **Create customer**. A bike that you find
     here brings its owner: you go straight on to Work. "… already has this
     number." under **Phone** (or **Email**) means that they are on file:
     **Use …** takes them instead, wherever you add a customer (from
     Customers it opens their page). A family may share a number: **Create
     customer** still adds a new one.
  3. Bike: tap one of theirs, or **Add bike** (Brand, Model) → **Add
     bike**. When a customer has only one bike, it is chosen by itself.
  4. Work: the first line names the bike and the customer. Type the
     **Requested work** (required) and the **Condition on arrival**. Now
     **Create job** makes the job: people and services can be added on it
     later. Or go on with **Next**.
  5. People: pick the **Lead mechanic** and any **Additional staff**.
     **Next**.
  6. Services: tap the services to include, and set how many (1.5 for an
     hour and a half). **Create job**, or **Next** to check the review
     first.
  7. The job opens on **Intake photos**: **Choose photos**, then **Done**.
     Or press **Start work** at once: the photos go on uploading and are
     then in the **Photos** card.
- "This bike is already in the shop on J-…": it has an open job. **Open
  J-…** goes there (what you typed here is kept); or go on, for a second
  job.
- Success looks like: the job page with its J- number, the photos, the
  people and the totals; its timeline starts "Checked in as J-…".
- If it fails: an interrupted intake offers "Continue the intake you
  started at …" (**Continue** or **Discard**) to the person who started
  it, on the same device, for 24 hours; signing out removes it, and your
  recent searches, from the device. "Say what the customer
  wants done." means Requested work is empty. "That bike belongs to someone
  else. Transfer it to this customer first." "That customer is archived.
  Unarchive them before checking in a bike."

### Find a customer, a bike or a job

- Before you start: nothing.
- Steps: type in the search at the top of the screen and press Return: part
  of a name, a phone number or its last digits, an email address, a brand or
  model, or a serial number. A number from a label or a job opens that record
  at once; its zeros can be left out: `J-28` (or `J28`), `B-7`, `P-123`. In
  **Jobs** → **Filters** → **Job number**, `28` alone will do.
- Success looks like: the matches by kind. **Jobs** comes first when the
  customer or the bike has one that is still in the shop, Completed and
  Ready for collection included; the customer's and the bike's own page start
  with it too, under **In the shop**. A collected or cancelled job is found by
  its J- number, or further down on those pages (the latest five, the rest
  under **Show … more**).
- If it fails: "Nothing matches “…”" means check the spelling, or type fewer
  words; a number typed on the results page itself needs its zeros, like
  `B-000007` (a J- number does not). "Showing the 30 best matches; there are
  more." means add more of the name or the phone number. "No record with
  J-000022" (in Jobs, "No job J-000022") means nothing has that number.

### Move a job through its statuses

- Before you start: open the job (Jobs, search, or scan the bike's label:
  its job is at the top of the bike's page, under **In the shop**).
- Steps: use the large buttons for the usual next step: **Start work**,
  **Diagnose**, **Waiting on parts**, **Pause**, **Resume**, **Complete**,
  **Ready for collection**, then **Collected…** and **Mark collected**
  (Collected is final, so it asks again). The confirmation first says
  what is recorded as paid and what to take ("Nothing is recorded as
  paid. Take $145.00.", "$60.00 was paid online. Take only $85.00.",
  "$45.00 was paid at the counter. Take only $100.00." or "$345.00 was
  paid ($300.00 online, $45.00 at the counter). Take only $35.00."), or
  "Nothing is left to pay; take nothing." when the bill is paid. While
  Stripe is still confirming a payment (PayNow can take a while) it names
  no amount to take: "Stripe is still confirming $Z paid online, so $Y
  still to pay may already be covered. Press Check with Stripe before
  taking anything." Press **Check with Stripe** on the Customer payments
  card first and take nothing until the payment shows **Paid**. The same
  figures are under the job's total in **Lines** ("Paid $60.00 · Still to
  pay $85.00") and, once the job is completed, under the status buttons
  (**To pay**, see "Take payment at collection"). Any other allowed move
  is under **Change status**, beside the status at the top (on a phone it
  reads **Change**), with an optional **Note**; picking **Collected**
  there shows the same sentences.
  - Approved indent items come first (D149b): if the job has approved or
    ordered indent items, the button reads **Complete…** and opens
    **Before completing J-…** ("Fit or cancel each approved or ordered
    item first."), listing each with its status ("Approved", or "Ordered
    · PO-000012 · Arrived" / "Not arrived yet") and any deposit. Press
    **Fit** (or **Add to job** for a service; for a part bought elsewhere,
    see "Quote and order a part the shop doesn't stock", step 6) or
    **Cancel item…** on each; when none is left the sheet says "All
    settled." and **Complete job** completes it. An open quote is
    withdrawn as the job completes; the sheet says so ("Completing the
    job withdraws the quote sent …: the customer's link will say it was
    withdrawn, and its item goes back to Proposed."). The same happens on
    **Ready for collection…**, **Collected…** (then **Mark collected**)
    and with **Change status**, whose **Note** is kept and saved with the
    move once the checklist is done (**Back** drops it). A job completed
    before this rule may still have such items: its checklist says to
    reopen the job to fit them, or cancel them.
  - Reopen a completed job (or one ready for collection): **Change
    status** → **Reopen job…**, answer "Why are you reopening this job?"
    (tap **Completed by mistake** or **More work found**, or type), then
    **Reopen job**. A unique item sold on the job goes back on hold
    for it. (Reopen is not covered by an E2E spec.)
  - Cancel an open job: **Change status** → **Cancel job…**, answer "Why
    is this job being cancelled?", then **Cancel job**. A cancelled job
    keeps nothing on its bill, so with lines on it, or approved or ordered
    indent items, **Cancel job…** opens **Before cancelling J-…**, which
    lists them: press **Cancel item…** on each item (no Fit: a line would
    stop the cancel) and **Void…** on each line under **On the bill** (a
    part goes back to stock). Once it says "All settled.", press **Cancel
    job…** in that sheet.
- Success looks like: a toast "J-…: <new status>" and the status in the
  timeline. A job completed with nothing on its bill says so in the toast
  ("Nothing is on its bill yet."), under the status buttons (**Nothing on
  the bill yet**, with **Add service** beside it) and before Collected;
  nothing is refused, so free work goes on. A completed job still takes
  new lines without a reopen (D269, see
  [add lines](#add-services-parts-and-other-lines-to-a-job)); voiding a
  line still needs a reopen. A collected or cancelled job says "This job
  is closed, so its lines can't change."
- **Tell the customer** (completed and ready-for-collection jobs): the
  button under the status buttons opens a message, ready to change: "Hi
  <first name>, your <bike> is ready for collection at BICII (job J-…).",
  "Balance due on collection: $…." (or "It is all paid, nothing is due on
  collection."; no word about money while the bill is $0.00) and "Collect
  it at <the shop's address>.". **Open WhatsApp** (with the customer's
  phone) or **Email** (with their email) opens your own app with it filled
  in, and leaves a note in the job's timeline ("Told the customer the bike
  is ready (opened WhatsApp with this message): …"); **Copy message**
  copies it. Without a phone or email on file the sheet says "The customer
  has no WhatsApp number or email on file. Copy the message and send it
  another way, or add their phone or email on their customer page." BICII
  sends nothing itself.
- If it fails: "A job can't move to that status from where it is now."
  "Give a reason for this change." "Void the job's lines before cancelling
  it. Voiding a part returns it to stock." "Fit or cancel the job's
  approved and ordered items first." (someone approved an item since the
  page loaded: the page refreshes and the checklist opens); when
  cancelling, "Cancel the job's approved and ordered items before
  cancelling it." (the same, but fitting would add a line, which also
  stops a cancel). A collected or cancelled job cannot change: "This job
  is collected or cancelled and can no longer change." (The one
  exception: an admin or manager can still cancel an indent item that
  was never fitted, D149.) Once collected or cancelled,
  a job with money paid above its bill shows it under the total: "Paid
  $120.00 · $120.00 more than the bill".

### Put people on a job

- Before you start: open the job. Any staff member can do this until the
  job is collected or cancelled.
- Steps:
  1. The lead is under the customer at the top of the job: "Lead: Marcus
     Tan". Where it says **No lead**, press **Take this job** to lead it
     yourself. Starting work assigns nobody, and service pay follows the
     lead, so take the job first.
  2. For someone else, press **Assign** on the **People** card, choose who
     (you are first, as **Me**), then **Lead** or **Additional**, and
     press **Assign**. A new lead replaces the old one, who leaves the job.
  3. **Remove** beside a name takes that person off the job.
- Success looks like: a toast ("You lead J-…", "… is now the lead", "… added
  to the job" or "… removed from the job"), and the change in the
  timeline.
- If it fails: "Only active staff can be assigned to a job." After **Take
  this job**, "J-… already has a lead": a colleague took it while you had
  it open, and the job now shows who.

### Write a note on a job

- Before you start: open the job, in any status.
- Steps: press **Add note** under the **Requested work**, type it, then
  **Add note**. What you found on the bike can go in as a diagnosis: **Add
  diagnosis** on the **Notes** card.
- Success looks like: a toast "Note added" and the note under the requested
  work, with who wrote it and when. The newest two notes or diagnoses show
  there, three lines of each at most; the **Timeline** has them all in
  full. **Tell the customer** leaves a note too, so a colleague sees there
  that the customer was told.
- If it fails: what you typed stays in the sheet, to send again. A note
  can't be changed or removed later: add another one.

### Add services, parts and other lines to a job

- Before you start: the job is not collected or cancelled. A completed
  (or ready for collection) job takes new lines too (D269): you don't
  reopen it first and nobody asks for a reason.
  - Completed today: the sheet says "This job is completed: the line is
    added and the job completed again." If the customer has a payment
    link, it adds "Its payment link is withdrawn: send a new one for the
    new total." The job is reopened with the
    reason "Added after completion: <what you added>", the line is added
    and the job is completed again (a job that was ready for collection
    is ready again). The toast ends "The job is completed again." If
    the job can't be reopened or completed again (for example a sold
    bike already with its buyer, or an approved indent item not fitted),
    the line goes on a follow-up job instead, as below.
  - Completed on an earlier day: the sheet says "Completed on an earlier
    day: this goes on a new follow-up job for the same bike." The
    original job is left as it was; the line goes on a new job for the
    same customer and bike ("Follow-up to J-…: <what you added>", same
    lead mechanic), received, for you to complete and bill. The toast says
    "Added to follow-up job J-…." with **Open J-…**. More lines added to
    the original job the same day join the same follow-up.
  - After completion, **New one-off item** in **Add part** opens **Add
    manual line**, and **Charge on top of the build package** is not
    offered.
  - Someone completed the job while your sheet was open: the line is
    still added, the same way as above (the toast says where it went).
- Steps:
  - **Add service**: pick the service, adjust **Unit price** or
    **Quantity** if needed, press **Add service**. No service for it
    ("No active service matches. Add it as a labour line.")? The last row
    of the list, **Add "…" as labour line**, opens **Add manual line**
    with what you typed as the **Description**: give the price and add
    it. A manager can add the service to the catalog later.
  - **Add part**: search by name, SKU, P- or U- number. Each choice shows
    what is in stock where ("40 at Shop floor · 60 total"). Choose
    **Quantity** and where to **Take from**; **Price each** is optional
    (empty charges the selling price). Press **Add part**. **A consigned
    part BICII holds too little of** (D267) is offered too ("Consigned ·
    none recorded: received when you add it"): the sheet says "1 not
    recorded at RV Shop floor: it is received from the consignor when you
    add it, and a manager checks it later." and adds it anyway. The missing
    quantity is received from the product's usual consignor at the last
    amount owed (never consigned before: half the price, D268). The toast
    says "1 received from the consignor (a manager checks it)." **Take
    from** starts at the location that holds the part when the default
    location holds none. **Fit** on a quoted consigned part works the same
    way ("Fitting receives the other 1 from the consignor").
  - **Check parts received on use** (manage_consignments): **Consignment**
    shows "Received on use · to check" with each item, its consignor and
    the job or sale. Open the item to check what the consignor is owed,
    then press **Looks right**. Nothing waits for this check.
  - **A part that isn't in the system yet** (D264): in **Add part**, choose
    **New one-off item** (it carries what you searched for). Give the
    **Name**, **Quantity** and **Price each**, then **Whose it is**:
    **Consigned** (pick the consignor, usually you, and what they're owed
    for each) or **The shop's** (what each cost). On a build, tick
    **Charge on top of the build package** if the customer pays for it on
    top. **Add to job** makes the product, takes it into stock and puts it
    on the job in one step; a consignor is owed when the job is completed.
    It needs the rights of Receive item (consigned) or of New product and
    Adjust stock (the shop's). The consignor isn't on the list yet? The
    last row, **New consignor "…"**, opens **New consignor** with what you
    typed as the **Name**; **Create consignor** chooses them and leaves the
    part as you typed it.
  - **Add manual line**: **Description**, **Quantity**, **Unit price** and,
    with cost access, **Unit cost** ("Enter 0 when there is no direct cost.
    Left empty, the line is marked cost pending.").
  - To put a wrong quantity right: **Quantity…** on its row, **+** or **−**
    (or type it), **Change to 2**. The price stays. The old line is voided
    with "Quantity 1 to 2" as its reason and the new one stands at the end
    of the list; a part's stock follows. A unique item, a part fitted from
    a quote and a build's labour line have no **Quantity…**: void those.
  - To remove a line: **Void…** on its row, tap a reason (**Wrong part**,
    **Wrong quantity**, **Not needed** or **Customer said no**)
    or type one, **Void line**. Nothing is deleted; **Show voided** lists
    them. Voiding a part returns it to stock. Voiding the line a fitted
    indent item became puts the item back to approved or ordered, to fit
    again or cancel (D160, see
    [indent parts](#quote-and-order-a-part-the-shop-doesnt-stock-indent-part)).
- Success looks like: a toast such as "Added 1 × <part>. 39 left at Shop
  floor." (a unique item: "It is on hold for this job."), and the totals
  update.
- If it fails:
  - Taking more than a location holds is allowed but warned: "Only 2 at
    Shop floor. Adding 3 takes the count below zero; ask whoever does stock
    counts to recount." (D23).
  - "This part has no sale price. Enter a price or ask someone to set one."
  - "This part has no cost yet, so its yield cannot be worked out. Ask
    someone with cost access to set it." (staff with cost access see "This
    part has no cost yet, so it can't be added. Set its cost on the product
    first.") A price or cost of 0 is a real value; only a missing one is
    refused.
  - A line marked **Cost pending** counts its cost as 0: "Provisional: 1
    line has no cost entered, so cost, yield and Cult Commons count it at 0.
    Void it and add it again with its cost." The figures stay overstated
    until then ([RISKS R-005](RISKS.md#r-005--cost-pending-lines-overstate-yield-and-cult-commons)).
  - Stripe fees (D273, View costs): when the job was paid through Stripe,
    the totals also show **Stripe fees** (what Stripe kept, less the GST on
    it), **Stripe fees borne by Cult Commons** (never more than its share),
    **Cult Commons after Stripe fees** and **BICII yield after Cult Commons
    and Stripe fees**. They come off Cult Commons when the job is completed
    ("Stripe fees come off Cult Commons when the job is completed." on an
    open job); a cancelled job's fees are BICII's, and its Cult Commons
    after Stripe fees reads "Not counted (cancelled)". Until Stripe reports a
    fee: "Provisional: Stripe has not reported the fee on 1 payment yet, so
    Cult Commons after Stripe fees may still go down."; while no fee is
    reported at all, Stripe fees reads "Not reported yet". A refund does
    not give the fee back. A paid card payment's fee is usually read as
    soon as the customer is back from Stripe.
  - Shopify fees (D274, View costs): a build sold online shows its share
    of the order's Shopify Payments fees the same way (**Shopify fees**,
    **Shopify fees borne by Cult Commons**, then **Cult Commons after
    Shopify fees**; "after fees" when the job has Stripe fees too). The
    share is the build's part of the order by amount, and it comes off
    Cult Commons when the job is completed, after the Stripe fees.
  - "No part matches. Archived, inactive and customer-owned items are not
    offered." Consigned items are offered, marked "Consigned ·
    <consignor>" (see [Use a consigned item on a job](#use-a-consigned-item-on-a-job)).
  - "This job is no longer open. Reopen a completed or ready job to change
    its lines; a collected or cancelled job can't change."

### Give a discount or round a job's total off (D271)

- Before you start: the job has lines and is not collected or cancelled.
  Any staff member can do it; it works on open jobs and on completed or
  ready ones.
- Steps:
  - Under the job's totals, press **Discount / round off**.
  - Choose **Take off** and enter the **Amount to take off** ("At most
    S$…, the job's total."), or choose **Round to** and enter the **New
    total** ("Below S$…, the job's total now.").
  - Give the **Reason** (required, up to 300 characters).
  - The sheet shows each line's new price (old price struck through) and
    the **New total**. A consigned part that would sell below what its
    consignor is owed says "This sells <part> below what is owed to the
    consignor." That is allowed: the consignor is still owed the same.
  - On a completed or ready job the sheet says "This job is completed or
    ready for collection. It is reopened, discounted and put back in one
    step; the reason goes on the reopen." When the job has a live payment
    link it adds "Its payment link is withdrawn: send a new one for the
    new total."
  - When the customer has already paid more than the new total, the sheet
    says "The customer has already paid S$…, so S$… of it will be above
    the new total. Give it back from Payments." That is allowed; the job's
    Payments card then shows it as **Paid above the bill**.
  - Press **Apply discount**.
- What happens: there is no discount line. The amount is spread over the
  job's lines that have a price (parts, services, manual lines, a build's
  parts and labour), each in proportion to its total, as new prices; the
  largest line takes the last cent so the total drops by exactly the
  amount. Each line's yield and Cult Commons are worked out on its new
  price. Stock does not move and the product history shows nothing new. On
  a build, the package price (and its labour amount) drops by what the
  package's lines gave, so the package still adds up and **Fit parts to
  budget** keeps the discount. A completed job is reopened and completed
  again (a ready one goes back to ready); a payment link it had is
  withdrawn, so send a new one for the new total. Like any reopen, the
  job's sales then count on today's shop day in the reports, not the day
  it was first completed.
- Success looks like: a toast "S$… taken off" ("The job's total is now
  S$…"), and the timeline reads "Discount of S$…, new total S$…" with the
  reason.
- If it fails:
  - "That's more than the job's total. Take off at most the total."
  - "This job is collected or cancelled, so its money has been taken. Give
    a refund instead."
  - The reopen's own checks still apply to a completed or ready job: a
    shop bike sold on it that now belongs to a customer, or a consigned
    part whose consignor is archived, stops it with the reopen's message.
  - Lines that come only in 2s or 3s can't always take the last cent; the
    sheet says "The lines come in quantities that take S$… off, not
    exactly S$…" before you apply, and "The job's lines come in quantities
    that can't take this little off. Take off a little more." when nothing
    can come off.

### Build a bike to a package (full builds and build only)

- Before you start: the job is open, and an admin has added the packages
  under **Settings → Build packages** (name, price, **Labour amount**,
  **Labour service**; a full build's labour is S$180 and the rest of its
  price is the parts budget).
- Steps:
  - On the job, **Build package → Set package**, choose it (for a "from"
    package such as Clean Slate, enter the agreed **Price**; anything above
    the starting price is labour) and **Save**. The labour line appears
    under **Lines**.
  - Add the parts the build uses with **Add part**, as usual.
  - Press **Fit parts to budget**. If the parts at shelf price come to more
    than the budget, every part is priced down by the same share so they
    add up to it; if they come to less, they stay at shelf price and the
    difference goes to labour. The card then says **Adds up to the price**.
  - To change one part's price instead, **Reprice** on its row. The card
    shows how far the package is from its price until it adds up again.
  - Something the customer adds on top (a consigned saddle, a used part
    from the shop): add it with **Add part** and tick **Charge on top of
    the build package**, or press **Charge on top** on its row in the
    card. It moves to **Extras, charged on top**, keeps its own price (a
    fitted part goes back to its shelf price) and **Fit parts to budget**
    leaves it alone; the job's total is the package price plus the
    extras. **Back in package** undoes it; fit again to price it in. A
    consigned extra still owes its consignor when the job is completed.
  - A one-off that isn't in stock and needs no SKU: in **Add part**, choose
    **one-off line** (it carries what you searched for) or use **Add
    manual line**. Manual lines are always charged on top of the package.
    A consigned item is received under **Consignment** first.
  - **Change package** swaps it; **Take off** (with a reason) voids the
    labour line and puts repriced parts back to their shelf prices (an
    extra keeps its own price and becomes an ordinary part).
- Success looks like: the job's total equals the package price; when the
  job is completed, the labour counts as service revenue and the parts as
  product revenue. The frame is sold separately at its full price.
- If it fails:
  - "This package has a fixed price." Only "from" packages take a price.
  - "Give the job a build package first." Repricing needs a package.
  - "Only the build's parts and its labour line can be repriced."
  - "Only a part from stock can be an extra. Services and manual lines are
    already charged on top of the package."
  - "This job is no longer open. Reopen a completed or ready job to change
    its lines; a collected or cancelled job can't change."

### Sell a full build online with a frame

- Before you start: Shopify is connected, and the package is a full build
  shown on the site.
- Steps:
  - Admins: on the package's **Edit**, set **Donor bike service** (the
    "Donor bike strip and prep" service, S$185) and **Picture link** (the
    site's picture, such as `https://bicii.sg/builds/packages/classic.png`).
  - Admins: **Settings → Build packages**, **Put on Shopify** on the
    package (it shows **On Shopify** and the frame options it offers).
    After editing its price, text, picture or donor service, or the donor
    service's price, **Update on Shopify**; **Take off Shopify** stops
    selling it. A package that is archived or hidden from the site offers
    only **Take off Shopify** while it is still online.
  - On Shopify the customer picks **Frame**: **Prepared frame from BICII**
    or **My own prepared frame (inspected first)** at the package price, or
    **Donor bike, stripped and prepared (+S$185)** when the package has a
    donor bike service. On the site, a frame
    that is on sale online offers each online full build with that frame
    in the same cart. The customer pays in full.
  - When the customer brings the frame or donor bike, open the build's job
    and, on **Build package**, press **Link online order** and choose the
    order. Each order shows its frame option:
    - **Own frame**: inspect the frame before you accept it, and quote any
      frame work separately before starting.
    - **Donor bike**: the strip and prep is added to the job as its own
      line; the build is priced at the rest. Unused parts go back to the
      customer or into the community bin.
    The job gets the package if it had none, and the payment shows as paid.
- Success looks like: the frame is a sale on the order's day; the build's
  money (and a donor bike's strip) is held on the job and counts as
  revenue only when the job is completed.
- If it fails:
  - "That online order belongs to another customer." Link the Shopify
    customer to the right customer first.
  - "The job has another package than the one ordered." Change the job's
    package first.
  - "Shopify isn't connected, so the package can't be put online."
  - "That donor-bike order has no donor service." Add the strip to the
    job by hand as a service line, then link the order.

### Quote and order a part the shop doesn't stock (indent part)

For a part ordered in for one bike: the customer approves it, per item,
before it is ordered, and it goes on the job only when it is fitted
([ADR-024](decisions/ADR-024-indent-parts-and-customer-quotes.md)). Until
then it is not on the bill: not in the job's total, its yield or Cult
Commons. A job can't be completed (or made ready, collected or cancelled)
while an approved or ordered item is neither fitted nor cancelled:
**Complete…** lists them first (D149b).

- Before you start: the job is open; the part is a product counted by
  quantity (an existing one, or a new one if you manage inventory). Consigned
  stock counted by quantity can be proposed too (search shows it as
  "Consigned · 7 in stock"): it is never ordered; once approved, **Fit**
  takes it from stock and the consignor is owed when the job is completed
  (D265). A one-of-a-kind item is marked "In stock · use Add part". A part
  that isn't in the system yet: **New one-off item** under the search, the
  shop's or consigned, makes it and proposes it in one step. The
  customer needs a mobile number for WhatsApp, or an email address for
  email (once an admin has set up quote emails,
  [RUNBOOK](RUNBOOK.md#quote-emails)); otherwise copy the link and send it
  yourself.
- Steps, on the job's **Indent parts and quote** card:
  1. **Propose part**: search the **Part** (only shop-owned products
     counted by quantity are offered), or, with Manage inventory, choose
     **New product** and give its **Name** and **Selling price**. Set
     **Quantity**; **Price each for this job** is optional (empty quotes the
     selling price). Staff with cost access can add the **Expected cost
     each** and the **Supplier** (type part of the name). Press **Propose part**. Nothing comes out
     of stock and nothing is on the job yet.
  2. **Propose service** for the fitting labour, the same way.
  3. **Send quote (N items)**: tick the items, check the **Quote total**,
     choose **Send by** **WhatsApp**, **Email** or **Copy link** (the sheet
     says why WhatsApp or Email is missing), and how many days the **Link
     works for** (1 to 30, default 7). Press **Create link**. The sheet
     **Quote ready to send** shows the link and a **Message**: by email it
     says "Emailed to <address>"; by WhatsApp press **Open WhatsApp** (the
     message is filled in); otherwise copy them. Then **Done**. The link is
     shown only this once; if it is lost, press **Send again**, which
     replaces it (the old link stops working).
  4. The customer opens the link (no sign-in) and sees the job number, the
     bike, each item with its price, and the total. They choose
     **Approve** or **Decline** for every item, type **Your name** and
     press **Send my answer**; the page then thanks them and shows what
     they approved. They can answer once. The top of the job, under the
     status buttons, then says "Customer answered the quote: 1 approved, 0
     declined" (press it to go down to the card) until every approved item
     is ordered, fitted or cancelled; if they approved nothing, until you
     cancel the declined items or send another quote. While something
     approved waits, the job's row in **Jobs** says **Approved, to fit**. The
     card says "Quote answered by <name>" and each item shows **Approved** or
     **Declined**; the job's approval is ticked with a note of what was
     approved, and the timeline records it. Anyone with the link can answer,
     so if in doubt confirm by phone. Under the job's total in **Lines** a
     memo says what is approved but not on the bill yet: "Approved, not on
     the bill yet: 2 items, $275.00. Fit them to bill them." (it is never
     added to the total).
     When an admin has set a deposit (Settings → **Customer payments**,
     below; the shop's current setting is 100% since 2026-10-15), the open
     quote also says the shop asks for a deposit of N% of the parts they
     approve (not labour) after they answer. Once they
     answer, a **Deposit** card shows the amount (N% of the approved
     parts, worked out by the database when they answered; quotes sent
     before the deposit was set ask none) and **Pay $… deposit**, which
     opens Stripe's own payment page (card or PayNow) and brings them back
     to the quote. Their approval stands whether or not they pay. Back on
     the page they see "We're confirming your payment with Stripe…" and
     then "Deposit of $… paid. Thank you." (a PayNow payment Stripe is
     still confirming says "Reload this page later to see it
     confirmed."; a deposit refunded in part in Stripe says "Deposit of
     $… paid. $… of your deposit was refunded."); if they left Stripe without
     paying, "Payment not finished. Nothing was charged." and the button
     again. Pressing Pay again reuses the same Stripe payment, so they are
     never charged twice. Only Stripe's own confirmation marks a deposit
     paid, never the return to the page. While Stripe is off the card says
     "The shop will tell you how to pay the deposit." No deposit is asked
     under S$0.50 (Stripe's minimum) or on a quote in another currency.
  5. **Order approved parts** (Manage purchasing): choose the **Supplier**
     (the one proposed is preset; type part of the name for another, and
     **New supplier** at the end of the list adds one) and press **Add to
     order**. The parts go
     on that supplier's draft purchase order (a new draft if there is none),
     with the job number in the line's note; submit the order from
     Purchasing as usual. **Move the job to Waiting on parts** is on by
     default. A part whose quote asked a deposit that isn't paid yet shows
     **Deposit due** (or **Being confirmed** while Stripe confirms a
     PayNow payment, or **Deposit refunded**) on its row, and in the sheet
     it starts unticked as "2 × <part> (deposit not paid)", so **Add to
     order** never orders it by accident. Only an admin or manager can
     tick it (D152; **Manage purchasing as extra access does not include
     it**, and anyone else sees "Parts whose deposit isn't paid can be
     ordered once the customer pays, or by an admin or manager."). Ticking
     it shows "The customer hasn't paid the deposit for N of these parts."
     and **Why order before the deposit is paid?**; type the reason and
     press **Order without deposit**. The reason is recorded on the job's
     timeline ("Ordered before the deposit was paid: …"). Ordering does
     not pay the deposit: it stays **Deposit due**, and the customer's page
     keeps **Pay $… deposit**, now saying "The shop has ordered your
     parts. Ask the shop if you still need to pay the deposit." and "If you
     paid the deposit another way, ask the shop before paying here." When
     the customer pays the deposit in the shop, whoever takes it records it
     (see "Record a counter payment"): it then reads **Deposit paid**,
     the part is no longer held back and the customer's page stops asking
     for it. Until it is recorded the customer could still pay online; if
     both happen, the card says "The deposit of $… was paid online and at
     the counter. …": refund the online payment in Stripe, or an admin or
     manager records the counter money as given back. With the deposit at 0, the
     default, nothing is held up. Fitting is never held up by a deposit.
  6. When the order is received the item shows **Arrived**, and the
     product's page says "2 reserved for jobs" with the job numbers. They
     are not held: don't sell or use them elsewhere. Press **Fit**,
     check the price, then **Fit part**: the part becomes an ordinary line
     on the job at the quoted price and comes out of stock. For an approved
     service press **Add to job**. **A part you bought outside BICII**
     (approved, never ordered here), with View costs or Manage purchasing:
     press **Fit**, choose **Bought outside BICII** under **Where it comes
     from**, enter **Cost each** (what the shop paid for one, from the
     receipt; prefilled with the expected cost given when it was proposed,
     "Expected when proposed: $28.00."; it becomes the product's cost) and
     optionally **Bought from** (shop and receipt number, for example "Bike
     Hub receipt 4471"; not the price), check "Cost 1 × $30.00 = $30.00",
     then **Record and fit**. BICII records the purchase and fits the part
     in one step at the default location: the stock count there doesn't
     change, the job's yield uses that cost, the product's movements show
     "Bought outside BICII +1" and "Used on job −1", and the timeline says
     "Bought outside BICII · Bike Hub receipt 4471". Toast: "<part> is on
     the job (bought outside BICII)." A part on a BICII purchase order is
     received in Purchasing first, then fitted. Fitting from stock stays:
     **From stock** takes it out of stock at the default location, which
     may go below zero (D23); for a part never ordered here the sheet says
     "Never ordered in BICII. If you bought it outside BICII, choose
     Bought outside BICII so the stock count stays right and the job uses
     what you paid." (staff without cost access: "…ask someone with View
     costs or Manage purchasing to fit it as bought outside, so the stock
     count stays right."). Staff with View costs see "This part has no
     cost yet, so it can't be fitted from stock. If you bought it outside
     BICII, choose Bought outside BICII and enter what you paid; otherwise
     set its cost on the product's page first." with **Open the product**
     (anyone else gets "This part has no cost yet…" when they press **Fit
     part**; with the Bought outside option, the sheet switches to it and
     asks what you paid). **A consigned part** (D265) is fitted from the
     consigned stock: the sheet says "Consigned stock: 1 in stock. Fitting
     takes it from there, and the consignor is owed their agreed amount
     when the job is completed." with no Bought outside option and no cost
     check (its cost is what the consignor is owed); with too little stock
     it says "…fewer than this needs. Receive more on the product's page
     first." (with no stock at all: "No consigned stock of this part.
     Receive it on the product's page, or cancel this part.") and **Fit
     part** stays off. Fit takes a never-ordered part from
     the location holding the most of it, and names it ("Consigned stock: 1
     in stock at Pandan Loop Warehouse."). A shop part already in stock (a
     one-off taken in when proposed) says "In stock: 1 at RV Shop floor.
     Fitting takes it from there. Choose Bought outside BICII only if you
     bought another one for this job." **Order approved parts** leaves
     consigned parts out, and Propose part offers consigned items only
     while they have stock, without the purchase cost and supplier fields.
     Once every approved item is fitted, the memo
     under the total goes, and the job can be completed.
     **Voiding a fitted item's line** (a wrong part, D160): **Void…** on
     its row in **Lines** says "Voiding puts <part> back to approved: fit
     it again or cancel it before completing the job." (or "back to
     ordered" for a part on a purchase order), then what goes back to
     stock. Give the reason and press **Void line**; the toast reads
     "<part> is back to approved". The item is **Approved** (or
     **Ordered**) again in **Indent parts and quote**, with **Fit** and
     **Cancel** and "Its line was voided, so it is not on the bill: fit it
     again or cancel it.", the memo under the total counts it again, and
     the timeline reads "<part> back to approved: its line was voided".
     The part itself went back to stock with the void. An ordered part
     keeps its purchase order: if the order had been received it is
     **Arrived** and reserved for the job again; if it was fitted before
     its order came in, it reads "not arrived yet" until the order is
     received. A part bought outside
     BICII stays bought: the void put it into stock, so the card says
     "The part bought outside BICII went back into stock: fit it from
     stock, or cancel it.", and the Fit sheet says "It went back into
     stock when its line was voided: fit it from stock. Bought outside
     BICII would record a second purchase." Complete (and Ready,
     Collected and Cancel job) wait for it like any approved item. Anyone
     who can void a line can do this.
  7. Once a deposit is asked, the job shows a **Customer payments** card
     (every staff member sees it): first anything that needs attention, in
     a sentence (for example "$120.00 is held but this job is cancelled.
     Refund it in Stripe if it is due back."); then each deposit ("Deposit
     on the quote answered …", the amount and percent, and **Deposit
     due**, **Being confirmed**, **Deposit paid**, **Deposit refunded** or
     **No longer due**); then each online payment (**Checkout open**,
     **Paid**, **Partly refunded** "of which $… refunded", **Refunded**,
     "Refund pending in Stripe"; earlier checkouts that were never
     finished are counted in one line); then, with step 3 (D156, D161),
     the live payment link ("Payment link sent 17 Oct 2026 by WhatsApp
     ($135.00 when sent), valid until 24 Oct 2026.") and the money an
     admin recorded **At the counter**; then **Paid online**, **Paid at
     the counter** (when there is any), the job total so far (or **Job
     total** once the job is completed) with **Still to pay**, or **Paid
     ahead** when more is paid than the job's lines so far (indent parts
     join the job total when they're fitted), or **Paid above the bill**
     on a completed job. A deposit still due on a job that is no longer
     open reads **Part of the balance**: it is no longer asked on its
     own. This is money held against the job, not a sale: it never
     changes the job's totals or sales figures. **Check with Stripe** (on a payment Stripe hasn't confirmed,
     a pending refund or a problem) asks Stripe for its own record and
     shows what changed ("Stripe confirmed: Paid", "Stripe confirmed:
     Payment failed" for a PayNow payment that failed after Checkout, or
     "Nothing new from Stripe."); use it when a customer says they paid
     but the card still says due, or when a payment stays **Being
     confirmed**. Admins and managers also get **Open in Stripe**. Refunds
     are made in Stripe's Dashboard (D155) and appear on the card and the
     timeline by themselves. While Stripe is off the card says the
     customer can't pay online and that an admin or manager can order
     without the deposit.
  8. If the job was completed before an approved item was fitted (only
     possible before the D149b rule;
     [R-082](RISKS.md#r-082--approved-indent-parts-can-be-left-unfitted-on-a-completed-or-collected-job)):
     the memo under the total reads "Approved but never fitted: $275.00
     (not billed).", and the item shows **Not fitted** (and **Deposit
     paid** when it was paid for). On a completed job, or one ready for
     collection, it says "Not on the bill: the job was completed before
     this was fitted. Reopen the job with Change status to fit it, or
     cancel it.": **Change status** → **Reopen job…**, fit it, then
     complete again; or **Cancel** it with a reason and refund any deposit
     in Stripe. A paid deposit for it shows on the Customer payments card
     and in Exceptions: "$120.00 is held for parts that are not on this
     job. Reopen the job to fit them, or cancel them and refund in
     Stripe." When other parts of the same quote were fitted, it names only
     their share, for example "$120.00 is held; $60.00 of it is for parts
     that are not on this job. … refund that share in Stripe." Once the
     job is collected (or cancelled) the item "can no longer be fitted";
     the problem then reads "$120.00 is held for parts that never went on
     this job. Cancel them and refund in Stripe, or agree with the customer
     how it counts.", and the card adds "$120.00 was paid online above
     this job's bill of $0.00. Refund it in Stripe if it is due back, or
     agree with the customer how it counts." Only an admin or manager sees
     **Cancel** there (D149): the sheet says "The job is closed and stays
     closed; refund any deposit for it in Stripe."; type why in
     **Reason**, press **Cancel item**, then refund in Stripe; the problem
     changes to "…every part it was for is cancelled…" and clears when the
     refund arrives. The job itself stays collected. The customer's quote
     page stops saying the shop will order the parts and says "Ask the
     shop about your deposit."
     An item still on a quote the customer never answered shows **Not
     answered** once the job is no longer open. On a completed job, or one
     ready for collection, reopen the job to withdraw the quote or send it
     again. On a collected or cancelled job an admin or manager presses
     **Cancel** on it: the sheet says cancelling it withdraws that quote
     (its link stops working) and its other items go back to **Proposed**;
     the toast reads "<part> cancelled. The quote was withdrawn." Cancel
     the other items the same way.
- Success looks like: toasts "Part proposed. Send a quote when you're
  ready.", "Added to the supplier's draft order." (or "Added to the
  supplier's draft order without the deposit.") and "<part> is on the
  job."; the item badges go Proposed → Waiting for the customer → Approved →
  Ordered → Fitted.
- Other actions: **Withdraw quote** stops the link working and returns its
  items to Proposed. It is shown only while the job is open: on a
  completed job, or one ready for collection, reopen it with **Change
  status** first; once the job is collected or cancelled the quote can't
  be withdrawn, and an admin or manager cancels its items instead (step
  8). **Cancel** on an item asks for a **Reason** (an item on the open
  quote cannot be cancelled while the job is open: withdraw the quote
  first; an ordered part stays on its purchase order). On a completed
  job, or one ready for collection, anyone can still cancel an item that
  is not on an open quote; on a collected or cancelled job only an admin
  or manager can (D149). Completing or cancelling the job withdraws its
  open quote (its link then says it was withdrawn; D149c); a quote left
  open on a job completed before that rule can no longer be answered: the
  card says so and what to do.
- If it fails:
  - "Only shop-owned products counted by quantity can be ordered for a
    job."
  - "It is on the quote the customer has. Withdraw the quote first."
  - "Only approved items can be ordered or put on the job."
  - "That line was voided. Reload the job and fit the item again." (a Fit
    sent again for a line that was voided meanwhile, D160).
  - Bought outside BICII: "It is on a purchase order. Receive it in
    Purchasing, then fit it." "Only a part can be bought outside BICII.
    Add a service with Add to job." Under **Cost each**: "Enter the cost
    each.", "Enter the cost each as an amount of 0 or more, like 12.50."
    or "The cost each is too large." (above $99,999.99). Under **Bought
    from**: "Keep where you bought it under 100 characters." "You don't
    have permission to do that." (without View costs or Manage
    purchasing).
  - Ordering, proposing or fitting on a completed or collected job: "This
    job is no longer open. Reopen a completed or ready job to change its
    lines; a collected or cancelled job can't change."
  - Withdrawing a quote, or (anyone but an admin or manager) cancelling an
    item, on a collected or cancelled job: "This job is collected or
    cancelled and can no longer change."
  - "The customer has already answered this quote."
  - "That supplier no longer exists or is archived. Choose another."
  - Ordering a part whose deposit isn't paid without a reason: "Say why
    the parts are ordered before the deposit is paid." (or, if the
    deposit became unpaid while the sheet was open, "The customer hasn't
    paid the deposit for these parts yet. An admin or manager can order
    them anyway with a reason.").
  - Check with Stripe: "Checked a moment ago. Wait a few minutes.",
    "Stripe can't be reached right now, or it isn't set up. Try again in a
    few minutes.", "This payment was made in Stripe's other mode (test
    or live) and can't be checked here.", "Stripe has no record of this
    Checkout under the key BICII uses now (another Stripe account?). An
    admin can follow RUNBOOK “Stripe: resolving problems”." or, under a
    success toast, "Stripe's payment or its refunds couldn't be read:
    Stripe refused the key. An admin should check the Stripe key's
    permissions (RUNBOOK “Stripe: restricted key”)." when Stripe refused
    the key, "Stripe's payment or its refunds couldn't be read: BICII
    could not use Stripe's answer. An admin should follow RUNBOOK
    “Stripe: resolving problems”." when Stripe answered with an error or
    something BICII could not read, or "Stripe's payment or its refunds
    couldn't be read: Stripe could not be reached; try again in a few
    minutes." when Stripe timed out or was busy.
  - Fitting before the order is received warns: "Its order (PO-…) has not
    been received yet. Fitting it now may take the stock count below
    zero."
  - Sending by email: "Email isn't set up yet. Send by WhatsApp or copy
    the link." or "The customer has no email address. Add one, or send by
    WhatsApp or copy the link." If the email itself fails, the quote is
    still sent: "The email didn't go out. Copy the link and send it another
    way."
- What the customer may see when paying a deposit: "Online payment isn't
  available right now. Try again in a few minutes, or contact the shop."
  (Stripe can't be reached, or isn't set up), "This job is closed. Ask the
  shop about the deposit.", "The parts this deposit was for were
  cancelled. Ask the shop.", or "Too many attempts. Wait a few minutes and
  try again."
- What the customer may see instead of the quote: "This link is not valid"
  (a cut-off link), "Quote for job J-… is no longer open" (you sent again
  or withdrew it, or the job was completed or cancelled before they
  answered; it tells them to use a newer link if you sent one, otherwise
  to message the shop), "Quote for job J-… expired", "Too many requests"
  (wait a few minutes), or, when the quote changed while they had it open,
  "This quote can no longer be answered. Use the newest link the shop sent
  you, or message the shop." (the page then reloads and shows why).
  (Email delivery is not covered by an E2E spec; the quote page is.)

### Receive a consigned item

- Before you start: you need **Manage consignments**. Have the agreed
  amount owed to the consignor and the asking price ready.
- Steps:
  - **Consignment** → **Receive item** (or **Receive item** on a
    consignor's page, which fixes the consignor).
  - **Consignor**: search by name, phone or email. Someone new: type the
    name and choose **New consignor "…"**; fill in phone or email and,
    optionally, link their **Customer record** (it fills in the name,
    phone and email). They are created with the item.
  - **One item** (a bike, a frame, a wheelset) or **Several identical**. A
    bike may link a **Shop bike record**; only bikes with no owner that are
    not in stock are offered. If the bike is registered to the consignor,
    first open the bike and **Transfer** it to the shop with a reason such
    as "Consigned by Daniel Ong" (D51).
  - **Name**; for several, the **Quantity**.
  - **Amount owed to the consignor when it sells** (per item; 0 is
    allowed) and the **Asking price** (the public, label and sale price).
    With View costs, **Cost and yield** opens "If it sells at the asking
    price: yield … · Cult Commons … · BICII keeps …"; closed, the
    consignor beside you does not see it.
  - **Brand**, **Description**, **Category**; for one item the **Serial
    number** and **Condition** (public once published); **Kept at**.
  - **Received** (today unless you change it), **Agreement notes**,
    **Internal notes**. Press **Receive item**.
- Success looks like: "C-000123 received" and the item's page, where you
  add **Listing photos** (on the product; press **Show all … to
  customers** under them, and they are public once it is published) and
  **Agreement photos** (the signed agreement; always internal: "Agreement
  photos show the consignor's terms, so they stay internal.").
- The buyer often reads the item's page with you, so under **Money** what
  the consignor gets and what the shop keeps show only after you open
  **What we pay and keep**, and with them the amounts under **Charges** and
  **History**. It stays as you leave it on that device, together with
  **Cost and yield** elsewhere. Once everything is sold, what is still
  owed ("$455.00 owed") stands above it.
- If it fails: "That consignor is archived. Unarchive them first."; "The
  intake date can't be in the future."; "That bike belongs to a customer
  …" (transfer it to the shop first). Change terms later with **Edit
  terms** (a new amount owed needs a reason); the asking price set there is
  what the product sells for while that consignment has stock, so **Sale
  price** in the product's **Edit details** applies only when no
  consignment has stock (the field and the Prices card say so). Add work on the item with
  **Add charge**: choose **Consignor pays** (deducted from what we owe
  them) or **Shop pays** (added to the cost of the sale, so it lowers
  yield; one item only, before it is on a job or sold). There is no
  default (D4); void a charge with **Void…** and a reason.

### Receive more stock on a consigned product

- Before you start: you need **Manage consignments**. The product is
  consigned, active and not archived. Use this when a consigned product
  has no consignment yet, or its consignments have nothing left: it can't
  be sold or added to a job until stock comes in.
- Steps: open the product → **Consignments** → **Receive consigned
  stock**. The sheet shows the product's name and how it is counted (both
  fixed). Choose the **Consignor**, the **Quantity** (several identical),
  the **Amount owed to the consignor when it sells**, the **Asking
  price**, for one item the **Serial number** and **Condition**, **Kept
  at**, **Received** and notes. Press **Receive stock**.
- Success looks like: "C-000124 received" and the new consignment's page;
  the product's stock goes up and it can be sold or added to a job.
- If it fails: "That product is archived. Unarchive it first.", "That
  product is inactive." or "That product is tracked differently (unique or
  by quantity)." show under the product; the other messages are those of
  Receive item.

### Use a consigned item on a job

- Before you start: the job is open; the consigned item is for sale.
- Steps: **Add part** on the job, search the item's name or U-/P-/C-
  number. Consigned choices show "Consigned · <consignor>" (several
  identical also show the C- number of the consignment they come from:
  the oldest one with stock left; at the location you take it from, the
  part comes from the oldest consignment that has that many there). The
  price is the asking price;
  **Price each** may change it. Press **Add part**. A consigned product
  with nothing left in any consignment is listed as "Consigned · nothing
  in stock" and can't be chosen: receive more with **Receive consigned
  stock** on its product page instead of making a new one-off item.
- Success looks like: "Added … It is on hold for this job." The line shows
  "Consigned · <consignor>", linked to the item. When the job is
  **Completed** the item reads "Sold, awaiting payment" and the consignor
  is owed the agreed amount (D44).
- If it fails: consigned stock never goes below zero: "Only 2 of this
  consigned item at Shop floor. Consigned stock can't go below zero.", and
  "No single consignor has that many of this item at that location. Use
  fewer, or one consignor's stock at a time." To take it back, reopen the job and void
  the line; reopening alone removes what is owed until the job is
  completed again.

### Record a payment to a consignor

- Before you start: you need **Manage consignments**.
- Steps: open the consignor (Consignment → Consignors) → **Record
  payment**. **Amount paid** is filled in with everything that is owed,
  and split over the items owed, oldest sale first: for a full payment
  add the **Reference** and press **Record $x**. For a part
  payment change the amount, and it is split again. Type an amount in an
  item's row to split it your own way; **Auto-fill** goes back to oldest
  first. **Paid on** is today unless you change it. **Add another
  item** pays an item that is not owed yet.
- Success looks like: "Payment of $200.00 recorded for <name>"; **Balance**
  shows Owed, Paid and Outstanding, and the payment appears under
  **Payments** with its allocations. "Settled" means everything owed has
  been paid; "Nothing owed yet" means nothing has sold.
- If it fails: the button stays disabled while the rows show "Unallocated
  $x" or "Over by $x", and while a row pays more than that item is owed
  without an answer to "Why pay more than is owed?". A wrong payment is
  corrected with **Reverse…** and a reason (the whole payment; it stays in
  the list, struck through). A negative balance reads "Overpaid $x
  (consignor owes the shop)": it clears with a later sale, by voiding a
  consignor-paid charge or by reversing a payment, never automatically
  (D46).

### Return an item to its consignor

- Before you start: you need **Manage consignments**; the item is for sale.
- Steps: open the item → **Return to consignor…** → answer "Why is it going
  back?"; for several identical, choose where from (only places holding
  this consignor's stock) and **How many** (all of their stock there by
  default). Press **Return to consignor** (or **Return N to consignor**).
  Another consignor's stock of the same item is never handed over (D54).
- Success looks like: the stock leaves the shop; a single item reads
  **Returned**; a quantity reads "2 of 3 left"; the history shows "1
  returned to consignor" with the reason. Nothing is owed for returned
  stock.
- If it fails: "Return at least one, and no more than the shop still has."
  "There isn't that much stock at that location." means this consignor
  has less there: choose the other location. An item on an open job must come off the job first. A returned bike
  keeps its link to its bike record; transfer the bike back to the
  consignor's customer record on the bike page ([R-020](RISKS.md#r-020--a-bike-record-consigned-once-cannot-be-consigned-again)).

### Record an in-store sale

- Before you start: anyone signed in can sell (D48). The item is in stock
  (a unique item is Available; it is not on a job).
- Steps: **More → Sales → New sale**, **New sale** on the sale you just
  recorded for the next customer, or **Sell** on a consignment item, a
  unit or a counted product (it starts with that item). Search the name,
  SKU or U-/P-/C- number under **Add item** and choose a result (each
  shows where it is, how many and the price; consigned ones show
  "Consigned · <consignor>"; a consigned item with nothing recorded shows
  "Consigned · none recorded: received when sold", D267). The **Price** is
  the selling price; change it if you agreed another. For several, set
  **Quantity** (a whole number, up to what is there; "1.5" or "2x" is
  marked and **Record sale** stays off). **Consigned stock BICII holds too
  little of** (D267) is not capped: the line says "2 not recorded at Shop
  floor: it is received from the consignor when you record the sale, and
  a manager checks it later." and **Record sale** stays on. Recording sells
  what each consignor has there (oldest first, one line each) and
  receives the rest from the product's usual consignor at the last amount
  owed (never consigned before: half the price, D268), listed under
  "Received on use · to check" on **Consignment**. Shop stock is still
  capped at what is recorded. **Add another item**, under the items, adds more.
  Choose the **Customer** if they are on
  file (empty is a walk-in); someone new can be added from the list
  (**New customer "…"**) without leaving the sale. **Sold earlier?** lets you enter when it was
  sold (not in the future, and not before the item came into the shop:
  a consigned item's intake, or the restock of a returned unit; D55).
  Press **Record sale · $x**.
- If the count misses what you have in your hand: when nothing is in
  stock, the search names the item, "Lock-on grips: none recorded at Shop
  floor." With **Adjust stock**, press **Count it in**: the count goes up
  to one, with the reason "Counted in for a sale", and the item is on the
  sale. If several such items are listed, choose yours and press **Count
  it in** on it. For more than are recorded, set the **Quantity** and
  press the button under it, which says how many it adds (**Count it in**,
  **Count in 3 more**); **Record sale** stays off until then.
  Without Adjust stock, ask someone who has it. An item from a delivery
  that is not received yet would be counted twice: receive the delivery
  instead.
- Success looks like: "S-000123 recorded" and the sale's page: the items,
  the total and who recorded it; the stock is lower, a unique item reads
  Sold ("Sold on S-…" on its page) and a consigned item is owed to its
  consignor. With View costs, **Cost and yield** in the sheet opens a preview
  of cost, yield and Cult Commons (it starts closed, because the customer may
  see the screen; this device remembers how you left it). The sale page has
  the same **Cost and yield** under the total, with what a consignor is owed
  for it. In the Sales list, **Show costs** adds each sale's yield and Cult
  Commons. They are one setting: open in one place, costs stand open
  everywhere on this device until you close them.
- If it fails: "Below the asking price" and "Below cost: this sale loses
  money" are warnings, not blocks (D53). "That item has already been
  sold." outlines the line that went meanwhile: remove it and record the
  rest. "There isn't that much stock at that location." means the count
  changed: lower the quantity, or press **Count it in** if you do have it
  (Adjust stock). "This item has no selling price. Enter
  one." needs a price. A date in the future is marked on **Sold at**;
  "A sale can't be dated before the item came into the shop." needs a
  later date. "That consigned item is no longer with the shop." means the
  consignment you picked went meanwhile: remove the line and search
  again. A sold bike is not
  transferred to the buyer: use **Transfer** on the bike page (D51). The
  buyer isn't a customer yet? In **Transfer ownership** (and in a new
  bike's **Owner**), the customer search ends with **New customer "…"**:
  it adds them and chooses them there.

### Refund a sale

- Before you start: an admin or a manager records a refund (D94, amending
  D49). A mechanic does not see **Record refund**, whatever extra access
  they have; the sale says "An admin or manager records them."
- Steps: open the sale (Sales, or search its S- number) → **Record
  refund**. The **Amount** starts at what is left to refund; change it for
  a partial refund. Under **What came back?** tick each item that is back
  in the shop; of several, say how many. Nothing is ticked for you: a
  refund alone puts nothing back in stock (D7). Press **Record refund of
  $x…**, answer "Why is it being refunded?" (tap **Wrong item**,
  **Changed their mind** or **Faulty**, or type) and press **Refund $x**.
- Success looks like: "Refund of $x recorded"; the sale reads Partly
  refunded or Refunded and lists the refund with its reason. What you
  ticked is back in stock, where it was sold from, and its line says so.
  Something you did not tick can still go back later (below). A sale
  with consigned stock counted by quantity says "A returned consigned item
  can't be restocked yet; keep it aside and tell a manager.": of consigned
  stock only units can be restocked.
- If it fails: "The refund of $x is recorded. Not put back in stock:"
  means that the money is done and only the items it names are not: press
  **Put back in stock** to try those again, or **Close** and put them back
  from the sale later. "That's more than is left to refund on this sale." The
  financial reports still count the sale in full: the period reports
  (Phase 9, screens to come) show refunds as "refunds recorded" beside
  gross sales on the day the refund is recorded, never taken off (D102, a
  build default; [R-021](RISKS.md#r-021--reports-overstate-net-sales-after-a-refund-or-restock)).

### Restock an item that came back

- Before you start: you need **Adjust stock**; for a consigned item also
  **Manage consignments** (D46). An item sold through a job goes back by
  reopening the job and voiding the line.
- Steps: open the sale (or, for a single item, the unit's page, "Sold on
  S-…"). On a single item (U- number) press **Restock…**; on anything
  counted by quantity, **Put back in stock…** and, if several were sold,
  how many came back. Choose where it goes back if asked (default: where it
  was sold) → answer why, or tap a reason → **Restock** or **Put back**.
- Success looks like: "U-000123 is back in stock"; the line reads
  Restocked and the unit Available again. A consigned item goes back on
  sale for its consignor and is no longer owed to them; money already paid
  for it stays paid (the balance may read Overpaid). A counted item's line
  says "Put back 24 Dec 2026, 10:31 pm by …", or "1 of 2 put back …".
- A counted line goes back once. If more of the same line comes back
  another day, open the product and add it with **Adjust stock**.
- If it fails: a unit whose bike now belongs to a customer cannot go back
  into stock (D29); a consigned item whose consignor is archived cannot
  either: "That consignor is archived. Unarchive them first." (the same
  applies to reopening a job that used it, D47); a restock never refunds
  money: record a refund too if the customer was paid back.

### Browse or find a product

- **Inventory** lists your products, most recently updated first, 30 to a
  page: **Next** and **Previous** under the list walk through all of them,
  with where you are ("31 to 60 of 132"). The menu beside the heading
  changes the order: Recently updated (the default), Name A–Z, Name Z–A or
  Newest added.
  **Low stock** and **Archived** page the same way (Low stock is always
  largest shortfall first).
- Each row shows the selling price, how many there are and where: "9 at Shop
  floor", or "12 at Shop floor · 20 total" when another location has some
  too. The search at the top of the screen shows the same for what it finds
  in stock. Where units of one item have different prices, its row shows the
  lowest and the highest. Costs are never in these lists, so a customer may
  look along.
- **Movements**, under the title, lists every change to stock, newest first:
  all of them, or one location's, or only **Jobs**, **Sales** (and what came
  back), **Deliveries**, **Adjustments** or **Transfers**. The J-, S- or PO-
  number on a row opens the job, the sale or the order it belongs to. With
  View costs, **Show costs** adds the unit cost to the rows; they start
  without it, because a customer may be looking. A product's page has its
  own under **All movements**.
- To find one, type its P- number, SKU, or a word of its name or brand. A
  search shows the best matches on one page; add more of the name to
  narrow it.
- The product's page starts with what a customer asks first: the price, and
  where it is ("26 at Shop floor, 4 at Workshop store", or "Out of stock" in
  red). For a unique product it counts the units you can sell ("1 available
  at Shop floor") and shows the lowest and the highest price where they
  differ. A unit's page says its price and "At Shop floor".
- **Sell** starts a sale with the item in it, on a product counted by
  quantity and on a unique product with one unit to sell. With none recorded
  it is there for consigned stock and, with **Adjust stock**, for the shop's
  own: you count in on the sale what you have in your hand. With several
  units, open the one the customer wants under **Units** (those you can sell
  come first) and press **Sell** there.
- With View costs, **Cost and yield** on the Prices card opens what the shop
  paid, the yield and the Cult Commons share. It starts closed, because the
  customer may see the screen; this device remembers how you left it. On a
  consigned unit, **What we pay the consignor** opens with it.

### Add a product you already stock

- Before you start: Manage inventory (the Cost fields also need View
  costs). Add the product categories you want first (below); a product can
  be added without one and filed later with **Edit details**.
- Steps: **Inventory** → **New product**. Choose **How it is counted**
  (fixed once the product exists):
  - **Quantity** for identical items counted together (tubes, pads,
    chains): **Name**, and if you like **Category**, **Sale price**, how
    many are **In stock now** and, above 0, where they are **Kept at**
    (both need Adjust stock), and **Cost**. Press **Add product**: with a
    price and some in stock, **Sell** is there at once, and the count is
    in the stock history as "Opening stock count".
  - **Unique** for one-of-a-kind items (a complete bike, a used frame):
    **Name**, **Category**, **Sale price** and **Cost**, then **First
    unit**: **Location**, **Serial number**, **Condition (shown publicly
    when published)** and **This is a complete bike**. Press **Add
    product**. More of the same model: **Add unit** on the product, where
    a unit can have a price and a cost of its own.
  - What can wait is under **More details** at the end: **SKU**, **Brand**,
    **Description** and, for counted stock, **Reorder point** ("Listed
    under Low stock at or below this count"). **Edit details** has them
    all later.
- Success looks like: toast "Product added" and the product's page with
  its P- number (a unique item's unit gets its own U- number).
- If it fails: the sheet names the field to fix beside it. "Added. The
  count wasn't saved: use Adjust stock." means the product is there, and
  only its stock is to be counted again
  ([below](#adjust-stock-or-move-it-between-locations)). If the unit is
  refused, the product still exists and its page offers **Add unit**.
- A frame's grade: in a frames category, choose **Frame grade** (C to
  S++, S best) on **New product** or **Edit details**. Grade the frame
  itself, before any work done to it. Its base price shows under **Sale
  price** ("Base price for B++: $600.00, before any work on the frame");
  press **Use it** to put it in, then add any work done to the frame (a
  disc conversion, a repaint, kintsugi), or type your own price. The grade
  shows on the product's page ("Grade B++"), on its public page and, once
  it is online, on Shopify: the title ends "· B++ frame", the product is
  tagged "Grade B++" and the description ends with "Frame grade B++ (C to
  S++, S best): the frame itself, before any work done to it. Not a safety
  rating." Saving queues the Shopify update. A product in a group shows no
  grade on Shopify (its listing is the group's). Say it with the build when
  selling ("a B++ frame with a Classic+ build").
- If saving **Edit details** (a product or a unit) or **Edit customer**
  closes the sheet with "Not saved: this changed while you had it open",
  someone else (or a sale, a stock action or a sync) changed the record
  while the sheet was open. Nothing was saved, and the page behind the
  sheet now shows the current values: press Edit again and make your
  change again. There is no need to reload the page.
- Consigned items (owned by someone else) are not added here: use
  [Receive a consigned item](#receive-a-consigned-item). If they were
  added here by mistake, do not archive the product or count its stock
  out: an admin can
  [change its owner](#change-who-owns-a-product-admins), keeping its P-
  number and labels.

### Change who owns a product (admins)

- Before you start: you are an admin (the highest role; no other role or
  extra access offers this, D162). The product is the shop's, counted by
  quantity, active, and has never been sold, used on a job, ordered from a
  supplier or listed on Shopify. Its stock is at one location (move it with
  **Transfer** first if not). The consignor exists (Consignment → **New
  consignor**).
- Steps: open the product → the **Owner** card near the end of the page →
  **Change owner**. Choose the **Consignor**,
  check the **Amount owed to the consignor when it sells** (per item; the
  product's cost to start with, 0 allowed) and the **Asking price** (its
  sale price to start with), the **Received** date, and give a
  **Reason** ("Entered as shop stock by mistake"). Press **Make it
  consigned stock**.
- Success looks like: toast "C-000123 received from …" and the new
  consignment item's page. The product keeps its P- number, labels,
  photos and count; its page says "Consigned stock", shows the **Amount
  owed per item** under **Cost and yield**, where the cost was (change it
  with **Edit terms** on the item; the product's old cost is no longer
  used), and its stock now moves only the consignment way (sell, use on a
  job, return to the consignor, transfer). With no stock, only the owner
  changes ("Now consigned stock").
- If it fails: "This product has been sold, used on a job, ordered or
  linked, so it can't change owner." (count its stock out, archive it and
  [receive the items](#receive-a-consigned-item) as a consignment
  instead); "This stock is at more than one location." (transfer it to
  one first). It cannot be changed back: a wrong amount owed is fixed with
  **Edit terms** on the item before it sells.

### Add product categories

- Before you start: Manage inventory.
- Steps: **Settings** → **Product categories**. Type the name in **New
  category** and press **Add category**. **Rename** changes a name in
  place; **Archive** hides a category from **New product** and **Edit
  details**, **Unarchive** brings it back.
- Success looks like: toast "<name> added"; **New product** offers it
  under **Category**, and a product shows its category beside its SKU.
  Products filed under an archived category keep it (shown as
  "(archived)" when you edit them). Nothing is ever deleted.
- These are separate from the service categories under Settings →
  Services: the same name can exist in both.
- If it fails: "Name the category." or a name already used by another
  active product category.

### Group colours or sizes of one style

- Before you start: Manage inventory. Each colour or size is its own
  product, with its own stock, price and labels.
- Steps: **Inventory** → **Groups** → **New group**: the name shoppers see,
  the option (**Colour** to start with, or **Size**), a brand and a
  description. Then open each product → **Group** → **Add to a group**,
  choose the group and type its value, such as Black, and **Save**.
- Success looks like: toast "Group saved"; the product's Group card says
  "Colour: Black in <group>", and the group's page lists its products.
  Online, published products of a group are one Shopify item with a choice
  of colour, and the public page shows the other colours as links.
- A product already on Shopify on its own keeps out of groups ("This
  product is already on Shopify, so its group can't change."), and two
  products in one group can't share a value. **Take out** removes a
  product that is not on Shopify yet. A group is archived only once its
  products are out of it or archived.

### Adjust stock or move it between locations

- Before you start: Adjust stock needs the Adjust stock permission;
  Transfer needs Manage inventory. Open the product (Inventory, search, or
  scan).
- Steps (you counted the shelf): **Stock** → **Adjust stock**. Choose the
  **Location**, type how many are **On the shelf now**, check "After
  saving" ("Shop floor: 26 → 24") and press **Save adjustment**. The Admin
  works out the difference, and the reason is "Stock count correction"
  unless you choose **Opening stock count** or type another.
- Steps (you know how many came or went): the same sheet, **Add** or
  **Remove**, the **Quantity** and a **Reason** (or a quick reason such as
  "Found stock"). Remove also asks for the **Type**: Adjustment, or
  Damaged.
- Steps (transfer): **Stock** → **Transfer**. Choose **From**, **To** and
  **Quantity**, optionally a **Reason**, then **Move stock**.
- Success looks like: "Stock saved. Shop floor: 10", or "Moved 2 to
  <location>"; the movement appears under Recent movements and **All
  movements**, with the reason. (Transfer is not covered by an E2E spec.)
  "Shop floor already says 26" means your count was right and nothing
  changed.
- If it says "Stock moved while you were counting: it went from 26 to
  25": somebody sold or used one, or counted too, while the sheet was
  open, and your count is not saved yet. It is still there. Look at the
  shelf once more, change the number if it is different now, and press
  **Save adjustment** again. "Stock saved. Shop floor: 23" with "this
  isn't the 24 you counted" means one went in the very moment you saved:
  count again.
- Consigned stock moves one consignor's stock at a time: the oldest
  consignment with that many at **From** (D54). "No single consignor has
  that many of this item at that location." means move fewer, in two
  transfers.
- If it fails: a manual count can never go below zero: "<location> has 3. A
  count can't go below zero by hand; check the number." (Save stays
  disabled). "Give a reason for this stock change." "Choose two different
  locations." "That location is inactive. Choose another or reactivate it."

### Order from a supplier

- Before you start: you need **Manage purchasing**. Only counted,
  shop-owned, active products can be ordered (D62): unique items are
  registered one by one in Stock, and consigned stock comes in through
  **Receive item** in Consignment, never on an order.
- Steps:
  - **Purchasing** → **Suppliers** → **New supplier** for someone new:
    **Name**, **Contact name**, **Phone**, **Email**, **Website**,
    **Account reference** (BICII's account number with them), then
    **Create supplier**. Or, from any supplier search (New order, Reorder,
    a product's supplier link): the last row, **New supplier "…"**, opens
    the same sheet with what you typed as the **Name**; **Create
    supplier** chooses the new supplier there, and what you typed around
    it stays.
  - On the supplier's page, **New order** (the supplier is fixed), or
    **Purchasing** → **New order** and pick the supplier. Optionally a
    **Supplier reference** and an expected date; **Create order** opens
    the draft.
  - **Add line**: search the product (each option shows on hand and on
    order), type the **Quantity** and check the **Unit cost**, prefilled
    from the supplier's last cost or the product's cost when there is one;
    **Add line**. "Added 6 × …" shows at the top and the sheet is ready for
    the next product; after the last one press **Done**. Change a line with
    its **Change line** button.
  - **Submit order** when it is sent to the supplier.
- Success looks like: the order's `PO-` number and the status Submitted;
  the product page's **Suppliers & orders** card shows "On order".
- If it fails: "Only shop-owned products can be ordered from a supplier."
  (a consigned or customer-owned product); "That product is already on
  this order. Change its line instead."; "An order needs at least one
  line." To stop an order, **Cancel order…** with a reason (D61): what was
  already received stays in stock. "Jobs J-000101 and J-000107 are waiting
  for parts on this order that have not arrived. Receive the parts, or
  cancel them on those jobs, then try again." means those jobs' indent
  parts ordered on it have not arrived: receive the delivery, or open each
  job and cancel the item there (a part that has not arrived cannot be
  fitted). Each line of the order lists its waiting jobs ("Jobs are
  waiting: J-000101 × 2"), with links. The same refusal stops a line being
  removed or cut below what those jobs still need; the line's sheet says
  how many that is and will not go lower.

### Receive a delivery

- Before you start: you need **Manage purchasing**; the order is submitted
  (a draft says "Submit the order before receiving").
- Steps:
  - Open the order (scan or type its `PO-` number) → **Receive**.
  - For each line, **Receive now** (it starts at what is still to come)
    and the **Actual unit cost** from the supplier's note ("Differs" shows
    when it is not the ordered cost; 0 is allowed for free goods);
    **Receive into** a location (each line can go somewhere else).
  - **Delivery note reference**, **Received** (now unless the note is older;
    at most 30 days back, D64) and **Notes**.
  - Press **Receive N items** once.
- Success looks like: "Received 18 items. 2 still to come.", the order
  Partially received with "18 of 20 received · 2 to come", or Received when
  everything has come. The stock goes up once, and the product's cost and
  the supplier's last cost become the actual cost (D5, D63).
- Labels: each line of the order's **Receipts** has **Print N labels** (N =
  the count received): it opens the product's print sheet at that count, for
  anyone signed in. **Print labels** in the "Received…" message goes there;
  an order that is complete shows the same links at the top for a day
  ("Print 4 labels: Bottle cage"). After **Yes, all printed**, **Back to
  PO-…** returns to the Receipts for the next product
  (`tests/e2e/purchasing.spec.ts`, journey 3).
- If it fails: more than is to come is refused; raise the line's ordered
  quantity on the order first (D65). If the connection drops, the screen
  checks whether the delivery was recorded and either shows it or offers
  **Retry**, which never receives twice. A delivery note already recorded
  on this order asks you to tick **This is a different delivery**. A wrong
  count after receiving is corrected with **Adjust stock** and a reason;
  a fully received order is closed, so extra units go on a new order.

### Reorder low stock

- Before you start: you need **Manage purchasing**.
- Steps: **Purchasing** → **Reorder** (also from the Inventory low-stock
  filter and Today's low-stock tile). Choose the **Supplier**; products
  linked to it start ticked, each with on hand, on order and a suggested
  quantity (twice the reorder point less what is on hand and on order,
  D66). Press **Create draft order (N products)**.
- Success looks like: a draft order with those lines at the supplier's
  last cost; check quantities and costs, then **Submit order**.
- Only shop-owned products are listed. A consigned product below its
  reorder point still counts on Today and the Inventory low-stock filter,
  but it is never reordered here: more of it comes from its consignor
  through intake. Its row and its page say "Consigned: restock it from the
  consignor (Receive consigned stock)". **Reorder** on Today and on the
  low-stock filter shows only when a shop-owned product is low.

### Publish a product

- Before you start: Manage inventory. Publishing needs **A name**, **A sale
  price**, **A public photo** and, for a unique item, **An available
  unit**.
- Steps: on the product, under **Photos**, add them with **Take photo** or
  **Choose photos**. Each says **Internal** until you press **Show all 3 to
  customers** ("3 photos are public"); to choose photo by photo, open one and
  pick **Internal** or **Public**. Then, under **Publication**, press
  **Publish** (a new product starts as Draft; **Make internal** takes it out
  of Draft without publishing it). **What the public sees** previews the
  public listing and the QR label URL is shown (the shop's public website
  address + `/q/` + the short ID; "QR address not set" until an admin sets
  that address, and then no label can be printed either).
- Success looks like: toast "Published" and "Public" in the header.
  **Unpublish** makes it internal again ("Listing is internal only").
- If it fails: a draft has no Publish until everything under **Publishing
  needs** is ticked; on an internal listing it stays disabled and the card
  says what is missing, e.g. "Still needed: A public photo." The database
  refuses with "Add a public photo before publishing.", "Set a selling price
  before publishing." or "There is no available unit to publish.": a draft is
  then internal only, and **Publish** is there again once that is put right.

### Scan a label or type a code

- Before you start: the camera works only over HTTPS or on `localhost`.
- Steps: **Scan**. Allow camera access and hold the label inside the
  square, or type the code into **Or type the code on the label** and press
  **Open**. Any case will do, and the dash and zeros can be left out: `b7` is
  B-000007.
- Success looks like: the bike (the job it is in the shop for comes first on
  its page), job, product or unit opens.
- If it fails: "Enter a code like P-000123" (not a code, or a number without
  its letter). "No record with P-999999" with **Scan again**. A QR code from
  elsewhere shows "Not a BICII label" and is never opened; scanning
  continues. "The camera only works
  over a secure connection. Open the app over HTTPS (or on localhost)."
  (type the code instead; [RUNBOOK](RUNBOOK.md#the-camera-scanner-on-phones-and-ipads)).
  "Camera access is blocked. On iPhone: Settings → Safari → Camera → Allow,
  then reload this page." Labels printed against the shop's current public
  address, or against the earlier one the app is configured to accept,
  both scan.

### Print labels and confirm them

- Before you start: any staff member. Open the product (counted by
  quantity), the unit or the bike: **Print label** is in the header and in
  its **Labels** card. A unique product's labels are its units': its Labels
  card links each U- number. A bike tag (B-) is for the workshop; a
  customer who scans it sees "not found".
- Steps: **Print label**. The sheet shows the label exactly as it will
  print. **How many**: type a number, use − and +, or for a product tap 1,
  5, 10, 20 or 50 (one print job is up to 500 labels of a product, or up
  to 10 of a unit or bike; ask for more and the sheet says "Prints 500 now;
  print again for the remaining 120."). **Printer**: a list of the printers,
  each with what it does ("This device's print dialog", "Opens a PDF to
  share or print"); this device's last printer is already chosen. **Label size** appears when an admin has added
  more than one. Press **Print 10 labels**. In the print view with the
  browser printer press **Print**, pick the label printer, paper at the
  label size (58 × 40 mm), scale 100%, no margins. With the PDF printer
  (iPhone and iPad) press **Open PDF**, then Share → Print with the same
  paper and scale. **Print** and **Open PDF** stay at the top while you
  scroll the labels. Then answer "Did all 10 labels print correctly?" ("Did
  the label print correctly?" for one label), just below the title: **Yes,
  all printed**, or **Something went wrong…**, say what went wrong and
  **Mark as failed**.
- Success looks like: "Marked as printed" (or "Marked as failed") and
  links **Back to P-…** (**Back to PO-…** when the labels were for a
  delivery) and **Print history**. The record's Labels card
  lists its last three prints and **All label jobs**; **Labels** (More)
  lists every print newest first; **To confirm** shows jobs sent but not
  confirmed, **Failed** the failed ones with their reason; search by short
  ID or name. A job's page shows the label exactly as it printed, the
  printer's name and its type (Browser print or PDF download) on separate
  rows.
- Worth knowing: "Not public yet: anyone who scans this label sees 'not
  found' until it is published." means the label works in the shop but not
  for customers until the product is published (**What the public sees**
  in the Labels card jumps to the preview). When the price changed since
  the last printed label, the Labels card says "The price changed since the
  last printed label (… → …). Reprint the labels on the shelf." A price of
  0 prints as $0.00; a product with no price prints no price line.
  Labels show the name, brand, price, condition (units), the bike's size
  and colour or serial number, the SKU and the short ID: never a cost, a
  consignor, an owner or a note. New stock from a purchase order is
  labelled from the order's **Receipts**: **Print N labels** on a received
  line opens the product's print sheet at the received count
  ([R-029](RISKS.md#r-029--the-purchase-receive-screen-has-no-print-n-labels-shortcut-yet),
  resolved).
- If it fails: a printed or failed job cannot be printed again as it was:
  its print view shows what happened and **Print again**, which opens the
  record's print sheet ("Print again · …", same count and printer) for a
  new job with today's label, linked to the old one ("Reprint of"). After
  printing it, Back returns to where you pressed Print again; it does not
  open the sheet a second time. Print
  label is disabled with the reason when the record is archived ("That
  record is archived. Unarchive it before printing labels."), when the
  shop's public website address is not set (ask an admin), or when there is
  no label template. "This print was already started" means the job exists:
  open the link to its print jobs, or press Print again for a new one. A
  finished job's PDF link answers "This print job is finished. Print again
  from the record to make a new job."

### Set up label printing (admins)

- Before you start: admin. **Settings → Labels and printers**.
- Steps: **QR codes point to** shows the shop's public website address
  every label encodes (a label for P-000123 opens `{address}/q/P-000123`).
  **Change address**, type it (like https://bicii.sg), **Review the
  change**, read what changes and **Change the address**. **Printers**:
  tap a printer to rename it, nudge its **Calibration offset X / Y** in
  0.5 mm steps when labels come out off-centre, switch it off, or **Make
  default**; **Add printer** for another browser-print or PDF printer
  (network and Bluetooth printers can't be added yet). **Label templates**: tap
  one, or **Add template**, to set the size, QR size and margin, QR side,
  which fields print, name lines and text size, watching the preview.
- Success looks like: toasts "QR address saved", "… saved", "… is the
  default printer".
- If it fails: a malformed address shows "Use http:// or https://, a host
  and an optional path, with no ? or # part, under 200 characters." A
  template that does not fit says why under the preview (for example "The
  QR code does not fit: at most 26.0 mm on this label.") and cannot be
  saved. The default printer and default templates cannot be switched off:
  make another the default first. Changing the address does not change
  labels already printed: they keep opening the old address, so keep it
  working (a redirect) ([OPERATIONS.md](OPERATIONS.md#product-administration)).

### Book and run an appointment

- Before you start: the shop's hours, capacity and appointment types are set
  by an admin.
- Steps (book): **Appointments** → **Book appointment** (phone: **Book**),
  or a customer's page → Appointments → **Book appointment**. Choose the
  **Customer** (someone new: **New customer**, under the field or at the end
  of the list, adds them without leaving the booking), the **Type**, a **Date** (or **Or pick a date**), a free
  **Time**, optionally the **Bike** and an **Internal note**, then
  **Book**.
- Steps (on the day): the day's list in **Appointments** prints what each
  customer wants done (their note in quotation marks, yours after "Staff
  note:"). Open the appointment from there or from Today.
  - **Arrived** when they arrive ("Marked as arrived"); **Confirm** marks
    a booking confirmed. Before the booking's day **Confirm** is the main
    button, so that nobody is marked as arrived days early by a tap.
  - **Check in**: choose the bike, check **Requested work** (the customer's
    note is filled in), pick the **Lead mechanic**, and under **New or
    existing job** choose **New job** or the bike's open job; press **Check
    in and open job** (or **Check in and link J-…**).
  - **No-show…** → "Mark as a no-show? If they turn up later today, you can
    still reinstate them as arrived." → **Mark no-show**. **Reinstate as
    arrived** undoes it if they turn up, on the booking's own day only; the
    question says so when that day has passed.
  - **Cancel appointment…** → "Why is the appointment cancelled?" →
    **Cancel appointment**. A customer who booked online gets an email
    that the shop cancelled it (your reason stays in BICII); a booking you
    made sends nothing, so tell the customer yourself.
  - To move a booking, cancel it and press **Book a new time** on the same
    page: the booking sheet opens on the old day (today once that has
    passed) with the customer, the type, the bike and the notes filled in,
    so only the day and the time are left to choose. A no-show has the same
    button. An archived customer does not: restore them first.
- Success looks like: "Checked in. J-… opened." and the job linked both
  ways; "Appointment cancelled"; the appointment's History records each
  step and who did it.
- If it fails: "That time has just filled up. Pick another time." (the
  times reload; the rest of the form is kept). "The shop is closed then."
  "Mark a no-show only after the appointment has started." "<type> can no
  longer be booked. Choose a type.": an admin switched that type off since
  the first booking. There is no
  reschedule: cancel, press **Book a new time**, and phone the customer
  ([R-017](RISKS.md#r-017--appointments-mvp-has-no-reschedule-and-no-customer-messages)).


### Choose who gets booking emails (admins)

- What happens: when a customer books online, the people you choose get
  an alert ("New booking: Tune-up, Fri 13 Nov 2026, 10:00 am") with the
  customer's name, phone, email, bike, their note and a link to the
  appointment, and the customer gets a confirmation with the time, the
  workshop's address and a map link. When the customer
  cancels online, both get an email again (the alert gives their reason),
  even for a booking staff made. When staff cancel an online booking,
  only the customer is told. Bookings staff make send nothing otherwise. Emails go out within a minute (D163).
- Before you start: you are an admin.
- Steps: **Settings** → **Shop hours and closures** → **Booking emails**
  → **Edit**. Tick the **Staff** who should get alerts (sent to the email
  they sign in with) and type **Other addresses**, one per line (for
  example team@bicii.sg). Press **Save**.
- Success looks like: toast "Booking emails saved", and the card reads
  "Shop alerts go to: …" with the names and addresses.
- If it fails: "Enter each address in full, like team@example.com, one
  per line."; "Choose at most 10 staff members and 10 other addresses."
  A deactivated staff member gets no alerts even while still ticked.
### Help a customer with their website account

Customers sign in on the BICII website, not in this app (Phase 11; the
website's account pages go live when the owner switches them on,
[RUNBOOK](RUNBOOK.md#the-public-site-customer-accounts)).

- How it works: the customer enters their email on the website and types
  the 6-digit code they are sent. The website links them to the customer
  here whose **Email** is the same address, so record emails carefully at
  intake. Customers who are not here yet get a customer record when they
  first book online; it then appears in **Customers** like any other.
- What they see there: their upcoming and past appointments (they can
  cancel until the cutoff), their bikes with the photos marked **Customer**
  or **Public**, and their jobs with status, lines, prices, totals and
  customer photos. Never internal notes, internal photos, costs or other
  customers, and never payments: the job page's total reads "Job total
  (before payments)" with "What you've paid and what's left to pay are on
  the bill we send you." (send a payment link for that), and a job with no
  lines yet shows no amount in their lists.
- If it fails: "We can't link your account" means two customers here share
  that email: archive the duplicate or correct one email, then ask them to
  sign in again. "Your account is closed" means their customer is archived:
  unarchive it if they should be back. A customer is archived only once
  nothing is open for them: "This customer still has an open job, an
  upcoming booking, an open quote or payment link, a consignor record that
  isn't archived, an adventure booking that is waiting for payment or paid
  and not finished, or a hired tracker that isn't back. Finish or cancel
  those (archive the consignor, take the tracker back) before archiving."
  means collect or cancel their jobs, cancel their upcoming bookings,
  quotes and payment links, archive their consignor record, and for
  Adventures wait until the ride is certified (or not certified) or cancel
  the booking, and record the tracker's return first. An archived rider
  cannot open their ride page or ask to cancel. The customer's **Archive** card says this before you press
  it, and that archiving closes their bicii.sg account. A customer linked to the wrong
  record needs the fix in
  [RUNBOOK](RUNBOOK.md#the-public-site-customer-accounts) (no screen yet).

### Read Today

- Steps: **Today**. Right now (Received, Waiting, Ready to start, In
  progress, Awaiting collection, Overdue), Appointments (arrivals, still
  expected, arrived), Needs attention, the day's flow (Checked in,
  Started, Completed, Ready for collection, Collected, Cancelled), Stock
  (parts used, low stock, significant adjustments), Activity and the Last 7
  days. The arrows and the date field open an earlier day; **Today**,
  between the arrows, comes back.
- **To pay this month: $…** (admins, today only): the **Total to
  transfer** of the month Payouts opens on (last month, or the first
  month counted while that is later) (service pay, Cult Commons and the
  services reserve transfer, earlier months included, and consignors).
  **Open Payouts** goes there. Hidden when nothing is owed.
- **Your service pay for <month>: $x, $y paid** (staff with service pay,
  today only): your pay and what has been paid to you for the month My
  pay opens on. **Open My pay** goes there. Hidden without service pay.
- **Pay owners** (Manage consignments, today only): "Owed to
  consignors: $… on N items", then the consignors owed the most (up to
  five; **See all** opens Consignment), each with its amount and "N items
  awaiting payment". Archived consignors who are still owed count too. A
  row opens the consignor, where **Record payment** is. The card is hidden
  when nobody is owed anything.
- Money (Gross sales) appears only with View financial reports; Direct
  costs (COGS), Yield, Cult Commons and BICII after Cult Commons also need
  View costs.
- Stripe fees (D273, View costs): Cult Commons is after the Stripe fees
  (less GST) of the jobs completed that day, each job's fees up to its own
  share. On a day with fees the **Stripe fees** tile shows them, the Cult
  Commons hint says "less $… of Stripe fees" and the last tile reads
  **BICII after Cult Commons and Stripe fees** (fees above a job's share
  are BICII's). "Provisional: Stripe has not reported the fee on 1 job
  yet, so Cult Commons may still go down." means a fee is still to be
  read. Under **What makes up these figures** a job's fees show as
  "Stripe fees (less GST) $…" and "Borne by Cult Commons −$…", not as a
  line (the count counts lines only).
- Shopify fees (D274, View costs): Cult Commons is also after the Shopify
  Payments fees (less GST) of that day's online sales and completed build
  jobs. The **Shopify fees** tile shows them; with both kinds the last
  tile reads **BICII after Cult Commons and payment fees**. Until Shopify
  reports a fee: "Provisional: Shopify has not reported the fee on 1 sale
  yet, so Cult Commons may still go down."
- Success looks like: tiles that link to the jobs behind them.
- Money counts jobs completed and in-store sales recorded on the day.
  **Consignment sales** (sales and completed jobs with a consigned item)
  opens that day's sales (the jobs are under Jobs completed);
  **New consignor liability** (also View costs) opens Consignment.
- If it fails: a "Provisional: …" note means cost-pending lines are counted
  at 0. Refunds and restocks are not taken off (D102: the period reports
  show refunds beside gross instead).
- Needs attention lists what you may see (D108): every staff member sees
  overdue and uncollected jobs, stock below zero, stale holds, lines in
  another currency (job lines and, since Phase 9, sale lines) and units
  whose status disagrees with the stock ledger; consignor money unpaid more
  than 30 days after the sale (D107) only with Manage consignments or View
  costs (admins and managers by role), the amount only on the full list,
  because customers can read the top of Today; failed integrations only
  admins.
  Each row opens its record (a job, product, item, consignment item or
  sale). The five most urgent show; **Show N more** opens the others in
  place. **See all** beside the count, or the "Showing the 20 most urgent
  of …" line, opens the full list on Reports → Exceptions.
- Admins also see **Shopify needs attention** rows under Needs attention:
  an online order or product sync BICII could not finish, with the reason;
  the row opens it in the Shopify queue
  ([Fix a Shopify order](#fix-a-shopify-order-that-needs-attention-admins)).

### Online orders from Shopify

- What happens: a paid Shopify order becomes a sale with source **Online**
  in Sales, at Shopify's prices after discounts (a 3 × $40 line with $20
  off is recorded as 2 × $33.33 and 1 × $33.34), dated when Shopify took
  the order. The stock comes from the online location (the Shop floor), and
  the product's movements show it as **Sold online**. Shopify sending the
  same order twice, or under a new webhook id, still records one sale.
- A refund made in Shopify marks the sale Partly refunded or Refunded, like
  an in-store refund: the stock and the item's status do not change; use
  **Restock…** or **Put back in stock…** on the sale if the item came back.
- Shopify Payments fees (D274, View costs): BICII reads what Shopify kept
  on the order and takes it off the sale's Cult Commons (less GST, never
  below $0.00; BICII bears the rest). **Cost and yield** on the sale shows
  **Shopify fees (less GST)**, **Shopify fees borne by Cult Commons**,
  **Cult Commons after Shopify fees** and **BICII after Cult Commons and
  Shopify fees**; while it is open, the Sales list adds "Shopify fees $… ·
  Cult Commons after fees $…". When the order also bought a build package, that
  package's share goes to its job instead (on completion; BICII bears it
  while the build order is not linked to a job, or if the job is
  cancelled). A refund does
  not give the fee back. Until Shopify reports it the sale says "Not
  reported yet" and "Provisional…".
- A Shopify customer becomes a BICII customer when an admin links them,
  or when the Shopify customer's email is the email a customer verified by
  signing in on bicii.sg (D263): the link is then made for you and audited as
  "Matched by verified email (D263)". Any other matching email is never
  enough.

### Publish a product online

- Who: staff with Manage inventory (everyone else sees the status, and the
  switch says "Needs Manage inventory").
- Steps: open the product → **Online (Shopify)** → switch on **Publish
  online**. The toast says "Published online"; the card then shows
  **Synced**, when, and the **Online quantity** at the online location.
- It needs: the product public (Publication card), a price ($0 counts),
  not archived and not customer-owned. When something is missing the reason
  sits beside the switch, for example "Make the product public first."
- Afterwards every stock, price, name, frame grade or public-photo change
  is sent once, automatically, within about a minute. **Sync now** sends
  it again; on a failed sync the card shows the reason in red above it.
- BICII sets the price, title, description, photos and tags of a product
  it put on Shopify, and the price of one linked to a product made in
  Shopify. Change them in BICII: a price typed in Shopify is put back the
  next time the product's stock, price or anything else about it changes
  in BICII. A title, description, photo or tag changed there stays through
  stock changes, until the product's price, name, description, grade or
  photos change in BICII or you press **Sync now** (the only tag BICII
  sets is a frame's "Grade B+").
- If the product later stops being public, is archived or made inactive,
  the switch stays on but the card says why it is not listed, for example
  "Not listed: the product is not public. It goes back online when you
  publish it again."; Shopify has it as a draft until then.
- If the change is saved but the sync cannot run straight away, the toast
  says "Saved. The sync runs from the queue in a moment."
- Switching it off hides the product in Shopify (draft, quantity 0). A
  product linked to one made in Shopify says "Linked to a product made in
  Shopify: BICII sends price and stock only" and never gets a Buy-online
  link.
- **Shopify details** (folded) shows the Shopify product and variant IDs to
  copy. **Test Shopify** on the card means the app is talking to the
  pretend Shopify used for testing.

### Fix a Shopify order that needs attention (admins)

- Where: Today → **Needs attention** shows a **Shopify needs attention**
  row with the order and the problem in words; it opens **More → Shopify →
  Queue** on that item. The queue's **Needs attention** list has them all.
- Nothing was recorded for the order, so nothing has to be undone. Until
  it is recorded or dismissed, the items on it are not offered for sale
  online again.
- An unknown product ("… is not linked to a BICII product"): tap the item →
  **Link to a BICII product** for the line → search the product by name or
  P- number → give a reason → **Link and retry**. The toast says
  "Recorded as S-000123"; later orders for that Shopify variant sell the
  same product. A custom Shopify line has no product to link: record it by
  hand if needed, then dismiss.
- Too little stock, a unit already sold in the shop, or an order taxed on
  top: fix the stock (or record it by hand) and tap **Retry**, or refund
  the order in Shopify and **Dismiss…** it with a reason. Dismissing an
  order also closes refunds of it that are waiting, and any other delivery
  of the same order. A dismissal is final: if Shopify sends the order (or
  a dismissed refund) again, it is not recorded ("Earlier delivery
  closed, not recorded"), so dismiss only an order you refunded or
  recorded by hand.
- The item's sheet follows the item: after **Retry** it shows the new
  status, attempt count and reason, and it closes by itself when the item
  is done. It cannot be closed while a retry or a link is being saved.
- Shopify is listed under More (and on the iPad rail) for admins only.
- Items under **Waiting** are retried automatically (1 minute, doubling, up
  to 8 tries); **Recent** shows what was done or dismissed in the last 7
  days. **Open event** shows what Shopify sent.

### Link a Shopify customer (admins)

- Steps: **More → Shopify → Events** → open the order → **Customer** →
  **Link to a BICII customer**. Customers with the same email are listed
  first as "Candidate — same email is not proof"; any customer can be
  searched. Give a reason (how you know it is them) → **Link customer**.
- The link applies to later orders. Sales already recorded are not changed;
  the toast says how many earlier online sales show the customer through
  their Shopify ID.
- A link can also be made automatically, when a paid order's Shopify
  customer has the email a customer verified on bicii.sg. From then on
  that customer sees every order of that Shopify customer under Purchases.
- **Wrong person linked?** Open any order of that Shopify customer →
  **Customer** → **Unlink…**, say why, **Unlink**. The customer stops
  seeing that Shopify customer's orders in their account, later orders are
  recorded without a customer, and BICII does not match the two by email
  again. Orders already recorded for them stay on their record in the
  Admin (sales are never changed). Then link the right customer with
  **Link to a BICII customer**. "That customer is already linked to a
  different Shopify customer" means unlink the old one first.

### Shopify settings and events (admins)

- **More → Shopify**: the connection (Live, Test (fake) or Not connected),
  the shop, the API version and the webhook address to give Shopify; the
  online location; the storefront address (used for the Buy online link on
  public item pages); and **Record Shopify test orders as sales**, which
  needs a reason to change and shows a warning while it is on. Setup and
  recovery: [RUNBOOK "Shopify"](RUNBOOK.md#shopify).
- **Events** lists every webhook, searchable by order name (which also
  finds the order's refunds, named "Refund … of #1042") or webhook id
  and filterable (Failed, Rejected, Processed, Skipped). A delivery whose
  signature did not match is **Rejected** and keeps no body; nothing was
  recorded from it.

### Edit an adventure route

More → **Adventures** lists every route in the order bicii.sg shows them,
with whether each is published, planned, has certification offers or has a
draft in progress. Anyone on staff can look; changing one needs **Manage
adventures** (admins and managers have it).

1. Open the route and press **Edit**. You get a draft: a copy of what the
   public sees. Nothing you change is public until you publish.
2. Change the content and rules and press **Save draft**. If someone else
   saved the same draft since you opened it, you are asked to reload, so
   neither of you overwrites the other.
3. **Checkpoints**: add, reorder or remove them, say what each photo must
   show, then **Save checkpoints**. Coordinates are optional.
4. **Certification offers** (routes of 125 km or more that are not still
   being planned): **Add offer** for Self-supported, Self-supported group
   or Supported. The price starts at the pricing formula's figure (for
   example S$49 for a one-day route, S$149 for one supported day); change
   it if you want. Self-supported offers may add tracker hire per 24 hours;
   a supported offer includes the tracker. No GST is added.
5. Press **Publish** and say what changed. What you typed and haven't
   saved yet is saved first. A route with offers needs its
   nominal days and a maximum time first. The published version is then
   locked: the next change starts a new draft, and anything sold keeps the
   terms it was sold with.

**New adventure** creates a draft with a web address you cannot change
later. **Archive** (with a reason) takes a route off sale and off the
public list without deleting anything.

### Certified ride bookings, reviews and packs

Adventures has four lists along the top: **Routes**, **Bookings**,
**Reviews** and **Packs**. Riders buy certified rides on bicii.sg once an
admin switches sales on (Settings → **Adventure sales**, choosing the
published waiver riders sign). Until then nothing is sold.

- **Bookings** shows paid bookings by default; **Needs attention** shows
  bookings whose payment looked wrong (paid twice, paid after the checkout
  expired). Open one for the rider, what they bought, the payments, the
  evidence versions, the certificate, the pack and the history. An admin
  handles the payment in Stripe, then presses **Clear the flag** and says
  how it was handled. A flagged ride cannot be certified.
- **Reviews** lists the rides riders have sent, oldest first. Reviewing
  needs **Verify adventures**; nobody can review their own ride.
  1. Open the ride and press **Start review**, so others see you have it.
  2. A rider who hired a tracker shows a **Hired tracker** card: the ride
     window (between their Start Ride and Finish Ride), positions and
     distance. If they forgot Start or Finish, **Correct the ride window**
     with the real times and a reason; the tracker's points are counted
     again. Then look at the drawing (circle: start, square: finish, numbered circles:
     checkpoints at their review radius), the recorded distance and time
     against the route's, each checkpoint's nearest recorded point and its
     photo, and what the rider wrote. These figures are hints: you decide.
  3. Choose **Approve and certify**, tick every check, confirm the accepted
     distance and the day the ride finished, and press **Certify this
     ride**. The certificate (BC- number), badge and finisher pack are
     issued at once, and the rider goes on the route's finisher board under
     the name they chose (or not at all, if they chose none).
  4. Or choose **Ask the rider for changes** or **Do not certify** and
     write the message the rider will read. After a change request the
     rider sends a new version, which comes back to this list.
- **Packs** lists finisher packs to prepare. With **Manage adventures**,
  press **Packed, ready to collect**, then **Collected** (or **Put on
  hold** with a reason).
- An admin can **Revoke** a certificate from its booking, with a reason.
  It comes off the finisher board; the certificate and its history stay.
  Its pack stays too, marked **Certificate revoked** on **Packs** with a
  warning on the booking: check with an admin before handing it over.
- **A cancellation request** (D237) puts the booking in **Needs attention**
  with the rider's reason. Cancel it (and refund in Stripe), or press
  **Clear the flag** with a note saying how you answered.
- **Refunds** (D212): a ticket is refundable until the rider sends their
  ride for review, and never after, whatever the result. A booking's page
  says which. There are no retries: a ride not certified needs a new
  ticket (D214).
- **Cancelling** (admins): a booking's page has **Cancel booking** (with a
  reason the rider is emailed). Its date and tracker hire are released;
  refund the payment in Stripe yourself if it is still refundable. A certified booking, or one whose
  tracker is still out, can't be cancelled. A rider can ask to cancel from
  bicii.sg; the booking-email people get it, and nothing changes until you
  decide. **Move to another date** (Manage adventures) moves a rider on a
  group or supported date to another date of the same route.
- **Rider sharing** (admins, Settings → Adventure sales): live-share links
  and public rider profiles, both off. Riders opt in themselves on
  bicii.sg; switching either off hides every link or profile at once.
  Riders can always download their tracker's GPX from their ride page.
- **The waiver** (D215): every rider signs before paying, by typing their
  full name, with an emergency contact. A booking's **Waiver** card shows
  who signed, when, the version and the emergency contact (staff who run
  or judge rides). Settings → Adventure sales → **Waiver** lists the
  published versions; **Publish a new version** adds one (it can never be
  edited afterwards), and **Certified rides → Change** chooses the one
  riders sign.
- **Finisher board names** (D218, D229): a rider chooses the name shown on
  the board, or not to be on it. Names can't contain BICII, Official, Staff
  or Admin, or hidden characters. With **Manage adventures**, **Take off the
  board** removes an unsuitable name, with a reason; the rider then can't set
  another until an admin presses **Let them choose again**.
- **Taking a tracker back** shows the late fee it will record, if any, before
  you save (a tracker inside its grace day shows "Grace day" and costs
  nothing).
- **Checkpoints** have an optional **Review radius (metres)**: how near a
  recorded point must pass to count. With it, the review page says whether
  each checkpoint was passed within its radius.
- **Tracker returns**: recording a return closes the ride window if the
  rider forgot Finish Ride (D226). A ride window can't be corrected once the
  ride has a decision (D227). A hired tracker isn't offered to the next
  rider until its grace day is over (D224).
- **Payments stuck waiting on Stripe** (D225): the system checks them with
  Stripe by itself every minute; Health counts any still waiting after an
  hour. Cancelling an unpaid booking closes its Stripe page first.
- **The waiver riders sign** is version 2026-11-14.2 (D239). Late-fee days
  are calendar days: days the shop is closed count.
- **Bookings** and **Packs** show 200 at a time: **Show older bookings**
  or **Show more packs** at the foot of the list reaches the rest. Reviews
  and Live rides say when they show only the first 200 (or 50).
- **Tracker late fees** (D213): hire is 20 per 24 hours. A tracker gets a
  grace day after its return day; after that it costs 20 a day. Taking a
  late tracker back records the fee and emails the rider. When they pay at
  the shop, an admin presses **Settle** on the booking's **Tracker late
  fees** card (or waives it with a reason).
- **T-shirts** are S to XXL, and every pack is collected from the shop.
- **A cancelled booking's ride is never reviewed** (D222): it leaves
  Reviews, and claiming or deciding it is refused.
- **One open checkout per route per rider** (D220): if a rider starts
  paying again (say their card failed), the newer checkout replaces the
  older one, whose seat or tracker is released. If they still pay the old
  page, the money is kept and the booking is flagged for an admin.
- **Tickets are personal** (D207): a ticket can't be given to someone
  else. If a rider can't ride, they ask to cancel; the new rider buys
  their own.
- **Reviewing a tracker ride**: "approximate" means the tracker's points
  are minutes apart, so the distance is an estimate. Positions that arrive
  after you decide are listed as "after the decision" and never change
  the decision. A recording added twice is refused as a duplicate, and the
  recorded distance is the longest recording's.
- **Short of trackers**: putting a tracker into maintenance (or marking it
  lost) flags any paid hire the remaining trackers can't cover; it shows
  in Health as a booking needing attention.
- **Health** (admins, Settings → Adventure sales) counts rides waiting for
  review, flagged bookings, cancellation requests, waiting and failed
  emails, payments waiting on Stripe, ride recordings waiting or failed,
  overdue trackers, feeds more
  than an hour behind (positions not being collected) and failing feeds.
  A count with a list behind it links there (Reviews, Needs attention,
  Not paid, Handovers or Trackers). **Retry failed emails** puts failed adventure emails back in the queue.
- Emails: the rider is emailed when their ticket is paid, when you ask for
  changes, when the ride is certified or not (with your message to them),
  and when you mark the pack ready to collect. The people on **Booking
  emails** (Settings → Shop hours and closures) get an email when a ride is
  sent for review and when a payment needs attention. Revoking a
  certificate emails nobody: tell the rider yourself.

### Group ride dates

Adventures → **Departures** lists the dates BICII publishes, with places
taken. With **Manage adventures**, **Add date**: the route, Group ride, the
start (and expected finish), meeting point, places, a note riders see and
a staff note. Riders who bought the route's self-supported ticket join a
date on bicii.sg; each still records and sends their own ride. Open a date
for its manifest (who joined, their contact details, whether their name is
shown publicly). **Change** keeps everyone on it and emails them if the time or
meeting point changed; a date can't be moved into the past. On a supported
date, changing the time moves every rider's included tracker to the new
days, or is refused if the trackers can't cover them (or one is already
out). **Cancel date** needs a reason, which every rider gets by email; the
date's page keeps the list of who was on it. On a group
date their tickets stand. On a supported date each paid rider's tracker is
released, the booking is flagged, and the rider is told BICII will move or
refund them: **Move to another date** on the booking (the tracker is booked
again for the new date), or cancel and refund it.

### Supported ride dates

Only staff with **Facilitate adventures** (or **Manage adventures**) can be
put on a date as lead or facilitator (D238). A supported date is added the
same way, as **Supported ride** (the route
needs a supported offer). Riders buy a place on it on bicii.sg once an
admin turns on **Supported ride sales** (Settings → Adventure sales; the
owner has confirmed insurance and assigns facilitators per trip, and
emergencies and overruns are handled offline, D219). A place includes a tracker for the day.
On the date's page, **Add staff** as lead or facilitator. On the day, a
facilitator on the date (with **Facilitate adventures**) presses **Check
in** for each rider and **Add observation** for anything worth knowing
(left the route, withdrew, finished, a note). Observations are kept as
written and stand on the rider's review under **From the ride's staff**; they
never certify anyone. A rider cannot
leave a paid supported place online: staff change or refund it. The
rider's emails say so: once paid, "Thanks: your place on the … supported ride is
paid. A tracker is included for the day, and we ride with you.", then the
date and meeting point, with "To change the date, message the shop."
(never the self-supported or group-ride wording).

### Tracker hire at the counter

Riders can hire a GPS tracker with a certified ride once an admin turns
hire on (Settings → **Adventure sales** → **Tracker hire**, with the
longest hire in days) and at least one tracker is in service. Changing
trackers and handovers needs **Manage adventures**.

1. **Trackers**: **Add tracker** with the label written on it, its service
   (SPOT) and its device ID. It starts in **Maintenance**; once it's
   charged and its feed shows it, press **Change** and choose **In
   service**. Its note stays until you change it. A tracker someone has
   can't be changed.
2. **Handovers** lists paid hires. **To collect** is ordered by collection
   day: when the rider comes in, press **Give out**, choose a free tracker
   and note its condition.
3. **Out with riders** shows who has which tracker and when it's due back
   (**Overdue** after its return day). Press **Take back** and choose its
   condition: good puts it back in service, needs charging or faulty sends
   it to maintenance, lost marks it lost. If a tracker fails during a ride,
   press **Replace** and choose another: both stay on the rider's ride.
4. **Feeds** (admins, at the bottom of Trackers) are where the trackers'
   positions come from: **Add feed** with the name of the server variable
   that holds the feed (the RUNBOOK says how to set it up). Each shows
   whether it is reading, when it last read and why it is failing.
5. **Live** lists rides in progress (the rider pressed Start Ride and not
   yet Finish Ride): the tracker, the latest position and how old it is,
   and a map. "Stale" only means no new position has arrived for 30
   minutes; it is not proof of a stop or of trouble, and this is not an
   emergency service.
6. There is no deposit. A tracker brought back after its grace day costs
   the late fee (**Tracker late fees**, above); settle the cost of a lost
   one with the rider yourself. An admin can **Cancel hire** for a
   hire nobody collected (refund it in Stripe if it's owed).

### Read reports

- Steps: **Reports** (More on a phone, the rail on an iPad). Choose
  **Day**, **Week** (Monday to Sunday) or **Month**, step with the arrows
  (or `[` and `]` on a keyboard), tap the dates to pick another day, or
  **Custom** for any range up to two years. **Today** comes back to now.
- Choose the **Date basis** (View financial reports): **Sale date** is the
  financial figure (jobs on the day they were completed, sales on the day
  they were paid); **Check-in**, **Completed** and **Collected** count
  jobs only, on that day. So one job shows on different days: checked in
  Monday, completed Wednesday, collected Friday. A job that is not
  finished shows only on Check-in, and a reopened job leaves its old
  completion day until it is completed again (D100, D101).
- Success looks like: Gross sales and the counts at the top; with View
  costs also Direct costs, Yield, Cult Commons and BICII after Cult
  Commons. Cult Commons is after the Stripe fees of the jobs counted
  (D273: each job's fees up to its own share; the **Stripe fees** tile
  shows them, and the **Breakdown** has a **Stripe fees** group by
  product, category, service and ownership). "Provisional: Stripe has not
  reported the fees on N jobs yet" means a fee is still to be read; with
  fees the last tile reads **BICII after Cult Commons and Stripe fees**.
  On the lines list a job's fees show as "Stripe fees (less GST) $…,
  borne by Cult Commons $…" (and "by BICII $…" when they were more than
  its share); the lines export carries them in `stripe_fee` and
  `after_cc`. Without View costs no Stripe fees row, group or note shows.
  Shopify Payments fees (D274) work the same way: a **Shopify fees** tile,
  a **Shopify fees** group in the Breakdown, "Shopify fees (less GST) $…"
  on the lines list and `shopify_fee` in the lines export.
  Below: the period so far, day by day (or week by week), the
  **Breakdown** by job or sale, product, category, service, mechanic,
  ownership or channel (tap a row for the job, the sale or its lines),
  **Stock at cost now** (stock at this moment, whatever period you chose)
  and **Activity** (jobs, appointments and stock, for everyone).
- Refunds are shown beside gross sales, "Refunds recorded: … — not
  deducted from the figures above", and never change gross, yield or Cult
  Commons (D102, a build default the owner is asked to confirm).
- **Export CSV** downloads the table beside it. On an iPhone or iPad
  app it opens in a new window: use Share → Save to Files. The file is a
  snapshot of the moment you export; costs are in it only if you have
  View costs.
- If it fails: "Too many rows to export" means choose a shorter range;
  "Figures changed while exporting" means try again
  ([R-057](RISKS.md#r-057--csv-exports-stop-at-50000-rows-and-refuse-when-figures-change-mid-export)).
  "Costs, yield and Cult Commons need the View costs permission" and
  "… need the View financial reports permission" mean ask an admin.

### Read Customer payments in Reports

- Before you start: View financial reports (admins and managers).
- Steps: **Reports**, any period; **Customer payments** is in the
  financial part, after the Breakdown. The date basis does not apply: it
  counts money by the day it moved.
- Success looks like: five figures with their counts: **Taken online**
  (deposits and balances), **Refunded online**, **Recorded at the
  counter**, **Given back at the counter** and **Net taken**. They are not
  sales ("Not sales: money taken and given back by the day it moved."),
  and the counter figure is only what staff recorded, never the till's
  takings. **Held on jobs now** (this moment, whatever period) lists, each
  with its own total: **Paid on open jobs** (deposits and payments ahead
  of work not finished), **Paid on jobs awaiting collection** (paid up to
  the bill, with still to pay) and **Paid above the bill**. On the Sale
  date basis a job counts as sales on the day it is completed, so the
  second list is already in that figure and the others are not. A row
  opens its job. **See each payment** lists every movement, newest first,
  100 at a time (refunds and give-backs as negative amounts; counter rows
  say who recorded them and when, which shows a back-dated record).
- **Export CSV** beside each: `bicii-payments-<from>_<to>.csv` for the
  period's movements and `bicii-payments_held-<day>.csv` for what is held
  now.
- If it fails: "You can't open this" without View financial reports.
  Covered by `tests/e2e/reports.spec.ts`.

### Pay out at month end (admins)

- Before you start: you need the admin role. Managers and mechanics don't
  see **Payouts**; they see their own service pay on **My pay** (below). Set each mechanic's pay once, under **Monthly caps** at
  the bottom of the page: the mechanic, the **Monthly cap** (S$3,000 for
  Bobby) and the month it starts. A new cap applies from its month on;
  earlier months keep theirs. Payouts counts what is owed from the first
  month of service pay: earlier months count as settled outside the app
  and never carry over, so start it at the first month you pay through
  the app. Recording or reversing a payment for an older month doesn't
  change that. Opening an earlier month says it counts as settled: its
  figures show for reference, nothing in it is owed, and it isn't in
  **Total to transfer** or the services reserve.
- Steps: **More** → **Payouts**. It opens on last month, or on the first
  month Payouts counts (the first service pay month) while last month is
  before it, so in the first month it opens on this month. The arrows
  beside the month change it. **Total to transfer** is what
  you still owe: service pay, Cult Commons and the services reserve
  transfer, earlier months included, plus what consignors are owed today.
  Then, for each:
  - **Bobby (service pay)**: the service revenue on the jobs he led, the
    amount after Cult Commons, the **Top-up from other service**, his pay
    up to the cap, what you paid and what is outstanding. Other service is
    service on jobs led by nobody on service pay: it pays the month's ad
    hoc labour first, and what is left tops Bobby up to his cap. Press **Record payment**: the amount is filled in
    with what is outstanding. Set **Paid on** and the **Reference**, then
    press **Record $x**.
  - **Cult Commons**: the month's Cult Commons, the same figure as on
    Reports, Stripe and Shopify fees already taken off. Record the
    payment in the same way.
  - **Consignors**: everyone owed for consigned items. A row opens the
    consignor, where you record their payment as usual.
  - **Services reserve**: it has its own account. The card says "Move $x
    to the reserve account. Ad hoc labour is paid from it." It shows the
    other service after Cult Commons, **Due to the reserve** (all service
    after Cult Commons less service pay: what is above the cap and what
    other service has left after topping Bobby up, plus the month's ad hoc
    labour, which the account pays), **Transferred** and **Outstanding**;
    then the **Ad hoc labour paid from it** and the **Reserve account
    balance** (what you moved in less the labour paid from it). **Record
    transfer** records the money you moved to the reserve account for the
    month, filled in with the outstanding. **Pay ad hoc labour** pays
    someone from the account: choose a staff member or type a name, then
    the amount and date. It counts in the month on screen (the sheet says
    which), whatever day you paid.
- Success looks like: "Payment of $3,000.00 recorded for Bobby". The
  payment appears under **Payments recorded**, and Outstanding shows
  "Paid" ("Nothing owed" when the month had nothing to pay). **Record
  payment** is an outline once nothing is left to pay; it still records
  one. A month you didn't finish paying shows on the next month as
  "Still owed from earlier months", with a **Pay** link to the earliest
  month still owed. **Record payment** fills in only the month on screen,
  so pay an earlier month from its own page; **Total to transfer** counts
  it until you do.
- If it fails: you can pay more than is owed. The card then says "Over by
  $x". Ad hoc labour recorded after you paid Bobby lowers that month's
  pay, so his card can say "Over by $x" too. A reserve account below
  zero (labour paid before the transfers that cover it) says "Reserve
  overdrawn by $x". Neither is refused. A wrong payment is corrected with **Reverse…** and a reason. It
  stays in the list, struck through, and counts as owed again. The owed
  figures follow the jobs and sales, so a reopened job or a back-dated
  sale changes a past month, as it does on Reports. Payments stay as you
  recorded them. This records what you paid. It is not payroll: no tax,
  CPF or payslips.

### See your service pay

- Before you start: any staff member can open it. Only staff with service
  pay set up (the owner sets it on Payouts) see figures; everyone else sees
  "You don't have service pay set up".
- Steps: **More** → **My pay**. It opens on the same month as Payouts
  (last month, or the first month Payouts counts while last month is
  before it). The arrows beside the month change it. It
  shows the **Service on your jobs** (the jobs you led), **After Cult
  Commons**, the **Top-up from other service**, **Your pay** (with your
  cap, S$3,000 for Bobby), **Paid** and **Still to be paid**, then
  "Still owed from earlier months" with a link to that month, and
  **Payments to you**: each service pay payment recorded to you, with its
  date and reference. A reversed payment is struck through with the
  reason.
- Success looks like: the same figures the owner sees for you on
  Payouts. You see nothing about Cult Commons, consignors, the services
  reserve or anyone else's pay.
- If it fails: a month before your service pay starts says "No service
  pay for <month>". The page is read-only; ask the owner about a payment
  that looks wrong.

### Check what needs attention (Exceptions)

- Steps: **Reports** → **Exceptions**, right under the period (or **See
  all** under Needs attention on Today). The count on the Exceptions link
  is how many you can see.
- Success looks like: the exceptions grouped by what is wrong, the most
  serious first: Stock below zero, Items in an impossible state, Lines in
  another currency, Unsettled consignments (Manage consignments or View
  costs), then overdue jobs, jobs not collected and stale holds. Each row
  says what is wrong and how long ago it started; tap it to open the
  record and fix it there (adjust stock with a reason, restock, settle,
  void or return). Stock and item rows also link to **Open stock
  reconciliation** for that product.
- Nothing here changes anything: an exception clears by itself once its
  cause is fixed. "No exceptions" with the time checked means all clear.
- **Export CSV** downloads the list you can see (at most 200; with more,
  fix the most urgent first and export again).
- If it fails: an item still listed after the fix, ask an admin (it may
  be a bug to report, [RUNBOOK](RUNBOOK.md#when-reconciliation-or-exceptions-show-a-problem)).

### Check stock against the ledger

- Steps: **Inventory** → **Reconcile stock** (or Reports → **Stock
  reconciliation**, or **Check against the ledger** on a product).
- Success looks like: "Every product reconciles with the ledger" and
  "Every item reconciles with the ledger" under **Problems only**.
  **Everything** lists every product by location and every unique item,
  with what the ledger says (on hand, where, and the sale or job that
  last moved it).
- If a row shows a problem: open it (tap the row). With Adjust stock,
  **Fix with a stock adjustment** opens the product, where Adjust stock
  records a counted correction with a reason. Stock below zero is allowed
  when a job part was used before the stock was received: count the shelf
  and adjust, or receive the delivery. A problem that stays after the
  right fix is a bug: tell an admin.
- **Export CSV** downloads products by location or unique items, as
  shown (Problems only or Everything, one product or all).

### Change when unsettled consignments are flagged (admins)

- Steps: **Reports** → **Exceptions** → **Change** beside "Alert
  unsettled consignments after N days". Enter 1 to 365 days and **Save**.
- Success looks like: a toast "Alert unsettled consignments after N
  days"; a sold consignment item with money still owed shows under
  Unsettled consignments once its latest sale is more than N shop days
  old (D107; 30 by default).
- If it fails: "Choose between 1 and 365 days" — the number stays in the
  box to correct. Only admins see Change; everyone else sees the number.

### Set the deposit on indent quotes (admins)

- Before you start: Stripe must be on for a deposit above 0 (D157;
  [RUNBOOK](RUNBOOK.md#stripe-switching-on)). Settings → **Customer
  payments** says **Live** (or **Test mode** or **Fake Stripe (development
  and tests only)** off production), or **Off** with the reason in words,
  naming the setting to fix (never its value).
- Steps: Settings → **Customer payments** → **Change** beside "No deposit
  is asked on indent quotes" (or "Customers pay N% …"). Enter the percent
  (0 to 100) and **Save**. The build ships at 0 and suggests 50% (D151);
  the shop's current production setting is 100%, set by the owner on
  2026-10-15 SGT.
- Success looks like: a toast "Customers pay N% of the approved indent
  parts after answering" (or "No deposit is asked on indent quotes" for
  0). Quotes sent from now on take that percent; quotes already sent keep
  theirs, and the amount is fixed when the customer answers. The change
  is kept in the settings history.
- Also on the page: with Stripe on, the **Webhook endpoint** to paste into
  Stripe's Dashboard, the API version and the seven events to send;
  **Recent Stripe deliveries**, the latest 20 deliveries and checks with
  what each did ("Payment recorded", "Rejected · Signature didn't match",
  …) and a link to the job.
- If it fails: "Set up Stripe first: customers can't pay a deposit until
  it is." while Stripe is off (0 is always allowed, which is how to switch
  deposits off first, before removing Stripe's keys). "Choose from 0 to
  100%." for anything else; the number stays in the box to correct. If
  the page shows "Deposits are asked but Stripe is off", set the deposit
  to 0 or fix Stripe. Only admins see Settings → Customer payments.

### Send a payment link

- Before you start: the job is **Completed** or **Ready for collection**,
  at least $0.50 is still to pay, nothing paid online is still being
  confirmed by Stripe, and Stripe is on (D156; any staff member).
  Otherwise the Customer payments card shows no **Send payment link**.
- Steps: on the job's **Customer payments** card press **Send payment
  link**. The sheet shows **Still to pay** and how to send it:
  **WhatsApp** (only with a mobile number it can use), **Email** (only
  when emails are set up and the customer has an address) or **Copy
  link**; and **Link works for (days)**, 1 to 30, 7 by default. When a
  link is already live it says "This replaces the link sent on …. That
  link stops working." (or, when that link has already expired, "This
  replaces the link sent on …, which expired on ….") Press **Create
  link**.
- Success looks like: **Payment link ready to send** with the link (shown
  only now: if it is lost, send a new one), "It asks $… now and works
  until …", **Open WhatsApp** with the message, or "Emailed to …". The
  card shows the link's line and the timeline "Payment link for $… sent".
  The customer's page always asks what is left to pay at that moment, so
  a payment taken meanwhile is never asked twice.
- What the customer sees: "Hi <first name>, here is your bill", the
  job's lines (never a unit number or serial), Job total, Paid so far
  (after anything refunded in Stripe, and then it says so: "Paid so far
  (after $20.00 refunded)") and **Balance due**, then **Pay $…** through Stripe (card or PayNow) and
  the line "Payments are taken by Stripe on its own page, so Stripe's
  privacy policy applies to them; BICII never sees or keeps your card
  details." Back from Stripe it says "Thanks. We're confirming your
  payment with Stripe…" until Stripe confirms, then "Nothing is left to
  pay. Thank you." If the bill went up while they were on Stripe's page
  (an admin voided a counter payment, say), it says "Thank you. Stripe has
  confirmed your payment. $… is still due on this bill." with **Pay** for
  what is left. A stopped link says "This payment link was replaced or
  stopped. Ask the shop for a new one."; an expired one "This payment
  link has expired. …". A customer who finishes paying on a Stripe page
  left open after the link stopped (Collected, reopen, a new link) also
  comes back to the stopped-link sentence: the money is recorded and
  flagged on the job, but the page does not say it went through
  ([R-092](RISKS.md#r-092--open-checkout-tabs-can-still-be-paid-for-up-to-60-minutes)).
- The link stops by itself when you send a new one, when the job is
  reopened and when it is collected
  ([R-091](RISKS.md#r-091--a-balance-link-is-a-payment-capability)).
  Sending a new link also closes the old link's open Stripe page where it
  can; if a payment on it went through meanwhile, the sheet says so ("A
  payment on the earlier link has just gone through. …").
- If it fails: "Stripe isn't set up, so the customer can't pay online.
  Take the payment at the counter." while Stripe is off; "The email
  didn't go out. Copy the link and send it another way." when the email
  failed (the link still works). Covered by `tests/e2e/payments.spec.ts`
  (Copy link; WhatsApp and email are unit-tested only).

### Take payment at collection

- Before you start: the job is **Ready for collection** (or completed).
  Under its status buttons it says **To pay** with the amount, and what
  was paid already ("$50.00 paid at the counter"), or "Paid in full,
  $250.00". The Customer payments card has the details.
- Steps, by how the customer pays:
  - Through Stripe on their phone: **Send payment link** (any staff
    member, above), the customer pays on the page, and the card shows the
    balance **Paid** (press **Check with Stripe** if it doesn't after a
    minute). Then **Collected…**: it says "$… was paid online. Nothing
    is left to pay; take nothing.", and **Mark collected**.
  - Cash, the shop's card terminal or the shop's own PayNow: take the
    amount under **To pay** (**Collected…** says it again) and **Mark
    collected**. Nothing needs recording: money taken as the bike leaves
    need not be in BICII (D161e). If you want it there, **Record payment**
    beside the amount opens the sheet with it filled in. Do record money
    that came in **before** collection (a deposit, or part of the bill on
    an earlier visit), so the page, the link and Collected ask the right
    amount.
- While Stripe is still confirming a payment, **Collected…** says
  "Stripe is still confirming $Z paid online, so $Y still to pay may
  already be covered. Press Check with Stripe before taking anything."
  and names no amount to take; the line under the status buttons says the
  same instead of **To pay**. Press **Check with Stripe** on the
  Customer payments card first, and take nothing until the payment shows
  **Paid**; then **Collected…** says what is left, if anything. **Tell
  the customer** leaves the amount out of its message until then. BICII
  does not stop you marking the job collected meanwhile
  ([R-093](RISKS.md#r-093--mark-collected-is-allowed-while-stripe-is-confirming-a-payment)).
  Collected stops any payment link.
- If it fails: "Couldn't load what is paid. Refresh before you take or
  give back money." instead of **To pay** (rare: the rest of the page
  loaded, the payments did not). Press **Refresh** beside it, or on the
  Customer payments card. Until then **Collected…** says the same, and
  **Tell the customer** leaves the amount out of its message and says so.

### Record a counter payment

- Before you start: anyone signed in records it (D270): an admin, a
  manager or a mechanic, a deposit included. The job is not cancelled.
  BICII records the money; it moves none. It works with Stripe off. One
  a mechanic records counts at once and is listed for an admin or
  manager to check (see "Review counter payments (admins and managers)").
  One an admin or manager records needs no check (D272).
- Steps: on the job's **Customer payments** card press **Record counter
  payment** (on a completed job also **Record payment** beside the amount
  to pay). Under **What it is for** choose a deposit that is due (or
  was refunded in Stripe), "Record the $120.00 deposit for the quote
  answered …" (its amount is fixed: the deposit's), or **Towards the
  bill** (any amount, prefilled with what is left to pay, also before the
  work is done). Choose **Paid by**: **Cash**, **Card** (the shop's own
  terminal), **PayNow** (the shop's own QR), **Bank transfer** or
  **Other**. **Paid on** is today unless the money came in on an earlier
  day (at most 29 days back, never before the check-in or, for a
  deposit, the quote's answer). Add a **Reference** (the receipt, terminal
  or PayNow reference) and a **Note** if useful. Press **Record $… cash…**
  (or "by card…", "by PayNow…"), check the question that repeats the
  amount and method, then **Record $…**.
- Warnings, which never stop you: "$10.00 by PayNow was already recorded
  on this job at 10:08 pm by Marcus Tan." (the same amount, paid the same
  way, in the last 15 minutes: check that it is not the same money); "The
  customer's quote page still asks the full $… deposit online. Record the
  deposit instead if this money is for it."; "The deposit stays 'due' on
  this card, and is asked online again if the job is reopened, unless you
  record it as the deposit."; "This is $… more than still to pay; it will
  show as paid above the bill."
- Success looks like: a toast "Recorded $… at the counter on J-…", the
  row under **At the counter** ("Deposit · PayNow", the amount, "Paid …
  · Ref … · recorded by …"), **Paid at the counter** in the totals and the
  timeline "Deposit of $… taken at the counter (PayNow)" or "$… taken at
  the counter (Cash)". A recorded deposit reads **Deposit paid** at once,
  whoever recorded it: the part is no longer held back from ordering and
  the customer's page stops asking for it. Recorded by a mechanic, the row
  also says "An admin or manager will check this payment." until one of them
  presses **Looks right** (on that row, or on Today).
- When the customer had a Stripe page open for this job, BICII closes it.
  If a payment on it went through first, the sheet stays open and says
  "An online payment for this job has just gone through; refund it in
  Stripe or record the counter money as given back."; if it could not be
  closed, "An online payment page may still be open for this job; use
  Check with Stripe."
  ([R-092](RISKS.md#r-092--open-checkout-tabs-can-still-be-paid-for-up-to-60-minutes)).
- If it fails: the database's sentence (for example, a deposit that is
  already paid, an amount other than the deposit's, a day in the future
  or before the check-in); what you entered stays to correct. Covered by
  `tests/e2e/payments.spec.ts` (a deposit by PayNow).

### Void a counter payment or record it as given back (admins and managers)

- Before you start: you are an admin or a manager (D272). BICII moves no money: a give-back
  happens at the counter first, and is recorded on the day the money goes
  back.
- Steps: on the counter row press one of:
  - **Void (recorded in error)…**: it never came in (a typo, the wrong
    job). It no longer counts, and Reports leave it out of the day it was
    taken, as if it never came in. Record it again, with its original
    date, if it was only wrong.
  - **Given back…**: the shop handed the money back. It no longer counts
    on the job; Reports keep it on the day it was taken and show it
    given back today. To give back only part (for example $400 taken, a
    $380 bill), record the $400 as **Given back…**, then record the $380
    kept as a new counter payment dated today, not back-dated, or that
    day counts twice.
  Answer "Why was it recorded in error?" (tap **Recorded twice**, **Wrong
  amount** or **Wrong job**, or type) or "Why was it given back?", then
  **Void payment** or **Record as given back** (or **Keep payment** to
  leave it).
- Success looks like: a toast "$… voided: recorded in error" or "$…
  recorded as given back"; the row struck through with "Recorded in error:
  …" or "Given back: …", who and when; the timeline "Counter payment of $…
  voided (given back)". A voided deposit is due again.
- If it fails: "Give a reason."; a payment already voided the other way
  is refused. A counter problem also stands in Exceptions
  ([R-090](RISKS.md#r-090--a-counter-payment-rests-on-an-admins-word)).
  Mechanics who recorded a payment by mistake ask an admin or a manager
  to void it. Covered by `tests/e2e/payments.spec.ts` (Given back).

### Review counter payments (admins and managers)

- Before you start: you are an admin or a manager (D270, D272). Nothing waits for you: the
  payments already count on their jobs.
- Steps: on **Today**, **Counter payments to review (N)** lists each
  counter payment recorded by a mechanic, oldest first: the
  amount, "Deposit" or "Towards the bill", how it was paid, the job, the
  day it was paid, the reference and who recorded it. Check it against
  the till, the terminal or the PayNow record, then press **Looks right**.
  The same **Looks right** sits on the payment's row in the job's
  **Customer payments** card, so an admin or manager on the job reviews it there.
  One that is wrong: open its job and void it there (see "Void a counter
  payment or record it as given back (admins and managers)").
- Success looks like: the row leaves the list; on the job the note "An
  admin or manager will check this payment." goes. A voided payment leaves the list
  too. The list is not shown when nothing waits, or on an earlier day.
- If it fails: "Not saved" with the database's sentence; press **Looks
  right** again (it is safe to repeat). Covered by
  `tests/db/staff-counter-payments.test.ts`.

### Review shop suggestions (admins and managers)

- Before you start: you are an admin or a manager (D127). Visitors signed
  in on bicii.sg suggest a new shop, or a correction to a listing, from the
  shop directory (bicii.sg/shops). Nothing they send is published: the
  directory changes only when someone edits the website's content.
- Steps: **More** → **Shop suggestions** lists them newest first, on **To
  review** by default (**Done**, **Dismissed** and **All** show the
  others). Each shows **New shop** or **Correction**, when it was sent, the
  shop's name, a link to the listing on bicii.sg for a correction (or a new
  shop given a slug), the visitor's details, and who sent it: their
  customer record when they have one, otherwise "a login with no customer
  record", and their email. Check what they say (visit the shop, its
  website or social pages), change the directory if it is right, then
  press **Done**; press **Dismiss** for one you won't act on (spam, a
  duplicate, not a bike shop). Either can be swapped for the other later.
- Success looks like: the suggestion leaves **To review** and shows on
  **Done** or **Dismissed** with the day and who marked it.
- If it fails: "Not saved" with the reason; press the button again (it is
  safe to repeat). A mechanic does not see **Shop suggestions** in More,
  and opening the page shows the 403 page. The text is the visitor's own:
  don't copy their contact details into the directory, and dismiss
  anything abusive (R-138). A visitor can send at most 10 in 24 hours.
  Covered by `tests/db/shop-suggestions.test.ts`.

### Invite a colleague

- Before you start: you need Manage staff (an admin has it; anyone else
  only as extra access). An admin invites an Admin, a Manager or a
  Mechanic; anyone else invites Mechanics only (D93).
- Steps: Settings → **Staff** → **Invite staff**. Enter **Name** and
  **Email**. An admin picks the **Role** (Admin, Manager or Mechanic;
  Mechanic is chosen first, and each role's one line is listed under the
  picker). Anyone else sees "They join as a Mechanic." instead of a picker.
  Press **Invite**.
- Success looks like: "<email> can now sign in." and "They join as a
  Mechanic." (or the role picked). The colleague opens the Admin, enters
  that email and types the 6-digit code emailed to them; there is no
  password to hand over. **Set extra access** (or **Open their page** for
  an admin) opens their page.
- If it fails: "An account with that email already exists."; "Only an
  admin can invite a manager." (or an admin) when you are not an admin.
  Covered by `tests/e2e/staff.spec.ts` and `tests/e2e/roles.spec.ts`.

### Change someone's role

- Before you start: admins only, and never your own role (D93). The shop
  always keeps at least one active admin.
- Steps: Settings → **Staff** → open the person. In the **Role** card pick
  **Admin**, **Manager** or **Mechanic** and press **Change role…**. The
  sheet "Change <name> to <Role>?" says what changes: what the new role
  has (for example "Managers have every permission except Manage staff,
  and can record refunds and void counter payments."), any extra access
  the new role already includes ("Their extra access to … is included in
  the new role and will be removed.") and anything they lose. Optionally
  answer **Why?** (up to 500 characters), then press **Change role**.
- Success looks like: "<name> is now a <Role>"; the badge beside their name
  shows the new role, the **Extra access** card offers only what the new
  role does not include, and **History** reads "Role changed from <From>
  to <To>" with your name and the reason, plus "Extra access: … removed"
  for each exception the role now includes. Changing the role back later
  does not restore removed extra access (D92).
- If it fails: on your own row the picker is off with "You can't change
  your own role."; "The shop must keep at least one active admin." when the
  change would leave no active admin; "Someone changed their role in the
  meantime. Reload and try again." when another admin changed it after you
  opened the page (nothing changes; reload to see their current role and
  what a change would do); anyone who is not an admin sees the
  role read-only with "Only an admin changes roles." Covered by
  `tests/e2e/roles.spec.ts`.

### Give someone extra access

- Before you start: you need Manage staff. An admin changes anyone's extra
  access but their own; anyone else changes mechanics' only, only
  permissions they hold themselves, never Manage staff and never their own
  (D11, D93).
- Steps: Settings → **Staff** → open the person → **Extra access**. The
  card first says what the role includes ("Included in the Manager role:
  …"); those are never offered as switches. Turn a switch on or off: it
  applies at once.
- Success looks like: "<Permission> granted" or "<Permission> removed";
  History reads "Extra access: <Permission> granted" (or removed) with your
  name; their profile marks it **Extra access**. An admin's card reads
  "Admins have every permission; there is nothing extra to grant."; a
  manager's offers only **Manage staff**; a mechanic's all seven.
- If it fails: a switch you may not change is off with the reason under it
  (for example "Only an admin changes an admin's or a manager's access.").
  Covered by `tests/e2e/staff.spec.ts` and `tests/e2e/roles.spec.ts`.

## Roles and limits

Everyone has one of three roles (D90, [ADR-021](decisions/ADR-021-staff-roles.md)),
shown as a badge on Settings → Your profile and on Settings → Staff:

| Role | What it lets you do |
|---|---|
| Admin | Everything: every permission below, **Record refund** on a sale, ordering an indent part before its deposit is paid (D152), cancelling an indent item that was never fitted on a collected or cancelled job (D149), the two voids of a counter payment on a job (D161), **Looks right** on the counter payments mechanics recorded (D270), and the admin-only settings: shop hours, closures, booking capacity, who gets booking emails (D163), appointment types, the Cult Commons rate, staff and roles (inviting or changing admins and managers, changing anyone's role) (D91, D93), Settings → **Labels and printers** (the QR address, printers, label templates), Settings → **Customer payments** (Stripe and the deposit on indent quotes, D157), **More → Shopify** (settings, the queue, events, linking variants and customers, D86), and **More → Payouts** with its **Service pay** caps (what Bobby, Cult Commons and the services reserve are paid; D276, admins only, confirmed by the owner with D277 and D278) |
| Manager | Every permission below except Manage staff, **Record refund** on a sale (D91, D94), ordering an indent part before its deposit is paid, with a reason (D152), and cancelling an indent item that was never fitted on a collected or cancelled job, with a reason (D149). Not the admin-only settings, Labels and printers, Shopify, Settings → Customer payments, or **More → Payouts** and its Service pay (D276; a manager such as Bobby sees only his own service pay on **My pay**, D277). A manager still sees consignor balances on Consignment. Since D272 a manager also reviews and voids counter payments, like an admin |
| Mechanic | The workshop: what everyone can do (next paragraph). Anything more only as extra access |

Everyone signed in can use customers, bikes, photos, jobs and their lines,
parts from stock, appointments and check-in, in-store sales, counter
payments on a job, deposits included (D270), Scan, search,
printing labels (and confirming or failing print jobs), and read the
schedule, appointment types, services and locations. Selling prices and
sale totals are visible to all; costs are not.

**Extra access (exceptions).** An admin can give one person a single
permission on top of their role (D92): for example a mechanic who orders
parts gets Manage purchasing alone, or a manager who invites colleagues gets
Manage staff. A mechanic can have any of them; a manager only Manage staff
(their role already includes the rest); an admin none. Your profile marks
each one **Extra access**. Extra access never includes **Record refund**,
ordering an indent part before its deposit is paid (D152) or cancelling
an indent item on a collected or cancelled job (D149), which are for
admins and managers only, or voiding and reviewing counter payments
(D161, D270, D272), which are for admins and managers only, or changing a
product's owner (D162), which is for admins only. Anyone signed in can send a payment
link (D156). Each permission, whether it comes
from your role or as extra access:

| Permission | What changes for you |
|---|---|
| View costs | Cost, yield and Cult Commons on jobs, lines, products, units, movements and sales (the sale sheet's preview and "Below cost" warning); Unit cost on manual lines and adjustments; the Cult Commons rate card; consignment money (balances, amounts owed, charges, payments, item history, agreement photos) read-only |
| View financial reports | The Money section on Today, and on Reports the figures, date basis, breakdown, line drill-down, stock at cost now, Customer payments (with **See each payment**) and their CSV exports (costs inside them also need View costs) |
| Adjust stock | **Adjust stock** on a product; **Count it in** while selling; **Restock…** a unit sold on a sale (a consigned one also needs Manage consignments) and **Put back in stock…** what the shop sold by quantity |
| Manage inventory | New and edited products and units, **Transfer**, publication, **Publish online** and **Sync now**, services, categories and locations; with Adjust stock also **Split off as unique item** |
| Manage staff | Settings → Staff: invite (the colleague signs in with an emailed code; no password to hand over), extra access and deactivation (it ends their sessions at once). Without the Admin role: mechanics only, only within your own permissions, never Manage staff and never your own row ([OPERATIONS.md](OPERATIONS.md#product-administration), D93) |
| Manage consignments | **Receive item**, **New consignor**, edit and archive consignors, **Show payout details**, **Edit terms**, **Add charge** and **Void…**, **Return to consignor…**, **Record payment** and **Reverse…**; with Adjust stock, **Restock…** a consigned unit; sees consignment money |
| Manage purchasing | **Purchasing**: new and edited suppliers and their product links, **New order**, lines, **Submit order**, **Cancel order…**, **Receive**, **Reorder**; sees purchase costs on purchasing screens (line, receipt and last costs, order totals and history). A mechanic given it as extra access sees those costs on purchasing screens only, not job, sale, product-page or report costs (D60); a manager sees them everywhere through View costs |

Without a permission, its buttons are absent and the figures are not sent
to your screen at all. Opening a page you may not use shows "You can't open
this"; an action you may not take says "You don't have permission to do
that." Ask an admin.

Everyone can open Consignment, its consignors and items, and the asking
prices; who is owed what, payments and agreement photos need Manage
consignments or View costs (D48). Anyone may record an in-store sale and
see its total; its cost, yield and Cult Commons need View costs, and an
admin or a manager records a refund (D48, D94).

Everyone can open Purchasing, its orders and suppliers, and see what is
ordered, received and still to come; costs on those screens need View
costs or Manage purchasing (D60).

Everyone can open Reports and see Activity and jobs by mechanic, and
export that list; sales, yield and Cult Commons figures and Customer
payments need View financial reports, and costs inside them View costs
(D30, D154).

Everyone can open **My pay**: their own service pay and the payments
recorded to them, nothing about anyone else; without service pay it says
"You don't have service pay set up" (D277).

Everyone can open Exceptions and Stock reconciliation and export them;
unsettled consignments are listed only with Manage consignments or View
costs, Shopify failures only for admins (D108),
and only an admin changes the unsettled-consignment threshold (D107).

There is no reschedule: cancel, then **Book a new time**. Customers get no
messages by themselves except about bookings they made online and
Adventures; a quote or a payment link goes out when you send it. The only
data exports
are the report CSVs. Help: ask the owner or an admin.
