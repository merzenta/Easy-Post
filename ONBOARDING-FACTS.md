# EasyPost for Wix: Onboarding and First-Run Facts

Read-only code review notes, based on the current working tree. Each statement is supported by source locations; `NOT FOUND` means no matching behavior or link was found in the inspected code.

## 1. Project summary

- **Framework:** Next.js 14 App Router, React, strict TypeScript, Wix Dashboard SDK/Design System. Evidence: `package.json:19-29`, `tsconfig.json:1`.
- **Dashboard entry:** `/dashboard` → `src/app/dashboard/page.tsx:1-5` → `ShippingRatesPage`; with an `instance` query parameter, it renders `OnboardingGate`. Evidence: `src/app/dashboard/parts/ShippingRatesPage.tsx:8-13`.
- **Backend entry:** Next.js route handlers under `src/app/api`; Wix install webhook is `/api/webhooks/v1/install`, also rewritten from `/api/webhooks/install`. Evidence: `src/app/api/webhooks/v1/install/route.ts:24-30`, `next.config.js:15-17`.

## 2. Onboarding-related files

| File | Purpose |
|---|---|
| `src/app/api/webhooks/v1/install/route.ts` | Receives Wix app installation webhook and queues provisioning. |
| `src/app/api/oauth/v1/authorize/route.ts` | Starts Wix installation authorization. |
| `src/app/api/oauth/v1/signup/route.ts` | Handles Wix OAuth callback and initializes subscription. |
| `src/app/actions/onboarding.ts` | Reads progress; verifies connection; saves, advances, defers, and completes onboarding. |
| `src/app/client-hooks/onboarding.ts` | Client-side onboarding API/query hooks. |
| `src/app/dashboard/parts/onboarding/OnboardingGate.tsx` | Chooses wizard, dashboard, completion, or resume banner. |
| `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx` | Five-step setup wizard and visible copy/fields. |
| `src/app/dashboard/parts/onboarding/onboarding.module.css` | Wizard and setup gate styling. |
| `src/app/repositories/onboarding-repo.ts` | Persists progress and commits verified draft settings. |
| `src/app/types/onboarding.model.ts` | Onboarding steps, state, and draft types. |
| `src/app/utils/onboarding-connection.ts` | Checks EasyPost key format and verifies it with an API request. |
| `src/app/utils/onboarding-validation.ts` | Validates onboarding address and preferences. |
| `src/app/utils/merchant-auth.ts` | Verifies merchant context for onboarding actions. |
| `src/app/utils/settings-form.ts` | Maps persisted settings to/from the settings form. |
| `prisma/schema.prisma` | Defines merchant settings, onboarding progress, and subscription storage. |
| `src/app/utils/webhook-worker.ts` | Creates install-time subscription and default merchant settings. |
| `src/app/repositories/subscription-repo.ts` | Creates and updates subscription records. |
| `src/app/dashboard/parts/tabs/SettingsTab.tsx` | Lets merchants manage EasyPost and shipping settings after setup. |
| `src/app/dashboard/parts/tabs/BillingTab.tsx` | Displays plans, quotas, and billing controls. |
| `src/app/dashboard/parts/ShippingRatesPageContent.tsx` | Dashboard tabs; settings and billing are separate tabs. |
| `src/app/api/shipping-rates/v1/getRates/route.ts` | Shipping-rate API route. |
| `src/app/actions/easypost-labels.ts` | Buys labels through EasyPost. |
| `src/app/utils/easypost-client.ts` | Creates EasyPost API client. |
| `src/app/types/app-data.model.ts` | Merchant settings and default package preset definitions. |
| `src/app/types/subscription.model.ts` | Plan names, prices, and label quotas. |

## 3. Install & first open

- **Install handler:** Wix install webhook queues an `APP_INSTALLED` job. The worker creates a FREE subscription and, if no settings exist, saves TEST mode, PDF labels, USPS/FedEx/UPS/DHL, fallback rate 10, and item weight 16 oz. It does not create an API key or confirmed origin. Evidence: `src/app/api/webhooks/v1/install/route.ts:54-60`, `src/app/utils/webhook-worker.ts:134-159`.
- **First screen shown:** With `instance`, the dashboard checks onboarding state. No progress and no settings opens Welcome; incomplete existing settings may open the wizard or show a setup invitation. Completed records open the dashboard. Evidence: `src/app/actions/onboarding.ts:30-58`, `src/app/dashboard/parts/onboarding/OnboardingGate.tsx:32-55`.
- **Setup-complete flag (name / storage / set by):** `MerchantOnboarding.status` in PostgreSQL (`merchant_onboarding`); completion sets status to `COMPLETED` and records `completedAt`. Evidence: `prisma/schema.prisma:234-254`, `src/app/repositories/onboarding-repo.ts:54-58`.
- **Skippable / reopenable:** Yes. “Set up later” defers onboarding; the dashboard then shows “Resume setup.” Preferences can use defaults. Settings remain accessible from “Carrier & API Settings.” Evidence: `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:160-162,315-324`, `src/app/dashboard/parts/onboarding/OnboardingGate.tsx:57-78`, `src/app/dashboard/parts/ShippingRatesPageContent.tsx:110-129`.

