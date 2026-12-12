-- Money checks for direct charges. The fee cases and expected values are the same as
-- src/covert/fees.test.ts, so the database and the app can never drift apart.
-- Runs in one transaction and rolls back.
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/fees_check.sql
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

-- The shipped defaults (migration 20261210300000) are exactly the tested numbers.
select pg_temp.expect_true('shipped defaults: $15 ticket is fee $2.49, EventLink $1.01, Stripe estimate $0.81',
  $$public.ticketing_service_fee(null, 1500, 1) = 249 and public.ticketing_stripe_fee_estimate(1749) = 81
    and public.ticketing_application_fee(249, 1749) = 101
    and (select service_fee_cap_minor is null and instant_payout_fee_bps = 100 and instant_payout_fee_min_minor = 50
           and not instant_payout_pass_through from public.ticketing_platform_settings where id)$$);

-- 10% + $0.99, no cap; EventLink keeps 60% after a 2.9% + 30¢ Stripe estimate.
update public.ticketing_platform_settings set service_fee_bps = 1000, service_fee_fixed_minor = 99,
  service_fee_cap_minor = null, platform_fee_share_bps = 6000, stripe_fee_estimate_bps = 290,
  stripe_fee_estimate_fixed_minor = 30 where id;

-- name, net, paid tickets, tax, service fee, charge total, Stripe estimate, EventLink fee
create temp table cases(name text, net bigint, paid int, tax bigint, fee bigint, total bigint, estimate bigint, eventlink bigint);
insert into cases values
  ('$15 ticket', 1500, 1, 0, 249, 1749, 81, 101),
  ('$30 ticket', 3000, 1, 0, 399, 3399, 129, 162),
  ('$50 ticket', 5000, 1, 0, 599, 5599, 192, 244),
  ('$100 ticket', 10000, 1, 0, 1099, 11099, 352, 448),
  ('3 × $30', 9000, 3, 0, 1197, 10197, 326, 523),
  ('2 × $50, 20% promo', 8000, 2, 0, 998, 8998, 291, 424),
  ('$30 + $2.40 tax', 3000, 1, 240, 399, 3639, 136, 158),
  ('$20 + two free tickets', 2000, 1, 0, 299, 2299, 97, 121),
  ('free tickets only', 0, 0, 0, 0, 0, 0, 0);

insert into results(check_name, ok, detail)
select 'split: ' || c.name,
       public.ticketing_service_fee(null, c.net, c.paid) = c.fee
       and c.net + c.fee + c.tax = c.total
       and public.ticketing_stripe_fee_estimate(c.total) = c.estimate
       and public.ticketing_application_fee(c.fee, c.total) = c.eventlink,
       format('fee %s est %s app %s', public.ticketing_service_fee(null, c.net, c.paid),
              public.ticketing_stripe_fee_estimate(c.total), public.ticketing_application_fee(c.fee, c.total))
  from cases c;

select pg_temp.expect_true('$15.55 rounds the same as the app ($2.55)', $$public.ticketing_service_fee(null, 1555, 1) = 255$$);

update public.ticketing_platform_settings set service_fee_cap_minor = 150 where id;
select pg_temp.expect_true('cap per paid ticket', $$public.ticketing_service_fee(null, 3000, 1) = 150 and public.ticketing_service_fee(null, 9000, 3) = 450$$);
update public.ticketing_platform_settings set service_fee_bps = 0, service_fee_fixed_minor = 10, service_fee_cap_minor = null where id;
select pg_temp.expect_true('no EventLink fee when the Stripe estimate is more than the service fee',
  $$public.ticketing_service_fee(null, 100, 1) = 10 and public.ticketing_application_fee(10, 110) = 0$$);
update public.ticketing_platform_settings set platform_fee_share_bps = 10000, stripe_fee_estimate_bps = 0,
  stripe_fee_estimate_fixed_minor = 0 where id;
select pg_temp.expect_true('application fee stays below the charge', $$public.ticketing_application_fee(500, 500) = 499$$);
update public.ticketing_platform_settings set service_fee_bps = 1000, service_fee_fixed_minor = 99,
  platform_fee_share_bps = 6000, stripe_fee_estimate_bps = 290, stripe_fee_estimate_fixed_minor = 30,
  stripe_mode = 'test' where id;

