-- Phase 6: one fan list per organization across EventLink, Eventbrite and Posh.
--
-- Decisions (2026-12-11):
--   * Same person = same email, else same phone (formatting ignored, US +1 assumed). Two existing
--     fans are never joined automatically; managers merge by hand (ticketing_merge_fans).
--   * Texting: only after the fan ticked "Text me" at checkout or replied START. STOP always wins.
--   * Marketing email: anyone with an email who hasn't declined or unsubscribed, including imported
--     guests; every marketing email carries a one-click unsubscribe (per organization).
--   * Spend: amounts Eventbrite/Posh report are imported; EventLink and other-platform spend are
--     kept apart and added up for "spent over $X".

-- ---------------------------------------------------------------------------------------------
-- Phones and emails in one form
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_normalize_phone(p_phone text)
returns text language sql immutable set search_path = public as $$
  select case
    when d ~ '^\d{10}$' then '+1' || d
    when d ~ '^1\d{10}$' then '+' || d
    when char_length(d) between 8 and 15 then '+' || d
    else null
  end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) x
$$;

create or replace function public.ticketing_fan_identifier_normalize()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.kind = 'email' then
    new.normalized_value := lower(trim(new.normalized_value));
  elsif new.kind = 'phone' then
    new.normalized_value := coalesce(public.ticketing_normalize_phone(new.normalized_value), trim(new.normalized_value));
  end if;
  return new;
end $$;

drop trigger if exists ticketing_fan_identifier_normalize on public.ticketing_fan_identifiers;
create trigger ticketing_fan_identifier_normalize before insert or update of normalized_value
  on public.ticketing_fan_identifiers for each row execute function public.ticketing_fan_identifier_normalize();

-- Existing phones, oldest first. A number another fan already holds stays as typed (a merge suggestion).
do $$
declare r record; v text;
begin
  for r in select id, organization_id, normalized_value from public.ticketing_fan_identifiers
            where kind = 'phone' order by created_at, id loop
    v := public.ticketing_normalize_phone(r.normalized_value);
    if v is null or v = r.normalized_value then continue; end if;
    if exists(select 1 from public.ticketing_fan_identifiers i
               where i.organization_id = r.organization_id and i.kind = 'phone' and i.normalized_value = v) then
      continue;
    end if;
    update public.ticketing_fan_identifiers set normalized_value = v where id = r.id;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Finding (or making) the fan for a name, email and phone
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_link_fan(p_org uuid, p_name text, p_email text, p_phone text)
returns uuid language plpgsql security definer set search_path = public as $$
declare email text := nullif(lower(trim(coalesce(p_email, ''))), '');
        phone text := public.ticketing_normalize_phone(p_phone);
        by_email uuid; by_phone uuid; fan uuid; name text := left(trim(coalesce(p_name, '')), 160);
