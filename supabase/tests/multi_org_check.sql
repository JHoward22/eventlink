-- Multi-organization checks for the EventLink schema. Runs in one transaction and rolls back.
-- Run against the local stack:  docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/multi_org_check.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', '{"display_name":"Bob"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fan@example.test', '{}', now(), now());

create temp table results(n serial, check_name text, ok boolean, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;

-- profiles come from the auth trigger
insert into results(check_name, ok, detail)
select 'profile created on signup', count(*) = 3, count(*)::text from public.profiles;

-- Alice and Bob each start an organization
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table ids as select (public.ticketing_create_organization('Alpha Events', 'alpha', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id')::uuid as alpha;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
alter table ids add column beta uuid;
update ids set beta = (public.ticketing_create_organization('Beta Nights', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id')::uuid;
reset role;

insert into results(check_name, ok, detail)
select 'ticketing settings seeded per org', count(*) = 2, count(*)::text from public.ticketing_settings;

-- slug rules
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  begin perform public.ticketing_create_organization('X', 'app', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}');
    insert into results(check_name, ok, detail) values ('reserved slug refused', false, 'accepted');
  exception when others then insert into results(check_name, ok, detail) values ('reserved slug refused', true, sqlerrm); end;
  begin perform public.ticketing_create_organization('X', 'beta', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}');
    insert into results(check_name, ok, detail) values ('taken slug refused', false, 'accepted');
  exception when others then insert into results(check_name, ok, detail) values ('taken slug refused', true, sqlerrm); end;
end $$;
insert into results(check_name, ok, detail)
select 'slug availability', public.organization_slug_available('gamma') and not public.organization_slug_available('alpha')
       and not public.organization_slug_available('scan'), '';

-- Alice works in Alpha only
insert into results(check_name, ok, detail)
select 'alice sees one org', jsonb_array_length(public.ticketing_my_orgs()) = 1, public.ticketing_my_orgs()::text;
insert into results(check_name, ok, detail)
select 'alice is manager of alpha', (public.ticketing_my_access() ->> 'level') = 'manager'
       and (public.ticketing_my_access() ->> 'organizationId')::uuid = (select alpha from ids),
       public.ticketing_my_access()::text;

create temp table ev(org text, id text);
grant all on ev to authenticated;
insert into ev select 'alpha', public.ticketing_create_event(
  '{"name":"Alpha Night","type":"Concert","date":"2027-03-01","venue":"The Hall","city":"Atlanta, GA","saveVenue":true,"brief":{"doors":"19:00","showStart":"20:00"}}'::jsonb) ->> 'eventId';

do $$ begin
  begin perform public.ticketing_create_event('{"name":"Sneaky"}'::jsonb, (select beta from ids));
    insert into results(check_name, ok, detail) values ('alice cannot create in beta', false, 'created');
  exception when others then insert into results(check_name, ok, detail) values ('alice cannot create in beta', true, sqlerrm); end;
end $$;
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into ev select 'beta', public.ticketing_create_event('{"name":"Beta Rave","type":"Nightlife","date":"2027-04-01"}'::jsonb) ->> 'eventId';
insert into results(check_name, ok, detail)
select 'bob sees only beta events', count(*) = 1 and bool_and(organization_id = (select beta from ids)), count(*)::text
  from public.ticketing_event_catalog;
insert into results(check_name, ok, detail)
select 'bob reads no alpha orgs/venues', (select count(*) from public.organizations) = 1 and (select count(*) from public.venues) = 0, '';
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into results(check_name, ok, detail)
select 'alice sees only alpha events', count(*) = 1 and bool_and(organization_id = (select alpha from ids)), count(*)::text
  from public.ticketing_event_catalog;
insert into results(check_name, ok, detail)
select 'event row and venue saved', (select count(*) from public.events) = 1 and (select count(*) from public.venues) = 1
       and (select venue_id is not null and venue_id::text = data->>'venueId' from public.events limit 1), '';
insert into results(check_name, ok, detail)
select 'event details in catalog', name = 'Alpha Night' and doors_time = '19:00' and city = 'Atlanta, GA', name || ' ' || coalesce(doors_time,'')
  from public.ticketing_event_catalog limit 1;
reset role;

-- Bob adds Alice to Beta as full-access staff: she now works in two organizations
insert into public.organization_memberships(organization_id, user_id, role, active, status)
select beta, '00000000-0000-0000-0000-0000000000a1', 'crew', true, 'active' from ids;
insert into public.ticketing_staff_access(organization_id, user_id, access_level, granted_by)
select beta, '00000000-0000-0000-0000-0000000000a1', 'full', '00000000-0000-0000-0000-0000000000b1' from ids;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into results(check_name, ok, detail)
select 'alice now sees two orgs', jsonb_array_length(public.ticketing_my_orgs()) = 2, '';
insert into results(check_name, ok, detail)
select 'my_access follows the chosen org', (public.ticketing_my_access((select beta from ids)) ->> 'level') = 'full'
       and (public.ticketing_my_access((select alpha from ids)) ->> 'level') = 'manager', '';
insert into results(check_name, ok, detail)
select 'default org is her own', (public.ticketing_my_access() ->> 'organizationId')::uuid = (select alpha from ids), '';
do $$ begin
  begin perform public.ticketing_create_event('{"name":"Staff try"}'::jsonb, (select beta from ids));
    insert into results(check_name, ok, detail) values ('full staff cannot create beta events', false, 'created');
  exception when others then insert into results(check_name, ok, detail) values ('full staff cannot create beta events', true, sqlerrm); end;
  begin perform public.ticketing_list_team((select beta from ids));
    insert into results(check_name, ok, detail) values ('staff cannot list beta team', false, 'listed');
  exception when others then insert into results(check_name, ok, detail) values ('staff cannot list beta team', true, sqlerrm); end;
end $$;
insert into results(check_name, ok, detail)
select 'alice lists alpha team', jsonb_array_length(public.ticketing_list_team((select alpha from ids))) = 1, '';
reset role;

-- A random fan: no staff data at all
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
insert into results(check_name, ok, detail)
select 'fan sees no staff data', (select count(*) from public.ticketing_event_catalog) = 0
       and (select count(*) from public.events) = 0 and (select count(*) from public.organizations) = 0
       and (public.ticketing_my_access() ->> 'level') = 'none', '';
insert into results(check_name, ok, detail)
select 'fan wallet empty without orders', count(*) = 0, '' from public.ticketing_fan_events();
reset role;

-- Public (signed out)
set local role anon;
insert into results(check_name, ok, detail)
select 'no cross-promoter list', count(*) = 0, count(*)::text from public.ticketing_public_catalog(null, null);
insert into results(check_name, ok, detail)
select 'promoter page header', (public.ticketing_public_organization('alpha') ->> 'name') = 'Alpha Events', '';
do $$ begin
  begin perform public.ticketing_my_orgs();
    insert into results(check_name, ok, detail) values ('anon cannot call staff functions', false, 'called');
  exception when insufficient_privilege then insert into results(check_name, ok, detail) values ('anon cannot call staff functions', true, sqlerrm); end;
  begin perform public.ticketing_claim_outbox(1);
    insert into results(check_name, ok, detail) values ('anon cannot claim outbox', false, 'called');
  exception when insufficient_privilege then insert into results(check_name, ok, detail) values ('anon cannot claim outbox', true, sqlerrm); end;
  begin perform 1 from public.ticketing_orders limit 1;
    insert into results(check_name, ok, detail) values ('anon cannot read orders', false, 'read');
  exception when insufficient_privilege then insert into results(check_name, ok, detail) values ('anon cannot read orders', true, sqlerrm); end;
end $$;
reset role;

-- Event link names are unique across organizations
update public.ticketing_events set public_slug = 'big-night' where event_id = (select id from ev where org = 'alpha');
do $$ begin
  begin update public.ticketing_events set public_slug = 'big-night' where event_id = (select id from ev where org = 'beta');
    insert into results(check_name, ok, detail) values ('event link unique across orgs', false, 'duplicate allowed');
  exception when unique_violation then insert into results(check_name, ok, detail) values ('event link unique across orgs', true, sqlerrm); end;
end $$;

-- Covert OS-only pieces are gone
insert into results(check_name, ok, detail)
select 'no Covert OS tables', not exists (select 1 from pg_tables where schemaname = 'public'
         and tablename in ('event_workspaces', 'channels', 'crew_contacts', 'member_permissions')), '';
insert into results(check_name, ok, detail)
select 'cron maintenance scheduled', exists (select 1 from cron.job where jobname = 'ticketing-maintenance'), '';

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(detail, 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'multi-organization checks failed'; end if;
end $$;
rollback;
