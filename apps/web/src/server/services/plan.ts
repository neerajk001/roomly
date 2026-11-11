import type { Prisma } from "@roomdesigner/db";
import { getServerEnv } from "@roomdesigner/config/env";
import { resolvePlanState, planAllows, type PlanFeature } from "@roomdesigner/shared";
import { AppError } from "../app-error";
import type { ServiceContext } from "./context";

/**
 * Subscription state is independent of Home/Studio mode and fails closed on expiry.
 */
export async function getPlanState(
  db: Pick<Prisma, "subscription" | "workspace">,
  workspaceId: string,
  now = new Date(),
) {
  const workspace = await db.workspace.findFirst({
    where: { id: workspaceId },
    select: { billingReviewRequired: true },
  });
  const subscription = await db.subscription.findUnique({
    where: { workspaceId },
    select: { plan: true, status: true, currentPeriodEnd: true, pastDueSince: true },
  });
  return {
    ...resolvePlanState(workspace?.billingReviewRequired ? null : subscription, now),
    reviewRequired: workspace?.billingReviewRequired ?? false,
  };
}

export async function requirePlan(
  db: Pick<Prisma, "subscription" | "workspace">,
  ctx: ServiceContext,
  feature: PlanFeature,
): Promise<void> {
  if (!getServerEnv().BILLING_ENFORCEMENT) return;
  const state = await getPlanState(db, ctx.workspaceId);
  if (state.reviewRequired)
    throw new AppError(
      "BILLING_REVIEW",
      "A payment adjustment is under review. Contact support before generating more designs.",
      402,
    );
  if (!planAllows(state.plan, feature))
    throw new AppError(
      "PLAN_REQUIRED",
      feature === "pro-tools"
        ? "Upgrade to Pro to use this feature."
        : "Upgrade your plan to use this feature.",
      402,
    );
}

export async function requireBillingClear(
  db: Pick<Prisma, "workspace">,
  ctx: ServiceContext,
): Promise<void> {
  if (!getServerEnv().BILLING_ENFORCEMENT) return;
  const workspace = await db.workspace.findFirst({
    where: { id: ctx.workspaceId },
    select: { billingReviewRequired: true },
  });
  if (workspace?.billingReviewRequired)
    throw new AppError(
      "BILLING_REVIEW",
      "A payment adjustment is under review. Contact support before generating more designs.",
      402,
    );
}
