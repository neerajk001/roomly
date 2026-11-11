# Billing services and payment effects

This V5 task follows the [provider adapter](billing-batch-2.md). Dodo account and
product setup remain pending; tests inject the fake adapter and canonical resource
fixtures. There is no customer-facing fake payment switch.

- Checkout and portal require a verified owner/admin. Offer, return URL and tenant
  identity are selected on the server; pending checkout records survive redirects.
- Signed notifications trigger canonical payment/subscription retrieval. Saved
  workspace, request UUID, session, product, customer, currency and pre-tax amount
  are checked before granting anything.
- Payment effects, event receipt, ledger grant and mail outbox commit together
  under a workspace lock. Unique subscription-period/payment references prevent
  double credits across notification IDs and concurrent deliveries.
- Subscription-active notifications alone do not grant credits or paid access.
  Paid cancellation retains access through the paid period. Failed renewals use
  the original five-day grace start; repeated failures do not extend it.
- Refunds, disputes and unsupported payments enter manual review. Credits are
  retained for reconciliation; no cash-refund API is called. When enforcement is
  enabled, review prevents further generation and paid feature use.
- Activation, failure and low-credit email use a durable leased outbox and stable
  email idempotency keys. Provider receipts remain the provider's responsibility.
- Account deletion requires canceling an existing renewing subscription first.

The next task adds billing settings, redirect polling, pricing reconciliation and
complete image-delivery gating. Real sandbox purchase/webhook delivery and final
measured-margin approval remain release checks, not mocked-test claims.

Verification: all 11 package typecheck/lint/test tasks pass, including 93 web,
27 worker and 26 estimate tests. Billing tests cover concurrent replay, same-period
grants, renewals, binding rejection, grace/recovery, top-ups, manual refund review,
low-credit email deduplication and webhook size/signature/retry responses. Initial
fixtures reused globally unique provider IDs; unique fixtures corrected that test
setup. No paid API, payment, real customer email or live deployment occurred.
