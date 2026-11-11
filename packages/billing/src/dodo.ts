import { z } from "zod";
import {
  BillingProviderError,
  checkoutInputSchema,
  type BillingOffer,
  type BillingProvider,
} from "./types";
import { verifyDodoWebhook } from "./webhook";
import { paymentSnapshotSchema, subscriptionSnapshotSchema } from "./resources";

const providerUrl = z.url().refine((value) => {
  const url = new URL(value);
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port &&
    (url.hostname === "dodopayments.com" || url.hostname.endsWith(".dodopayments.com"))
  );
});
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
const optionsSchema = z.object({
  apiKey: z.string().min(1),
  webhookSecret: z.string().min(1),
  businessId: identifier,
  mode: z.enum(["test", "live"]),
  appUrl: z.url(),
  products: z.object({ HOME_PLUS: identifier, PRO: identifier, CREDIT_24: identifier }),
});
export type DodoOptions = z.infer<typeof optionsSchema>;
export function createDodoProvider(
  rawOptions: DodoOptions,
  fetcher: typeof fetch = fetch,
): BillingProvider {
  const options = optionsSchema.parse(rawOptions);
  if (
    (options.mode === "test" && options.apiKey.startsWith("dodo_live_")) ||
    (options.mode === "live" && options.apiKey.startsWith("dodo_test_"))
  )
    throw new BillingProviderError(
      "BILLING_CONFIGURATION",
      "Billing configuration needs attention.",
    );
  const origin = new URL(options.appUrl).origin;
  if (options.mode === "live" && !origin.startsWith("https://"))
    throw new BillingProviderError("BILLING_CONFIGURATION");
  const base =
    options.mode === "test" ? "https://test.dodopayments.com" : "https://live.dodopayments.com";
  function returnUrl(value: string) {
    const url = new URL(value);
    if (url.origin !== origin || url.username || url.password)
      throw new BillingProviderError("INVALID_RETURN_URL", "Invalid billing return address.");
    return url.toString();
  }
  async function post(path: string, body?: unknown, method = "POST"): Promise<unknown> {
    try {
      const response = await fetcher(base + path, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) throw new Error("Provider request failed.");
      const text = await response.text();
      if (text.length > 1048576) throw new Error("Provider response too large.");
      return JSON.parse(text) as unknown;
    } catch {
      throw new BillingProviderError("BILLING_UNAVAILABLE");
    }
  }
  return {
    name: "dodo",
    async getPayment(id) {
      const result = paymentSnapshotSchema.safeParse(
        await post(`/payments/${identifier.parse(id)}`, undefined, "GET"),
      );
      if (
        !result.success ||
        result.data.business_id !== options.businessId ||
        result.data.payment_id !== id
      )
        throw new BillingProviderError("BILLING_UNAVAILABLE");
      return result.data;
    },
    async getSubscription(id) {
      const result = subscriptionSnapshotSchema.safeParse(
        await post(`/subscriptions/${identifier.parse(id)}`, undefined, "GET"),
      );
      if (!result.success || result.data.subscription_id !== id)
        throw new BillingProviderError("BILLING_UNAVAILABLE");
      return result.data;
    },
    async createCheckout(raw) {
      const input = checkoutInputSchema.parse(raw);
      const successUrl = returnUrl(input.successUrl),
        cancelUrl = returnUrl(input.cancelUrl);
      const response = await post("/checkouts", {
        product_cart: [{ product_id: options.products[input.offer as BillingOffer], quantity: 1 }],
        customer: input.customerId
          ? { customer_id: identifier.parse(input.customerId) }
          : { email: input.customerEmail },
        metadata: {
          workspaceId: input.workspaceId,
          requestId: input.requestId,
          offer: input.offer,
        },
        return_url: successUrl,
        cancel_url: cancelUrl,
        billing_currency: "USD",
        short_link: false,
        feature_flags: { allow_discount_code: false, allow_currency_selection: false },
      });
      const parsed = z
        .object({ session_id: identifier, checkout_url: providerUrl })
        .safeParse(response);
      if (!parsed.success) throw new BillingProviderError("BILLING_UNAVAILABLE");
      return { url: parsed.data.checkout_url, sessionId: parsed.data.session_id };
    },
    async createPortalSession(raw) {
      const input = z.object({ customerId: identifier, returnUrl: z.url() }).parse(raw);
      const query = new URLSearchParams({
        send_email: "false",
        return_url: returnUrl(input.returnUrl),
      });
      const response = await post(
        `/customers/${encodeURIComponent(input.customerId)}/customer-portal/session?${query.toString()}`,
      );
      const parsed = z.object({ link: providerUrl }).safeParse(response);
      if (!parsed.success) throw new BillingProviderError("BILLING_UNAVAILABLE");
      return { url: parsed.data.link };
    },
    async verifyWebhook(body, headers) {
      return verifyDodoWebhook(body, headers, options.webhookSecret, options.businessId);
    },
  };
}
