# EventLink

EventLink is a self-serve, multi-organization event ticketing platform. It started as a copy of
Covert Tickets and is now fully standalone.

- **Hosting:** Vercel. `vite build` uses Nitro's `vercel` preset and writes `.vercel/output`.
  Node 22.12+ is required.
- **Backend:** EventLink's own Supabase project. This repo **owns its schema**: migrations live in
  `supabase/migrations/` and edge functions in `supabase/functions/`.
- **Never connect to Covert:** no Covert OS links, no Covert shared Supabase project, no Lovable.
  `src/test/standalone.test.ts` guards this.
- **Secrets** live in Supabase secrets/Vault and Vercel env vars, never in the repo. Only public
  browser values (`VITE_*`) reach the client.
- src/covert/ holds the ticketing SPA; it renders client-only via src/routes/index.tsx and
  src/routes/$.tsx because it reads window/IndexedDB during render and owns its own paths.
- Don't force-push `main` or rewrite published history.
