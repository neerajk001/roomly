ALTER TABLE "RenderJob"
    ADD COLUMN "submissionKey" TEXT,
    ADD COLUMN "submissionHash" TEXT,
    ADD COLUMN "queueSchema" TEXT,
    ADD COLUMN "queueMessageId" UUID,
    ADD COLUMN "dispatchedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "RenderJob_workspaceId_submissionKey_key"
    ON "RenderJob"("workspaceId", "submissionKey");

CREATE INDEX "RenderJob_dispatch_idx"
    ON "RenderJob"("queueSchema", "status", "dispatchedAt", "createdAt");
