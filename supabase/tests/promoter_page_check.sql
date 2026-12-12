-- Each promoter's public page (/<slug>): their profile, their events and their events on other
-- platforms, never anyone else's. One transaction, rolled back.
--   docker exec -i supabase_db_eventlink psql -U postgres -d postgres -q < supabase/tests/promoter_page_check.sql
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
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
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
-- A published, on-sale event (as the event screen leaves it), dated relative to today.
create or replace function pg_temp.publish(p_event text, p_days integer) returns void language sql as $$
  update public.events set data = jsonb_set(data, '{date}', to_jsonb(to_char(now() + make_interval(days => p_days), 'YYYY-MM-DD')))
   where id = p_event;
  update public.ticketing_events set publication_status = 'published', policies_configured = true, listed = true
   where event_id = p_event;
  update public.ticketing_settings s set ticketing_enabled = true, public_sales_enabled = true
    from public.ticketing_events te where te.event_id = p_event and s.organization_id = te.organization_id;
$$;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', now(), '{"display_name":"Alice"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mo@example.test', now(), '{"display_name":"Mo"}', now(), now()),
       ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', now(), '{"display_name":"Bob"}', now(), now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t values ('alpha', public.ticketing_create_organization('Alpha Events', 'alpha-events', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('a_next', public.ticketing_create_event('{"name":"Alpha Next","date":"2030-01-01"}'::jsonb) ->> 'eventId');
insert into t values ('a_past', public.ticketing_create_event('{"name":"Alpha Past","date":"2030-01-01"}'::jsonb) ->> 'eventId');
insert into t values ('a_draft_past', public.ticketing_create_event('{"name":"Alpha Draft Past","date":"2030-01-01"}'::jsonb) ->> 'eventId');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t values ('beta', public.ticketing_create_organization('Beta Nights', 'beta-nights', null, '{"promoter_agreement":"2026-12-placeholder-v1","platform_terms":"2026-12-placeholder-v1"}') ->> 'id');
insert into t values ('b_next', public.ticketing_create_event('{"name":"Beta Next","date":"2030-01-01"}'::jsonb) ->> 'eventId');
insert into t values ('b_past', public.ticketing_create_event('{"name":"Beta Past","date":"2030-01-01"}'::jsonb) ->> 'eventId');
reset role;
select pg_temp.publish(pg_temp.v('a_next'), 10);
select pg_temp.publish(pg_temp.v('a_past'), -10);
select pg_temp.publish(pg_temp.v('b_next'), 10);
select pg_temp.publish(pg_temp.v('b_past'), -10);
update public.events set data = jsonb_set(data, '{date}', to_jsonb(to_char(now() - interval '5 days', 'YYYY-MM-DD')))
 where id = pg_temp.v('a_draft_past');
update public.ticketing_events set listed = true where event_id = pg_temp.v('a_draft_past');
-- Mo manages Alpha (not the owner).
insert into public.organization_memberships(organization_id, user_id, role, active, status)
values (pg_temp.v('alpha')::uuid, '00000000-0000-0000-0000-0000000000a2', 'manager_producer', true, 'active');

-- ---------------------------------------------------------------------------------------------
-- The profile
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_true('the owner sets a bio and links',
  format($q$public.update_organization(%L::uuid, '{"bio":"Wrestling and hip-hop in Buffalo.","links":[
    {"kind":"Instagram","url":"https://instagram.com/alpha"},{"kind":"website","url":"https://alpha.example"}]}') ->> 'bio'
    = 'Wrestling and hip-hop in Buffalo.'$q$, pg_temp.v('alpha')));
select pg_temp.expect_error('links must be https',
  format($q$select public.update_organization(%L::uuid, '{"links":[{"kind":"website","url":"http://alpha.example"}]}')$q$, pg_temp.v('alpha')),
  'https');
select pg_temp.expect_error('links must be a known kind',
  format($q$select public.update_organization(%L::uuid, '{"links":[{"kind":"myspace","url":"https://myspace.com/a"}]}')$q$, pg_temp.v('alpha')),
  'unknown link');
select pg_temp.expect_error('up to 6 links',
  format($q$select public.update_organization(%L::uuid, jsonb_build_object('links',
    (select jsonb_agg(jsonb_build_object('kind','website','url','https://a.example/' || g)) from generate_series(1, 7) g)))$q$,
    pg_temp.v('alpha')), 'up to 6');
