import { prisma } from "@roomdesigner/db";
import { PLANS, type PlanKey } from "@roomdesigner/shared";
import { z } from "zod";
// Shared re-exports keep the worker within its existing package dependencies.
import { averageCostMicros, billingMargin } from "@roomdesigner/shared";

const argsSchema = z
  .object({ all: z.boolean(), workspaceId: z.string().min(1).optional() })
  .refine((v) => v.all !== Boolean(v.workspaceId), "Use --all-workspaces or --workspace=ID.");
const metadataSchema = z.object({
  providerQuality: z.string().optional(),
  adviceSpendByDay: z.record(z.string(), z.number().int().nonnegative()).optional(),
  analysisCostMicrosByDay: z.record(z.string(), z.number().int().nonnegative()).optional(),
});
type Group = {
  jobs: number;
  outputs: number;
  creditsReserved: number;
  imageCostMicros: number;
  analysisAllowanceMicros: number;
  recordedAnalysisCostMicros: number;
  jobsWithAnalysisButNoActualCost: number;
};
const empty = (): Group => ({
  jobs: 0,
  outputs: 0,
  creditsReserved: 0,
  imageCostMicros: 0,
  analysisAllowanceMicros: 0,
  recordedAnalysisCostMicros: 0,
  jobsWithAnalysisButNoActualCost: 0,
});
async function main() {
  const args = process.argv.slice(2).filter((v) => v !== "--");
  if (args.some((v) => v !== "--all-workspaces" && !v.startsWith("--workspace=")))
    throw new Error("Unknown report option.");
  const options = argsSchema.parse({
    all: args.includes("--all-workspaces"),
    workspaceId: args.find((v) => v.startsWith("--workspace="))?.slice(12),
  });
  // Administrative CLI only. No public route; all child reads use an explicit tenant scope.
  const workspaces = await prisma.workspace.findMany({
    where: options.workspaceId ? { id: options.workspaceId } : {},
    select: { id: true },
  });
  if (options.workspaceId && workspaces.length === 0) throw new Error("Workspace not found.");
  const overall = empty();
  const results = [];
  for (const workspace of workspaces) {
    const jobs = await prisma.renderJob.findMany({
      where: {
        workspaceId: workspace.id,
        provider: "openai",
        OR: [{ model: null }, { model: { not: "fake" } }],
      },
      select: {
        kind: true,
        status: true,
        model: true,
        costMicros: true,
        creditsCharged: true,
        params: true,
        _count: { select: { outputs: true } },
      },
    });
    const ledger = await prisma.creditLedger.groupBy({
      by: ["reason"],
      where: { workspaceId: workspace.id },
      _sum: { delta: true },
    });
    const subscription = await prisma.subscription.findUnique({
      where: { workspaceId: workspace.id },
      select: { plan: true, status: true },
    });
    const groups: Record<string, Group> = {};
    for (const job of jobs) {
      const meta = metadataSchema.parse(job.params);
      const key = [
        job.status,
        job.kind,
        meta.providerQuality ?? "unknown",
        job.model ?? "unrecorded",
      ].join("/");
      const group = (groups[key] ??= empty());
      const allowance = Object.values(meta.adviceSpendByDay ?? {}).reduce((a, b) => a + b, 0);
      const actual = Object.values(meta.analysisCostMicrosByDay ?? {}).reduce((a, b) => a + b, 0);
      const values: Group = {
        jobs: 1,
        outputs: job._count.outputs,
        creditsReserved: job.creditsCharged,
        imageCostMicros: job.costMicros,
        analysisAllowanceMicros: allowance,
        recordedAnalysisCostMicros: actual,
        jobsWithAnalysisButNoActualCost: allowance > 0 && !meta.analysisCostMicrosByDay ? 1 : 0,
      };
      for (const k of Object.keys(values) as (keyof Group)[]) {
        group[k] += values[k];
        overall[k] += values[k];
      }
    }
    results.push({
      workspaceId: workspace.id,
      groups: Object.fromEntries(
        Object.entries(groups).map(([key, value]) => [
          key,
          {
            ...value,
            averageImageCostPerJobMicros: averageCostMicros(value.imageCostMicros, value.jobs),
            averageImageCostPerOutputMicros: averageCostMicros(
              value.imageCostMicros,
              value.outputs,
            ),
          },
        ]),
      ),
      ledger: ledger.map((row) => ({ reason: row.reason, delta: row._sum.delta ?? 0 })),
      subscription,
    });
  }
  const projections = (["HOME_PLUS", "PRO"] as PlanKey[]).map((key) => ({
    plan: key,
    ...billingMargin({
      priceMinor: PLANS[key].priceMinor,
      credits: PLANS[key].monthlyCredits,
      costMicrosPerCredit: 100000,
      feeBps: 600,
      feeFixedMinor: 50,
      taxBps: 2000,
    }),
  }));
  process.stdout.write(
    JSON.stringify(
      {
        assumptions:
          "USD cents/micros; projections use $0.10/credit, 6%+$0.50 fees, hypothetical 20% tax-inclusive prices and full credit use. Not actual revenue or net profit. Analysis allowances are NOT measured costs; missing actual usage remains unknown. Image costs are recorded estimates and may omit failed-attempt usage.",
        overall,
        workspaces: results,
        projections,
      },
      null,
      2,
    ) + "\n",
  );
}
main()
  .catch(() => {
    process.stderr.write(
      "Cost report failed. Check CLI options and database configuration; no data was changed.\n",
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
