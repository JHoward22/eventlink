-- One door for EventLink, Eventbrite and Posh tickets, and the scan log. One transaction, rolled back.
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/door_check.sql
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
-- A door scan as the edge function makes it (device signature already checked there).
create or replace function pg_temp.scan(p_event text, p_code text, p_ticket uuid, p_external uuid, p_device text, p_actor text,
  p_method text default 'scan') returns jsonb language sql as $$
  select public.ticketing_accept_door_scan(p_event, p_code, p_ticket, p_external, p_device::uuid, p_actor::uuid,
    gen_random_uuid()::text, now(), false, p_method)
$$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', now(), '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', now(), '{"display_name":"Bob"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dre@example.test', now(), '{"display_name":"Dre"}', now(), now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('alpha', public.ticketing_create_organization('Alpha Events', 'alpha', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('ev', public.ticketing_create_event('{"name":"Alpha Night","date":"2027-03-01"}'::jsonb) ->> 'eventId');
insert into t values ('ev2', public.ticketing_create_event('{"name":"Alpha Later","date":"2027-04-01"}'::jsonb) ->> 'eventId');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t values ('beta', public.ticketing_create_organization('Beta Nights', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('bev', public.ticketing_create_event('{"name":"Beta Night","date":"2027-03-01"}'::jsonb) ->> 'eventId');
reset role;

-- Door staff Dre at Alpha; devices for Alice, Dre and Bob.
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'crew', true, 'active');
insert into public.ticketing_staff_access(organization_id, user_id, access_level, granted_by)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'door', '00000000-0000-0000-0000-0000000000a1');
with d as (insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000d1', 'Door 1', '{}') returning id)
insert into t select 'dre_device', id::text from d;
with d as (insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (pg_temp.v('beta')::uuid, '00000000-0000-0000-0000-0000000000b1', 'Beta door', '{}') returning id)
insert into t select 'bob_device', id::text from d;

-- An EventLink ticket for the manual check-in.
do $$
declare prod uuid; ord uuid; item uuid; tick uuid;
begin
  insert into public.ticketing_products(event_id, organization_id, name, product_kind, price_minor, status)
  values (pg_temp.v('ev'), pg_temp.v('alpha')::uuid, 'GA', 'admission', 2000, 'on_sale') returning id into prod;
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status, payment_status, currency,
    subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot)
  values (pg_temp.v('ev'), pg_temp.v('alpha')::uuid, 'door-order-1', 'online', 'confirmed', 'paid', 'USD', 2000, 2249,
    '{"name":"Fay Fan","email":"fay@example.test","buyerTermsVersion":"2026-12-placeholder-v1"}', '{}') returning id into ord;
  insert into public.ticketing_order_items(order_id, product_id, product_snapshot, quantity, admissions, unit_price_minor, line_total_minor)
  values (ord, prod, '{"name":"GA"}', 1, 1, 2000, 2000) returning id into item;
  insert into public.ticketing_tickets(order_id, order_item_id, event_id, admission_number, attendee_name)
  values (ord, item, pg_temp.v('ev'), 1, 'Fay Fan') returning id into tick;
  insert into t values ('ticket', tick::text);
  -- And one of Beta's, which must never surface at Alpha's door.
  insert into public.ticketing_products(event_id, organization_id, name, product_kind, price_minor, status)
  values (pg_temp.v('bev'), pg_temp.v('beta')::uuid, 'GA', 'admission', 2000, 'on_sale') returning id into prod;
  insert into public.ticketing_orders(event_id, organization_id, idempotency_key, channel, status, payment_status, currency,
    subtotal_minor, total_minor, purchaser_snapshot, policy_snapshot)
  values (pg_temp.v('bev'), pg_temp.v('beta')::uuid, 'door-order-b', 'online', 'confirmed', 'paid', 'USD', 2000, 2249,
    '{"name":"Bea Private","email":"bea@example.test","buyerTermsVersion":"2026-12-placeholder-v1"}', '{}') returning id into ord;
  insert into public.ticketing_order_items(order_id, product_id, product_snapshot, quantity, admissions, unit_price_minor, line_total_minor)
  values (ord, prod, '{"name":"GA"}', 1, 1, 2000, 2000) returning id into item;
  insert into public.ticketing_tickets(order_id, order_item_id, event_id, admission_number, attendee_name)
  values (ord, item, pg_temp.v('bev'), 1, 'Bea Private') returning id into tick;
  insert into t values ('beta_ticket', tick::text);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Imports (managers only; a re-import never duplicates)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('Eventbrite attendees import',
  format($q$public.ticketing_import_external_tickets(%L, 'eventbrite', '[
    {"externalAttendeeRef":"eb-1","externalOrderRef":"EB-ORD-1","barcode":"1112223334445556667","holderName":"Kai Eb","ticketType":"GA","admissions":1,"status":"valid"},
    {"externalAttendeeRef":"eb-2","externalOrderRef":"EB-ORD-2","barcode":"9998887776665554443","holderName":"Ray Refund","admissions":1,"status":"refunded"}
  ]'::jsonb, 'eventbrite:123') ->> 'added' = '2'$q$, pg_temp.v('ev')));
select pg_temp.expect_true('Posh guest list imports (an order of 3)',
  format($q$public.ticketing_import_external_tickets(%L, 'posh', '[
    {"externalAttendeeRef":"P-100","externalOrderRef":"P-100","holderName":"Posh Party","admissions":3,"status":"valid"}
  ]'::jsonb, 'posh.csv') ->> 'added' = '1'$q$, pg_temp.v('ev')));
select pg_temp.expect_true('re-import updates and never duplicates',
  format($q$(public.ticketing_import_external_tickets(%L, 'eventbrite', '[
    {"externalAttendeeRef":"eb-1","externalOrderRef":"EB-ORD-1","barcode":"1112223334445556667","holderName":"Kai Eventbrite","admissions":1}
  ]'::jsonb, 'eventbrite:123') ->> 'updated')::int = 1$q$, pg_temp.v('ev')));
select pg_temp.expect_true('three imported tickets on the event',
  format($q$jsonb_array_length(public.ticketing_list_external_tickets(%L)) = 3$q$, pg_temp.v('ev')));
insert into t select 'posh', id::text from public.ticketing_external_tickets where external_attendee_ref = 'P-100';
insert into t select 'eb1', id::text from public.ticketing_external_tickets where external_attendee_ref = 'eb-1';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another organization can''t import into the event',
  format($q$select public.ticketing_import_external_tickets(%L, 'posh', '[{"externalAttendeeRef":"X"}]'::jsonb, 'x')$q$, pg_temp.v('ev')),
  'access denied');
select pg_temp.expect_error('another organization can''t list its guests',
  format($q$select public.ticketing_list_external_tickets(%L)$q$, pg_temp.v('ev')), 'access denied');
select pg_temp.expect_true('nor read its imported rows', $$(select count(*) from public.ticketing_external_tickets) = 0$$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_error('door staff can''t import (managers do)',
  format($q$select public.ticketing_import_external_tickets(%L, 'posh', '[{"externalAttendeeRef":"X"}]'::jsonb, 'x')$q$, pg_temp.v('ev')),
  'access denied');
select pg_temp.expect_true('door staff see the guest list for their door',
  format($q$jsonb_array_length(public.ticketing_list_external_tickets(%L)) = 3$q$, pg_temp.v('ev')));
reset role;

-- ---------------------------------------------------------------------------------------------
-- The door
-- ---------------------------------------------------------------------------------------------
select pg_temp.expect_true('an Eventbrite barcode is admitted',
  format($q$pg_temp.scan(%L, '1112223334445556667', null, null, %L, '00000000-0000-0000-0000-0000000000d1') ->> 'result' = 'accepted'$q$,
         pg_temp.v('ev'), pg_temp.v('dre_device')));
select pg_temp.expect_true('a QR that contains the barcode matches too, and is a duplicate now',
  format($q$pg_temp.scan(%L, 'EB:1112223334445556667:x', null, null, %L, '00000000-0000-0000-0000-0000000000d1') ->> 'result' = 'duplicate'$q$,
         pg_temp.v('ev'), pg_temp.v('dre_device')));
select pg_temp.expect_true('the result says it''s Eventbrite, with the order number',
  format($q$(select platform = 'eventbrite' and external_order_ref = 'EB-ORD-1' from public.ticketing_scan_events
             where external_ticket_id = %L::uuid order by received_at limit 1)$q$, pg_temp.v('eb1')));
select pg_temp.expect_true('a refunded Eventbrite ticket is refused',
  format($q$pg_temp.scan(%L, '9998887776665554443', null, null, %L, '00000000-0000-0000-0000-0000000000d1') ->> 'result' = 'revoked'$q$,
         pg_temp.v('ev'), pg_temp.v('dre_device')));
select pg_temp.expect_true('a Posh order of 3 lets in 3 people by name (manual)',
  format($q$pg_temp.scan(%1$L, null, null, %2$L::uuid, %3$L, '00000000-0000-0000-0000-0000000000d1', 'manual') ->> 'result' = 'accepted'
    and pg_temp.scan(%1$L, null, null, %2$L::uuid, %3$L, '00000000-0000-0000-0000-0000000000d1', 'manual') ->> 'result' = 'accepted'
    and pg_temp.scan(%1$L, null, null, %2$L::uuid, %3$L, '00000000-0000-0000-0000-0000000000d1', 'manual') ->> 'result' = 'accepted'$q$,
         pg_temp.v('ev'), pg_temp.v('posh'), pg_temp.v('dre_device')));
select pg_temp.expect_true('the 4th person on that order is a duplicate',
  format($q$pg_temp.scan(%L, null, null, %L::uuid, %L, '00000000-0000-0000-0000-0000000000d1', 'manual') ->> 'result' = 'duplicate'$q$,
         pg_temp.v('ev'), pg_temp.v('posh'), pg_temp.v('dre_device')));
select pg_temp.expect_true('the offline manifest carries a hash of the barcode, never the barcode',
  format($q$(select x->>'barcodeHash' = encode(sha256(convert_to('1112223334445556667', 'UTF8')), 'hex')
      and x::text not like '%%1112223334445556667%%' and (x->>'admissionsLeft')::int = 0
      from jsonb_array_elements(public.ticketing_external_manifest(%L)) x where x->>'platform' = 'eventbrite' and x->>'status' = 'valid')$q$,
         pg_temp.v('ev')));
select pg_temp.expect_true('an undo frees one admission',
  format($q$public.ticketing_reverse_external_scan(%L::uuid, %L::uuid, '00000000-0000-0000-0000-0000000000d1', gen_random_uuid()::text, now()) ->> 'result' = 'reversed'$q$,
         pg_temp.v('posh'), pg_temp.v('dre_device')));
select pg_temp.expect_true('so the next person gets in', format($q$public.ticketing_external_admitted(%L::uuid) = 2$q$, pg_temp.v('posh')));
select pg_temp.expect_true('a QR nobody knows (a Posh code) is logged as evidence',
  format($q$pg_temp.scan(%L, 'https://posh.vip/t/abc123', null, null, %L, '00000000-0000-0000-0000-0000000000d1') ->> 'platform' = 'unknown'$q$,
         pg_temp.v('ev'), pg_temp.v('dre_device')));
select pg_temp.expect_true('with the code kept',
  $$(select result = 'invalid' and scanned_code = 'https://posh.vip/t/abc123' from public.ticketing_scan_events where platform = 'unknown')$$);
select pg_temp.expect_true('an EventLink ticket can be checked in by name (manual) in production',
  format($q$pg_temp.scan(%L, null, %L::uuid, null, %L, '00000000-0000-0000-0000-0000000000d1', 'manual') ->> 'result' = 'accepted'$q$,
         pg_temp.v('ev'), pg_temp.v('ticket'), pg_temp.v('dre_device')));
select pg_temp.expect_true('and only once',
  format($q$pg_temp.scan(%L, null, %L::uuid, null, %L, '00000000-0000-0000-0000-0000000000d1', 'manual') ->> 'result' = 'duplicate'$q$,
         pg_temp.v('ev'), pg_temp.v('ticket'), pg_temp.v('dre_device')));
select pg_temp.expect_true('a ticket for another of the promoter''s events is the wrong event',
  format($q$pg_temp.scan(%L, '1112223334445556667', null, null, %L, '00000000-0000-0000-0000-0000000000d1') ->> 'result' = 'wrong_event'$q$,
         pg_temp.v('ev2'), pg_temp.v('dre_device')));
select pg_temp.expect_true('another promoter''s EventLink ticket is the wrong event, with nothing about it returned',
  format($q$(select x->>'result' = 'wrong_event' and x->>'ticketId' is null and x->>'platform' = 'unknown'
      from (select pg_temp.scan(%L, null, %L::uuid, null, %L, '00000000-0000-0000-0000-0000000000d1') x) s)$q$,
         pg_temp.v('ev'), pg_temp.v('beta_ticket'), pg_temp.v('dre_device')));
select pg_temp.expect_true('or kept in this door''s log',
  format($q$not exists(select 1 from public.ticketing_scan_events where ticket_id = %L::uuid)$q$, pg_temp.v('beta_ticket')));
select pg_temp.expect_error('and staff can''t pick it from the guest list',
  format($q$select pg_temp.scan(%L, null, %L::uuid, null, %L, '00000000-0000-0000-0000-0000000000d1', 'manual')$q$,
         pg_temp.v('ev'), pg_temp.v('beta_ticket'), pg_temp.v('dre_device')), 'ticket not found');
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cy@example.test', now(), '{"display_name":"Cy"}', now(), now());
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000c1', 'crew', true, 'active');
with d as (insert into public.ticketing_scanner_devices(organization_id, user_id, name, public_key_jwk)
  values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000c1', 'Cy phone', '{}') returning id)
insert into t select 'cy_device', id::text from d;
select pg_temp.expect_error('crew without door access can''t check anyone in by name',
  format($q$select pg_temp.scan(%L, null, %L::uuid, null, %L, '00000000-0000-0000-0000-0000000000c1', 'manual')$q$,
         pg_temp.v('ev'), pg_temp.v('ticket'), pg_temp.v('cy_device')), 'not assigned');
select pg_temp.expect_error('another organization''s device can''t scan this door',
  format($q$select pg_temp.scan(%L, '1112223334445556667', null, null, %L, '00000000-0000-0000-0000-0000000000b1')$q$,
         pg_temp.v('ev'), pg_temp.v('bob_device')), 'not enrolled');
select pg_temp.expect_error('another organization''s guest can''t be picked at this door',
  format($q$select pg_temp.scan(%L, null, null, %L::uuid, %L, '00000000-0000-0000-0000-0000000000b1', 'manual')$q$,
         pg_temp.v('bev'), pg_temp.v('posh'), pg_temp.v('bob_device')), 'ticket not found');
select pg_temp.expect_true('a scan replayed with the same reference isn''t counted twice',
  format($q$(select (public.ticketing_accept_door_scan(%1$L, '1112223334445556667', null, null, %2$L::uuid,
      '00000000-0000-0000-0000-0000000000d1', 'replay-1', now(), true, 'scan') ->> 'result') = 'duplicate')
    and (public.ticketing_accept_door_scan(%1$L, '1112223334445556667', null, null, %2$L::uuid,
      '00000000-0000-0000-0000-0000000000d1', 'replay-1', now(), true, 'scan') ->> 'idempotent')::boolean$q$,
         pg_temp.v('ev'), pg_temp.v('dre_device')));

-- ---------------------------------------------------------------------------------------------
-- The scan log and evidence
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_true('the scan log lists every platform with staff and device',
  format($q$(select count(distinct x->>'platform') = 4 and bool_and(x->>'staff' = 'Dre' and x->>'device' = 'Door 1')
      from jsonb_array_elements(public.ticketing_scan_log(%L)) x)$q$, pg_temp.v('ev')));
select pg_temp.expect_true('and filters by platform',
  format($q$(select bool_and(x->>'platform' = 'posh') and count(*) = 5 from jsonb_array_elements(public.ticketing_scan_log(%L, 200, 0, 'posh')) x)$q$,
         pg_temp.v('ev')));
select pg_temp.expect_error('door staff can''t open order evidence (managers do)',
  format($q$select public.ticketing_order_evidence(null, %L::uuid)$q$, pg_temp.v('posh')), 'access denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('the evidence sheet has the order and every scan',
  format($q$public.ticketing_order_evidence(null, %1$L::uuid) ->> 'orderRef' = 'P-100'
    and jsonb_array_length(public.ticketing_order_evidence(null, %1$L::uuid) -> 'scans') = 5$q$, pg_temp.v('posh')));
select pg_temp.expect_true('EventLink tickets have evidence too',
  format($q$public.ticketing_order_evidence(%L::uuid, null) ->> 'holderName' = 'Fay Fan'$q$, pg_temp.v('ticket')));
select pg_temp.expect_true('the Posh capture address is the organization''s own and stable',
  $$public.ticketing_capture_token() = public.ticketing_capture_token() and char_length(public.ticketing_capture_token()) = 48$$);
insert into t select 'token', public.ticketing_capture_token();
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another organization can''t read the scan log',
  format($q$select public.ticketing_scan_log(%L)$q$, pg_temp.v('ev')), 'access denied');
select pg_temp.expect_error('or the evidence',
  format($q$select public.ticketing_order_evidence(null, %L::uuid)$q$, pg_temp.v('posh')), 'access denied');
select pg_temp.expect_true('Beta''s capture address is different from Alpha''s',
  $$public.ticketing_capture_token() <> pg_temp.v('token')$$);
reset role;

-- Posh capture: records what arrives, for the right organization, nothing else.
select pg_temp.expect_true('a payload to Alpha''s address is recorded for Alpha',
  $$public.ticketing_record_capture(pg_temp.v('token'), 'posh', '{"type":"new_order","order":{"id":"P-200"}}', '{}')$$);
select pg_temp.expect_true('an unknown address records nothing', $$not public.ticketing_record_capture('nope', 'posh', '{}', '{}')$$);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('Alpha sees the captured payload', $$public.ticketing_list_captures() -> 0 -> 'payload' -> 'order' ->> 'id' = 'P-200'$$);
reset role;

-- ---------------------------------------------------------------------------------------------
-- Attendance report
-- ---------------------------------------------------------------------------------------------
update public.events set data = jsonb_set(data, '{date}', to_jsonb(to_char(now() - interval '2 days', 'YYYY-MM-DD')))
 where id = pg_temp.v('ev');
select pg_temp.expect_true('a report is queued for an event that ended', $$public.ticketing_enqueue_attendance_reports() >= 1$$);
select pg_temp.expect_true('only once', $$public.ticketing_enqueue_attendance_reports() = 0$$);
select pg_temp.expect_true('the report job is for that event',
  $$(select count(*) = 1 from public.ticketing_outbox_jobs where job_kind = 'attendance_report' and event_id = pg_temp.v('ev'))$$);
select pg_temp.expect_true('it goes to the owners and lists everyone let in, by platform',
  $$public.ticketing_attendance_report(pg_temp.v('ev')) -> 'recipients' = '["alice@example.test"]'::jsonb
    and (select count(*) = 4 and count(*) filter (where x->>'platform' = 'posh') = 2
           from jsonb_array_elements(public.ticketing_attendance_report(pg_temp.v('ev')) -> 'admitted') x)$$);

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(coalesce(detail, ''), 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'door checks failed'; end if;
end $$;
rollback;
