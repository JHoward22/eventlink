-- Trust and compliance checks. Runs in one transaction and rolls back.
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/trust_check.sql
\set ON_ERROR_STOP on
begin;

create temp table results(n serial, check_name text, ok boolean, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;
create temp table t(k text primary key, v text);
grant all on t to authenticated, anon;
create or replace function pg_temp.v(key text) returns text language sql stable as $$ select v from t where k = key $$;
create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.expect_error(name text, stmt text, pattern text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
    insert into results(check_name, ok, detail) values (name, false, 'no error');
  exception when others then
    insert into results(check_name, ok, detail) values (name, sqlerrm ~* pattern, sqlerrm);
  end;
end $$;
create or replace function pg_temp.expect_true(name text, expr text) returns void language plpgsql as $$
declare ok boolean;
begin
  begin
    execute 'select (' || expr || ')::boolean' into ok;
    insert into results(check_name, ok, detail) values (name, coalesce(ok, false), coalesce(ok::text, 'null'));
  exception when others then
    insert into results(check_name, ok, detail) values (name, false, sqlerrm);
  end;
end $$;

insert into auth.users(id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice-trust@example.test', now(), '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'amy-trust@example.test', now(), '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob-trust@example.test', now(), '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin-trust@example.test', now(), '{}', now(), now());

-- Organization setup is atomic and accepts only the current versions.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('organization setup rejects missing acceptance',
  $$select public.ticketing_create_organization('Missing Legal', 'missing-legal', null, null)$$,
  'accept the current legal');
select pg_temp.expect_error('organization setup rejects stale acceptance',
  $$select public.ticketing_create_organization('Stale Legal', 'stale-legal', null,
    '{"promoter_agreement":"old","platform_terms":"old"}')$$,
  'accept the current');
select pg_temp.expect_true('failed setup leaves no organization behind',
  $$(select count(*) from public.organizations where slug in ('missing-legal','stale-legal')) = 0$$);
insert into t values ('alpha', public.ticketing_create_organization('Alpha Trust', 'alpha-trust', null,
  '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('event', public.ticketing_create_event('{"name":"Trust Night","date":"2030-03-01"}') ->> 'eventId');
select pg_temp.expect_true('new owner has no missing legal documents',
  $$(public.ticketing_legal_status(pg_temp.v('alpha')::uuid) ->> 'required')::boolean = false$$);
reset role;
select pg_temp.expect_true('atomic setup stored both append-only acceptances',
  $$(select count(*) = 2 and bool_and(accepted_at is not null)
       from public.ticketing_legal_acceptances
      where organization_id = pg_temp.v('alpha')::uuid
        and user_id = '00000000-0000-0000-0000-0000000000a1')$$);

-- Each owner accepts for each organization. The platform owner is excluded.
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000a2', 'owner_admin', true, 'active'),
       (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000f1', 'owner_admin', true, 'active');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.expect_true('second owner is prompted for this organization',
  $$(public.ticketing_legal_status(pg_temp.v('alpha')::uuid) ->> 'required')::boolean
    and jsonb_array_length(public.ticketing_legal_status(pg_temp.v('alpha')::uuid) -> 'missing') = 2$$);
select public.ticketing_accept_legal(pg_temp.v('alpha')::uuid,
  '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}',
  '{"source":"test"}');
select pg_temp.expect_true('second owner acceptance is separate',
  $$(public.ticketing_legal_status(pg_temp.v('alpha')::uuid) ->> 'required')::boolean = false$$);
select pg_temp.expect_error('acceptances cannot be updated directly',
  $$update public.ticketing_legal_acceptances set version = 'changed' where organization_id = pg_temp.v('alpha')::uuid$$,
  'permission denied');
select pg_temp.expect_error('acceptances cannot be deleted directly',
  $$delete from public.ticketing_legal_acceptances where organization_id = pg_temp.v('alpha')::uuid$$,
  'permission denied');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another tenant cannot inspect legal status',
  $$select public.ticketing_legal_status(pg_temp.v('alpha')::uuid)$$, 'access denied');
reset role;
insert into public.ticketing_platform_admins(user_id) values ('00000000-0000-0000-0000-0000000000f1');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_true('platform admin automatic owner membership is excluded',
  $$(public.ticketing_legal_status(pg_temp.v('alpha')::uuid) ->> 'required')::boolean = false$$);
reset role;
select pg_temp.expect_true('one owner never satisfies another owner',
  $$(select count(distinct user_id) = 2 and count(*) = 4
       from public.ticketing_legal_acceptances where organization_id = pg_temp.v('alpha')::uuid)$$);
select pg_temp.expect_error('append-only trigger also blocks privileged rewrites',
  $$update public.ticketing_legal_acceptances set evidence = '{"changed":true}'
     where organization_id = pg_temp.v('alpha')::uuid$$, 'append-only');

-- Buyer terms are current and snapshotted by the server for online orders.
select pg_temp.expect_error('online order rejects missing buyer terms', $$
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status,
    payment_status, currency, subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot)
  values (pg_temp.v('event'), pg_temp.v('alpha')::uuid, 'trust-missing-buyer', 'online', 'confirmed',
    'paid', 'USD', 1000, 1000, '{"email":"fan@example.test"}', '{}')$$,
  'accept the current buyer terms');
select pg_temp.expect_error('online order rejects stale buyer terms', $$
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status,
    payment_status, currency, subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot)
  values (pg_temp.v('event'), pg_temp.v('alpha')::uuid, 'trust-stale-buyer', 'online', 'confirmed',
    'paid', 'USD', 1000, 1000, '{"email":"fan@example.test","buyerTermsVersion":"old"}', '{}')$$,
  'accept the current buyer terms');
insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status,
  payment_status, currency, subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot, confirmed_at)
