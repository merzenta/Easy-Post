# EasyPost for Wix — Billing and subscription architecture audit

**Reviewed on 21 December 2026** · Local branch `main` · HEAD `8596fd0` · App version `0.1.0`

This report covers the local working tree, including uncommitted dashboard, shipment and onboarding changes.
The branch was four commits behind the locally recorded `origin/main`. Line references point to that working tree.
All paths are relative to the repository root. Findings come from static inspection of source, configuration,
migrations and tests. No production data, environment files, external services or Wix account settings were accessed.
No tests, purchases, webhook deliveries, database operations or deployments were performed.

## 1. Executive summary

The app advertises four plans and enforces one commercial limit in code, the number of shipping labels purchased
per Wix app installation per UTC calendar month. Basic allows 5, Starter 50, Growth 100 and Unlimited has no cap.
The dashboard sends merchants to Wix for app subscription checkout. EasyPost separately processes postage purchases.

**Release assessment.** The local subscription row controls paid access. Several writers can change it without
verified evidence from Wix. A cancelled paid row can continue granting paid access indefinitely. Two purchases
can also pass the last available quota check concurrently. Resolve identity, event verification, expiry and
accounting before relying on the system for paid enforcement.

| Area | Current implementation | Main limitation |
|---|---|---|
| Pricing | TypeScript catalog and database snapshots | External product configuration unverified |
| Checkout | Wix upgrade and account billing links | No confirmed completion flow |
| Activation | Events, token-derived summary sync and direct tier action | Inconsistent trust and freshness |
| Cancellation | Status and timestamp written | No paid-through enforcement |
| Usage | PostgreSQL monthly counter and purchase log | No reservation or unique accounting key |
| Feature access | Server-side label volume guard | Advertised feature differences are descriptive |
| History | Monthly aggregates and label records | No invoice or plan-transition history |
| Delivery | In-memory event worker with retries | No durable receipt, ordering or deduplication |

## 2. Current architecture

### 2.1 Framework, dependencies and project layout

The app uses Next.js App Router, strict TypeScript and React inside a Wix dashboard iframe. No Wix Blocks widget
implementation, Velo billing backend or Wix Data billing collection was found. Dev Center configuration outside
the repository is unknown. The project uses a general Wix app client and custom subscription logic. No direct
Wix Pricing Plans, Stripe, PayPal or durable queue dependency was identified.

Versions come from `package.json` and the working-tree `package-lock.json`. They describe the repository.
The installed runtime and deployed dependency versions were not checked. `.nvmrc` specifies Node 20.11.0.
`tsconfig.json` enables strict mode.

| Package | Declared | Locked | Role |
|---|---|---|---|
| next | 14.0.4 | 14.0.4 | Routes and server actions |
| react, react-dom | ^18 | 18.3.1 | Dashboard UI |
| @wix/sdk | ^1.10.2 | 1.21.19 | Client creation, app OAuth and webhook parsing |
| @wix/dashboard | ^1.3.7 | 1.3.50 | Dashboard host, authentication, notifications |
| @wix/ecom | ^1.0.603 | 1.0.2706 | Orders, fulfillment and shipping service plugin |
| @wix/design-system | ^1.85.0 | 1.352.0 | Cards, controls, progress and modal |
| @wix/wix-ui-icons-common | ^3.16.0 | 3.195.4 | Icons |
| @tanstack/react-query | ^5.17.19 | 5.108.4 | Queries, mutations and invalidation |
| prisma, @prisma/client | ^5.22.0 | 5.22.0 | PostgreSQL schema and data access |
| @easypost/api | ^9.1.0 | 9.2.0 | Shipping rates and postage purchases |
| jsonwebtoken | ^9.0.2 | 9.0.3 | Token decoding and selected verification paths |

| File or directory | Responsibility |
|---|---|
| `src/app/dashboard/page.tsx` | Dashboard entry |
| `src/app/dashboard/parts/ShippingRatesPage.tsx` | Keys providers by instance and selects onboarding or dashboard |
| `src/app/utils/client-providers.tsx` | AppProviders creates a QueryClient and Wix Design System context |
| `src/app/utils/wix-sdk.client-only.ts:14` | useSDK initializes dashboard host and auth inside the iframe. Outside it the dashboard object is empty |
| `src/app/utils/wix-sdk.app.ts:7` | wixAppClient uses AppStrategy, shipping services and eCommerce modules |
| `src/app/utils/wix-sdk.ts:7` | createSdk supplies access-token-based eCommerce access |
| `src/app/client-hooks/` | React Query clients for server actions |
| `src/app/actions/` | Subscription, shipment, fulfillment, order and merchant operations |
| `src/app/api/` | Wix OAuth, events, shipping rates, document redirects and health routes |
| `src/app/repositories/index.ts`, `src/app/repositories/interfaces.ts` | Operational repository exports and contracts |
| `src/app/repositories/prisma-store.ts` | Settings, shipment, tracking and manifest persistence |
| `src/app/repositories/subscription-repo.ts` | SubscriptionRepository, monthly counts and audit records |
| `src/app/utils/prisma.ts:31` | getPrismaClient initializes shared Prisma access |
| `prisma/schema.prisma`, `prisma/migrations/` | PostgreSQL models, keys and migration SQL |
| `src/middleware.ts:4–25` | Copies a query token to headers on matched requests. Matcher excludes server actions carrying next-action |
| `next.config.js` | Shipping and webhook aliases |
| `tests/unit/`, `tests/e2e/`, `docs/plan/billing/` | Test cases, browser scenarios and design history |

### 2.2 Billing architecture

