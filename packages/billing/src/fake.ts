import { randomUUID } from "node:crypto";
import { checkoutInputSchema, BillingProviderError, type BillingProvider } from "./types";
import { verifyDodoWebhook } from "./webhook";
import {
  paymentSnapshotSchema,
  subscriptionSnapshotSchema,
  type PaymentSnapshot,
  type SubscriptionSnapshot,
} from "./resources";
/** Explicit dependency injection for tests only; never selected by live configuration. */
export function createFakeBillingProvider(input: {
  appUrl: string;
  webhookSecret: string;
  businessId: string;
  payments?: Record<string, PaymentSnapshot>;
  subscriptions?: Record<string, SubscriptionSnapshot>;
}): BillingProvider {
  const origin = new URL(input.appUrl).origin;
  return {
    name: "fake",
    async getPayment(id) {
      return paymentSnapshotSchema.parse(input.payments?.[id]);
    },
    async getSubscription(id) {
      return subscriptionSnapshotSchema.parse(input.subscriptions?.[id]);
    },
    async createCheckout(raw) {
      const data = checkoutInputSchema.parse(raw);
      const url = new URL(data.successUrl);
      if (url.origin !== origin) throw new BillingProviderError("INVALID_RETURN_URL");
      url.searchParams.set("fakeCheckout", "pending");
      return { url: url.toString(), sessionId: randomUUID() };
    },
    async createPortalSession({ returnUrl }) {
      const url = new URL(returnUrl);
      if (url.origin !== origin) throw new BillingProviderError("INVALID_RETURN_URL");
      return { url: url.toString() };
    },
    async verifyWebhook(body, headers) {
      return verifyDodoWebhook(body, headers, input.webhookSecret, input.businessId);
    },
  };
}
