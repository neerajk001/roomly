import { z } from "zod";
import type { Prisma, TransactionClient, Subscription } from "@roomdesigner/db";
import { paymentMatchesPrice } from "@roomdesigner/estimate";
import { PLANS, TOP_UPS, resolvePlanState } from "@roomdesigner/shared";
import {
  billingOfferSchema,
  notificationSchema,
  type BillingEvent,
  type BillingOffer,
  type PaymentSnapshot,
  type SubscriptionSnapshot,
} from "@roomdesigner/billing";
import { AppError } from "../app-error";
import { billingDependencies, type BillingDeps } from "./billing-context";

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const bindingSchema = z.object({ workspaceId: z.string().min(1).max(160), requestId: z.uuid() });
const eventSchema = notificationSchema.extend({
  id: z.string().min(1).max(200),
  kind: z.enum([
    "subscription.created",
    "subscription.updated",
    "subscription.canceled",
    "payment.succeeded",
    "payment.failed",
    "topup.paid",
    "refund.completed",
    "dispute.opened",
    "ignored",
  ]),
});
type Period = { start: Date; end: Date };
function paidPeriod(payment: PaymentSnapshot, sub: SubscriptionSnapshot): Period | null {
  if (
    payment.service_periods.length !== 1 ||
    payment.is_multi_subscription ||
    payment.includes_usage ||
    payment.is_update_payment_method ||
    !["new", "renewal"].includes(payment.charge_type ?? "")
  )
    return null;
  const value = payment.service_periods[0]!;
  const start = new Date(value.starts_at),
    end = new Date(value.ends_at);
  if (
    value.subscription_id !== sub.subscription_id ||
    !/^1(?:\.0+)?$/.test(value.proration_factor) ||
    end <= start ||
    end.getTime() - start.getTime() > 32 * 86400000
  )
    return null;
  return { start, end };
}
function subscriptionStatus(
  sub: SubscriptionSnapshot,
): "ACTIVE" | "PAST_DUE" | "CANCELED" | "TRIALING" {
  if (sub.cancel_at_next_billing_date || ["cancelled", "expired"].includes(sub.status))
    return "CANCELED";
  if (["on_hold", "failed"].includes(sub.status)) return "PAST_DUE";
  return sub.status === "active" ? "ACTIVE" : "TRIALING";
}
async function mail(tx: TransactionClient, workspaceId: string, kind: string, refId: string) {
  await tx.billingEmail.createMany({ data: [{ workspaceId, kind, refId }], skipDuplicates: true });
}
function subscriptionData(
  existing: Subscription | null,
  sub: SubscriptionSnapshot,
  provider: string,
  offer: Exclude<BillingOffer, "CREDIT_24">,
  at: Date,
  period?: Period,
) {
  const newer = !existing?.providerLastEventAt || at >= existing.providerLastEventAt;
  const laterPeriod =
    period && (!existing?.currentPeriodEnd || period.end > existing.currentPeriodEnd);
  const canonical = subscriptionStatus(sub);
  const status = newer
    ? period && canonical !== "CANCELED"
      ? "ACTIVE"
      : canonical
    : existing!.status;
  return {
    provider,
    providerCustomerId: sub.customer.customer_id,
    providerSubscriptionId: sub.subscription_id,
    plan:
      period && (laterPeriod || existing?.plan === "FREE" || !existing)
        ? offer
        : (existing?.plan ?? "FREE"),
    status,
    currentPeriodStart: laterPeriod ? period.start : (existing?.currentPeriodStart ?? null),
    currentPeriodEnd: laterPeriod ? period.end : (existing?.currentPeriodEnd ?? null),
    pastDueSince:
      status === "PAST_DUE"
        ? (existing?.pastDueSince ?? at)
        : status === "ACTIVE" || status === "CANCELED"
          ? null
          : (existing?.pastDueSince ?? null),
    providerLastEventAt: newer ? at : existing!.providerLastEventAt,
  };
}

