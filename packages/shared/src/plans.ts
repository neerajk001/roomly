import { z } from "zod";
export const SIGNUP_CREDITS = 3;
export const planKeySchema = z.enum(["FREE", "HOME_PLUS", "PRO"]);
export type PlanKey = z.infer<typeof planKeySchema>;
export const PLANS = {
  FREE: {
    label: "Free",
    priceMinor: 0,
    currency: "USD",
    monthlyCredits: 0,
    watermark: true,
    proTools: false,
    highQuality: false,
    maxVariations: 3,
  },
  HOME_PLUS: {
    label: "Home Plus",
    priceMinor: 1200,
    currency: "USD",
    monthlyCredits: 24,
    watermark: false,
    proTools: false,
    highQuality: true,
    maxVariations: 4,
  },
  PRO: {
    label: "Pro",
    priceMinor: 2900,
    currency: "USD",
    monthlyCredits: 60,
    watermark: false,
    proTools: true,
    highQuality: true,
    maxVariations: 4,
  },
} as const;
export const TOP_UPS = {
  CREDIT_24: { label: "24 extra credits", priceMinor: 1200, currency: "USD", credits: 24 },
} as const;
export const topUpKeySchema = z.enum(["CREDIT_24"]);
export type TopUpKey = z.infer<typeof topUpKeySchema>;
export type PlanFeature =
  "remove-watermark" | "pro-tools" | "high-quality" | "four-variations" | "top-up";
export function planAllows(plan: PlanKey, feature: PlanFeature): boolean {
  switch (feature) {
    case "remove-watermark":
      return !PLANS[plan].watermark;
    case "pro-tools":
      return PLANS[plan].proTools;
    case "high-quality":
      return PLANS[plan].highQuality;
    case "four-variations":
      return PLANS[plan].maxVariations >= 4;
    case "top-up":
      return plan !== "FREE";
  }
}
export interface PlanState {
  plan: PlanKey;
  status: "FREE" | "ACTIVE" | "TRIALING" | "PAST_DUE" | "CANCELED";
  periodEnd: Date | null;
  graceEnd: Date | null;
}
export function resolvePlanState(
  subscription: {
    plan: string;
    status: string;
    currentPeriodEnd: Date | null;
    pastDueSince: Date | null;
  } | null,
  now = new Date(),
): PlanState {
  const free: PlanState = { plan: "FREE", status: "FREE", periodEnd: null, graceEnd: null };
  if (!subscription) return free;
  const parsed = planKeySchema.safeParse(subscription.plan);
  if (!parsed.success || parsed.data === "FREE") return free;
  const periodEnd = subscription.currentPeriodEnd;
  if (!periodEnd || !Number.isFinite(periodEnd.getTime())) return free;
  const graceEnd = subscription.pastDueSince
    ? new Date(subscription.pastDueSince.getTime() + 5 * 86400000)
    : null;
  const active =
    ["ACTIVE", "TRIALING", "CANCELED"].includes(subscription.status) && periodEnd > now;
  const grace = subscription.status === "PAST_DUE" && graceEnd !== null && graceEnd > now;
  if (!active && !grace) return free;
  const status = subscription.status;
  if (
    status !== "ACTIVE" &&
    status !== "TRIALING" &&
    status !== "CANCELED" &&
    status !== "PAST_DUE"
  )
    return free;
  return {
    plan: parsed.data,
    status,
    periodEnd,
    graceEnd: status === "PAST_DUE" ? graceEnd : null,
  };
}
