import { it, expect } from "vitest";
import {
  billingMargin,
  averageCostMicros,
  usdMicrosToMinor,
  miniAnalysisCostMicros,
  paymentMatchesPrice,
} from "./billing";
const base = {
  priceMinor: 1200,
  credits: 24,
  costMicrosPerCredit: 100000,
  feeBps: 600,
  feeFixedMinor: 50,
  taxBps: 2000,
};
it("matches tax-exclusive product prices in integer minor units", () => {
  expect(paymentMatchesPrice(1440, 240, 1200)).toBe(true);
  expect(paymentMatchesPrice(1200, null, 1200)).toBe(true);
  expect(paymentMatchesPrice(1200, 200, 1200)).toBe(false);
  expect(paymentMatchesPrice(100, 200, 1200)).toBe(false);
  expect(() => paymentMatchesPrice(1200.5, null, 1200)).toThrow();
});
it("accounts for mini input, cached input and output tokens without losing fractional micros", () => {
  expect(miniAnalysisCostMicros(1000, 100, 200)).toBe(1065);
  expect(miniAnalysisCostMicros(1, 0)).toBe(1);
  expect(() => miniAnalysisCostMicros(1, 0, 2)).toThrow();
});
it("budgets full credit use, tax-inclusive revenue and fees with integer rounding", () => {
  expect(billingMargin(base)).toEqual({
    revenueMinor: 1000,
    feeMinor: 122,
    aiCostMinor: 240,
    contributionMinor: 638,
    marginBps: 6380,
    meetsTarget: true,
  });
  expect(billingMargin({ ...base, priceMinor: 2900, credits: 60 })).toMatchObject({
    revenueMinor: 2416,
    feeMinor: 224,
    aiCostMinor: 600,
    contributionMinor: 1592,
    meetsTarget: true,
  });
  expect(billingMargin({ ...base, costMicrosPerCredit: 400000 }).meetsTarget).toBe(false);
});
it("handles empty usage, losses, fractional cents and overflow without floats", () => {
  expect(averageCostMicros(230331, 19)).toBe(12123);
  expect(averageCostMicros(0, 0)).toBeNull();
  expect(usdMicrosToMinor(1)).toBe(1);
  expect(billingMargin({ ...base, priceMinor: 0 }).marginBps).toBeNull();
  expect(billingMargin({ ...base, priceMinor: 1 }).contributionMinor).toBeLessThan(0);
  for (const value of [-1, 0.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])
    expect(() => usdMicrosToMinor(value)).toThrow();
  expect(() => billingMargin({ ...base, taxBps: 10001 })).toThrow();
});