values (pg_temp.v('event'), pg_temp.v('alpha')::uuid, 'trust-current-buyer', 'online', 'confirmed',
  'paid', 'USD', 1000, 1000,
  '{"email":"fan@example.test","buyerTermsVersion":"2026-12-placeholder-v1"}',
  '{"refund":"No refunds."}', now() - interval '2 days');
select pg_temp.expect_true('buyer terms version and server timestamp are snapshotted',
  $$(select policy_snapshot #>> '{buyerTerms,version}' = '2026-12-placeholder-v1'
      and (policy_snapshot #>> '{buyerTerms,acceptedAt}')::timestamptz is not null
      and policy_snapshot ->> 'refund' = 'No refunds.'
      from public.ticketing_orders where idempotency_key = 'trust-current-buyer')$$);

-- Exactly 3 disputes over 400 paid orders is the 0.75% flag boundary.
insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status,
  payment_status, currency, subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot, confirmed_at)
select pg_temp.v('event'), pg_temp.v('alpha')::uuid, 'trust-rate-' || n, 'door', 'confirmed',
  'paid', 'USD', 1000, 1000, '{}', '{}', now() - interval '10 minutes'
from generate_series(1, 400) n;
insert into public.ticketing_disputes(organization_id, provider_dispute_ref, stripe_account,
  amount_minor, status, outcome, created_at)
values
  (pg_temp.v('alpha')::uuid, 'dp-trust-1', 'acct_trust', 1000, 'needs_response', null, now() - interval '8 minutes'),
  (pg_temp.v('alpha')::uuid, 'dp-trust-2', 'acct_trust', 1000, 'won', 'won', now() - interval '7 minutes'),
  (pg_temp.v('alpha')::uuid, 'dp-trust-3', 'acct_trust', 1000, 'lost', 'lost', now() - interval '6 minutes'),
  (pg_temp.v('alpha')::uuid, 'dp-trust-old', 'acct_trust', 1000, 'lost', 'lost', now() - interval '2 days');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('platform dispute aggregation is admin only',
  $$select public.ticketing_platform_disputes(now() - interval '1 hour', now())$$, 'access denied');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect_true('date-filtered dispute aggregation calculates the 0.75 percent boundary', $$
  exists(select 1 from jsonb_array_elements(public.ticketing_platform_disputes(now() - interval '1 hour', now())) row
    where row ->> 'organizationId' = pg_temp.v('alpha')
      and (row ->> 'paidOrders')::int = 400
      and (row ->> 'disputes')::int = 3
      and (row ->> 'open')::int = 1
      and (row ->> 'won')::int = 1
      and (row ->> 'lost')::int = 1
      and (row ->> 'disputeRate')::numeric = 0.75
      and (row ->> 'disputedAmountMinor')::bigint = 3000)$$);

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name,
  left(coalesce(detail, ''), 100) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'trust checks failed'; end if;
end $$;
rollback;
