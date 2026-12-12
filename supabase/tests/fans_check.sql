-- One fan list per organization across EventLink, Eventbrite and Posh. One transaction, rolled back.
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/fans_check.sql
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
-- An order as checkout or the door makes it (the fan comes from the purchaser details).
create or replace function pg_temp.order_for(p_key text, p_event text, p_org text, p_channel text, p_total bigint,
  p_name text, p_email text, p_phone text) returns uuid language plpgsql as $$
declare prod uuid; ord uuid; item uuid;
begin
  select id into prod from public.ticketing_products where event_id = p_event limit 1;
  if prod is null then
    insert into public.ticketing_products(event_id, organization_id, name, product_kind, price_minor, status)
    values (p_event, p_org::uuid, 'GA', 'admission', 2000, 'on_sale') returning id into prod;
  end if;
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status, payment_status, currency,
    subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot)
  values (p_event, p_org::uuid, p_key, p_channel, 'confirmed', case when p_total = 0 then 'free' else 'paid' end, 'USD',
    p_total, p_total, jsonb_build_object('name', p_name, 'email', p_email, 'phone', p_phone,
      'buyerTermsVersion', '2026-12-placeholder-v1'), '{}') returning id into ord;
  insert into public.ticketing_order_items(order_id, product_id, product_snapshot, quantity, admissions, unit_price_minor, line_total_minor)
  values (ord, prod, '{"name":"GA"}', 1, 1, p_total, p_total) returning id into item;
  insert into public.ticketing_tickets(order_id, order_item_id, event_id, admission_number, attendee_name)
  values (ord, item, p_event, 1, p_name);
  return ord;
end $$;
create or replace function pg_temp.fan_of(p_org text, p_kind text, p_value text) returns uuid language sql as $$
  select fan_id from public.ticketing_fan_identifiers where organization_id = p_org::uuid and kind = p_kind and normalized_value = p_value
$$;
create or replace function pg_temp.reach(p_org text, p_fan text, p_channel text, p_consent boolean default true) returns boolean
language sql as $$
  select exists(select 1 from public.ticketing_reachable(p_org::uuid, jsonb_build_object('kind', 'fan_ids',
    'fan_ids', jsonb_build_array(p_fan)), p_channel, p_consent))
$$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', now(), '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', now(), '{"display_name":"Bob"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dre@example.test', now(), '{"display_name":"Dre"}', now(), now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('alpha', public.ticketing_create_organization('Alpha Events', 'alpha', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('ev', public.ticketing_create_event('{"name":"Alpha Past","date":"2027-03-01"}'::jsonb) ->> 'eventId');
insert into t values ('ev2', public.ticketing_create_event('{"name":"Alpha Next","date":"2030-03-01"}'::jsonb) ->> 'eventId');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t values ('beta', public.ticketing_create_organization('Beta Nights', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('bev', public.ticketing_create_event('{"name":"Beta Night","date":"2030-03-01"}'::jsonb) ->> 'eventId');
reset role;
-- The first event is over (no-shows count there).
update public.events set data = jsonb_set(data, '{date}', to_jsonb(to_char(now() - interval '3 days', 'YYYY-MM-DD')))
 where id = pg_temp.v('ev');
-- Door staff Dre (no fan list access) at Alpha.
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'crew', true, 'active');
insert into public.ticketing_staff_access(organization_id, user_id, access_level, granted_by)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'door', '00000000-0000-0000-0000-0000000000a1');

-- ---------------------------------------------------------------------------------------------
-- Phones and emails in one form
-- ---------------------------------------------------------------------------------------------
select pg_temp.expect_true('US numbers in any format are one number',
  $$public.ticketing_normalize_phone('(716) 555-0101') = '+17165550101'
    and public.ticketing_normalize_phone('1-716-555-0101') = '+17165550101'
    and public.ticketing_normalize_phone('+1 716.555.0101') = '+17165550101'$$);
select pg_temp.expect_true('no promoter can take /unsubscribe as their page',
  $$not public.organization_slug_available('unsubscribe')$$);
select pg_temp.expect_true('international numbers keep their country code; scraps are not numbers',
  $$public.ticketing_normalize_phone('+44 20 7946 0958') = '+442079460958' and public.ticketing_normalize_phone('555-0101') is null$$);

-- ---------------------------------------------------------------------------------------------
-- Linking: checkout, door, Eventbrite and Posh become one person
-- ---------------------------------------------------------------------------------------------
-- Fay buys on EventLink for the past event (ticks Email me and Text me), and on Posh for the next one.
insert into t values ('fay_order', pg_temp.order_for('o-fay', pg_temp.v('ev'), pg_temp.v('alpha'), 'online', 2249,
  'Fay Fan', 'fay@example.test', '716-555-0101')::text);
insert into t select 'fay', fan_id::text from public.ticketing_orders where id = pg_temp.v('fay_order')::uuid;
select pg_temp.expect_true('an order without a fan gets one from its email and phone',
  $$pg_temp.v('fay') is not null and pg_temp.fan_of(pg_temp.v('alpha'), 'phone', '+17165550101') = pg_temp.v('fay')::uuid$$);
select pg_temp.expect_true('and its tickets follow the order',
  $$(select bool_and(fan_id = pg_temp.v('fay')::uuid) from public.ticketing_tickets where order_id = pg_temp.v('fay_order')::uuid)$$);
insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version)
values (pg_temp.v('fay')::uuid, pg_temp.v('alpha')::uuid, 'marketing', 'email', 'granted', 'checkout', '1'),
       (pg_temp.v('fay')::uuid, pg_temp.v('alpha')::uuid, 'marketing', 'sms', 'granted', 'checkout', '1');

