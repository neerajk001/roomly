import { getServerEnv } from "@roomdesigner/config/env";
import { createDodoProvider } from "./dodo";
import { BillingProviderError, type BillingProvider } from "./types";
export function getBillingProvider(): BillingProvider {
  const env = getServerEnv();
  if (
    env.BILLING_PROVIDER !== "dodo" ||
    !env.BILLING_API_KEY ||
    !env.BILLING_WEBHOOK_SECRET ||
    !env.DODO_BUSINESS_ID ||
    !env.DODO_HOME_PRODUCT_ID ||
    !env.DODO_PRO_PRODUCT_ID ||
    !env.DODO_TOPUP_PRODUCT_ID
  )
    throw new BillingProviderError(
      "BILLING_NOT_CONFIGURED",
      "Billing is not available yet. Your current credits and designs are still available.",
    );
  return createDodoProvider({
    apiKey: env.BILLING_API_KEY,
    webhookSecret: env.BILLING_WEBHOOK_SECRET,
    businessId: env.DODO_BUSINESS_ID,
    mode: env.BILLING_MODE,
    appUrl: env.APP_URL,
    products: {
      HOME_PLUS: env.DODO_HOME_PRODUCT_ID,
      PRO: env.DODO_PRO_PRODUCT_ID,
      CREDIT_24: env.DODO_TOPUP_PRODUCT_ID,
    },
  });
}
