import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const createCategory = vi.fn();
const updateCategory = vi.fn();
vi.mock("@/app/(staff)/settings/services/actions", () => ({
  createCategory: (...args: unknown[]) => createCategory(...args),
  setCategoryArchived: vi.fn(),
  updateCategory: (...args: unknown[]) => updateCategory(...args),
}));

import { CategoriesEditor } from "@/components/domain/categories-card";
import { ToastProvider } from "@/components/ui/toast";

const TAKEN = {
  ok: false,
  error: "Check the highlighted fields.",
  fieldErrors: { name: ["A category with that name already exists."] },
};

const show = () =>
  render(
    <ToastProvider>
      <CategoriesEditor categories={[{ id: "c1", name: "Lights", archived: false }]} />
    </ToastProvider>,
  );

it("a refused new name takes the focus, and says why until it is typed over", async () => {
  createCategory.mockResolvedValue(TAKEN);
  show();
  const name = screen.getByLabelText("New category");
  fireEvent.change(name, { target: { value: "Lights" } });
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  await waitFor(() => expect(name).toHaveFocus());
  expect(name).toBeInvalid();
  expect(name).toHaveAccessibleDescription("A category with that name already exists.");
  fireEvent.change(name, { target: { value: "Lamps" } });
  expect(name).toBeValid();
});

it("Rename opens clean after a refused one was left with Cancel", async () => {
  updateCategory.mockResolvedValue(TAKEN);
  show();
  const rename = () => fireEvent.click(screen.getByRole("button", { name: "Rename Lights" }));
  const name = () => screen.getByLabelText("Rename Lights");
  rename();
  fireEvent.change(name(), { target: { value: "Brakes" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("A category with that name already exists.")).toBeVisible();
  expect(name()).toHaveValue("Brakes");
  expect(name()).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  rename();
  expect(name()).toHaveValue("Lights");
  expect(name()).toBeValid();
  expect(screen.queryByText("A category with that name already exists.")).toBeNull();
});