-- Hal bought at the door with only a phone; Dee bought online and said no to email.
insert into t values ('hal_order', pg_temp.order_for('o-hal', pg_temp.v('ev'), pg_temp.v('alpha'), 'door', 2000,
  'Hal Door', '', '(716) 555-0300')::text);
insert into t select 'hal', fan_id::text from public.ticketing_orders where id = pg_temp.v('hal_order')::uuid;
insert into t values ('dee_order', pg_temp.order_for('o-dee', pg_temp.v('ev2'), pg_temp.v('alpha'), 'online', 3000,
  'Dee Nope', 'dee@example.test', '')::text);
insert into t select 'dee', fan_id::text from public.ticketing_orders where id = pg_temp.v('dee_order')::uuid;
insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version)
values (pg_temp.v('dee')::uuid, pg_temp.v('alpha')::uuid, 'marketing', 'email', 'denied', 'checkout', '1');
select pg_temp.expect_true('a door sale with just a phone is a fan too', $$pg_temp.v('hal') is not null$$);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.ticketing_import_external_tickets(pg_temp.v('ev2'), 'posh', '[
  {"externalAttendeeRef":"P-1","externalOrderRef":"P-1","holderName":"Fay F.","email":"FAY@Example.test","admissions":2,"amountMinor":5000,"currency":"usd"}
]'::jsonb, 'posh.csv');
select public.ticketing_import_external_tickets(pg_temp.v('ev'), 'eventbrite', '[
  {"externalAttendeeRef":"eb-1","externalOrderRef":"EB-1","barcode":"1112223334445556667","holderName":"Gus Guest","email":"gus@example.test","phone":"7165550199","amountMinor":2500},
  {"externalAttendeeRef":"eb-2","externalOrderRef":"EB-2","holderName":"Gus Plus One","phone":"+1 (716) 555-0199","amountMinor":2500},
  {"externalAttendeeRef":"eb-3","externalOrderRef":"EB-3","holderName":"Mixed Up","email":"fay@example.test","phone":"716 555 0300"}
]'::jsonb, 'eventbrite:1');
reset role;
insert into t select 'gus', fan_id::text from public.ticketing_external_tickets where external_attendee_ref = 'eb-1';
select pg_temp.expect_true('a Posh guest with the same email (any case) is the EventLink fan',
  $$(select fan_id from public.ticketing_external_tickets where external_attendee_ref = 'P-1') = pg_temp.v('fay')::uuid$$);
