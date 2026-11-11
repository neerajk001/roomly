import type { Prisma } from "@roomdesigner/db";
import type { ServiceContext } from "./context";
import { AppError } from "../app-error";
export async function requireCanceledBillingBeforeDeletion(db: Prisma, ctx: ServiceContext) {
  const subscription = await db.subscription.findUnique({
    where: { workspaceId: ctx.workspaceId },
    select: { providerSubscriptionId: true, status: true },
  });
  if (subscription?.providerSubscriptionId && subscription.status !== "CANCELED")
    throw new AppError(
      "CANCEL_BILLING_FIRST",
      "Cancel your subscription in Billing before deleting the account so renewals stop.",
      409,
    );
}