```mermaid
flowchart TD
    Merchant[Wix merchant] --> Dashboard[Embedded dashboard]
    Dashboard --> Hooks[React Query subscription hooks]
    Dashboard --> Checkout[Wix checkout helper]
    Checkout --> Wix[Wix hosted upgrade or account billing]
    Wix -. Expected lifecycle delivery .-> Routes[Webhook routes]
    Routes --> Parser[Parser with verified and unverified results]
    Parser --> Worker[In-memory queue]
    Worker --> Event[Billing event action]
    Event --> Repo[SubscriptionRepository]
    Hooks --> Summary[Summary and tier actions]
    Summary --> Identity[Instance and billing extraction]
    Identity --> Repo
    Dashboard --> Buy[Label purchase action]
    Buy --> Guard[Quota engine]
    Guard --> Repo
    Buy --> EP[EasyPost postage purchase]
    Buy --> Ship[(Shipments)]
    Buy --> Repo
    Repo --> Sub[(Merchant subscriptions)]
    Repo --> Count[(Monthly usages)]
    Repo --> Log[(Usage logs)]
```

The dotted line represents expected external delivery. No live Wix checkout, registered webhook, actual product
or merchant payment was verified.

## 3. Complete subscription lifecycle

### 3.1 Installation and initialization

1. `src/app/api/oauth/v1/authorize/route.ts` starts authorization. The signup GET in
   `src/app/api/oauth/v1/signup/route.ts:7–25` calls `wixAppClient.auth.handleOAuthCallback()`, then
   `getOrCreateSubscription(instanceId)`. Initialization errors are caught and the installation redirect continues.
2. The installation webhook separately queues APP_INSTALLED. `WebhookWorker.executeJob()` in
   `src/app/utils/webhook-worker.ts:134–162` loads settings and initializes the subscription in parallel.
   Its default-settings write depends on a missing result. `getSettings()` in
   `src/app/repositories/prisma-store.ts:94–96` returns defaults when no row exists, so this branch normally skips persistence.
3. The first quota check or summary can also create a missing subscription.
   `src/app/repositories/subscription-repo.ts:33–54` uses an upsert with an empty update.
   A new row starts FREE, ACTIVE, quota 5, price 0, package basic, period start now and end at UTC month-end.
   Repeat installation preserves the existing row, including a prior cancellation.

### 3.2 Reading status can change the plan

`src/app/client-hooks/subscriptions.ts:17–27` calls `getSubscriptionSummaryAction()` in
`src/app/actions/subscription.action.ts:13–26`. The action uses `resolveInstanceWithBilling()` from
`src/app/actions/app-data.ts:39–59`. It prefers vendorProductId over packageName. When a package exists and
the mapped tier differs or the row is absent, it calls `updateSubscriptionPlan()` before returning the summary.

An unchanged tier does not repair incorrect status, quota, price, identifiers or period dates. Missing billing data
leaves existing entitlements in place. No authoritative Wix subscription lookup or periodic reconciliation was found.
The identity and freshness risks are detailed in C-03 and H-05.

### 3.3 Checkout, payment and management

`BillingTab.handleUpgradeToPlan()` in `src/app/dashboard/parts/tabs/BillingTab.tsx:41–51` shows an opening
toast and passes the instance and package to `openWixUpgradeCheckout()`. In `src/app/utils/wix-checkout.ts:14–98`,
`getClientAppInstanceId()` reads URL parameters or decodes the iframe instance payload for navigation.
`getWixUpgradeCheckoutUrl()` uses NEXT_PUBLIC_WIX_APP_ID or a hardcoded fallback and constructs
`https://www.wix.com/apps/upgrade/{APP_ID}?appInstanceId={INSTANCE_ID}&packageId={PACKAGE_ID}`.
The options type includes appId, but the builder uses its configured ID. The new tab is opened with window.open.

`handleManageSubscription()` calls `openWixSubscriptionManagement()` for
`https://manage.wix.com/account/billing`. The app provides no local card form, charge capture, invoice generation,
refund action, subscription cancellation API, pending checkout record or payment completion callback.
The OAuth signup callback is for installation. Checkout success, package preselection and cancellation behavior
require verification in a Wix test installation.

### 3.4 Event endpoints and delivery

| Public path | Handler | Behavior |
|---|---|---|
| /api/webhooks | `src/app/api/webhooks/route.ts` | Unified GET health and POST dispatcher |
| /api/webhooks/v1 | `src/app/api/webhooks/v1/route.ts` | Re-exports unified GET and POST |
| /api/webhooks/v1/billing | `src/app/api/webhooks/v1/billing/route.ts` | Queues BILLING_EVENT when instance and event type exist |
| /api/webhooks/v1/install | `src/app/api/webhooks/v1/install/route.ts` | Queues APP_INSTALLED |
| /api/webhooks/v1/uninstall | `src/app/api/webhooks/v1/uninstall/route.ts` | Queues APP_REMOVED |
| /api/webhooks/v1/orders | `src/app/api/webhooks/v1/orders/route.ts` | Order cancellation can change shipment state. No quota credit |

`next.config.js` rewrites the unversioned billing, install, uninstall and orders suffixes to their v1 routes.
The unified dispatcher checks installation first, then removal, then event names containing plan, billing or
subscription. Unknown events are acknowledged. Health GET responses establish no evidence of successful processing.

`src/app/utils/wix-webhook-verifier.ts:88–330` implements `verifyAndParseWixWebhook()`. It tries Wix SDK
parseJWT, configured RS256 verification, then HS256. Decoded-only JWT and direct JSON fallbacks set isVerified
false. The routes log verification metadata but do not require a verified result before queueing.
Some parser paths also fall back to a site identifier when extracting the installation identity.

`src/app/utils/webhook-worker.ts:24–180` implements `enqueue()`, `triggerQueueProcessing()`,
`executeJobWithRetry()`, `executeJob()` and `drain()`. Each process has an in-memory sequential queue.
The default is one attempt and three retries after approximately 100, 200 and 400 ms. Exhausted jobs are logged
and dropped. Routes explicitly drain in test mode. Normal HTTP 200 responses can precede persistence, and the
billing route also returns 200 on exceptions.

### 3.5 Activation, renewal, downgrade, cancellation and removal