select pg_temp.expect_error('a short bio',
  format($q$select public.update_organization(%L::uuid, jsonb_build_object('bio', repeat('x', 301)))$q$, pg_temp.v('alpha')),
  '300 characters');
select pg_temp.expect_error('a page address someone else has is refused',
  format($q$select public.update_organization(%L::uuid, '{"slug":"beta-nights"}')$q$, pg_temp.v('alpha')), 'not available');
select pg_temp.expect_error('and so is a reserved one',
  format($q$select public.update_organization(%L::uuid, '{"slug":"unsubscribe"}')$q$, pg_temp.v('alpha')), 'not available');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.expect_error('a manager can''t change the page profile (the owner does)',
  format($q$select public.update_organization(%L::uuid, '{"bio":"mine"}')$q$, pg_temp.v('alpha')), 'only the owner');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error('another promoter can''t change it',
  format($q$select public.update_organization(%L::uuid, '{"name":"Taken"}')$q$, pg_temp.v('alpha')), 'only the owner');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Events on other platforms (managers)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
insert into t values ('posh_next', public.ticketing_save_external_listing(jsonb_build_object('platform', 'posh',
  'title', 'Alpha on Posh', 'startsAt', now() + interval '5 days', 'venue', 'Town Ballroom', 'city', 'Buffalo',
  'ticketUrl', 'https://posh.vip/e/alpha'), pg_temp.v('alpha')::uuid) ->> 'id');
insert into t values ('eb', public.ticketing_save_external_listing(jsonb_build_object('platform', 'eventbrite',
  'title', 'Alpha on Eventbrite', 'startsAt', now() + interval '20 days', 'ticketUrl', 'https://www.eventbrite.com/e/123',
  'externalRef', '123'), pg_temp.v('alpha')::uuid) ->> 'id');
select pg_temp.expect_true('picking the same Eventbrite event again updates it',
  format($q$public.ticketing_save_external_listing(jsonb_build_object('platform', 'eventbrite', 'title', 'Alpha on Eventbrite (2)',
    'startsAt', now() + interval '20 days', 'ticketUrl', 'https://www.eventbrite.com/e/123', 'externalRef', '123'), %L::uuid) ->> 'id' = %L
    $q$, pg_temp.v('alpha'), pg_temp.v('eb')));
select public.ticketing_save_external_listing(jsonb_build_object('platform', 'other', 'title', 'Alpha last month',
  'startsAt', now() - interval '30 days', 'ticketUrl', 'https://tickets.example/last'), pg_temp.v('alpha')::uuid);
select public.ticketing_save_external_listing(jsonb_build_object('platform', 'other', 'title', 'Alpha last year',
  'startsAt', now() - interval '200 days', 'ticketUrl', 'https://tickets.example/old'), pg_temp.v('alpha')::uuid);
insert into t values ('hidden', public.ticketing_save_external_listing(jsonb_build_object('platform', 'posh',
  'title', 'Alpha secret', 'startsAt', now() + interval '3 days', 'ticketUrl', 'https://posh.vip/e/secret', 'hidden', true),
  pg_temp.v('alpha')::uuid) ->> 'id');
select pg_temp.expect_error('ticket links must be https',
  format($q$select public.ticketing_save_external_listing('{"platform":"posh","title":"X","startsAt":"2030-01-01T20:00:00Z","ticketUrl":"http://posh.vip/e/x"}', %L::uuid)$q$,
    pg_temp.v('alpha')), 'https');
select pg_temp.expect_error('or a javascript: link',
  format($q$select public.ticketing_save_external_listing('{"platform":"posh","title":"X","startsAt":"2030-01-01T20:00:00Z","ticketUrl":"javascript:alert(1)"}', %L::uuid)$q$,
    pg_temp.v('alpha')), 'https');
select pg_temp.expect_error('a date is needed',
  format($q$select public.ticketing_save_external_listing('{"platform":"posh","title":"X","startsAt":"soon","ticketUrl":"https://posh.vip/e/x"}', %L::uuid)$q$,
    pg_temp.v('alpha')), 'date');
