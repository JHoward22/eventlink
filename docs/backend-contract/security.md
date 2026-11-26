# Security and RLS expectations

## Default posture

All base tables have RLS enabled and deny by default. Browser clients do not receive service-role credentials. Tenant membership and explicit capabilities must both pass for internal access. Public access is limited to public-safe views and narrowly scoped server functions.

## Capability rules

- `ticketing.manage`: event publication, products, policies, promo codes, staff assignments.
- `ticketing.orders`: order lookup, pass resend, comp and walk-up issuance, allowed refund workflow.
- `ticketing.crm`: fan profile, tag, note, consent-safe segmentation, direct messaging.
- `ticketing.campaigns`: campaign and automation authoring/dispatch.
- `ticketing.reports`: aggregated reporting and redacted audit access.
- `ticketing.scan`: assigned-event manifest and scan RPCs only.

An assigned scanner cannot list all events, export fans, alter ticket status directly, or read payment data. Fan access is token-scoped to the specific order/pass bundle and must not rely on guessable IDs.

## Required controls

- Inventory reservation and finalization occur in serializable server-side functions with idempotency keys.
- QR payloads contain no attendee PII. They are signed, versioned, event-bound tokens whose server record can be revoked.
- Offline manifests are encrypted at rest on device, expire automatically, and contain only the minimum display name/tier/admission state needed at the door.
- Every scan, reversal, comp, walk-up, refund, campaign dispatch, role change, and pass retrieval is audited.
- Consent is append-only evidence. Marketing opt-out never blocks transactional fulfillment messages.
- Provider secrets and webhook verification live in server functions or an external secrets manager.
- Logs redact phone numbers, email addresses, tokens, webhook payload secrets, and payment metadata.
