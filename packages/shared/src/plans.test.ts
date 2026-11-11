import { it, expect } from "vitest";
import { PLANS, TOP_UPS, SIGNUP_CREDITS, resolvePlanState, planAllows } from "./plans";
const now = new Date("2026-11-11T00:00:00Z");
const subscription = {
  plan: "PRO",
  status: "ACTIVE",
  currentPeriodEnd: new Date("2026-12-01"),
  pastDueSince: null,
};
it("defines the accepted offers and keeps advanced tools out of free/home", () => {
  expect(SIGNUP_CREDITS).toBe(3);
  expect([PLANS.HOME_PLUS.priceMinor, PLANS.HOME_PLUS.monthlyCredits]).toEqual([1200, 24]);
  expect([PLANS.PRO.priceMinor, PLANS.PRO.monthlyCredits, TOP_UPS.CREDIT_24.credits]).toEqual([
    2900, 60, 24,
  ]);
  expect(planAllows("FREE", "high-quality")).toBe(false);
  expect(planAllows("HOME_PLUS", "pro-tools")).toBe(false);
  expect(planAllows("PRO", "pro-tools")).toBe(true);
});
it("fails closed without a recognised paid plan and unexpired period", () => {
  for (const input of [
    null,
    { ...subscription, plan: "arbitrary" },
    { ...subscription, currentPeriodEnd: null },
    { ...subscription, currentPeriodEnd: now },
    { ...subscription, status: "expired" },
  ])
    expect(resolvePlanState(input, now).plan).toBe("FREE");
});
it("preserves paid-through cancellation and bounds failed-payment grace", () => {
  expect(resolvePlanState({ ...subscription, status: "CANCELED" }, now).plan).toBe("PRO");
  expect(
    resolvePlanState(
      { ...subscription, status: "PAST_DUE", pastDueSince: new Date("2026-11-07") },
      now,
    ).plan,
  ).toBe("PRO");
  expect(
    resolvePlanState(
      { ...subscription, status: "PAST_DUE", pastDueSince: new Date("2026-11-06") },
      now,
    ).plan,
  ).toBe("FREE");
  expect(resolvePlanState({ ...subscription, status: "PAST_DUE" }, now).plan).toBe("FREE");
});