`handleWixBillingWebhookEvent()` in `src/app/actions/billing-webhook.action.ts:23–74` uses data or payload,
then vendorProductId, packageId or packageName, and subscriptionId or id. A missing instance returns null.
The matching rules below describe the local code. Actual event registrations were unavailable.

| Input | Result |
|---|---|
| Name contains purchased, changed, upgrade or renew | Map package and write ACTIVE tier. This branch runs first |
| Name contains cancel | Mark CANCELLED and set cancelledAt |
| APP_REMOVED worker job | Call the same cancellation repository function |
| Other event | Return current subscription without a change |
| Lower package on a changed event | Replace quota immediately. No pending downgrade |
| Standalone downgrade, expiration or failed payment | No dedicated handling |

`updateSubscriptionPlan()` in `src/app/repositories/subscription-repo.ts:59–103` upserts tier, ACTIVE, catalog
quota and price, package, optional Wix subscription ID and local month-end, clearing cancelledAt. Existing period
start is preserved. An omitted Wix subscription ID leaves an old ID in place on update. The event's billingCycle
and expiresOn fields are ignored. No renewal transaction or proration calculation is saved.

The monthly count survives tier changes. Basic at 5 used becomes Starter with 45 remaining. Growth at 70 used
becomes Starter with zero remaining. There is no schedule for changes at renewal.

`cancelSubscription()` at lines 109–141 only changes status and cancellation time on an existing row.
Without a row, it creates a cancelled Basic record. APP_REMOVED keeps subscription and usage history.
PAST_DUE and EXPIRED exist in the type at `src/app/types/subscription.model.ts:5–6`, but no writer or
entitlement check for either was identified. A cancelled Unlimited row can continue granting unlimited purchases.

```mermaid
stateDiagram-v2
    [*] --> Missing
    Missing --> Basic: OAuth, install, summary or quota
    Missing --> Paid: Paid package update
    Missing --> CancelledBasic: Cancellation before initialization
    Basic --> Checkout: Open Wix
    Checkout --> Basic: No confirmed state change
    Checkout --> Paid: Paid package synchronized
    Basic --> Paid: Local tier write
    Paid --> Paid: Upgrade, renewal or paid downgrade
    Paid --> Basic: Change mapped to FREE
    Paid --> Cancelled: Cancellation or removal
    Cancelled --> Cancelled: Month rolls over with quota retained
    Cancelled --> Paid: Activation event
    note right of Cancelled
        No automatic expiry transition.
        Existing allowance still applies.
    end note
```

## 4. Pricing plans

`src/app/types/subscription.model.ts:8–93` defines PlanTierConfig and SUBSCRIPTION_PLANS.
Prices are USD. Package strings are configured locally. Actual Wix product IDs and prices remain unverified.

| Plan | Internal tier | Package | Monthly | Annual discount | Derived annual total | Monthly labels |
|---|---|---|---:|---:|---:|---:|
| Basic | FREE | basic | $0 | — | $0 | 5 |
| Starter | STARTER | starter | $5 | 20% | $48 | 50 |
| Growth | GROWTH | growth | $10 | 20% | $96 | 100 |
| Unlimited | UNLIMITED | unlimited | $20 | 10% | $216 | Unlimited (-1) |

Annual totals are arithmetic illustrations only. The UI displays discounts. No local annual selector, purchased
interval, separate yearly product mapping or authoritative yearly invoice amount was found. Status belongs to
each installation's subscription. Each catalog tier can be written ACTIVE and retained on cancellation.

| Plan | Advertised features beyond the label count |
|---|---|
| Basic | Free installation and testing, live USPS/FedEx/UPS/DHL rates, cartonization, SCAN Forms, standard email support |
| Starter | Live rates, automated packing and presets, SCAN Forms, real-time tracking sync, priority email support |
| Growth | Starter features, automated batch fulfillment, direct carrier rate matching, expedited support |
| Unlimited | Uncapped volume, unlimited SCAN Forms, priority dispatch and dedicated 24/7 support |

`mapWixPackageToPlanTier()` at lines 166–208 lowercases and trims input. In order it matches unlimited,
growth or 100, starter or 50, then basic or free. Missing and unknown values become FREE. Numeric fragments can
misclassify unrelated product names. A recognized activation event missing its package can downgrade a paid row.
The database stores snapshots, so editing the catalog alone does not update existing allowances.

## 5. Feature access and permission flow

The catalog's features array supplies display text. There is no general capability evaluator or paid-feature
lock component. All four tiers share the following operations subject to merchant configuration, credentials,
valid shipment state and other operational checks. A missing plan check does not prove an advertised feature
such as automated batch processing exists.

| Operation | Entry point | Subscription check |
|---|---|---|
| Rates | `src/app/api/shipping-rates/v1/getRates/route.ts:53,135,236,323` POST | None. Settings and tenant cache apply |
| Packing and matching | `src/app/utils/box-packer.ts`, `src/app/utils/rate-matcher.ts` | None |
| Orders | `src/app/actions/orders.ts:7,49` getLastOrders, searchOrdersAction | None |
| Quotation and shipment list | `src/app/actions/easypost-shipments.ts:42,213` createShipmentForOrderAction, listShipmentsAction | None |
| Label purchase | `src/app/actions/easypost-labels.ts:16,47` buyShipmentLabelAction | assertQuotaAvailable |
| Existing label | `src/app/actions/easypost-labels.ts:130` getLabelUrlAction | None |
| Tracking | `src/app/actions/easypost-tracking.ts:12,66,77` trackShipmentAction, listTrackingRecordsAction, getTrackingRecordAction | None |
| SCAN Forms | `src/app/actions/easypost-manifests.ts` createScanFormManifestAction, listScanFormsAction, getScanFormAction | None |
| Fulfillment | `src/app/actions/easypost-shipments.ts:243` syncOrderFulfillmentAction | None |
| Settings | `src/app/actions/app-data.ts:120–174` getMerchantSettingsAction, saveMerchantSettingsAction, validateEasyPostCredentialsAction | Signed merchant check, no tier guard |
| Onboarding | `src/app/actions/onboarding.ts:30,61` getOnboardingProgressAction, completeOnboardingAction | Setup state, no tier guard |

