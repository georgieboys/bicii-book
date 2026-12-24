import type { LabelKind, PrintJob } from "./types";

/** Where each label kind's record opens in the Admin. */
export function recordPath(kind: LabelKind, entityId: string): string {
  switch (kind) {
    case "product":
      return `/products/${entityId}`;
    case "unit":
      return `/units/${entityId}`;
    case "bike":
      return `/bikes/${entityId}`;
  }
}

/** Where a purchase order lists its deliveries, each line with "Print N labels". */
export function orderReceiptsPath(orderId: string): string {
  return `/purchasing/orders/${orderId}#receipts`;
}

/**
 * "Print again" (D59): back to the record with the print sheet preset from
 * this job (a NEW job, linked by reprint_of_id, with a fresh preview).
 * `orderId`, here and below: the purchase order the printing started from,
 * which the print view leads back to.
 */
export function reprintPath(
  job: Pick<PrintJob, "kind" | "entityId" | "quantity" | "id">,
  orderId?: string | null,
): string {
  const again = `${recordPath(job.kind, job.entityId)}?print=1&qty=${job.quantity}&reprint=${job.id}`;
  return orderId ? `${again}&order=${orderId}` : again;
}

/**
 * "Print N labels" from a purchase order's receipts (R-029): the record
 * with the print sheet open at that count. The sheet caps a job at D56's
 * limit and says how many remain.
 */
export function printLabelsPath(
  kind: LabelKind,
  entityId: string,
  quantity: number,
  orderId: string,
): string {
  return `${recordPath(kind, entityId)}?print=1&qty=${quantity}&order=${orderId}`;
}

export function printViewPath(jobId: string, orderId?: string | null): string {
  return orderId ? `/print/labels/${jobId}?order=${orderId}` : `/print/labels/${jobId}`;
}

export function pdfPath(jobId: string): string {
  return `/api/labels/${jobId}/pdf`;
}

export function printHistoryPath(jobId?: string): string {
  return jobId ? `/labels/${jobId}` : "/labels";
}
