# Billing implementation plan

2026-11-11. Based on the accepted [launch proposal](billing-launch-proposal.md).
Dodo is the implementation target; account/payout approval is not yet verified.
This document plans work, not a live checkout or production release. V5 follows
the [phase checklist](spec/phases/v5-billing.md); outstanding V4 review must be
resolved before phase progression, without blocking research/preparation.

## Product baseline

| Offer | Price | Credits |
| --- | --- | --- |
| Free | $0 | 3 once after email verification; no monthly refill |
| Home Plus | $12/month | 24 per successful billing period |
| Pro | $29/month | 60 per successful billing period |
| Top-up | $12 once | 24; active paid subscribers only |

Draft output costs 1 credit; high-quality output/edit costs 3. Three initial
draft concepts cost 3 credits. Paid plans remove watermark; Pro adds client
tools. Mode selection never unlocks a paid feature. Credits do not expire under
the current spec. Cancel stops renewal and keeps paid features until period end.
After downgrade, retained credits can still fund draft generation; paid-only
features require an active entitlement. Existing records remain readable.

Prices are USD base prices. Checkout must state taxes and any supported currency
conversion. No automatic proration, immediate plan switching, annual plans,
coupons, teams or unlimited AI usage in the first release. Plan changes use a
documented next-period path rather than silently losing credits or double billing.
Unused paid credits and any refund-related adjustments must reconcile to the
original payment; define consumed-credit/refund/dispute policy before enabling
refund processing. Never automatically erase unrelated credits.

## Batch 1 — Plans, free allowance and cost foundation

- [ ] Read phase references and log the coding task plan in DECISIONS.md.
- [ ] Add typed shared plan/top-up config with USD prices in integer cents.
- [ ] Implement reusable `report:costs`: real jobs/outputs/credits by quality,
  model and status; retries/failures, analysis, grants, free spend and margins.
- [ ] Record actual analysis token cost separately from conservative spend
  reservations; expose missing/fallback data rather than claiming exact cost.
- [ ] Put financial calculations in packages/estimate with meaningful tests.
- [ ] Grant 3 trial credits once per verified person, not per new workspace;
  preserve existing balances and prevent repeated grants during migration.
- [ ] Replace Studio-as-PAID with subscription-aware plan state and server
  feature guards. Include paid-through cancellation and a five-day failed-payment
  grace period as the initial spec default; never grant credits for a failed charge.

Completion evidence: free/paid/expired/canceled access, email verification,
multi-workspace trial attempts, concurrent grants and margin scenarios tested.
Do not expose a half-working live paywall during intermediate deployment.

## Batch 2 — Dodo checkout and billing portal

- [ ] Implement BillingProvider with fake and Dodo adapters; document SDK/dependency
  additions and verify current official APIs before coding.
- [ ] Add validated test/live configuration and server-only product mappings
  to env schema, examples, deployment templates and Turbo wiring.
- [ ] Create fresh hosted checkout sessions via server actions after workspace
  authorization; use server-owned prices/products and ownership metadata.
- [ ] Implement authorized customer-portal access and pending/success/canceled
  checkout states. A success redirect does not activate a plan or grant credits.
- [ ] Fail clearly when billing is unconfigured; no invented checkout success.

Use [Dodo hosted checkout](https://docs.dodopayments.com/features/checkout).
Real credentials stay in secret storage, not chat, client bundles or Git.

## Batch 3 — Payment events and reliable credits

- [ ] Implement raw-body signature verification and Zod validation using the
  current [webhook documentation](https://docs.dodopayments.com/developer-resources/webhooks).
- [ ] Bind provider customers/payments/subscriptions to server-owned workspace
  records; do not trust client-sent tenant IDs or a webhook metadata claim alone.
- [ ] Add only necessary additive schema changes for billing period, event order,
  product/amount/currency verification and payment-to-credit reconciliation.
- [ ] Atomically record event effects and grant monthly credits once per paid
  subscription period; grant top-ups once per successful payment.
- [ ] Handle duplicate/out-of-order events, renewal failures, recovery, grace
  expiry, cancel-at-period-end, refunds/disputes and simultaneous purchases.
- [ ] Keep the local ledger authoritative. Any provider credit-entitlement
  feature must not create a second mutable usage balance.

Completion evidence: signature tampering rejected; replay never double-grants;
late events cannot reactivate canceled access; paid credit allocation is traceable.
Provider network calls stay outside DB transactions; durable effects commit together.

## Batch 4 — Minimal customer-facing billing

- [ ] Drive pricing page, landing cards and FAQ from the shared config; remove
  the old 10/100/300/1000-credit promises and unsupported Studio/team offer.
- [ ] Add one Billing settings page: plan, renewal/cancellation date, balance,
  transaction history, Upgrade/Manage billing and top-up action.
- [ ] Replace out-of-credit stubs with clear usage costs and checkout entry;
  retain selected room/design and recover gracefully after checkout.
- [ ] Keep remaining credits and saved projects accessible after cancellation.
- [ ] Use provider receipts and deduplicated app activation/payment-failure/
  low-credit notifications. Keep loading, empty and error states accessible.

Completion evidence: 375px and keyboard journeys work; displayed promises match
server entitlements, grants and checkout products, with no extra design wizard.

## Batch 5 — V5 verification and review

- [ ] Run required typecheck/lint/unit/integration tests after each task and
  commit each completed task with its phase checkbox updated.
- [ ] Run browser journeys using fake image/analysis providers and mocked billing.
- [ ] In isolated staging, verify real Dodo sandbox checkout/webhook delivery,
  initial grant, renewal, top-up, payment failure, portal, cancellation and refund.
- [ ] Reconcile provider test payments with local ledger/subscription records.
- [ ] Check projected full-use gross margin is at least 60% using measured data
  and explicit fee/tax assumptions; do not relabel scenario profit as actual profit.
- [ ] Update docs/runbook/env matrix and record unresolved account/cost limitations.
- [ ] Stop for V5 review before production work; do not tick G2/V4 review based
  solely on successful billing tests.

Sandbox keys, product IDs and an HTTPS staging webhook are external setup
requirements. They can be supplied through secret storage when Batch 2 is ready;
no need to expose keys to this chat. Live acceptance additionally needs approved
merchant/payout onboarding for this business and approved refund/product policies.

## Batch 6 — Production rollout after V5 review

Follow [V6](spec/phases/v6-production.md), keeping the existing Hostinger VPS
web/worker, managed Postgres and Cloudinary setup.

- [ ] Separate staging/live DB, keys, products, webhooks and storage configuration.
- [ ] Verify HTTPS, auth/email verification, signup abuse controls, tenant guards,
  signed assets, upload quotas, moderation and affordable spend caps.
- [ ] Prove backup restore, migration compatibility, rollback and stuck-job refunds.
- [ ] Add/test error, queue, payment-webhook and daily-spend alerts; reconcile
  actual provider bills and monitor free-user conversion/retention.
- [ ] Review privacy, subscriptions/cancellation, refund terms and support email.
- [ ] After release approval, perform one low-value live purchase/refund, then
  invite-only alpha. Widen access only after observing reliability and margin.

Live charges and production deployment remain separate release actions. No
payment, account onboarding, runtime grant change or deployment happens in this
planning task.
