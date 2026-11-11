import { z } from "zod";
import {
  designPreferencesSchema,
  diversityReportSchema,
  editTargetSchema,
  roomIncludeItemsSchema,
  roomAssessmentRecordSchema,
} from "@roomdesigner/shared";

export const renderParamsSchema = z
  .object({
    ...designPreferencesSchema.shape,
    roomAssessment: roomAssessmentRecordSchema.optional(),
    renderStage: z.enum(["checking-room", "generating"]).optional(),
    adviceSpendByDay: z.record(z.string(), z.number().int().nonnegative().safe()).optional(),
    analysisCostMicrosByDay: z.record(z.string(), z.number().int().nonnegative().safe()).optional(),
    sourceOutputId: z.string().optional(),
    includeItems: roomIncludeItemsSchema.optional(),
    editTarget: editTargetSchema.optional(),
    sourceDirectionLabel: z.string().optional(),
    conceptPlanVersion: z.literal(1).optional(),
    diversityRetryUsed: z.boolean().optional(),
    diversityReport: diversityReportSchema.optional(),
    providerQuality: z.enum(["low", "medium", "high"]),
    size: z.enum(["1024x1024", "1536x1024", "1024x1536", "auto"]),
    notes: z.string().max(300).optional(),
    stagingItems: z
      .array(
        z.enum([
          "sofa",
          "dining-table",
          "rug",
          "flooring",
          "curtains",
          "plants",
          "art",
          "lighting",
          "storage",
        ]),
      )
      .max(9)
      .optional(),
  })
  .refine(
    (value) => designPreferencesSchema.safeParse(value).success,
    "Invalid design preferences.",
  );

export type RenderParams = z.infer<typeof renderParamsSchema>;
