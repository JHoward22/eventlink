-- Monthly blast texts, the over-cap pause, and STOP/START replies. One transaction, rolled back.
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/sms_cap_check.sql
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

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', now(), '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', now(), '{"display_name":"Bob"}', now(), now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('alpha', public.ticketing_create_organization('Alpha Events', 'alpha', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t values ('beta', public.ticketing_create_organization('Beta Nights', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
reset role;

-- A small allowance makes the edges easy to see.
update public.ticketing_platform_settings set sms_included_segments = 10 where id;

-- ---------------------------------------------------------------------------------------------
-- The cap (EventLink's Twilio)
-- ---------------------------------------------------------------------------------------------
select pg_temp.expect_true('defaults are 4,000 texts and 1.5¢ (stored, not billed)',
  $$(select column_default from information_schema.columns where table_name = 'ticketing_platform_settings' and column_name = 'sms_included_segments') = '4000'
    and (select column_default from information_schema.columns where table_name = 'ticketing_platform_settings' and column_name = 'sms_overage_price_centicents') = '150'$$);
select pg_temp.expect_true('under the cap: sent', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 4, true) = 'included'$$);
select pg_temp.expect_true('exactly at the cap: sent', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 6, true) = 'included'$$);
select pg_temp.expect_true('past the cap (no bought texts): paused', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 1, true) = 'paused'$$);
select pg_temp.expect_true('a 3-segment text that would cross the cap is paused whole',
  $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 3, true) = 'paused'$$);
select pg_temp.expect_true('usage counts sent and paused separately',
  $$(select blast_segments = 10 and blast_messages = 2 and paused_segments = 4 and paused_messages = 2
       from public.ticketing_sms_usage where organization_id = pg_temp.v('alpha')::uuid and month = public.ticketing_sms_month())$$);
select public.ticketing_release_sms(pg_temp.v('alpha')::uuid, 6, 'included');
select pg_temp.expect_true('a refused send gives its segments back',
  $$(select blast_segments = 4 and blast_messages = 1 from public.ticketing_sms_usage
      where organization_id = pg_temp.v('alpha')::uuid and month = public.ticketing_sms_month())$$);
select public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 6, true);
update public.ticketing_settings set sms_included_segments_override = 20 where organization_id = pg_temp.v('alpha')::uuid;
select pg_temp.expect_true('a raised allowance lets texts go again', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 5, true) = 'included'$$);
select pg_temp.expect_true('nothing to send is always fine', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 0, true) = 'included'$$);

-- ---------------------------------------------------------------------------------------------
-- Bought texts: used once the month's texts run out
-- ---------------------------------------------------------------------------------------------
-- Alpha has used 15 of 20; buy 500 at 1.5¢ = $7.50.
select pg_temp.expect_error('fewer than 500 texts can''t be bought',
  $$select public.ticketing_create_sms_purchase(pg_temp.v('alpha')::uuid, 100, null)$$, 'between 500');
insert into t select 'purchase', public.ticketing_create_sms_purchase(pg_temp.v('alpha')::uuid, 500, '00000000-0000-0000-0000-0000000000a1') ->> 'purchaseId';
select pg_temp.expect_true('500 texts at 1.5¢ cost $7.50',
  $$(select amount_minor = 750 and status = 'pending' from public.ticketing_sms_purchases where id = pg_temp.v('purchase')::uuid)$$);
select public.ticketing_attach_sms_purchase_session(pg_temp.v('purchase')::uuid, 'cs_texts_1');
select pg_temp.expect_error('a different session can''t fulfil it',
  $$select public.ticketing_fulfill_sms_purchase(pg_temp.v('purchase')::uuid, 'cs_other', 750, 'usd')$$, 'session does not match');
select pg_temp.expect_error('a different amount can''t fulfil it',
  $$select public.ticketing_fulfill_sms_purchase(pg_temp.v('purchase')::uuid, 'cs_texts_1', 1, 'usd')$$, 'amount does not match');
select pg_temp.expect_true('paying adds the texts',
  $$(public.ticketing_fulfill_sms_purchase(pg_temp.v('purchase')::uuid, 'cs_texts_1', 750, 'usd') ->> 'segments')::int = 500$$);
