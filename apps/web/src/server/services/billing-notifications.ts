import type { TransactionClient } from "@roomdesigner/db";
export async function queueLowCreditEmail(
  tx: TransactionClient,
  workspaceId: string,
  jobId: string,
) {
  const workspace = await tx.workspace.findFirst({
    where: { id: workspaceId },
    select: { billingLowCreditNotifiedAt: true },
  });
  if (!workspace || workspace.billingLowCreditNotifiedAt) return;
  const total = await tx.creditLedger.aggregate({ where: { workspaceId }, _sum: { delta: true } });
  if ((total._sum.delta ?? 0) > 3) return;
  const claimed = await tx.workspace.updateMany({
    where: { id: workspaceId, billingLowCreditNotifiedAt: null },
    data: { billingLowCreditNotifiedAt: new Date() },
  });
  if (claimed.count === 1)
    await tx.billingEmail.createMany({
      data: [{ workspaceId, kind: "credits-low", refId: `credits-low:${jobId}` }],
      skipDuplicates: true,
    });
}
