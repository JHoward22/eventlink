-- Tenant isolation checks: one organization must never read or change another organization's
-- data, and nobody joins a team without saying yes. Runs in one transaction and rolls back.
-- Run against the local stack:
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/tenant_isolation_check.sql
\set ON_ERROR_STOP on
begin;

-- People: Alice owns Alpha, Bob owns Beta, Erin is full-access staff in both, Carol has a login and
-- gets invited, Frank's email is not confirmed, George was deactivated, Fay is a fan.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', now(), '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', now(), '{"display_name":"Bob"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'carol@example.test', now(), '{"display_name":"Carol Real"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'erin@example.test', now(), '{"display_name":"Erin"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'frank@example.test', null, '{"display_name":"Frank"}', now(), now()),
       ('00000000-0000-0000-0000-000000000091', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'george@example.test', now(), '{"display_name":"George"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fay@example.test', now(), '{}', now(), now());
update public.profiles set phone_e164 = '+15550001111' where user_id = '00000000-0000-0000-0000-0000000000c1';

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
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
end $$;
-- Passes when the statement fails with a message matching the pattern (so a typo in a test can't
-- pass by accident).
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

-- Organizations and events, made the way the app makes them.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('alpha', public.ticketing_create_organization('Alpha Events', 'alpha', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('alpha_event', public.ticketing_create_event('{"name":"Alpha Night","date":"2027-03-01"}'::jsonb) ->> 'eventId');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t values ('beta', public.ticketing_create_organization('Beta Nights', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('beta_event', public.ticketing_create_event('{"name":"Beta Secret Draft","date":"2027-04-01"}'::jsonb) ->> 'eventId');
insert into t values ('beta_past', public.ticketing_create_event('{"name":"Beta Past","date":"2020-01-01"}'::jsonb) ->> 'eventId');
reset role;

-- Beta's business data (seeded the way edge functions write it).
do $$
declare beta uuid := pg_temp.v('beta')::uuid; ev text := pg_temp.v('beta_event'); alpha uuid := pg_temp.v('alpha')::uuid;
        prod uuid; ord uuid; item uuid; tick uuid; fan uuid; afan uuid; camp uuid; rule uuid; req uuid; dev uuid;
begin
  insert into public.ticketing_products(event_id, organization_id, name, product_kind, price_minor, status)
  values (ev, beta, 'GA', 'admission', 2000, 'on_sale') returning id into prod;
  insert into public.ticketing_fans(organization_id, display_name) values (beta, 'Beta Fan') returning id into fan;
  insert into public.ticketing_fan_identifiers(fan_id, organization_id, kind, normalized_value)
  values (fan, beta, 'email', 'betafan@example.test');
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status, payment_status, currency,
    subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot, fan_id, auth_user_id)
  values (ev, beta, 'beta-order-key-1', 'online', 'confirmed', 'paid', 'USD', 2000, 2200,
    '{"email":"betafan@example.test","name":"Beta Fan","buyerTermsVersion":"2026-12-placeholder-v1"}', '{}', fan, '00000000-0000-0000-0000-0000000000f1') returning id into ord;
  insert into public.ticketing_order_items(order_id, product_id, product_snapshot, quantity, admissions, unit_price_minor, line_total_minor)
  values (ord, prod, '{"name":"GA"}', 1, 1, 2000, 2000) returning id into item;
  insert into public.ticketing_tickets(order_id, order_item_id, event_id, admission_number, fan_id)
  values (ord, item, ev, 1, fan) returning id into tick;
  insert into public.ticketing_campaigns(organization_id, event_id, name, channel, message, idempotency_key, created_by)
  values (beta, ev, 'Beta blast', 'email', 'hi', 'beta-campaign-1', '00000000-0000-0000-0000-0000000000b1') returning id into camp;
  insert into public.ticketing_automation_rules(organization_id, name, trigger_kind, channel, template)
  values (beta, 'Beta thanks', 'order_confirmed', 'email', 'thanks') returning id into rule;
  insert into public.ticketing_order_requests(order_id, organization_id, event_id, requested_by, reason, idempotency_key)
  values (ord, beta, ev, '00000000-0000-0000-0000-0000000000f1', 'please cancel', 'beta-request-1') returning id into req;
  insert into public.ticketing_outbox_jobs(organization_id, event_id, order_id, job_kind, status, last_error)
  values (beta, ev, ord, 'deliver_order', 'failed', 'BETA-PRIVATE-ERROR betafan@example.test');
  insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (beta, '00000000-0000-0000-0000-0000000000b1', 'Bob phone', '{}') returning id into dev;
  insert into public.ticketing_fans(organization_id, display_name) values (alpha, 'Alpha Fan') returning id into afan;
  insert into t values ('beta_product', prod::text), ('beta_order', ord::text), ('beta_ticket', tick::text),
    ('beta_fan', fan::text), ('beta_campaign', camp::text), ('beta_rule', rule::text), ('beta_request', req::text),
    ('beta_device', dev::text), ('alpha_fan', afan::text);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Alice (Alpha owner) can't see any Beta row in any table or view she can query.
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$
declare r record; leaked int := 0; n bigint; detail text := ''; checked int := 0;
begin
  for r in select c.table_name,
                  bool_or(c.column_name = 'organization_id') as has_org,
                  bool_or(c.column_name = 'event_id') as has_event
             from information_schema.columns c
             join pg_class k on k.relname = c.table_name and k.relnamespace = 'public'::regnamespace and k.relkind in ('r','v')
            where c.table_schema = 'public' and c.column_name in ('organization_id', 'event_id')
            group by c.table_name loop
    begin
      if r.has_org then
        execute format('select count(*) from public.%I where organization_id = $1', r.table_name) into n using pg_temp.v('beta')::uuid;
      else
        execute format('select count(*) from public.%I where event_id = any($1)', r.table_name) into n
          using array[pg_temp.v('beta_event'), pg_temp.v('beta_past')];
      end if;
      checked := checked + 1;
      if n > 0 then leaked := leaked + 1; detail := detail || r.table_name || '=' || n || ' '; end if;
    exception when insufficient_privilege then checked := checked + 1;  -- can't read it at all
    end;
  end loop;
  insert into results(check_name, ok, detail)
  values ('alpha owner sees no beta rows in any table (' || checked || ' checked)', leaked = 0, nullif(detail, ''));
end $$;
select pg_temp.expect_true('alpha owner still sees her own settings',
  $$(select count(*) from public.ticketing_settings where organization_id = pg_temp.v('alpha')::uuid) = 1$$);

-- Every function that takes an id refuses Beta's ids.
select pg_temp.expect_error('order details: beta order', $$select public.ticketing_order_details(pg_temp.v('beta_order')::uuid)$$, 'access denied');
select pg_temp.expect_error('create refund: beta order', $$select public.ticketing_create_refund(pg_temp.v('beta_order')::uuid, 100, '{}', true, 'steal it', 'idem-key-123456', null)$$, 'access denied');
select pg_temp.expect_error('request refund: beta order', $$select public.ticketing_request_refund(pg_temp.v('beta_order')::uuid, 100, 'steal it', 'idem-key-123456')$$, 'access denied');
select pg_temp.expect_error('resolve cancellation: beta request', $$select public.ticketing_resolve_cancellation(pg_temp.v('beta_request')::uuid, true, '')$$, 'access denied');
select pg_temp.expect_error('request cancellation: not my order', $$select public.ticketing_request_cancellation(pg_temp.v('beta_order')::uuid, 'not mine', 'idem-key-123456')$$, 'not found');
select pg_temp.expect_error('cancel campaign: beta campaign', $$select public.ticketing_cancel_campaign(pg_temp.v('beta_campaign')::uuid)$$, 'access denied');
select pg_temp.expect_error('schedule campaign: beta campaign', $$select public.ticketing_schedule_campaign(pg_temp.v('beta_campaign')::uuid, now())$$, 'access denied');
select pg_temp.expect_error('delete automation: beta rule', $$select public.ticketing_delete_automation(pg_temp.v('beta_rule')::uuid)$$, 'access denied');
select pg_temp.expect_error('save fan profile: beta fan', $$select public.ticketing_save_fan_profile(pg_temp.v('beta_fan')::uuid, 0, 'lead', '{}', '', '{}')$$, 'access denied');
select pg_temp.expect_error('scanner assignment: beta event', $$select public.ticketing_set_scanner_assignment(pg_temp.v('beta_event'), '00000000-0000-0000-0000-0000000000a1', true)$$, 'only managers');
select pg_temp.expect_error('publish: beta event', $$select public.ticketing_publish_event(pg_temp.v('beta_event'))$$, 'access denied');
select pg_temp.expect_error('event basics: beta event', $$select public.ticketing_update_event_basics(pg_temp.v('beta_event'), '{"name":"Hacked"}')$$, 'only managers');
select pg_temp.expect_error('event setup: beta event', $$select public.ticketing_save_event_setup(pg_temp.v('beta_event'), 0, '{}', '{}', '[]', '[]', false)$$, 'access denied');
select pg_temp.expect_error('link stats: beta event', $$select public.ticketing_event_link_stats(pg_temp.v('beta_event'))$$, 'access denied');
select pg_temp.expect_error('save link: beta event', $$select public.ticketing_save_event_link(pg_temp.v('beta_event'), '{"name":"spy"}')$$, 'access denied');
select pg_temp.expect_error('staff order: beta event', $$select public.ticketing_issue_staff_order(pg_temp.v('beta_event'), pg_temp.v('beta_product')::uuid, 1, '{"name":"x"}', 0, true, 'idem-key-1234567890')$$, 'access denied');
select pg_temp.expect_error('list team: beta', $$select public.ticketing_list_team(pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('list integrations: beta', $$select public.ticketing_list_integrations(pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('public contact: beta', $$select public.ticketing_public_contact(pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('set public contact: beta', $$select public.ticketing_set_public_contact('x@example.test', pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('finance summary: beta', $$select public.ticketing_finance_summary(null, null, null, pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('preview audience: beta', $$select public.ticketing_preview_audience('{}', 'email', pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('save campaign into beta', $$select public.ticketing_save_campaign('{"name":"x","channel":"email","message":"hi"}', pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('save automation into beta', $$select public.ticketing_save_automation('{"name":"x","channel":"email","template":"hi","triggerKind":"order_confirmed"}', pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('create event in beta', $$select public.ticketing_create_event('{"name":"x"}', pg_temp.v('beta')::uuid)$$, 'only managers');
select pg_temp.expect_error('wizard options: beta', $$select public.ticketing_event_wizard_options(pg_temp.v('beta')::uuid)$$, 'only managers');
select pg_temp.expect_error('set staff access in beta', $$select public.ticketing_set_staff_access('00000000-0000-0000-0000-0000000000b1', 'full', pg_temp.v('beta')::uuid)$$, 'access denied');
select pg_temp.expect_error('update beta organization', $$select public.update_organization(pg_temp.v('beta')::uuid, '{"name":"Mine now"}')$$, 'only the owner');
select pg_temp.expect_error('org fee override (not platform admin)', $$select public.ticketing_set_org_fee_override(pg_temp.v('beta')::uuid, 0)$$, 'access denied');
select pg_temp.expect_error('platform overview (not platform admin)', $$select public.ticketing_platform_overview()$$, 'access denied');
select pg_temp.expect_true('query crm: beta gives nothing', $$(select count(*) from public.ticketing_query_crm('', 50, 0, pg_temp.v('beta')::uuid)) = 0$$);
select pg_temp.expect_true('query refunds: beta gives nothing', $$(select count(*) from public.ticketing_query_refunds(null, 50, 0, pg_temp.v('beta')::uuid)) = 0$$);
select pg_temp.expect_true('refund history: beta gives nothing', $$(select count(*) from public.ticketing_query_refund_history(null, 50, 0, pg_temp.v('beta')::uuid)) = 0$$);
select pg_temp.expect_true('operational status: beta gives nothing', $$(select count(*) from public.ticketing_operational_status(null, pg_temp.v('beta')::uuid)) = 0$$);
select pg_temp.expect_true('visit counts: beta gives nothing', $$(select count(*) from public.ticketing_event_page_visit_counts(array[pg_temp.v('beta_event')])) = 0$$);
select pg_temp.expect_true('order sources: beta gives nothing', $$(select count(*) from public.ticketing_order_sources(array[pg_temp.v('beta_order')::uuid])) = 0$$);
select pg_temp.expect_true('resend: beta order not queued', $$(public.ticketing_resend_order_tickets(array[pg_temp.v('beta_order')::uuid]) ->> 'queued')::int = 0$$);
select pg_temp.expect_true('finance org: beta refused', $$public.ticketing_finance_org(pg_temp.v('beta')::uuid) is null$$);
select pg_temp.expect_true('home org: beta refused', $$public.ticketing_home_org(pg_temp.v('beta')::uuid) is null$$);

-- M1: no direct writes to the tables the functions guard.
select pg_temp.expect_error('direct: reserved slug on own org', $$update public.organizations set slug = 'checkout' where id = pg_temp.v('alpha')::uuid$$, 'permission denied');
select pg_temp.expect_error('direct: add a member', $$insert into public.organization_memberships(organization_id, user_id, role, active, status) values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000c1', 'owner_admin', true, 'active')$$, 'permission denied');
select pg_temp.expect_error('direct: change a membership', $$update public.organization_memberships set role = 'owner_admin' where organization_id = pg_temp.v('alpha')::uuid$$, 'permission denied');
select pg_temp.expect_error('direct: write an invitation', $$insert into public.invitations(organization_id, email, role, token_hash, invited_by, expires_at) values (pg_temp.v('alpha')::uuid, 'x@example.test', 'crew', 'h', '00000000-0000-0000-0000-0000000000a1', now() + interval '1 day')$$, 'permission denied');
select pg_temp.expect_error('direct: move an event to another org', $$update public.events set organization_id = pg_temp.v('beta')::uuid where id = pg_temp.v('alpha_event')$$, 'permission denied');
select pg_temp.expect_error('direct: insert an event', $$insert into public.events(id, organization_id, data) values ('sneaky-event', pg_temp.v('alpha')::uuid, '{}')$$, 'permission denied');
select pg_temp.expect_error('direct: delete an event', $$delete from public.events where id = pg_temp.v('alpha_event')$$, 'permission denied');

-- M3: campaigns and automations only point at your own events.
select pg_temp.expect_error('campaign with a beta event refused', format($$select public.ticketing_save_campaign('{"name":"x","channel":"email","message":"hi","eventId":"%s"}', %L::uuid)$$, pg_temp.v('beta_event'), pg_temp.v('alpha')), 'not one of this team');
select pg_temp.expect_error('automation with a beta event refused', format($$select public.ticketing_save_automation('{"name":"x","channel":"email","template":"hi","triggerKind":"order_confirmed","eventId":"%s"}', %L::uuid)$$, pg_temp.v('beta_event'), pg_temp.v('alpha')), 'not one of this team');
select pg_temp.expect_true('campaign with own event saves', format($$(public.ticketing_save_campaign('{"name":"Mine","channel":"email","message":"hi","eventId":"%s"}', %L::uuid)).event_id = %L$$, pg_temp.v('alpha_event'), pg_temp.v('alpha'), pg_temp.v('alpha_event')));
select pg_temp.expect_true('fee config: beta draft hidden', $$public.ticketing_public_fee_config(pg_temp.v('beta_event')) is null$$);
reset role;

select pg_temp.expect_true('merge fields never read another org''s event',
  $$public.ticketing_message_variables(pg_temp.v('alpha_fan')::uuid, pg_temp.v('beta_event')) ->> 'event_name' = ''$$);
select pg_temp.expect_true('merge fields read own event',
  $$public.ticketing_message_variables(pg_temp.v('alpha_fan')::uuid, pg_temp.v('alpha_event')) ->> 'event_name' = 'Alpha Night'$$);

-- M2: each organization's delivery health shows only its own jobs.
select pg_temp.expect_true('alpha delivery health has no beta error',
  $$public.ticketing_org_delivery_health(pg_temp.v('alpha')::uuid) ->> 'lastError' is null
    and (public.ticketing_org_delivery_health(pg_temp.v('alpha')::uuid) ->> 'pendingJobs')::int = 0$$);
select pg_temp.expect_true('beta delivery health has its own error',
  $$public.ticketing_org_delivery_health(pg_temp.v('beta')::uuid) ->> 'lastError' like 'BETA-PRIVATE-ERROR%'$$);

select pg_temp.expect_true('platform settings row exists', $$(select count(*) from public.ticketing_platform_settings) = 1$$);

-- L1/L2: public functions only answer for pages a buyer can open.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_true('fee config: owner can preview own draft', $$public.ticketing_public_fee_config(pg_temp.v('beta_event')) is not null$$);
reset role;
update public.ticketing_events set archive_visible = true where event_id = pg_temp.v('beta_past');
select pg_temp.as_anon();
select pg_temp.expect_true('fee config: anon gets nothing for a draft', $$public.ticketing_public_fee_config(pg_temp.v('beta_event')) is null$$);
select public.ticketing_record_page_visit(pg_temp.v('beta_event'), 'visitor-draft-1');
select public.ticketing_record_link_visit(pg_temp.v('beta_event'), 'visitor-draft-2', null);
select public.ticketing_record_page_visit(pg_temp.v('beta_past'), 'visitor-past-1');
select pg_temp.expect_error('anon: no direct table reads', $$select count(*) from public.organizations$$, 'permission denied');
reset role;
select pg_temp.expect_true('visits on a draft are not counted',
  $$(select count(*) from public.ticketing_event_page_visits where event_id = pg_temp.v('beta_event')) = 0$$);
select pg_temp.expect_true('visits on a public archive page are counted',
  $$(select count(*) from public.ticketing_event_page_visits where event_id = pg_temp.v('beta_past')) = 1$$);

-- L3: a device enrolled in Beta can't scan Alpha's door, even for staff of both.
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000e1', 'crew', true, 'active'),
       (pg_temp.v('beta')::uuid, '00000000-0000-0000-0000-0000000000e1', 'crew', true, 'active');
insert into public.ticketing_staff_access(organization_id, user_id, access_level, granted_by)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000e1', 'full', '00000000-0000-0000-0000-0000000000a1'),
       (pg_temp.v('beta')::uuid, '00000000-0000-0000-0000-0000000000e1', 'full', '00000000-0000-0000-0000-0000000000b1');
with d as (insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (pg_temp.v('beta')::uuid, '00000000-0000-0000-0000-0000000000e1', 'Erin beta', '{}') returning id)
insert into t select 'erin_beta_device', id::text from d;
with d as (insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000e1', 'Erin alpha', '{}') returning id)
insert into t select 'erin_alpha_device', id::text from d;
select pg_temp.expect_error('scan: beta device refused at alpha door',
  $$select public.ticketing_accept_scan(pg_temp.v('alpha_event'), gen_random_uuid(), pg_temp.v('erin_beta_device')::uuid, '00000000-0000-0000-0000-0000000000e1', gen_random_uuid()::text, now(), false)$$, 'not enrolled');
select pg_temp.expect_error('scan: alpha device accepted at alpha door (then finds no ticket)',
  $$select public.ticketing_accept_scan(pg_temp.v('alpha_event'), gen_random_uuid(), pg_temp.v('erin_alpha_device')::uuid, '00000000-0000-0000-0000-0000000000e1', gen_random_uuid()::text, now(), false)$$, 'ticket not found');

-- L4: a deactivated membership gives no access, and capability rows need a membership.
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-000000000091', 'crew', true, 'deactivated');
insert into public.ticketing_staff_access(organization_id, user_id, access_level, granted_by)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-000000000091', 'full', '00000000-0000-0000-0000-0000000000a1');
insert into public.ticketing_staff_capabilities(organization_id, user_id, capability, granted_by)
values (pg_temp.v('beta')::uuid, '00000000-0000-0000-0000-000000000091', 'ticketing.orders', '00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_true('deactivated member has no access',
  $$public.ticketing_member_access_level(pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-000000000091') = 'none'$$);
select pg_temp.as_user('00000000-0000-0000-0000-000000000091');
select pg_temp.expect_true('capability row without membership grants nothing',
  $$not public.ticketing_has_capability(pg_temp.v('beta')::uuid, 'ticketing.orders')$$);
reset role;

-- ---------------------------------------------------------------------------------------------
-- H1: invitations. Seeded the way ticketing-team writes them.
-- ---------------------------------------------------------------------------------------------
insert into public.organization_memberships(organization_id, user_id, role, active, status, invited_by)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000c1', 'crew', false, 'pending', '00000000-0000-0000-0000-0000000000a1'),
       (pg_temp.v('beta')::uuid, '00000000-0000-0000-0000-0000000000c1', 'crew', false, 'pending', '00000000-0000-0000-0000-0000000000b1'),
       (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'crew', false, 'pending', '00000000-0000-0000-0000-0000000000a1');
insert into public.invitations(organization_id, email, role, token_hash, invited_by, expires_at, display_name)
values (pg_temp.v('alpha')::uuid, 'carol@example.test', 'crew', gen_random_uuid()::text, '00000000-0000-0000-0000-0000000000a1', now() + interval '7 days', 'Carol Typed'),
       (pg_temp.v('beta')::uuid, 'carol@example.test', 'crew', gen_random_uuid()::text, '00000000-0000-0000-0000-0000000000b1', now() + interval '7 days', 'C from Beta'),
       (pg_temp.v('alpha')::uuid, 'frank@example.test', 'crew', gen_random_uuid()::text, '00000000-0000-0000-0000-0000000000a1', now() + interval '7 days', 'Frank');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('pending invitee profile is private',
  $$(select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c1') = 0$$);
select pg_temp.expect_true('team list shows the typed invite name, not the profile',
  $$exists(select 1 from jsonb_array_elements(public.ticketing_list_team(pg_temp.v('alpha')::uuid)) x
           where x ->> 'userId' = '00000000-0000-0000-0000-0000000000c1' and x ->> 'name' = 'Carol Typed' and (x ->> 'pending')::boolean)
    and public.ticketing_list_team(pg_temp.v('alpha')::uuid)::text not like '%Carol Real%'$$);
select pg_temp.expect_true('team list leaves out deactivated people',
  $$not exists(select 1 from jsonb_array_elements(public.ticketing_list_team(pg_temp.v('alpha')::uuid)) x
               where x ->> 'userId' = '00000000-0000-0000-0000-000000000091')$$);
select pg_temp.expect_true('owner reads own invitations', $$(select count(*) from public.invitations) = 2$$);
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect_true('invitee sees both invitations', $$jsonb_array_length(public.ticketing_my_invitations()) = 2$$);
select pg_temp.expect_true('invitee not a member before accepting', $$jsonb_array_length(public.ticketing_my_orgs()) = 0$$);
select pg_temp.expect_error('accept needs a team', $$select public.accept_team_invitation(null)$$, 'choose the team');
select pg_temp.expect_true('accept returns the team named',
  $$public.accept_team_invitation(pg_temp.v('alpha')::uuid) = pg_temp.v('alpha')::uuid$$);
select pg_temp.expect_true('accept joined only that team',
  $$jsonb_array_length(public.ticketing_my_orgs()) = 1 and public.ticketing_my_orgs() -> 0 ->> 'id' = pg_temp.v('alpha')$$);
select pg_temp.expect_true('decline the other team', $$(public.decline_team_invitation(pg_temp.v('beta')::uuid) ->> 'declined')::boolean$$);
select pg_temp.expect_true('nothing left to answer', $$jsonb_array_length(public.ticketing_my_invitations()) = 0$$);
select pg_temp.expect_error('declined invitation cannot be accepted later', $$select public.accept_team_invitation(pg_temp.v('beta')::uuid)$$, 'no valid pending invitation');
select pg_temp.expect_error('accepting a team you were never invited to', $$select public.accept_team_invitation(gen_random_uuid())$$, 'no valid pending invitation');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('profile visible once both are active members',
  $$(select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c1') = 1$$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_true('beta owner never sees the person who declined',
  $$(select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c1') = 0$$);
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_true('unconfirmed email sees no invitations', $$jsonb_array_length(public.ticketing_my_invitations()) = 0$$);
select pg_temp.expect_error('unconfirmed email cannot accept', $$select public.accept_team_invitation(pg_temp.v('alpha')::uuid)$$, 'confirm your email');
reset role;

-- ---------------------------------------------------------------------------------------------
-- What the public API can call. A new grant fails here until it's reviewed and added.
-- ---------------------------------------------------------------------------------------------
create temp table callable as
select r.rolname, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn
  from pg_proc p cross join (values ('anon'), ('authenticated')) r(rolname)
 where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.rolname, p.oid, 'EXECUTE');
select pg_temp.expect_true('anon can call exactly the public functions',
  $$(select array_agg(fn order by fn) from callable where rolname = 'anon') = array[
    'get_ticketing_schema_version()','organization_slug_available(p_slug text)','ticketing_current_legal_documents()','ticketing_event_types()','ticketing_order_counts_as_sale(p_status text, p_payment text)','ticketing_public_archive(p_slug text, p_org_slug text)','ticketing_public_catalog(p_slug text, p_org_slug text)','ticketing_public_event_details(p_event text)','ticketing_public_external_listings(p_org_slug text)','ticketing_public_fee_config(p_event text)','ticketing_public_organization(p_org_slug text)','ticketing_record_link_visit(p_event text, p_visitor text, p_ref text)','ticketing_record_page_visit(p_event text, p_visitor text)','ticketing_retrieve_order(p_token text)']::text[]$$);
select pg_temp.expect_true('authenticated can call exactly the reviewed functions',
  $$(select array_agg(fn order by fn) from callable where rolname = 'authenticated') = array[
    'accept_team_invitation(p_org uuid)','current_org_role(target_organization_id uuid)','decline_team_invitation(p_org uuid)','get_ticketing_schema_version()','is_org_manager(target_organization_id uuid)','is_org_member(target_organization_id uuid)','is_org_owner(target_organization_id uuid)','organization_slug_available(p_slug text)','storage_flyer_org(object_name text)','ticketing_accept_legal(p_org uuid, p_documents jsonb, p_evidence jsonb)','ticketing_access_level(p_org uuid)','ticketing_can_handle_order(p_org uuid)','ticketing_can_scan_event(p_event text)','ticketing_cancel_campaign(p_campaign uuid)','ticketing_capture_token(p_org uuid)','ticketing_claim_order(p_token text)','ticketing_create_event(p_draft jsonb, p_org uuid)','ticketing_create_organization(p_name text, p_slug text, p_logo_url text, p_documents jsonb)','ticketing_create_refund(p_order uuid, p_amount_minor bigint, p_ticket_ids uuid[], p_refund_fees boolean, p_reason text, p_idempotency_key text, p_request uuid)','ticketing_current_legal_documents()','ticketing_delete_automation(p_rule uuid)','ticketing_delete_external_listing(p_id uuid, p_org uuid)','ticketing_delete_segment(p_id uuid, p_org uuid)','ticketing_event_link_stats(p_event text)','ticketing_event_page_visit_counts(p_events text[])','ticketing_event_types()','ticketing_event_wizard_options(p_org uuid)','ticketing_eventbrite_status(p_org uuid)','ticketing_fan_events()','ticketing_fan_profile(p_fan uuid)','ticketing_finance_org(p_org uuid)','ticketing_finance_summary(p_from timestamp with time zone, p_to timestamp with time zone, p_event text, p_org uuid)','ticketing_has_capability(p_org uuid, p_capability text)','ticketing_home_org(p_org uuid)','ticketing_import_external_tickets(p_event text, p_platform text, p_rows jsonb, p_source text)','ticketing_is_platform_admin()','ticketing_issue_staff_order(p_event text, p_product uuid, p_quantity integer, p_customer jsonb, p_unit_price_minor bigint, p_is_comp boolean, p_idempotency_key text)','ticketing_legal_status(p_org uuid)','ticketing_list_captures(p_org uuid, p_limit integer)','ticketing_list_disputes(p_org uuid)','ticketing_list_external_listings(p_org uuid)','ticketing_list_external_tickets(p_event text)','ticketing_list_integrations(p_org uuid)','ticketing_list_segments(p_org uuid)','ticketing_list_team(p_org uuid)','ticketing_merge_fans(p_keep uuid, p_merge uuid)','ticketing_my_access(p_org uuid)','ticketing_my_invitations()','ticketing_my_orgs()','ticketing_operational_status(p_event text, p_org uuid)','ticketing_order_counts_as_sale(p_status text, p_payment text)','ticketing_order_details(p_order uuid)','ticketing_order_evidence(p_ticket uuid, p_external uuid)','ticketing_order_sources(p_orders uuid[])','ticketing_platform_disputes(p_from timestamp with time zone, p_to timestamp with time zone)','ticketing_platform_fee_summary(p_from timestamp with time zone, p_to timestamp with time zone)','ticketing_platform_overview()','ticketing_preview_audience(p_definition jsonb, p_channel text, p_org uuid)','ticketing_public_archive(p_slug text, p_org_slug text)','ticketing_public_catalog(p_slug text, p_org_slug text)','ticketing_public_contact(p_org uuid)','ticketing_public_event_details(p_event text)','ticketing_public_external_listings(p_org_slug text)','ticketing_public_fee_config(p_event text)','ticketing_public_organization(p_org_slug text)','ticketing_publish_event(p_event text)','ticketing_query_crm(p_search text, p_limit integer, p_offset integer, p_org uuid)','ticketing_query_fans(p_filter jsonb, p_sort text, p_limit integer, p_offset integer, p_org uuid)','ticketing_query_refund_history(p_event text, p_limit integer, p_offset integer, p_org uuid)','ticketing_query_refunds(p_event text, p_limit integer, p_offset integer, p_org uuid)','ticketing_record_link_visit(p_event text, p_visitor text, p_ref text)','ticketing_record_page_visit(p_event text, p_visitor text)','ticketing_request_cancellation(p_order uuid, p_reason text, p_idempotency_key text)','ticketing_request_refund(p_order uuid, p_amount_minor bigint, p_reason text, p_idempotency_key text)','ticketing_resend_order_tickets(p_orders uuid[])','ticketing_resolve_cancellation(p_request uuid, p_approve boolean, p_note text)','ticketing_retrieve_order(p_token text)','ticketing_save_automation(p_rule jsonb, p_org uuid)','ticketing_save_campaign(p_campaign jsonb, p_org uuid)','ticketing_save_event_link(p_event text, p_link jsonb)','ticketing_save_event_setup(p_event text, p_expected_version integer, p_config jsonb, p_policy jsonb, p_products jsonb, p_codes jsonb, p_publish boolean)','ticketing_save_external_listing(p_listing jsonb, p_org uuid)','ticketing_save_fan_profile(p_fan uuid, p_version integer, p_stage text, p_tags text[], p_notes text, p_preferences jsonb)','ticketing_save_segment(p_name text, p_filter jsonb, p_id uuid, p_org uuid)','ticketing_scan_log(p_event text, p_limit integer, p_offset integer, p_platform text)','ticketing_schedule_campaign(p_campaign uuid, p_scheduled_at timestamp with time zone)','ticketing_set_fan_consent(p_fan uuid, p_channel text, p_state text)','ticketing_set_org_fee_override(p_org uuid, p_bps integer)','ticketing_set_org_sms_cap(p_org uuid, p_segments integer)','ticketing_set_platform_postal_address(p_address text)','ticketing_set_public_contact(p_email text, p_org uuid)','ticketing_set_scanner_assignment(p_event text, p_user uuid, p_active boolean, p_valid_from timestamp with time zone, p_valid_until timestamp with time zone)','ticketing_set_staff_access(p_user uuid, p_level text, p_org uuid)','ticketing_sms_usage_summary(p_org uuid)','ticketing_update_event_basics(p_event text, p_basics jsonb)','ticketing_update_platform_settings(p_bps integer, p_fixed_minor bigint, p_cap_minor bigint, p_stripe_mode text, p_share_bps integer, p_stripe_bps integer, p_stripe_fixed_minor bigint, p_instant_bps integer, p_instant_min_minor bigint, p_instant_pass_through boolean, p_sms_included integer, p_sms_overage_centicents integer, p_version integer)','update_organization(p_org uuid, p_changes jsonb)']::text[]$$);
select pg_temp.expect_true('anon has no table privileges',
  $$not exists(select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v')
               and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT')
                    or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE')))$$);
select pg_temp.expect_true('authenticated writes only profiles and venues directly',
  $$(select array_agg(c.relname::text order by c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and (has_table_privilege('authenticated', c.oid, 'INSERT') or has_table_privilege('authenticated', c.oid, 'UPDATE')
           or has_table_privilege('authenticated', c.oid, 'DELETE'))) = array['profiles','venues']$$);
select pg_temp.expect_true('every public table has row level security',
  $$not exists(select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity)$$);

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(coalesce(detail, ''), 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'tenant isolation checks failed'; end if;
end $$;
rollback;