select pg_temp.expect_true('their amount is kept',
  $$(select amount_minor = 5000 and currency = 'USD' from public.ticketing_external_tickets where external_attendee_ref = 'P-1')$$);
select pg_temp.expect_true('a new person on Eventbrite becomes a new fan',
  $$pg_temp.v('gus') is not null and pg_temp.v('gus') not in (pg_temp.v('fay'), pg_temp.v('hal'), pg_temp.v('dee'))$$);
select pg_temp.expect_true('a guest with only a phone (other formatting) joins the fan with that phone',
  $$(select fan_id from public.ticketing_external_tickets where external_attendee_ref = 'eb-2') = pg_temp.v('gus')::uuid$$);
select pg_temp.expect_true('email wins over phone, and two existing fans are never joined',
  $$(select fan_id from public.ticketing_external_tickets where external_attendee_ref = 'eb-3') = pg_temp.v('fay')::uuid
    and pg_temp.fan_of(pg_temp.v('alpha'), 'phone', '+17165550300') = pg_temp.v('hal')::uuid$$);
insert into t select 'fans_before', count(*)::text from public.ticketing_fans where organization_id = pg_temp.v('alpha')::uuid;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.ticketing_import_external_tickets(pg_temp.v('ev'), 'eventbrite', '[
  {"externalAttendeeRef":"eb-1","externalOrderRef":"EB-1","barcode":"1112223334445556667","holderName":"Gus Guest","email":"gus@example.test","phone":"7165550199","amountMinor":2500}
]'::jsonb, 'eventbrite:1');
reset role;
select pg_temp.expect_true('importing again makes nobody new',
  $$(select count(*)::text from public.ticketing_fans where organization_id = pg_temp.v('alpha')::uuid) = pg_temp.v('fans_before')$$);
-- Another promoter imports the same person: their own, separate fan.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.ticketing_import_external_tickets(pg_temp.v('bev'), 'posh', '[
  {"externalAttendeeRef":"P-9","externalOrderRef":"P-9","holderName":"Gus Guest","email":"gus@example.test"}
]'::jsonb, 'posh.csv');
reset role;
insert into t select 'beta_gus', fan_id::text from public.ticketing_external_tickets where external_attendee_ref = 'P-9';
select pg_temp.expect_true('the same email at another promoter is a different fan',
  $$pg_temp.v('beta_gus') is not null and pg_temp.v('beta_gus') <> pg_temp.v('gus')$$);
select pg_temp.expect_true('a phone typed with formatting is stored in one form',
  $$(select normalized_value from public.ticketing_fan_identifiers where fan_id = pg_temp.v('gus')::uuid and kind = 'phone') = '+17165550199'$$);

-- Gus was let in at the (past) event; Fay never came.
with d as (insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'Door 1', '{}') returning id)
insert into t select 'device', id::text from d;
select public.ticketing_accept_door_scan(pg_temp.v('ev'), '1112223334445556667', null, null, pg_temp.v('device')::uuid,
  '00000000-0000-0000-0000-0000000000d1', 'scan-gus', now(), false, 'scan');

-- ---------------------------------------------------------------------------------------------
-- Who can get marketing
-- ---------------------------------------------------------------------------------------------
select pg_temp.expect_true('an imported guest can be emailed', $$pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('gus'), 'email')$$);
select pg_temp.expect_true('but not texted until they opt in', $$not pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('gus'), 'sms')$$);
select pg_temp.expect_true('a buyer who ticked Text me can be texted (no verified phone needed)',
  $$pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('fay'), 'sms')$$);
select pg_temp.expect_true('a buyer who said no to email is not emailed',
  $$not pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('dee'), 'email')$$);
select pg_temp.expect_true('but still gets their tickets', $$pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('dee'), 'email', false)$$);
select pg_temp.expect_true('STOP ends texts', $$public.ticketing_sms_opt_out('(716) 555-0101') >= 1$$);
select pg_temp.expect_true('marketing and service texts alike',
  $$not pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('fay'), 'sms') and not pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('fay'), 'sms', false)$$);
