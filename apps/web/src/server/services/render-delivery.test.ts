import { afterEach, expect, it, vi } from "vitest";
import type { Prisma } from "@roomdesigner/db";
const flags = vi.hoisted(() => ({ enabled: true }));
vi.mock("@roomdesigner/config/env", async (original) => ({
  ...(await original<typeof import("@roomdesigner/config/env")>()),
  getServerEnv: () => ({ BILLING_ENFORCEMENT: flags.enabled }),
}));
import { renderDelivery, renderSourceDelivery } from "./render-delivery";
const findUnique = vi.fn();
const db = {
  workspace: { findFirst: vi.fn(async () => ({ billingReviewRequired: false })) },
  subscription: { findUnique },
} as unknown as Prisma;
afterEach(() => {
  flags.enabled = true;
  vi.clearAllMocks();
});
it("routes generated edit sources through the same gate without exposing an unresolved clean asset", async () => {
  const findFirst = vi
    .fn()
    .mockResolvedValueOnce({ id: "source-output" })
    .mockResolvedValueOnce(null);
  const db = { renderOutput: { findFirst } } as unknown as Prisma;
  const sign = vi.fn(async () => "clean-signed-url"),
    gated = vi.fn(async (id) => `/api/render-outputs/${id}/file`);
  expect(await renderSourceDelivery(db, "workspace", "EDIT", "asset", "key", gated, sign)).toBe(
    "/api/render-outputs/source-output/file",
  );
  expect(
    await renderSourceDelivery(db, "workspace", "EDIT", "missing", "key", gated, sign),
  ).toBeUndefined();
  expect(sign).not.toHaveBeenCalled();
  expect(findFirst).toHaveBeenCalledWith({
    where: { assetId: "asset", job: { workspaceId: "workspace" } },
    select: { id: true },
  });
  expect(
    await renderSourceDelivery(db, "workspace", "RESTYLE", "original", "key", gated, sign),
  ).toBe("clean-signed-url");
});
it("never signs clean output URLs for enforced free image or thumbnail delivery", async () => {
  findUnique.mockResolvedValue(null);
  const sign = vi.fn(async () => "clean-signed-url");
  const url = await renderDelivery(db, "authorized-workspace", sign);
  expect(await url("output", "clean-key")).toBe("/api/render-outputs/output/file");
  expect(await url("output", "thumb-key", true)).toBe(
    "/api/render-outputs/output/file?variant=thumb",
  );
  expect(sign).not.toHaveBeenCalled();
  expect(findUnique).toHaveBeenCalledWith(
    expect.objectContaining({ where: { workspaceId: "authorized-workspace" } }),
  );
});
it("allows clean delivery for a valid paid period and preserves the disabled rollout", async () => {
  findUnique.mockResolvedValue({
    plan: "PRO",
    status: "CANCELED",
    currentPeriodEnd: new Date(Date.now() + 60000),
    pastDueSince: null,
  });
  const sign = vi.fn(async (key) => `signed:${key}`);
  expect(await (await renderDelivery(db, "workspace", sign))("output", "key")).toBe("signed:key");
  flags.enabled = false;
  findUnique.mockClear();
  expect(await (await renderDelivery(db, "workspace", sign))("output", "key")).toBe("signed:key");
  expect(findUnique).not.toHaveBeenCalled();
});
