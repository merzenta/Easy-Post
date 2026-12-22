# EasyPost for Wix — Billing implementation and activation guide

21 December 2026 · Local main at `8596fd0` with existing working-tree changes · [Original audit](wix-billing-subscription-audit.md)

## 1. Executive summary

**Local implementation completed with release blockers. Do not enable paid sales yet.**
The existing Next.js, Prisma, Wix and EasyPost paths now use authenticated tenant resolution, a verified-event
inbox, a subscription policy, renewal-based accounting and durable purchase reservations. No production data,
Wix settings, credentials or environment files were accessed or changed. No deployment, commit, push, merge or
database migration was performed.

The repository does not establish which package IDs or intervals Wix has actually enabled. Each plan's
`products` map is intentionally empty. Paid mapping fails closed and checkout buttons are disabled until
verified configuration is supplied. Existing paid rows without verified period evidence and ambiguous legacy
usage require review **before cutover**. The application and the scheduled worker must both be provisioned.

| Capability | Local state | Required before release |
|---|---|---|
| Merchant authentication | Signed instance or Wix token introspection | Verify dashboard user token format and permissions in a test installation |
| Paid activation | Signed receipt plus server-side Wix lookup | Confirm IDs, intervals, paid-through and period-start evidence |
| Paid cancellation | Preserve until verified end, then Basic | Check real event timing and expiry in sandbox |
| Quota | Tenant row lock, attempt record and transactional settlement | Exercise two database connections in isolated PostgreSQL |
| Dashboard | Live persisted summary, typed errors, checkout polling | Render inside Wix and confirm return behavior |
| Background processing | One-shot worker command implemented | Provision recurring execution, monitoring and failed-event operations |

## 2. Critical security changes

- **C-01.** Removed updateSubscriptionTierAction and its mutation hook. No client tier grants remain.
  The billing event module has no Next.js server action directive. The scheduled server process can reconcile
  a Wix installation but has no command to assign a paid tier directly.