No separate support queue or priority dispatch entitlement was located. Confirm which differences are commercial
promises before introducing additional restrictions.

```mermaid
flowchart TD
    A[Merchant action] --> B{New label purchase?}
    B -->|No| C[Feature-specific operational checks]
    C --> D[Rates, tracking, manifest or other operation]
    B -->|Yes| E[Resolve tenant and validate shipment]
    E --> F[Load local subscription]
    F --> G{Unlimited or quota equals -1?}
    G -->|Yes| H[Allow purchase]
    G -->|No| I{Monthly usage below quota?}
    I -->|Yes| H
    I -->|No| J[QuotaExceededError]
    J --> K{Message recognized?}
    K -->|Yes| L[Upgrade modal]
    K -->|No| M[Generic failure toast]
    N[Status and expiry] -. Ignored by quota decision .-> G
```

## 6. Usage tracking and enforcement

### 6.1 Counted resource and rollover

One successfully recorded label purchase increments the installation's count by one. Quotes, draft shipment
creation, rate requests, downloads, tracking, manifests, fulfillment, orders and setup do not consume quota.
Unlimited purchases still write usage. No separate test-mode exemption, refunded-label adjustment, cancellation
credit or void reversal was found. A failed provider call before local completion normally records nothing.

`src/app/types/subscription.model.ts:147–161` defines `getBillingCycleKey()` as UTC YYYY-MM and
`getCycleEndDate()` as the last millisecond of the UTC month. The first operation in a new month selects or
creates a new row. Old counters remain and unused labels do not roll over. No scheduled reset job is needed.
The period end stored on the subscription can become stale because the existing-row initialization update is empty.

### 6.2 Guard and reporting calculations

- `src/app/utils/quota-engine.ts:35–71` — checkQuotaAvailable initializes the subscription. Either UNLIMITED
  or monthlyQuota equal to -1 allows purchases immediately, returning -1 remaining and zero labelsGenerated.
- Finite tiers load monthly usage and permit purchases only when labelsGenerated is less than monthlyQuota.
  Remaining labels equal max(0, quota minus usage). A generic Wix upgrade URL is built separately here.
- `assertQuotaAvailable()` at lines 76–90 throws QuotaExceededError with code MONTHLY_LABEL_QUOTA_EXCEEDED
  and details when blocked. `checkQuotaAction()` in `src/app/actions/subscription.action.ts:31–34` exposes
  the non-throwing check. The purchase action calls the guard directly.
- `src/app/repositories/subscription-repo.ts:245–267` — getSubscriptionSummary loads actual usage for every
  tier. It recognizes unlimited by quota -1 alone, reports zero percent for unlimited and otherwise rounds
  usage divided by quota times 100, capped at 100. Exhaustion means finite usage at least equal to quota.
  The return fields are subscription, planConfig, currentUsage, remainingLabels, usagePercentage, isExhausted
  and cycleResetDate. The reset date comes from currentPeriodEnd.

### 6.3 Purchase and failure boundaries

1. `src/app/actions/easypost-shipments.ts:42–204` requests rates and signs a quote without saving a new draft.
   `src/app/utils/shipment-quote.ts:12–25` binds the quote to the credentials, installation and shipment.
2. `src/app/actions/easypost-labels.ts:16–47` resolves identity and settings. Purchased or manifested shipments
   with a label URL return early. Other invalid states are rejected. It validates the quote or legacy CREATED
   draft, checks rate selection and calls assertQuotaAvailable.
3. For new quotes, `src/app/repositories/prisma-store.ts:242–247` startLabelPurchase creates LABEL_PENDING.
   The unique EasyPost shipment ID helps prevent repeat attempts for that quote. Legacy drafts skip this insert.
4. `src/app/utils/easypost-client.ts:200–241` buyShipment calls EasyPost Shipment.buy. This is a postage
   transaction using merchant shipping credentials. Unlimited app access does not imply free postage.
5. `src/app/actions/easypost-labels.ts:68–83` writes LABEL_PURCHASED and provider details via
   updateShipmentStatus. A failure here can leave a provider purchase without a local success record.
6. `src/app/repositories/subscription-repo.ts:171–240` recordLabelPurchaseUsage recalculates the cycle,
   reads the subscription, upserts the counter with an atomic increment, sets the latest purchase time,
   inserts the audit row and returns newCount and remaining. Only the counter and log share this transaction.
7. `src/app/actions/easypost-labels.ts:85–127` catches accounting failures as warnings. For a Wix order with
   tracking, it attempts syncOrderFulfillmentAction. Fulfillment failures are also logged independently.

```mermaid
flowchart TD
    A[Purchase request] --> B{Purchased label already stored?}
    B -->|Yes| C[Return existing label]
    B -->|No| D[Validate rate and quote or draft]
    D --> E{Quota available?}
    E -->|No| F[Reject before provider call]
    E -->|Yes| G[New quote creates pending row]
    G --> H[Buy postage]
    H -->|Failure| I[Purchase error or unresolved pending state]
    H -->|Success| J[Persist purchased shipment]
    J -->|Failure| K[Provider reconciliation required]
    J -->|Success| L[Counter increment and log in one transaction]
    L -->|Commit| M[Attempt Wix fulfillment if applicable]
    L -->|Rollback| N[Warn and continue without usage]
    N --> M
    M --> O[Return shipment]
    P[Another purchase] -. Can pass before increment .-> E
```

At 4 of 5 labels used, two different shipments can both read 4, both purchase and finish at 6.
The counter records both increments correctly. There is no reservation protecting the last slot.
A month boundary between check and record can also charge a different monthly bucket.

