import { prisma } from "@roomdesigner/db";
import { requireApiWorkspace } from "@/server/auth/session";
import { AppError } from "@/server/app-error";
import { getBillingCheckoutStatus } from "@/server/services/billing";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user, workspace } = await requireApiWorkspace();
    return Response.json(
      await getBillingCheckoutStatus(
        prisma,
        { userId: user.id, workspaceId: workspace.id },
        (await context.params).id,
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof AppError ? error.message : "Unable to check payment." },
      { status: error instanceof AppError ? error.status : 500 },
    );
  }
}