## 4. Required setup fields

Wizard completion requires a verified key/environment, valid origin, and valid preferences; free shipping threshold may be omitted. Package presets are inserted automatically at completion. Evidence: `src/app/actions/onboarding.ts:61-83`, `src/app/utils/onboarding-validation.ts:62-115`, `src/app/repositories/onboarding-repo.ts:30-44`.

| Field (code) | Label | Type | Required | Default | Validation | Stored in | Evidence |
|---|---|---|---|---|---|---|---|
| `apiKey` | “API key from your EasyPost dashboard” | Secret text | Yes | None | TEST begins `EZTK`; production begins `EZAK`; 12–256 chars, no whitespace; verified remotely | Encrypted `MerchantSettings.apiKeyEncrypted` | `src/app/utils/onboarding-connection.ts:8-20`; `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:203-210`; `prisma/schema.prisma:17-22` |
| `environment` | “Environment” (Test/Production) | Select | Yes | `TEST` | Must be `TEST` or `PRODUCTION`; must match verified environment | `MerchantSettings.environment` | `src/app/actions/onboarding.ts:37-39`; `src/app/utils/onboarding-validation.ts:26-28` |
| `merchantLocation.name` | Contact name | Text | Contact name **or** company required | Empty unless prefilled | Name or company required; max 254 chars | JSON `merchant_settings.merchant_location` | `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:12-23`; `src/app/utils/onboarding-validation.ts:92-96` |
| `merchantLocation.company` | Company | Text | Contact name **or** company required | Empty unless prefilled | Name or company required; max 254 chars | Same JSON address | `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:12-23`; `src/app/utils/onboarding-validation.ts:92-96` |
| `merchantLocation.street1` | Street address | Text | Yes | Empty | Required; max 254 chars; rejects placeholder `388 Beale St` with ZIP `94105` | Same JSON address | `src/app/utils/onboarding-validation.ts:100-114` |
| `merchantLocation.street2` | Apartment or suite (optional) | Text | No | Empty | Max 254 chars | Same JSON address | `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:12-23,232-247` |
| `merchantLocation.city` | City | Text | Yes | Empty | Required; max 254 chars | Same JSON address | `src/app/utils/onboarding-validation.ts:100-102` |
| `merchantLocation.state` | State or province | Text | US/CA only | Empty | Required for US or CA; max 254 chars | Same JSON address | `src/app/utils/onboarding-validation.ts:105-107` |
| `merchantLocation.zip` | Postal code | Text | US/CA only | Empty | Required for US or CA; max 254 chars | Same JSON address | `src/app/utils/onboarding-validation.ts:105-107` |
| `merchantLocation.country` | Country code | Text | Yes | `US` | Required; two letters after uppercase normalization; max 254 chars | Same JSON address | `src/app/actions/onboarding.ts:39`; `src/app/utils/onboarding-validation.ts:100-104` |
| `merchantLocation.phone` | Phone | Text | Yes | Empty | 7–15 digits; permits `+`, parentheses, period, spaces, hyphen; max 254 chars | Same JSON address | `src/app/utils/onboarding-validation.ts:97-102` |
| `merchantLocation.email` | Email (optional) | Text | No | Empty | If supplied, must match basic email pattern; max 254 chars | Same JSON address | `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:12-23`; `src/app/utils/onboarding-validation.ts:109-110` |
| `enabledCarriers` | Carrier checkboxes | String array | Yes, one or more | USPS, FedEx, UPS, DHL | Supported values only; non-empty, no duplicates | `MerchantSettings.enabledCarriers` JSON | `src/app/actions/onboarding.ts:40`; `src/app/utils/onboarding-validation.ts:64-71` |
| `defaultLabelFormat` | Label format | Select | Yes | `PDF` | `PDF`, `PNG`, `ZPL`, or `EPL2` | `MerchantSettings.defaultLabelFormat` | `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:272-283`; `src/app/utils/onboarding-validation.ts:73-75` |
| `defaultItemWeightOz` | Item weight (oz) | Number | Yes | `16` oz | Finite and greater than zero | `MerchantSettings.defaultItemWeightOz` | `src/app/actions/onboarding.ts:42`; `src/app/utils/onboarding-validation.ts:76-77` |
| `fallbackRate` | Fallback rate | Number | Yes | `10` | Finite, zero or more | `MerchantSettings.fallbackRate` | `src/app/actions/onboarding.ts:43`; `src/app/utils/onboarding-validation.ts:82-87` |
| `handlingFeeType` | Handling fee type | Select | Yes | `NONE` | `NONE`, `FLAT`, or `PERCENTAGE` | `MerchantSettings.handlingFeeType` | `src/app/actions/onboarding.ts:44`; `src/app/utils/onboarding-validation.ts:79-80` |
| `handlingFeeValue` | Handling fee | Number | Yes | `0` | Finite, zero or more | `MerchantSettings.handlingFeeValue` | `src/app/actions/onboarding.ts:45`; `src/app/utils/onboarding-validation.ts:82-87` |
| `freeShippingThreshold` | Free shipping threshold (optional) | Number/null | No | `null` | If present, finite and zero or more | `MerchantSettings.freeShippingThreshold` | `src/app/actions/onboarding.ts:46`; `src/app/utils/onboarding-validation.ts:82-87` |
| `packagePresets` | Not shown in wizard | Preset array | No wizard input; automatically saved | Four defaults: small, medium, large box, flat-rate envelope | NOT FOUND | JSON `merchant_settings.package_presets` | `src/app/types/app-data.model.ts:76-113`; `src/app/repositories/onboarding-repo.ts:37-44` |