## 7. Database structure

PostgreSQL is configured in `prisma/schema.prisma:5`. The three tables below use String primary keys with
Prisma UUID defaults. Fields are listed by database column. Prisma names use camelCase, for example
instance_id maps to instanceId. A question mark denotes a nullable field.

### 7.1 MerchantSubscription — merchant_subscriptions

`prisma/schema.prisma:163–186`

| Columns | Type and behavior |
|---|---|
| id, instance_id | String primary key and unique installation identifier |
| plan_type, status | String defaults FREE and ACTIVE |
| monthly_quota, price_monthly | Int default 5 and Float default 0 |
| wix_package_id, wix_subscription_id | String? external references |
| current_period_start, current_period_end | DateTime start defaults to now, required end |
| cancelled_at | DateTime? |
| created_at, updated_at | DateTime creation default now and Prisma-managed update time |

One current row per instance. Indexes include the primary key, unique instance_id and (instance_id, status).
No unique external subscription key, database tier enum or status constraint was identified.
The usageRecords and usageLogs relations point to the two children below.

### 7.2 MonthlyUsage — monthly_usages

`prisma/schema.prisma:191–207`

| Columns | Type and behavior |
|---|---|
| id, instance_id, billing_cycle_key | String primary key, installation and UTC month |
| labels_generated | Int default 0 |
| last_label_generated_at | DateTime? |
| subscription_id | String? foreign key to merchant_subscriptions.id |
| created_at, updated_at | DateTime creation default now and Prisma-managed update time |

Both a unique constraint and a separate index cover (instance_id, billing_cycle_key). The repository's
getOrCreateMonthlyUsage at lines 146–166 and recordLabelPurchaseUsage at lines 191–208 omit subscriptionId
on creation. Queries still work through instanceId, but the direct relation can be empty.

### 7.3 SubscriptionUsageLog — subscription_usage_logs

`prisma/schema.prisma:212–232`

| Columns | Type and behavior |
|---|---|
| id, instance_id, shipment_id | String primary key, installation and logical shipment reference |
| tracking_code | String? |
| carrier, service | Required String values |
| rate_amount | Float default 0, no currency field |
| plan_type, quota_count_after | String tier and Int count immediately after increment |
| subscription_id | String? foreign key to merchant_subscriptions.id |
| created_at | DateTime default now |

Indexes cover (instance_id, created_at) and shipment_id. No unique purchase key, shipment foreign key,
cycle key, adjustment record or database-enforced immutability was found. Both child subscription references
use ON DELETE SET NULL and ON UPDATE CASCADE. Neither foreign key independently enforces matching instance IDs.

### 7.4 Related models and migrations

| Prisma model | Table | Role |
|---|---|---|
| MerchantSettings | merchant_settings | Unique instance configuration and shipping environment |
| MerchantOnboarding | merchant_onboarding | Unique instance setup progress |
| Shipment | shipments | Tenant, order, provider shipment, status, label and postage data |
| ShipmentItem | shipment_items | Shipment contents, child with cascading delete |
| ScanFormOrder | scan_form_orders | Provider manifest and linked shipments |
| TrackingRecord | tracking_records | Tracking code and tracker ID with global unique constraints |

There is no separate local User, Site, billing-owner membership or plan catalog table. Shared instanceId is the
logical connection between settings, onboarding, subscription, shipments and usage. The application does not
maintain a separate user-level usage counter.

```mermaid
erDiagram
    MERCHANT_SETTINGS o|..o| MERCHANT_SUBSCRIPTIONS : instance_id
    MERCHANT_ONBOARDING o|..o| MERCHANT_SUBSCRIPTIONS : instance_id
    MERCHANT_SUBSCRIPTIONS o|--o{ MONTHLY_USAGES : subscription_id
    MERCHANT_SUBSCRIPTIONS o|--o{ SUBSCRIPTION_USAGE_LOGS : subscription_id
    MERCHANT_SUBSCRIPTIONS o|..o{ SHIPMENTS : instance_id
    SHIPMENTS o|..o{ SUBSCRIPTION_USAGE_LOGS : shipment_id
```

Solid lines show actual subscription foreign keys. Dotted lines describe application-level associations.

- `prisma/migrations/20261105175544_/migration.sql` creates the core billing tables at lines 110–157,
  indexes at 202–217 and subscription foreign keys at 226–229.
- `prisma/migrations/20261219000000_add_merchant_onboarding/migration.sql` adds onboarding storage only.
  It was untracked at review time. No migration was applied or checked against a live database.

## 8. Frontend billing experience and file references

| File and symbol | Current behavior |
|---|---|
| `src/app/dashboard/parts/ShippingRatesPageContent.tsx:50–51,96–117` ShippingRatesPageContent | Selects active tab using the tab parameter or initial state. Billing renders for billing. No separate public pricing page found |
| `src/app/dashboard/parts/AppNavigation.tsx:11–23,88` Usage | Shows count and catalog quota in Plans & billing when the menu opens |
| `src/app/dashboard/parts/tabs/BillingTab.tsx:16–153` BillingTab | Current plan, status, reset date, remaining count, manual refresh and usage meter |
| `src/app/dashboard/parts/tabs/BillingTab.tsx:158–340` | Four plan cards, Starter recommendation, pricing, yearly discounts, feature list, checkout, management and FAQ |
| `src/app/dashboard/parts/DataTable.tsx`, `src/app/dashboard/parts/Skeletons.tsx` | Shared Panel, Status, Shimmer and UsageSkeleton presentation |
| `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:350,615–623` | Hardcoded Basic and five-label messaging on welcome and review |
| `src/app/dashboard/parts/onboarding/OnboardingGate.tsx:48` | Change Plan sets requested tab to billing |
| `src/app/dashboard/parts/tabs/OrdersTab.tsx` | Entry to shipment preparation |
| `src/app/dashboard/parts/modals/ShipmentPreparationModal.tsx:488–529,808` handleBuySelectedLabel | Quote purchase, error matching and upgrade modal |
| `src/app/dashboard/parts/tabs/ShipmentsTab.tsx:38–73,239` handleBuyLabel | Stored shipment purchase and equivalent error matching |
| `src/app/dashboard/parts/modals/QuotaExceededUpgradeModal.tsx:29–250` | Summary-based plan and usage, optional details, Starter and Unlimited offers, close or wait |
| `src/app/dashboard/parts/tabs/TrackingTab.tsx`, `src/app/dashboard/parts/tabs/ManifestsTab.tsx`, `src/app/dashboard/parts/tabs/SettingsTab.tsx` | Operational tabs without paid-tier locks |

