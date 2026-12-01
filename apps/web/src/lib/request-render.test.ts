import { afterEach, expect, it, vi } from "vitest";
const { submit } = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock("../server/actions/renders", () => ({ createRenderAction: submit }));
import { requestRender } from "./request-render";

afterEach(() => submit.mockReset());
it("returns confirmed jobs and actionable server errors", async () => {
  submit.mockResolvedValueOnce({ jobId: "job", creditsCharged: 3 });
  await expect(requestRender(new FormData())).resolves.toEqual({ jobId: "job", creditsCharged: 3 });
  submit.mockResolvedValueOnce({ error: "Not enough credits." });
  await expect(requestRender(new FormData())).resolves.toEqual({ error: "Not enough credits." });
});
it("retries a dropped or malformed response with the same submission key", async () => {
  for (const response of [new Error("private transport detail"), {}]) {
    submit.mockReset();
    if (response instanceof Error) submit.mockRejectedValue(response);
    else submit.mockResolvedValue(response);
    const result = await requestRender(new FormData());
    expect(result.error).toContain("Check design history");
    expect(result.error).not.toContain("private");
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[0]?.[1].get("requestId")).toBe(
      submit.mock.calls[1]?.[1].get("requestId"),
    );
  }
});

it("reuses an unresolved key on manual retry and clears it after a response", async () => {
  const send = () => {
    const form = new FormData();
    form.set("roomId", "unresolved-test");
    return requestRender(form);
  };
  submit.mockRejectedValue(new Error("connection dropped"));
  await send();
  const key = submit.mock.calls[0]?.[1].get("requestId");
  submit.mockResolvedValue({ jobId: "job" });
  await expect(send()).resolves.toMatchObject({ jobId: "job" });
  expect(submit.mock.calls[2]?.[1].get("requestId")).toBe(key);
  await send();
  expect(submit.mock.calls[3]?.[1].get("requestId")).not.toBe(key);
});
