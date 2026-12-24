import { expect, type Page } from "@playwright/test";

import { BIKE, BIKE_SHORT_ID } from "../fixtures/ids";

import { test } from "./cable";
import { signIn } from "./helpers";

/**
 * A lost connection keeps the app open (ADR-001 A7): what was tapped opens by
 * itself when the connection is back. The service worker does it, so the
 * test waits until the worker has the page.
 */
async function withWorker(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null);
}

const note = (page: Page) => page.getByRole("status").filter({ hasText: /^No connection\./ });

test("without a connection a tapped page waits, and opens when it is back", async ({
  page,
  cable,
}) => {
  await signIn(page, "mechanic1", `/bikes/${BIKE.priyaDomane}`);
  // Bikes open side by side can be told apart by their tabs.
  await expect(page).toHaveTitle(new RegExp(`^${BIKE_SHORT_ID.priyaDomane} `));
  await withWorker(page);
  // Lost if the app is loaded again.
  await page.evaluate(() => Object.assign(window, { stillHere: true }));

  // The device still believes it is online: Wi-Fi without internet.
  cable.pull();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Inventory", exact: true })
    .click();
  await expect(note(page)).toBeVisible();
  // Longer than the browser takes to show its own error page.
  await page.waitForTimeout(3000);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(note(page)).toBeVisible();

  cable.mend();
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Products" })).toBeVisible();
  await expect(note(page)).toHaveCount(0);
  expect(await page.evaluate(() => "stillHere" in window)).toBe(true);
});

test("a page opened without a connection says so and opens when it is back", async ({
  page,
  cable,
}) => {
  await signIn(page, "mechanic1");
  await withWorker(page);
  cable.pull();
  await page.goto("/customers").catch(() => {});
  await expect(page.getByRole("heading", { name: "No connection" })).toBeVisible();
  cable.mend();
  await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible();
});

test("a device that is offline says so at once, before anything is tapped", async ({
  page,
  context,
}) => {
  await signIn(page, "mechanic1");
  await context.setOffline(true);
  await expect(note(page)).toBeVisible();
  await context.setOffline(false);
  await expect(note(page)).toHaveCount(0);
});
