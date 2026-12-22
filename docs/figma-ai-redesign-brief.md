# EasyPost for Wix — Figma AI redesign brief

Use this document as the screen and state inventory for reimagining the EasyPost for Wix merchant app. Treat the app as a responsive embedded Wix dashboard. Keep the underlying tasks and content below recognizable, but redesign the information hierarchy, visual system, spacing, and interaction clarity.

## Capture status and source of truth

- Playwright MCP was used to open `http://localhost:3000`. It displayed the default “Create Next App” page with an empty main region, not the EasyPost app. No usable EasyPost runtime screenshots were available in this session.
- The inventory below is derived from the current React source under `src/app/dashboard`. It is a design brief, not a claim that every state was exercised in a live browser.
- Use realistic synthetic merchant data in mockups. Never show real API keys or customer personal data. Render API credentials as masked values.
- Main app route: `/` (the dashboard is embedded in Wix; `?instance=...` selects onboarding, and `?tab=...` selects a dashboard tab).

## Design direction

Create a polished, practical shipping operations workspace for store owners. Prioritize scanning order status, making the next action obvious, and keeping dense shipping information legible. Use a calm light surface, clear type hierarchy, consistent spacing, restrained accent color, semantic status colors, accessible contrast, and responsive tables/cards. Preserve Wix embedded-app conventions and the existing EasyPost/Wix terminology. Make destructive actions distinct and provide clear loading, empty, success, and error states.

## App shell and reusable patterns

### Dashboard shell

- Wix breadcrumb: Apps → EasyPost Integration.
- Page title: “EasyPost Shipping & Fulfillment”. Supporting line: multi-carrier rates, postage labels, SCAN forms, and tracking.
- Top-right persistent actions: Cancel and Save; Save shows a compact loading indicator while saving.
- Six primary tabs: Orders & Fulfillment; Shipments & Labels; SCAN Forms / Manifests; Live Tracking; Plans & Billing; Carrier & API Settings.
- Tab body uses cards with a title, short description, divider, and content. Maintain a consistent content width and spacing.
- Include saving success/error toast states and the initial centered loading state.

### Shared components

- Page header, breadcrumbs, primary tab bar, card header/content/divider.
- Data table with compact status badges and row-level actions; on narrow layouts allow horizontal scroll or transform rows into cards.
- Empty state with helpful next step; loading state with centered spinner or skeleton rows.
- Status badges: unfulfilled/warning, fulfilled/success, label purchased/success, pending/warning, manifested/premium, cancelled/danger, neutral fallback.
- Toasts for save, label purchase, delete, fulfillment sync, and errors.
- Confirmation modal for deleting a shipment draft.
- Form fields with visible labels, helper text, validation, disabled, and saving states.

## Screen inventory

### 1. Orders & Fulfillment tab

Card title: “Store Orders & EasyPost Lodgement”. Subtitle explains selecting store orders, packing parcels, comparing live carrier rates, and printing postage labels.

Populated table columns: Order #, Date, Customer, Destination, Shipping Option, Total, Status, Action. Use synthetic order rows with a mix of unfulfilled, fulfilled, and labeled states. Row actions vary by state:

- No label: primary “Create Shipment”.
- Labeled: “Print Label”, “View Details”, and where appropriate “Sync Wix”. Show syncing state on that action.
- Loading: centered spinner in table card.
- Empty: “No store orders found” with explanation that Wix Store orders appear here for fulfillment.

### 2. Shipments & Labels tab

Card title: “EasyPost Shipments & Postage Labels”. Subtitle describes managing prepared shipments, carrier rates, and printing labels.

Populated table columns: Tracking / Shipment ID, Wix Order, Carrier & Service, Recipient, Cost, Status, Actions. Include varied shipment statuses and available actions such as print label, view details, buy label, and remove draft. Include per-row pending state while buying/deleting.

- Loading: centered spinner.
- Empty: “No shipments created yet” with direction to fulfill orders from the Orders tab.
- Delete confirmation dialog: “Delete Shipment Draft”; explain the draft being removed; primary destructive “Delete Shipment” (show “Deleting…” while busy), secondary “Cancel”.
- Quota modal state when label purchase exceeds monthly limit (see Modal 5).
- Toast variants for successful purchase, missing rate/label URL, and failures.

### 3. SCAN Forms / Manifests tab

Two vertically stacked cards:

