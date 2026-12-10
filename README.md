# EventLink

All-in-one event ticketing for promoters, with lower fees than other platforms. Each organization
gets its own page, sells tickets through Stripe Connect, messages its fans and scans at the door.

## Stack

- TanStack Start (React 19, Vite 8), Tailwind 4, hosted on **Vercel**
- Supabase (Postgres, Auth, Storage, Edge Functions), EventLink's own project
- Stripe Connect Express for payouts; the platform fee is the service fee buyers pay

## Local development

Requires Node 22.12+ and bun.

```sh
bun install
cp .env.example .env   # fill in the EventLink Supabase URL and publishable key
bun run dev            # http://localhost:8080
bun run test
bun run build          # writes .vercel/output
```

## Database

Migrations live in `supabase/migrations/` and edge functions in `supabase/functions/`. Link the
Supabase CLI to the EventLink project only, then:

```sh
npx supabase db push
npx supabase functions deploy <name>
```

## Deploying

Vercel builds every push. `main` is production, and other branches get preview URLs. Set
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_DATA_MODE` in the Vercel project's
environment variables.