insert into t select 'token', public.ticketing_unsubscribe_tokens_for(pg_temp.v('alpha')::uuid, array[pg_temp.v('gus')::uuid]) ->> pg_temp.v('gus');
select pg_temp.expect_true('every marketing email has the fan''s own unsubscribe token',
  $$char_length(pg_temp.v('token')) = 48
    and public.ticketing_unsubscribe_tokens_for(pg_temp.v('alpha')::uuid, array[pg_temp.v('gus')::uuid]) ->> pg_temp.v('gus') = pg_temp.v('token')$$);
select pg_temp.expect_true('the unsubscribe page names the promoter and changes nothing',
  $$public.ticketing_unsubscribe_info(pg_temp.v('token')) = '{"organizationName":"Alpha Events","unsubscribed":false}'::jsonb$$);
select pg_temp.expect_true('one click unsubscribes', $$(public.ticketing_unsubscribe(pg_temp.v('token')) ->> 'unsubscribed')::boolean$$);
select pg_temp.expect_true('from that promoter''s marketing email',
  $$not pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('gus'), 'email')$$);
select pg_temp.expect_true('not another promoter''s', $$pg_temp.reach(pg_temp.v('beta'), pg_temp.v('beta_gus'), 'email')$$);
select pg_temp.expect_true('a second click changes nothing',
  $$(public.ticketing_unsubscribe(pg_temp.v('token')) ->> 'unsubscribed')::boolean
    and (select count(*) = 1 from public.ticketing_consents where fan_id = pg_temp.v('gus')::uuid and source = 'unsubscribe_link')$$);
select pg_temp.expect_true('an unknown token does nothing', $$public.ticketing_unsubscribe('nope') is null$$);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('staff can''t sign a fan up for texts',
  format($q$select public.ticketing_set_fan_consent(%L::uuid, 'sms', 'granted')$q$, pg_temp.v('hal')), 'opt in to texts');
select pg_temp.expect_true('staff can turn email off',
  format($q$public.ticketing_set_fan_consent(%L::uuid, 'email', 'revoked') ->> 'state' = 'revoked'$q$, pg_temp.v('hal')));
reset role;
select pg_temp.expect_true('which stops marketing email', $$not pg_temp.reach(pg_temp.v('alpha'), pg_temp.v('hal'), 'email')$$);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another promoter can''t change Alpha''s fans',
  format($q$select public.ticketing_set_fan_consent(%L::uuid, 'email', 'revoked')$q$, pg_temp.v('fay')), 'access denied');
reset role;

-- ---------------------------------------------------------------------------------------------
-- The fan list and segments
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t select 'list', public.ticketing_query_fans('{}'::jsonb, 'spent', 100, 0, pg_temp.v('alpha')::uuid)::text;
select pg_temp.expect_true('every Alpha fan once (no Beta fans)',
  $$(pg_temp.v('list')::jsonb ->> 'total')::int = 4$$);
select pg_temp.expect_true('Fay: 2 events on three platforms, spend split, a no-show at the past event',
  $$(select r->>'eventsCount' = '2' and r->>'eventLinkSpentMinor' = '2249' and r->>'otherSpentMinor' = '5000'
        and r->>'noShowCount' = '1' and r->>'attendedCount' = '0' and r->'platforms' = '["eventbrite","eventlink","posh"]'::jsonb
        and r->>'firstSource' = 'eventlink' and r->>'smsState' = 'stopped' and r->>'emailState' = 'opted_in'
       from jsonb_array_elements(pg_temp.v('list')::jsonb -> 'rows') r where r->>'id' = pg_temp.v('fay'))$$);
select pg_temp.expect_true('Gus: Eventbrite, came, unsubscribed',
  $$(select r->>'attendedCount' = '1' and r->>'noShowCount' = '0' and r->>'otherSpentMinor' = '5000'
        and r->>'emailState' = 'unsubscribed' and r->>'smsState' = 'not_asked' and r->>'firstSource' = 'eventbrite'
       from jsonb_array_elements(pg_temp.v('list')::jsonb -> 'rows') r where r->>'id' = pg_temp.v('gus'))$$);
