# Billing batch 2 — provider adapter

Dodo adapter work for V5, 2026-11-11. The user has no sandbox account/products
yet and explicitly requested continuing with mocked integration. No provider
request, payment or merchant account setup is performed by this task.

- [x] Define BillingProvider and normalized signed-notification types.
- [x] Implement documented Dodo checkout and customer portal REST requests.
- [x] Validate inputs, responses, product mappings and same-origin return URLs.
- [x] Verify raw-body HMAC, attempt timestamp, business ID and payload schema.
- [x] Provide an explicitly injected fake adapter that remains pending.
- [x] Document environment values and offline dependency wiring.
- [x] Complete required package checks and record final verification.

The adapter uses native fetch/crypto and the existing shared/Zod dependencies.
`BILLING_PROVIDER` is unset by default; configured Dodo requires its API key,
webhook secret, business ID and three distinct product IDs. `BILLING_MODE=test`
is the default. Test/live API hosts are fixed; mismatched tagged keys are rejected.
Live billing requires HTTPS and enabled subscription enforcement. The product
catalog must use the accepted USD prices and monthly cadence; real catalog
verification and account/payout acceptance remain launch conditions.

Configure `DODO_HOME_PRODUCT_ID`, `DODO_PRO_PRODUCT_ID` and
`DODO_TOPUP_PRODUCT_ID` in local/deployment secrets alongside the server-only
billing key and webhook secret. Never paste keys in chat or commit them. Examples
and Turbo wiring include each new variable. No live setting is enabled here.

Checkout sessions use one server-mapped product, quantity one, server nonce and
workspace metadata. Discounts and adaptive currency are disabled initially;
prices are USD and checkout handles applicable tax. Portal requests do not email
the link automatically. Responses only redirect to HTTPS Dodo-owned domains;
custom checkout domains are not supported by this initial adapter.

Webhook verification checks raw bytes before parsing JSON, permits standard
signature rotation entries and rejects attempts more than five minutes old or
in the future. Event IDs still require database idempotency in the next service
task; a valid signature, return URL or subscription-active event alone never
grants credits. Payment/subscription resource validation and tenant binding are
not implemented in this adapter task. Refund events are notifications only;
customer cash refunds remain manual review.

Sources checked before coding: [checkout](https://docs.dodopayments.com/api-reference/checkout-sessions/create),
[portal](https://docs.dodopayments.com/api-reference/customers/create-customer-portal-session),
[webhooks](https://docs.dodopayments.com/developer-resources/webhooks) and the
[Standard Webhooks specification](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md).

Seven adapter tests use mocked HTTP and locally signed fixtures for checkout,
portal, hosts, malformed input, invalid redirects, safe errors, normalized
events, tampering, stale/future attempts, merchant mismatch and fake pending state.
These tests are not evidence of a real Dodo sandbox delivery.

Final typecheck, lint and tests pass across all 11 packages, including the seven
adapter tests and eleven environment-schema tests. Formatting, docs/env wiring
and whitespace checks pass. No account, checkout session, payment or paid API
call was created. The adapter is ready for service integration, not live billing.
