/**
 * The labels of a delivery (R-029): from the received order to each product's
 * print sheet and back, without losing the order. The pages are called as the
 * async functions they are.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
const staff = { permissions: [] as string[] };
vi.mock("@/lib/auth/session", () => ({
  requireStaff: vi.fn(),
  requireStaffWith: async (reading: Promise<unknown>) => [staff, await reading],
}));
vi.mock("@/app/(staff)/purchasing/actions", () => ({}));
vi.mock("@/app/(staff)/labels/actions", () => ({}));
const getPurchaseOrder = vi.fn();
const getPurchaseOrderRef = vi.fn();
vi.mock("@/lib/domain/purchasing", () => ({
  getPurchaseOrder: (...args: unknown[]) => getPurchaseOrder(...args),
  getPurchaseOrderRef: (...args: unknown[]) => getPurchaseOrderRef(...args),
}));
const getPrintJob = vi.fn();
vi.mock("@/lib/domain/labels", () => ({
  getPrintJob: (...args: unknown[]) => getPrintJob(...args),
}));

import { ToastProvider } from "@/components/ui/toast";
import type { PurchaseReceipt } from "@/lib/domain/purchasing";

import { sampleJob } from "./printing/fixture";

const { default: PurchaseOrderPage } =
  await import("@/app/(staff)/purchasing/(browse)/orders/[id]/page");
const { default: PrintLabelsPage } = await import("@/app/(print)/print/labels/[jobId]/page");

const ORDER = "d7100000-0000-4000-8000-000000000007";
const CAGE = "9a000000-0000-4000-8000-000000000038";
const LUBE = "9a000000-0000-4000-8000-000000000039";
const RECEIPTS = `/purchasing/orders/${ORDER}#receipts`;

const line = (id: string, productId: string, name: string, quantity: number) => ({
  id,
  lineNumber: 1,
  product: { id: productId, shortId: "P-000038", name },
  quantity,
  location: "Shop floor",
});
const receipt = (hoursAgo: number, lines: PurchaseReceipt["lines"]): PurchaseReceipt => ({
  id: `r-${hoursAgo}`,
  receivedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
  receivedBy: "Kavya Menon",
  reference: null,
  notes: null,
  lines,
});

async function orderPage(status: "received" | "partially_received", receipts: PurchaseReceipt[]) {
  getPurchaseOrder.mockResolvedValue({
    id: ORDER,
    poNumber: "PO-000007",
    status,
    supplier: { id: "s1", name: "Tropic Tyre & Tube Co", archived: false },
    currency: "SGD",
    expectedAt: null,
    supplierReference: null,
    notes: null,
    createdAt: "2026-12-20T02:00:00Z",
    createdBy: null,
    submittedAt: null,
    receivedAt: status === "received" ? receipts[0].receivedAt : null,
    lines: [],
    receipts,
    progress: { ordered: 7, received: 7, outstanding: 0, cancelled: 0 },
    overdue: false,
  });
  const page = await PurchaseOrderPage({ params: Promise.resolve({ id: ORDER }) } as never);
  render(<ToastProvider>{page}</ToastProvider>);
}

const links = (root: HTMLElement) =>
  within(root)
    .queryAllByRole("link", { name: /^Print/ })
    .map((a) => [a.textContent, a.getAttribute("href")]);

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  window.location.hash = "";
});

describe("A received order", () => {
  const today = receipt(2, [line("a", CAGE, "Bottle cage", 4), line("b", LUBE, "Chain lube", 1)]);
  const lastWeek = receipt(150, [line("c", LUBE, "Chain lube", 12)]);

  it("has the labels of the last day's deliveries at the top, each leading back to it", async () => {
    await orderPage("received", [today, lastWeek]);
    const note = screen.getByText(/^Fully received/).parentElement!;
    expect(links(note)).toEqual([
      ["Print 4 labels: Bottle cage", `/products/${CAGE}?print=1&qty=4&order=${ORDER}`],
      ["Print 1 label: Chain lube", `/products/${LUBE}?print=1&qty=1&order=${ORDER}`],
    ]);
    // The receipts keep every line's.
    expect(links(screen.getByRole("list", { name: "Receipts" }))).toHaveLength(3);
  });

  it("has them among the receipts only after a day, or while more is to come", async () => {
    await orderPage("received", [lastWeek]);
    expect(links(screen.getByText(/^Fully received/).parentElement!)).toEqual([]);
    expect(links(screen.getByRole("list", { name: "Receipts" }))).toHaveLength(1);
  });

  it("opens on its receipts when the address names them", async () => {
    window.location.hash = "#receipts";
    await orderPage("partially_received", [today]);
    const scrolled = vi.mocked(Element.prototype.scrollIntoView).mock.contexts;
    expect(scrolled).toEqual([
      screen.getByRole("heading", { name: "Receipts" }).closest("section"),
    ]);
  });
});

describe("The print view of a delivery's label", () => {
  async function printPage(order: unknown, status: "queued" | "printed" = "queued") {
    const job = sampleJob({ status });
    getPrintJob.mockResolvedValue(job);
    const page = await PrintLabelsPage({
      params: Promise.resolve({ jobId: job.id }),
      searchParams: Promise.resolve({ order }),
    } as never);
    render(<ToastProvider>{page}</ToastProvider>);
    return screen.getAllByRole("link", { name: /^Back to/ });
  }

  it("leads back to the order's receipts, before and after printing", async () => {
    getPurchaseOrderRef.mockResolvedValue({ id: ORDER, poNumber: "PO-000007" });
    for (const status of ["queued", "printed"] as const) {
      const back = await printPage(ORDER, status);
      expect(back).toHaveLength(status === "queued" ? 1 : 2);
      for (const link of back) {
        expect(link).toHaveAccessibleName("Back to PO-000007");
        expect(link).toHaveAttribute("href", RECEIPTS);
      }
      cleanup();
    }
  });

  it("leads back to the record without an order, and for anything but an order's id", async () => {
    getPurchaseOrderRef.mockResolvedValue(null);
    for (const order of [undefined, "/customers", "PO-000007", [ORDER], CAGE]) {
      const [link] = await printPage(order);
      expect(link).toHaveAccessibleName("Back to P-000011");
      expect(link.getAttribute("href")).toMatch(/^\/products\//);
      cleanup();
    }
    // Only the well-formed id was looked up.
    expect(getPurchaseOrderRef.mock.calls.map(([, id]) => id)).toEqual([CAGE]);
  });
});
