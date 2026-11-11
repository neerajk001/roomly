import { expect, it } from "vitest";
import { recordedAnalysisCost } from "./analysis-cost";
it("meters only recognised model rates and valid usage", () => {
  expect(
    recordedAnalysisCost("gpt-5.4-mini", {
      input_tokens: 1000,
      output_tokens: 100,
      input_tokens_details: { cached_tokens: 200 },
    }),
  ).toBe(1065);
  expect(
    recordedAnalysisCost("unknown", { input_tokens: 1000, output_tokens: 100 }),
  ).toBeUndefined();
  for (const usage of [
    null,
    {},
    { input_tokens: -1, output_tokens: 1 },
    { input_tokens: 1, output_tokens: 1, input_tokens_details: { cached_tokens: 2 } },
  ])
    expect(recordedAnalysisCost("gpt-5.4-mini", usage)).toBeUndefined();
});
