---
name: easypost-review
description: Review Wix shipping rates, merchant isolation, EasyPost label purchases, tracking, fulfillment and subscription changes in this repository. Use for integration reviews and pre-release checks involving those flows.
---

Read the root AGENTS.md. Default to read-only review. Scope the review to the requested change and compare existing edits with their callers. Do not send external requests or access merchant data.

1. Trace the entry point to the final write or response. Record the source of merchant identity, the verification step and the repository filter. Check that two merchants cannot share results through an identifier, cache entry or download URL. Distinguish decoding from signature verification.
2. Follow only relevant paths under src/app.
   - Rates — inspect api/shipping-rates/v1/getRates, utils/box-packer, rate-matcher and rate-cache. Compare units, currency, destination, parcel inputs, merchant settings and cache keys. Check missing credentials and provider timeouts.
   - Labels — trace actions/easypost-labels through quota-engine, EasyPost purchase, shipment persistence, usage accounting and Wix fulfillment. Consider simultaneous requests for the last available label and a retry after purchase succeeds but persistence fails.
   - Webhooks and billing — follow api/webhooks through wix-webhook-verifier and the receiving action. Check invalid signatures, duplicate delivery, out-of-order events and billing cycle boundaries before state changes.
   - Tracking and manifests — check ownership across shipment lookups, tracking codes, scan forms and download handlers. Check retry behavior and stale updates.
3. Compare tests/unit coverage with each relevant failure path. Propose isolated synthetic cases for gaps. Avoid database cleanup, real purchases and external delivery.
4. Report findings in severity order with file and line, observable consequence, evidence and smallest corrective change. Separate confirmed defects from open questions. If none are found, state coverage limits.