The progress bar changes appearance at 75%, warnings appear at 80% and exhaustion at 100%.
Unlimited displays its count without a finite meter. A matching plan card is disabled and marked Active based
on tier alone. Other paid tiers all say Upgrade, including lower tiers. The non-current Basic card opens account
management. The opening toast confirms navigation intent only. There are no dedicated payment pending, success,
failure, overdue, grace, refund or renewal-failure messages.

### 8.1 Client communication and freshness

- `src/app/client-hooks/access-token.ts:5–10` useAccessToken prefers a query access token, otherwise calls
  dashboard.getAccessToken. `src/app/client-hooks/subscriptions.ts:12–61` uses subscription-summary with
  30 seconds stale time and quota-check for the optional availability query.
- useUpdateSubscriptionTier calls the direct server mutation and invalidates both keys. BillingTab instead
  opens Wix. No active purchase-flow consumer of useCheckQuota was identified.
- `src/app/client-hooks/labels.ts:9–34` useBuyLabel invalidates labels, shipments, orders, wix-orders and
  subscription-summary on settlement. The separate quota-check key is left untouched.
- `src/app/client-hooks/shipments.ts`, `src/app/client-hooks/manifests.ts`,
  `src/app/client-hooks/tracking.ts` and `src/app/client-hooks/orders.ts` support the surrounding operations.

### 8.2 History and mock boundaries

`getUsageHistory(instanceId, limit = 12)` in `src/app/repositories/subscription-repo.ts:272–280` returns
descending monthly records. No dashboard consumer was found. Individual label logs describe postage consumption.
No local invoice, charge, refund, renewal, webhook receipt or plan-transition history exists.

`src/app/utils/access-token.ts` detects a testing token. `src/app/actions/orders.ts` and
`src/app/actions/app-data.ts:103–106` have mock paths using `src/app/utils/mocks-server.ts`.
Order payment status and billingInfo in mock orders, `src/app/utils/address-helper.ts` and shipment preparation
refer to shoppers. They do not represent app subscription payments. No comparable mock subscription provider
was identified in the production summary action.

## 9. Security and reliability findings

Severity reflects potential impact from the reviewed code. No exploit, live exposure or production incident
was verified. References below identify the controlling functions and smallest practical remediation.

### Critical

**C-01 — Direct entitlement mutation.** `src/app/actions/subscription.action.ts:39–54`
updateSubscriptionTierAction accepts a tier and package and calls updateSubscriptionPlan without a payment
lookup or administrator check. `src/app/client-hooks/subscriptions.ts:46–61` exports useUpdateSubscriptionTier.
The normal checkout screen does not use this mutation. Restrict entitlement writes to server-internal verified
events and authorized reconciliation. Review client reachability of all exported billing server actions.

**C-02 — Verification results are optional.** `src/app/utils/wix-webhook-verifier.ts:225–317` returns
unverified decoded JWT and JSON results. POST in `src/app/api/webhooks/route.ts` and
`src/app/api/webhooks/v1/billing/route.ts` processes identifiers without requiring isVerified.
Install and removal endpoints follow the same pattern. Untrusted data can reach subscription-changing jobs.
Require verified sender, expected event type, installation identity and validated payload before any enqueue.
Keep unsigned synthetic fixtures confined to tests.

**C-03 — Untrusted tenant selection.** `src/app/actions/app-data.ts:23–59` resolveInstanceId accepts a
provided instanceId. resolveInstanceWithBilling can combine it with another token's billing and tolerates parsing
failure when an ID remains. `src/app/actions/app-instance.ts:3` parseAccessToken calls decodeJwt in
`src/app/utils/jwt-verify.ts:4–10`, which decodes without signature verification. Its time check requires both
expiration in the past and issuance in the future, missing ordinary expired tokens. Tenant-filtered queries
depend on this identity for subscription reads, writes and postage operations. Derive the tenant exclusively
from an authenticated server context and authorize the requested role.
`src/app/utils/merchant-auth.ts:13–36` requireVerifiedMerchant and verifyMerchantInstance already check
signed instance freshness and user identity for newer settings/onboarding flows. Use an appropriate verifier
for each token format.

**C-04 — Credential logging.** `src/app/api/oauth/v1/signup/route.ts:9–15` GET explicitly writes OAuth
access and refresh tokens to console output. `src/app/utils/request-logger.ts:98` and
`src/app/utils/logger.ts:456` also retain raw URLs, which can contain sensitive query data.
Remove token logging, sanitize URLs and conduct an authorized exposure review. No logs were accessed.

### High

