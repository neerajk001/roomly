import { expect, it, vi } from "vitest";
import type { Prisma } from "@roomdesigner/db";
import { processBillingEmails } from "./billing-emails";
it("uses a tenant-scoped lease and a stable email idempotency key when retrying", async () => {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const db = {
    billingEmail: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: "email1", workspaceId: "ws1", kind: "plan-activated", attempts: 1 },
        ]),
      updateMany,
    },
    workspace: { findFirst: vi.fn().mockResolvedValue({ owner: { email: "owner@example.test" } }) },
    creditLedger: { aggregate: vi.fn().mockResolvedValue({ _sum: { delta: 24 } }) },
  } as unknown as Prisma;
  const send = vi
    .fn()
    .mockRejectedValueOnce(new Error("Temporary error"))
    .mockResolvedValue(undefined);
  expect(
    await processBillingEmails({ db, sender: { send }, appUrl: "https://example.test" }),
  ).toEqual({ sent: 0, failed: 1 });
  expect(
    await processBillingEmails({ db, sender: { send }, appUrl: "https://example.test" }),
  ).toEqual({ sent: 1, failed: 0 });
  expect(
    send.mock.calls.map((call) => (call[0] as { idempotencyKey: string }).idempotencyKey),
  ).toEqual(["billing-event/email1", "billing-event/email1"]);
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        id: "email1",
        workspaceId: "ws1",
        sentAt: null,
        attempts: 1,
      }),
    }),
  );
});
it("does not send a stale low-credit alert after a new grant", async () => {
  const db = {
    billingEmail: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: "email2", workspaceId: "ws2", kind: "credits-low", attempts: 0 },
        ]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    workspace: { findFirst: vi.fn().mockResolvedValue({ owner: { email: "owner@example.test" } }) },
    creditLedger: { aggregate: vi.fn().mockResolvedValue({ _sum: { delta: 24 } }) },
  } as unknown as Prisma;
  const send = vi.fn();
  await processBillingEmails({ db, sender: { send }, appUrl: "https://example.test" });
  expect(send).not.toHaveBeenCalled();
});