/** Signed notification is a trigger to retrieve canonical resources, never a grant by itself. */
export async function processBillingEvent(
  db: Prisma,
  rawEvent: BillingEvent,
  overrides?: BillingDeps,
) {
  const event = eventSchema.parse(rawEvent),
    deps = billingDependencies(overrides);
  const eventId = `${deps.provider.name}:${event.id}`;
  if (await db.webhookEvent.findUnique({ where: { id: eventId }, select: { id: true } }))
    return { duplicate: true };
  if (event.kind === "ignored") {
    await db.webhookEvent.createMany({
      data: [{ id: eventId, provider: deps.provider.name, type: event.type }],
      skipDuplicates: true,
    });
    return { ignored: true };
  }
  let payment: PaymentSnapshot | null = null,
    sub: SubscriptionSnapshot | null = null;
  if (event.kind.startsWith("subscription.")) {
    sub = await deps.provider.getSubscription(identifier.parse(event.data.subscription_id));
  } else {
    payment = await deps.provider.getPayment(identifier.parse(event.data.payment_id));
    if (payment.subscription_id) sub = await deps.provider.getSubscription(payment.subscription_id);
  }
  // These values only locate a candidate. The scoped server UUID/session/product checks below authorize effects.
  const meta = { ...(sub?.metadata ?? {}), ...(payment?.metadata ?? {}) };
  if (
    sub?.metadata.workspaceId &&
    payment?.metadata.workspaceId &&
    sub.metadata.workspaceId !== payment.metadata.workspaceId
  )
    throw new AppError("BILLING_BINDING", "Payment could not be matched to its workspace.", 409);
  if (
    sub?.metadata.requestId &&
    payment?.metadata.requestId &&
    sub.metadata.requestId !== payment.metadata.requestId
  )
    throw new AppError("BILLING_BINDING", "Payment did not match its subscription checkout.", 409);
  const binding = bindingSchema.safeParse(meta);
  if (!binding.success)
    throw new AppError("BILLING_BINDING", "Payment is awaiting account verification.", 409);
  const { workspaceId, requestId } = binding.data;
  const attempt = await db.billingCheckout.findFirst({
    where: { id: requestId, workspaceId, provider: deps.provider.name },
  });
  if (!attempt)
    throw new AppError("BILLING_BINDING", "Payment is awaiting account verification.", 409);
  const offer = billingOfferSchema.parse(attempt.offer);
  if (sub && offer === "CREDIT_24")
    throw new AppError("BILLING_BINDING", "Payment did not match the checkout.", 409);
  if (
    payment?.checkout_session_id &&
    payment.charge_type !== "renewal" &&
    attempt.providerSessionId &&
    payment.checkout_session_id !== attempt.providerSessionId
  )
    throw new AppError("BILLING_BINDING", "Payment did not match its checkout session.", 409);
  if (
    attempt.providerCustomerId &&
    (payment?.customer.customer_id ?? sub?.customer.customer_id) !== attempt.providerCustomerId
  )
    throw new AppError("BILLING_BINDING", "Payment did not match its billing account.", 409);
  if (payment && sub && payment.customer.customer_id !== sub.customer.customer_id)
    throw new AppError("BILLING_BINDING", "Payment did not match its subscription account.", 409);
  const at = new Date(
    payment
      ? Math.max(new Date(event.timestamp).getTime(), new Date(payment.updated_at).getTime())
      : event.timestamp,
  );
  const now = deps.now?.() ?? new Date();
  return db.$transaction(
    async (tx) => {
      const workspaces = await tx.$queryRaw<
        { billingReviewRequired: boolean }[]
      >`SELECT "billingReviewRequired" FROM "Workspace" WHERE id = ${workspaceId} FOR UPDATE`;
      if (!workspaces[0]) throw new AppError("NOT_FOUND", "Workspace no longer exists.", 404);
      const received = await tx.webhookEvent.createMany({
        data: [{ id: eventId, provider: deps.provider.name, type: event.type }],
        skipDuplicates: true,
      });
      if (received.count === 0) return { duplicate: true };
      const existing = await tx.subscription.findUnique({ where: { workspaceId } });
      const sameSub =
        existing?.providerSubscriptionId === sub?.subscription_id &&
        existing?.provider === deps.provider.name;
      const conflictingSub =
        sub && existing && !sameSub && resolvePlanState(existing, now).plan !== "FREE";
      if (sub && !payment) {
        if (offer === "CREDIT_24" || sub.product_id !== deps.products[offer] || conflictingSub)
          return { ignored: true };
        const data = subscriptionData(
          sameSub ? existing : null,
          sub,
          deps.provider.name,
          offer,
          at,
        );
        await tx.subscription.upsert({
          where: { workspaceId },
          create: { workspaceId, ...data },
          update: data,
        });
        if (data.status === "PAST_DUE")
          await mail(
            tx,
            workspaceId,
            "payment-failed",
            `failed:${sub.subscription_id}:${sub.next_billing_date}`,
          );
        return { updated: true };
      }
      if (!payment) return { ignored: true };
      const paymentKey = `${deps.provider.name}:${payment.payment_id}`;
      const recorded = await tx.billingPayment.findFirst({
        where: { workspaceId, providerPaymentId: paymentKey },
      });
      let review: string | null = null;
      const period = sub ? paidPeriod(payment, sub) : null;
      const expectedPrice =
        offer === "CREDIT_24" ? TOP_UPS.CREDIT_24.priceMinor : PLANS[offer].priceMinor;
      if (conflictingSub) review = "OVERLAPPING_SUBSCRIPTIONS";
      if (
        payment.refund_status ||
        payment.disputes.some(
          (d) => !["dispute_won", "dispute_cancelled"].includes(d.dispute_status),
        )
      )
        review = "REFUND_OR_DISPUTE";
      if (payment.status === "succeeded") {
        if (
          payment.currency !== "USD" ||
          !paymentMatchesPrice(payment.total_amount, payment.tax, expectedPrice) ||
          payment.is_multi_subscription ||
          payment.includes_usage ||
          payment.is_update_payment_method
        )
          review ??= "UNSUPPORTED_PAYMENT";
        if (sub) {
          if (
            !period ||
            sub.product_id !== deps.products[offer] ||
            sub.currency !== "USD" ||
            sub.quantity !== 1 ||
            sub.recurring_pre_tax_amount !== expectedPrice ||
            sub.tax_inclusive ||
            sub.trial_period_days !== 0 ||
            sub.payment_frequency_count !== 1 ||
            sub.payment_frequency_interval !== "Month"
          )
            review ??= "UNSUPPORTED_SUBSCRIPTION";
        } else {
          const cart = payment.product_cart;
          if (
            offer !== "CREDIT_24" ||
            cart?.length !== 1 ||
            cart[0]?.product_id !== deps.products.CREDIT_24 ||
            cart[0]?.quantity !== 1
          )
            review ??= "UNSUPPORTED_TOPUP";
        }
        if (workspaces[0].billingReviewRequired) review ??= "ACCOUNT_REVIEW";
      }
      const base = {
        workspaceId,
        provider: deps.provider.name,
        providerPaymentId: paymentKey,
        providerSubscriptionId: sub?.subscription_id ?? null,
        offer,
        amountMinor: payment.total_amount,
        currency: payment.currency,
        periodStart: period?.start ?? null,
        periodEnd: period?.end ?? null,
      };
      if (review) {
        await tx.billingPayment.upsert({
          where: { providerPaymentId: paymentKey, workspaceId },
          create: { ...base, status: "REVIEW", reviewReason: review },
          update: { status: "REVIEW", reviewReason: review },
        });
        await tx.workspace.update({
          where: { id: workspaceId },
          data: { billingReviewRequired: true },
        });
        await tx.billingCheckout.updateMany({
          where: { id: requestId, workspaceId },
          data: { status: "REVIEW" },
        });
        await mail(tx, workspaceId, "billing-review", `review:${paymentKey}`);
        return { review: true };
      }
      if (payment.status !== "succeeded") {
        if (payment.status === "failed" || payment.status === "cancelled") {
          await tx.billingCheckout.updateMany({
            where: { id: requestId, workspaceId, status: { in: ["CREATING", "PENDING"] } },
            data: { status: "FAILED" },
          });
          if (sub && offer !== "CREDIT_24" && (!existing || sameSub)) {
            const data = subscriptionData(
              existing,
              { ...sub, status: "failed" },
              deps.provider.name,
              offer,
              at,
            );
            await tx.subscription.upsert({
              where: { workspaceId },
              create: { workspaceId, ...data },
              update: data,
            });
            await mail(tx, workspaceId, "payment-failed", `failed:${paymentKey}`);
          }
        }
        return { pending: true };
      }
      if (recorded) return { duplicatePayment: true };
      const credits =
        offer === "CREDIT_24" ? TOP_UPS.CREDIT_24.credits : PLANS[offer].monthlyCredits;
      const grantRef =
        sub && period
          ? `${deps.provider.name}:${sub.subscription_id}:${period.start.toISOString()}`
          : paymentKey;
      const granted = await tx.creditLedger.createMany({
        data: [
          {
            workspaceId,
            delta: credits,
            reason: sub ? "PLAN_GRANT" : "PURCHASE",
            refId: grantRef,
            note: sub ? "Paid subscription period" : "Paid credit top-up",
          },
        ],
        skipDuplicates: true,
      });
      await tx.billingPayment.create({
        data: { ...base, status: "PAID", creditsGranted: granted.count === 1 ? credits : 0 },
      });
      await tx.billingCheckout.updateMany({
        where: { id: requestId, workspaceId },
        data: {
          status: "PAID",
          checkoutUrl: null,
          providerCustomerId: payment.customer.customer_id,
        },
      });
      if (granted.count === 1)
        await tx.workspace.update({
          where: { id: workspaceId },
          data: { billingLowCreditNotifiedAt: null },
        });
      if (sub && period && offer !== "CREDIT_24") {
        const data = subscriptionData(
          sameSub ? existing : null,
          sub,
          deps.provider.name,
          offer,
          at,
          period,
        );
        await tx.subscription.upsert({
          where: { workspaceId },
          create: { workspaceId, ...data },
          update: data,
        });
        if (!existing || existing.plan === "FREE")
          await mail(tx, workspaceId, "plan-activated", `activated:${sub.subscription_id}`);
      }
      return { granted: granted.count === 1 ? credits : 0 };
    },
    { maxWait: 15000, timeout: 20000 },
  );
}
