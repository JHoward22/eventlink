# Covert Tickets backend contract

Status: **design-only**. Nothing in this directory is connected to, or automatically applied against, Supabase.

Covert Tickets currently runs through `MockTicketingService` with deterministic seed data and IndexedDB persistence. UI components depend only on `TicketingService`; the future `SupabaseTicketingService` must implement the same behavior and pass the same contract tests before it is enabled.

## Integration sequence

1. Accept the standalone product in `VITE_DATA_MODE=mock`.
2. Create a separate Lovable project and disposable Supabase sandbox.
3. Implement the Supabase adapter against that sandbox.
4. Validate RLS, staff assignments, inventory concurrency, realtime, webhooks, and scanner reconciliation.
5. Compare this proposal with a read-only export of the Covert OS schema.
6. Test additive changes against a clone or staging database.
7. Connect the shared production project only after explicit approval and rollback review.

## Ownership boundary

Covert OS remains system-of-record for organization identity, staff identity, artist/brand entities, and canonical event concepts. Covert Tickets owns ticketing publication, sellable products, inventory, orders, admissions, consent evidence, ticketing communication, scans, and ticketing audit history. Shared identifiers are foreign references; ticketing must not mutate Covert OS-owned records.

See [schema.md](./schema.md), [security.md](./security.md), and [server-contracts.md](./server-contracts.md).
