import { expect, test } from "@playwright/test";
import { signInWithOtp, uniqueEmail } from "./auth-helpers";
test("billing has consistent prices, safe unconfigured checkout and clear mobile return states", async ({
  page,
}) => {
  test.setTimeout(240000);
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: "Home Plus", exact: true })).toBeVisible();
  await expect(page.getByText("24 credits per paid month", { exact: true })).toBeVisible();
  await expect(page.getByText("60 credits per paid month", { exact: true })).toBeVisible();
  await expect(page.getByText("3 credits once after verification", { exact: true })).toBeVisible();
  await signInWithOtp(page, { name: "E2E Billing", email: uniqueEmail("e2e-billing") });
  await page.waitForURL("**/onboarding");
  await page.getByRole("button", { name: "Homeowner", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL("**/app");
  await page.goto("/settings/billing");
  await expect(page.getByRole("heading", { name: "Billing & credits", exact: true })).toBeVisible();
  await expect(page.getByText("Paid checkout is being set up.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose Home Plus", exact: true })).toBeDisabled();
  await expect(page.getByText("No payments yet.", { exact: false })).toBeVisible();
  await page.screenshot({ path: "test-results/billing-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/billing-mobile.png", fullPage: true });
  await page.goto("/settings/billing?checkout=invalid");
  await expect(page.getByRole("alert").filter({ hasText: "checkout reference is invalid" })).toBeVisible();
  await page.goto("/settings/billing?checkout=00000000-0000-4000-8000-000000000001");
  await expect(page.getByRole("status")).toContainText("couldn’t check");
  await expect(page.getByRole("button", { name: "Check again", exact: true })).toBeVisible();
  await page.goto("/settings/billing?canceled=1");
  await expect(page.getByRole("status")).toContainText("Checkout closed");
});
