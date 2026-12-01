import { z } from "zod";
import { createRenderAction, type RenderFormState } from "../server/actions/renders";

const resultSchema = z
  .object({
    error: z.string().min(1).optional(),
    jobId: z.string().min(1).optional(),
    creditsCharged: z.number().int().nonnegative().optional(),
  })
  .refine((result) => Boolean(result.error || result.jobId));

const pendingRequests = new Map<string, string>();

/** Repeat an ambiguous submission once with the same server-side idempotency key. */
export async function requestRender(formData: FormData): Promise<RenderFormState> {
  const signature = JSON.stringify([...formData].filter(([key]) => key !== "requestId").sort());
  const supplied = formData.get("requestId");
  const requestId =
    typeof supplied === "string"
      ? supplied
      : (pendingRequests.get(signature) ?? crypto.randomUUID());
  pendingRequests.set(signature, requestId);
  if (pendingRequests.size > 20) {
    const oldest = pendingRequests.keys().next().value;
    if (oldest !== undefined) pendingRequests.delete(oldest);
  }
  formData.set("requestId", requestId);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = resultSchema.parse(await createRenderAction({}, formData));
      if (pendingRequests.get(signature) === requestId) pendingRequests.delete(signature);
      return result;
    } catch {
      // A lost response may mean the mutation committed already.
    }
  }
  return {
    error:
      "We couldn’t confirm this request. Your draft is still here. Check design history before trying again.",
  };
}
