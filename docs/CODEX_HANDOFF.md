# EventLink: handoff to Codex (Phase 8 and launch)

EventLink is a multi-organization ticketing SaaS (this repo, `JHoward22/eventlink`). The owner gave an
8-phase brief. **Phases 1–7 are built and tested; Phase 8 is left, then launch.** Read this file and
`AGENTS.md` before doing anything.

---

## 1. Rules that always apply

These come from the owner's brief and the repo. They are not optional.

- **Plan first.** Start each phase by writing a plan (in plain words for the owner) and wait for the
  owner's approval before changing code.
- **Ask instead of guessing.** If anything here conflicts with the code, or a decision is missing, ask
  the owner. This handles real money.
- **Branches.** One branch per phase, small commits. **Never commit to or push `main`.** Never force-push
  or rewrite published history.
- **Migrations.** Never edit the baseline `supabase/migrations/20261210000000_eventlink_baseline.sql`.
  Every schema change is a new timestamped migration. (Unpublished migrations from the current phase may
  be edited before they're pushed.)
- **Fees must match.** The service fee in SQL `ticketing_service_fee()` and in `src/covert/fees.ts`
  (`serviceFeeFor`) must always give the same answer; test both.
- **Keep the services in step.** Any change to one of these goes into all of them:
  - `src/covert/services/TicketingService.ts` (the interface)
  - `SupabaseTicketingService.ts`
  - `MockTicketingService.ts` (the demo)
  - `supabaseSchemas.ts`
  - `src/covert/demo/demoSeed.ts`
- **EventLink stands alone.** It never connects to Covert OS, the shared Covert Supabase project, or
  Lovable. Don't change `ticket-platform/`, `intel-nexus/` or the shared database.
- **Secrets** live in Supabase secrets/Vault and Vercel env vars, never in the repo. Only `VITE_*`
  values reach the browser.
- **New database functions** must `revoke all … from public, anon, authenticated`, then `grant execute`
  to exactly who calls them (usually `authenticated, service_role`, or `service_role` only).
- **Every phase ends with:**
  - `bun run lint` (no new problems)
  - `bun run test`
  - `bun run build`
  - a clean local `npx supabase db reset`, then `bun run test:db`
  - a report to the owner: what changed, how to test, settings to change by hand, open questions

## 2. Where things stand

**Branches are stacked; each one builds on the previous.** Nothing is pushed or deployed.

| Branch | What it adds | Migration |
|---|---|---|
| `phase-1-privacy-audit` | Tenant isolation fixes; team invites by email with explicit accept | `20261210100000_tenant_isolation.sql` |
| `phase-2-direct-charges` | Stripe Connect direct charges, application fee, disputes, refunds | `20261210200000_direct_charges.sql` |
| `phase-3-fee-settings` | Platform fee defaults (10% + $0.99, 60% share), admin console | `20261210300000_fee_defaults.sql` |
| `phase-4-texting-cap` | Monthly text allowance, paused when it runs out, STOP/START | `20261210400000_sms_cap.sql` |
| (same branch) | Promoters buy extra texts by card | `20261210500000_sms_credits.sql` |
| `phase-5-door-scanner` | One scanner for EventLink, Eventbrite and Posh; scan log; evidence sheet | `20261210600000_external_tickets.sql` |
| `phase-6-fan-list` | One fan list across platforms, consent, segments, unsubscribe | `20261210700000_unified_fans.sql` |
| `phase-7-promoter-page` | `/<slug>` link-in-bio page, Settings › Public page | `20261210800000_promoter_page.sql` |

- **Start Phase 8 from `phase-7-promoter-page`:** `git checkout phase-7-promoter-page && git checkout -b phase-8-trust`.
- **Test results at the end of Phase 7:**
  - SQL suites: 29 / 88 / 43 / 43 / 46 / 72 / 27, all passing.
  - Vitest: 306 passing.
  - The build succeeds; lint finds no new problems.

### Decisions the owner already made (don't re-ask)

**Payments**
- Stripe Connect Express with `STRIPE_CONNECT_MODE=express_stripe_liability` (the default).
- The buyer pays the service fee. EventLink keeps 60% of what's left after the estimated Stripe fee.
- Saved cards come from Stripe Link.
- Stripe bills promoters for their own instant payouts, so pass-through is off.
- For disputes, EventLink drafts the evidence and the promoter submits it.
- The platform admin stays owner of every organization.

**Texting**
- Texts pause when the monthly allowance is used up. Only EventLink's shared Twilio is capped (a team's own Twilio is only counted).
- Marketing automations count toward the allowance.
- Extra texts are bought by card, minimum 500.
- A fan can be texted only after ticking "Text me" at checkout or replying START. STOP always wins.

