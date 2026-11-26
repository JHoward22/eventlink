# RPC, server-function, and webhook contracts

The TypeScript source of truth for current browser-facing payloads is `src/domain/contracts.ts`. Future server responses must be Zod-validated at the adapter boundary.

## Server functions

- `reserve_inventory(event_id, items, promo_code, idempotency_key) -> { hold_id, expires_at, pricing }`
- `finalize_order(hold_id, purchaser, consent, payment_reference, idempotency_key) -> { order, tickets[] }`
- `release_hold(hold_id, reason) -> { released }`
- `retrieve_passes(retrieval_token) -> { order_summary, tickets[] }`
- `validate_ticket(event_id, signed_token, device_id, client_event_id, occurred_at) -> { result, ticket_projection, manifest_version }`
- `reverse_check_in(scan_event_id, reason) -> { ticket_projection, reversal_event }`
- `reconcile_scans(event_id, device_id, manifest_version, scan_events[]) -> { accepted[], conflicts[], next_manifest_version }`
- `issue_comp_or_walkup(event_id, product_id, attendee, quantity, reason, idempotency_key) -> { order, tickets[] }`
- `dispatch_campaign(campaign_id, idempotency_key) -> { run_id, recipient_count }`
- `exchange_covert_session(exchange_token) -> { session, capabilities, event_assignments }`

Every mutation accepts an idempotency key or client event ID and returns a stable result for retries.

## Stripe

Accept only verified webhook events. Expected shapes include `checkout.session.completed`, `payment_intent.payment_failed`, `charge.refunded`, and dispute events. Store provider IDs and normalized state, not full provider payloads. Ticket issuance occurs only after a verified, idempotent transition.

## Resend

Normalize delivered, bounced, complained, and inbound/reply events into `ticketing_delivery_events` and `ticketing_messages`. Match by provider message ID. A complaint or unsubscribe updates channel consent via an append-only consent event.

## Twilio

Normalize sent, delivered, undelivered, failed, inbound SMS, and opt-out keywords. Verify Twilio signatures before processing. STOP-like replies immediately create an SMS opt-out; transactional behavior follows applicable law and provider policy.

## Realtime topics

- `inventory:event:{event_id}` aggregated availability only.
- `scans:event:{event_id}` assigned staff only, aggregate plus own-device results.
- `notifications:staff:{staff_id}`.
- `conversations:organization:{organization_id}` for authorized CRM operators.

Subscriptions are re-authorized after token refresh and cannot substitute for RLS.
