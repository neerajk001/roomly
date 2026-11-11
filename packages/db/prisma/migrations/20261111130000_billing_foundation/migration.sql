ALTER TABLE "Subscription" ADD COLUMN "pastDueSince" TIMESTAMP(3);
CREATE TABLE "SignupCreditClaim" (
  "userId" TEXT NOT NULL PRIMARY KEY,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SignupCreditClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "SignupCreditClaim" ("userId", "createdAt")
SELECT w."ownerId", MIN(l."createdAt") FROM "Workspace" w
JOIN "CreditLedger" l ON l."workspaceId" = w."id" AND l."reason" = 'SIGNUP_GRANT'
GROUP BY w."ownerId" ON CONFLICT ("userId") DO NOTHING;
