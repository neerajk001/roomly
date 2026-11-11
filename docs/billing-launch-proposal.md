# Billing and launch proposal — 2026-11-11

Research for an India-based business selling worldwide. Recommendations only;
G4/G5 in [V5](spec/phases/v5-billing.md) remain unapproved. No live billing or
deployment is enabled. V4 manual/fidelity review remains open.

## Existing implementation and gaps

- `packages/billing` is an empty stub. Subscription/WebhookEvent/CreditLedger
  models exist, along with integer credit reservations and idempotent refunds.
- A draft image costs 1 credit; a high-quality image/edit costs 3. The initial
  Home request generates three concepts and therefore costs 3 credits.
- Signup default is 3 credits, but the current ignored local `.env` grants 12.
  Marketing advertises 10, then 100/300/1000 credits at unvalidated prices.
  Unify runtime, typed plans, checkout, pricing and FAQ before accepting payments.
- Studio mode currently returns PAID in the plan helper without a subscription.
  V5 must enforce paid features on the server by entitlement, never by UI mode.
- Recorded costs are useful pilot data, not provider invoice reconciliation.
  Actual analysis usage/cost is not recorded: adviceSpendByDay stores a
  conservative allowance, including failed attempts. Failed image attempts and
  usage completeness also need reconciliation before a production margin claim.

## Provider comparison

