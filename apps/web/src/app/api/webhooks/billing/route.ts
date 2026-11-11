import { getBillingProvider, BillingProviderError } from "@roomdesigner/billing";
import { prisma } from "@roomdesigner/db";
import { AppError } from "../../../../server/app-error";
import { processBillingEvent } from "../../../../server/services/billing-events";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ error: "Missing notification." }, { status: 400 });
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      length += item.value.byteLength;
      if (length > 128 * 1024) {
        await reader.cancel();
        return Response.json({ error: "Notification too large." }, { status: 413 });
      }
      chunks.push(item.value);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const event = await getBillingProvider().verifyWebhook(raw, request.headers);
    await processBillingEvent(prisma, event);
    return Response.json({ received: true });
  } catch (error) {
    const status =
      error instanceof AppError
        ? error.status
        : error instanceof BillingProviderError && error.code === "INVALID_WEBHOOK"
          ? 400
          : 503;
    return Response.json(
      { error: status === 400 ? "Invalid notification." : "Notification could not be processed." },
      { status },
    );
  }
}