select pg_temp.expect_true('Hal came from the door',
  $$(select r->>'firstSource' = 'door' from jsonb_array_elements(pg_temp.v('list')::jsonb -> 'rows') r where r->>'id' = pg_temp.v('hal'))$$);
select pg_temp.expect_true('sorted by total spent', $$pg_temp.v('list')::jsonb -> 'rows' -> 0 ->> 'id' = pg_temp.v('fay')$$);
select pg_temp.expect_true('segment: 2+ events',
  $$(public.ticketing_query_fans('{"min_events":2}') -> 'rows' -> 0 ->> 'id') = pg_temp.v('fay')
    and (public.ticketing_query_fans('{"min_events":2}') ->> 'total')::int = 1$$);
select pg_temp.expect_true('segment: no-shows', $$(public.ticketing_query_fans('{"no_show":true}') ->> 'total')::int = 2$$);
select pg_temp.expect_true('segment: spent over $50 (both platforms count)',
  $$(public.ticketing_query_fans('{"min_spent_minor":5000}') ->> 'total')::int = 2$$);
select pg_temp.expect_true('segment: from Posh', $$(public.ticketing_query_fans('{"platforms":["posh"]}') ->> 'total')::int = 1$$);
select pg_temp.expect_true('segment: unsubscribed / emailable',
  $$(public.ticketing_query_fans('{"unsubscribed":true}') ->> 'total')::int = 2
    and (public.ticketing_query_fans('{"emailable":true}') ->> 'total')::int = 1$$);
select pg_temp.expect_true('search by phone digits in any format',
  $$(public.ticketing_query_fans('{"search":"716-555-0199"}') -> 'rows' -> 0 ->> 'id') = pg_temp.v('gus')$$);
select pg_temp.expect_error('a broken filter is refused', $$select public.ticketing_query_fans('{"min_events":"lots"}')$$, 'invalid filter');
select pg_temp.expect_true('a segment works as a campaign audience',
  $$(public.ticketing_preview_audience('{"kind":"segment","filter":{"no_show":true}}', 'both') ->> 'matched')::int = 2$$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error('door staff can''t open the fan list', $$select public.ticketing_query_fans('{}')$$, 'access denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another promoter can''t open Alpha''s list',
  format($q$select public.ticketing_query_fans('{}', 'spent', 100, 0, %L::uuid)$q$, pg_temp.v('alpha')), 'access denied');
select pg_temp.expect_true('their own list has only their fan', $$(public.ticketing_query_fans('{}') ->> 'total')::int = 1$$);
reset role;

-- A campaign to imported fans (no consent row to point at) schedules and sends to the right people.
insert into public.ticketing_campaigns(organization_id, name, channel, message, idempotency_key, created_by, audience_definition)
values (pg_temp.v('alpha')::uuid, 'Next show', 'email', 'See you there', 'camp-1', '00000000-0000-0000-0000-0000000000a1',
  '{"kind":"segment","filter":{}}');
insert into t select 'camp', id::text from public.ticketing_campaigns where idempotency_key = 'camp-1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('an email campaign to everyone reaches only those who may get it',
  format($q$(public.ticketing_schedule_campaign(%L::uuid, now()) ->> 'recipientCount')::int = 1$q$, pg_temp.v('camp')));
reset role;
select pg_temp.expect_true('the one recipient is Fay',
  $$(select bool_and(fan_id = pg_temp.v('fay')::uuid) from public.ticketing_campaign_recipients where campaign_id = pg_temp.v('camp')::uuid)$$);
select pg_temp.expect_true('someone who unsubscribes after scheduling is skipped at send time',
  $$public.ticketing_unsubscribe(public.ticketing_unsubscribe_tokens_for(pg_temp.v('alpha')::uuid, array[pg_temp.v('fay')::uuid]) ->> pg_temp.v('fay')) is not null$$);
select pg_temp.expect_true('(nobody left to send to)',
  $$jsonb_array_length(public.ticketing_campaign_dispatch_batch(pg_temp.v('camp')::uuid) -> 'recipients') = 0$$);
