import {
  buildEditPrompt,
  buildRestylePrompt,
  ProviderError,
  buildConceptPrompt,
  CONSERVATIVE_IMAGE_COST_MICROS,
  type EditResult,
  type ImageQuality,
  type ImageProvider,
  type ImageSize,
  type RoomAssessmentProvider,
  sanitizeInstruction,
} from "@roomdesigner/ai";
import { failRender, type Prisma } from "@roomdesigner/db";
import {
  makeThumbnail,
  makeWebVersion,
  buildStorageKey,
  prepareMaskedEdit,
  compositeSelectedArea,
} from "@roomdesigner/storage";
import { getServerEnv } from "@roomdesigner/config/env";
import {
  editTargetRegions,
  BUDGET_TIERS,
  conceptDirectionFor,
  getStyle,
  outputStyleKey,
  roomIncludesAreValid,
  roomIncludesPrompt,
  checklistForRoom,
} from "@roomdesigner/shared";
import { randomUUID } from "node:crypto";
import { renderParamsSchema, type RenderParams } from "./render-params";
import { improveConceptDiversity } from "./concept-diversity";
import { claimDiversityRetry, recordDiversityResult } from "./diversity-retry";
import { assessRoomBeforeGeneration, roomAssessmentPrompt } from "./room-assessment";

const ROOM_TYPE_LABELS: Record<string, string> = {
  LIVING_ROOM: "living room",
  BEDROOM: "bedroom",
  KITCHEN: "kitchen",
  BATHROOM: "bathroom",
  DINING_ROOM: "dining room",
  HOME_OFFICE: "home office",
  KIDS_ROOM: "kids room",
  BALCONY: "balcony",
  HALLWAY: "hallway",
  OTHER: "room",
};

export { renderParamsSchema } from "./render-params";

/** Storage is injected so worker tests can run without S3. */
export interface RenderJobDeps {
  db: Prisma;
  provider: ImageProvider;
  download(key: string): Promise<Buffer>;
  upload(input: { key: string; body: Buffer; contentType: string }): Promise<void>;
  now(): Date;
  assessor?: RoomAssessmentProvider;
}

export type ProcessOutcome = "ok" | "retry";

interface ProcessJobInput {
  jobId: string;
  workspaceId?: string;
  queueSchema?: string;
  /** pg-boss retryCount: 0 on the first delivery. */
  retryCount: number;
  retryLimit: number;
}

const PROVIDER_TIMEOUT_MS = 120_000;

/** Preview size for stored renders; lower in dev via WEB_RENDER_MAX_PX. */
function webPreviewMaxPx(): number {
  return getServerEnv().WEB_RENDER_MAX_PX;
}

function safeMessage(error: unknown): string {
  if (error instanceof ProviderError) return error.message;
  return "The render could not be completed.";
}

function errorCode(error: unknown): string {
  if (error instanceof ProviderError) return error.code;
  return "RENDER_FAILED";
}

/**
 * Executes one render job attempt. Idempotent across retries: the job row is
 * the state machine, and a terminal job exits immediately.
 */
