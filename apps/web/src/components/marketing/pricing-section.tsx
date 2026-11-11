import Link from "next/link";
import { PLANS, SIGNUP_CREDITS, TOP_UPS, formatMoney } from "@roomdesigner/shared";
export function PricingSection() {
  return (
    <section id="pricing" className="border-t border-border bg-background px-5 py-20">
      <div className="mx-auto max-w-5xl">
        <header className="mb-12 text-center">
          <h2 className="text-3xl font-semibold sm:text-4xl">Plans for every type of user.</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Start with {SIGNUP_CREDITS} free credits. Upgrade when you need more.
          </p>
        </header>
        <div className="grid gap-5 md:grid-cols-3">
          {(["FREE", "HOME_PLUS", "PRO"] as const).map((key) => {
            const plan = PLANS[key];
            return (
              <article
                key={key}
                className="flex flex-col gap-5 rounded-xl border border-border bg-card p-6"
              >
                <h3 className="text-lg font-semibold">{plan.label}</h3>
                <p>
                  <span className="text-4xl font-semibold">
                    {formatMoney(plan.priceMinor, plan.currency)}
                  </span>
                  {key !== "FREE" && (
                    <span className="text-sm text-muted-foreground"> / month</span>
                  )}
                </p>
                <ul className="space-y-3 text-sm">
                  <li>
                    {key === "FREE"
                      ? SIGNUP_CREDITS + " credits once after verification"
                      : plan.monthlyCredits + " credits per paid month"}
                  </li>
                  <li>
                    {plan.highQuality ? "Draft and best-quality concepts" : "Draft concept visuals"}
                  </li>
                  <li>{plan.watermark ? "Watermarked images" : "No watermark"}</li>
                  <li>Save, compare and share designs</li>
                  {plan.proTools && <li>Clients, briefs, rate cards, estimates and proposals</li>}
                </ul>
                <Link
                  className="mt-auto rounded-lg bg-foreground px-4 py-3 text-center text-sm font-medium text-background"
                  href={key === "FREE" ? "/sign-up" : "/settings/billing"}
                >
                  {key === "FREE" ? "Start free" : "Choose " + plan.label}
                </Link>
              </article>
            );
          })}
        </div>
        <div className="mt-7 space-y-2 text-center text-sm text-muted-foreground">
          <p>Draft: 1 credit per image. Best quality or an edit: 3 credits per image.</p>
          <p>
            Paid subscribers can add {TOP_UPS.CREDIT_24.credits} credits for{" "}
            {formatMoney(TOP_UPS.CREDIT_24.priceMinor, "USD")}.
          </p>
          <p>USD base prices. Taxes are shown at checkout. Credits do not expire.</p>
          <p>Cancel renewal anytime; paid access continues through the paid period.</p>
        </div>
      </div>
    </section>
  );
}