**Marketing email**
- Imported Eventbrite/Posh guests may get marketing email.
- Every marketing email carries a one-click unsubscribe (per organization) and the platform's postal address.

**Fan list**
- The same person is matched by email first, then by phone. Two existing fans are never joined automatically; managers merge them by hand.
- Posh spend = the ticket type's price × tickets.
- A no-show counts 1 hour after the event ends.

**Promoter page and door**
- Events on other platforms are added by hand or picked from Eventbrite.
- The page shows name, logo, bio and up to 6 links.
- Posh check-in uses the guest-list CSV, plus a webhook inbox that only records what Posh sends.

### Important open item (owner's call)

`src/covert/demo/demoMode.ts` has `GLOBAL_DEMO_ENABLED = true`, inherited from Covert. While it's
true, **every visitor (fans too) gets a private-demo sign-in and browser-only demo data**. Real pages,
including the promoter pages, only work once it's `false`. Don't change it without the owner's OK; it's
the launch switch.

---

## 3. Phase 8: Trust and compliance

The owner's brief, word for word:

> 1. The statement descriptor shows the promoter's name.
> 2. Promoters accept the promoter agreement and terms at sign-up (store version + timestamp). Checkout
>    shows the buyer terms and the event's refund policy. Use placeholder text for the legal documents;
>    I'll supply the final versions.
> 3. A simple platform-admin view of disputes per organization, so I can spot problem promoters.

### What already exists (verified in the code)

**Stripe (`supabase/functions/_shared/stripeParams.ts`)**
- `connectAccountParams` already sets `business_profile.name` from the organization name.
- `checkoutSessionParams` builds the Checkout Session, a direct charge on the connected account.
- Tests are in `src/covert/stripeParams.test.ts`.

**Disputes**
- Table `ticketing_disputes`, in `20261210200000_direct_charges.sql` (around line 175). Columns:
  - `organization_id`, `order_id`, `amount_minor`, `currency`, `reason`
  - `status` (from Stripe, e.g. `needs_response`)
  - `evidence_*`
  - `outcome` (`won` or `lost`)
  - `created_at`
- Promoters see their own disputes through `ticketing_list_disputes`.

**Platform admin**
- `src/covert/components/PlatformAdminView.tsx` already lists organizations with fee and text settings.
- `ticketing_is_platform_admin()` is the SQL check.

**Refund policy and checkout**
- Every event has a refund policy: `Event.ticketingPolicy.refund` (type `EventPolicy` in `src/covert/types.ts`). The database snapshots it on each order as `policy_snapshot`.
- **Checkout does not show it today.** The checkout UI is in `src/covert/components/CustomerViews.tsx`.

**Sign-up (finding)**
- **There is no self-serve promoter sign-up screen in the app.** Organizations can only be created with the SQL function `create_organization(p_name, p_slug, p_logo_url)`; nothing in the client calls it.
- New staff join through team invites (Phase 1).
- So "accept at sign-up" needs a decision (see the questions below).

### Recommended plan (confirm with the owner first)

**1. Statement descriptor**
- With direct charges the card statement shows the **connected account's** descriptor.
- Set it when creating the Express account: `settings.payments.statement_descriptor`, built from the organization name.
- Sanitize it to Stripe's rules: 5–22 characters, Latin letters, numbers and spaces, at least one letter, none of `< > \ ' " *`, upper-cased. Write a pure helper `statementDescriptorFor(name)` with Vitest tests.
- Optionally also pass `payment_intent_data.statement_descriptor_suffix` at checkout.
- Existing connected accounts need an account update. Add a `ticketing-finance` action that the owner can run once, or run it on the next onboarding refresh.
- Verify the exact fields against Stripe's docs for API version `2025-02-24.acacia` (the version pinned in `_shared/stripe.ts`) before coding.

**2. Agreements**
- **New migration `20261210900000_trust.sql`** with a table `ticketing_legal_acceptances`:
  - columns: `id`, `user_id`, `organization_id` (null for buyers), `document` (`promoter_agreement` | `platform_terms` | `buyer_terms`), `version`, `accepted_at`, `evidence jsonb`
  - append-only, with RLS on
