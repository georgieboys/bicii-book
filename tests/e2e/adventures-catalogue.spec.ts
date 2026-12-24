import { expect, test } from "@playwright/test";

import { sql } from "./db";
import { signIn, tagFor, toast } from "./helpers";

/**
 * Writing a route (Adventures Phase A), on a phone and an iPad: what is
 * typed on one card of the draft outlives the save of another, and Publish
 * takes along what is typed and not saved yet, since a published version
 * is locked.
 */
test("the manager writes a route and publishes it", async ({ page }, testInfo) => {
  const tag = tagFor(testInfo);
  const slug = `loop-${tag.toLowerCase()}`;
  await signIn(page, "manager", "/adventures");
  await page.getByRole("button", { name: "New adventure" }).click();
  const sheet = page.getByRole("dialog", { name: "New adventure" });
  await sheet.getByLabel("Name").fill(`Loop ${tag}`);
  await sheet.getByLabel("Web address").fill(slug);
  await sheet.getByLabel("Distance (km)").fill("60");
  await sheet.getByRole("button", { name: "Create adventure" }).click();
  await expect(page.getByRole("heading", { name: `Loop ${tag}` })).toBeVisible();

  // Rules typed and not saved; then the checkpoints are saved.
  const rules = page.getByLabel("Rules");
  await rules.fill("Helmets on.");
  await page.getByRole("button", { name: "Add checkpoint" }).click();
  const checkpoint = page.getByRole("list", { name: "Checkpoints" }).getByLabel("Name");
  await checkpoint.fill("Seletar");
  await page.getByRole("button", { name: "Save checkpoints" }).click();
  await expect(toast(page, "Checkpoints saved")).toBeVisible();
  // Its card can be typed on again once the button no longer says "Saving…".
  await expect(page.getByRole("button", { name: "Save checkpoints" })).toBeEnabled();
  await expect(rules).toHaveValue("Helmets on.");

  // Both cards hold something unsaved when it is published.
  await checkpoint.fill("Seletar Aerospace Park");
  await page.getByRole("button", { name: "Publish" }).click();
  const publish = page.getByRole("dialog", { name: "Publish this draft?" });
  await publish.getByRole("button", { name: "Publish" }).click();
  await expect(toast(page, "Published")).toBeVisible();
  const live = await sql<{ rules: string; checkpoint: string }>(
    `select r.rules, c.label as checkpoint
       from public.adventures a
       join public.adventure_revisions r on r.id = a.current_revision_id
       join public.adventure_checkpoints c on c.revision_id = r.id
      where a.slug = $1`,
    [slug],
  );
  expect(live).toEqual([{ rules: "Helmets on.", checkpoint: "Seletar Aerospace Park" }]);
});
