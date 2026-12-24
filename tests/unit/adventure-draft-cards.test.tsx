/**
 * The cards of a route's draft (draft-editor.tsx) and Publish: saving one
 * card keeps what is typed on another, and Publish saves what is typed
 * first, since the published version is locked.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { startTransition } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const saveDraft = vi.fn();
const saveCheckpoints = vi.fn();
vi.mock("@/app/(staff)/adventures/actions", () => ({
  archiveAdventureAction: vi.fn(),
  createAdventureAction: vi.fn(),
  publishAdventureAction: vi.fn(),
  removeAdventureOfferAction: vi.fn(),
  setAdventureOfferAction: vi.fn(),
  startAdventureDraftAction: vi.fn(),
  unarchiveAdventureAction: vi.fn(),
  saveAdventureDraftAction: (_: unknown, form: FormData) => saveDraft(Object.fromEntries(form)),
  setAdventureCheckpointsAction: (input: unknown) => saveCheckpoints(input),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { PublishButton } from "@/components/domain/adventures/catalogue-sheets";
import { CheckpointsEditor, DraftForm } from "@/components/domain/adventures/draft-editor";
import { ToastProvider } from "@/components/ui/toast";
import type { AdventureRevision } from "@/lib/domain/adventures";

const DRAFT: AdventureRevision = {
  id: "a1000000-0000-4000-8000-000000000001",
  revisionNumber: 2,
  version: 4,
  sealedAt: null,
  changeSummary: null,
  name: "BICII 125",
  summary: "",
  description: "",
  note: "",
  region: "",
  terrain: "",
  whenToStart: "",
  startFinish: "",
  distanceKm: "125",
  nominalDays: 1,
  timeZone: "Asia/Singapore",
  minElapsedMinutes: null,
  maxElapsedMinutes: 780,
  checkpointOrder: "sequence",
  routeUrl: null,
  rules: "",
  equipment: "",
  riderInstructions: "",
  emergencyProcedure: "",
  staffNotes: "",
  isPlanned: false,
  checkpoints: [
    {
      position: 1,
      label: "Seletar",
      instructions: "",
      latitude: null,
      longitude: null,
      reviewRadiusM: null,
      mandatory: true,
      photoRequired: true,
    },
  ],
  offers: [],
};

/** The route's page, as it stands and as Next refreshes it. */
const page = (draft: AdventureRevision) => (
  <ToastProvider>
    <PublishButton revisionId={draft.id} version={draft.version} firstPublish={false} />
    <DraftForm draft={draft} />
    <CheckpointsEditor
      key={JSON.stringify(draft.checkpoints)}
      revisionId={draft.id}
      version={draft.version}
      checkpoints={draft.checkpoints}
    />
  </ToastProvider>
);

const press = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole("button", { name })));
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const rules = () => screen.getByLabelText("Rules");
const distance = () => screen.getByLabelText(/^Distance/);
const checkpoint = (n: number) =>
  within(
    within(screen.getByRole("list", { name: "Checkpoints" })).getAllByRole("listitem")[n - 1]!,
  ).getByLabelText(/^Name/);
const publishing = () => screen.queryByRole("dialog", { name: "Publish this draft?" });

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** An answer that takes a moment, and the page that Next reads again after it. */
const slowly = (data: unknown) => async () => {
  await wait(40);
  startTransition(async () => {
    await wait(120);
  });
  return { ok: true, data };
};

beforeEach(() => {
  saveDraft.mockReset().mockResolvedValue({ ok: true, data: { version: 5 } });
  saveCheckpoints.mockReset().mockResolvedValue({ ok: true, data: null });
});

describe("a draft's cards", () => {
  it("keep what is typed on one when another is saved", async () => {
    const { rerender } = render(page(DRAFT));
    type(rules(), "Helmets on.");
    type(checkpoint(1), "Seletar Aerospace Park");
    await press("Save checkpoints");
    rerender(
      page({
        ...DRAFT,
        version: 5,
        checkpoints: [{ ...DRAFT.checkpoints[0]!, label: "Seletar Aerospace Park" }],
      }),
    );
    expect(rules()).toHaveValue("Helmets on.");
    await press("Save draft");
    expect(saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ rules: "Helmets on.", expectedVersion: "5" }),
    );
  });

  it("cannot be typed on while they are saved, since the page is then read again", async () => {
    saveDraft.mockImplementation(slowly({ version: 5 }));
    saveCheckpoints.mockImplementation(slowly(null));
    render(page(DRAFT));
    await press("Save checkpoints");
    expect(checkpoint(1).closest("[inert]")).not.toBeNull();
    expect(rules().closest("[inert]")).toBeNull();
    await act(() => wait(300));
    expect(checkpoint(1).closest("[inert]")).toBeNull();
    await press("Save draft");
    await act(() => wait(60)); // answered, the page not read again yet
    expect(rules().closest("[inert]")).not.toBeNull();
    await act(() => wait(300));
    expect(rules().closest("[inert]")).toBeNull();
  });

  it("show what was saved on their own save", () => {
    const { rerender } = render(page(DRAFT));
    type(rules(), "Helmets on");
    rerender(page({ ...DRAFT, version: 5, rules: "Helmets on, always." }));
    expect(rules()).toHaveValue("Helmets on, always.");
  });
});