- **Function `ticketing_accept_legal(p_documents jsonb, p_org)`** records each document and version for the signed-in user.
- **Promoters:**
  - `create_organization` (or the new sign-up flow) must refuse unless the current versions are accepted.
  - Existing owners see a blocking "accept the updated agreement" prompt in the staff app when the stored version is older than the current one. The pattern to copy is `InvitationPrompt.tsx`.
- **Placeholder documents** go in `src/covert/legal/` with exported version constants, e.g. `PROMOTER_AGREEMENT_VERSION = "2026-12-placeholder"`.
- **Public pages** at `/legal/promoter-agreement`, `/legal/terms` and `/legal/buyer-terms`:
  - Add `legal` to the reserved slugs in **both** `src/covert/fanRoutes.ts` and SQL `organization_slug_reserved()`. It's already reserved; keep them in step.
  - Handle the route the way `/unsubscribe` is handled in `src/covert/ClientApp.tsx`.
- **Checkout:**
  - Show the event's refund policy, plus a buyer-terms link ("By buying you agree to the Buyer Terms").
  - Record the buyer-terms version on the order: add it to the checkout payload, store it inside `policy_snapshot` (or a new `buyer_terms_version` column), and pass it through `ticketing-checkout` and the free-order path.
  - Add a SQL test that an order records it.

**3. Platform disputes view**
- SQL `ticketing_platform_disputes(p_from, p_to)`, platform admin only. It returns one row per organization with:
  - paid orders in the range
  - disputes (total / open / won / lost)
  - disputed amount
  - dispute rate = disputes ÷ paid orders
  - last dispute date
- In `PlatformAdminView`, add a "Disputes by promoter" section sorted by rate, flagging any organization above a threshold (ask the owner; Stripe's warning level is about 0.75%).

**Tests to add**
- SQL `supabase/tests/trust_check.sql` (add it to the `test:db` script in `package.json`): acceptance is required, versions are stored, only the platform admin sees the disputes view, and organization rows can't leak.
- Vitest for the descriptor helper, the checkout policy display, the acceptance prompt and the admin dispute table.

### Questions to ask the owner before building Phase 8
1. **Sign-up:** should Phase 8 add a self-serve "Create your organization" flow (name, page address, accept the agreement)? Or do organizations stay platform-created, with owners accepting the agreement on first sign-in?
2. Must existing organization owners accept the agreement before they can keep selling?
3. Above what dispute rate should the admin view flag a promoter? (Suggest 0.75%.)
4. Should the descriptor be the promoter's name alone, or "EVENTLINK* PROMOTER"?

---

## 4. How to work in this repo (Windows machine)

- **Node:** use Node 22+. System Node may be 21; a Node 22 binary is in the npx cache. Run Vitest and ESLint from PowerShell after `Set-Location C:\Users\...` (uppercase `C:`); from Git Bash the lowercase `c:` path makes Vitest load twice and fail.
- **Line endings:** the working tree is CRLF and commits are LF. Many files didn't match the prettier config before Phase 1, so compare lint against the base branch. Only new problems matter.
  - When a touched file was already unformatted at HEAD, first commit a formatting-only change of the HEAD version.
  - Then reapply your edits, run prettier, and commit.
- **Local database:**
  - Start it with `npx supabase start` (Docker Desktop must be running).
  - Apply new migrations with `npx supabase migration up`.
  - Rebuild from scratch with `npx supabase db reset`.
  - Run one suite with `docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/<suite>.sql`.
- **SQL test harness** (see any `supabase/tests/*_check.sql`):
  - Each suite runs in one transaction and rolls back.
  - Helpers: `pg_temp.as_user(uuid)`, `pg_temp.expect_true(name, sql)`, `pg_temp.expect_error(name, sql, pattern)`.
  - A volatile call and a read in the same statement see the old snapshot, so split them into two checks.
- **Allow-lists:** `supabase/tests/tenant_isolation_check.sql` pins the exact functions `anon` and `authenticated` may call. After adding a function, regenerate both lists from the database:

  ```sql
  select string_agg(quote_literal(p.proname||'('||pg_get_function_identity_arguments(p.oid)||')'), ',' order by 1)
  from pg_proc p where p.pronamespace='public'::regnamespace and has_function_privilege('<role>', p.oid, 'EXECUTE')
  ```

  Diff the result and confirm only the functions you meant were added.
- **Edge functions locally:** run `supabase functions serve --env-file <file>`; the stack's own runtime doesn't see newly added functions until you do.
  - Local keys: `docker exec supabase_edge_runtime_eventlink printenv SUPABASE_ANON_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`).
  - Always delete any test data you create.
