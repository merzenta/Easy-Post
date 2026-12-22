# Codex implementation prompt — Merchant onboarding for EasyPost for Wix

Implement a five-step setup wizard inside the existing Wix dashboard. Store progress per verified Wix installation so authorized store managers can resume across sessions and devices.

## Confirmed product decisions

- Open the wizard first for new merchants. Offer **Set up later** on Welcome and **Save and exit** throughout. Deferred merchants land on the dashboard with a resume banner.
- Accept a verified **Test or Production** EasyPost connection. Label Test mode throughout the review, completion screen and dashboard. Explain that live postage requires production credentials.

## Project context

The inspected application uses Next.js 14 App Router, React 18, strict TypeScript, Wix Design System, TanStack React Query v5, Next.js Server Actions and Route Handlers, and Prisma 5 with PostgreSQL. Follow Node 20.11.0, the npm lockfile and the repository formatting conventions.

Wix installation provides the account context. The OAuth authorize and signup handlers under `src/app/api/oauth/v1/` handle installation, and signup initializes a subscription by instance ID. The inspected schema has no local user, personal profile or role table. Use Wix identity and management permissions. Omit personal registration, passwords, marketing questions and paid-plan selection.

`/dashboard` renders ShippingRatesPage → AppProviders → ShippingRatesPageContent. Its existing tabs are orders, shipments, manifests, tracking, billing and settings. Preserve valid tab deep links, the Wix iframe, navigation and existing dashboard actions. Plans are Basic (FREE), Starter, Growth and Unlimited. Billing already handles upgrades.

MerchantSettings stores encrypted credentials, origin, carriers, package presets, label format, fees, fallback rate and item weight under a unique instanceId. Shipment, ShipmentItem, ScanFormOrder and TrackingRecord support operations. MerchantSubscription, MonthlyUsage and SubscriptionUsageLog support billing and quotas. The wizard needs only merchant configuration and its own progress record.

## Entry rules

Read status before mounting dashboard queries. A completed record opens the dashboard. An active draft resumes its saved step. Deferred merchants see Resume setup. Without a progress record, inspect the actual MerchantSettings row. Configured legacy merchants go directly to the dashboard. Offer incomplete legacy merchants a setup invitation. With no settings row, open Welcome even if a subscription exists. A failed lookup requires a retry state.

PrismaMerchantSettingsRepository.getSettings() synthesizes settings with a sample address when no row exists. Add a persisted-row lookup that returns null on absence. Never infer completion from defaults or a subscription. Avoid provider calls on dashboard entry. Later credential failures should link to Settings and preserve completion history.

## Wizard

1. **Welcome.** Explain checkout rates, labels, fulfillment, tracking and manifests. Ask the merchant to have their EasyPost key and shipping address ready. Offer Get started and Set up later. Display the existing plan when available. Keep billing optional.
2. **Connect EasyPost.** Default to TEST. Show an accessible masked key input, reveal control, key-location guidance, environment explanation and Verify connection button. Verify an explicitly supplied key or the merchant’s existing credential on the server. Check environment compatibility and confirm that the provider operation works for both modes before using the existing User.retrieveMe() validation. Changing key or environment invalidates verification. Show pending, success, invalid-key, timeout and retry states. Encrypt only successfully verified draft keys, clear transient plaintext and store a verification timestamp. Leave webhook configuration in Settings.
3. **Shipping origin.** Use EasyPostMerchantLocation. Require contact name or company, street1, city, country, phone, and region/postal code where applicable. Street2 and email are optional. Prefill genuine persisted information only. New merchants start with empty fields and editable US country default. Trim text, validate country codes, normalize region with normalizeStateCode where applicable, support international phones and validate supplied email. Require correction of the bundled sample address. Use inline errors without paid address verification.
4. **Shipping preferences.** Offer USPS, FedEx, UPS and DHL, label formats PDF/PNG/ZPL/EPL2, default weight in ounces and fallback rate. Explain fallback pricing and carrier availability. Defaults are the existing carrier list, PDF, 16 oz and 10.00. Put handling fees and free shipping threshold in an optional section. Preserve package presets, carrier accounts and other advanced settings. Require distinct supported carriers, at least one selection, positive finite weight and finite nonnegative amounts. Accept valid zero amounts and an unset threshold. Validate NONE/FLAT/PERCENTAGE against the amount. Use defaults preserves existing preferences where present and records the optional customization as skipped.
5. **Review and finish.** Summarize environment, verification time, origin, preferences and existing plan, with Edit links and optional access to Billing. Never display credentials. Finish validates the persisted draft, checks settings conflicts and atomically applies the setup. Show a completion checklist, distinguish sandbox readiness from production, and offer Go to dashboard, View shipping settings and Explore plans. Restore the valid intended tab or default to orders. Explain any separate Wix shipping-region activation using existing activation guidance.

## Persistence and backend

