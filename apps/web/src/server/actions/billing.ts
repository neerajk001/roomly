"use server";

import { prisma } from "@roomdesigner/db";
import { requireWorkspace } from "../auth/session";
import { checkRateLimit } from "../rate-limit";
import { AppError } from "../app-error";
import { createBillingCheckout, createBillingPortal } from "../services/billing";

async function performBillingAction(offer?: unknown): Promise<{ url?: string; error?: string }> {
  const { user, workspace, role } = await requireWorkspace();
  try {
    if (!(await checkRateLimit(`billing:${workspace.id}`, 10, 600000)))
      throw new AppError("RATE_LIMITED", "Please wait a moment before trying again.", 429);
    const ctx = {
      userId: user.id,
      workspaceId: workspace.id,
      email: user.email,
      emailVerified: user.emailVerified,
      role,
    };
    const result =
      offer === undefined
        ? await createBillingPortal(prisma, ctx)
        : await createBillingCheckout(prisma, ctx, offer);
    return { url: result.url };
  } catch (error) {
    return {
      error:
        error instanceof AppError
          ? error.message
          : "Billing is temporarily unavailable. Please try again later.",
    };
  }
}
export async function checkoutAction(offer: unknown) {
  return performBillingAction(offer);
}
export async function billingPortalAction() {
  return performBillingAction();
}