- **C-02.** verifyEvent uses the configured Wix webhook public key and RS256 signature verification. It validates
  the installation GUID, exact event group, applicable app and payload identifiers, product, cycle and event time.
  Unsigned JSON, HMAC fallback and decoded-only authorization were removed. The signed order endpoint also
  rejects failed verification. See [Wix webhook guidance](https://dev.wix.com/docs/build-apps/develop-your-app/api-integrations/events-and-webhooks/about-webhooks).
- **C-03.** resolveInstanceId requires signed merchant evidence or the installed Wix SDK's AppStrategy.getTokenInfo().
  It rejects a mismatched caller-supplied ID. OAuth validation checks active state, client, subject, installation,
  issue and expiry. Signed instance verification checks signature, user and freshness. Document redirects now
  require authenticated request headers. Shipment, manifest and tracking upserts include tenant identity.
  Check [Wix Token Info](https://dev.wix.com/docs/api-reference/app-management/oauth-2/token-info).
- **C-04.** Removed callback credential output. HTTP request logs retain path, method, status, timing and
  correlation without query, headers or bodies. Structured logger errors suppress raw exception messages.
  Review historical log exposure through the organization's authorized incident process separately.

## 3. Subscription lifecycle

The policy lives in `src/app/utils/billing-policy.ts`. The repository serializes entitlement changes and records
before and after snapshots. Dashboard reads use a repeatable-read transaction and never change plan state.

| Situation | Behavior |
|---|---|
| First installation | OAuth or installation receipt initializes Basic. A missing subscription can also initialize at authenticated purchase admission |
| Basic | Monthly windows anchored to subscription creation, then to verified paid expiry on return to Basic. This is the chosen default because Basic has no paid renewal |
| Purchase or upgrade | Exact package and interval plus current Wix billing evidence required. A redirect or token package alone grants nothing |
| Renewal | Requires verified end and a usable start. The last paid-through may anchor a contiguous confirmed renewal. Repeated confirmation of the same period keeps its stored start |
| Annual | One monthly allowance window at a time. Month-end anniversaries clamp to the short month and return to the original day afterward. Exclusive end is capped by the verified annual end |
| Downgrade | Store pendingPlan and pendingAt separately. Preserve existing capacity until renewal. A lower paid tier requires fresh verified evidence when effective |
| Cancellation | Store cancelledAt separately from paidThrough. Keep paid capacity before the exclusive end |
| Failed payment | The signed FAILED_PAYMENT cancellation reason records PAST_DUE and FAILED. No unverified extension |
| Expiration | The effective plan immediately becomes Basic at the verified end. The worker persists expiration. No resource deletion |
| Reinstatement | Confirm the package, interval, auto-renewal and period again. A cancelled or failed same-period automatic renewal requires the reactivation signal |
| Removal and reinstall | Block access while removed. Reinstall restores installation access but a prior paid row must be reverified |

Each paid period uses the verified start and end, with UTC timestamps. An upgrade that keeps the same allowance
start retains its count. If Wix establishes a distinct new period, accounting uses its own start. Usage above
a finite cap blocks further production reservations. A pending paid downgrade never automatically grants paid
access without next-period evidence.

## 4. Durable events

`src/app/utils/webhook-worker.ts` receives POST requests at the unified and dedicated routes. It returns
401 for failed verification, 400 for an unexpected route or event, and 503 on persistence failure. An HTTP 200
means the verified receipt is stored or already exists. Processing happens separately.

The legacy envelopes lack a universal documented delivery ID. The worker hashes normalized signed installation,
event type, effective time and selected billing fields. It persists no raw JWT. A unique receipt key prevents
duplicate insertion. Installation events use signed iat and appId. Paid events require operationTimeStamp,
vendorProductId and cycle. Do not assume an invoice identifier is a subscription identifier.

A worker tick selects up to 20 due receipts. Conditional claims use attempt count and a 60-second retry lease.
Network reads occur outside the application transaction. A tenant lock, event timestamp guard, transition log
and processed receipt commit together. Stale deliveries end as STALE. Retry delays start at five seconds with
exponential backoff. Eight failed attempts produce FAILED. Failed rows are retained for inspection and retry.
Equal effective timestamps are treated conservatively as stale. Reconcile after ambiguous ordering.

```mermaid
flowchart LR
  A[Signed Wix event] --> B{Verified and expected?}
  B -->|No| C[Reject]
  B -->|Yes| D[(Unique receipt)]
  D --> E[Acknowledge]
  D --> F[Claim due job]
  F --> G[Resolve evidence]
  G --> H[Lock installation and check ordering]
  H --> I[(Commit state, history and result)]
  G -->|Unavailable| J[Durable retry or failed review]
```

## 5. Feature entitlement architecture

`src/app/types/subscription.model.ts` is the single product catalog. It defines feature keys, monthly price,
USD currency, interval-specific product mappings, support level, label allowance and eligible upgrades.
hasFeature, requireFeature, getFeatureLimit, getAvailablePlansForFeature and eligibleUpgrades share the catalog.
The label admission path checks shipping.label_purchase and capacity on the server.
Existing rates, packing, tracking, carrier matching, presets and SCAN Forms remain available. No unapproved
paid restrictions were introduced. Support levels are catalog metadata. There is no new support queue or batch
fulfillment implementation.

| Tier | USD/month | Allowance | Annual discount metadata | Support |
|---|---:|---:|---:|---|
| Basic | 0 | 5 | — | Standard |
| Starter | 5 | 50 | 20% | Priority |
| Growth | 10 | 100 | 20% | Priority |
| Unlimited | 20 | Unlimited | 10% | Dedicated |

## 6. Usage and quota architecture

1. Validate the authenticated tenant, an existing draft or signed quote and selected rate. Existing purchased
   labels return early. Quotes and drafts never reserve quota.
2. Retrieve the shipment from EasyPost and require agreement between persisted environment, credential type
   and provider mode. The client cannot request a quota exemption.
3. In a short Prisma transaction, lock the installation subscription with SELECT FOR UPDATE. Determine the
   current allowance and count both purchased and reserved production units. Insert or claim LABEL_PENDING,
   reserve capacity and store a unique installation/provider-shipment key. Test purchases use separate accounting.
4. Buy postage outside the database transaction. A definite rejection releases the hold and restores CREATED.
   Uncertain responses and failed local commits retain the hold.
5. Under the same tenant lock, confirm once. Update the shipment, release the reserved count, increment the
   appropriate test or production counter, record the exact rate and currency, and mark CONFIRMED. Settlement
   uses the original cycle even after rollover. Unlimited retains actual counts. Wix fulfillment follows settlement.
6. Recovery inspects up to 25 old reservations per tick using EasyPost retrieve only. A matching purchased
   shipment can be settled without another purchase. A missing label alone does not release an uncertain hold.
   Unresolved holds remain visible for review. Recovery does not automatically replay Wix fulfillment.

```mermaid
flowchart TD
  A[Validated shipment and provider mode] --> B{Reserve under tenant lock}
  B -->|Exhausted| C[Typed quota failure]
  B -->|Reserved| D[EasyPost buy outside transaction]
  D -->|Definite rejection| E[Release reservation]
  D -->|Success| F[Settle original window once]
  D -->|Unknown outcome| G[Retain hold]
  F -->|Commit fails| G
  G --> H[Read provider shipment]
  H -->|Purchase confirmed| F
  H -->|Inconclusive| I[Continue review]
```

No automatic void or refund credits are enabled. No new manual credit path was introduced. Before permitting
adjustments, define the business policy and add an immutable provider-confirmed adjustment history. Existing
subscription transitions and label usage logs do not establish that a refund occurred.

## 7. Database changes

| Model | Additions |
|---|---|
| MerchantSubscription | Billing interval, payment status, paid-through, pending tier and date, verified time, event watermark, removal, currency and Decimal price |
| MonthlyUsage | UTC cycle start and end, test count, reserved production count. New rows populate subscriptionId |
| SubscriptionUsageLog | Nullable purchase key, cycle, environment, currency and exact Decimal postage rate. Unique instance and purchase key |
| BillingEventReceipt | Unique receipt, tenant, event, selected evidence, timestamps, claim attempts, retry deadline and outcome |
| SubscriptionTransition | Tenant, source receipt or internal transition, before and after snapshots |
| UsageReservation | Tenant and provider purchase uniqueness, shipment, cycle, tier, mode, state and recovery index |

Existing floating-point and historical rows remain available. Decimal columns support new writes. New usage
keys use the UTC start ISO timestamp. Old calendar keys remain historical. Legacy logs without purchase keys
inside an active window require review before opening a new bucket. The migration does not infer provider modes,
reclassify historical labels or establish payment evidence for old paid rows.

## 8. Prisma migration

[20261221000000_billing_evidence_and_reservations/migration.sql](../prisma/migrations/20261221000000_billing_evidence_and_reservations/migration.sql)
was generated with the local Prisma 5.22 schema diff using isolated copies of the working schemas. Reviewed
additive tables, columns and indexes. No production or existing database was contacted. The local client was
generated in isolation because Windows locked the existing engine DLL. Its engine matched the installed one.
Regenerate normally in the target build environment. Preserve the earlier onboarding migration and verify its
position in the deployment history.

## 9. Dashboard changes

BillingTab displays status, billing interval and period, UTC renewal and allowance reset, purchased, reserved,
test and remaining labels, paid-through, failure, cancellation and pending downgrade information. It offers
management for lower tiers and suppresses unverified annual pricing. QuotaExceededUpgradeModal reads the same
summary, lists higher-capacity options and receives a typed failure from the purchase hook. Navigation shows
usage and onboarding no longer claims every merchant is on Basic.

A verified identity supplies the React Query tenant key. The summary refreshes on focus, purchase settlement,
period change and polling. Checkout waits for a changed verified tier and polls faster for up to two minutes.
The checkout helper opens the [official Wix pricing page](https://dev.wix.com/docs/build-apps/launch-your-app/pricing-and-billing/set-up-a-wix-pricing-page)
with the app and installation IDs. The merchant chooses the actual package there. A failed summary shows an
unavailable state. A failed receipt can leave a warning alongside the last known allowance.

## 10. Existing files modified

Includes files already modified or untracked by the owner before this implementation. Paths describe this
change set, not every outstanding Git change.

- [prisma/schema.prisma](../prisma/schema.prisma)
- [src/app/actions/app-data.ts](../src/app/actions/app-data.ts)
- [src/app/actions/app-instance.ts](../src/app/actions/app-instance.ts)
- [src/app/actions/billing-webhook.action.ts](../src/app/actions/billing-webhook.action.ts)
- [src/app/actions/easypost-labels.ts](../src/app/actions/easypost-labels.ts)
- [src/app/actions/easypost-shipments.ts](../src/app/actions/easypost-shipments.ts)
- [src/app/actions/subscription.action.ts](../src/app/actions/subscription.action.ts)
- [src/app/api/oauth/v1/signup/route.ts](../src/app/api/oauth/v1/signup/route.ts)
- [src/app/api/labels/[id]/route.ts](../src/app/api/labels/%5Bid%5D/route.ts)
- [src/app/api/manifests/[id]/summary/route.ts](../src/app/api/manifests/%5Bid%5D/summary/route.ts)
- [src/app/api/webhooks/route.ts](../src/app/api/webhooks/route.ts)
- [src/app/api/webhooks/v1/billing/route.ts](../src/app/api/webhooks/v1/billing/route.ts)
- [src/app/api/webhooks/v1/install/route.ts](../src/app/api/webhooks/v1/install/route.ts)
- [src/app/api/webhooks/v1/uninstall/route.ts](../src/app/api/webhooks/v1/uninstall/route.ts)
- [src/app/api/webhooks/v1/orders/route.ts](../src/app/api/webhooks/v1/orders/route.ts)
- [src/app/client-hooks/labels.ts](../src/app/client-hooks/labels.ts)
- [src/app/client-hooks/subscriptions.ts](../src/app/client-hooks/subscriptions.ts)
- [src/app/dashboard/parts/AppNavigation.tsx](../src/app/dashboard/parts/AppNavigation.tsx)
- [src/app/dashboard/parts/modals/QuotaExceededUpgradeModal.tsx](../src/app/dashboard/parts/modals/QuotaExceededUpgradeModal.tsx)
- [src/app/dashboard/parts/modals/ShipmentPreparationModal.tsx](../src/app/dashboard/parts/modals/ShipmentPreparationModal.tsx)
- [src/app/dashboard/parts/onboarding/OnboardingWizard.tsx](../src/app/dashboard/parts/onboarding/OnboardingWizard.tsx)
- [src/app/dashboard/parts/tabs/BillingTab.tsx](../src/app/dashboard/parts/tabs/BillingTab.tsx)
- [src/app/dashboard/parts/tabs/ShipmentsTab.tsx](../src/app/dashboard/parts/tabs/ShipmentsTab.tsx)
- [src/app/repositories/subscription-repo.ts](../src/app/repositories/subscription-repo.ts)
- [src/app/repositories/prisma-store.ts](../src/app/repositories/prisma-store.ts)
- [src/app/types/subscription.model.ts](../src/app/types/subscription.model.ts)
- [src/app/utils/easypost-client.ts](../src/app/utils/easypost-client.ts)
- [src/app/utils/jwt-verify.ts](../src/app/utils/jwt-verify.ts)
- [src/app/utils/logger.ts](../src/app/utils/logger.ts)
- [src/app/utils/merchant-auth.ts](../src/app/utils/merchant-auth.ts)
- [src/app/utils/quota-engine.ts](../src/app/utils/quota-engine.ts)
- [src/app/utils/request-logger.ts](../src/app/utils/request-logger.ts)
- [src/app/utils/webhook-worker.ts](../src/app/utils/webhook-worker.ts)
- [src/app/utils/wix-checkout.ts](../src/app/utils/wix-checkout.ts)
- [src/app/utils/wix-webhook-verifier.ts](../src/app/utils/wix-webhook-verifier.ts)
- [tests/unit/subscription-model.test.ts](../tests/unit/subscription-model.test.ts)
- [tests/unit/billing-webhook.test.ts](../tests/unit/billing-webhook.test.ts)
- [tests/unit/webhooks-audit.test.ts](../tests/unit/webhooks-audit.test.ts)
- [tests/unit/quota-engine.test.ts](../tests/unit/quota-engine.test.ts)
- [tests/unit/billing-ui-and-dashboard.test.ts](../tests/unit/billing-ui-and-dashboard.test.ts)
- [tests/unit/shipment-lifecycle.test.ts](../tests/unit/shipment-lifecycle.test.ts)
- [tests/unit/tracking-health.test.ts](../tests/unit/tracking-health.test.ts)
- [tests/unit/credentials-error.test.ts](../tests/unit/credentials-error.test.ts)
- [tests/unit/logger.test.ts](../tests/unit/logger.test.ts)

## 11. New files

- [scripts/billing-worker.ts](../scripts/billing-worker.ts)
- [src/app/repositories/label-accounting.ts](../src/app/repositories/label-accounting.ts)
- [src/app/utils/billing-policy.ts](../src/app/utils/billing-policy.ts)
- [prisma/migrations/20261221000000_billing_evidence_and_reservations/migration.sql](../prisma/migrations/20261221000000_billing_evidence_and_reservations/migration.sql)
- [docs/wix-billing-implementation.md](../docs/wix-billing-implementation.md)

## 12. Test coverage added or updated

- Catalog, exact product mapping, monthly and annual dates, leap-day clamping, renewal, reinstatement, expiry,
  failed payments, plan changes and removal.
- Signed synthetic event acceptance, invalid and expired assertions, tenant mismatch, missing privilege, receipt
  persistence failure, duplicate claims, stale events and idempotent renewal.
- All quota levels, test separation, conflicting provider mode, last-slot competition, rollback, recovery,
  confirmed and released reservations and duplicate settlement.
- Dashboard helpers for upgrade eligibility, typed failure, checkout URL, refresh and status presentation.
- Existing integration fixtures now provide mock identity and provider mode where needed. Logging expectations
  cover omission of sensitive request fields.

## 13. Executed verification

| Check | Result |
|---|---|
| Local TypeScript with --noEmit --incremental false | Passed after caller and test updates |
| Targeted six-file tsx test run | 21 passed, 0 failed, 0 skipped |
| ESLint using the local CLI | 45 files passed standard rules. ShipmentPreparationModal passed with only the Prettier rule disabled. Its existing formatting issues remain |
| Scoped git diff --check | Passed |
| Prisma schema diff and client generation | Passed using isolated schema copies. Migration unapplied |

The local sandbox initially failed the tsx Windows user lookup. The approved isolated rerun succeeded.
The actual test command was

```powershell
node .\node_modules\tsx\dist\cli.mjs --test tests/unit/subscription-model.test.ts tests/unit/billing-webhook.test.ts tests/unit/webhooks-audit.test.ts tests/unit/quota-engine.test.ts tests/unit/billing-ui-and-dashboard.test.ts tests/unit/onboarding-auth.test.ts
```

No npm test, production build, browser test, database cleanup suite, live HTTP integration, purchase, webhook
delivery or fulfillment was run. The mock transaction test models serialization and rollback. It cannot prove
real PostgreSQL lock behavior. The dashboard tests exercise logic rather than a rendered Wix iframe.

## 14. Remaining issues and release blockers

1. No independently confirmed Wix package IDs, enabled intervals or annual prices were available. No paid
   mapping is enabled. Reconcile old paid rows before enabling the new purchase guard.
2. [Get App Instance](https://dev.wix.com/docs/api-reference/app-management/app-instance/get-app-instance)
   documents expirationDate for yearly and multi-year plans. The [purchase lifecycle](https://dev.wix.com/docs/build-apps/launch-your-app/pricing-and-billing/the-app-purchase-lifecycle-in-wix)
   discusses monthly charges too. Confirm the actual trusted monthly period source before selling monthly plans.
   Missing or conflicting dates, unsupported cycles and trial metadata fail closed. No inferred grace period.
3. The adapter supports a current purchase timestamp or a demonstrably contiguous verified renewal. It does
   not guess skipped renewal boundaries, handle trial conversion with residual trial metadata, or synthesize
   external subscription identifiers. Validate these cases and actual cancellation/reactivation payloads.
4. Choose an approved conversion procedure for ambiguous historical usage. Keep old counters and logs.
   Confirm the chosen Basic anniversary and effective paid expiry policy with the business owner.
5. Configure the worker schedule and failed receipt alerts. Reconcile unresolved holds with provider evidence.
   Verify failed provider error classifications, changed credentials, order cancellation races and fulfillment
   recovery. No automated refund credit or manual correction tool exists.
6. Validate the migration, database lock behavior and existing shipping, tracking, manifests, fulfillment and
   onboarding end to end in isolation. Signed download routes require authenticated clients.

## 15. Wix Dashboard configuration required

- Confirm exact product IDs in the app dashboard, enabled monthly/yearly variants, USD prices, discounts,
  trial settings and hosted pricing page. See [Wix app user identification](https://dev.wix.com/docs/build-apps/launch-your-app/pricing-and-billing/identify-and-manage-app-users).
- Verify Get App Instance permission and authenticated token subject, app ID and installation identity.
- Verify webhook public-key provisioning and app identifiers in the deployment secret manager. Required names
  include WIX_APP_ID, WIX_APP_SECRET, WIX_APP_JWT_KEY and NEXT_PUBLIC_WIX_APP_ID. Never paste their values into this document.
- Confirm AppInstalled, AppRemoved, PaidPlanPurchased, PaidPlanChanged, PaidPlanAutoRenewalCancelled,
  PlanConvertedToPaid and PlanReactivated event schemas against [App Instance reference](https://dev.wix.com/docs/api-reference/app-management/app-instance/app-instance-object).
  Use one delivery route per event, either the unified /api/webhooks or its corresponding dedicated route.
  Test the signed appId, iat, cycle, operationTimeStamp and vendorProductId fields where applicable.

## 16. Manual activation steps for an authorized environment

1. Record exact confirmed interval mappings in SUBSCRIPTION_PLANS.products. Set verifiedAnnualPriceUSD only
   from approved Wix pricing. Leave unsupported products disabled. Verify the pricing page does not expose
   products for which entitlement evidence is unavailable.
2. Back up the target, verify migration history and test the SQL against an isolated clone under separate
   approval. Generate Prisma Client for the target platform. Do not start the new app against the old schema.
3. Provision the worker using the local tsx runtime or an equivalent compiled scheduled job. It is a one-shot
   command, not a resident daemon. Run the normal tick frequently and size concurrency to queue depth.
   The reconcile operation queues a per-installation refresh in five-minute deduplication buckets and runs a
   tick. Schedule it regularly and near renewal boundaries. Repeated normal ticks drain remaining jobs.
4. Review failed events after correcting their cause. Only a trusted runtime operator with database access may
   invoke retry. These commands are future operating instructions and were not executed in this review.

```powershell
node .\node_modules\tsx\dist\cli.mjs scripts/billing-worker.ts
node .\node_modules\tsx\dist\cli.mjs scripts/billing-worker.ts reconcile
node .\node_modules\tsx\dist\cli.mjs scripts/billing-worker.ts retry <receipt-id>
```

5. Compare verified Wix status, local transitions, provider purchase history and current allowance for each
   migrated cohort. Resolve discrepancies before switching purchase traffic. Never issue a second buy to
   determine whether an earlier attempt succeeded.

## 17. Future deployment checklist

- [ ] Approve product configuration, Basic anchor, monthly period evidence and trial handling.
- [ ] Rehearse schema migration and recovery, verify indexes and regenerate the target Prisma client.
- [ ] Exercise signed event fixtures, duplicate delivery, stale sequencing, reinstall and two independent tenants.
- [ ] Race separate PostgreSQL connections at the final slot. Verify one purchase, one audit entry and one debit.
- [ ] Verify definite declines, ambiguous responses, database failure, mode mismatch, rollover and recovery.
- [ ] Exercise signed dashboard, checkout return, downgrade, cancellation, expiry, test labels and existing shipping flows.
- [ ] Verify authenticated downloads and audit logging without sensitive values.
- [ ] Start durable processing and reconciliation, check backlog and establish alerting on FAILED and old RESERVED rows.
- [ ] Confirm no legacy account loses verified access or receives a silent quota reset. Stage traffic and monitor.
- [ ] Retain a rollback plan that pauses new purchases and preserves receipts, transitions and reservations.
