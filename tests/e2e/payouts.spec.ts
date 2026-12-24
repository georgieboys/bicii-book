import { expect, test } from "@playwright/test";

import { shopToday } from "../../src/lib/dates";

import { isPhone, section, signIn, tagFor, toast } from "./helpers";
import { expectNoSideScroll } from "./purchasing-helpers";

/**
 * Payouts and My pay (D276, D277) on a phone and an iPad: the owner sets a
 * mechanic's monthly cap and records a payment, the mechanic finds it on My
 * pay and cannot open Payouts, and the owner reverses it. The phone and the
 * iPad each take a mechanic of their own and assert only their own payment:
 * the month's figures count every spec's jobs and sales.
 */
test("a payment to a mechanic: recorded, seen on My pay, reversed", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const tag = tagFor(testInfo);
  const month = shopToday().slice(0, 7);
  const who = isPhone(page)
    ? ({ key: "mechanic1", name: "Marcus Tan" } as const)
    : ({ key: "mechanic2", name: "Nur Aisyah" } as const);

  await signIn(page, "admin", `/payouts?month=${month}`);
  await expect(page.getByRole("heading", { level: 1, name: "Payouts" })).toBeVisible();
  for (const title of ["Total to transfer", "Cult Commons", "Services reserve"]) {
    await expect(section(page, title)).toBeVisible();
  }
  const caps = section(page, "Monthly caps");
  await caps.getByLabel("Mechanic").selectOption(who.name);
  await caps.getByLabel("Monthly cap").fill("3000");
  await caps.getByRole("button", { name: "Save service pay" }).click();
  await expect(toast(page, "Service pay saved")).toBeVisible();

  const card = section(page, `${who.name} (service pay)`);
  await expect(card).toContainText("(capped at $3,000.00)");
  await expect(card).toContainText("Outstanding for");
  await card.getByRole("button", { name: "Record payment" }).click();
  const sheet = page.getByRole("dialog", { name: "Record payment" });
  await sheet.getByLabel("Amount paid").fill("12.34");
  await sheet.getByLabel("Reference").fill(`PayNow ${tag}`);
  await sheet.getByRole("button", { name: "Record payment of $12.34" }).click();
  await expect(toast(page, `Payment of $12.34 recorded for ${who.name}`)).toBeVisible();
  await expect(sheet).toHaveCount(0);
  const payment = section(page, "Payments recorded")
    .getByRole("listitem")
    .filter({ hasText: `PayNow ${tag}` });
  await expect(payment).toContainText("$12.34");
  await expectNoSideScroll(page);

  // The mechanic: their own payment, and nothing of Payouts.
  const mechanic = await browser.newContext({ ...testInfo.project.use });
  const mechanicPage = await mechanic.newPage();
  await signIn(mechanicPage, who.key, `/my-pay?month=${month}`);
  await expect(section(mechanicPage, "Your service pay")).toContainText("(cap $3,000.00)");
  const received = section(mechanicPage, "Payments to you")
    .getByRole("listitem")
    .filter({ hasText: `PayNow ${tag}` });
  await expect(received).toContainText("$12.34");
  await expectNoSideScroll(mechanicPage);
  await mechanicPage.goto("/payouts");
  await expect(mechanicPage.getByRole("heading", { name: "You can't open this" })).toBeVisible();

  // Typed by mistake: it stays in both lists, struck through, with the reason.
  await payment.getByRole("button", { name: /^Reverse…/ }).click();
  await payment.getByLabel(/^Why are you reversing/).fill(`Typed twice ${tag}`);
  await page.waitForTimeout(500);
  await payment.getByRole("button", { name: "Reverse payment" }).click();
  await expect(toast(page, "Payment reversed")).toBeVisible();
  await expect(payment).toContainText(`Reversed by Asha Admin: Typed twice ${tag}`);
  await mechanicPage.goto(`/my-pay?month=${month}`);
  await expect(received).toContainText(`Reversed: Typed twice ${tag}`);
  await mechanic.close();
});