select pg_temp.expect_true('(marked skipped)',
  $$(select status = 'skipped' from public.ticketing_campaign_recipients where campaign_id = pg_temp.v('camp')::uuid)$$);

-- Saved segments
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('save a segment', $$public.ticketing_save_segment('Big spenders', '{"min_spent_minor":5000}') ->> 'name' = 'Big spenders'$$);
select pg_temp.expect_error('names are unique', $$select public.ticketing_save_segment('Big spenders', '{}')$$, 'already exists');
select pg_temp.expect_true('listed', $$jsonb_array_length(public.ticketing_list_segments()) = 1$$);
insert into t select 'seg', public.ticketing_list_segments() -> 0 ->> 'id';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_true('another promoter doesn''t see it', $$jsonb_array_length(public.ticketing_list_segments()) = 0$$);
select pg_temp.expect_true('or delete it', $$not public.ticketing_delete_segment(pg_temp.v('seg')::uuid)$$);
select pg_temp.expect_error('or rename it',
  $$select public.ticketing_save_segment('Mine now', '{}', pg_temp.v('seg')::uuid)$$, 'not found');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Profile and merging
-- ---------------------------------------------------------------------------------------------
-- A second "Fay Fan" record with the old phone typed another way (e.g. from before phones were tidied).
insert into public.ticketing_fans(organization_id, display_name) values (pg_temp.v('alpha')::uuid, 'Fay Fan');
insert into t select 'fay2', id::text from public.ticketing_fans where organization_id = pg_temp.v('alpha')::uuid
  and display_name = 'Fay Fan' and id <> pg_temp.v('fay')::uuid;
insert into public.ticketing_fan_identifiers(fan_id, organization_id, kind, normalized_value)
values (pg_temp.v('fay2')::uuid, pg_temp.v('alpha')::uuid, 'email', 'fay.old@example.test');
insert into t values ('fay2_order', pg_temp.order_for('o-fay2', pg_temp.v('ev2'), pg_temp.v('alpha'), 'online', 1000,
  'Fay Fan', 'fay.old@example.test', '')::text);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t select 'profile', public.ticketing_fan_profile(pg_temp.v('fay')::uuid)::text;
select pg_temp.expect_true('the profile lists each event with platform, tickets, spend and attendance',
  $$jsonb_array_length(pg_temp.v('profile')::jsonb -> 'events') = 2
    and (select e->'platforms' = '["posh"]'::jsonb and e->>'spentMinor' = '5000'
           from jsonb_array_elements(pg_temp.v('profile')::jsonb -> 'events') e where e->>'eventId' = pg_temp.v('ev2'))$$);
select pg_temp.expect_true('every email and phone, consent history, imported tickets',
  $$jsonb_array_length(pg_temp.v('profile')::jsonb -> 'identifiers') = 2
    and jsonb_array_length(pg_temp.v('profile')::jsonb -> 'imported') = 2
    and (pg_temp.v('profile')::jsonb -> 'consents' -> 0 ->> 'source') = 'unsubscribe_link'$$);
select pg_temp.expect_true('and suggests the other Fay Fan',
  $$(pg_temp.v('profile')::jsonb -> 'suggestions' -> 0 ->> 'fanId') = pg_temp.v('fay2')$$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another promoter can''t open the profile',
  format($q$select public.ticketing_fan_profile(%L::uuid)$q$, pg_temp.v('fay')), 'access denied');
select pg_temp.expect_error('or merge Alpha''s fans',
  format($q$select public.ticketing_merge_fans(%L::uuid, %L::uuid)$q$, pg_temp.v('fay'), pg_temp.v('fay2')), 'access denied');
select pg_temp.expect_error('or merge across promoters',
  format($q$select public.ticketing_merge_fans(%L::uuid, %L::uuid)$q$, pg_temp.v('beta_gus'), pg_temp.v('gus')), 'access denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('a manager merges the two Fays',
  format($q$public.ticketing_merge_fans(%L::uuid, %L::uuid) ->> 'fanId' = %L$q$, pg_temp.v('fay'), pg_temp.v('fay2'), pg_temp.v('fay')));