## 5. EasyPost connection

- **Method:** Merchant supplies their own EasyPost API key; code does not create an EasyPost account or use EasyPost OAuth/referral flow. Evidence: `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:203-210`.
- **Validation & errors:** Checks key prefix/length/whitespace, then sends `GET https://api.easypost.com/v2/addresses?page_size=1` with Basic auth and an 8-second timeout. 401/403 or bad format map to invalid credentials; timeout and service failures have distinct codes/copy. User-visible copy includes “Check the key and selected mode.” and “Verification timed out. Try again.” Evidence: `src/app/utils/onboarding-connection.ts:8-24`, `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:24-30`.
- **Help link:** NOT FOUND. No API key URL is linked in the onboarding wizard; the text says “API key from your EasyPost dashboard.” Evidence: `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:203-204`.
- **Default mode:** Test (`TEST`), set by install defaults and onboarding defaults. Evidence: `src/app/utils/webhook-worker.ts:148-155`, `src/app/actions/onboarding.ts:37-39`.

## 6. Plans at onboarding

| Plan | Price | Labels/month | Default? | Evidence |
|---|---:|---:|---|---|
| Basic (FREE) | $0 | 5 | Yes | `src/app/types/subscription.model.ts:21-28`; `src/app/repositories/subscription-repo.ts:33-47` |
| Starter | $5/month | 50 | No | `src/app/types/subscription.model.ts:38-46` |
| Growth | $10/month | 100 | No | `src/app/types/subscription.model.ts:57-65` |
| Unlimited | $20/month | Unlimited | No | `src/app/types/subscription.model.ts:75-83` |

Plan selection is not part of the wizard; it appears in Plans & Billing. Billing is synchronized and managed through Wix App Market billing. Evidence: `src/app/dashboard/parts/ShippingRatesPageContent.tsx:114-119`, `src/app/actions/subscription.action.ts:13-25`, `src/app/dashboard/parts/tabs/BillingTab.tsx:161-165`.

## 7. Copy, links, and states

- Welcome copy: “Welcome to EasyPost for Wix”; “Connect your account to offer carrier rates at checkout, print labels, fulfill orders and track shipments.”; “Have your EasyPost API key and ship-from address ready.” Buttons include “Get started” and “Set up later.” Evidence: `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:160-180,379-381`.
- Setup copy: “Finish setting up EasyPost shipping”; “Start setup”; “Resume setup”; “Shipping setup complete”; “Your connection, origin and preferences have been saved.” Evidence: `src/app/dashboard/parts/onboarding/OnboardingGate.tsx:43-75`.
- Help center/docs/support links: NOT FOUND in onboarding UI. Other support references are plan feature descriptions, not support links. Evidence: `src/app/types/subscription.model.ts:29-35`.
- States: Loading (“Loading shipping setup…”); access/auth errors (“Only the store owner can configure shipping.”, “Reopen EasyPost in Wix to refresh your session.”); generic load failure (“Shipping setup could not load.”) with “Retry”; completion state; deferred/resume state; draft save messages (“Saving…”, “All changes saved”, “Save failed”) and retry. Evidence: `src/app/dashboard/parts/onboarding/OnboardingGate.tsx:15-30,43-55`, `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:66-85,95-97`.

## 8. Order of steps

Steps: `welcome` → `connection` → `origin` → `preferences` → `review`. Component: `OnboardingWizard`; gate: `OnboardingGate`. Evidence: `src/app/dashboard/parts/onboarding/OnboardingWizard.tsx:10-11`, `src/app/dashboard/parts/onboarding/OnboardingGate.tsx:54-55`.

Settings tabs also available: Orders & Fulfillment, Shipments & Labels, SCAN Forms / Manifests, Live Tracking, Plans & Billing, Carrier & API Settings. Evidence: `src/app/dashboard/parts/ShippingRatesPageContent.tsx:110-129`.
