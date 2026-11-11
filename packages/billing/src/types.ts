import { z } from "zod";
import type { PaymentSnapshot, SubscriptionSnapshot } from "./resources";
export const billingOfferSchema = z.enum(["HOME_PLUS", "PRO", "CREDIT_24"]);
export type BillingOffer = z.infer<typeof billingOfferSchema>;
export const checkoutInputSchema = z.object({
  workspaceId: z.string().min(1).max(160),
  requestId: z.string().min(1).max(160),
  offer: billingOfferSchema,
  successUrl: z.url(),
  cancelUrl: z.url(),
  customerEmail: z.email(),
  customerId: z.string().min(1).max(160).optional(),
});
export type CheckoutInput = z.infer<typeof checkoutInputSchema>;
export const notificationSchema = z.object({
  business_id: z.string().min(1).max(160),
  type: z.string().min(1).max(160),
  timestamp: z.iso.datetime({ offset: true }),
  data: z.record(z.string(), z.json()),
});
export type BillingEventKind =
  | "subscription.created"
  | "subscription.updated"
  | "subscription.canceled"
  | "payment.succeeded"
  | "payment.failed"
  | "topup.paid"
  | "refund.completed"
  | "dispute.opened"
  | "ignored";
export type BillingEvent = z.infer<typeof notificationSchema> & {
  id: string;
  kind: BillingEventKind;
};
export interface BillingProvider {
  readonly name: "dodo" | "fake";
  createCheckout(input: CheckoutInput): Promise<{ url: string; sessionId: string }>;
  createPortalSession(input: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<BillingEvent>;
  getPayment(id: string): Promise<PaymentSnapshot>;
  getSubscription(id: string): Promise<SubscriptionSnapshot>;
}
export class BillingProviderError extends Error {
  constructor(
    readonly code: string,
    message = "Billing is temporarily unavailable.",
  ) {
    super(message);
    this.name = "BillingProviderError";
  }
}
