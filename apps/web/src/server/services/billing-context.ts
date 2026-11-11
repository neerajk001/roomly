import { getServerEnv } from "@roomdesigner/config/env";
import {
  getBillingProvider,
  BillingProviderError,
  type BillingProvider,
  type BillingOffer,
} from "@roomdesigner/billing";
import { AppError } from "../app-error";
import type { ServiceContext } from "./context";
export interface BillingContext extends ServiceContext {
  email: string;
  emailVerified: boolean;
  role: "OWNER" | "ADMIN" | "MEMBER";
}
export interface BillingDeps {
  provider: BillingProvider;
  products: Record<BillingOffer, string>;
  appUrl: string;
  now?: () => Date;
}
export function assertBillingOwner(ctx: BillingContext): void {
  if (!ctx.emailVerified)
    throw new AppError("EMAIL_NOT_VERIFIED", "Verify your email before changing billing.", 403);
  if (ctx.role !== "OWNER" && ctx.role !== "ADMIN")
    throw new AppError("FORBIDDEN", "Only a workspace owner or admin can change billing.", 403);
}
export function billingDependencies(deps?: BillingDeps): BillingDeps {
  if (deps) return deps;
  const env = getServerEnv();
  try {
    const provider = getBillingProvider();
    if (!env.DODO_HOME_PRODUCT_ID || !env.DODO_PRO_PRODUCT_ID || !env.DODO_TOPUP_PRODUCT_ID)
      throw new Error("Catalog unavailable");
    return {
      provider,
      products: {
        HOME_PLUS: env.DODO_HOME_PRODUCT_ID,
        PRO: env.DODO_PRO_PRODUCT_ID,
        CREDIT_24: env.DODO_TOPUP_PRODUCT_ID,
      },
      appUrl: env.APP_URL,
    };
  } catch (error) {
    if (error instanceof BillingProviderError) throw new AppError(error.code, error.message, 503);
    throw new AppError("BILLING_UNAVAILABLE", "Billing is temporarily unavailable.", 503);
  }
}
export function billingError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  return new AppError(
    "BILLING_UNAVAILABLE",
    "Billing is temporarily unavailable. Your credits and designs are unchanged.",
    503,
  );
}
