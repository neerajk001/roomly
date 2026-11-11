import { z } from "zod";
export const analysisUsageSchema = z.object({
  input_tokens: z.number().int().nonnegative().safe(),
  output_tokens: z.number().int().nonnegative().safe(),
  input_tokens_details: z
    .object({ cached_tokens: z.number().int().nonnegative().safe() })
    .optional(),
});
