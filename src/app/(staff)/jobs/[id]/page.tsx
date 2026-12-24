import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AddPartButton } from "@/components/domain/add-part-sheet";
import { AddServiceButton } from "@/components/domain/add-service-sheet";
import { AssignmentsCard, JobLead } from "@/components/domain/assignments-card";
import { DiscountButton } from "@/components/domain/discount-sheet";
import { JobBuildPanel } from "@/components/domain/build-package-controls";
import { IndentCard } from "@/components/domain/indent-card";
import { LatestNotes } from "@/components/domain/job-latest-notes";
import { ApprovalSwitch, EditDetailsButton, NoteButtons } from "@/components/domain/job-notes";
import { PaymentsCard } from "@/components/domain/payments-card";
import { RefreshPageButton } from "@/components/domain/refresh-page-button";
import { Timeline } from "@/components/domain/job-timeline";
import { JobStatusActions } from "@/components/domain/job-status-actions";
import { LineTable } from "@/components/domain/line-table";
import { ManualLineButton } from "@/components/domain/manual-line-sheet";
import { PhotoGrid } from "@/components/domain/photo-grid";
import { QuoteAnswerRow } from "@/components/domain/quote-answer-row";
import { ShortId } from "@/components/domain/short-id";
import { TellCustomerButton } from "@/components/domain/tell-customer";
import { ToPayRow } from "@/components/domain/to-pay-row";
import { SectionError } from "@/components/domain/today/section-loader";
import { TotalsSummary } from "@/components/domain/totals-summary";
import { ScrollToHash } from "@/components/shell/scroll-to-hash";
import { TabTitle } from "@/components/shell/tab-title";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { CalendarIcon, CheckIcon } from "@/components/ui/icons";
import { StatusPill } from "@/components/ui/status-pill";
import { formatAppointmentMoment } from "@/lib/appointments/format";
import { balanceEmailEnabled } from "@/lib/integrations/email/balance";
import { quoteEmailEnabled } from "@/lib/integrations/email/quote";
import { stripeIsOn } from "@/lib/integrations/stripe/client";
import {
  canOverrideDeposit,
  canRecordCounterPayment,
  canRecordRefund,
  canVoidCounterPayment,
  hasPermission,
} from "@/lib/auth/permissions";
import { requireStaff, requireStaffWith } from "@/lib/auth/session";
import { formatDateTime, shopDaysBetween } from "@/lib/dates";
import { getJobPage } from "@/lib/domain/job-page";
import { TIMELINE_ALL_ROWS, type WorkOrderDetail } from "@/lib/domain/workshop";
import { fittedIndentLines, isUnfitted, unfittedMemo } from "@/lib/indent";
import { canSendLink, collectedNotes, paidSummary, showsPaymentsCard } from "@/lib/payments";
import { telHref } from "@/lib/people";
import { canTellCustomer, readyMessage } from "@/lib/ready-message";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";
import {
  OVERDUE_AFTER_DAYS,
  STATUS_LABELS,
  afterCompleteMode,
  isClosedStatus,
  isOpenStatus,
  isOverdue,
  statusTone,
} from "@/lib/workshop";

export const metadata: Metadata = { title: "Job" };

