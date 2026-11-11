# Billing batch 1 — foundation

V5 implementation started on 2026-11-11 after the user accepted Dodo and the
[launch offers](../billing-launch-proposal.md). This batch adds the foundation;
Dodo checkout, payment events and billing UI are subsequent tasks. It does not
declare V5, V4 fidelity review or production release complete.

- [x] Add shared typed plans, top-up and feature definitions with integer USD cents.
- [x] Resolve subscription entitlements independently of Home/Studio mode.
- [x] Add a disabled-by-default enforcement switch and premium server guards.
- [x] Add/backfill durable account-level trial claims without changing balances.
- [x] Make bootstrap concurrent-safe and defer new grants until verified.
- [x] Add integer margin calculations and a read-only scoped cost report.
- [x] Record successful GPT-5.4 mini analysis usage separately from reservations.
- [x] Finish package/regression checks and record verification.

Verification: all 11 package typecheck/lint/test tasks pass on the final source
with fake/mocked providers (85 web, 25 worker, 28 AI, 36 shared, 4 auth, 10 config
and the existing estimate/database/storage/PDF suites). The read-only cost report
runs successfully; formatting, links/env wiring and whitespace checks pass.
No paid API call, checkout, payment or production deployment was performed.
Local future-signup allowance was changed from 12 to 3; existing ledger rows
were not changed. Historical/failed response usage remains unknown.

Free grants are three credits in production; explicit development/test overrides
remain supported. Existing grants are retained. SignupCreditClaim survives
workspace deletion and is removed with account deletion; it is not a complete
multi-account abuse prevention system. Production still needs signup rate limits
and the V6 abuse checks.

The additive migration adds SignupCreditClaim and Subscription.pastDueSince.
Existing SIGNUP_GRANT recipients are backfilled as claimed. Bootstrap also
recognises legacy grants in the current workspace. The only auth schema change
is the permitted back-relation; the Prisma client is regenerated, not hand-edited.

The default `BILLING_ENFORCEMENT=false` avoids an intermediate unusable paywall.
When enabled, Pro creation/edit/export actions and premium render options check
the authorized workspace's subscription. Studio mode never implies paid status.
Saved records remain readable/deletable after downgrade. Free receives three
variations; paid plans allow four and high-quality output. Watermark delivery uses
actual subscription state. Paid-through cancellation keeps access until expiry;
past-due subscriptions get five days from the first recorded failure, which later
webhook handling must preserve rather than extend on every retry.

`pnpm report:costs -- --all-workspaces` is an owner/admin CLI, not an app endpoint.
For one workspace use `pnpm report:costs -- --workspace=ID`. Child reads are
explicitly workspace-scoped. It reports real image job/output averages, ledger
deltas, analysis allowances, recorded analysis costs and separate hypothetical
full-use plan projections. It excludes fake-model outputs even if the stored
provider label is OpenAI. It does not claim to have measured revenue, tax, net
profit or missing historical/failed-call costs.

Known mini rates are applied to validated input/cached/output token counts;
unknown models or missing usage stay unmetered. Costs are integer USD micros.
Successful cached analysis is not counted twice. Render stage/diversity metadata
retains costs. Daily spending uses the higher of allowance or recorded cost per
job/day, preserving conservative reservations without adding the two together.
Missing failed-response usage still needs provider-bill reconciliation.

Customer cash refunds require manual review, per the user's follow-up decision.
Automatic failed-generation credit refunds remain unchanged. Payment refund/
dispute reconciliation is not implemented in this foundation batch.