- **plpgsql pitfalls hit before:**
  - Variables named like columns (`name`, `title`, `platform`) are ambiguous; prefix them `v_`.
  - Don't name a CTE `over`.
  - Generating SQL with JS `String.replace` mangles `$$`; use split/join.
- **Flaky test:** `OrdersDesk.test.tsx` can time out when the whole suite runs on a loaded machine. Rerun it alone before treating it as a failure.

## 5. Launch checklist (after Phase 8, each step needs the owner's OK)

**1. Push the branches and open PRs** to `main` in order, phase 1 → 8. Ask the owner how they want them merged (one at a time, or the stack). Supabase project ref: `zkqxkympslvbsbsjjsoa`.

**2. Database:** `npx supabase db push`, which applies the `20261210100000` → `20261210900000` migrations in order. A first try can drop the connection; retry.

**3. Edge functions:** deploy all of them with `npx supabase functions deploy --project-ref zkqxkympslvbsbsjjsoa --use-api --yes`.
- New in these phases: `ticketing-sms-inbound`, `ticketing-eventbrite`, `ticketing-posh-capture`, `ticketing-unsubscribe`.
- `supabase/config.toml` sets `verify_jwt = false` for the webhooks and public endpoints; check it was kept.

**4. Secrets and settings** (the owner does these by hand):

*Supabase Auth*
- Confirm email on; anonymous sign-ins off; redirect URLs set.
- SMTP through Resend.

*Supabase secrets*
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (platform endpoint) and `STRIPE_CONNECT_WEBHOOK_SECRET` (Connect endpoint). The platform endpoint needs `checkout.session.completed` for text purchases.
- `TICKETING_PUBLIC_APP_URL` (the app's https origin). Unsubscribe links and Stripe returns depend on it; without it, marketing emails are refused.
- Ticket QR signing: `TICKETING_CREDENTIAL_KEY_ID` and `TICKETING_CREDENTIAL_PRIVATE_JWK`.
- The platform's own email: `TICKETING_EMAIL_API_KEY`, `TICKETING_EMAIL_FROM`.
- The platform's own texts: `TICKETING_SMS_ACCOUNT_SID`, `TICKETING_SMS_API_KEY`, `TICKETING_SMS_FROM`.
- `TICKETING_RATE_LIMIT_SALT` (any long random string) and `TICKETING_OUTBOX_DISPATCH_TOKEN` (or the Vault dispatch token the cron job uses).
- Twilio: credentials, the inbound webhook pointed at `ticketing-sms-inbound`, Advanced Opt-Out, and A2P 10DLC registration.
- Eventbrite: `EVENTBRITE_CLIENT_ID`, `EVENTBRITE_CLIENT_SECRET`, `EVENTBRITE_STATE_SECRET` (any long random string). The redirect URI is `https://zkqxkympslvbsbsjjsoa.supabase.co/functions/v1/ticketing-eventbrite`.

*In the app*
- Platform admin › Postal address for marketing emails (US law requires one).
- The final legal texts (Phase 8 placeholders) from the owner.

*Posh*
- Each promoter pastes their capture address into Posh webhooks.
- The owner sends one test order, so the payload can be checked for ticket codes.

**5. The launch switch:** set `GLOBAL_DEMO_ENABLED = false` in `src/covert/demo/demoMode.ts`. Deploy to Vercel. Then run a signed-out browser check:
- `/<slug>` shows the promoter's page and their events, and never another promoter's
- `/events/<link>` opens
- `/unsubscribe?t=…` shows its confirm page
- a test-mode purchase goes through

**6. Stripe test-mode run:** a paid checkout, a refund, a dispute (with Stripe's test cards) and a text purchase, each checked end to end.

## 6. Known gaps and notes

- **Eventbrite:** two behaviours are unverified because no Eventbrite app exists yet — that OAuth passes `state` back, and what attendee QR codes contain. Verify both once the owner registers the app. Very large imports (roughly 4,500+ attendees) may need "Import" pressed twice.
- **Posh:** the capture inbox stores its address token in plain form, readable only by the server, so managers can see their address again.
- **Unused props:** `PromoterViews` still takes the old CRM props (`onAddCustomer`, `onBulkCustomers`, …), now unused by the new fan screens. Remove them only if lint asks.
- **Type checking:** `tsc --noEmit` has many errors that predate these phases and isn't part of the lint/test/build gate. Don't add new ones in files you touch.