| Provider | Published baseline | Fit and caveats |
| --- | --- | --- |
| [Dodo](https://dodopayments.com/pricing) | US cards/wallets 4% + $0.40; +1.5% outside-US methods; +0.5% subscriptions | Recommended shortlist leader for explicit AI credit products. MoR tax handling; no fixed costs. Recurring international cards can be 6% + $0.40 before optional services. |
| [Paddle](https://www.paddle.com/pricing) | 5% + $0.50 per checkout, no monthly fee | Strong alternative for global SaaS billing and indirect-tax handling. Fixed fee penalises tiny orders. Seller/product approval required; confirm AI usage allowances/top-ups against AUP rather than treating them as stored money. |
| [Razorpay](https://razorpay.com/pricing/) | Standard domestic gateway 2% + GST, no setup/AMC | Good India-focused alternative. International/recurring charges differ; [subscriptions](https://razorpay.com/blog/razorpay-payment-gateway-pricing-explained) publish an additional 0.99%. Gateway integration leaves broader seller tax obligations with the business. |
| [Cashfree](https://www.cashfree.com/payment-gateway-charges/) | Standard domestic platform 1.95% + applicable taxes | Useful India-first alternative. Promotional 0% is conditional; published terms exclude subscriptions/international and retain tax on the standard fee. Obtain full recurring/international quote. |
| [Stripe](https://support.stripe.com/questions/stripe-accounts-are-invite-only-in-india) | India new accounts remain invite-only | Consider if already approved; avoid making launch depend on a new invitation. |

Dodo lists [India for merchant accounts/payouts](https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories)
and documents [AI generation credit entitlements](https://docs.dodopayments.com/features/credit-based-billing).
Eligibility depends on verified owners/directors and product review, not simply
an Indian bank account. No approval or payout availability for this business has
been established. MoR handles transaction indirect taxes, not all founder/company
accounting, income-tax, banking or export obligations. No account was created.

Keep our own CreditLedger as the sole source of spend/refunds; do not operate two
competing balances using a provider credit engine and our existing ledger.

## Observed costs

Owner-requested aggregate audit, 2026-11-11, excluding fake outputs:

| Real successful usage | Jobs | Outputs | Recorded image cost | Average/output |
| --- | ---: | ---: | ---: | ---: |
| Sunburst RESTYLE low | 7 | 19 | $0.230331 | $0.012123 |
| Sunburst EDIT high | 5 | 5 | $0.241315 | $0.048263 |

Two real RESTYLE assessment attempts recorded $0.50 total allowance, including
one failed job. That is not measured OpenAI analysis cost. One fake-model edit
stored under an OpenAI provider label was excluded from the real-cost table.
The sample is too small to establish p95 costs, quality-tier coverage, failure
rates or sustainable conversion economics. No paid calls were made for research.

The checked-in image token rates match [official Sunburst pricing](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst):
$5/M text input, $8/M image input, $30/M image output. [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
lists $0.75/M input and $4.50/M output. Image dimensions/input tokens and output
quality change actual cost. The $0.25 image fallback and analysis allowance are
accounting assumptions, not guaranteed per-call maximums.

## Proposed launch offers — human approval required

| Offer | Price | Allowance | Purpose |
| --- | --- | --- | --- |
| Free | $0 | 3 signup credits once | One complete three-concept draft request; watermarked; verified email to spend. No monthly refill. |
| Home Plus | $12/month | 24 credits/payment | Home design tools, watermark-free paid entitlement and high-quality option. |
| Pro | $29/month | 60 credits/payment | Home features plus client briefs, rate cards, estimates, proposals and approvals. Single owner. |
| Top-up | $12 once | 24 credits | Extra usage for paid subscribers without changing renewal date. |

One draft output = 1 credit; one high-quality output/edit = 3 credits. Show this
before Apply/Generate. Analysis must have a bounded per-account allowance/cache
and rate limit; do not imply unlimited free AI analysis. No unlimited generations,
team plan, annual plan or coupons at launch. Prices are USD starting proposals;
checkout must clearly show taxes and supported buyer currencies. Do not promise
identical exchange-rate equivalents or a country-specific tax treatment.

Purchased/granted credits remain until used, matching the current V5 spec.
Cancel stops future renewals; paid features continue until period end. Stored
data stays accessible after downgrade; remaining credits retain an explicitly
documented usable path. Confirm top-up eligibility and downgrade behavior in G5.
Subscriptions suit recurring designers; test a one-time Home offer later if
homeowner willingness to subscribe is weak, rather than hiding renewal terms.

## Margin model — illustrative, not net profit

Stress budget: $0.10 AI cost per credit, 100% credit use, payment reserve
6% of customer price + $0.50. Treat the listed price as tax-inclusive at a
hypothetical 20% consumption tax solely for sensitivity analysis; this is not a
tax-rate determination. This fee reserve does not include optional recovery,
disputes, payout/FX charges or negotiated differences.

| Offer | Revenue after assumed tax | Payment reserve | AI budget | Contribution | Margin on ex-tax revenue |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home $12 / 24 | $10.00 | $1.22 | $2.40 | $6.38 | 63.8% |
| Pro $29 / 60 | $24.17 | $2.24 | $6.00 | $15.93 | 65.9% |

These are contribution estimates before hosting, storage, support, refunds,
disputes, payout/FX fees, free-user acquisition, marketing and income taxes.
100 fully used Pro subscriptions produce about $1,593 contribution/month under
this scenario, not $1,593 net profit. Net profit subtracts those other costs.

Three free credits cost $0.30 at the planning budget. At 5% trial-to-paid
conversion, 20 trials cost $6 per new paying customer before marketing: nearly
the first Home month's contribution. Track this acquisition cost and recurring
retention; margin alone does not make the business profitable. Trial claims
must be idempotent per verified user, with workspace-switching and signup abuse
controls, and failed render credits returned.

Measure costs/credits by model, quality, kind and status, with failures, retries,
diversity replacements, actual analysis tokens, free spend and storage. Include
p50/p95 and billed usage reconciliation. Reduce grants or change quality/model
if the measured full-use margin fails the spec's 60% target. Do not use current
marketing allowances as the launch contract.

## Implementation and production sequence

1. Review this proposal, approve G4/G5, confirm merchant acceptance and close or
   explicitly resolve the outstanding V4 review before starting the V5 phase.
2. Write the V5 plan, reusable cost report and typed plan/top-up/feature config.
   Use integer minor units for prices, integer micros for USD cost and explicit
   currency conversion assumptions; finance calculations stay in packages/estimate.
3. Implement one provider behind BillingProvider: hosted checkout, portal,
   signed raw-body webhooks and server-owned workspace/price mapping.
4. Grant credits atomically with unique payment/period identities; handle retries,
   duplicate/out-of-order webhooks, failed payments, refunds/disputes and cancel
   at period end. Redirect alone never grants credits. Keep free grants idempotent.
5. Replace mode-based paid status with server entitlement checks; add billing
   settings, balance/history, top-ups and clear pre-generation prices. Reconcile
   landing/FAQ copy with the same typed configuration.
6. Fake-provider package/browser checks and provider sandbox purchase/webhook/
   renewal/cancel/refund validation in staging. Review V5, then start V6.
7. Keep the existing Hostinger VPS web/worker + managed Postgres + Cloudinary
   topology. Separate staging/live credentials and webhooks; verify TLS, email,
   tenant/abuse controls, backups with restore drill, stuck-job refunds, monitoring,
   cost/queue/payment alerts, rollback, legal/refund pages and mobile usability.
8. After sandbox and launch review, approve a low-value live payment/refund,
   then invite-only alpha with an affordable spend limit and monitored support.

No provider integration, price change, free-grant change, production deployment
or declaration of production readiness is part of this research task.
