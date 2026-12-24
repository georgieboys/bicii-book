import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { useAddedToast } from "@/components/domain/after-complete";
import { ToastProvider } from "@/components/ui/toast";

function Added({ title }: { title: string }) {
  const added = useAddedToast();
  return <button onClick={() => added(title, { followUp: null, recompleted: true })}>Add</button>;
}

it("the message after a line on a completed job is two sentences, whoever wrote the first", () => {
  for (const title of ["Labour added", "Inner tube added."]) {
    const { unmount } = render(
      <ToastProvider>
        <Added title={title} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(
      screen.getByText(`${title.replace(".", "")}. The job is completed again.`),
    ).toBeVisible();
    unmount();
  }
});
