import type { Prisma } from "@roomdesigner/db";
import { getServerEnv } from "@roomdesigner/config/env";
import { presignGet } from "@roomdesigner/storage";
import { getPlanState } from "./plan";
type OutputUrl = (id: string, key: string, thumbnail?: boolean) => Promise<string>;
/** An edit source is a generated image, not an uploaded room photo. */
export async function renderSourceDelivery(
  db: Pick<Prisma, "renderOutput">,
  workspaceId: string,
  kind: string,
  assetId: string,
  key: string,
  outputUrl: OutputUrl,
  sign: (key: string) => Promise<string> = presignGet,
) {
  if (kind !== "EDIT" || !getServerEnv().BILLING_ENFORCEMENT) return sign(key);
  const source = await db.renderOutput.findFirst({
    where: { assetId, job: { workspaceId } },
    select: { id: true },
  });
  return source ? outputUrl(source.id, key) : undefined;
}
/** Call once per authenticated page/request; output IDs must already be tenant scoped. */
export async function renderDelivery(
  db: Pick<Prisma, "workspace" | "subscription">,
  workspaceId: string,
  sign: (key: string) => Promise<string> = presignGet,
) {
  const watermark =
    getServerEnv().BILLING_ENFORCEMENT && (await getPlanState(db, workspaceId)).plan === "FREE";
  return async (id: string, key: string, thumbnail = false) =>
    watermark
      ? `/api/render-outputs/${encodeURIComponent(id)}/file${thumbnail ? "?variant=thumb" : ""}`
      : sign(key);
}