export async function processRenderJob(
  deps: RenderJobDeps,
  input: ProcessJobInput,
): Promise<ProcessOutcome> {
  const { db } = deps;

  const job = await db.renderJob.findFirst({
    where: {
      id: input.jobId,
      workspaceId: input.workspaceId,
      ...(input.queueSchema
        ? { OR: [{ queueSchema: input.queueSchema }, { queueSchema: null }] }
        : {}),
    },
    include: {
      room: { include: { project: true } },
      sourceAsset: { select: { id: true, workspaceId: true, storageKey: true, mime: true } },
    },
  });
  if (job?.status !== "QUEUED") return "ok";
  if (job.room.project.deletedAt !== null) {
    await failRender(
      db,
      { ...job, status: "QUEUED" },
      {
        code: "PROJECT_DELETED",
        message: "This project was deleted.",
        finishedAt: deps.now(),
      },
    );
    return "ok";
  }

  const isFinalAttempt = Math.max(input.retryCount, job.attempts) >= input.retryLimit;

  const claim = await db.renderJob.updateMany({
    where: { id: job.id, workspaceId: job.workspaceId, status: "QUEUED", attempts: job.attempts },
    data: {
      status: "RUNNING",
      attempts: { increment: 1 },
      startedAt: deps.now(),
    },
  });
  if (claim.count !== 1) return "ok";
  const attempt = {
    id: job.id,
    workspaceId: job.workspaceId,
    status: "RUNNING",
    attempts: job.attempts + 1,
  } as const;
  const finalizeFailure = (code: string, message: string) =>
    failRender(
      db,
      { ...attempt, creditsCharged: job.creditsCharged },
      {
        code,
        message,
        finishedAt: deps.now(),
      },
    );

  try {
    const params = renderParamsSchema.safeParse(job.params);
    if (
      !params.success ||
      (params.success &&
        params.data.includeItems !== undefined &&
        !roomIncludesAreValid(job.room.type, params.data.includeItems)) ||
      (params.data.styleKeys?.length ?? 0) > job.variations ||
      (params.data.editTarget &&
        (job.kind !== "EDIT" || job.variations !== 1 || !params.data.sourceOutputId))
    ) {
      await finalizeFailure("INVALID_JOB", "This render request is invalid.");
      return "ok";
    }

    if (job.sourceAsset.workspaceId !== job.workspaceId)
      throw new ProviderError("INVALID_JOB", "The source photo is unavailable.", "permanent");
    const source = await deps.download(job.sourceAsset.storageKey);
    let planningPrompt = "";
    if (job.kind === "RESTYLE") {
      const requestedItems = [
        ...(params.data.includeItems ?? []).map((key) => ({
          key,
          label: checklistForRoom(job.room.type).find(([id]) => id === key)?.[1] ?? key,
        })),
        ...(params.data.stagingItems ?? []).map((key) => ({ key: "staging:" + key, label: key })),
      ];
      const dimensionsMm = {
        width: job.room.widthMm,
        length: job.room.lengthMm,
        height: job.room.heightMm,
      };
      const assessment = await assessRoomBeforeGeneration(db, {
        jobId: job.id,
        workspaceId: job.workspaceId,
        sourceAssetId: job.sourceAssetId,
        image: source,
        imageProviderName: deps.provider.name,
        provider: deps.assessor,
        imageBudgetMicros:
          deps.provider.name === "fake" ? 0 : job.variations * CONSERVATIVE_IMAGE_COST_MICROS,
        context: {
          roomType: job.room.type,
          dimensionsMm,
          requestedItems: [...new Map(requestedItems.map((item) => [item.key, item])).values()],
          keepList: job.room.project.keepList,
          renterMode: job.room.project.renterMode,
          notes: sanitizeInstruction(params.data.notes ?? job.room.project.notes ?? ""),
        },
      });
      if (assessment.decision !== "ready") {
        await finalizeFailure(
          assessment.decision === "needs-photo" ? "ROOM_PHOTO_INSUFFICIENT" : "ROOM_ITEMS_DONT_FIT",
          assessment.nextStep,
        );
        return "ok";
      }
      planningPrompt = roomAssessmentPrompt(assessment, dimensionsMm);
      const latest = await db.renderJob.findFirst({ where: attempt });
      if (!latest) return "ok";
      const refreshed = renderParamsSchema.parse(latest.params);
      const saved = await db.renderJob.updateMany({
        where: attempt,
        data: { params: { ...refreshed, renderStage: "generating" } },
      });
      if (saved.count !== 1) return "ok";
      params.data = refreshed;
    }
    const directions = Array.from({ length: job.variations }, (_, index) =>
      conceptDirectionFor(outputStyleKey(params.data, job.styleKey, index), index),
    );
    const prompts = Array.from({ length: job.variations }, (_, index) => {
      const base =
        buildPromptForJob(
          { ...job, styleKey: outputStyleKey(params.data, job.styleKey, index) },
          params.data,
        ) + (planningPrompt ? "\n" + planningPrompt : "");
      const direction = directions[index];
      return job.kind === "RESTYLE" && direction
        ? buildConceptPrompt(
            base,
            direction,
            directions.filter((_, slot) => slot !== index),
          )
        : base;
    });
    const prompt = prompts[0] ?? buildPromptForJob(job, params.data);
    const targeted = params.data.editTarget
      ? await prepareMaskedEdit(source, editTargetRegions(params.data.editTarget))
      : null;
    if (!(await db.renderJob.findFirst({ where: attempt, select: { id: true } }))) return "ok";

    // One call per variation with a distinct emphasis: a single n=4 call
    // returns four near-identical images. EDIT jobs stay a single image.
    let result =
      job.kind === "RESTYLE" && job.variations > 1
        ? await editVariations(deps, {
            source,
            mime: job.sourceAsset.mime,
            prompts,
            size: params.data.size,
            quality: params.data.providerQuality,
          })
        : await deps.provider.edit({
            image: targeted?.image ?? source,
            mime: targeted ? "image/png" : job.sourceAsset.mime,
            ...(targeted ? { mask: targeted.mask } : {}),
            prompt,
            n: job.variations,
            size: targeted ? "auto" : params.data.size,
            quality: params.data.providerQuality,
            signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
          });

    const initialCostMicros = result.costMicros;
    await db.renderJob.update({
      where: { id: job.id, workspaceId: job.workspaceId },
      data: { costMicros: { increment: initialCostMicros } },
    });
    if (result.images.length !== job.variations) {
      throw new ProviderError(
        "PROVIDER_COUNT",
        "The image service returned an incomplete set. Please try again.",
        "transient",
      );
    }
    let diversityReport: { similarConcepts: boolean; retryUsed: boolean } | undefined;
    if (job.kind === "RESTYLE" && job.variations > 1) {
      const improved = await improveConceptDiversity({
        result,
        provider: deps.provider,
        claimRetry: () =>
          claimDiversityRetry(db, {
            jobId: job.id,
            workspaceId: job.workspaceId,
            params: params.data,
            initialCostMicros: 0,
            limitMicros: Math.round(getServerEnv().MAX_DAILY_SPEND_USD * 1_000_000),
          }),
        replacementInput: (index) => ({
          image: source,
          mime: job.sourceAsset.mime,
          prompt: buildConceptPrompt(
            buildPromptForJob(
              { ...job, styleKey: outputStyleKey(params.data, job.styleKey, index) },
              params.data,
            ),
            directions[index] ?? conceptDirectionFor(job.styleKey, index),
            directions.filter((_, slot) => slot !== index),
            true,
          ),
          n: 1,
          size: params.data.size,
          quality: params.data.providerQuality,
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        }),
        failedCallCostMicros: deps.provider.name === "fake" ? 0 : CONSERVATIVE_IMAGE_COST_MICROS,
      });
      result = improved.result;
      diversityReport = {
        ...improved.report,
        retryUsed: params.data.diversityRetryUsed === true || improved.report.retryUsed,
      };
    }
    // Persist all returned usage before uploads, including discarded diversity attempts.
    if (job.kind === "RESTYLE")
      await recordDiversityResult(db, {
        jobId: job.id,
        workspaceId: job.workspaceId,
        extraCostMicros: result.costMicros - initialCostMicros,
        report: diversityReport,
      });

    if (!(await db.renderJob.findFirst({ where: attempt, select: { id: true } }))) return "ok";

    const outputs: { jobId: string; assetId: string; thumbAssetId: string; index: number }[] = [];
    for (const image of result.images) {
      const web = params.data.editTarget
        ? {
            data: await compositeSelectedArea(
              source,
              image.data,
              editTargetRegions(params.data.editTarget),
            ),
            mime: "image/png",
          }
        : await makeWebVersion(image.data, webPreviewMaxPx());
      const webAsset = await createAsset(db, {
        workspaceId: job.workspaceId,
        roomId: job.roomId,
        kind: "RENDER",
        mime: web.mime,
        sizeBytes: web.data.byteLength,
        width: targeted?.width ?? null,
        height: targeted?.height ?? null,
      });
      await deps.upload({ key: webAsset.storageKey, body: web.data, contentType: web.mime });

      const thumb = await makeThumbnail(web.data);
      const thumbAsset = await createAsset(db, {
        workspaceId: job.workspaceId,
        roomId: job.roomId,
        kind: "THUMBNAIL",
        mime: thumb.mime,
        sizeBytes: thumb.data.byteLength,
        width: null,
        height: null,
      });
      await deps.upload({ key: thumbAsset.storageKey, body: thumb.data, contentType: thumb.mime });

      outputs.push({
        jobId: job.id,
        assetId: webAsset.id,
        thumbAssetId: thumbAsset.id,
        index: outputs.length,
      });
    }

    if (outputs.length === 0) {
      throw new ProviderError(
        "PROVIDER_EMPTY",
        "The image service returned no images.",
        "transient",
      );
    }

    await db.$transaction(async (tx) => {
      const finishedAt = deps.now();
      const finished = await tx.renderJob.updateMany({
        where: attempt,
        data: {
          status: "SUCCEEDED",
          finishedAt,
          model: result.model,
          errorCode: null,
          errorMessage: null,
        },
      });
      if (finished.count !== 1) return;
      await tx.renderOutput.deleteMany({
        where: { jobId: job.id, job: { workspaceId: job.workspaceId } },
      });
      await tx.asset.updateMany({
        where: {
          workspaceId: job.workspaceId,
          id: { in: outputs.flatMap((output) => [output.assetId, output.thumbAssetId]) },
        },
        data: { confirmedAt: finishedAt },
      });
      await tx.renderOutput.createMany({ data: outputs });
    });
    return "ok";
  } catch (error) {
    const transient = !(error instanceof ProviderError) || error.errorClass === "transient";
    if (transient && !isFinalAttempt) {
      const requeued = await db.renderJob.updateMany({
        where: attempt,
        data: { status: "QUEUED", errorCode: null, errorMessage: null },
      });
      return requeued.count === 1 ? "retry" : "ok";
    }
    await finalizeFailure(errorCode(error), safeMessage(error));
    return "ok";
  }
}