-- ---------------------------------------------------------------------------------------------
-- Checkout fixes the fee on the hold; finalize only accepts the organization's own account and fee.
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', now(), '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', now(), '{"display_name":"Bob"}', now(), now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('alpha', public.ticketing_create_organization('Alpha Events', 'alpha', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('alpha_event', public.ticketing_create_event('{"name":"Alpha Night","date":"2027-03-01"}'::jsonb) ->> 'eventId');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t values ('beta', public.ticketing_create_organization('Beta Nights', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
reset role;
insert into public.ticketing_payout_accounts(organization_id, stripe_account, charges_enabled, payouts_enabled, details_submitted)
values (pg_temp.v('alpha')::uuid, 'acct_alpha', true, true, true), (pg_temp.v('beta')::uuid, 'acct_beta', true, true, true);
with h as (
  insert into public.ticketing_inventory_holds(event_id, organization_id, idempotency_key, expires_at, status,
    subtotal_minor, discount_minor, fee_minor, tax_minor, total_minor)
  values (pg_temp.v('alpha_event'), pg_temp.v('alpha')::uuid, 'hold-key-1', now() + interval '10 minutes', 'active',
    3000, 0, 399, 240, 3639) returning id)
insert into t select 'hold', id::text from h;

select pg_temp.expect_true('prepare returns EventLink''s fee',
  $$(public.ticketing_prepare_paid_checkout(pg_temp.v('hold')::uuid, '{"email":"fan@example.test","name":"Fan","buyerTermsVersion":"2026-12-placeholder-v1"}', 'checkout-key-123456') ->> 'applicationFeeMinor')::bigint = 158$$);
select pg_temp.expect_true('prepare fixes the fee and Stripe estimate on the hold',
  $$(select application_fee_minor = 158 and stripe_fee_estimate_minor = 136 from public.ticketing_inventory_holds where id = pg_temp.v('hold')::uuid)$$);
select pg_temp.expect_true('prepare returns the promoter''s account for the session',
  $$public.ticketing_prepare_paid_checkout(pg_temp.v('hold')::uuid, '{"email":"fan@example.test","name":"Fan","buyerTermsVersion":"2026-12-placeholder-v1"}', 'checkout-key-123456') ->> 'stripeAccount' = 'acct_alpha'$$);
update public.ticketing_inventory_holds set provider_checkout_ref = 'cs_test_1' where id = pg_temp.v('hold')::uuid;
update public.ticketing_platform_settings set platform_fee_share_bps = 5000 where id;
select pg_temp.expect_true('a settings change never changes a started checkout''s fee',
  $$(public.ticketing_prepare_paid_checkout(pg_temp.v('hold')::uuid, '{"email":"fan@example.test","name":"Fan","buyerTermsVersion":"2026-12-placeholder-v1"}', 'checkout-key-123456') ->> 'applicationFeeMinor')::bigint = 158$$);
update public.ticketing_platform_settings set platform_fee_share_bps = 6000 where id;
select pg_temp.expect_error('finalize refuses money in another organization''s account',
  $$select public.ticketing_finalize_paid_order(pg_temp.v('hold')::uuid, 'stripe', 'pi_x1', 'ch_x1', 3639, 'USD', 158, 'acct_beta', 120)$$,
  'different Stripe account');
select pg_temp.expect_error('finalize refuses a charge with no account',
  $$select public.ticketing_finalize_paid_order(pg_temp.v('hold')::uuid, 'stripe', 'pi_x2', 'ch_x2', 3639, 'USD', 158, null, 120)$$,
  'different Stripe account');
select pg_temp.expect_error('finalize refuses a different EventLink fee',
  $$select public.ticketing_finalize_paid_order(pg_temp.v('hold')::uuid, 'stripe', 'pi_x3', 'ch_x3', 3639, 'USD', 0, 'acct_alpha', 120)$$,
  'EventLink fee 0 does not match');
