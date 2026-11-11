import { getServerEnv } from "@roomdesigner/config/env";
import { prisma } from "@roomdesigner/db";

interface BootstrapUser {
  id: string;
  name: string;
}

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first === undefined || first === "" ? "Your" : first;
}

/**
 * Creates the personal workspace, OWNER membership and the signup credit
 * grant for a new user. Idempotent: does nothing if the user already owns a
 * workspace. The CreditLedger unique constraint on (reason, refId) makes the
 * credit grant safe against double execution even across retries.
 */
export async function bootstrapWorkspace(user: BootstrapUser): Promise<void> {
  const env = getServerEnv();
  const created = await prisma.$transaction(
    async (tx) => {
      // Serialize bootstrap by account, including requests before any workspace exists.
      const accounts = await tx.$queryRaw<
        { emailVerified: boolean }[]
      >`SELECT "emailVerified" FROM "user" WHERE id = ${user.id} FOR UPDATE`;
      if (!accounts[0]) throw new Error("Bootstrap account not found.");
      const existing = await tx.workspace.findFirst({
        where: { ownerId: user.id },
        orderBy: { createdAt: "asc" },
      });
      const workspace =
        existing ??
        (await tx.workspace.create({
          data: {
            name: `${firstName(user.name)}'s space`,
            type: "PERSONAL",
            ownerId: user.id,
          },
        }));
      if (!existing)
        await tx.workspaceMember.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            role: "OWNER",
          },
        });
      if (accounts[0].emailVerified) {
        const claimed = await tx.signupCreditClaim.createMany({
          data: [{ userId: user.id }],
          skipDuplicates: true,
        });
        const legacyGrant = await tx.creditLedger.findFirst({
          where: { workspaceId: workspace.id, reason: "SIGNUP_GRANT" },
          select: { id: true },
        });
        if (claimed.count === 1 && !legacyGrant)
          await tx.creditLedger.create({
            data: {
              workspaceId: workspace.id,
              delta: env.SIGNUP_FREE_CREDITS,
              reason: "SIGNUP_GRANT",
              refId: user.id,
              note: "One-time signup credits",
            },
          });
      }
      return workspace;
    },
    { maxWait: 10000, timeout: 15000 },
  );

  // Structured log; replaced by pino transport in V6 observability.
  // eslint-disable-next-line no-console -- structured server event log until the pino logger lands
  console.info(
    JSON.stringify({
      channel: "workspace",
      event: "bootstrap",
      workspaceId: created.id,
      type: created.type,
    }),
  );
}
