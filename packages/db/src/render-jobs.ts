import { refundCredits } from "./credits";
import type { Prisma, RenderJob } from "./index";

export const renderDispatchSelect = {
  id: true,
  workspaceId: true,
  queueMessageId: true,
  dispatchedAt: true,
  status: true,
} as const;

type DispatchRow = Pick<RenderJob, keyof typeof renderDispatchSelect>;
export type SendRender = (job: {
  jobId: string;
  workspaceId: string;
  messageId: string;
}) => Promise<unknown>;

/** A retry uses the same pg-boss ID if the send succeeded but its acknowledgement was lost. */
export async function dispatchRender(
  db: Prisma,
  row: DispatchRow,
  send: SendRender,
): Promise<boolean> {
  if (row.status !== "QUEUED" || row.dispatchedAt !== null || row.queueMessageId === null)
    return false;
  await send({ jobId: row.id, workspaceId: row.workspaceId, messageId: row.queueMessageId });
  await db.renderJob.updateMany({
    where: { id: row.id, workspaceId: row.workspaceId, dispatchedAt: null },
    data: { dispatchedAt: new Date() },
  });
  return true;
}

export async function failRender(
  db: Prisma,
  job: {
    id: string;
    workspaceId: string;
    creditsCharged: number;
    status: "QUEUED" | "RUNNING";
    attempts: number;
  },
  failure: { code: string; message: string; finishedAt: Date },
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const changed = await tx.renderJob.updateMany({
      where: {
        id: job.id,
        workspaceId: job.workspaceId,
        status: job.status,
        attempts: job.attempts,
      },
      data: {
        status: "FAILED",
        finishedAt: failure.finishedAt,
        errorCode: failure.code,
        errorMessage: failure.message,
      },
    });
    if (changed.count !== 1) return false;
    await refundCredits(tx, {
      workspaceId: job.workspaceId,
      jobId: job.id,
      cost: job.creditsCharged,
    });
    return true;
  });
}
