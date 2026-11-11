import { prisma } from "@roomdesigner/db";
import { applyWatermark, getObject, presignGet } from "@roomdesigner/storage";
import { getSharedOutput } from "@/server/services/share";
import { getPlanState } from "@/server/services/plan";
import { errorResponse } from "@/server/http";
import { checkRateLimit } from "@/server/rate-limit";
import { AppError } from "@/server/app-error";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; id: string }> },
) {
  try {
    const { token, id } = await params;
    const output = await getSharedOutput(prisma, token, id);
    if (!(await checkRateLimit(`share-image:${output.workspaceId}`, 300, 60000)))
      throw new AppError("RATE_LIMITED", "Please wait a moment.", 429);
    const key =
      new URL(request.url).searchParams.get("thumb") === "1"
        ? (output.thumbAsset?.storageKey ?? output.asset.storageKey)
        : output.asset.storageKey;
    if ((await getPlanState(prisma, output.workspaceId)).plan !== "FREE")
      return Response.redirect(await presignGet(key), 302);
    const bytes = await applyWatermark(await getObject(key));
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