function buildPromptForJob(
  job: {
    kind: "RESTYLE" | "EDIT";
    styleKey: string | null;
    instruction: string | null;
    room: { type: string; project: { keepList: string[]; renterMode: boolean } };
  },
  params: RenderParams,
): string {
  if (job.kind === "EDIT") {
    const base = buildEditPrompt(job.instruction ?? "", job.room.project);
    const budget = BUDGET_TIERS.find((tier) => tier.key === params.budgetTier);
    return [
      base,
      ...(params.includeItems?.length
        ? [roomIncludesPrompt(job.room.type, params.includeItems, "edit")]
        : []),
      ...(params.editTarget
        ? [
            `Edit only the selected masked area (${JSON.stringify(params.editTarget.label)}). The mask contains all selected rectangles. Edit those regions only, including separate selected parts; gaps between them and the rest of the image are protected. Keep positions and scale unless explicitly asked otherwise.`,
          ]
        : []),
      ...(params.notes ? [`Original room notes: ${params.notes}`] : []),
      ...(budget ? [`Budget direction: ${budget.hint}`] : []),
    ].join("\n");
  }
  const style = job.styleKey !== null ? getStyle(job.styleKey) : undefined;
  const base = buildRestylePrompt({
    roomTypeLabel: ROOM_TYPE_LABELS[job.room.type] ?? "room",
    styleLabel: style?.label ?? "Modern",
    styleHint: style?.promptHint ?? "clean lines and a coherent palette",
    keepList: job.room.project.keepList,
    renterMode: job.room.project.renterMode,
  });
  const budget = BUDGET_TIERS.find((tier) => tier.key === params.budgetTier);
  const budgetDirected = budget
    ? `${base}\nBudget direction: ${budget.hint} These are concept visuals, not a price quote.`
    : base;
  const directed = params.stagingItems?.length
    ? `${budgetDirected}\nRequested staging focus: ${params.stagingItems.join(", ")}. Respect the keep-items and renter constraints above.`
    : budgetDirected;
  const withItems = params.includeItems?.length
    ? `${directed}\n${roomIncludesPrompt(job.room.type, params.includeItems)}`
    : directed;
  return params.notes !== undefined && params.notes !== ""
    ? `${withItems}\nAdditional notes: ${params.notes}`
    : withItems;
}

