# Customer billing and image delivery

This V5 task adds `/settings/billing` after the
[payment-effects task](billing-batch-3.md).

Billing shows the current plan, paid-through/grace date, retained credit balance,
recent ledger entries and payment records. Verified owners/admins can open
checkout or the provider portal when Dodo is configured. Unconfigured payments
are visibly disabled; there is no fake purchase button in the application.

Checkout returns poll only the authenticated saved checkout. Pending, failed,
manual-review, invalid and unavailable states never grant credits. A successful
redirect alone has no effect. Existing subscriptions use Manage billing; a new
plan can be selected after canceled paid access expires, avoiding overlapping
subscriptions and unsupported proration.

Home and Pro credit badges, profile menu and Settings link to Billing. The
low-credit notice opens an accessible dialog; Billing opens in another tab so
the active design remains open. Shared pricing configuration now drives the
landing/pricing cards and allowance FAQ. The unsupported Studio/team offer and
old 10/100/300/1000-credit copy are removed.

With billing enforcement enabled, Free full images and thumbnails use the
authenticated watermarked endpoint in polling, history, saved designs, project
selection and proposal builders. Generated edit-source comparisons use the same
gate; an unresolved generated source is never exposed as a clean signed asset.
Both download paths share that delivery gate.
Public share images resolve the current token/favorites and workspace before
delivery; Free shares receive watermarked bytes. Original photos and image
proportions remain intact. Existing paid proposal documents remain readable.

Prices are USD base prices with tax shown at checkout. Free receives three
credits once after verification. Drafts cost one credit/image; best quality and
edits cost three. Failed generation refunds credits automatically; customer
cash-refund requests require manual review.

Real Dodo sandbox checkout, portal and webhook delivery remain pending external
account setup. Enforcement stays off during this mocked rollout. See the
[phase checklist](../spec/phases/v5-billing.md) for remaining release checks.

Verification: required typecheck/lint/test pass in all 11 packages (97 web tests).
The full Home browser journey passes; reviewed desktop and 375px Billing captures
with no horizontal overflow. The initial Billing test reached the return-state
checks but used an ambiguous alert locator also matching Next's route announcer;
the selector is corrected and awaits rerun. The Pro journey was interrupted by
Neon DNS/connection failure, so it is not counted as a pass. Browser fixtures use
12 test credits; new production free accounts still receive three. Test-account
cleanup must be retried once the database is reachable.