select pg_temp.expect_error('finalize refuses a different amount',
  $$select public.ticketing_finalize_paid_order(pg_temp.v('hold')::uuid, 'stripe', 'pi_x4', 'ch_x4', 3000, 'USD', 158, 'acct_alpha', 120)$$,
  'does not match the order total');
update public.ticketing_payout_accounts set disconnected_at = now() where stripe_account = 'acct_alpha';
select pg_temp.expect_error('no checkout once the promoter disconnected their account',
  $$select public.ticketing_prepare_paid_checkout(pg_temp.v('hold')::uuid, '{"email":"fan@example.test","buyerTermsVersion":"2026-12-placeholder-v1"}', 'checkout-key-123456')$$,
  'not available');
select pg_temp.expect_true('connecting a new account clears the disconnect',
  $$(public.ticketing_upsert_payout_account(pg_temp.v('alpha')::uuid, 'acct_alpha2', '{"chargesEnabled":true}')).disconnected_at is null$$);
select pg_temp.expect_true('the same account stays disconnected on a plain update',
  $$(select (public.ticketing_disconnect_payout_account('acct_alpha2') is not null))
    and (public.ticketing_upsert_payout_account(pg_temp.v('alpha')::uuid, 'acct_alpha2', '{"chargesEnabled":true}')).disconnected_at is not null$$);
update public.ticketing_payout_accounts set stripe_account = 'acct_alpha', disconnected_at = null, charges_enabled = true
 where organization_id = pg_temp.v('alpha')::uuid;

-- ---------------------------------------------------------------------------------------------
-- Disputes belong to the organization whose account holds the payment.
-- ---------------------------------------------------------------------------------------------
do $$
declare ord uuid; pay uuid; beta_ord uuid;
begin
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status, payment_status, currency,
    subtotal_minor, fee_minor, tax_minor, total_minor, purchaser_snapshot, policy_snapshot)
  values (pg_temp.v('alpha_event'), pg_temp.v('alpha')::uuid, 'order-key-1', 'online', 'confirmed', 'paid', 'USD',
    3000, 399, 240, 3639, '{"name":"Fay Fan","email":"fay@example.test","buyerTermsVersion":"2026-12-placeholder-v1"}', '{"refund":"No refunds after doors."}') returning id into ord;
  insert into public.ticketing_payments(order_id, provider, provider_reference, status, amount_minor, currency, idempotency_key,
    application_fee_minor, destination_account, stripe_fee_estimate_minor, stripe_fee_minor)
  values (ord, 'stripe', 'pi_alpha_1', 'succeeded', 3639, 'USD', 'pay-key-1', 158, 'acct_alpha', 136, 136) returning id into pay;
  insert into t values ('order', ord::text);
end $$;
select pg_temp.expect_true('a dispute on the wrong account is ignored',
  $$public.ticketing_record_dispute('acct_beta', '{"id":"dp_1","paymentIntent":"pi_alpha_1","amount":3639,"currency":"usd","reason":"fraudulent","status":"needs_response"}') ->> 'status' = 'ignored'$$);
select pg_temp.expect_true('a dispute on the order''s account is recorded for its organization',
  $$public.ticketing_record_dispute('acct_alpha', '{"id":"dp_1","paymentIntent":"pi_alpha_1","amount":3639,"currency":"usd","reason":"fraudulent","status":"needs_response","evidenceDueBy":"2027-03-20T00:00:00Z"}') ->> 'organizationId' = pg_temp.v('alpha')$$);
insert into t select 'dispute', id::text from public.ticketing_disputes where provider_dispute_ref = 'dp_1';
select pg_temp.expect_true('recording the closed dispute again works',
  $$(public.ticketing_record_dispute('acct_alpha', '{"id":"dp_1","paymentIntent":"pi_alpha_1","amount":3639,"status":"lost"}') ->> 'status') = 'recorded'$$);
select pg_temp.expect_true('it updated the same dispute',
  $$(select count(*) = 1 and bool_and(outcome = 'lost') from public.ticketing_disputes where provider_dispute_ref = 'dp_1')$$);
