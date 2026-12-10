# Covert Tickets authenticated demo mode

`src/covert/demo/demoMode.ts` contains the temporary `GLOBAL_DEMO_ENABLED` switch.

## While the switch is on

- The normal deployment URL requires a Supabase Auth sign-in and then opens the operations dashboard.
- Supabase is used only for Auth session, sign-in, refresh and sign-out requests.
- All ticketing data and actions use `MockTicketingService` and the visitor's IndexedDB.
- Do not create the viewer through Covert OS or Covert Tickets Team & Access. Create a confirmed user directly in Supabase Authentication with a temporary password.
- The shared `handle_new_user` trigger creates that login's `profiles` and `profile_contacts` rows. It does not receive a real organization or ticketing membership from the demo app.

## Turn the demo off

1. Set `GLOBAL_DEMO_ENABLED = false` in `src/covert/demo/demoMode.ts`.
2. Test and push the normal commit to `main`; do not rewrite published history.
3. Delete the temporary user from Supabase Authentication. Its profile/contact rows cascade away.
4. On a viewer's next visit, production mode ignores and best-effort clears the fake IndexedDB snapshot.

Never add demo events, orders, tickets, scans or finance records to the shared Supabase project.