After obtaining the required database-change permission, add a separate MerchantOnboarding model in prisma/schema.prisma and a new additive migration. Preserve prisma/migrations/20261105175544_/migration.sql. Follow existing UUID, snake_case mapping and timestamp conventions. Use a unique instanceId, independent of settings or subscription row creation.

Store status (IN_PROGRESS, DEFERRED, COMPLETED), currentStep (welcome, connection, origin, preferences, review), completedSteps and skippedSteps JSON arrays, allowlisted non-secret draft JSON, nullable draftApiKeyEncrypted, verifiedEnvironment, connectionVerifiedAt, original settingsUpdatedAt, integer version and flowVersion, startedAt, deferredAt, completedAt, createdAt and updatedAt. Initialize versions at 1. Derive NOT_STARTED, EXISTING_CONFIGURED and EXISTING_INCOMPLETE on reads. Keep operational settings untouched while drafting.

Use conditional writes on instanceId and expectedVersion. Make starting and finishing idempotent. On completion, authenticate, validate prerequisites, check credential freshness and environment, and perform any provider verification before entering the transaction. Inside the transaction, check both draft version and settings revision, including concurrent first settings creation. Merge only intended fields, promote verified credentials using the existing encryption format, save settings, mark completion and clear draft credentials and redundant personal data. Roll back all writes on failure. A stale editor receives a conflict with reload/reconciliation.

## Server Action contract

Implement the following authenticated operations in src/app/actions/onboarding.ts. Use the existing Server Action transport. Each accepts an access token separately. Derive merchant identity server-side. All successful results return a sanitized state containing status, currentStep, completedSteps, skippedSteps, non-secret draft, connection configured/verified/environment/verifiedAt, version, flowVersion and optional completedAt. Use ISO timestamps. Failures return a discriminated error with code, safe message, optional fieldErrors and retryable flag.

| Operation | Input besides authentication | Behavior |
|---|---|---|
| getOnboardingAction | None | Read state and eligibility without creating rows |
| startOnboardingAction | None | Create progress once and advance past Welcome |
| saveOnboardingDraftAction | step, patch, expectedVersion | Validate step-specific keys and types, merge partial nested values and return new version |
| verifyOnboardingConnectionAction | environment, apiKey or useExistingCredential, expectedVersion | Authenticate, bound provider time and attempts, verify and save encrypted credential state |
| advanceOnboardingAction | fromStep, toStep, intent, expectedVersion | Enforce prerequisites and NEXT, PREVIOUS, EDIT or USE_DEFAULTS transitions |
| deferOnboardingAction | expectedVersion | Save the current step and defer, including from initial Welcome |
| resumeOnboardingAction | expectedVersion | Restore the last valid step |
| completeOnboardingAction | expectedVersion | Complete from server state and safely acknowledge repeated completion |

Return UNAUTHENTICATED, FORBIDDEN, VALIDATION_ERROR, INVALID_STEP, INVALID_CREDENTIALS, CONNECTION_TIMEOUT, CONFLICT, RATE_LIMITED, SAVE_FAILED or SERVICE_UNAVAILABLE as appropriate. Draft saves may accept incomplete fields. Forward transitions and final completion enforce full validation. Reject unexpected keys, secrets in draft JSON, client completion flags and arbitrary merchant identifiers.

## Security and integration requirements

- useAccessToken obtains a token from Wix or the existing URL flow. Current jwt-verify.ts decodes without signature verification, resolveInstanceId accepts an instance ID, and middleware excludes Server Actions. Introduce a server-only verifier using the supported mechanism for the actual Wix dashboard token. Confirm it against installed SDK and official Wix documentation. Verify application, installation, lifetime and configuration-management authority on every action. Fail closed and report any missing verification capability. Keep synthetic authentication confined to isolated tests.
- Protect existing settings reads, writes, legacy shipping configuration writes and credential checks that could bypass onboarding. Current settings actions return a domain object containing decrypted credentials. Expose a safe settings DTO with hasApiKey and hasWebhookSecret. Support replacing or verifying saved credentials server-side. Empty untouched inputs preserve existing credentials. Keep keys, tokens and provider payloads out of responses, URLs, logs, telemetry, browser storage and query/mutation caches. Sanitize errors and avoid logging addresses.
- Preserve OAuth, webhooks and next.config.js rewrites, shipping-rates/v1/getRates, labels/[id], manifests/[id]/summary and health handlers under src/app/api. Trace shipment, label, tracking and manifest actions. Setup must produce no purchases, quota consumption, fulfillment, subscription changes or webhook delivery. Include a stable persisted settings revision in the merchant rate cache key so completed configuration takes effect.

## Frontend and autosave

Mount OnboardingGate inside AppProviders. Load status before rendering the wizard or dashboard. Show an accessible loader, session-expired and insufficient-permission messages, retry for service failures, and a resume banner for deferred/incomplete stores.

Use existing Wix Page, Card, FormField, Input, Dropdown, Checkbox, Button and Loader patterns. Display Step N of 5 with completed, skipped and current steps, descriptive headings and clear Previous/Continue actions. Use a desktop step list and compact mobile progress. Allow natural iframe scrolling and stack controls at narrow widths. Associate errors with fields, focus the heading on navigation and first invalid field on failure, announce save status, support keyboard controls and reduced motion.

