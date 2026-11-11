"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
const statusSchema = z.object({
  status: z.enum(["CREATING", "PENDING", "PAID", "FAILED", "REVIEW"]),
  expired: z.boolean(),
});
export function CheckoutStatus({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [retry, setRetry] = useState(0);
  const [message, setMessage] = useState("Checking your payment…");
  const [canRetry, setCanRetry] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    async function check() {
      try {
        const response = await fetch(`/api/billing/checkouts/${encodeURIComponent(requestId)}`, {
          cache: "no-store",
          signal: abort.signal,
        });
        if (!response.ok) throw new Error("Unavailable");
        const value = statusSchema.parse(await response.json());
        if (abort.signal.aborted) return;
        if (value.status === "PAID") {
          setMessage("Payment confirmed. Your plan and credits are updated.");
          router.refresh();
          return;
        }
        if (value.status === "REVIEW") {
          setMessage("Your payment needs manual review. Please contact support.");
          return;
        }
        if (value.status === "FAILED" || value.expired) {
          setMessage("This checkout did not complete. No new credits were granted.");
          return;
        }
        if (++attempts >= 30) {
          setMessage(
            "Still waiting for payment confirmation. You can check again; please avoid paying twice.",
          );
          setCanRetry(true);
          return;
        }
        setMessage("Waiting for payment confirmation. You can leave this page and return later.");
        timer = setTimeout(check, 2000);
      } catch {
        if (!abort.signal.aborted) {
          setMessage(
            "We couldn’t check this payment. Your designs are saved. Check again in a moment.",
          );
          setCanRetry(true);
        }
      }
    }
    void check();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [requestId, retry, router]);
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <p role="status">{message}</p>
      {canRetry && (
        <button
          className="mt-3 text-sm underline"
          onClick={() => {
            setCanRetry(false);
            setMessage("Checking your payment…");
            setRetry((value) => value + 1);
          }}
        >
          Check again
        </button>
      )}
    </section>
  );
}
