import type { Prisma } from "@roomdesigner/db";
import type { EmailSender } from "@roomdesigner/shared/email";
import { z } from "zod";
const kindSchema = z.enum(["plan-activated", "payment-failed", "billing-review", "credits-low"]);
export async function processBillingEmails({
  db,
  sender,
  appUrl,
  workspaceId,
  now = new Date(),
}: {
  db: Prisma;
  sender: EmailSender;
  appUrl: string;
  workspaceId?: string;
  now?: Date;
}) {
  const stale = new Date(now.getTime() - 5 * 60000);
  // Worker-only administrative outbox discovery; each effect below is tenant scoped.
  const events = await db.billingEmail.findMany({
    where: {
      ...(workspaceId ? { workspaceId } : {}),
      sentAt: null,
      attempts: { lt: 10 },
      OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lt: stale } }],
    },
    orderBy: { createdAt: "asc" },
    take: 25,
  });
  let sent = 0,
    failed = 0;
  for (const event of events) {
    const kind = kindSchema.safeParse(event.kind);
    if (!kind.success) {
      failed++;
      continue;
    }
    const claimed = await db.billingEmail.updateMany({
      where: {
        id: event.id,
        workspaceId: event.workspaceId,
        sentAt: null,
        attempts: event.attempts,
        OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lt: stale } }],
      },
      data: { attempts: { increment: 1 }, lastAttemptAt: now },
    });
    if (claimed.count !== 1) continue;
    try {
      const workspace = await db.workspace.findFirst({
        where: { id: event.workspaceId },
        select: { owner: { select: { email: true } } },
      });
      const total = await db.creditLedger.aggregate({
        where: { workspaceId: event.workspaceId },
        _sum: { delta: true },
      });
      const balance = total._sum.delta ?? 0;
      if (workspace && !(kind.data === "credits-low" && balance > 3)) {
        const content = {
          "plan-activated": [
            "Your RoomDesigner plan is active",
            "Your payment is confirmed and your design credits are available.",
          ],
          "payment-failed": [
            "Update your RoomDesigner payment",
            "Your payment did not complete. Open Billing to update your payment method. Credits are granted only after successful payment.",
          ],
          "billing-review": [
            "Your RoomDesigner payment needs review",
            "A refund, dispute or payment mismatch needs manual review. No automatic cash refund has been issued by RoomDesigner. Please contact support.",
          ],
          "credits-low": [
            "Your design credits are running low",
            `You have ${String(balance)} credits available. Check your plan or add credits in Billing.`,
          ],
        }[kind.data];
        await sender.send({
          to: workspace.owner.email,
          subject: content[0]!,
          text: content[1]! + "\n\n" + new URL("/settings/billing", appUrl).toString(),
          idempotencyKey: `billing-event/${event.id}`,
        });
      }
      await db.billingEmail.updateMany({
        where: { id: event.id, workspaceId: event.workspaceId },
        data: { sentAt: now },
      });
      sent++;
    } catch {
      failed++;
    }
  }
  return { sent, failed };
}