| ID | Location and behavior | Consequence and corrective action |
|---|---|---|
| H-01 | `src/app/utils/quota-engine.ts:35–90` checkQuotaAvailable precedes `src/app/actions/easypost-labels.ts:46–100` purchase and recording | Concurrent purchases exceed the cap. Reserve capacity atomically before external work |
| H-02 | `src/app/repositories/subscription-repo.ts:109–141` cancelSubscription preserves quota. `src/app/utils/quota-engine.ts:35–71` ignores status and expiry | Paid access can persist indefinitely. Enforce a verified paid-through policy |
| H-03 | `src/app/actions/easypost-labels.ts:85–100` buyShipmentLabelAction suppresses usage errors | Purchased label may never count. Existing-label return skips repair. Persist a recoverable accounting obligation |
| H-04 | `src/app/utils/webhook-worker.ts:24–180` enqueue and executeJobWithRetry have volatile state. `src/app/actions/billing-webhook.action.ts:45–69` has no event version | Restart, duplicate or stale delivery can lose changes or reactivate cancelled plans. Persist unique receipts and reconcile ordering before applying |
| H-05 | `src/app/actions/subscription.action.ts:13–26` getSubscriptionSummaryAction writes different token tiers without freshness precedence | A stale read can overwrite a newer event. Make summaries read-only and synchronize through one trusted service |
| H-06 | GET in `src/app/api/labels/[id]/route.ts:17–27` and `src/app/api/manifests/[id]/summary/route.ts:17–27` trusts query instanceId. `src/app/repositories/prisma-store.ts:470–498` saveTrackingRecord upserts by globally unique tracking code | Document ownership is unverified and code collisions can affect another tenant. Authenticate downloads and enforce tenant ownership on tracking writes |
| H-07 | `src/app/actions/easypost-labels.ts:32–83` and `src/app/repositories/prisma-store.ts:242–247,332–348` startLabelPurchase and updateShipmentStatus | Provider success followed by local failure can strand pending shipments. Reconcile provider state before repeat purchases and cover legacy drafts |
| H-08 | `prisma/schema.prisma:212–232` and `src/app/repositories/subscription-repo.ts:171–240` recordLabelPurchaseUsage lack a unique accounting reference | Repeating accounting can charge the allowance twice. Use one durable purchase key per consumption |

Existing controls worth preserving include getShipmentById, updateShipmentStatus and getScanFormById tenant
filters in `src/app/repositories/prisma-store.ts:275–278,340–348,423–429`, signed quote checks and the
tenant component of generateRateCacheKey in `src/app/utils/rate-cache.ts:14–23`.

### Medium

| ID | Location and issue | Improvement |
|---|---|---|
| M-01 | `src/app/types/subscription.model.ts:20–93` features are strings only | Confirm exclusive features and implement server capability decisions where required |
| M-02 | `src/app/repositories/subscription-repo.ts:245–267` getSubscriptionSummary can return an old period end | Derive the next UTC reset separately from billing renewal |
| M-03 | `src/app/utils/quota-engine.ts:19–30` QuotaExceededError puts the code in a separate property. The handlers in section 8 inspect message only | The actual phrase “limit of 5 reached” contains neither “limit reached” nor “quota” nor the code. Return a typed result and test both callers |
| M-04 | `src/app/actions/billing-webhook.action.ts:45–69` does not schedule downgrades or handle standalone downgrade events | Store effective transitions under the approved policy |
| M-05 | `src/app/types/subscription.model.ts:8–18` yearlyDiscountPercent is presentation metadata | Verify annual products and store billing interval and renewal evidence |
| M-06 | `src/app/types/subscription.model.ts:166–208` mapWixPackageToPlanTier accepts substrings and falls back to FREE | Use exact product IDs and reconcile unknown or missing products |
| M-07 | `src/app/repositories/subscription-repo.ts:59–103` updateSubscriptionPlan overwrites the current state | Keep a transition ledger and verified billing references |
| M-08 | `src/app/repositories/subscription-repo.ts:146–166,191–208` omits the monthly FK | Populate it consistently or explicitly define ownership by installation only |
| M-09 | `src/app/dashboard/parts/modals/QuotaExceededUpgradeModal.tsx:145–245` offers Starter and Unlimited to all tiers | Exclude current and lower plans, include Growth and wire the optional comparison callback in both callers |
| M-10 | `src/app/dashboard/parts/tabs/BillingTab.tsx:21–29,87,168–196` falls back to Basic/ACTIVE and labels matching tiers Active | Show unavailable state on query failure and distinguish cancelled status from current tier |
| M-11 | `src/app/actions/easypost-labels.ts:46–100` does not separate successful test purchases | Decide whether test usage belongs to the live allowance |
| M-12 | `prisma/schema.prisma:163–232` uses Float, omits audit currency and stores status and tier as strings | Add exact money representation, currency and validated domain constraints |
| M-13 | `src/app/utils/wix-webhook-verifier.ts:49–79` isAppInstalledEvent matches the installed substring in uninstalled. Unified POST checks it first | Some removal events can initialize instead of cancel. Match exact registered event names |
| M-14 | `src/app/client-hooks/subscriptions.ts:12–41` uses tenant-independent keys | Provider remount helps when instance changes. Scope keys explicitly for token-only context switches |
| M-15 | `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:350,615` assumes Basic | Read the current subscription for existing merchants |
| M-16 | `src/app/utils/quota-engine.ts:36` and `src/app/repositories/subscription-repo.ts:180` calculate independent months | Bind reservation and settlement to the same agreed cycle |
| M-17 | `src/app/utils/webhook-worker.ts:83–129` awaits retries in one queue | A failing job delays unrelated tenants. Use bounded durable workers and per-installation ordering |

### Low

| ID | Location and issue | Improvement |
|---|---|---|
| L-01 | `prisma/schema.prisma:204–205` repeats the monthly unique index columns | Review database plans before removing the redundant index |
| L-02 | `src/app/dashboard/parts/tabs/BillingTab.tsx:23–31` recalculates summary values and AppNavigation uses catalog quota | Use one summary projection for both views |
| L-03 | `src/app/utils/quota-engine.ts:59–60` duplicates `src/app/utils/wix-checkout.ts:39–84` URL logic | Centralize the builder and validate its options |
| L-04 | `src/app/repositories/subscription-repo.ts:123,188` and the upgrade modal hardcode plan defaults | Read defaults and offers from the catalog |
| L-05 | `src/app/utils/quota-engine.ts:42–50` reports zero Unlimited usage | Report actual usage or omit unavailable figures |
| L-06 | `src/app/dashboard/parts/modals/QuotaExceededUpgradeModal.tsx:10–42` declares unused success handling and subscribes even when closed | Define checkout return behavior and avoid unnecessary hidden queries |
| L-07 | `src/app/client-hooks/labels.ts:26–34` leaves quota-check cached and useCheckQuota has no active consumer | Consolidate queries or invalidate both |
| L-08 | `src/app/repositories/subscription-repo.ts:272–280` getUsageHistory has no dashboard consumer | Expose usage history if wanted and label it separately from invoices |

