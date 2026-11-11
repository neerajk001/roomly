import { createHmac, timingSafeEqual } from "node:crypto";
import {
  BillingProviderError,
  notificationSchema,
  type BillingEvent,
  type BillingEventKind,
} from "./types";

/** Dodo Standard Webhooks: sign ID.timestamp.rawBody; reject stale attempts. */
export function verifyDodoWebhook(
  rawBody: string,
  headers: Headers,
  secret: string,
  businessId: string,
  now = Date.now(),
): BillingEvent {
  const reject = () => new BillingProviderError("INVALID_WEBHOOK", "Invalid billing notification.");
  if (Buffer.byteLength(rawBody, "utf8") > 131072) throw reject();
  const id = headers.get("webhook-id"),
    timestamp = headers.get("webhook-timestamp"),
    signature = headers.get("webhook-signature");
  if (
    !id ||
    id.length > 200 ||
    !timestamp ||
    !/^\d{1,12}$/.test(timestamp) ||
    !signature ||
    signature.length > 4096
  )
    throw reject();
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) throw reject();
  const encoded = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw reject();
  const key = Buffer.from(encoded, "base64");
  if (key.length < 16) throw reject();
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest();
  const valid = signature.split(/\s+/).some((candidate) => {
    const [version, value] = candidate.split(",");
    if (version !== "v1" || !value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
    const actual = Buffer.from(value, "base64");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
  if (!valid) throw reject();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw reject();
  }
  const result = notificationSchema.safeParse(parsed);
  if (!result.success || result.data.business_id !== businessId) throw reject();
  const event = result.data;
  let kind: BillingEventKind = "ignored";
  switch (event.type) {
    case "subscription.active":
      kind = "subscription.created";
      break;
    case "subscription.updated":
    case "subscription.renewed":
    case "subscription.on_hold":
    case "subscription.failed":
      kind = "subscription.updated";
      break;
    case "subscription.cancelled":
    case "subscription.expired":
      kind = "subscription.canceled";
      break;
    case "payment.succeeded":
      kind = typeof event.data.subscription_id === "string" ? "payment.succeeded" : "topup.paid";
      break;
    case "payment.failed":
      kind = "payment.failed";
      break;
    case "refund.succeeded":
      kind = "refund.completed";
      break;
    case "dispute.opened":
      kind = "dispute.opened";
      break;
  }
  return { ...event, id, kind };
}