select pg_temp.expect_true('managers see every listing, hidden ones too',
  format($q$jsonb_array_length(public.ticketing_list_external_listings(%L::uuid)) = 5$q$, pg_temp.v('alpha')));
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.ticketing_save_external_listing(jsonb_build_object('platform', 'posh', 'title', 'Beta on Posh',
  'startsAt', now() + interval '5 days', 'ticketUrl', 'https://posh.vip/e/beta'), pg_temp.v('beta')::uuid);
select pg_temp.expect_error('another promoter can''t list Alpha''s', format($q$select public.ticketing_list_external_listings(%L::uuid)$q$,
  pg_temp.v('alpha')), 'access denied');
select pg_temp.expect_error('or change one',
  format($q$select public.ticketing_save_external_listing(jsonb_build_object('id', %L, 'platform', 'posh', 'title', 'Hijacked',
    'startsAt', now(), 'ticketUrl', 'https://evil.example'), %L::uuid)$q$, pg_temp.v('posh_next'), pg_temp.v('beta')), 'not found');
select pg_temp.expect_true('or delete one', format($q$not public.ticketing_delete_external_listing(%L::uuid)$q$, pg_temp.v('posh_next')));
reset role;

-- ---------------------------------------------------------------------------------------------
-- The page, signed out
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.expect_true('a signed-out visitor can load the app (schema version)', $$public.get_ticketing_schema_version() >= 1$$);
select pg_temp.expect_true('the header: name, logo, bio and links',
  $$public.ticketing_public_organization('alpha-events') ->> 'name' = 'Alpha Events'
    and jsonb_array_length(public.ticketing_public_organization('alpha-events') -> 'links') = 2
    and public.ticketing_public_organization('alpha-events') -> 'links' -> 0 ->> 'kind' = 'instagram'$$);
select pg_temp.expect_true('EventLink events on sale: only Alpha''s (the page splits upcoming and past by date)',
  $$(select array_agg(name order by name) = array['Alpha Next', 'Alpha Past']
       from public.ticketing_public_catalog(null, 'alpha-events'))$$);
select pg_temp.expect_true('past EventLink events: only Alpha''s published ones (no draft)',
  $$(select array_agg(name) = array['Alpha Past'] from public.ticketing_public_archive(null, 'alpha-events'))$$);
select pg_temp.expect_true('other platforms: only Alpha''s visible ones, upcoming first, past for 90 days',
  $$(select array_agg(x ->> 'title') = array['Alpha on Posh', 'Alpha on Eventbrite (2)', 'Alpha last month']
       from jsonb_array_elements(public.ticketing_public_external_listings('alpha-events')) x)$$);
select pg_temp.expect_true('without internal fields',
  $$not (public.ticketing_public_external_listings('alpha-events') -> 0 ? 'hidden')
    and not (public.ticketing_public_external_listings('alpha-events') -> 0 ? 'externalRef')$$);
select pg_temp.expect_true('Beta''s page shows only Beta',
  $$(select array_agg(name order by name) = array['Beta Next', 'Beta Past'] from public.ticketing_public_catalog(null, 'beta-nights'))
    and (select array_agg(x ->> 'title') = array['Beta on Posh']
           from jsonb_array_elements(public.ticketing_public_external_listings('beta-nights')) x)$$);
select pg_temp.expect_true('an unknown address shows nothing',
  $$not exists(select 1 from public.ticketing_public_catalog(null, 'nobody-here'))
    and not exists(select 1 from public.ticketing_public_archive(null, 'nobody-here'))
    and public.ticketing_public_external_listings('nobody-here') = '[]'::jsonb
    and public.ticketing_public_organization('nobody-here') is null$$);
select pg_temp.expect_true('and no address shows nothing (no cross-promoter list)',
  $$not exists(select 1 from public.ticketing_public_catalog(null, null))
    and not exists(select 1 from public.ticketing_public_archive(null, null))
    and public.ticketing_public_external_listings(null) = '[]'::jsonb$$);
select pg_temp.expect_error('signed out, nobody can manage listings',
  $$select public.ticketing_list_external_listings()$$, 'permission denied');
reset role;

select n, case when ok then 'PASS' else 'FAIL' end as result, check_name, left(coalesce(detail, ''), 90) as detail from results order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' as summary from results;
do $$ begin
  if exists(select 1 from results where not ok) then raise exception 'promoter page checks failed'; end if;
end $$;
rollback;
