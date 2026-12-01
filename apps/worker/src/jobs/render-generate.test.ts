import { createFakeProvider, ProviderError, type ImageProvider } from "@roomdesigner/ai";
import { prisma } from "@roomdesigner/db";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { createDemoRoomAssessmentProvider } from "@roomdesigner/ai";
import { processRenderJob, type RenderJobDeps } from "./render-generate";
import { claimDiversityRetry, recordDiversityResult } from "./diversity-retry";
import { dispatchPendingRenders, recoverStuckJobs } from "./recover-stuck";

interface Fixture {
  workspaceId: string;
  jobId: string;
  userIds: string[];
  projectId: string;
}

async function createFixture(creditsCharged = 4): Promise<Fixture> {
  const suffix = crypto.randomUUID();
  const user = await prisma.user.create({
    data: {
      id: crypto.randomUUID(),
      name: "Worker Test",
      email: `worker-${suffix}@example.test`,
      emailVerified: true,
    },
  });
  const workspace = await prisma.workspace.create({
    data: { name: "Worker WS", ownerId: user.id },
  });
  const project = await prisma.project.create({
    data: { workspaceId: workspace.id, name: "Worker project" },
  });
  const room = await prisma.room.create({
    data: {
      projectId: project.id,
      name: "Worker room",
      type: "LIVING_ROOM",
      widthMm: 4000,
      lengthMm: 5000,
      heightMm: 2700,
    },
  });
  const asset = await prisma.asset.create({
    data: {
      workspaceId: workspace.id,
      roomId: room.id,
      kind: "ORIGINAL_PHOTO",
      storageKey: `test/${suffix}/source.jpg`,
      mime: "image/jpeg",
      sizeBytes: 100,
      width: 800,
      height: 600,
      confirmedAt: new Date(),
    },
  });
  const job = await prisma.renderJob.create({
    data: {
      workspaceId: workspace.id,
      roomId: room.id,
      kind: "RESTYLE",
      status: "QUEUED",
      styleKey: "modern",
      params: { providerQuality: "medium", size: "1024x1024" },
      sourceAssetId: asset.id,
      variations: 4,
      provider: "test",
      creditsCharged,
    },
  });
  await prisma.creditLedger.createMany({
    data: [
      {
        workspaceId: workspace.id,
        delta: creditsCharged,
        reason: "ADJUSTMENT",
        refId: `seed-${job.id}`,
      },
      {
        workspaceId: workspace.id,
        delta: -creditsCharged,
        reason: "RENDER_RESERVE",
        refId: job.id,
      },
    ],
  });
  return { workspaceId: workspace.id, jobId: job.id, userIds: [user.id], projectId: project.id };
}

async function cleanup(fixture: Fixture): Promise<void> {
  await prisma.renderOutput.deleteMany({ where: { job: { workspaceId: fixture.workspaceId } } });
  await prisma.renderJob.deleteMany({ where: { workspaceId: fixture.workspaceId } });
  await prisma.creditLedger.deleteMany({ where: { workspaceId: fixture.workspaceId } });
  await prisma.asset.deleteMany({ where: { workspaceId: fixture.workspaceId } });
  await prisma.room.deleteMany({ where: { project: { workspaceId: fixture.workspaceId } } });
  await prisma.project.deleteMany({ where: { workspaceId: fixture.workspaceId } });
  await prisma.workspaceMember.deleteMany({ where: { workspaceId: fixture.workspaceId } });
  await prisma.workspace.deleteMany({ where: { id: fixture.workspaceId } });
  await prisma.user.deleteMany({ where: { id: { in: fixture.userIds } } });
}

const TINY_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==",
  "base64",
);

function depsWith(provider: ImageProvider, uploads: string[] = []): RenderJobDeps {
  return {
    db: prisma,
    provider,
    download: async () => TINY_JPEG,
    upload: async (input) => {
      uploads.push(input.key);
    },
    now: () => new Date(),
  };
}