1. “Today’s Dispatch Queue (Awaiting SCAN Form)”. Explain consolidating purchased labels into one barcode document for driver pickup. Show eligible shipments and a clear create/generate SCAN form action; include empty and generating states.
2. “End-of-Day SCAN Form History”. Explain downloading printable barcode driver manifest sheets. Populated table columns: Date, SCAN Form ID, Shipments, Status, Actions (download/view). Empty state: “No SCAN forms generated yet” with explanation that generated carrier handoff documents appear here.

### 4. Live Tracking tab

Card title: “Live Tracking & Delivery Status”. Subtitle: real-time carrier tracking powered by EasyPost SmartTracker. Provide the existing search/filter input and a clear empty result state. Populated table columns: Tracking Code, Wix Order, Recipient, Carrier, Status, Actions. Include realistic shipment progress states and a details/action affordance. Include loading, no tracked shipments, and filtered-no-results states.

### 5. Plans & Billing tab

Three sections/cards:

1. “Current Subscription & Label Quota”: current plan, monthly allowance, usage/progress, billing period/reset date, refresh action. Include normal usage and exhausted quota states.
2. “Available Subscription Plans”: four plan cards/tiers with monthly pricing, label quota, feature list, current-plan treatment, and upgrade/select action. State that billing is monthly via Wix App Market.
3. “Billing & Quota Frequently Asked Questions”: readable expandable or grouped FAQ content about billing, quota consumption, and resets.

Include loading, error, current plan, upgrade-in-progress, and upgrade confirmation/toast states. Keep pricing and plan facts as editable content from the app, not invented in the design.

### 6. Carrier & API Settings tab

Use clear sections with save/cancel behavior:

1. “EasyPost API Credentials”: environment selector (Test/Production), masked EasyPost API key, verify connection action, default label format (PDF/PNG/ZPL/EPL2), and connection verification feedback. Explain test vs production plainly.
2. “Enabled Shipping Carriers”: selectable carrier choices (USPS, FedEx, UPS, DHL) with helper text that disabled carriers are excluded from checkout rates.
3. “Dispatch Warehouse Location”: contact/sender name, company, street address, apartment/suite, city, state/province, postal code, country code, phone.
4. “Pricing Rules & Fallback”: handling fee type and amount, free-shipping threshold, fallback rate, default item weight. Include helper text for how fallback rate is used.

Design states: normal populated settings, missing credentials/setup-required, verification in progress, verified, validation errors, save in progress, saved toast, failed save toast. Avoid displaying a real credential in any concept.

### 7. Onboarding — Welcome

Standalone focused setup shell titled “EasyPost for Wix”. Show step progress “Step 1 of 5 · Welcome”, a progress indicator, and a central setup card. Explain that connecting enables checkout carrier rates, label printing, fulfillment, and tracking. Mention API key and ship-from address preparation. Actions: “Get started” and “Set up later”.

### 8. Onboarding — Connect EasyPost

Step 2 of 5. Environment selector (Test/Production), brief mode explanation, password-masked API key field, “Show key”/“Hide key”, “Verify connection” or “Verify saved key”, and verified feedback. Continue is disabled until connection is verified. Include verifying, timeout, invalid credentials, missing session, retry/error states. Header action: “Save and exit”; footer: Previous / Continue.

### 9. Onboarding — Shipping origin

Step 3 of 5. Intro text and responsive address form: Contact name, Company, Street address, Apartment or suite (optional), City, State or province, Postal code, Country code, Phone, Email (optional). Show inline field errors and focus/error styling. Footer: Previous / Continue; header: Save and exit.

### 10. Onboarding — Shipping preferences

Step 4 of 5. Carrier checkboxes (USPS, FedEx, UPS, DHL); default label format; item weight (oz); fallback rate; handling fee; optional free-shipping threshold; handling fee type. Explain fallback behavior. Include “Use defaults” secondary action. Include inline validation, save status, and navigation controls.

### 11. Onboarding — Review and finish

Step 5 of 5. Summary sections for connection/environment, shipping origin, and preferences. Each has an Edit action returning to its step. Show verified timestamp/status and clarify Test mode does not buy live postage. Actions: Previous / “Finish setup”. Include busy, save failure/retry, and completion states.

### 12. Onboarding completion

Success page: “Shipping setup complete”, confirmation that connection, origin, and preferences were saved, and a Test-mode reminder when applicable. Primary “Go to dashboard”. After entry, show the test-mode banner above the dashboard if relevant.

### 13. Deferred/resumable setup banner

When setup is deferred, display “Finish setting up EasyPost shipping” banner above the dashboard. Action changes between “Start setup” and “Resume setup”. Include busy and error/retry states. Also design the dashboard entry state with a Test mode banner and link/route to production settings.