## 10. Reusable components and recommended sequence

| Order | Reuse | Change and acceptance criterion |
|---|---|---|
| 1. Identity and authority | merchant-auth verification approach, Wix SDK client, tenant-filtered repositories | Only verified installation and authorized users may read or act. No client-selected tier grants paid access. Remove sensitive logging |
| 2. Subscription lifecycle | SUBSCRIPTION_PLANS, DTOs, SubscriptionRepository | Validate product IDs, interval, paid-through, cancellation effective time, pending transitions and last verified state. Keep payment state separate from monthly usage |
| 3. Event reliability | Parser, billing handler and worker job separation | Authenticate, validate, persist a unique receipt, acknowledge, process with ordering checks, retry durably and retain failures for review |
| 4. Purchase accounting | Signed quotes, LABEL_PENDING, monthly unique key, counter/log transaction | Atomically reserve allowance, perform provider call outside the transaction, confirm once, release definite failures and reconcile ambiguous results |
| 5. Feature policy | Existing service actions and plan catalog | Confirm whether feature differences are intended. Enforce approved capabilities on the server and render the same decisions in the UI |
| 6. Merchant experience | BillingTab, UsageSkeleton, useSubscriptionSummary, upgrade modal, getUsageHistory | Display actual status, next reset, renewal, relevant plan offers, checkout return state and usage history |

For future processing, reconcile paid subscriptions periodically with a verified Wix source. Store provider event
identity, effective time, processing status and transition history. Avoid treating delivery order or dashboard
reads as proof of an entitlement change. These recommendations describe future work only.

### Business decisions still required

- Confirm calendar-month versus renewal-date allowances and monthly treatment of annual products.
- Decide whether test labels, refunds and voids consume or restore quota, and whether overages are allowed.
- Specify cancellation, grace period, payment failure, expiry and downgrade timing, including usage above a lower cap.
- Decide which advertised capabilities and support levels are exclusive to paid tiers.
- Define reinstall, site transfer, historical retention and grandfathered pricing rules.

## 11. Existing tests, design history and verification checklist

### 11.1 Inspected test coverage

| File | Evidence and limits |
|---|---|
| `tests/unit/subscription-model.test.ts` | Catalog, cycle key, UTC month end and arithmetic |
| `tests/unit/quota-engine.test.ts` | Initialization, allowance, increments, exhaustion, Starter and Unlimited |
| `tests/unit/billing-webhook.test.ts` | Mapping, purchase, change, cancellation and missing instance |
| `tests/unit/billing-ui-and-dashboard.test.ts:101–125` | Synthetic error strings match a copied detector rather than the actual thrown message. Does not prove modal behavior |
| `tests/unit/webhooks-audit.test.ts` | Verification, JSON parsing, health, install and uninstall. Parsing tests do not prove rejection at the route |
| `tests/unit/shipment-lifecycle.test.ts` | Mock provider lifecycle with Prisma cleanup. Unsuitable for a read-only run |
| `tests/unit/onboarding-auth.test.ts`, `tests/unit/onboarding-repository.test.ts`, `tests/unit/settings-cache.test.ts` | Adjacent identity, setup and caching controls |
| `tests/e2e/dashboard.spec.ts`, `tests/e2e/onboarding.browser.cjs` | Dashboard and onboarding browser coverage. No verified paid checkout run |

### 11.2 Design history

Read the following as design intent. The current code does not implement the planned strict webhook rejection,
verified token synchronization or atomic quota guard in full.

- [Billing overview](plan/billing/README.md)
- [Plan matrix and models](plan/billing/01_SUBSCRIPTION_TIERS_AND_DATA_MODEL.md)
- [Quota design](plan/billing/02_QUOTA_ENFORCEMENT_ENGINE.md)
- [Wix integration design](plan/billing/03_WIX_APP_MARKET_BILLING_INTEGRATION.md)
- [Dashboard and upgrade design](plan/billing/04_BILLING_DASHBOARD_AND_UPGRADE_UI.md)
- [Onboarding design](plan/user-onboarding-implementation.md) and [onboarding inventory](../ONBOARDING-FACTS.md)

### 11.3 Suggested verification in an isolated environment

1. Compare external Wix products, package identifiers, annual prices, registered event names, payloads and
   subscription lookup capabilities with the local catalog. Confirm checkout preselection and return behavior.
2. With synthetic tenants, verify that invalid identities, mismatched installations, unauthorized tier updates
   and unverified events cause no data changes. Confirm protected document ownership and cache isolation.
3. Replay synthetic duplicate, delayed and out-of-order lifecycle fixtures. Check cancellation, reinstatement,
   renewal failure, paid-through expiry, downgrade and worker restart recovery.
4. Mock two purchases competing for one slot. Confirm only one reaches the provider. Simulate provider success
   followed by local failure, repeat accounting, ambiguous timeout, legacy draft retry and UTC rollover.
5. Exercise both label interfaces using the actual structured quota failure. Verify correct offers, plan
   navigation, loading and error states, paid onboarding, Unlimited counts and summary refresh after purchase.
6. In authorized isolated storage, compare schema constraints, purchased shipments, unique audit records and
   aggregate counts. Check reconciliation of missing records and credential-free diagnostics.

**Verification boundary.** This is a static audit of the working tree. The standard test script loads an environment
file and some suites perform database cleanup. No tests or build were run, no production behavior is asserted
and no implementation changes are included.
