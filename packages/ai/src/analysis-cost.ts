import { analysisUsageSchema, miniAnalysisCostMicros } from "@roomdesigner/shared";
export function recordedAnalysisCost(model: string, rawUsage: unknown): number | undefined {
  if (model !== "gpt-5.4-mini" && model !== "gpt-5.4-mini-2026-03-17") return undefined;
  const usage = analysisUsageSchema.safeParse(rawUsage);
  if (!usage.success) return undefined;
  const cached = usage.data.input_tokens_details?.cached_tokens ?? 0;
  if (cached > usage.data.input_tokens) return undefined;
  return miniAnalysisCostMicros(usage.data.input_tokens, usage.data.output_tokens, cached);
}