begin
  if email is not null and (char_length(email) > 320 or email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then email := null; end if;
  if p_org is null or (email is null and phone is null) then return null; end if;
  -- One linker at a time per organization, so two imports can't both create the same person.
  perform pg_advisory_xact_lock(hashtextextended('ticketing-fan-link:' || p_org::text, 0));
  if email is not null then
    select i.fan_id into by_email from public.ticketing_fan_identifiers i
     where i.organization_id = p_org and i.kind = 'email' and i.normalized_value = email;
  end if;
  if phone is not null then
    select i.fan_id into by_phone from public.ticketing_fan_identifiers i
     where i.organization_id = p_org and i.kind = 'phone' and i.normalized_value = phone;
  end if;
  fan := coalesce(by_email, by_phone);
  if fan is null then
    insert into public.ticketing_fans(organization_id, display_name) values (p_org, name) returning id into fan;
  elsif name <> '' then
    update public.ticketing_fans set display_name = name, updated_at = now() where id = fan and display_name = '';
  end if;
  -- Add what the fan is missing, only where nobody else holds it (never joins two fans).
  if email is not null and by_email is null then
    insert into public.ticketing_fan_identifiers(fan_id, organization_id, kind, normalized_value)
    values (fan, p_org, 'email', email) on conflict do nothing;
  end if;
  if phone is not null and by_phone is null then
    insert into public.ticketing_fan_identifiers(fan_id, organization_id, kind, normalized_value)
    values (fan, p_org, 'phone', phone) on conflict do nothing;
  end if;
  return fan;
end $$;

-- Door and comp sales (no checkout) belong to a fan too; their tickets follow the order.
create or replace function public.ticketing_order_link_fan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.fan_id is null and jsonb_typeof(new.purchaser_snapshot) = 'object' then
    new.fan_id := public.ticketing_link_fan(new.organization_id, new.purchaser_snapshot->>'name',
      new.purchaser_snapshot->>'email', new.purchaser_snapshot->>'phone');
  end if;
  return new;
end $$;

drop trigger if exists ticketing_order_link_fan on public.ticketing_orders;
create trigger ticketing_order_link_fan before insert on public.ticketing_orders
  for each row execute function public.ticketing_order_link_fan();

create or replace function public.ticketing_ticket_fan_from_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.fan_id is null then
    select o.fan_id into new.fan_id from public.ticketing_orders o where o.id = new.order_id;
  end if;
  return new;
end $$;

drop trigger if exists ticketing_ticket_fan_from_order on public.ticketing_tickets;
create trigger ticketing_ticket_fan_from_order before insert on public.ticketing_tickets
  for each row execute function public.ticketing_ticket_fan_from_order();

do $$
declare o record; fan uuid;
begin
  for o in select id, organization_id, purchaser_snapshot from public.ticketing_orders
            where fan_id is null and jsonb_typeof(purchaser_snapshot) = 'object' order by created_at loop
    fan := public.ticketing_link_fan(o.organization_id, o.purchaser_snapshot->>'name',
      o.purchaser_snapshot->>'email', o.purchaser_snapshot->>'phone');
    if fan is not null then
      update public.ticketing_orders set fan_id = fan where id = o.id;
      update public.ticketing_tickets set fan_id = fan where order_id = o.id and fan_id is null;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Imported guests become fans, with what they paid on the other platform
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_external_tickets
  add column if not exists fan_id uuid references public.ticketing_fans(id) on delete set null,
  add column if not exists amount_minor bigint,
  add column if not exists currency character(3);
alter table public.ticketing_external_tickets drop constraint if exists ticketing_external_tickets_amount_check;
alter table public.ticketing_external_tickets add constraint ticketing_external_tickets_amount_check
  check ((amount_minor is null or amount_minor between 0 and 100000000)
     and (currency is null or currency ~ '^[A-Z]{3}$'));
create index if not exists ticketing_external_tickets_fan_idx on public.ticketing_external_tickets(fan_id)
  where fan_id is not null;

create or replace function public.ticketing_import_external_tickets(p_event text, p_platform text, p_rows jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.ticketing_events%rowtype; row jsonb; added integer := 0; updated integer := 0; unchanged integer := 0;
        before public.ticketing_external_tickets%rowtype; saved public.ticketing_external_tickets%rowtype;
        ref text; status text; admissions integer; amount bigint; cur text; fan uuid;
begin
  select * into e from public.ticketing_events where event_id = p_event;
  if e.event_id is null or not public.ticketing_has_capability(e.organization_id, 'ticketing.manage') then
    raise exception 'Access denied';
  end if;
  if p_platform not in ('eventbrite', 'posh') then raise exception 'Unsupported platform'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Invalid import'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Import up to 20,000 tickets at a time'; end if;
  for row in select value from jsonb_array_elements(p_rows) loop
    ref := left(trim(coalesce(row->>'externalAttendeeRef', '')), 200);
    if ref = '' then continue; end if;
    status := coalesce(nullif(row->>'status', ''), 'valid');
    if status not in ('valid', 'cancelled', 'refunded') then status := 'valid'; end if;
    admissions := greatest(1, least(100, coalesce((row->>'admissions')::integer, 1)));
    amount := case when jsonb_typeof(row->'amountMinor') = 'number'
                    and (row->>'amountMinor')::numeric between 0 and 100000000
                   then round((row->>'amountMinor')::numeric)::bigint end;
    cur := case when amount is not null then upper(coalesce(nullif(row->>'currency', ''), 'USD')) end;
    if cur is not null and cur !~ '^[A-Z]{3}$' then cur := 'USD'; end if;
    select * into before from public.ticketing_external_tickets
     where event_id = p_event and platform = p_platform and external_attendee_ref = ref;
    insert into public.ticketing_external_tickets(organization_id, event_id, platform, external_event_ref, external_order_ref,
      external_attendee_ref, barcode, holder_name, email, phone, ticket_type, admissions, status, source, amount_minor, currency)
    values (e.organization_id, p_event, p_platform, left(coalesce(row->>'externalEventRef', ''), 200),
      left(coalesce(row->>'externalOrderRef', ''), 200), ref, nullif(left(trim(coalesce(row->>'barcode', '')), 200), ''),
      left(trim(coalesce(row->>'holderName', '')), 300), left(lower(trim(coalesce(row->>'email', ''))), 320),
      left(trim(coalesce(row->>'phone', '')), 50), left(coalesce(row->>'ticketType', ''), 200), admissions, status,
      left(coalesce(p_source, ''), 200), amount, cur)
    on conflict (event_id, platform, external_attendee_ref) do update set
      external_event_ref = excluded.external_event_ref, external_order_ref = excluded.external_order_ref,
      barcode = excluded.barcode, holder_name = excluded.holder_name, email = excluded.email, phone = excluded.phone,
      ticket_type = excluded.ticket_type, admissions = excluded.admissions, status = excluded.status,
      source = excluded.source, amount_minor = coalesce(excluded.amount_minor, ticketing_external_tickets.amount_minor),
      currency = coalesce(excluded.currency, ticketing_external_tickets.currency), updated_at = now()
    returning * into saved;
    -- The same person across platforms: one fan (email first, then phone). A re-import keeps the link.
    fan := public.ticketing_link_fan(e.organization_id, saved.holder_name, saved.email, saved.phone);
    if fan is not null and saved.fan_id is distinct from fan and saved.fan_id is null then
      update public.ticketing_external_tickets set fan_id = fan where id = saved.id;
    end if;
    if before.id is null then added := added + 1;
    elsif before.holder_name is distinct from saved.holder_name or before.status is distinct from saved.status
       or before.admissions is distinct from saved.admissions or before.barcode is distinct from saved.barcode
       or before.email is distinct from saved.email or before.phone is distinct from saved.phone
       or before.amount_minor is distinct from saved.amount_minor then
      updated := updated + 1;
    else unchanged := unchanged + 1; end if;
  end loop;
  insert into public.ticketing_audit_events(organization_id, event_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (e.organization_id, p_event, auth.uid(), 'door.external_import', 'ticketing_external_tickets', p_platform,
    jsonb_build_object('added', added, 'updated', updated, 'unchanged', unchanged, 'source', p_source));
  return jsonb_build_object('added', added, 'updated', updated, 'unchanged', unchanged);
end $$;

do $$
declare x record; fan uuid;
begin
  for x in select id, organization_id, holder_name, email, phone from public.ticketing_external_tickets
            where fan_id is null order by imported_at, id loop
    fan := public.ticketing_link_fan(x.organization_id, x.holder_name, x.email, x.phone);
    if fan is not null then update public.ticketing_external_tickets set fan_id = fan where id = x.id; end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Who may get marketing (the decisions above)
-- ---------------------------------------------------------------------------------------------
-- The fan's latest word on a channel: null when never asked (imported guests, door sales).
create or replace function public.ticketing_latest_consent(p_fan uuid, p_channel text)
returns public.ticketing_consents language sql stable security definer set search_path = public as $$
  select c.* from public.ticketing_consents c where c.fan_id = p_fan and c.channel = p_channel
   order by c.occurred_at desc, c.id desc limit 1
$$;

create or replace function public.ticketing_can_market(p_fan uuid, p_channel text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_channel
    when 'sms' then coalesce((public.ticketing_latest_consent(p_fan, 'sms')).state = 'granted', false)
    when 'email' then coalesce((public.ticketing_latest_consent(p_fan, 'email')).state, 'granted') = 'granted'
    else false end
$$;

-- Recipients for a channel. Marketing: the rules above. Service messages (tickets, changes): every
-- email; texts unless the number replied STOP. Phones must be real numbers; no "verified" requirement.
create or replace function public.ticketing_reachable(p_org uuid, p_definition jsonb, p_channel text,
  p_require_consent boolean default true)
returns table(fan_id uuid, channel text, identifier_id uuid, consent_id uuid, destination text)
language sql stable security definer set search_path = public as $$
  select a.fan_id, ch.channel, i.id, cons.id, i.normalized_value
    from public.ticketing_resolve_audience(p_org, p_definition) a
    cross join lateral (select unnest(case when p_channel = 'both' then array['email', 'sms']::text[]
                                           else array[p_channel] end) as channel) ch
    join lateral (select fi.id, fi.normalized_value from public.ticketing_fan_identifiers fi
      where fi.fan_id = a.fan_id and fi.kind = case when ch.channel = 'sms' then 'phone' else 'email' end
        and (ch.channel = 'email' or public.ticketing_normalize_phone(fi.normalized_value) = fi.normalized_value)
      order by fi.verified_at desc nulls last, fi.created_at desc limit 1) i on true
    left join lateral (select tc.id, tc.state, tc.source from public.ticketing_consents tc
      where tc.fan_id = a.fan_id and tc.channel = ch.channel order by tc.occurred_at desc, tc.id desc limit 1) cons on true
   where case
     when p_require_consent and ch.channel = 'sms' then cons.state = 'granted'
     when p_require_consent then coalesce(cons.state, 'granted') = 'granted'
     when ch.channel = 'sms' then coalesce(cons.state, '') <> 'revoked' or cons.source <> 'sms_stop'
     else true end
$$;

-- Imported guests have no consent row to point at.
alter table public.ticketing_campaign_recipients alter column consent_id drop not null;

create or replace function public.ticketing_campaign_dispatch_batch(p_campaign uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.ticketing_campaigns%rowtype; recipients jsonb;
begin
  select * into c from public.ticketing_campaigns where id = p_campaign;
  if c.id is null then raise exception 'Campaign not found'; end if;
  -- Checked again at send time: an unsubscribe or STOP since scheduling wins.
  update public.ticketing_campaign_recipients r set status = 'skipped', updated_at = now()
   where r.campaign_id = c.id and r.status in ('pending', 'queued')
     and not public.ticketing_can_market(r.fan_id, r.channel);
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'fanId', r.fan_id, 'channel', r.channel,
      'destination', i.normalized_value, 'variables', public.ticketing_message_variables(r.fan_id, c.event_id))), '[]'::jsonb)
    into recipients
    from public.ticketing_campaign_recipients r join public.ticketing_fan_identifiers i on i.id = r.identifier_id
   where r.campaign_id = c.id and r.status in ('pending', 'queued');
  return jsonb_build_object('campaign', jsonb_build_object('id', c.id, 'organizationId', c.organization_id,
    'eventId', c.event_id, 'status', c.status, 'subject', c.subject, 'message', c.message), 'recipients', recipients);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Unsubscribe (one promoter's marketing email) and staff changes to consent
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_unsubscribe_tokens (
  token text primary key,
  fan_id uuid not null unique references public.ticketing_fans(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.ticketing_unsubscribe_tokens enable row level security;
revoke all on public.ticketing_unsubscribe_tokens from public, anon, authenticated;
grant all on public.ticketing_unsubscribe_tokens to service_role;

-- The outbox asks for the tokens of one batch of recipients: {fanId: token}.
create or replace function public.ticketing_unsubscribe_tokens_for(p_org uuid, p_fans uuid[])
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.ticketing_unsubscribe_tokens(token, fan_id, organization_id)
  select encode(gen_random_bytes(24), 'hex'), f.id, f.organization_id
    from public.ticketing_fans f where f.organization_id = p_org and f.id = any(coalesce(p_fans, '{}'))
  on conflict (fan_id) do nothing;
  return coalesce((select jsonb_object_agg(t.fan_id, t.token) from public.ticketing_unsubscribe_tokens t
                    where t.organization_id = p_org and t.fan_id = any(coalesce(p_fans, '{}'))), '{}'::jsonb);
end $$;

-- What the unsubscribe page shows (no change), and the unsubscribe itself.
create or replace function public.ticketing_unsubscribe_info(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('organizationName', o.name,
    'unsubscribed', coalesce((public.ticketing_latest_consent(t.fan_id, 'email')).state in ('revoked', 'denied'), false))
    from public.ticketing_unsubscribe_tokens t join public.organizations o on o.id = t.organization_id
   where t.token = p_token
$$;

create or replace function public.ticketing_unsubscribe(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.ticketing_unsubscribe_tokens%rowtype; latest public.ticketing_consents%rowtype; org_name text;
begin
  select * into t from public.ticketing_unsubscribe_tokens where token = p_token;
  if t.token is null then return null; end if;
  select o.name into org_name from public.organizations o where o.id = t.organization_id;
  latest := public.ticketing_latest_consent(t.fan_id, 'email');
  if latest.state is distinct from 'revoked' then
    insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version, evidence, occurred_at)
    values (t.fan_id, t.organization_id, 'marketing', 'email', 'revoked', 'unsubscribe_link', 'unsubscribe', '{}'::jsonb,
      clock_timestamp());
  end if;
  return jsonb_build_object('organizationName', org_name, 'unsubscribed', true);
end $$;

-- Staff can turn either channel off, and email back on. Texts need the fan's own opt-in.
create or replace function public.ticketing_set_fan_consent(p_fan uuid, p_channel text, p_state text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.ticketing_fans%rowtype;
begin
  select * into f from public.ticketing_fans where id = p_fan;
  if f.id is null or not public.ticketing_has_capability(f.organization_id, 'ticketing.crm') then
    raise exception 'Access denied';
  end if;
  if p_channel not in ('email', 'sms') or p_state not in ('granted', 'revoked') then raise exception 'Invalid consent'; end if;
  if p_channel = 'sms' and p_state = 'granted' then
    raise exception 'The fan has to opt in to texts themselves: tick "Text me" at checkout or reply START';
  end if;
  insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version, evidence, occurred_at)
  values (f.id, f.organization_id, 'marketing', p_channel, p_state, 'staff', 'staff',
    jsonb_build_object('actor', auth.uid()), clock_timestamp());
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (f.organization_id, auth.uid(), 'ticketing.fan_consent_changed', 'ticketing_fans', f.id::text,
    jsonb_build_object('channel', p_channel, 'state', p_state));
  return jsonb_build_object('channel', p_channel, 'state', p_state);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The fan list: one row per fan with everything the list, segments and exports need
-- ---------------------------------------------------------------------------------------------
drop type if exists public.ticketing_fan_row cascade;
create type public.ticketing_fan_row as (
  fan_id uuid, display_name text, city text, stage text, tags text[], notes text, profile_version integer,
  preferences jsonb, email text, phone text, email_state text, sms_state text, events_count integer,
  tickets integer, eventlink_spent_minor bigint, other_spent_minor bigint, attended_count integer,
  no_show_count integer, platforms text[], first_source text, first_link_name text, first_link_code text,
  last_event_date text, created_at timestamptz);

create or replace function public.ticketing_consent_label(p_channel text, p_state text, p_source text)
returns text language sql immutable as $$
  select case
    when p_state is null then 'not_asked'
    when p_state = 'granted' then 'opted_in'
    when p_state = 'denied' then 'declined'
    when p_channel = 'sms' and p_source = 'sms_stop' then 'stopped'
    when p_channel = 'email' and p_source = 'unsubscribe_link' then 'unsubscribed'
    else 'turned_off' end
$$;

-- A no-show is a past event (ended over 6 hours ago) the fan held valid tickets for, with nobody let in.
create or replace function public.ticketing_fan_rows(p_org uuid, p_fan uuid default null)
returns setof public.ticketing_fan_row language sql stable security definer set search_path = public as $$
  with fans as (
    select f.* from public.ticketing_fans f where f.organization_id = p_org and (p_fan is null or f.id = p_fan)
  ), ev_over as (
    select e.event_id, coalesce(t.ends_at + interval '6 hours' <= now(), false) as is_over
      from public.ticketing_events e left join lateral public.ticketing_event_times(e.event_id) t on true
     where e.organization_id = p_org
  ), el as (
    select o.fan_id, o.event_id, sum(o.total_minor - o.refunded_minor)::bigint as spent
      from public.ticketing_orders o join fans on fans.id = o.fan_id
     where o.organization_id = p_org and o.status in ('confirmed', 'partially_refunded')
     group by o.fan_id, o.event_id
  ), el_tickets as (
    select t.fan_id, t.event_id, count(*)::int as tickets,
           bool_or(public.ticketing_ticket_checked_in(t.id)) as attended
      from public.ticketing_tickets t join fans on fans.id = t.fan_id
      join public.ticketing_orders o on o.id = t.order_id and o.status in ('confirmed', 'partially_refunded')
     where t.status = 'valid'
     group by t.fan_id, t.event_id
  ), parts as (
    select el.fan_id, el.event_id, 'eventlink'::text as platform, el.spent, 0::bigint as other,
           coalesce(tk.tickets, 0) as tickets, coalesce(tk.attended, false) as attended
      from el left join el_tickets tk on tk.fan_id = el.fan_id and tk.event_id = el.event_id
    union all
    select x.fan_id, x.event_id, x.platform, 0::bigint, coalesce(sum(x.amount_minor), 0)::bigint,
           sum(x.admissions)::int, bool_or(public.ticketing_external_admitted(x.id) > 0)
      from public.ticketing_external_tickets x join fans on fans.id = x.fan_id
     where x.organization_id = p_org and x.status = 'valid'
     group by x.fan_id, x.event_id, x.platform
  ), per_event as (
    select p.fan_id, p.event_id, bool_or(p.attended) as attended, sum(p.tickets)::int as tickets
      from parts p group by p.fan_id, p.event_id
  ), agg as (
    select pe.fan_id, count(*)::int as events_count, sum(pe.tickets)::int as tickets,
           (count(*) filter (where pe.attended))::int as attended_count,
           (count(*) filter (where not pe.attended and pe.tickets > 0 and coalesce(ov.is_over, false)))::int as no_show_count,
           max(left(ew.data->>'date', 10)) as last_date
      from per_event pe left join ev_over ov on ov.event_id = pe.event_id left join public.events ew on ew.id = pe.event_id
     group by pe.fan_id
  ), money as (
    select p.fan_id, sum(p.spent)::bigint as el_spent, sum(p.other)::bigint as other_spent,
           array_agg(distinct p.platform order by p.platform) as platforms
      from parts p group by p.fan_id
  ), firsts as (
    select distinct on (s.fan_id) s.fan_id, s.source from (
      select o.fan_id, case when o.channel in ('door', 'comp') then 'door' else 'eventlink' end as source, o.created_at as at
        from public.ticketing_orders o join fans on fans.id = o.fan_id where o.organization_id = p_org
      union all
      select x.fan_id, x.platform, x.imported_at from public.ticketing_external_tickets x join fans on fans.id = x.fan_id
       where x.organization_id = p_org) s
     order by s.fan_id, s.at, (s.source in ('eventlink', 'door')) desc
  ), first_link as (
    select distinct on (o.fan_id) o.fan_id, l.name, l.code
      from public.ticketing_orders o join fans on fans.id = o.fan_id
      join public.ticketing_inventory_holds h on h.id = o.hold_id
      join public.ticketing_event_links l on l.id = h.tracking_link_id
     where o.organization_id = p_org
     order by o.fan_id, o.created_at
  )
  select f.id, f.display_name, f.city,
         coalesce(fp.lifecycle_stage, f.lifecycle_stage, 'ticket_buyer'), coalesce(fp.tags, '{}'::text[]),
         coalesce(fp.internal_notes, ''), coalesce(fp.version, 0), coalesce(fp.preferences, '{}'::jsonb),
         (select i.normalized_value from public.ticketing_fan_identifiers i where i.fan_id = f.id and i.kind = 'email'
           order by i.verified_at desc nulls last, i.created_at desc limit 1),
         (select i.normalized_value from public.ticketing_fan_identifiers i where i.fan_id = f.id and i.kind = 'phone'
           order by i.verified_at desc nulls last, i.created_at desc limit 1),
         public.ticketing_consent_label('email', ce.state, ce.source),
         public.ticketing_consent_label('sms', cs.state, cs.source),
         coalesce(agg.events_count, 0), coalesce(agg.tickets, 0), coalesce(money.el_spent, 0), coalesce(money.other_spent, 0),
         coalesce(agg.attended_count, 0), coalesce(agg.no_show_count, 0), coalesce(money.platforms, '{}'::text[]),
         firsts.source, first_link.name, first_link.code, agg.last_date, f.created_at
    from fans f
    left join public.ticketing_fan_profiles fp on fp.fan_id = f.id
    left join agg on agg.fan_id = f.id
    left join money on money.fan_id = f.id
    left join firsts on firsts.fan_id = f.id
    left join first_link on first_link.fan_id = f.id
    left join lateral public.ticketing_latest_consent(f.id, 'email') ce on true
    left join lateral public.ticketing_latest_consent(f.id, 'sms') cs on true
$$;

-- One filter for the list, segments and campaigns.
create or replace function public.ticketing_fan_row_matches(r public.ticketing_fan_row, p_filter jsonb)
returns boolean language plpgsql immutable set search_path = public as $$
declare f jsonb := coalesce(p_filter, '{}'::jsonb); q text := lower(trim(coalesce(f->>'search', '')));
        digits text := regexp_replace(coalesce(f->>'search', ''), '\D', '', 'g'); spent bigint;
        wanted text[];
begin
  if jsonb_typeof(f) <> 'object' then raise exception 'Invalid filter'; end if;
  spent := r.eventlink_spent_minor + r.other_spent_minor;
  if q <> '' and not (position(q in lower(r.display_name)) > 0 or position(q in coalesce(r.email, '')) > 0
      or position(q in lower(r.city)) > 0
      or (char_length(digits) >= 3 and position(digits in regexp_replace(coalesce(r.phone, ''), '\D', '', 'g')) > 0)) then
    return false;
  end if;
  begin
    if f ? 'min_events' and r.events_count < (f->>'min_events')::int then return false; end if;
    if f ? 'min_spent_minor' and spent < (f->>'min_spent_minor')::bigint then return false; end if;
    if f ? 'max_spent_minor' and spent > (f->>'max_spent_minor')::bigint then return false; end if;
    if f ? 'no_show' and (r.no_show_count > 0) <> (f->>'no_show')::boolean then return false; end if;
    if f ? 'attended' and (r.attended_count > 0) <> (f->>'attended')::boolean then return false; end if;
    if f ? 'textable' and (r.phone is not null and public.ticketing_normalize_phone(r.phone) = r.phone
        and r.sms_state = 'opted_in') <> (f->>'textable')::boolean then return false; end if;
    if f ? 'emailable' and (r.email is not null and r.email_state in ('not_asked', 'opted_in'))
        <> (f->>'emailable')::boolean then return false; end if;
    if f ? 'unsubscribed' and (r.email_state in ('unsubscribed', 'turned_off'))
        <> (f->>'unsubscribed')::boolean then return false; end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Invalid filter';
  end;
  if nullif(f->>'stage', '') is not null and r.stage <> f->>'stage' then return false; end if;
  if nullif(f->>'source', '') is not null and r.first_source is distinct from f->>'source' then return false; end if;
  if nullif(f->>'link_code', '') is not null and r.first_link_code is distinct from f->>'link_code' then return false; end if;
  if jsonb_typeof(f->'tags_any') = 'array' and jsonb_array_length(f->'tags_any') > 0 then
    select array_agg(lower(v)) into wanted from jsonb_array_elements_text(f->'tags_any') v;
    if not exists(select 1 from unnest(r.tags) t where lower(t) = any(wanted)) then return false; end if;
  end if;
  if jsonb_typeof(f->'platforms') = 'array' and jsonb_array_length(f->'platforms') > 0 then
    select array_agg(v) into wanted from jsonb_array_elements_text(f->'platforms') v;
    if not (r.platforms && wanted) then return false; end if;
  end if;
  return true;
end $$;

create or replace function public.ticketing_fan_row_json(r public.ticketing_fan_row)
returns jsonb language sql immutable as $$
  select jsonb_build_object('id', r.fan_id, 'name', r.display_name, 'city', r.city, 'stage', r.stage, 'tags', r.tags,
    'notes', r.notes, 'version', r.profile_version, 'tableNumber', r.preferences->>'tableNumber',
    'email', r.email, 'phone', r.phone, 'emailState', r.email_state, 'smsState', r.sms_state,
    'eventsCount', r.events_count, 'tickets', r.tickets, 'eventLinkSpentMinor', r.eventlink_spent_minor,
    'otherSpentMinor', r.other_spent_minor, 'attendedCount', r.attended_count, 'noShowCount', r.no_show_count,
    'platforms', to_jsonb(r.platforms), 'firstSource', r.first_source, 'firstLinkName', r.first_link_name,
    'firstLinkCode', r.first_link_code, 'lastEventDate', r.last_event_date, 'createdAt', r.created_at)
$$;

-- Fans in the organization matching a filter (segments, campaigns).
create or replace function public.ticketing_fan_matches(p_org uuid, p_filter jsonb)
returns table(fan_id uuid) language sql stable security definer set search_path = public as $$
  select r.fan_id from public.ticketing_fan_rows(p_org) r
   where public.ticketing_fan_row_matches(r, coalesce(p_filter, '{}'::jsonb))
$$;

-- The fan list: filtered and sorted on the server, pages of up to 1,000 (exports read every page).
create or replace function public.ticketing_query_fans(p_filter jsonb default '{}'::jsonb, p_sort text default 'spent',
  p_limit integer default 100, p_offset integer default 0, p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org); result jsonb;
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.crm') then raise exception 'Access denied'; end if;
  if jsonb_typeof(coalesce(p_filter, '{}'::jsonb)) <> 'object' then raise exception 'Invalid filter'; end if;
  with m as materialized (
    select r.* from public.ticketing_fan_rows(org) r
     where public.ticketing_fan_row_matches(r, coalesce(p_filter, '{}'::jsonb))
  )
  select jsonb_build_object('organizationId', org, 'total', (select count(*) from m),
    'rows', coalesce((select jsonb_agg(public.ticketing_fan_row_json(p.r) order by p.ord)
      from (select (m::public.ticketing_fan_row) as r, row_number() over (order by
              case when p_sort = 'name' then lower(m.display_name) end asc,
              case when p_sort = 'events' then m.events_count end desc,
              case when p_sort = 'recent' then m.last_event_date end desc nulls last,
              case when p_sort = 'newest' then m.created_at end desc,
              m.eventlink_spent_minor + m.other_spent_minor desc, lower(m.display_name), m.fan_id) as ord
              from m) p
      where p.ord > greatest(coalesce(p_offset, 0), 0)
        and p.ord <= greatest(coalesce(p_offset, 0), 0) + greatest(1, least(coalesce(p_limit, 100), 1000))), '[]'::jsonb))
    into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Segments in campaigns, and saved segments
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_resolve_audience(p_org uuid, p_definition jsonb)
returns table(fan_id uuid) language plpgsql stable security definer set search_path = public as $$
declare kind text:=coalesce(nullif(p_definition->>'kind',''),'all_subscribers');
        ev text:=nullif(p_definition->>'event_id','');
        products jsonb:=p_definition->'product_ids';
        checked jsonb:=p_definition->'checked_in';
        any_status boolean:=coalesce((p_definition->>'include_refunded')::boolean,false);
begin
  if kind in ('all','all_subscribers') then
    return query select f.id from public.ticketing_fans f where f.organization_id=p_org;
  elsif kind='event_ticket_holders' then
    if ev is null or not exists(select 1 from public.ticketing_events e where e.event_id=ev and e.organization_id=p_org) then
      raise exception 'Choose an event for this audience';
    end if;
    return query select distinct t.fan_id from public.ticketing_tickets t
      join public.ticketing_orders o on o.id=t.order_id
      join public.ticketing_order_items oi on oi.id=t.order_item_id
     where o.organization_id=p_org and t.event_id=ev and t.fan_id is not null
       and (any_status or (t.status='valid' and o.status in ('confirmed','partially_refunded')))
       and (jsonb_typeof(products) is distinct from 'array' or jsonb_array_length(products)=0
            or oi.product_id::text in (select jsonb_array_elements_text(products)))
       and (checked is null or jsonb_typeof(checked)='null'
            or (checked)::text::boolean=public.ticketing_ticket_checked_in(t.id));
  elsif kind='past_attendees' then
    return query select distinct t.fan_id from public.ticketing_tickets t
      join public.ticketing_events e on e.event_id=t.event_id
      join public.events ew on ew.id=t.event_id
     where e.organization_id=p_org and t.fan_id is not null and public.ticketing_ticket_checked_in(t.id)
       and (nullif(p_definition->>'since','') is null or left(ew.data->>'date',10)>=p_definition->>'since');
  elsif kind='repeat_buyers' then
    return query select o.fan_id from public.ticketing_orders o
     where o.organization_id=p_org and o.fan_id is not null and o.status in ('confirmed','partially_refunded')
     group by o.fan_id
    having count(distinct o.event_id)>=greatest(coalesce((p_definition->>'min_orders')::integer,2),2);
  elsif kind='fan_ids' then
    if jsonb_typeof(p_definition->'fan_ids') is distinct from 'array' then raise exception 'Choose at least one person'; end if;
    return query select f.id from public.ticketing_fans f where f.organization_id=p_org
      and f.id::text in (select jsonb_array_elements_text(p_definition->'fan_ids'));
  elsif kind='segment' then
    -- The fan list's filters (every platform), e.g. 3+ events, no-shows, spent over $X.
    return query select m.fan_id from public.ticketing_fan_matches(p_org, coalesce(p_definition->'filter', '{}'::jsonb)) m;
  else
    raise exception 'Unsupported audience %',kind;
  end if;
end $$;

create or replace function public.ticketing_list_segments(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org);
begin
  if org is null or not (public.ticketing_has_capability(org, 'ticketing.crm')
                         or public.ticketing_has_capability(org, 'ticketing.campaigns')) then
    raise exception 'Access denied';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
      'filter', coalesce(a.definition->'filter', '{}'::jsonb), 'updatedAt', a.updated_at) order by lower(a.name))
    from public.ticketing_saved_audiences a
   where a.organization_id = org and a.definition->>'kind' = 'segment'), '[]'::jsonb);
end $$;

create or replace function public.ticketing_save_segment(p_name text, p_filter jsonb, p_id uuid default null,
  p_org uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org); saved public.ticketing_saved_audiences%rowtype;
        seg_name text := trim(coalesce(p_name, ''));
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.crm') then raise exception 'Access denied'; end if;
  if char_length(seg_name) not between 1 and 160 then raise exception 'Name the segment (up to 160 characters)'; end if;
  if jsonb_typeof(coalesce(p_filter, '{}'::jsonb)) <> 'object' or pg_column_size(p_filter) > 8000 then
    raise exception 'Invalid filter';
  end if;
  begin
    if p_id is null then
      insert into public.ticketing_saved_audiences(organization_id, name, definition, created_by, updated_by)
      values (org, seg_name, jsonb_build_object('kind', 'segment', 'filter', coalesce(p_filter, '{}'::jsonb)), auth.uid(), auth.uid())
      returning * into saved;
    else
      update public.ticketing_saved_audiences set name = seg_name,
        definition = jsonb_build_object('kind', 'segment', 'filter', coalesce(p_filter, '{}'::jsonb)),
        version = version + 1, updated_by = auth.uid(), updated_at = now()
       where id = p_id and organization_id = org and definition->>'kind' = 'segment'
      returning * into saved;
      if saved.id is null then raise exception 'Segment not found'; end if;
    end if;
  exception when unique_violation then
    raise exception 'A segment with that name already exists';
  end;
  return jsonb_build_object('id', saved.id, 'name', saved.name, 'filter', saved.definition->'filter',
    'updatedAt', saved.updated_at);
end $$;

create or replace function public.ticketing_delete_segment(p_id uuid, p_org uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org);
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.crm') then raise exception 'Access denied'; end if;
  delete from public.ticketing_saved_audiences where id = p_id and organization_id = org and definition->>'kind' = 'segment';
  return found;
end $$;

-- ---------------------------------------------------------------------------------------------
-- A fan's profile
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_fan_profile(p_fan uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f public.ticketing_fans%rowtype; r public.ticketing_fan_row;
begin
  select * into f from public.ticketing_fans where id = p_fan;
  if f.id is null or not public.ticketing_has_capability(f.organization_id, 'ticketing.crm') then
    raise exception 'Access denied';
  end if;
  select * into r from public.ticketing_fan_rows(f.organization_id, f.id);
  return public.ticketing_fan_row_json(r) || jsonb_build_object(
    'identifiers', coalesce((select jsonb_agg(jsonb_build_object('kind', i.kind, 'value', i.normalized_value,
        'verified', i.verified_at is not null) order by i.kind, i.created_at)
      from public.ticketing_fan_identifiers i where i.fan_id = f.id), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(jsonb_build_object('channel', c.channel, 'state', c.state, 'source', c.source,
        'occurredAt', c.occurred_at) order by c.occurred_at desc)
      from (select * from public.ticketing_consents c where c.fan_id = f.id order by c.occurred_at desc, c.id desc limit 20) c),
      '[]'::jsonb),
    'events', coalesce((select jsonb_agg(ev order by ev->>'date' desc nulls last) from (
        select jsonb_build_object('eventId', p.event_id, 'name', coalesce(ew.data->>'name', ''),
          'date', left(coalesce(ew.data->>'date', ''), 10), 'platforms', to_jsonb(array_agg(distinct p.platform)),
          'tickets', sum(p.tickets), 'spentMinor', sum(p.spent), 'attended', bool_or(p.attended)) as ev
          from (
            select o.event_id, 'eventlink'::text as platform, (o.total_minor - o.refunded_minor)::bigint as spent,
                   (select count(*) from public.ticketing_tickets t where t.order_id = o.id and t.status = 'valid')::int as tickets,
                   exists(select 1 from public.ticketing_tickets t where t.order_id = o.id and t.status = 'valid'
                           and public.ticketing_ticket_checked_in(t.id)) as attended
              from public.ticketing_orders o
             where o.fan_id = f.id and o.status in ('confirmed', 'partially_refunded')
            union all
            select x.event_id, x.platform, coalesce(x.amount_minor, 0), x.admissions,
                   public.ticketing_external_admitted(x.id) > 0
              from public.ticketing_external_tickets x where x.fan_id = f.id and x.status = 'valid'
          ) p left join public.events ew on ew.id = p.event_id
         group by p.event_id, ew.data) e), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'eventId', o.event_id,
        'eventName', coalesce(ew.data->>'name', ''), 'createdAt', o.created_at, 'status', o.status, 'channel', o.channel,
        'totalMinor', o.total_minor, 'refundedMinor', o.refunded_minor, 'linkName', l.name) order by o.created_at desc)
      from (select * from public.ticketing_orders where fan_id = f.id order by created_at desc limit 50) o
      left join public.events ew on ew.id = o.event_id
      left join public.ticketing_inventory_holds h on h.id = o.hold_id
      left join public.ticketing_event_links l on l.id = h.tracking_link_id), '[]'::jsonb),
    'imported', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'platform', x.platform, 'eventId', x.event_id,
        'eventName', coalesce(ew.data->>'name', ''), 'orderRef', x.external_order_ref, 'ticketType', x.ticket_type,
        'admissions', x.admissions, 'admitted', public.ticketing_external_admitted(x.id), 'amountMinor', x.amount_minor,
        'currency', x.currency, 'status', x.status) order by x.imported_at desc)
      from public.ticketing_external_tickets x left join public.events ew on ew.id = x.event_id
     where x.fan_id = f.id), '[]'::jsonb),
    -- Possibly the same person: another fan with the same phone (any formatting) or the same name.
    'suggestions', coalesce((select jsonb_agg(s) from (
        select distinct on (o.id) jsonb_build_object('fanId', o.id, 'name', o.display_name,
          'email', (select i.normalized_value from public.ticketing_fan_identifiers i where i.fan_id = o.id and i.kind = 'email' limit 1),
          'phone', (select i.normalized_value from public.ticketing_fan_identifiers i where i.fan_id = o.id and i.kind = 'phone' limit 1),
          'reason', case when exists(select 1 from public.ticketing_fan_identifiers a join public.ticketing_fan_identifiers b
                                       on b.fan_id = o.id and b.kind = 'phone'
                                      where a.fan_id = f.id and a.kind = 'phone'
                                        and public.ticketing_normalize_phone(a.normalized_value)
                                            = public.ticketing_normalize_phone(b.normalized_value))
                         then 'same_phone' else 'same_name' end) as s
          from public.ticketing_fans o
         where o.organization_id = f.organization_id and o.id <> f.id
           and (exists(select 1 from public.ticketing_fan_identifiers a join public.ticketing_fan_identifiers b
                         on b.fan_id = o.id and b.kind = 'phone'
                        where a.fan_id = f.id and a.kind = 'phone'
                          and public.ticketing_normalize_phone(a.normalized_value)
                              = public.ticketing_normalize_phone(b.normalized_value))
                or (trim(f.display_name) <> '' and lower(trim(o.display_name)) = lower(trim(f.display_name))))
         order by o.id limit 5) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Merging two fans by hand (a manager decides they're the same person)
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_merge_fans(p_keep uuid, p_merge uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare keep public.ticketing_fans%rowtype; gone public.ticketing_fans%rowtype;
        keep_profile public.ticketing_fan_profiles%rowtype; gone_profile public.ticketing_fan_profiles%rowtype;
begin
  if p_keep = p_merge then raise exception 'Choose two different fans'; end if;
  select * into keep from public.ticketing_fans where id = p_keep for update;
  select * into gone from public.ticketing_fans where id = p_merge for update;
  if keep.id is null or gone.id is null or keep.organization_id <> gone.organization_id
     or not public.ticketing_has_capability(keep.organization_id, 'ticketing.crm')
     or public.ticketing_access_level(keep.organization_id) not in ('owner', 'manager', 'full') then
    raise exception 'Access denied';
  end if;
  if exists(select 1 from public.ticketing_fan_accounts a where a.fan_id = keep.id)
     and exists(select 1 from public.ticketing_fan_accounts a where a.fan_id = gone.id) then
    raise exception 'Both fans have their own sign-in, so they can''t be merged';
  end if;
  update public.ticketing_orders set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_tickets set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_inventory_holds set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_vip_inquiries set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_delivery_attempts set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_external_tickets set fan_id = keep.id where fan_id = gone.id;
  -- A campaign both were in keeps one recipient per channel (the kept fan's).
  delete from public.ticketing_campaign_recipients g
   where g.fan_id = gone.id and exists(select 1 from public.ticketing_campaign_recipients k
     where k.fan_id = keep.id and k.campaign_id = g.campaign_id and k.channel = g.channel);
  update public.ticketing_campaign_recipients set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_consents set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_fan_identifiers set fan_id = keep.id where fan_id = gone.id;
  update public.ticketing_fan_accounts set fan_id = keep.id where fan_id = gone.id;
  select * into keep_profile from public.ticketing_fan_profiles where fan_id = keep.id;
  select * into gone_profile from public.ticketing_fan_profiles where fan_id = gone.id;
  if gone_profile.fan_id is not null then
    if keep_profile.fan_id is null then
      update public.ticketing_fan_profiles set fan_id = keep.id where fan_id = gone.id;
    else
      update public.ticketing_fan_profiles set
        tags = array(select distinct t from unnest(keep_profile.tags || gone_profile.tags) t order by t),
        internal_notes = left(trim(both from concat_ws(E'\n\n', nullif(keep_profile.internal_notes, ''),
          nullif(gone_profile.internal_notes, ''))), 10000),
        preferences = gone_profile.preferences || keep_profile.preferences,
        version = version + 1, updated_by = auth.uid(), updated_at = now()
       where fan_id = keep.id;
      delete from public.ticketing_fan_profiles where fan_id = gone.id;
    end if;
  end if;
  update public.ticketing_fans set display_name = case when display_name = '' then gone.display_name else display_name end,
    city = case when city = '' then gone.city else city end, updated_at = now()
   where id = keep.id;
  delete from public.ticketing_fans where id = gone.id;
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (keep.organization_id, auth.uid(), 'ticketing.fans_merged', 'ticketing_fans', keep.id::text,
    jsonb_build_object('merged', gone.id, 'mergedName', gone.display_name));
  return jsonb_build_object('fanId', keep.id, 'merged', gone.id);
end $$;

-- /unsubscribe is the fan's unsubscribe page, so no promoter can take it as their address.
create or replace function public.organization_slug_reserved(p_slug text)
returns boolean language sql immutable set search_path = public as $fn$
  select lower(coalesce(p_slug, '')) = any (array[
    'about','account','admin','api','app','apps','assets','auth','billing','blog','checkout',
    'contact','dashboard','docs','e','event','eventlink','events','explore','faq','fan','fans',
    'favicon','help','home','icons','legal','login','logout','manifest','me','new','offline',
    'order','orders','organizer','organizers','pass','passes','pricing','privacy','profile','register','robots',
    'scan','scanner','security','settings','signin','signup','start','static','status','support',
    'sw','team','terms','ticket','tickets','unsubscribe','wallet','www'])
$fn$;

-- ---------------------------------------------------------------------------------------------
-- The postal address marketing email footers carry (CAN-SPAM)
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_platform_settings add column if not exists postal_address text not null default '';
alter table public.ticketing_platform_settings drop constraint if exists ticketing_platform_settings_postal_address_check;
alter table public.ticketing_platform_settings add constraint ticketing_platform_settings_postal_address_check
  check (char_length(postal_address) <= 300);

create or replace function public.ticketing_set_platform_postal_address(p_address text)
returns text language plpgsql security definer set search_path = public as $$
declare value text := trim(coalesce(p_address, ''));
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  if char_length(value) > 300 then raise exception 'Keep the address under 300 characters'; end if;
  update public.ticketing_platform_settings set postal_address = value, version = version + 1, updated_by = auth.uid(),
    updated_at = now() where id;
  return value;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.ticketing_normalize_phone(text)',
    'public.ticketing_fan_identifier_normalize()',
    'public.ticketing_link_fan(uuid, text, text, text)',
    'public.ticketing_order_link_fan()',
    'public.ticketing_ticket_fan_from_order()',
    'public.ticketing_latest_consent(uuid, text)',
    'public.ticketing_can_market(uuid, text)',
    'public.ticketing_unsubscribe_tokens_for(uuid, uuid[])',
    'public.ticketing_unsubscribe_info(text)',
    'public.ticketing_unsubscribe(text)',
    'public.ticketing_consent_label(text, text, text)',
    'public.ticketing_fan_rows(uuid, uuid)',
    'public.ticketing_fan_row_matches(public.ticketing_fan_row, jsonb)',
    'public.ticketing_fan_row_json(public.ticketing_fan_row)',
    'public.ticketing_fan_matches(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array[
    'public.ticketing_set_fan_consent(uuid, text, text)',
    'public.ticketing_query_fans(jsonb, text, integer, integer, uuid)',
    'public.ticketing_list_segments(uuid)',
    'public.ticketing_save_segment(text, jsonb, uuid, uuid)',
    'public.ticketing_delete_segment(uuid, uuid)',
    'public.ticketing_fan_profile(uuid)',
    'public.ticketing_merge_fans(uuid, uuid)',
    'public.ticketing_set_platform_postal_address(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end $$;