Autosave changed non-secret fields after approximately 600–800 ms. Serialize mutations, merge nested patches, track acknowledged revisions and preserve newer local edits. Flush before navigation, defer and finish. Show Saving, All changes saved or Unable to save with Retry. Preserve unsaved values after failures and warn before losing pending changes. Refresh restores acknowledged progress. Submit plaintext credentials transiently, outside cached mutation variables. Stabilize QueryClient and isolate its lifetime by authenticated installation. Refresh onboarding, merchant settings and shipping app data after completion.

## File-by-file work

Paths below are relative to src/app unless stated otherwise.

| Files | Work |
|---|---|
| prisma/schema.prisma and new migration at repository root | Add approved progress schema and SQL |
| types/onboarding.model.ts, types/app-data.model.ts | Define step/status unions, draft, action results and safe settings DTO |
| repositories/interfaces.ts, repositories/prisma-store.ts | Add onboarding contract and genuine persisted-settings lookup |
| repositories/onboarding-repo.ts, repositories/index.ts | Implement and register versioned persistence and transactional completion |
| utils/merchant-auth.ts, utils/onboarding-validation.ts, utils/onboarding-service.ts | Verify Wix context, normalize inputs, enforce eligibility and transitions |
| actions/onboarding.ts, actions/app-data.ts | Expose authenticated actions and protect settings access |
| utils/easypost-client.ts, utils/crypto.ts | Reuse provider validation and encryption, adapt timeout and error sanitization where necessary |
| utils/rate-cache.ts, api/shipping-rates/v1/getRates/route.ts | Scope cached results to configuration revision |
| client-hooks/onboarding.ts, client-hooks/use-onboarding-autosave.ts | Implement queries, mutations and serialized autosave |
| client-hooks/merchant-settings.ts, client-hooks/app-data.ts, utils/client-providers.tsx | Use safe DTOs and merchant-isolated caches |
| dashboard/parts/ShippingRatesPage.tsx, ShippingRatesPageContent.tsx in the same directory | Mount gate, integrate banner and restore dashboard destination |
| dashboard/parts/tabs/SettingsTab.tsx | Support safe credential replacement and reuse common forms |
| dashboard/parts/onboarding/ | Add OnboardingGate, OnboardingWizard, OnboardingProgress, OnboardingBanner, OnboardingNavigation, OnboardingSaveStatus and scoped CSS |
| dashboard/parts/onboarding/steps/ | Add WelcomeStep, ConnectionStep, OriginStep, PreferencesStep, ReviewStep and CompletionStep |
| utils/test-ids.ts | Extend stable test identifiers |
| tests/unit/ and tests/e2e/onboarding.spec.ts at repository root | Add focused validation, authentication, repository, state, credentials, completion and UI tests |

## Verification, acceptance and handoff

- Exercise fresh, active, deferred, completed, legacy configured, incomplete, subscription-only and lookup-failure cases. Verify placeholder rejection, refresh/resume, previous/edit navigation, optional defaults, retry, review and landing tab.
- Test international addresses, missing fields, nonfinite and negative numbers, zero rates, unsupported carriers/formats, unexpected fields, stale verification and mode changes. Mock valid and invalid provider responses and timeouts.
- Verify invalid/expired tokens, wrong app, missing permission, two-merchant isolation, cache changes and secret redaction. Exercise duplicate actions, interleaved saves, concurrent Settings edits, rollback and retry. Confirm exactly one settings row, preserved advanced values and cleared draft secrets.
- Test keyboard focus, save announcements, iframe overflow and layouts at 320, 375, 768 px and desktop. Preserve existing synthetic dashboard scenarios and screenshots. Confirm Test mode messaging, resume banner removal after completion, original tab links and uninterrupted legacy access.
- Read AGENTS.md and use easypost-review. Before editing run `git --no-optional-locks status --short --branch`, inspect callers and existing edits, then explain affected files and compatibility risks. Preserve all existing user work, lockfile changes and deletions. Never access environment files or expose secrets. Never commit, push, discard work, or perform destructive database operations. Obtain separate permission before schema changes or migration application. Use mocked services and synthetic merchants.
- Use local TypeScript with `node .\node_modules\typescript\bin\tsc --noEmit --incremental false` and scoped ESLint without fixes/cache. Inspect individual tests and imports before isolated execution. Avoid npm test, auto-fixing lint, all, environment-loading builds, uncontrolled Playwright runs and incidental snapshot updates. Do not install missing tools automatically.
- Deliver the approved additive migration before enabling code that depends on it. Document application status and rollout sequence. Recheck scoped diffs and Git status. Report created/modified files, security and legacy behavior, migration requirements, executed checks, failures, skipped checks, synthetic manual verification steps and remaining blockers. Distinguish static inspection from verified runtime behavior.