select pg_temp.expect_true('paying twice adds them once',
  $$(public.ticketing_fulfill_sms_purchase(pg_temp.v('purchase')::uuid, 'cs_texts_1', 750, 'usd') ->> 'idempotent')::boolean$$);
select pg_temp.expect_true('the balance is 500', $$(select balance_segments = 500 from public.ticketing_sms_credits where organization_id = pg_temp.v('alpha')::uuid)$$);
select pg_temp.expect_true('within the month''s texts, bought texts aren''t touched', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 5, true) = 'included'$$);
select pg_temp.expect_true('past them, bought texts are used', $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 4, true) = 'credit'$$);
select pg_temp.expect_true('the balance went down by those texts', $$(select balance_segments = 496 from public.ticketing_sms_credits where organization_id = pg_temp.v('alpha')::uuid)$$);
select public.ticketing_release_sms(pg_temp.v('alpha')::uuid, 4, 'credit');
select pg_temp.expect_true('a refused bought text goes back on the balance',
  $$(select balance_segments = 500 from public.ticketing_sms_credits where organization_id = pg_temp.v('alpha')::uuid)$$);
select pg_temp.expect_true('a text bigger than the balance is paused',
  $$public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 501, true) = 'paused'$$);

-- Own Twilio: metered, never capped.
insert into public.ticketing_integrations(organization_id, channel, provider, config, status)
values (pg_temp.v('beta')::uuid, 'sms', 'twilio', '{"from":"+15559990000"}', 'connected');
select pg_temp.expect_true('own Twilio is never capped', $$public.ticketing_reserve_sms(pg_temp.v('beta')::uuid, 500, false) = 'uncapped'$$);
select pg_temp.expect_true('but it is counted', $$(select blast_segments = 500 from public.ticketing_sms_usage where organization_id = pg_temp.v('beta')::uuid)$$);
select pg_temp.expect_true('a team number belongs to its organization', $$public.ticketing_org_for_sms_number('+15559990000') = pg_temp.v('beta')::uuid$$);

-- New York's calendar decides the month.
select pg_temp.expect_true('11pm New Year''s Eve in New York is still December',
  $$public.ticketing_sms_month('2027-01-01 04:00:00+00') = '2026-12-01' and public.ticketing_sms_month('2027-01-01 05:00:00+00') = '2027-01-01'$$);

-- ---------------------------------------------------------------------------------------------
-- What each organization sees
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('alpha sees its own month',
  $$(public.ticketing_sms_usage_summary(pg_temp.v('alpha')::uuid) ->> 'used')::int = 20
    and (public.ticketing_sms_usage_summary(pg_temp.v('alpha')::uuid) ->> 'included')::int = 20
    and (public.ticketing_sms_usage_summary(pg_temp.v('alpha')::uuid) ->> 'remaining')::int = 0
    and (public.ticketing_sms_usage_summary(pg_temp.v('alpha')::uuid) ->> 'credits')::int = 500
    and (public.ticketing_sms_usage_summary(pg_temp.v('alpha')::uuid) ->> 'capped')::boolean
    and not (public.ticketing_sms_usage_summary(pg_temp.v('alpha')::uuid) ->> 'overCap')::boolean$$);
select pg_temp.expect_true('alpha''s finance users see its text purchases',
  $$(select count(*) = 1 from public.ticketing_sms_purchases where organization_id = pg_temp.v('alpha')::uuid)$$);