describe("Publish", () => {
  it("asks at once when everything is saved", async () => {
    render(page(DRAFT));
    await press("Publish");
    expect(publishing()).toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(saveCheckpoints).not.toHaveBeenCalled();
  });

  it("saves what is typed first, one card after the other, each on the version before it", async () => {
    render(page(DRAFT));
    type(rules(), "Helmets on.");
    await press("Add checkpoint");
    type(checkpoint(2), "Changi Village");
    await press("Publish");
    expect(saveDraft).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ rules: "Helmets on.", expectedVersion: "4" }),
    );
    expect(saveCheckpoints).toHaveBeenCalledOnce();
    const sent = saveCheckpoints.mock.lastCall![0];
    expect(sent.expectedVersion).toBe(5);
    expect(JSON.parse(sent.checkpoints).map((c: { label: string }) => c.label)).toEqual([
      "Seletar",
      "Changi Village",
    ]);
    expect(publishing()).toBeInTheDocument();
  });

  it("what a form sent with line breaks counts as saved", async () => {
    render(page({ ...DRAFT, rules: "Helmets on.\r\nLights after 7 pm." }));
    await press("Publish");
    expect(publishing()).toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it("just after Save draft has answered, before the page shows it, asks and sends nothing again", async () => {
    saveDraft.mockImplementation(slowly({ version: 5 }));
    render(page(DRAFT));
    type(rules(), "Helmets on.");
    await press("Save draft");
    await act(() => wait(60));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await press("Publish");
    expect(publishing()).toBeInTheDocument();
    expect(saveDraft).toHaveBeenCalledOnce();
  });

  it("its sheet carries the version that its save made, before the page shows it", async () => {
    saveDraft.mockImplementation(slowly({ version: 5 }));
    render(page(DRAFT));
    type(rules(), "Helmets on.");
    await press("Publish");
    await act(() => wait(60));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(publishing()!.querySelector('[name="expectedVersion"]')).toHaveValue("5");
  });

  it("while one card is being saved, waits for it and saves the other onto its version", async () => {
    saveCheckpoints.mockImplementation(slowly(null));
    saveDraft.mockResolvedValue({ ok: true, data: { version: 6 } });
    render(page(DRAFT));
    type(rules(), "Helmets on.");
    type(checkpoint(1), "Changi");
    await press("Save checkpoints");
    await press("Publish");
    expect(publishing()).toBeNull();
    await act(() => wait(300));
    expect(saveCheckpoints).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expectedVersion: 4 }),
    );
    expect(saveDraft).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expectedVersion: "5" }),
    );
    expect(publishing()).toBeInTheDocument();
  });

  it("a refused save stays on its card: nothing to publish yet, and no later card is sent", async () => {
    saveDraft.mockResolvedValue({
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: { distanceKm: ["Enter the distance as a number, like 125."] },
      values: { distanceKm: "far", rules: "Helmets on." },
    });
    render(page(DRAFT));
    type(rules(), "Helmets on.");
    type(distance(), "far");
    type(checkpoint(1), "Changi");
    await press("Publish");
    expect(publishing()).toBeNull();
    expect(distance()).toHaveFocus();
    expect(rules()).toHaveValue("Helmets on.");
    expect(saveCheckpoints).not.toHaveBeenCalled();
    expect(screen.getByText("Not published yet")).toBeVisible();

    // Put right, the next press goes through.
    saveDraft.mockResolvedValue({ ok: true, data: { version: 5 } });
    type(distance(), "125");
    await press("Publish");
    expect(publishing()).toBeInTheDocument();
    expect(saveCheckpoints).toHaveBeenCalledOnce();
  });
});