const transientProvider: ImageProvider = {
  name: "fake",
  edit: async () => {
    throw new ProviderError("PROVIDER_UNAVAILABLE", "busy", "transient");
  },
};

const permanentProvider: ImageProvider = {
  name: "fake",
  edit: async () => {
    throw new ProviderError("MODERATION", "Blocked by the provider.", "permanent");
  },
};

async function refundCount(jobId: string): Promise<number> {
  return prisma.creditLedger.count({ where: { reason: "RENDER_REFUND", refId: jobId } });
}

async function balance(workspaceId: string): Promise<number> {
  const aggregate = await prisma.creditLedger.aggregate({
    where: { workspaceId },
    _sum: { delta: true },
  });
  return aggregate._sum.delta ?? 0;
}

describe("processRenderJob", () => {
  it("re-dispatches an unacknowledged job with the same message ID and refunds it once if it never runs", async () => {
    const fixture = await createFixture();
    const where = { id: fixture.jobId, workspaceId: fixture.workspaceId };
    const queueSchema = "pgboss_test_" + crypto.randomUUID().replaceAll("-", "");
    const queueMessageId = crypto.randomUUID();
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("acknowledgement lost"))
      .mockResolvedValueOnce(null); // pg-boss found the original message ID
    const now = new Date();
    try {
      await prisma.renderJob.update({
        where,
        data: { queueSchema, queueMessageId, createdAt: new Date(now.getTime() - 61 * 60_000) },
      });
      const deps = { db: prisma, queueSchema, send };
      await expect(
        dispatchPendingRenders({ ...deps, queueSchema: "other_test_queue" }),
      ).resolves.toEqual({ dispatched: 0, failed: 0 });
      await expect(dispatchPendingRenders(deps)).resolves.toEqual({ dispatched: 0, failed: 1 });
      expect(await prisma.renderJob.findFirst({ where })).toMatchObject({ dispatchedAt: null });
      await expect(dispatchPendingRenders(deps)).resolves.toEqual({ dispatched: 1, failed: 0 });
      await expect(dispatchPendingRenders(deps)).resolves.toEqual({ dispatched: 0, failed: 0 });
      expect(send.mock.calls).toEqual(
        Array(2).fill([
          {
            jobId: fixture.jobId,
            workspaceId: fixture.workspaceId,
            messageId: queueMessageId,
          },
        ]),
      );
      const counts = await Promise.all([
        recoverStuckJobs({ db: prisma, now, queueSchema }),
        recoverStuckJobs({ db: prisma, now, queueSchema }),
      ]);
      expect(counts.sort()).toEqual([0, 1]);
      expect(await prisma.renderJob.findFirst({ where })).toMatchObject({
        status: "FAILED",
        errorCode: "QUEUE_TIMEOUT",
      });
      expect(await refundCount(fixture.jobId)).toBe(1);
      expect(await balance(fixture.workspaceId)).toBe(4);
    } finally {
      await cleanup(fixture);
    }
  });

  it("keeps a recovered job failed when its original worker completes uploads late", async () => {
    const fixture = await createFixture(1);
    const where = { id: fixture.jobId, workspaceId: fixture.workspaceId };
    const queueSchema = "pgboss_test_" + crypto.randomUUID().replaceAll("-", "");
    const startedAt = new Date();
    const recoveryAt = new Date(startedAt.getTime() + 11 * 60_000);
    try {
      await prisma.renderJob.update({ where, data: { queueSchema, variations: 1 } });
      const deps = depsWith(createFakeProvider());
      let uploads = 0;
      await expect(
        processRenderJob(
          {
            ...deps,
            now: () => startedAt,
            async upload() {
              uploads++;
              if (uploads === 2)
                await expect(
                  recoverStuckJobs({ db: prisma, now: recoveryAt, queueSchema }),
                ).resolves.toBe(1);
            },
          },
          {
            jobId: fixture.jobId,
            workspaceId: fixture.workspaceId,
            queueSchema,
            retryCount: 0,
            retryLimit: 2,
          },
        ),
      ).resolves.toBe("ok");
      expect(uploads).toBe(2);
      expect(
        await prisma.renderJob.findFirst({
          where,
          include: { outputs: true },
        }),
      ).toMatchObject({ status: "FAILED", errorCode: "STUCK", outputs: [] });
      expect(
        await prisma.asset.count({
          where: {
            workspaceId: fixture.workspaceId,
            kind: { in: ["RENDER", "THUMBNAIL"] },
            confirmedAt: null,
          },
        }),
      ).toBe(2);
      expect(await refundCount(fixture.jobId)).toBe(1);
    } finally {
      await cleanup(fixture);
    }
  });
  it("generates a partial room view with uncertain fit while preserving visible-space constraints", async () => {
    const fixture = await createFixture(1);
    const fake = createFakeProvider();
    const edit = vi.fn(fake.edit);
    const assessor = createDemoRoomAssessmentProvider();
    const original = assessor.assess;
    assessor.assess = async (input) => ({
      ...(await original(input)),
      confidence: "low",
      boundariesVisible: false,
      floorVisible: false,
      fixedFeatures: [],
      layoutGuidance: [],
      limitations: ["The photo shows only part of the room."],
      items: input.context.requestedItems.map((item) => ({
        key: item.key,
        fit: "uncertain",
        footprint: "Choose a compact sofa; exact scale is unknown.",
        placement: "Along the visible wall, preserving the existing room size.",
      })),
    });
    try {
      await prisma.renderJob.update({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
        data: {
          variations: 1,
          params: { providerQuality: "low", size: "1024x1024", includeItems: ["sofa"] },
        },
      });
      await processRenderJob(
        { ...depsWith({ name: "fake", edit }), assessor },
        { jobId: fixture.jobId, retryCount: 0, retryLimit: 0 },
      );
      const job = await prisma.renderJob.findFirstOrThrow({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
        include: { outputs: true },
      });
      expect(job.status).toBe("SUCCEEDED");
      expect(job.outputs).toHaveLength(1);
      expect(edit).toHaveBeenCalledTimes(1);
      expect(edit.mock.calls[0]?.[0].prompt).toContain("Design only the visible space");
      expect(edit.mock.calls[0]?.[0].prompt).toContain("exact scale is unknown");
      expect(await refundCount(fixture.jobId)).toBe(0);
    } finally {
      await cleanup(fixture);
    }
  });
  it("stops insufficient photos and impossible furniture before generation and refunds once", async () => {
    for (const blocked of ["needs-photo", "review-items"] as const) {
      const fixture = await createFixture(3);
      const edit = vi.fn(createFakeProvider().edit);
      const assessor = createDemoRoomAssessmentProvider();
      const original = assessor.assess;
      assessor.assess = async (input) => ({
        ...(await original(input)),
        decision: blocked,
        confidence: blocked === "needs-photo" ? "low" : "high",
        nextStep: "Review your room photo and choices.",
        items: input.context.requestedItems.map((item) => ({
          key: item.key,
          fit: blocked === "review-items" ? ("cannot-fit" as const) : ("uncertain" as const),
          footprint: "This item cannot be placed reliably in the visible space.",
          placement: "Keep the door approach clear.",
        })),
      });
      try {
        await prisma.renderJob.update({
          where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
          data: {
            variations: 3,
            params: { providerQuality: "low", size: "1024x1024", includeItems: ["sofa"] },
          },
        });
        const deps = { ...depsWith({ name: "fake", edit }), assessor };
        await processRenderJob(deps, { jobId: fixture.jobId, retryCount: 0, retryLimit: 2 });
        await processRenderJob(deps, { jobId: fixture.jobId, retryCount: 1, retryLimit: 2 });
        const job = await prisma.renderJob.findFirstOrThrow({
          where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
          include: { outputs: true },
        });
        expect(job.status).toBe("FAILED");
        expect(job.errorCode).toBe(
          blocked === "needs-photo" ? "ROOM_PHOTO_INSUFFICIENT" : "ROOM_ITEMS_DONT_FIT",
        );
        expect(job.outputs).toHaveLength(0);
        expect(edit).not.toHaveBeenCalled();
        expect(await balance(fixture.workspaceId)).toBe(3);
        expect(await refundCount(fixture.jobId)).toBe(1);
      } finally {
        await cleanup(fixture);
      }
    }
  });
  it("allows only one concurrent worker to assess and generate a job", async () => {
    const fixture = await createFixture();
    const fake = createFakeProvider();
    const edit = vi.fn(fake.edit);
    const assessor = createDemoRoomAssessmentProvider();
    const assess = vi.fn(assessor.assess);
    try {
      const deps = { ...depsWith({ name: "fake", edit }), assessor: { ...assessor, assess } };
      await Promise.all(
        [1, 2].map(() =>
          processRenderJob(deps, { jobId: fixture.jobId, retryCount: 0, retryLimit: 0 }),
        ),
      );
      expect(assess).toHaveBeenCalledTimes(1);
      expect(edit).toHaveBeenCalledTimes(4);
    } finally {
      await cleanup(fixture);
    }
  });
  it("sends an aligned mask and preserves protected pixels in a targeted edit", async () => {
    const fixture = await createFixture(3);
    const editTarget = {
      label: "Selected areas",
      region: { left: 200, top: 250, right: 600, bottom: 750 },
      additionalRegions: [{ left: 700, top: 100, right: 900, bottom: 300 }],
    };
    const source = await sharp({
      create: { width: 100, height: 80, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    const generated = await sharp({
      create: { width: 100, height: 80, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer();
    const uploaded = new Map<string, Buffer>();
    let calls = 0;
    const provider: ImageProvider = {
      name: "fake",
      edit: async (input) => {
        calls++;
        expect(input.mask).toBeDefined();
        expect(input.mime).toBe("image/png");
        expect(input.size).toBe("auto");
        expect(input.prompt).toContain("selected masked area");
        const mask = await sharp(input.mask).metadata();
        expect([mask.width, mask.height]).toEqual([100, 80]);
        return { images: [{ data: generated, mime: "image/png" }], costMicros: 0, model: "fake" };
      },
    };
    try {
      await prisma.renderJob.update({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
        data: {
          kind: "EDIT",
          variations: 1,
          instruction: "Make the sofa blue",
          params: {
            providerQuality: "high",
            size: "auto",
            sourceOutputId: "authorized-by-service",
            editTarget,
          },
        },
      });
      const outcome = await processRenderJob(
        {
          db: prisma,
          provider,
          download: async () => source,
          upload: async ({ key, body }) => {
            uploaded.set(key, body);
          },
          now: () => new Date(),
        },
        { jobId: fixture.jobId, retryCount: 0, retryLimit: 0 },
      );
      expect(outcome).toBe("ok");
      expect(calls).toBe(1);
      const output = await prisma.renderOutput.findFirstOrThrow({
        where: { jobId: fixture.jobId, job: { workspaceId: fixture.workspaceId } },
        include: { asset: true },
      });
      expect(output.asset.mime).toBe("image/png");
      expect([output.asset.width, output.asset.height]).toEqual([100, 80]);
      const stored = uploaded.get(output.asset.storageKey);
      expect(stored).toBeDefined();
      const pixels = await sharp(stored).removeAlpha().raw().toBuffer();
      expect([...pixels.subarray(0, 3)]).toEqual([255, 0, 0]);
      expect([...pixels.subarray((10 * 100 + 75) * 3, (10 * 100 + 75) * 3 + 3)]).toEqual([
        0, 0, 255,
      ]);
      expect([...pixels.subarray((30 * 100 + 65) * 3, (30 * 100 + 65) * 3 + 3)]).toEqual([
        255, 0, 0,
      ]);
      expect([...pixels.subarray((30 * 100 + 30) * 3, (30 * 100 + 30) * 3 + 3)]).toEqual([
        0, 0, 255,
      ]);
    } finally {
      await cleanup(fixture);
    }
  });
  it("claims only one diversity retry across concurrent workers and respects spend headroom", async () => {
    const fixture = await createFixture();
    const params = {
      providerQuality: "low" as const,
      size: "1024x1024" as const,
      diversityRetryUsed: false,
    };
    const claim = {
      jobId: fixture.jobId,
      workspaceId: fixture.workspaceId,
      params,
      initialCostMicros: 0,
      limitMicros: 1_000_000_000,
    };
    try {
      await prisma.renderJob.update({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
        data: { status: "RUNNING", params },
      });
      expect(
        await claimDiversityRetry(prisma, { ...claim, workspaceId: "another-workspace" }),
      ).toBe(false);
      expect(await claimDiversityRetry(prisma, { ...claim, limitMicros: 1 })).toBe(false);
      const results = await Promise.all([
        claimDiversityRetry(prisma, claim),
        claimDiversityRetry(prisma, claim),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      await recordDiversityResult(prisma, {
        jobId: fixture.jobId,
        workspaceId: fixture.workspaceId,
        extraCostMicros: 120,
        report: { similarConcepts: true, retryUsed: false },
      });
      expect(await claimDiversityRetry(prisma, claim)).toBe(false);
      const job = await prisma.renderJob.findFirstOrThrow({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
      });
      expect(job.params).toMatchObject({ diversityRetryUsed: true });
      expect(job.params).toMatchObject({
        diversityReport: { similarConcepts: true, retryUsed: true },
      });
      expect(job.costMicros).toBe(120);
    } finally {
      await cleanup(fixture);
    }
  }, 90_000);

  it("uses every selected style while preserving notes, room constraints and budget", async () => {
    const fixture = await createFixture();
    const prompts: string[] = [];
    const fake = createFakeProvider();
    try {
      await prisma.project.update({
        where: { id: fixture.projectId, workspaceId: fixture.workspaceId },
        data: { keepList: ["Sofa"], renterMode: true },
      });
      await prisma.renderJob.update({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
        data: {
          variations: 3,
          styleKey: "indian-minimal",
          params: {
            providerQuality: "low",
            size: "1024x1024",
            traditionKey: "india",
            styleKeys: ["indian-minimal", "indian-craft", "indian-heritage"],
            budgetTier: "budget",
            notes: "Leave space for reading",
            includeItems: ["sofa", "floor-lamp"],
            stagingItems: ["lighting", "storage"],
          },
        },
      });
      const provider: ImageProvider = {
        name: "fake",
        edit: async (input) => {
          expect(input.image).toEqual(TINY_JPEG);
          prompts.push(input.prompt);
          return fake.edit(input);
        },
      };
      expect(
        await processRenderJob(depsWith(provider), {
          jobId: fixture.jobId,
          retryCount: 0,
          retryLimit: 0,
        }),
      ).toBe("ok");
      expect(prompts).toHaveLength(3);
      for (const [index, label] of [
        "Indian minimal",
        "Indian craft",
        "Indian heritage",
      ].entries()) {
        expect(prompts[index]).toContain(label);
        expect(prompts[index]).toContain("Sofa");
        expect(prompts[index]).toContain("Leave space for reading");
        expect(prompts[index]).toContain("affordable off-the-shelf");
        expect(prompts[index]).toContain("lighting, storage");
        expect(prompts[index]).toContain(
          "Include these requested item categories in every concept: Sofa, Floor lamp",
        );
        expect(prompts[index]).toContain("avoid overcrowding");
      }
      const job = await prisma.renderJob.findFirstOrThrow({
        where: { id: fixture.jobId, workspaceId: fixture.workspaceId },
        include: { outputs: true },
      });
      expect(job.status).toBe("SUCCEEDED");
      expect(job.outputs).toHaveLength(3);
    } finally {
      await cleanup(fixture);
    }
  }, 90_000);

  it("succeeds with the fake provider and creates 4 outputs", async () => {
    const fixture = await createFixture();
    const uploads: string[] = [];
    try {
      const outcome = await processRenderJob(depsWith(createFakeProvider(), uploads), {
        jobId: fixture.jobId,
        retryCount: 0,
        retryLimit: 2,
      });
      expect(outcome).toBe("ok");

      const job = await prisma.renderJob.findUniqueOrThrow({
        where: { id: fixture.jobId },
        include: { outputs: true },
      });
      expect(job.status).toBe("SUCCEEDED");
      expect(job.outputs).toHaveLength(4);
      expect(job.outputs.every((output) => output.thumbAssetId !== null)).toBe(true);
      expect(job.attempts).toBe(1);
      expect(job.costMicros).toBe(0);
      expect(job.model).toBe("fake");
      expect(uploads).toHaveLength(8);
      expect(await balance(fixture.workspaceId)).toBe(0);
      expect(await refundCount(fixture.jobId)).toBe(0);
    } finally {
      await cleanup(fixture);
    }
  });

  it("returns retry for a transient error before the last attempt", async () => {
    const fixture = await createFixture();
    try {
      const outcome = await processRenderJob(depsWith(transientProvider), {
        jobId: fixture.jobId,
        retryCount: 0,
        retryLimit: 2,
      });
      expect(outcome).toBe("retry");
      const job = await prisma.renderJob.findUniqueOrThrow({ where: { id: fixture.jobId } });
      expect(job.status).toBe("QUEUED");
      expect(job.attempts).toBe(1);
      expect(await refundCount(fixture.jobId)).toBe(0);

      // A retry can still succeed.
      const retryOutcome = await processRenderJob(depsWith(createFakeProvider()), {
        jobId: fixture.jobId,
        retryCount: 1,
        retryLimit: 2,
      });
      expect(retryOutcome).toBe("ok");
      const succeeded = await prisma.renderJob.findUniqueOrThrow({
        where: { id: fixture.jobId },
        include: { outputs: true },
      });
      expect(succeeded.status).toBe("SUCCEEDED");
      expect(succeeded.outputs).toHaveLength(4);
      expect(succeeded.attempts).toBe(2);
    } finally {
      await cleanup(fixture);
    }
  });

  it("fails permanently and refunds exactly once", async () => {
    const fixture = await createFixture();
    try {
      const outcome = await processRenderJob(depsWith(permanentProvider), {
        jobId: fixture.jobId,
        retryCount: 0,
        retryLimit: 2,
      });
      expect(outcome).toBe("ok");
      const job = await prisma.renderJob.findUniqueOrThrow({ where: { id: fixture.jobId } });
      expect(job.status).toBe("FAILED");
      expect(job.errorCode).toBe("MODERATION");
      expect(await refundCount(fixture.jobId)).toBe(1);
      expect(await balance(fixture.workspaceId)).toBe(4);

      // Terminal jobs exit without a second refund.
      await processRenderJob(depsWith(permanentProvider), {
        jobId: fixture.jobId,
        retryCount: 2,
        retryLimit: 2,
      });
      expect(await refundCount(fixture.jobId)).toBe(1);
    } finally {
      await cleanup(fixture);
    }
  });

  it("fails and refunds when the last transient attempt fails", async () => {
    const fixture = await createFixture();
    try {
      const outcome = await processRenderJob(depsWith(transientProvider), {
        jobId: fixture.jobId,
        retryCount: 2,
        retryLimit: 2,
      });
      expect(outcome).toBe("ok");
      const job = await prisma.renderJob.findUniqueOrThrow({ where: { id: fixture.jobId } });
      expect(job.status).toBe("FAILED");
      expect(await refundCount(fixture.jobId)).toBe(1);
      expect(await balance(fixture.workspaceId)).toBe(4);
    } finally {
      await cleanup(fixture);
    }
  });
});
