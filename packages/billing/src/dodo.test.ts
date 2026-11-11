import { createHmac } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createDodoProvider, type DodoOptions } from "./dodo";
import { createFakeBillingProvider } from "./fake";
const key = Buffer.from("a-fixed-nonsecret-fixture-key-12345");
const options: DodoOptions = {
  apiKey: "dodo_test_fixture",
  webhookSecret: "whsec_" + key.toString("base64"),
  businessId: "bus_fixture",
  mode: "test",
  appUrl: "http://localhost:3001",
  products: { HOME_PLUS: "pdt_home", PRO: "pdt_pro", CREDIT_24: "pdt_topup" },
};
const checkout = {
  workspaceId: "workspace",
  requestId: "server-created-request",
  offer: "PRO" as const,
  successUrl: options.appUrl + "/app/settings/billing?pending=1",
  cancelUrl: options.appUrl + "/app/settings/billing",
  customerEmail: "fixture@example.test",
};
function signed(body: string, timestamp = Math.floor(Date.now() / 1000), id = "evt_fixture") {
  return new Headers({
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature":
      "v1," + createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64"),
  });
}
const payload = (
  type = "payment.succeeded",
  data: Record<string, unknown> = { payment_id: "pay_fixture", subscription_id: "sub_fixture" },
) =>
  JSON.stringify({ business_id: "bus_fixture", timestamp: new Date().toISOString(), type, data });
it("creates fresh test checkout sessions from server product keys without client price overrides", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      session_id: "session_fixture",
      checkout_url: "https://checkout.dodopayments.com/test",
    }),
  );
  const provider = createDodoProvider(options, fetcher);
  expect(await provider.createCheckout(checkout)).toEqual({
    sessionId: "session_fixture",
    url: "https://checkout.dodopayments.com/test",
  });
  const call = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(call[0]).toBe("https://test.dodopayments.com/checkouts");
  expect(JSON.parse(String(call[1].body))).toMatchObject({
    product_cart: [{ product_id: "pdt_pro", quantity: 1 }],
    metadata: { workspaceId: "workspace", requestId: "server-created-request" },
    billing_currency: "USD",
  });
  expect(call[1].redirect).toBe("error");
});
it("rejects off-site return addresses and malformed checkout inputs before HTTP", async () => {
  const fetcher = vi.fn(async () => Response.json({}));
  const provider = createDodoProvider(options, fetcher);
  await expect(
    provider.createCheckout({ ...checkout, successUrl: "https://evil.example/" }),
  ).rejects.toMatchObject({ code: "INVALID_RETURN_URL" });
  await expect(provider.createCheckout({ ...checkout, customerEmail: "bad" })).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("uses the correct live host and portal query without emailing a customer", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ link: "https://customer.dodopayments.com/portal" }),
  );
  const provider = createDodoProvider(
    { ...options, apiKey: "dodo_live_fixture", mode: "live", appUrl: "https://room.example" },
    fetcher,
  );
  await provider.createPortalSession({
    customerId: "cus_fixture",
    returnUrl: "https://room.example/billing",
  });
  const url = String((fetcher.mock.calls[0] as unknown as [string])[0]);
  expect(url).toContain(
    "https://live.dodopayments.com/customers/cus_fixture/customer-portal/session?",
  );
  expect(new URL(url).searchParams.get("send_email")).toBe("false");
  expect(() => createDodoProvider({ ...options, mode: "live" }, fetcher)).toThrow();
});
it("sanitizes errors and refuses unsafe provider redirect URLs", async () => {
  for (const response of [
    new Response("secret provider detail", { status: 500 }),
    Response.json({ session_id: "s", checkout_url: "https://evil.example" }),
  ]) {
    const provider = createDodoProvider(
      options,
      vi.fn(async () => response),
    );
    await expect(provider.createCheckout(checkout)).rejects.toMatchObject({
      code: "BILLING_UNAVAILABLE",
      message: "Billing is temporarily unavailable.",
    });
  }
});
it("verifies exact raw bodies and normalizes subscription/top-up notifications", async () => {
  const provider = createDodoProvider(options);
  for (const [type, data, kind] of [
    ["payment.succeeded", { subscription_id: "sub" }, "payment.succeeded"],
    ["payment.succeeded", { payment_id: "pay" }, "topup.paid"],
    ["subscription.active", {}, "subscription.created"],
    ["subscription.cancelled", {}, "subscription.canceled"],
    ["refund.succeeded", {}, "refund.completed"],
    ["some.future-event", {}, "ignored"],
  ] as const) {
    const body = payload(type, data);
    expect((await provider.verifyWebhook(body, signed(body))).kind).toBe(kind);
  }
});
it("rejects tampering, stale/future replay attempts, bad headers and other merchants", async () => {
  const provider = createDodoProvider(options);
  const body = payload();
  await expect(provider.verifyWebhook(body + " ", signed(body))).rejects.toMatchObject({
    code: "INVALID_WEBHOOK",
  });
  for (const delta of [-301, 301])
    await expect(
      provider.verifyWebhook(body, signed(body, Math.floor(Date.now() / 1000) + delta)),
    ).rejects.toMatchObject({ code: "INVALID_WEBHOOK" });
  await expect(provider.verifyWebhook(body, new Headers())).rejects.toThrow();
  const other = body.replace("bus_fixture", "bus_other");
  await expect(provider.verifyWebhook(other, signed(other))).rejects.toMatchObject({
    code: "INVALID_WEBHOOK",
  });
  const invalid = "not JSON";
  await expect(provider.verifyWebhook(invalid, signed(invalid))).rejects.toMatchObject({
    code: "INVALID_WEBHOOK",
  });
});
it("keeps the fake adapter explicitly pending without granting a paid state", async () => {
  const provider = createFakeBillingProvider({
    appUrl: options.appUrl,
    webhookSecret: options.webhookSecret,
    businessId: options.businessId,
  });
  expect(
    new URL((await provider.createCheckout(checkout)).url).searchParams.get("fakeCheckout"),
  ).toBe("pending");
});
