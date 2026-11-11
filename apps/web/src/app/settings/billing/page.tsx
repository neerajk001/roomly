import Link from "next/link";
import { z } from "zod";
import { prisma } from "@roomdesigner/db";
import { PLANS, TOP_UPS, SIGNUP_CREDITS, formatMoney } from "@roomdesigner/shared";
import { requireWorkspace } from "@/server/auth/session";
import { getBillingSummary } from "@/server/services/billing";
import { BillingButton } from "@/components/billing/BillingButton";
import { CheckoutStatus } from "@/components/billing/CheckoutStatus";
export const metadata = { title: "Billing & credits" };
export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, workspace, role } = await requireWorkspace();
  const data = await getBillingSummary(prisma, { userId: user.id, workspaceId: workspace.id });
  const query = await searchParams,
    checkout = z.uuid().safeParse(query.checkout);
  const allowed = user.emailVerified && (role === "OWNER" || role === "ADMIN");
  const enabled = allowed && data.configured && !data.reviewRequired;
  return (
    <main className="mx-auto max-w-5xl space-y-8 px-5 py-10">
      <nav aria-label="Billing navigation" className="flex flex-wrap gap-5 text-sm underline">
        <Link href="/settings">Settings</Link>
        <Link href={user.mode === "PRO" ? "/studio" : "/app"}>Back to designs</Link>
      </nav>
      <header>
        <h1 className="text-3xl font-semibold">Billing &amp; credits</h1>
        <p className="mt-2 text-sm text-muted-foreground">{workspace.name}</p>
      </header>
      {checkout.success && <CheckoutStatus key={checkout.data} requestId={checkout.data} />}
      {query.checkout && !checkout.success && (
        <p role="alert">That checkout reference is invalid. Your balance below is unchanged.</p>
      )}
      {query.canceled === "1" && (
        <p role="status">Checkout closed. No new credits have been confirmed.</p>
      )}
      {!data.configured && (
        <p className="rounded-xl border border-border bg-muted p-4 text-sm">
          Paid checkout is being set up. Your current credits and saved designs are available.
        </p>
      )}
      {data.reviewRequired && (
        <p role="alert" className="rounded-xl border border-border p-4">
          A payment adjustment needs manual review. Please contact support. No automatic cash refund
          has been issued.
        </p>
      )}
      {data.paymentFailed && (
        <p role="alert" className="rounded-xl border border-border p-4">
          Your payment did not complete. Manage billing to update your payment method.
          {data.graceEnd
            ? ` Paid access continues until ${data.graceEnd.toLocaleDateString("en-US", { timeZone: "UTC" })}.`
            : " Paid access has paused; your credits and designs are retained."}
        </p>
      )}
      <section className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-border bg-card p-6">
          <h2 className="text-sm text-muted-foreground">Current plan</h2>
          <p className="text-3xl font-semibold">{data.label}</p>
          {data.periodEnd && (
            <p className="text-sm">
              {data.status === "CANCELED" ? "Paid access ends" : "Current period ends"}{" "}
              {data.periodEnd.toLocaleDateString("en-US", { timeZone: "UTC" })}
            </p>
          )}
          {data.hasBillingAccount && (
            <BillingButton disabled={!allowed || !data.configured}>Manage billing</BillingButton>
          )}
          <p className="text-xs text-muted-foreground">
            Cancel renewal in the billing portal. Paid access lasts until the paid period ends;
            remaining credits stay available.
          </p>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-card p-6">
          <h2 className="text-sm text-muted-foreground">Available credits</h2>
          <p className="text-3xl font-semibold">{data.balance} credits</p>
          <p className="text-sm text-muted-foreground">
            Draft: 1 credit per image. Best quality or an edit: 3 credits per image. Three draft
            ideas use 3 credits.
          </p>
          {data.plan !== "FREE" && (
            <BillingButton offer="CREDIT_24" disabled={!enabled}>
              Add {TOP_UPS.CREDIT_24.credits} credits ·{" "}
              {formatMoney(TOP_UPS.CREDIT_24.priceMinor, "USD")}
            </BillingButton>
          )}
          <p className="text-xs text-muted-foreground">
            Credits do not expire. Free accounts receive {SIGNUP_CREDITS} once after verification,
            with no monthly refill.
          </p>
        </div>
      </section>
      {!allowed && (
        <p className="text-sm text-muted-foreground">
          A verified workspace owner or admin can change billing.
        </p>
      )}
      {data.canSubscribe && (
        <section aria-label="Available plans" className="grid gap-5 sm:grid-cols-2">
          {(["HOME_PLUS", "PRO"] as const).map((key) => (
            <div key={key} className="space-y-4 rounded-xl border border-border bg-card p-6">
              <h2 className="text-xl font-semibold">{PLANS[key].label}</h2>
              <p>
                {formatMoney(PLANS[key].priceMinor, "USD")} / month · {PLANS[key].monthlyCredits}{" "}
                credits
              </p>
              <p className="text-sm text-muted-foreground">
                Best quality and no watermark.
                {key === "PRO"
                  ? " Includes clients, briefs, estimates and proposals."
                  : " For your home and rental projects."}
              </p>
              <BillingButton offer={key} disabled={!enabled}>
                Choose {PLANS[key].label}
              </BillingButton>
            </div>
          ))}
        </section>
      )}
      <p className="text-xs text-muted-foreground">
        Prices in USD before tax; checkout shows the total. Plan changes: cancel renewal, then
        choose a new plan after paid access ends. Cash-refund requests are reviewed manually,
        including any credits already used. Failed generation credits are returned automatically.
      </p>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Recent credit activity</h2>
        {data.ledger.length === 0 ? (
          <p className="text-sm text-muted-foreground">No credit activity yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {data.ledger.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                <div>
                  <p className="capitalize">{entry.reason.toLowerCase().replaceAll("_", " ")}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.createdAt.toLocaleDateString("en-US", { timeZone: "UTC" })}
                  </p>
                </div>
                <span className="shrink-0 font-medium">
                  {entry.delta > 0 ? "+" : ""}
                  {entry.delta} credits
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Recent payments</h2>
        {data.payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No payments yet. Receipts will come from the payment provider.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {data.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap justify-between gap-3 p-4 text-sm">
                <div>
                  <p>
                    {payment.offer === "CREDIT_24"
                      ? "Credit top-up"
                      : payment.offer === "PRO"
                        ? "Pro"
                        : "Home Plus"}{" "}
                    · {payment.status === "REVIEW" ? "Under review" : "Paid"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {payment.createdAt.toLocaleDateString("en-US", { timeZone: "UTC" })} ·{" "}
                    {payment.creditsGranted} credits granted
                  </p>
                </div>
                <span>
                  {/^[A-Z]{3}$/.test(payment.currency)
                    ? formatMoney(payment.amountMinor, payment.currency)
                    : "See provider receipt"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
