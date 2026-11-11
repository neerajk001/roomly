import { afterAll, expect, it } from "vitest";
import { prisma } from "@roomdesigner/db";
import {
  createFakeBillingProvider,
  type PaymentSnapshot,
  type SubscriptionSnapshot,
  type BillingEvent,
} from "@roomdesigner/billing";
import { createBillingCheckout, getBillingCheckoutStatus } from "./billing";
import { processBillingEvent } from "./billing-events";
import { requireCanceledBillingBeforeDeletion } from "./billing-account";
import { queueLowCreditEmail } from "./billing-notifications";
import type { BillingContext, BillingDeps } from "./billing-context";

const workspaces: string[] = [],
  users: string[] = [],
  eventIds: string[] = [];
const products = { HOME_PLUS: "prod_home", PRO: "prod_pro", CREDIT_24: "prod_topup" };
const now = new Date("2026-11-11T12:00:00Z");
afterAll(async () => {
  for (const id of workspaces) await prisma.workspace.deleteMany({ where: { id } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.webhookEvent.deleteMany({ where: { id: { in: eventIds } } });
  await prisma.$disconnect();
});
async function fixture() {
  const user = await prisma.user.create({
    data: {
      id: crypto.randomUUID(),
      name: "Billing test",
      email: `billing-${crypto.randomUUID()}@example.test`,
      emailVerified: true,
    },
  });
  users.push(user.id);
  const ws = await prisma.workspace.create({ data: { name: "Billing test", ownerId: user.id } });
  workspaces.push(ws.id);
  const ctx: BillingContext = {
    userId: user.id,
    workspaceId: ws.id,
    email: user.email,
    emailVerified: true,
    role: "OWNER",
  };
  const payments: Record<string, PaymentSnapshot> = {},
    subscriptions: Record<string, SubscriptionSnapshot> = {};
  const provider = createFakeBillingProvider({
    appUrl: "http://localhost:3001",
    businessId: "biz_test",
    webhookSecret: Buffer.alloc(32, 1).toString("base64"),
    payments,
    subscriptions,
  });
  const deps: BillingDeps = { provider, products, appUrl: "http://localhost:3001", now: () => now };
  const checkout = await createBillingCheckout(prisma, ctx, "HOME_PLUS", deps);
  const attempt = await prisma.billingCheckout.findFirstOrThrow({
    where: { id: checkout.requestId, workspaceId: ws.id },
  });
  const sub: SubscriptionSnapshot = {
    subscription_id: `sub_${user.id}`,
    product_id: products.HOME_PLUS,
    customer: { customer_id: "cus_test" },
    metadata: { workspaceId: ws.id, requestId: attempt.id },
    status: "active",
    currency: "USD",
    quantity: 1,
    recurring_pre_tax_amount: 1200,
    previous_billing_date: "2026-11-11T00:00:00Z",
    next_billing_date: "2026-12-11T00:00:00Z",
    payment_frequency_count: 1,
    payment_frequency_interval: "Month",
    cancel_at_next_billing_date: false,
    trial_period_days: 0,
    tax_inclusive: false,
  };
  subscriptions[sub.subscription_id] = sub;
  const payment: PaymentSnapshot = {
    payment_id: `pay_${user.id}`,
    business_id: "biz_test",
    status: "succeeded",
    currency: "USD",
    total_amount: 1440,
    tax: 240,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    customer: sub.customer,
    metadata: sub.metadata,
    subscription_id: sub.subscription_id,
    checkout_session_id: attempt.providerSessionId,
    is_multi_subscription: false,
    is_update_payment_method: false,
    includes_usage: false,
    charge_type: "new",
    service_periods: [
      {
        subscription_id: sub.subscription_id,
        starts_at: sub.previous_billing_date,
        ends_at: sub.next_billing_date,
        proration_factor: "1",
      },
    ],
    product_cart: null,
    refund_status: null,
    disputes: [],
  };
  payments[payment.payment_id] = payment;
  function event(
    kind: BillingEvent["kind"] = "payment.succeeded",
    at = now.toISOString(),
  ): BillingEvent {
    const id = crypto.randomUUID();
    eventIds.push(`fake:${id}`);
    return {
      id,
      kind,
      business_id: "biz_test",
      type: kind,
      timestamp: at,
      data: kind.startsWith("subscription.")
        ? { subscription_id: sub.subscription_id }
        : { payment_id: payment.payment_id },
    };
  }
  return { ctx, deps, payment, sub, payments, subscriptions, attempt, event };
}
it("binds checkout to a verified billing owner and reuses pending sessions without granting credits", async () => {
  const f = await fixture();
  expect((await createBillingCheckout(prisma, f.ctx, "HOME_PLUS", f.deps)).requestId).toBe(
    f.attempt.id,
  );
  await expect(
    createBillingCheckout(prisma, { ...f.ctx, role: "MEMBER" }, "PRO", f.deps),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(
    createBillingCheckout(prisma, { ...f.ctx, emailVerified: false }, "PRO", f.deps),
  ).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
  await expect(
    createBillingCheckout(prisma, f.ctx, { offer: "PRO", price: 1 }, f.deps),
  ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(createBillingCheckout(prisma, f.ctx, "CREDIT_24", f.deps)).rejects.toMatchObject({
    code: "PLAN_REQUIRED",
  });
  await expect(
    getBillingCheckoutStatus(prisma, { ...f.ctx, workspaceId: "other-workspace" }, f.attempt.id),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await processBillingEvent(prisma, f.event("subscription.created"), f.deps);
  expect(await prisma.creditLedger.count({ where: { workspaceId: f.ctx.workspaceId } })).toBe(0);
  expect(
    (await prisma.subscription.findUniqueOrThrow({ where: { workspaceId: f.ctx.workspaceId } }))
      .plan,
  ).toBe("FREE");
});
it("grants once for concurrent events and once per billing period, with renewal and canceled access retained", async () => {
  const f = await fixture(),
    e = f.event();
  await Promise.all([
    processBillingEvent(prisma, e, f.deps),
    processBillingEvent(prisma, e, f.deps),
  ]);
  await processBillingEvent(prisma, f.event(), f.deps);
  f.payment.payment_id = "pay_second";
  f.payments.pay_second = f.payment;
  await processBillingEvent(prisma, f.event(), f.deps);
  expect(
    (
      await prisma.creditLedger.aggregate({
        where: { workspaceId: f.ctx.workspaceId },
        _sum: { delta: true },
      })
    )._sum.delta,
  ).toBe(24);
  f.payment.payment_id = "pay_renewal";
  f.payment.charge_type = "renewal";
  f.payment.service_periods = [
    {
      subscription_id: f.sub.subscription_id,
      starts_at: "2026-12-11T00:00:00Z",
      ends_at: "2027-01-11T00:00:00Z",
      proration_factor: "1",
    },
  ];
  f.payments.pay_renewal = f.payment;
  await processBillingEvent(prisma, f.event(), f.deps);
  expect(
    (
      await prisma.creditLedger.aggregate({
        where: { workspaceId: f.ctx.workspaceId },
        _sum: { delta: true },
      })
    )._sum.delta,
  ).toBe(48);
  f.sub.cancel_at_next_billing_date = true;
  await processBillingEvent(
    prisma,
    f.event("subscription.canceled", "2026-11-12T12:00:00Z"),
    f.deps,
  );
  f.sub.cancel_at_next_billing_date = false;
  await processBillingEvent(
    prisma,
    f.event("subscription.updated", "2026-11-10T12:00:00Z"),
    f.deps,
  );
  expect(
    (await prisma.subscription.findUniqueOrThrow({ where: { workspaceId: f.ctx.workspaceId } }))
      .status,
  ).toBe("CANCELED");
});
it("rejects foreign metadata, products and sessions without granting credits", async () => {
  const f = await fixture();
  f.payment.metadata = { ...f.payment.metadata, workspaceId: "foreign" };
  await expect(processBillingEvent(prisma, f.event(), f.deps)).rejects.toMatchObject({
    code: "BILLING_BINDING",
  });
  f.payment.metadata = f.sub.metadata;
  f.payment.checkout_session_id = "wrong_session";
  await expect(processBillingEvent(prisma, f.event(), f.deps)).rejects.toMatchObject({
    code: "BILLING_BINDING",
  });
  f.payment.checkout_session_id = f.attempt.providerSessionId;
  f.sub.product_id = "wrong_product";
  expect(await processBillingEvent(prisma, f.event(), f.deps)).toMatchObject({ review: true });
  expect(await prisma.creditLedger.count({ where: { workspaceId: f.ctx.workspaceId } })).toBe(0);
});
it("does not extend grace on repeated failures and recovers only after a successful payment", async () => {
  const f = await fixture();
  await processBillingEvent(prisma, f.event(), f.deps);
  await expect(requireCanceledBillingBeforeDeletion(prisma, f.ctx)).rejects.toMatchObject({
    code: "CANCEL_BILLING_FIRST",
  });
  f.payment.payment_id = "pay_failure";
  f.payments.pay_failure = f.payment;
  f.payment.status = "failed";
  await processBillingEvent(prisma, f.event("payment.failed"), f.deps);
  const first = await prisma.subscription.findUniqueOrThrow({
    where: { workspaceId: f.ctx.workspaceId },
  });
  await processBillingEvent(prisma, f.event("payment.failed", "2026-11-13T12:00:00Z"), f.deps);
  const second = await prisma.subscription.findUniqueOrThrow({
    where: { workspaceId: f.ctx.workspaceId },
  });
  expect(second.pastDueSince).toEqual(first.pastDueSince);
  expect(second.status).toBe("PAST_DUE");
  f.payment.status = "succeeded";
  await processBillingEvent(prisma, f.event("payment.succeeded", "2026-11-14T12:00:00Z"), f.deps);
  expect(
    (await prisma.subscription.findUniqueOrThrow({ where: { workspaceId: f.ctx.workspaceId } }))
      .status,
  ).toBe("ACTIVE");
});
it("grants a paid top-up once and puts refunds into manual review without deleting credits", async () => {
  const f = await fixture();
  await processBillingEvent(prisma, f.event(), f.deps);
  const topup = await createBillingCheckout(prisma, f.ctx, "CREDIT_24", f.deps);
  const attempt = await prisma.billingCheckout.findFirstOrThrow({
    where: { id: topup.requestId, workspaceId: f.ctx.workspaceId },
  });
  f.payment.payment_id = "pay_topup";
  f.payments.pay_topup = f.payment;
  f.payment.subscription_id = null;
  f.payment.metadata = { workspaceId: f.ctx.workspaceId, requestId: attempt.id };
  f.payment.checkout_session_id = attempt.providerSessionId;
  f.payment.service_periods = [];
  f.payment.product_cart = [{ product_id: products.CREDIT_24, quantity: 1 }];
  await processBillingEvent(prisma, f.event("topup.paid"), f.deps);
  await processBillingEvent(prisma, f.event("topup.paid"), f.deps);
  f.payment.refund_status = "partial";
  await processBillingEvent(prisma, f.event("refund.completed"), f.deps);
  expect(
    (await prisma.workspace.findFirstOrThrow({ where: { id: f.ctx.workspaceId } }))
      .billingReviewRequired,
  ).toBe(true);
  expect(
    (
      await prisma.creditLedger.aggregate({
        where: { workspaceId: f.ctx.workspaceId },
        _sum: { delta: true },
      })
    )._sum.delta,
  ).toBe(48);
});
it("queues low-credit email once until a successful new grant resets it", async () => {
  const f = await fixture();
  await prisma.$transaction((tx) => queueLowCreditEmail(tx, f.ctx.workspaceId, "job1"));
  await prisma.$transaction((tx) => queueLowCreditEmail(tx, f.ctx.workspaceId, "job2"));
  expect(
    await prisma.billingEmail.count({
      where: { workspaceId: f.ctx.workspaceId, kind: "credits-low" },
    }),
  ).toBe(1);
  await processBillingEvent(prisma, f.event(), f.deps);
  expect(
    (await prisma.workspace.findFirstOrThrow({ where: { id: f.ctx.workspaceId } }))
      .billingLowCreditNotifiedAt,
  ).toBeNull();
});