function age(checkedInAt: string, now: Date): string {
  const days = shopDaysBetween(checkedInAt, now);
  if (days <= 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** The stamps a job has, each its own labelled row (completed and collected never merge). */
function stampRows(job: WorkOrderDetail): { label: string; at: string; note?: string | null }[] {
  const s = job.stamps;
  const rows: { label: string; at: string | null; note?: string | null }[] = [
    { label: "Checked in", at: s.checkedInAt },
    { label: "Started", at: s.startedAt },
    { label: "Completed", at: s.completedAt },
    { label: "Ready for collection", at: s.readyForCollectionAt },
    { label: "Collected", at: s.collectedAt },
    { label: "Cancelled", at: s.cancelledAt, note: s.cancellationReason },
  ];
  return rows.filter(
    (r): r is { label: string; at: string; note?: string | null } => r.at !== null,
  );
}

/** The Cult Commons rate shared by every live line, for the totals' label; null when mixed. */
function sharedRate(job: WorkOrderDetail): string | null {
  const rates = new Set(job.lines.filter((l) => !l.voided && l.costs).map((l) => l.costs!.ccRate));
  return rates.size === 1 ? [...rates][0] : null;
}

/**
 * One job (SPEC §7, §21, §22): its number, status and the next steps
 * first; then what the customer asked for, the lines with running totals
 * (services, parts from stock and manual lines; costs, yield and Cult
 * Commons only with view_costs: the DTO has none otherwise), the indent
 * parts and quote (Phase 13), the Customer payments card once a deposit,
 * an online payment or a counter payment exists, or when a payment link
 * can be sent or a counter payment recorded (Phase 14, D154, D270,
 * D156, D161; it says so if its read fails), what was paid (online and at
 * the counter) and what is left under the total, approved indent items not on
 * the bill as a memo under the total, never in it, and what a closed job
 * holds above its bill (R-082); Complete and the
 * other moves out of the open statuses settle those items first (D149b),
 * and voiding a line a fitted indent item became puts it back among them
 * (D160),
 * photos, the people on it, notes and the timeline. A job checked in from an
 * appointment (D40) links back to it under the header. Straight after
 * intake (`?intake=photos`), until the work starts, the intake photos come
 * first: the job has to exist before a photo can be recorded against it.
 * The timeline shows its newest events; `?events=all` shows up to
 * TIMELINE_ALL_ROWS.
 */
export default async function JobPage({ params, searchParams }: PageProps<"/jobs/[id]">) {
  const [{ id }, query, supabase] = await Promise.all([params, searchParams, createClient()]);
  if (!isUuid(id)) {
    await requireStaff();
    notFound();
  }
  const allEvents = query.events === "all";
  // One read holds the whole page (ADR-031).
  const [staff, page] = await requireStaffWith(
    getJobPage(supabase, id, allEvents ? { timelineRows: TIMELINE_ALL_ROWS } : {}),
  );
  if (!page) notFound();
  const {
    job,
    photos,
    activeStaff,
    locations,
    report,
    indent,
    payments,
    unfitted,
    build,
    packages,
    linkedOrder,
    unlinkedOrders,
  } = page;
  const viewCosts = hasPermission(staff, "view_costs");
  const canOrder = hasPermission(staff, "manage_purchasing");
  // D60, D147: expected costs and suppliers on indent parts.
  const purchaseData = viewCosts || canOrder;
  // Units on live part lines: a reopen puts them back on hold (D25).
  const heldUnits = job.lines
    .filter((l) => !l.voided && l.part?.unitId)
    .map((l) => l.part!.shortId);

  const now = new Date();
  const open = isOpenStatus(job.status);
  // D264: what this staff member may make on the job as a new one-off item.
  const canConsign = hasPermission(staff, "manage_consignments");
  const oneOff = {
    canShop:
      hasPermission(staff, "manage_inventory") && hasPermission(staff, "adjust_stock") && viewCosts,
    canConsign,
    defaultConsignor: open ? page.defaultConsignor : null,
    locations: locations.locations.filter((l) => l.active).map((l) => ({ id: l.id, name: l.name })),
    defaultLocationId: locations.defaultLocationId,
  };
  const closed = isClosedStatus(job.status);
  // Over once the work starts: the address keeps `?intake` until Done.
  const intake =
    query.intake === "photos" && (job.status === "received" || job.status === "diagnosing");
  const overdue = isOverdue({ status: job.status, checkedInAt: job.stamps.checkedInAt }, now);
  const tel = telHref(job.customer.phone);
  const stripeOn = stripeIsOn();
  // D154, D161 at the counter: what was paid online and at the counter,
  // shown by the total and on Collected, with what Stripe is confirming.
  const paid = paidSummary(payments?.totals ?? null);
  const confirming = Boolean(paid?.processing);
  const canRecordCounter = canRecordCounterPayment(staff);
  const emptyBill = job.totals.lineCount === 0;
  const paymentsJob = {
    id: job.id,
    jobNumber: job.jobNumber,
    status: job.status,
    open,
    checkedInAt: job.stamps.checkedInAt,
  };
  const showPayments =
    payments !== null &&
    showsPaymentsCard({
      deposits: payments.deposits.length,
      payments: payments.payments.length,
      counterPayments: payments.counterPayments.length,
      canSendLink: canSendLink({
        stripeOn,
        jobStatus: job.status,
        currency: payments.totals.currency,
        balanceDue: payments.totals.balanceDue,
        processingOnline: payments.totals.processingOnline,
      }),
      canRecordCounter,
      jobStatus: job.status,
    });
  // R-082: approved indent items not on the bill: a memo under the total
  // (never in it); the moves out of the open statuses settle them first
  // (D149b), so the Collected confirmation no longer names them.
  const memo = unfittedMemo(unfitted, open);
  const defaultLocationName =
    locations.locations.find((l) => l.id === locations.defaultLocationId)?.name ?? null;
  const indentLines = fittedIndentLines(indent.requests);
  // D149b, D149c: what the settle checklist lists before the job leaves the
  // open statuses (approved and ordered items; for a cancel the live lines
  // too, D16) and the quote it withdraws.
  const settle = {
    items: indent.requests.filter((r) => isUnfitted(r.status)),
    lines: job.lines.filter((l) => !l.voided),
    indentLines,
    quote: indent.quote,
    quotedItems: indent.requests.filter((r) => r.status === "quoted").length,
    purchaseData,
    canOrder,
    defaultLocationName,
    deposits: payments?.deposits ?? [],
  };
  const target = { entityType: "work_order" as const, entityId: job.id };
  // D269: a completed job still takes new lines: the same shop day it is
  // completed again, a later day they go on a follow-up job.
  const afterComplete = afterCompleteMode(
    {
      status: job.status,
      completedAt: job.stamps.completedAt,
      hasLink: Boolean(payments?.link),
    },
    now,
  );
  const canAddLines = open || afterComplete !== null;
  const lockedReason = closed ? "This job is closed, so its lines can't change." : null;

  return (
    <>
      <TabTitle>{`${job.jobNumber} ${job.bike.title}`}</TabTitle>
      <ScrollToHash />
      <JobStatusActions
        workOrderId={job.id}
        jobNumber={job.jobNumber}
        customerLabel={job.customer.label}
        status={job.status}
        heldUnits={heldUnits}
        collectedNotes={collectedNotes(payments?.totals ?? null)}
        hasLink={Boolean(payments?.link)}
        emptyBill={emptyBill}
        settle={settle}
        badges={
          <>
            <h1>
              <ShortId value={job.jobNumber} large />
            </h1>
            <StatusPill status={statusTone(job.status)}>{STATUS_LABELS[job.status]}</StatusPill>
            {overdue ? (
              <Badge tone="danger" emphasis="solid">
                Overdue
              </Badge>
            ) : null}
          </>
        }
      >
        <p className="flex flex-wrap items-center gap-2 text-2xl leading-tight font-semibold">
          <Link href={`/bikes/${job.bike.id}`} className="underline-offset-4 hover:underline">
            {job.bike.title}
          </Link>
          <ShortId value={job.bike.shortId} />
        </p>
        <p className="text-dust-700">
          <Link href={`/customers/${job.customer.id}`} className="tap-area font-medium underline">
            {job.customer.label}
          </Link>
          {job.customer.phone ? (
            <>
              {" · "}
              {tel ? (
                <a href={tel} className="tap-area font-medium underline">
                  {job.customer.phone}
                </a>
              ) : (
                job.customer.phone
              )}
            </>
          ) : null}
        </p>
        <JobLead
          workOrderId={job.id}
          jobNumber={job.jobNumber}
          assignments={job.assignments}
          editable={!closed}
        />
        <p className="text-sm text-dust-500">
          Checked in {formatDateTime(job.stamps.checkedInAt)} · {age(job.stamps.checkedInAt, now)}
          {overdue ? ` · open more than ${OVERDUE_AFTER_DAYS} days` : ""}
        </p>
        {job.appointment ? (
          <p>
            <Link
              href={`/appointments/${job.appointment.id}`}
              className="inline-flex min-h-tap items-center gap-2 rounded-full border border-hairline bg-card px-4 text-sm font-medium transition-colors hover:bg-dust-100"
            >
              <CalendarIcon className="size-4 shrink-0 text-dust-500" />
              <span>
                Booked appointment · {formatAppointmentMoment(job.appointment.startsAt)} ·{" "}
                {job.appointment.typeName}
              </span>
            </Link>
          </p>
        ) : null}
      </JobStatusActions>
      {open ? <QuoteAnswerRow entries={job.timeline} panel={indent} /> : null}

      {canTellCustomer(job.status) ? (
        // The bike is ready: what the counter takes first, then telling the
        // customer in place, with what is left to pay (balance_due) and
        // where to collect it.
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-2">
          <ToPayRow
            job={paymentsJob}
            payments={payments}
            emptyBill={emptyBill}
            canRecord={canRecordCounter}
          />
          {emptyBill ? (
            <AddServiceButton
              workOrderId={job.id}
              viewCosts={viewCosts}
              currency={job.currency}
              afterComplete={afterComplete}
            />
          ) : null}
          <TellCustomerButton
            workOrderId={job.id}
            jobNumber={job.jobNumber}
            phone={job.customer.phone}
            email={job.customer.email}
            message={readyMessage({
              firstName: job.customer.firstName,
              jobNumber: job.jobNumber,
              bikeTitle: job.bike.title,
              balanceDue: confirming ? null : (payments?.totals.balanceDue ?? null),
              jobTotal: job.totals.saleTotal,
              currency: payments?.totals.currency ?? job.currency,
            })}
            note={
              emptyBill
                ? "Nothing on the bill yet."
                : !payments
                  ? "The amount to pay couldn't be loaded, so it is not in the message."
                  : confirming
                    ? "Stripe is still confirming a payment, so the amount to pay is not in the message."
                    : null
            }
          />
        </div>
      ) : null}

      {intake ? (
        <Card
          title="Intake photos"
          eyebrow="Before work starts"
          actions={
            <ButtonLink
              href={`/jobs/${job.id}`}
              replace
              variant="solid"
              size="sm"
              icon={<CheckIcon className="size-4" />}
            >
              Done
            </ButtonLink>
          }
        >
          <p className="mb-4 text-dust-700">
            Photograph the bike as it came in: each side, the drivetrain and any damage.
          </p>
          <PhotoGrid target={target} photos={photos} />
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card
            title="Requested work"
            actions={
              <EditDetailsButton
                workOrderId={job.id}
                details={{
                  requestedWork: job.requestedWork,
                  intakeNotes: job.intakeNotes,
                  internalNotes: job.internalNotes,
                  completionNotes: job.completionNotes,
                }}
              />
            }
          >
            <p className="whitespace-pre-line">{job.requestedWork}</p>
            {job.intakeNotes ? (
              <>
                <h3 className="mt-4 font-display text-xs font-bold tracking-wide uppercase">
                  Condition on arrival
                </h3>
                <p className="mt-1 whitespace-pre-line text-dust-700">{job.intakeNotes}</p>
              </>
            ) : null}
            <LatestNotes workOrderId={job.id} entries={job.timeline} now={now} />
          </Card>

          <Card
            title="Lines"
            flush
            actions={
              <>
                <AddServiceButton
                  workOrderId={job.id}
                  viewCosts={viewCosts}
                  currency={job.currency}
                  disabled={!canAddLines}
                  afterComplete={afterComplete}
                />
                <AddPartButton
                  workOrderId={job.id}
                  viewCosts={viewCosts}
                  currency={job.currency}
                  disabled={!canAddLines}
                  afterComplete={afterComplete}
                  hasActiveLocation={locations.defaultLocationId !== null}
                  hasBuild={build !== null}
                  oneOff={oneOff}
                />
                <ManualLineButton
                  workOrderId={job.id}
                  viewCosts={viewCosts}
                  currency={job.currency}
                  disabled={!canAddLines}
                  afterComplete={afterComplete}
                />
              </>
            }
          >
            {lockedReason ? (
              <p className="px-4 pb-3 text-sm text-dust-700 sm:px-5">{lockedReason}</p>
            ) : null}
            <LineTable
              lines={job.lines}
              viewCosts={viewCosts}
              canVoid={open}
              // D160: voiding a line a fitted indent item became puts the
              // item back to approved or ordered; the confirmation says so.
              indentLines={indentLines}
              labourLineId={build?.labourLineId}
            />
            <div className="mt-3">
              <TotalsSummary totals={job.totals} ccRate={sharedRate(job)} report={report} />
            </div>
            {!closed && Number(job.totals.saleTotal) > 0 ? (
              // D271: any staff member, open or completed (it reopens and
              // completes again); the database spreads it over the lines.
              <div className="flex justify-end px-4 py-3 sm:px-5">
                <DiscountButton
                  workOrderId={job.id}
                  currency={job.currency}
                  total={job.totals.saleTotal}
                />
              </div>
            ) : null}
            {memo ? (
              // R-082, D140: approved indent items reach the total only
              // when fitted; this memo is never added to it, to the yield
              // or to Cult Commons.
              <p
                aria-label="Approved, not on the bill"
                className="border-t border-hairline px-4 py-3 text-sm text-waiting-deep sm:px-5"
              >
                <a href="#indent-parts" className="tap-area underline underline-offset-4">
                  {memo}
                </a>
              </p>
            ) : null}
            {paid ? (
              // D154, D161 where the counter looks: what was paid (online
              // and at the counter) is not in the total above (money held,
              // not a sale), and Stripe money being confirmed is not taken
              // again.
              <p
                aria-label="Paid and still to pay"
                className="flex flex-wrap gap-x-2 border-t border-hairline px-4 py-3 text-sm font-semibold sm:px-5"
              >
                {paid.paid ? (
                  <>
                    <a href="#customer-payments" className="tap-area underline underline-offset-4">
                      Paid {paid.paid}
                    </a>
                    {paid.source === "both" ? (
                      <span className="font-normal">
                        ({paid.online} online, {paid.counter} at the counter)
                      </span>
                    ) : null}
                  </>
                ) : (
                  <a href="#customer-payments" className="tap-area underline underline-offset-4">
                    {paid.processing} being confirmed by Stripe
                  </a>
                )}
                {paid.paidAhead ? (
                  <span>
                    · {open ? "Paid ahead" : "Paid above the bill"} {paid.paidAhead}
                  </span>
                ) : paid.stillToPay ? (
                  <span>· Still to pay {paid.stillToPay}</span>
                ) : paid.moreThanBill ? (
                  <span>· {paid.moreThanBill} more than the bill</span>
                ) : null}
                {paid.paid && paid.processing ? (
                  <span className="text-waiting-deep">
                    · {paid.processing} being confirmed by Stripe
                  </span>
                ) : null}
              </p>
            ) : null}
          </Card>

          {/* D247-D251: a full build's labour and parts budget. Shown on
              an open job, or on any job that has a package. */}
          {open || build ? (
            <Card title="Build package" id="build-package" className="scroll-mt-20" flush>
              <JobBuildPanel
                workOrderId={job.id}
                open={open}
                build={build}
                packages={packages}
                parts={job.lines
                  .filter((l) => !l.voided && l.type === "inventory")
                  .map((l) => ({
                    id: l.id,
                    description: l.description,
                    quantity: l.quantity,
                    unitSalePrice: l.unitSalePrice,
                  }))}
                linkedOrder={linkedOrder}
                unlinkedOrders={unlinkedOrders}
              />
            </Card>
          ) : null}

          {/* U1-4: on a closed job with nothing ever proposed there is
              nothing to show or do, so no card (as the payments card). */}
          {open || indent.requests.length > 0 ? (
            <IndentCard
              id="indent-parts"
              workOrderId={job.id}
              jobNumber={job.jobNumber}
              open={open}
              jobStatus={job.status}
              panel={indent}
              customer={{
                firstName: job.customer.firstName,
                phone: job.customer.phone,
                email: job.customer.email,
              }}
              canOrder={canOrder}
              purchaseData={purchaseData}
              canCreateProduct={hasPermission(staff, "manage_inventory")}
              oneOff={oneOff}
              emailEnabled={quoteEmailEnabled()}
              deposits={payments?.deposits ?? []}
              canOverrideDeposit={canOverrideDeposit(staff)}
              canCancelClosed={canRecordRefund(staff)}
              defaultLocationName={defaultLocationName}
            />
          ) : null}

          {payments && showPayments ? (
            <PaymentsCard
              id="customer-payments"
              job={paymentsJob}
              payments={payments}
              canCheck={stripeOn}
              canOpenStripe={canRecordRefund(staff)}
              payOnline={stripeOn}
              canRecordCounter={canRecordCounter}
              canVoidCounter={canVoidCounterPayment(staff)}
              customer={{
                firstName: job.customer.firstName,
                phone: job.customer.phone,
                email: job.customer.email,
              }}
              emailEnabled={balanceEmailEnabled()}
            />
          ) : null}
          {payments ? null : (
            // The read failed: on any job, since what is paid isn't known.
            <Card
              title="Customer payments"
              id="customer-payments"
              className="scroll-mt-4"
              actions={<RefreshPageButton />}
            >
              <SectionError />
            </Card>
          )}

          {intake ? null : (
            <Card title="Photos">
              <PhotoGrid target={target} photos={photos} canAdd={!closed} />
            </Card>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <AssignmentsCard
            workOrderId={job.id}
            assignments={job.assignments}
            staff={activeStaff}
            me={staff.staffId}
            editable={!closed}
          />

          <Card title="Dates">
            {/* In an iPad's narrow second column each date stands under its name. */}
            <div className="@container">
              <dl
                aria-label="Dates"
                className="grid gap-x-4 gap-y-2 text-sm @min-[18.5rem]:grid-cols-[auto_1fr] @min-[18.5rem]:gap-y-1"
              >
                {stampRows(job).map((r) => (
                  <div key={r.label} className="@min-[18.5rem]:contents">
                    <dt className="text-dust-500">{r.label}</dt>
                    <dd>
                      <time dateTime={r.at}>{formatDateTime(r.at)}</time>
                      {r.note ? <span className="block text-dust-700">“{r.note}”</span> : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </Card>

          <Card title="Notes" eyebrow="Staff only">
            <div className="flex flex-col gap-5">
              {closed ? (
                job.approval.flagged || job.approval.note ? (
                  <div>
                    {job.approval.flagged ? <Badge tone="done">Customer approved</Badge> : null}
                    {job.approval.note ? (
                      <p className="mt-1 text-dust-700">{job.approval.note}</p>
                    ) : null}
                  </div>
                ) : null
              ) : (
                <ApprovalSwitch
                  workOrderId={job.id}
                  flagged={job.approval.flagged}
                  note={job.approval.note}
                />
              )}
              {job.internalNotes ? (
                <div>
                  <h3 className="font-display text-xs font-bold tracking-wide uppercase">
                    Internal notes
                  </h3>
                  <p className="mt-1 whitespace-pre-line text-dust-700">{job.internalNotes}</p>
                </div>
              ) : null}
              {job.completionNotes ? (
                <div>
                  <h3 className="font-display text-xs font-bold tracking-wide uppercase">
                    Completion notes
                  </h3>
                  <p className="mt-1 whitespace-pre-line text-dust-700">{job.completionNotes}</p>
                </div>
              ) : null}
              <div className="flex flex-col gap-2">
                <p className="text-sm text-dust-500">
                  Notes and diagnoses go into the timeline below.
                </p>
                <NoteButtons workOrderId={job.id} />
              </div>
            </div>
          </Card>

          <Card title="Timeline" id="timeline" className="scroll-mt-20">
            <Timeline
              entries={job.timeline}
              truncated={job.timelineTruncated}
              moreHref={allEvents ? null : `/jobs/${job.id}?events=all#timeline`}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