select pg_temp.expect_error('alpha can''t read beta''s usage', $$select public.ticketing_sms_usage_summary(pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_true('alpha reads no beta usage rows', $$(select count(*) from public.ticketing_sms_usage where organization_id = pg_temp.v('beta')::uuid) = 0$$);
select pg_temp.expect_error('signed-in users can''t create or fulfil text purchases directly',
  $$select public.ticketing_fulfill_sms_purchase(pg_temp.v('purchase')::uuid, 'cs_texts_1', 750, 'usd')$$, 'permission denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_true('beta sees none of alpha''s bought texts or purchases',
  $$(select count(*) from public.ticketing_sms_credits) = 0 and (select count(*) from public.ticketing_sms_purchases) = 0$$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('only the platform owner sets an organization''s allowance',
  $$select public.ticketing_set_org_sms_cap(pg_temp.v('alpha')::uuid, 1000000)$$, 'access denied');
select pg_temp.expect_error('signed-in users can''t reserve texts directly',
  $$select public.ticketing_reserve_sms(pg_temp.v('alpha')::uuid, 1, false)$$, 'permission denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_true('own-Twilio teams see usage without a cap',
  $$not (public.ticketing_sms_usage_summary(pg_temp.v('beta')::uuid) ->> 'capped')::boolean
    and not (public.ticketing_sms_usage_summary(pg_temp.v('beta')::uuid) ->> 'overCap')::boolean$$);
reset role;

-- ---------------------------------------------------------------------------------------------
-- STOP / START
-- ---------------------------------------------------------------------------------------------
do $$
declare a1 uuid; a2 uuid; b1 uuid;
begin
  -- The same person at both promoters, typed differently at checkout; and an alpha fan who declined texts.
  insert into public.ticketing_fans(organization_id, display_name) values (pg_temp.v('alpha')::uuid, 'Fay') returning id into a1;
  insert into public.ticketing_fans(organization_id, display_name) values (pg_temp.v('beta')::uuid, 'Fay') returning id into b1;
  insert into public.ticketing_fans(organization_id, display_name) values (pg_temp.v('alpha')::uuid, 'Dee') returning id into a2;
  insert into public.ticketing_fan_identifiers(fan_id, organization_id, kind, normalized_value) values
    (a1, pg_temp.v('alpha')::uuid, 'phone', '(555) 010-2000'),
    (b1, pg_temp.v('beta')::uuid, 'phone', '555-010-2000'),
    (a2, pg_temp.v('alpha')::uuid, 'phone', '+1 555 010 3000');
  insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version, evidence, occurred_at) values
    (a1, pg_temp.v('alpha')::uuid, 'marketing', 'sms', 'granted', 'checkout', '1', '{}', now() - interval '1 day'),
    (b1, pg_temp.v('beta')::uuid, 'marketing', 'sms', 'granted', 'checkout', '1', '{}', now() - interval '1 day'),
    (a2, pg_temp.v('alpha')::uuid, 'marketing', 'sms', 'denied', 'checkout', '1', '{}', now() - interval '1 day');
  insert into t values ('a1', a1::text), ('a2', a2::text), ('b1', b1::text);
end $$;

select pg_temp.expect_true('STOP to EventLink''s number stops every promoter that texts through it',
  $$public.ticketing_sms_opt_out('+15550102000', null) = 1$$);
select pg_temp.expect_true('alpha (EventLink''s number) stopped; beta (own number) untouched',
  $$not public.ticketing_consent_granted(pg_temp.v('a1')::uuid, 'sms') and public.ticketing_consent_granted(pg_temp.v('b1')::uuid, 'sms')$$);
select pg_temp.expect_true('STOP to a team''s own number stops only that team',
  $$public.ticketing_sms_opt_out('+15550102000', pg_temp.v('beta')::uuid) = 1$$);
select pg_temp.expect_true('beta''s fan is stopped now', $$not public.ticketing_consent_granted(pg_temp.v('b1')::uuid, 'sms')$$);
select pg_temp.expect_true('START brings back texts that STOP ended',
  $$public.ticketing_sms_opt_in('+15550102000', null) = 1$$);
select pg_temp.expect_true('alpha can text again; beta still stopped (its own number)',
  $$public.ticketing_consent_granted(pg_temp.v('a1')::uuid, 'sms') and not public.ticketing_consent_granted(pg_temp.v('b1')::uuid, 'sms')$$);
select public.ticketing_sms_opt_out('+15550103000', null);
select pg_temp.expect_true('START never opts in someone who declined texts', $$public.ticketing_sms_opt_in('+15550103000', null) = 0$$);
select pg_temp.expect_true('they stay without texts', $$not public.ticketing_consent_granted(pg_temp.v('a2')::uuid, 'sms')$$);
select pg_temp.expect_true('a STOP from a number nobody has does nothing', $$public.ticketing_sms_opt_out('+19999999999', null) = 0$$);

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(coalesce(detail, ''), 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'sms cap checks failed'; end if;
end $$;
rollback;