async function createAsset(
  db: Prisma,
  input: {
    workspaceId: string;
    roomId: string | null;
    kind: "RENDER" | "THUMBNAIL";
    mime: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
  },
): Promise<{ id: string; storageKey: string }> {
  const asset = await db.asset.create({
    data: {
      workspaceId: input.workspaceId,
      roomId: input.roomId,
      kind: input.kind,
      storageKey: `pending/${randomUUID()}`,
      mime: input.mime,
      sizeBytes: input.sizeBytes,
      width: input.width,
      height: input.height,
    },
  });
  const storageKey = buildStorageKey({
    workspaceId: input.workspaceId,
    kind: input.kind,
    assetId: asset.id,
    mime: input.mime,
  });
  await db.asset.update({
    where: { id: asset.id, workspaceId: input.workspaceId },
    data: { storageKey },
  });
  return { id: asset.id, storageKey };
}
async function editVariations(
  deps: RenderJobDeps,
  input: {
    source: Buffer;
    mime: string;
    prompts: string[];
    size: ImageSize;
    quality: ImageQuality;
  },
): Promise<EditResult> {
  const results = await Promise.all(
    input.prompts.map((prompt) =>
      deps.provider.edit({
        image: input.source,
        mime: input.mime,
        prompt,
        n: 1,
        size: input.size,
        quality: input.quality,
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      }),
    ),
  );

  return {
    images: results.flatMap((result) => result.images),
    costMicros: results.reduce((sum, result) => sum + result.costMicros, 0),
    model: results[0]?.model ?? deps.provider.name,
  };
}