reset role;
select pg_temp.expect_true('the second record is gone and its order, tickets and email moved',
  $$not exists(select 1 from public.ticketing_fans where id = pg_temp.v('fay2')::uuid)
    and (select fan_id from public.ticketing_orders where id = pg_temp.v('fay2_order')::uuid) = pg_temp.v('fay')::uuid
    and (select bool_and(fan_id = pg_temp.v('fay')::uuid) from public.ticketing_tickets where order_id = pg_temp.v('fay2_order')::uuid)
    and pg_temp.fan_of(pg_temp.v('alpha'), 'email', 'fay.old@example.test') = pg_temp.v('fay')::uuid$$);
select pg_temp.expect_true('and it is in the audit log',
  $$exists(select 1 from public.ticketing_audit_events where action = 'ticketing.fans_merged' and subject_ref = pg_temp.v('fay'))$$);
insert into public.ticketing_fan_accounts(organization_id, auth_user_id, fan_id)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000b1', pg_temp.v('fay')::uuid),
       (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', pg_temp.v('hal')::uuid);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('two fans who each sign in are never merged',
  format($q$select public.ticketing_merge_fans(%L::uuid, %L::uuid)$q$, pg_temp.v('fay'), pg_temp.v('hal')), 'own sign-in');
select pg_temp.expect_error('only the platform owner sets the postal address',
  $$select public.ticketing_set_platform_postal_address('1 Main St')$$, 'access denied');
reset role;

-- ---------------------------------------------------------------------------------------------
-- A no-show counts an hour after the event ends
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('ended2h', public.ticketing_create_event('{"name":"Ended 2h ago","date":"2027-01-01"}'::jsonb) ->> 'eventId');
insert into t values ('ended30m', public.ticketing_create_event('{"name":"Ended 30m ago","date":"2027-01-01"}'::jsonb) ->> 'eventId');
reset role;
-- In UTC: doors 3 hours ago, show over 2 hours ago; and doors 2 hours ago, over 30 minutes ago.
update public.events set data = data || jsonb_build_object('timezone', 'UTC',
    'date', to_char(now() at time zone 'UTC' - interval '3 hours', 'YYYY-MM-DD'),
    'brief', jsonb_build_object('doors', to_char(now() at time zone 'UTC' - interval '3 hours', 'HH24:MI'),
                                'showEnd', to_char(now() at time zone 'UTC' - interval '2 hours', 'HH24:MI')))
 where id = pg_temp.v('ended2h');
update public.events set data = data || jsonb_build_object('timezone', 'UTC',
    'date', to_char(now() at time zone 'UTC' - interval '2 hours', 'YYYY-MM-DD'),
    'brief', jsonb_build_object('doors', to_char(now() at time zone 'UTC' - interval '2 hours', 'HH24:MI'),
                                'showEnd', to_char(now() at time zone 'UTC' - interval '30 minutes', 'HH24:MI')))
 where id = pg_temp.v('ended30m');
insert into t values ('late_order', pg_temp.order_for('o-late', pg_temp.v('ended2h'), pg_temp.v('alpha'), 'online', 1000,
  'Lou Late', 'lou@example.test', '')::text);
insert into t values ('soon_order', pg_temp.order_for('o-soon', pg_temp.v('ended30m'), pg_temp.v('alpha'), 'online', 1000,
  'Sam Soon', 'sam@example.test', '')::text);
select pg_temp.expect_true('an hour after the show ends, a ticket nobody scanned is a no-show',
  $$(select no_show_count = 1 from public.ticketing_fan_rows(pg_temp.v('alpha')::uuid,
      (select fan_id from public.ticketing_orders where id = pg_temp.v('late_order')::uuid)))$$);
select pg_temp.expect_true('half an hour after, not yet',
  $$(select no_show_count = 0 from public.ticketing_fan_rows(pg_temp.v('alpha')::uuid,
      (select fan_id from public.ticketing_orders where id = pg_temp.v('soon_order')::uuid)))$$);

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(coalesce(detail, ''), 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'fan checks failed'; end if;
end $$;
rollback;
