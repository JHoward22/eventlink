# Proposed data model

Every tenant-owned table includes `organization_id`, timestamps, and a stable UUID. Mutable business records use `version` for optimistic concurrency. Money is stored as integer minor units plus ISO currency.

## Identity and access

- `ticketing_staff_profiles`: reference to the future shared auth user; display data only.
- `ticketing_staff_capabilities`: capability grants such as `ticketing.manage`, `ticketing.orders`, `ticketing.crm`, `ticketing.campaigns`, `ticketing.reports`, and `ticketing.scan`.
- `ticketing_event_assignments`: limits scanners and event staff to assigned events and time windows.
- `ticketing_sso_exchanges`: short-lived, single-use exchange records for future Covert OS SSO.

## Commerce

- `ticketing_events`: ticketing projection of a Covert event, publication status, public slug, policies, image metadata, and sales windows.
- `ticketing_products`: GA, ringside, VIP, RSVP, full-table, table-deposit, comp, and walk-up products.
- `ticketing_inventory`: capacity, sold, held, and reserved counts per product.
- `ticketing_inventory_holds`: expiring checkout holds with idempotency key and release reason.
- `ticketing_promo_codes`: scope, discount rule, redemption limits, and validity window.
- `ticketing_orders`: purchaser, totals, channel, lifecycle status, provider reference, and idempotency key.
- `ticketing_order_items`: immutable product/price snapshot and quantity.
- `ticketing_payments`: Stripe-facing state; no raw card data.
- `ticketing_tickets`: one admission credential per admission, including status and token version.
- `ticketing_table_parties`: table capacity and arrival count; each scan event records incremental arrivals.
- `ticketing_vip_inquiries`: lead details, requested guest count, notes, and disposition.

## Fans and communications

- `ticketing_fans`: tenant-scoped identity and lifecycle stage.
- `ticketing_fan_identifiers`: normalized, verified email/phone identifiers.
- `ticketing_consents`: append-only purpose, channel, state, source, policy version, timestamp, and evidence.
- `ticketing_tags`, `ticketing_fan_tags`, `ticketing_notes`, and `ticketing_segments`.
- `ticketing_campaigns`, `ticketing_campaign_recipients`, and `ticketing_delivery_events`.
- `ticketing_automation_rules` and append-only `ticketing_automation_runs`.
- `ticketing_conversations` and `ticketing_messages` for outbound and inbound email/SMS.

## Door operations

- `ticketing_scanner_devices`: per-device public key, assignment, manifest version, and revocation state.
- `ticketing_manifests`: event-scoped, expiring, minimal attendee projection for offline use.
- `ticketing_scan_events`: append-only check-in, reversal, and conflict events with client timestamp and server receipt timestamp.
- `ticketing_reconciliation_batches`: uploaded offline queue and deterministic result per client event ID.

## Operations

- `ticketing_notifications`: internal operational alerts.
- `ticketing_audit_events`: append-only actor, capability, action, subject, request ID, and redacted metadata.
- `ticketing_webhook_receipts`: provider event ID, signature result, processing state, and retry metadata.

## Public-safe projections

- `public_ticketing_events`: only published events inside their visibility window.
- `public_ticketing_products`: public price, availability state, sales window, and purchase constraints; never fan or order data.
- Pass retrieval is never a broad view. It uses a short-lived, rate-limited server function with a hashed retrieval token.

Realtime subscriptions are limited to event inventory summaries, assigned-event scan aggregates, staff notifications, and conversation updates. Raw payment events, consent evidence, broad fan lists, and audit payloads are not realtime topics.