## Modal and overlay inventory

### Modal 1 — Shipment preparation / purchase label

Title pattern: “Fulfill Order #[number] with EasyPost”. Large workflow modal with these sections:

1. Recipient address: name, phone, street, city, state/province, postal code, country; fields can be corrected before shipment creation.
2. Parcel: package preset, length, width, height (inches), weight (oz).
3. Live Carrier Rates & Label Selection: calculate rates, show matched checkout rate when available, carrier/service, estimated delivery, price/currency, selected state, and customer-paid amount context.

States: initial prompt to calculate rates; fetching rates; rate list with selected rate; missing/invalid credentials with “Go to Carrier & API Settings” and retry; general rate error with retry/settings; submit/purchase busy; cancel. If monthly quota is exceeded, show Modal 5.

### Modal 2 — Shipment details

Title pattern: “Shipment Details — Order #[number]”. Scrollable details modal with status/label context, recipient/delivery route, carrier/service, tracking code, postage and package specifications, and relevant order context. Primary “Print / View Label (PDF)” when a label exists; secondary “Close”. Include missing-label state and long-value wrapping.

### Modal 3 — Delete shipment draft

Confirmation dialog opened from a draft row. State clearly that the draft will be removed. Destructive primary “Delete Shipment” and secondary “Cancel”. Show “Deleting…” and prevent repeat submission while pending.

### Modal 4 — Label purchased success

Success state following purchase: “Postage Label Purchased Successfully!”. Show tracking confirmation and clear next step. Primary “Print / View Label”; secondary “Done”. Do not confuse this with the pre-purchase workflow.

### Modal 5 — Monthly label quota reached / upgrade

Title: “Monthly Label Limit Reached”. Explain current plan limit and reset. Status panel contains plan, “QUOTA EXHAUSTED” badge, labels used / monthly quota, reset date, and full progress bar. Follow with upgrade value message and two quick plan cards (Starter and Unlimited) with price, benefits, and upgrade buttons. Footer notes Wix App Market monthly billing and optional “Compare All 4 Plans” / billing navigation. Main close action: “Cancel / Wait for Reset”. Include version without billing navigation if opened outside Billing.

## Responsive and accessibility frames

- Create desktop dashboard frames at 1440 px and compact embedded frames around 1024 px; include mobile/narrow responsive adaptations for the onboarding forms and modal content.
- Keep tab navigation usable in narrow widths; avoid compressing dense tables until text is unreadable.
- Include keyboard focus, disabled controls, error messages associated with fields, modal close/cancel controls, and status text that does not rely on color alone.
- Show long names, addresses, IDs, and tracking codes wrapping or truncating with an accessible full-value affordance.

## Suggested Figma page organization

1. `00 — Foundations`: type, color, spacing, buttons, fields, badges, card and table patterns.
2. `01 — Dashboard`: shell plus all six tabs, with populated and empty/loading states.
3. `02 — Fulfillment flow`: shipment preparation modal stages, rate selection, errors, success, and shipment details.
4. `03 — Settings`: credentials, carriers, origin, pricing rules, verification and save states.
5. `04 — Onboarding`: all five wizard steps, deferred banner, completion, validation and error states.
6. `05 — Billing`: current usage, four plans, FAQs, and quota upgrade modal.
7. `06 — Responsive`: compact dashboard and narrow form/modal adaptations.

## Components to produce as reusable variants

- Dashboard page header and six-tab navigation.
- Card header, content, divider, empty/loading/error card states.
- Table header/row, responsive row, status badge variants, row action group.
- Primary/secondary/destructive buttons, busy/disabled variants.
- Text, number, password, select, checkbox, search, and validation field patterns.
- Toast variants and test-mode/deferred-setup banners.
- Modal shell with title/subtitle, content, footer actions, close behavior, and busy state.
- Progress indicator, usage bar, plan card, FAQ item, address summary, rate-selection row.

## Figma AI prompt

“Reimagine the EasyPost for Wix shipping and fulfillment dashboard using the attached screen inventory. Produce a cohesive, accessible responsive design system and high-fidelity desktop and compact embedded app screens. Preserve the listed user tasks, labels, navigation, component states, and modal flows. Use synthetic merchant/order data only and mask credentials. Design populated, empty, loading, validation, error, success, and quota-exhausted states. Make dense operational tables scannable, show the next action clearly, and keep the Wix embedded dashboard conventions.”
