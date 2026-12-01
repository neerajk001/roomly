import {
  dispatchRender,
  failRender,
  renderDispatchSelect,
  type Prisma,
  type SendRender,
} from "@roomdesigner/db";

export interface RecoverStuckDeps {
  db: Prisma;
  now: Date;
  queueSchema?: string;
  timeoutMinutes?: number;
  queuedTimeoutMinutes?: number;
}

export async function recoverStuckJobs(deps: RecoverStuckDeps): Promise<number> {
  const queueSchema = deps.queueSchema ?? "pgboss";
  const runningCutoff = new Date(deps.now.getTime() - (deps.timeoutMinutes ?? 10) * 60_000);
  const queuedCutoff = new Date(deps.now.getTime() - (deps.queuedTimeoutMinutes ?? 60) * 60_000);
  const stuck = await deps.db.renderJob.findMany({
    where: {
      AND: [
        queueSchema === "pgboss"
          ? { OR: [{ queueSchema }, { queueSchema: null }] }
          : { queueSchema },
        {
          OR: [
            { status: "RUNNING", startedAt: { lt: runningCutoff } },
            {
              status: "QUEUED",
              OR: [
                { startedAt: { lt: queuedCutoff } },
                { startedAt: null, createdAt: { lt: queuedCutoff } },
              ],
            },
          ],
        },
      ],
    },
    select: { id: true, workspaceId: true, creditsCharged: true, status: true, attempts: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 100,
  });

  let recovered = 0;
  for (const job of stuck) {
    const status = job.status;
    if (status !== "QUEUED" && status !== "RUNNING") continue;
    if (
      await failRender(
        deps.db,
        { ...job, status },
        {
          code: status === "QUEUED" ? "QUEUE_TIMEOUT" : "STUCK",
          message: "The render timed out. Credits were refunded.",
          finishedAt: deps.now,
        },
      )
    )
      recovered++;
  }
  return recovered;
}

export async function dispatchPendingRenders(deps: {
  db: Prisma;
  queueSchema: string;
  send: SendRender;
}): Promise<{ dispatched: number; failed: number }> {
  const pending = await deps.db.renderJob.findMany({
    where: {
      queueSchema: deps.queueSchema,
      status: "QUEUED",
      dispatchedAt: null,
      queueMessageId: { not: null },
    },
    select: renderDispatchSelect,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 50,
  });
  let dispatched = 0;
  let failed = 0;
  for (const job of pending) {
    try {
      if (await dispatchRender(deps.db, job, deps.send)) dispatched++;
    } catch {
      failed++;
    }
  }
  return { dispatched, failed };
}
