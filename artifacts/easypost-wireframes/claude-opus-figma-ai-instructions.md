# Claude Opus + Figma AI instructions

Continue the existing EasyPost for Wix design. I already have 5–7 screens. Inspect those first and match their visual language, components, spacing, and navigation. Create wireframes only for screens that are missing. Don’t duplicate or redesign the screens I already have.

The app is a Wix dashboard app for shipping and fulfillment. Check the existing designs against these six areas and add only missing ones:

1. **Orders & Fulfillment** — order table with destination, shipping option, total, fulfillment status, and Create Shipment action.
2. **Shipments & Labels** — prepared shipments table with shipment ID, Wix order, carrier/service, recipient, cost, status, and label actions.
3. **SCAN Forms / Manifests** — unmanifested shipment count, Create SCAN Form action, and past manifest history or empty state.
4. **Live Tracking** — tracking search, shipment/order/recipient/carrier/status table, and tracker actions.
5. **Plans & Billing** — current plan and usage, available plans, and billing FAQ.
6. **Carrier & API Settings** — test/production mode, API key field, label format, carrier toggles, dispatch address, pricing rules, and save action.

Also add the **Fulfill Order** dialog if it is missing. Include recipient/address fields, package preset and dimensions, weight, a Calculate Rates action, rate options with carrier, service, delivery estimate, and price, and a separate Buy Label action. Keep label purchase visually distinct from rate calculation.

Use realistic placeholder data, but don’t expose credentials. Make Test Mode prominent. Create a consistent desktop layout that fits inside the Wix dashboard app area. Link the screens and dialog into a simple prototype flow: Orders → Fulfill Order → rate results → Shipments & Labels. Keep this as a visual prototype; don’t invent shipping behavior or additional payment steps.

Before creating anything, list which of the six screens and dialog are already present in my file and which are missing. Then create only the missing frames and link them to the existing navigation.
