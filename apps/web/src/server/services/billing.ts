import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@roomdesigner/db";
import { billingOfferSchema } from "@roomdesigner/billing";
import { getServerEnv } from "@roomdesigner/config/env";
import { resolvePlanState, planAllows, PLANS } from "@roomdesigner/shared";
import { AppError } from "../app-error";
import {
  assertBillingOwner,
  billingDependencies,
  billingError,
  type BillingContext,
  type BillingDeps,
} from "./billing-context";
import { getPlanState } from "./plan";
import type { ServiceContext } from "./context";

export async function createBillingCheckout(
  db: Prisma,
  ctx: BillingContext,
  rawOffer: unknown,
  overrides?: BillingDeps,
) {
  assertBillingOwner(ctx);
  const parsed = billingOfferSchema.safeParse(rawOffer);
  if (!parsed.success) throw new AppError("INVALID_INPUT", "Choose a billing offer.", 400);
  const deps = billingDependencies(overrides),
    now = deps.now?.() ?? new Date();
  const offer = parsed.data;
  const attempt = await db.$transaction(
    async (tx) => {
      const workspaces = await tx.$queryRaw<
        { billingReviewRequired: boolean }[]
      >`SELECT "billingReviewRequired" FROM "Workspace" WHERE id = ${ctx.workspaceId} FOR UPDATE`;
      if (!workspaces[0]) throw new AppError("NOT_FOUND", "Workspace not found.", 404);
      if (workspaces[0].billingReviewRequired)
        throw new AppError(
          "BILLING_REVIEW",
          "A payment adjustment is under review. Contact support before making another purchase.",
          409,
        );
      const subscription = await tx.subscription.findUnique({
        where: { workspaceId: ctx.workspaceId },
      });
      const state = resolvePlanState(subscription, now);
      if (offer === "CREDIT_24") {
        if (!planAllows(state.plan, "top-up"))
          throw new AppError(
            "PLAN_REQUIRED",
            "Top-ups are available with an active paid plan.",
            402,
          );
      } else if (
        state.plan !== "FREE" ||
        (subscription?.providerSubscriptionId && subscription.status !== "CANCELED")
      )
        throw new AppError(
          "ALREADY_SUBSCRIBED",
          "Manage your existing plan instead of starting a second subscription.",
          409,
        );
      const pending = await tx.billingCheckout.findFirst({
        where: {
          workspaceId: ctx.workspaceId,
          status: { in: ["CREATING", "PENDING"] },
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: "desc" },
      });
      if (pending) {
        if (
          pending.offer === offer &&
          pending.provider === deps.provider.name &&
          pending.checkoutUrl
        )
          return pending;
        throw new AppError(
          "BILLING_PENDING",
          "A checkout is already being prepared. Return to Billing in a moment.",
          409,
        );
      }
      return tx.billingCheckout.create({
        data: {
          id: randomUUID(),
          workspaceId: ctx.workspaceId,
          provider: deps.provider.name,
          offer,
          expiresAt: new Date(now.getTime() + 23 * 3600000),
          providerCustomerId: subscription?.providerCustomerId ?? null,
        },
      });
    },
    { timeout: 15000, maxWait: 10000 },
  );
  if (attempt.checkoutUrl) return { url: attempt.checkoutUrl, requestId: attempt.id };
  try {
    const page = new URL("/settings/billing", deps.appUrl);
    page.searchParams.set("checkout", attempt.id);
    const result = await deps.provider.createCheckout({
      workspaceId: ctx.workspaceId,
      requestId: attempt.id,
      offer,
      successUrl: page.toString(),
      cancelUrl: new URL("/settings/billing?canceled=1", deps.appUrl).toString(),
      customerEmail: ctx.email,
      ...(attempt.providerCustomerId ? { customerId: attempt.providerCustomerId } : {}),
    });
    await db.billingCheckout.updateMany({
      where: { id: attempt.id, workspaceId: ctx.workspaceId, status: "CREATING" },
      data: { status: "PENDING", providerSessionId: result.sessionId, checkoutUrl: result.url },
    });
    return { url: result.url, requestId: attempt.id };
  } catch (error) {
    await db.billingCheckout.updateMany({
      where: { id: attempt.id, workspaceId: ctx.workspaceId, status: "CREATING" },
      data: { status: "FAILED" },
    });
    throw billingError(error);
  }
}
export async function createBillingPortal(
  db: Prisma,
  ctx: BillingContext,
  overrides?: BillingDeps,
) {
  assertBillingOwner(ctx);
  const deps = billingDependencies(overrides);
  const subscription = await db.subscription.findUnique({
    where: { workspaceId: ctx.workspaceId },
  });
  if (!subscription || subscription.provider !== deps.provider.name)
    throw new AppError("NOT_FOUND", "There is no billing account for this workspace yet.", 404);
  try {
    return await deps.provider.createPortalSession({
      customerId: subscription.providerCustomerId,
      returnUrl: new URL("/settings/billing", deps.appUrl).toString(),
    });
  } catch (error) {
    throw billingError(error);
  }
}
export async function getBillingSummary(db: Prisma, ctx: ServiceContext) {
  const [plan, balance, ledger, payments, workspace, subscription] = await Promise.all([
    getPlanState(db, ctx.workspaceId),
    db.creditLedger.aggregate({ where: { workspaceId: ctx.workspaceId }, _sum: { delta: true } }),
    db.creditLedger.findMany({
      where: { workspaceId: ctx.workspaceId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 30,
      select: { id: true, delta: true, reason: true, createdAt: true },
    }),
    db.billingPayment.findMany({
      where: { workspaceId: ctx.workspaceId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        offer: true,
        amountMinor: true,
        currency: true,
        status: true,
        creditsGranted: true,
        createdAt: true,
      },
    }),
    db.workspace.findFirst({
      where: { id: ctx.workspaceId },
      select: { billingReviewRequired: true },
    }),
    db.subscription.findUnique({
      where: { workspaceId: ctx.workspaceId },
      select: { status: true, providerCustomerId: true, providerSubscriptionId: true },
    }),
  ]);
  return {
    ...plan,
    label: PLANS[plan.plan].label,
    balance: balance._sum.delta ?? 0,
    ledger,
    payments,
    reviewRequired: workspace?.billingReviewRequired ?? false,
    paymentFailed: subscription?.status === "PAST_DUE",
    hasBillingAccount: Boolean(subscription?.providerCustomerId),
    canSubscribe:
      plan.plan === "FREE" &&
      (!subscription?.providerSubscriptionId || subscription.status === "CANCELED") &&
      !workspace?.billingReviewRequired,
    configured: getServerEnv().BILLING_PROVIDER === "dodo",
  };
}
export async function getBillingCheckoutStatus(db: Prisma, ctx: ServiceContext, rawId: unknown) {
  const id = z.uuid().safeParse(rawId);
  if (!id.success) throw new AppError("INVALID_INPUT", "Invalid checkout.", 400);
  const checkout = await db.billingCheckout.findFirst({
    where: { id: id.data, workspaceId: ctx.workspaceId },
    select: { id: true, status: true, expiresAt: true },
  });
  if (!checkout) throw new AppError("NOT_FOUND", "Checkout not found.", 404);
  return { id: checkout.id, status: checkout.status, expired: checkout.expiresAt <= new Date() };
}
