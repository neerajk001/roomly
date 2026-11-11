import { beforeEach, expect, it, vi } from "vitest";
const verify = vi.hoisted(() => vi.fn());
const processEvent = vi.hoisted(() => vi.fn());
vi.mock("@roomdesigner/billing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@roomdesigner/billing")>()),
  getBillingProvider: () => ({ verifyWebhook: verify }),
}));
vi.mock("../../../../server/services/billing-events", () => ({
  processBillingEvent: processEvent,
}));
import { BillingProviderError } from "@roomdesigner/billing";
import { POST } from "./route";
beforeEach(() => {
  vi.resetAllMocks();
});
it("rejects invalid signatures before touching payment effects", async () => {
  verify.mockRejectedValue(new BillingProviderError("INVALID_WEBHOOK"));
  expect(
    (
      await POST(
        new Request("https://example.test/api/webhooks/billing", { method: "POST", body: "{}" }),
      )
    ).status,
  ).toBe(400);
  expect(processEvent).not.toHaveBeenCalled();
});
it("bounds streamed input and keeps transient provider failures retryable", async () => {
  expect(
    (await POST(new Request("https://example.test", { method: "POST", body: "x".repeat(131073) })))
      .status,
  ).toBe(413);
  expect(verify).not.toHaveBeenCalled();
  verify.mockRejectedValue(new BillingProviderError("PROVIDER_UNAVAILABLE"));
  expect(
    (await POST(new Request("https://example.test", { method: "POST", body: "{}" }))).status,
  ).toBe(503);
});
