import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const setBikeArchived = vi.fn();
vi.mock("@/app/(staff)/bikes/actions", () => ({
  setBikeArchived: (...args: unknown[]) => setBikeArchived(...args),
}));
vi.mock("@/app/(staff)/consignment/actions", () => ({ setConsignorArchivedAction: vi.fn() }));
vi.mock("@/app/(staff)/inventory/actions", () => ({ archiveProduct: vi.fn() }));
vi.mock("@/app/(staff)/customers/actions", () => ({ setCustomerArchived: vi.fn() }));
vi.mock("@/app/(staff)/settings/services/actions", () => ({ setServiceArchived: vi.fn() }));
vi.mock("@/app/(staff)/purchasing/supplier-actions", () => ({ setSupplierArchived: vi.fn() }));

import { ArchiveControl } from "@/components/domain/archive-control";
import { ToastProvider } from "@/components/ui/toast";

beforeEach(() => setBikeArchived.mockReset().mockResolvedValue({ ok: true, data: null }));

it("without a connection it says the bike is not archived, and a second press archives it", async () => {
  setBikeArchived.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  render(
    <ToastProvider>
      <ArchiveControl kind="bike" id="b1" name="Trek Domane" archived={false} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
  const confirm = screen.getAllByRole("button", { name: /^Archive/ }).at(-1)!;
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  expect(await screen.findByText("Trek Domane not archived")).toBeInTheDocument();
  expect(screen.getByText(/Couldn't reach the server/)).toBeInTheDocument();
  fireEvent.click(confirm);
  expect(await screen.findByText("Trek Domane archived")).toBeInTheDocument();
  expect(setBikeArchived).toHaveBeenCalledTimes(2);
});
