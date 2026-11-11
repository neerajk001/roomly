import { afterEach, expect, it, vi } from "vitest";
const flags = vi.hoisted(() => ({ enabled: true }));
vi.mock("@roomdesigner/config/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@roomdesigner/config/env")>();
  return {
    ...actual,
    getServerEnv: () => ({ ...actual.getServerEnv(), BILLING_ENFORCEMENT: flags.enabled }),
  };
});
import { getPlanState, requirePlan } from "./plan";
import { createClient } from "./clients";
import { createRender } from "./renders";
import type { Prisma } from "@roomdesigner/db";
const findUnique = vi.fn();
const findWorkspace = vi.fn(async () => ({ billingReviewRequired: false }));
const db = {
  subscription: { findUnique },
  workspace: { findFirst: findWorkspace },
} as unknown as Prisma;
const ctx = { userId: "caller", workspaceId: "authorized-workspace" };
afterEach(() => {
  vi.clearAllMocks();
  findWorkspace.mockResolvedValue({ billingReviewRequired: false });
  flags.enabled = true;
});
it("looks up only the authorized workspace subscription, never mode", async () => {
  findUnique.mockResolvedValue(null);
  expect((await getPlanState(db, ctx.workspaceId)).plan).toBe("FREE");
  expect(findUnique).toHaveBeenCalledWith(
    expect.objectContaining({ where: { workspaceId: ctx.workspaceId } }),
  );
  for (const feature of [
    "pro-tools",
    "high-quality",
    "four-variations",
    "remove-watermark",
    "top-up",
  ] as const)
    await expect(requirePlan(db, ctx, feature)).rejects.toMatchObject({
      code: "PLAN_REQUIRED",
      status: 402,
    });
});
it("grants only the subscribed features and respects cancellation expiry", async () => {
  const future = new Date(Date.now() + 86400000);
  findUnique.mockResolvedValue({
    plan: "HOME_PLUS",
    status: "ACTIVE",
    currentPeriodEnd: future,
    pastDueSince: null,
  });
  await expect(requirePlan(db, ctx, "high-quality")).resolves.toBeUndefined();
  await expect(requirePlan(db, ctx, "pro-tools")).rejects.toMatchObject({ code: "PLAN_REQUIRED" });
  findUnique.mockResolvedValue({
    plan: "PRO",
    status: "CANCELED",
    currentPeriodEnd: future,
    pastDueSince: null,
  });
  await expect(requirePlan(db, ctx, "pro-tools")).resolves.toBeUndefined();
  findUnique.mockResolvedValue({
    plan: "PRO",
    status: "CANCELED",
    currentPeriodEnd: new Date(0),
    pastDueSince: null,
  });
  await expect(requirePlan(db, ctx, "pro-tools")).rejects.toMatchObject({ code: "PLAN_REQUIRED" });
});
it("leaves enforcement off during explicitly disabled billing rollout", async () => {
  flags.enabled = false;
  await requirePlan(db, ctx, "pro-tools");
  expect(findUnique).not.toHaveBeenCalled();
});
it("blocks direct premium mutations on the server before creating tenant data", async () => {
  findUnique.mockResolvedValue(null);
  await expect(createClient(db, ctx, { name: "Client" })).rejects.toMatchObject({
    code: "PLAN_REQUIRED",
  });
  await expect(
    createRender(
      db,
      { ...ctx, emailVerified: true },
      { roomId: "room", kind: "EDIT", variations: 1, quality: "final", instruction: "Add plants" },
    ),
  ).rejects.toMatchObject({ code: "PLAN_REQUIRED" });
});
