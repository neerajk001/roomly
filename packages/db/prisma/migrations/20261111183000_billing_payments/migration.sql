ALTER TABLE "Workspace" ADD COLUMN "billingReviewRequired" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "billingLowCreditNotifiedAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN "currentPeriodStart" TIMESTAMP(3), ADD COLUMN "providerLastEventAt" TIMESTAMP(3);
CREATE TABLE "BillingCheckout" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "provider" TEXT NOT NULL, "offer" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'CREATING', "providerSessionId" TEXT, "providerCustomerId" TEXT,
 "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BillingCheckout_providerSessionId_key" ON "BillingCheckout"("providerSessionId");
CREATE INDEX "BillingCheckout_workspaceId_createdAt_idx" ON "BillingCheckout"("workspaceId", "createdAt");
CREATE TABLE "BillingPayment" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "provider" TEXT NOT NULL, "providerPaymentId" TEXT NOT NULL,
 "providerSubscriptionId" TEXT, "offer" TEXT NOT NULL, "status" TEXT NOT NULL, "amountMinor" INTEGER NOT NULL,
 "currency" TEXT NOT NULL, "creditsGranted" INTEGER NOT NULL DEFAULT 0, "periodStart" TIMESTAMP(3), "periodEnd" TIMESTAMP(3),
 "reviewReason" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BillingPayment_providerPaymentId_key" ON "BillingPayment"("providerPaymentId");
CREATE INDEX "BillingPayment_workspaceId_createdAt_idx" ON "BillingPayment"("workspaceId", "createdAt");
CREATE TABLE "BillingEmail" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "kind" TEXT NOT NULL, "refId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "sentAt" TIMESTAMP(3), "attempts" INTEGER NOT NULL DEFAULT 0,
 FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BillingEmail_refId_key" ON "BillingEmail"("refId");
CREATE INDEX "BillingEmail_sentAt_createdAt_idx" ON "BillingEmail"("sentAt", "createdAt");