select pg_temp.expect_true('evidence facts include the refund policy and buyer',
  $$public.ticketing_dispute_facts(pg_temp.v('dispute')::uuid) ->> 'refundPolicy' = 'No refunds after doors.'
    and public.ticketing_dispute_facts(pg_temp.v('dispute')::uuid) ->> 'customerEmail' = 'fay@example.test'$$);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('alpha finance sees its dispute', $$jsonb_array_length(public.ticketing_list_disputes(pg_temp.v('alpha')::uuid)) = 1$$);
select pg_temp.expect_true('alpha sees EventLink''s fee on the order',
  $$(public.ticketing_order_details(pg_temp.v('order')::uuid) -> 'fees' ->> 'eventLinkFeeMinor')::bigint = 158
    and (public.ticketing_order_details(pg_temp.v('order')::uuid) -> 'fees' ->> 'youReceiveMinor')::bigint = 3639 - 158 - 136$$);
select pg_temp.expect_true('finance summary totals EventLink''s and Stripe''s fees',
  $$(public.ticketing_finance_summary(null, null, null, pg_temp.v('alpha')::uuid) ->> 'eventLinkFeesMinor')::bigint = 158
    and (public.ticketing_finance_summary(null, null, null, pg_temp.v('alpha')::uuid) ->> 'stripeFeesMinor')::bigint = 136
    and jsonb_array_length(public.ticketing_finance_summary(null, null, null, pg_temp.v('alpha')::uuid) -> 'recentOrders') = 1$$);
select pg_temp.expect_error('platform money settings are for the platform owner only',
  $$select public.ticketing_update_platform_settings(0, 0, null, 'off', 10000, 0, 0, 0, 0, false, 4000, 150, 0)$$, 'access denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('beta can''t list alpha''s disputes', $$select public.ticketing_list_disputes(pg_temp.v('alpha')::uuid)$$, 'access denied');
select pg_temp.expect_true('beta reads no alpha dispute rows', $$(select count(*) from public.ticketing_disputes) = 0$$);
select pg_temp.expect_true('beta''s own list is empty', $$jsonb_array_length(public.ticketing_list_disputes(pg_temp.v('beta')::uuid)) = 0$$);
select pg_temp.expect_error('beta can''t read alpha''s order fees', $$select public.ticketing_order_details(pg_temp.v('order')::uuid)$$, 'access denied');
select pg_temp.expect_error('signed-in users can''t call the money functions directly',
  $$select public.ticketing_application_fee(1000, 5000)$$, 'permission denied');
reset role;

-- Platform owner: one save for every money setting, versioned, within the limits.
insert into public.ticketing_platform_admins(user_id) values ('00000000-0000-0000-0000-0000000000b1');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t select 'version', version::text from public.ticketing_platform_settings where id;
select pg_temp.expect_true('the platform owner saves every money setting at once',
  format($q$(public.ticketing_update_platform_settings(900, 89, 2000, 'test', 5500, 300, 31, 120, 60, false, 4000, 150, %s)).platform_fee_share_bps = 5500$q$,
         pg_temp.v('version')));
select pg_temp.expect_true('all of it was saved',
  $$(select service_fee_bps = 900 and service_fee_fixed_minor = 89 and service_fee_cap_minor = 2000 and stripe_fee_estimate_bps = 300
      and stripe_fee_estimate_fixed_minor = 31 and instant_payout_fee_bps = 120 and instant_payout_fee_min_minor = 60
      and not instant_payout_pass_through from public.ticketing_platform_settings where id)$$);
select pg_temp.expect_error('a stale version is refused',
  format($q$select public.ticketing_update_platform_settings(1000, 99, null, 'test', 6000, 290, 30, 100, 50, true, 4000, 150, %s)$q$,
         pg_temp.v('version')),
  'changed elsewhere');
select pg_temp.expect_error('a share over 100% is refused',
  $$select public.ticketing_update_platform_settings(1000, 99, null, 'test', 10001, 290, 30, 100, 50, true, 4000, 150,
      (select version from public.ticketing_platform_settings where id))$$,
  'share_check');
reset role;

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(coalesce(detail, ''), 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'fee checks failed'; end if;
end $$;
rollback;
