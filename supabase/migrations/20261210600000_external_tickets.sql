-- Phase 5: one door for EventLink, Eventbrite and Posh tickets, and EventLink's own scan log.
--
-- Eventbrite attendees (with barcodes) and Posh guest-list orders are imported read-only into the
-- EventLink event whose door scans them. Nothing is ever written back to Eventbrite or Posh: every
-- scan is recorded in ticketing_scan_events, which is EventLink's evidence. Manual check-in (search
-- a guest, Scan In) now works in production for staff who may scan the event.

-- ---------------------------------------------------------------------------------------------
-- Eventbrite connection (stored like the email and SMS connections: token in Vault)
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_integrations drop constraint if exists ticketing_integrations_channel_check;
alter table public.ticketing_integrations drop constraint if exists ticketing_integrations_provider_check;
alter table public.ticketing_integrations drop constraint if exists ticketing_integrations_check;
alter table public.ticketing_integrations
  add constraint ticketing_integrations_channel_check check (channel in ('email', 'sms', 'eventbrite')),
  add constraint ticketing_integrations_provider_check check (provider in ('resend', 'sendgrid', 'twilio', 'eventbrite')),
  add constraint ticketing_integrations_check check (
    (channel = 'email' and provider in ('resend', 'sendgrid'))
    or (channel = 'sms' and provider = 'twilio')
    or (channel = 'eventbrite' and provider = 'eventbrite'));

create or replace function public.ticketing_store_integration(p_org uuid, p_channel text, p_provider text, p_config jsonb,
  p_secret text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare existing public.ticketing_integrations%rowtype; secret_ref uuid;
begin
  if not ((p_channel = 'email' and p_provider in ('resend','sendgrid')) or (p_channel = 'sms' and p_provider = 'twilio')
          or (p_channel = 'eventbrite' and p_provider = 'eventbrite')) then
    raise exception 'Unsupported integration';
  end if;
  if p_secret is null or char_length(p_secret) not between 1 and 4000 then raise exception 'Missing credentials'; end if;
  if jsonb_typeof(coalesce(p_config,'{}'::jsonb))<>'object' then raise exception 'Invalid settings'; end if;
  if not exists(select 1 from public.organizations o where o.id=p_org) then raise exception 'Unknown organization'; end if;
  select * into existing from public.ticketing_integrations where organization_id=p_org and channel=p_channel for update;
  secret_ref:=existing.vault_secret;
  if public.ticketing_vault_available() then
    if secret_ref is not null and exists(select 1 from vault.secrets s where s.id=secret_ref) then
      execute 'select vault.update_secret($1,$2)' using secret_ref,p_secret;
    else
      execute 'select vault.create_secret($1,$2,$3)' into secret_ref
        using p_secret,'ticketing-'||p_org::text||'-'||p_channel||'-'||gen_random_uuid()::text,
              'EventLink '||p_channel||' integration';
    end if;
  else
    secret_ref:=null;
  end if;
  insert into public.ticketing_integrations(organization_id,channel,provider,config,vault_secret,status,
    verified_at,last_error,connected_by,updated_at)
  values(p_org,p_channel,p_provider,coalesce(p_config,'{}'::jsonb),secret_ref,'connected',now(),null,p_actor,now())
  on conflict (organization_id,channel) do update set provider=excluded.provider,config=excluded.config,
    vault_secret=excluded.vault_secret,status='connected',verified_at=now(),last_error=null,
    connected_by=excluded.connected_by,updated_at=now();
  if secret_ref is null then
    insert into public.ticketing_integration_secrets(organization_id,channel,secret) values(p_org,p_channel,p_secret)
    on conflict (organization_id,channel) do update set secret=excluded.secret;
  else
    delete from public.ticketing_integration_secrets where organization_id=p_org and channel=p_channel;
  end if;
  insert into public.ticketing_audit_events(organization_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(p_org,p_actor,'ticketing.integration_connected','ticketing_integrations',p_channel,
    jsonb_build_object('provider',p_provider));
  return jsonb_build_object('channel',p_channel,'provider',p_provider,'status','connected');
end $$;

-- Settings › Integrations lists messaging accounts; Eventbrite has its own place (Event › Door).
create or replace function public.ticketing_list_integrations(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid:=public.ticketing_home_org(p_org);
begin
  if org is null or public.ticketing_access_level(org) not in ('owner','manager') then
    raise exception 'Access denied';
  end if;
  return jsonb_build_object(
    'organizationId',org,
    'integrations',coalesce((
      select jsonb_agg(jsonb_build_object(
        'channel',i.channel,'provider',i.provider,'config',i.config,'status',i.status,
        'verifiedAt',i.verified_at,'lastTestAt',i.last_test_at,'lastError',i.last_error,
        'connectedBy',coalesce(nullif(p.display_name,''),'Team member'),'updatedAt',i.updated_at)
        order by i.channel)
        from public.ticketing_integrations i
        left join public.profiles p on p.user_id=i.connected_by
       where i.organization_id=org and i.channel in ('email','sms')),'[]'::jsonb));
end $$;

-- Is Eventbrite connected for the organization (managers; never the token)?
create or replace function public.ticketing_eventbrite_status(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org); i public.ticketing_integrations%rowtype;
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  select * into i from public.ticketing_integrations where organization_id = org and channel = 'eventbrite';
  return jsonb_build_object('organizationId', org, 'connected', i.organization_id is not null,
    'account', coalesce(i.config->>'accountName', ''), 'connectedAt', i.verified_at);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Imported tickets
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_external_tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_id text not null references public.ticketing_events(event_id) on delete cascade,
  platform text not null,
  external_event_ref text not null default '',
  external_order_ref text not null default '',
  external_attendee_ref text not null,
  barcode text,
  holder_name text not null default '',
  email text not null default '',
  phone text not null default '',
  ticket_type text not null default '',
  admissions integer not null default 1,
  status text not null default 'valid',
  source text not null default '',
  raw jsonb not null default '{}'::jsonb,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ticketing_external_tickets_platform_check check (platform in ('eventbrite', 'posh')),
  constraint ticketing_external_tickets_status_check check (status in ('valid', 'cancelled', 'refunded')),
  constraint ticketing_external_tickets_admissions_check check (admissions between 1 and 100),
  constraint ticketing_external_tickets_text_check check (char_length(holder_name) <= 300 and char_length(email) <= 320
    and char_length(phone) <= 50 and char_length(ticket_type) <= 200 and char_length(external_order_ref) <= 200
    and char_length(external_attendee_ref) between 1 and 200 and (barcode is null or char_length(barcode) between 1 and 200)),
  constraint ticketing_external_tickets_raw_check check (pg_column_size(raw) < 8000)
);
create unique index if not exists ticketing_external_tickets_ref_idx
  on public.ticketing_external_tickets(event_id, platform, external_attendee_ref);
create unique index if not exists ticketing_external_tickets_barcode_idx
  on public.ticketing_external_tickets(event_id, barcode) where barcode is not null;
create index if not exists ticketing_external_tickets_org_idx on public.ticketing_external_tickets(organization_id, event_id);
alter table public.ticketing_external_tickets enable row level security;
revoke all on public.ticketing_external_tickets from public, anon, authenticated;
grant select on public.ticketing_external_tickets to authenticated;
grant all on public.ticketing_external_tickets to service_role;
create policy ticketing_external_tickets_read on public.ticketing_external_tickets for select to authenticated
  using (public.ticketing_can_scan_event(event_id) or public.ticketing_has_capability(organization_id, 'ticketing.manage'));

-- ---------------------------------------------------------------------------------------------
-- The scan log covers every platform
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_scan_events alter column ticket_id drop not null;
alter table public.ticketing_scan_events
  add column if not exists platform text not null default 'eventlink',
  add column if not exists external_ticket_id uuid references public.ticketing_external_tickets(id) on delete set null,
  add column if not exists scanned_code text,
  add column if not exists external_order_ref text,
  add column if not exists method text not null default 'scan';
alter table public.ticketing_scan_events
  add constraint ticketing_scan_events_platform_check check (platform in ('eventlink', 'eventbrite', 'posh', 'unknown')),
  add constraint ticketing_scan_events_method_check check (method in ('scan', 'manual')),
  add constraint ticketing_scan_events_target_check check (platform <> 'eventlink' or ticket_id is not null),
  add constraint ticketing_scan_events_code_check check (scanned_code is null or char_length(scanned_code) <= 500);
create index if not exists ticketing_scan_events_external_idx
  on public.ticketing_scan_events(external_ticket_id, received_at desc) where external_ticket_id is not null;

-- How many people an imported ticket has let in (check-ins not undone).
create or replace function public.ticketing_external_admitted(p_external uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.ticketing_scan_events s
   where s.external_ticket_id = p_external and s.action = 'check_in' and s.result = 'accepted'
     and not exists(select 1 from public.ticketing_scan_events r where r.external_ticket_id = p_external
                     and r.action = 'reversal' and r.result = 'reversed' and r.metadata->>'reversedScanId' = s.id::text)
$$;

-- One door decision for every platform. The edge function has already checked the device's
-- signature (and, for EventLink QR codes, the ticket's signed credential).
create or replace function public.ticketing_accept_door_scan(p_event text, p_code text, p_ticket uuid, p_external uuid,
  p_device uuid, p_actor uuid, p_client_ref text, p_occurred_at timestamptz, p_offline boolean, p_method text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.ticketing_events%rowtype; existing public.ticketing_scan_events%rowtype; saved public.ticketing_scan_events%rowtype;
        t public.ticketing_tickets%rowtype; x public.ticketing_external_tickets%rowtype; result text; code text;
        platform text; admitted integer;
begin
  if p_method not in ('scan', 'manual') then raise exception 'Invalid scan method'; end if;
  select * into e from public.ticketing_events where event_id = p_event;
  if e.event_id is null then raise exception 'Event not found'; end if;
  if not exists(select 1 from public.ticketing_scanner_devices d where d.id = p_device and d.user_id = p_actor
                  and d.organization_id = e.organization_id and d.status = 'active') then
    raise exception 'Scanner device is not enrolled';
  end if;
  if not public.ticketing_actor_can_scan(p_event, p_actor) then raise exception 'Scanner is not assigned'; end if;
  select * into existing from public.ticketing_scan_events where device_id = p_device and client_event_ref = p_client_ref;
  if existing.id is not null then
    return jsonb_build_object('scanId', existing.id, 'result', existing.result, 'platform', existing.platform,
      'ticketId', existing.ticket_id, 'externalTicketId', existing.external_ticket_id, 'idempotent', true);
  end if;
  code := left(nullif(trim(coalesce(p_code, '')), ''), 500);

  if p_ticket is not null then
    -- An EventLink ticket: by its verified QR credential, or picked by staff (manual check-in).
    platform := 'eventlink';
    select * into t from public.ticketing_tickets where id = p_ticket for update;
    if t.id is not null and t.event_id <> p_event and not exists(select 1 from public.ticketing_events oe
         where oe.event_id = t.event_id and oe.organization_id = e.organization_id) then
      -- Another organization's ticket: nothing about it reaches this door or its log.
      if p_method = 'manual' then raise exception 'Ticket not found'; end if;
      t := null;
      platform := 'unknown';
      result := 'wrong_event';
    elsif t.id is null then raise exception 'Ticket not found';
    elsif t.event_id <> p_event then result := 'wrong_event';
    elsif t.status <> 'valid' then result := 'revoked';
    elsif exists(select 1 from public.ticketing_scan_events s where s.ticket_id = t.id and s.action = 'check_in' and s.result = 'accepted'
      and not exists(select 1 from public.ticketing_scan_events r where r.ticket_id = t.id and r.action = 'reversal'
        and r.result = 'reversed' and r.metadata->>'reversedScanId' = s.id::text)) then result := 'duplicate';
    else result := 'accepted'; end if;
  else
    -- An imported ticket: picked by staff, or found by its barcode in the scanned code.
    if p_external is not null then
      select * into x from public.ticketing_external_tickets where id = p_external for update;
      if x.id is null or x.organization_id <> e.organization_id then raise exception 'Ticket not found'; end if;
    elsif code is not null then
      select * into x from public.ticketing_external_tickets
       where event_id = p_event and barcode is not null
         and (barcode = code or (char_length(barcode) >= 8 and position(barcode in code) > 0))
       order by (barcode = code) desc limit 1 for update;
      if x.id is null then
        -- On another of the organization's events?
        select * into x from public.ticketing_external_tickets
         where organization_id = e.organization_id and barcode is not null
           and (barcode = code or (char_length(barcode) >= 8 and position(barcode in code) > 0))
         limit 1;
      end if;
    else
      raise exception 'Nothing to scan';
    end if;
    if x.id is null then
      -- Not on any list (for example a Posh QR): kept as evidence; staff can search the guest list.
      platform := 'unknown';
      result := 'invalid';
    else
      platform := x.platform;
      admitted := public.ticketing_external_admitted(x.id);
      if x.event_id <> p_event then result := 'wrong_event';
      elsif x.status <> 'valid' then result := 'revoked';
      elsif admitted >= x.admissions then result := 'duplicate';
      else result := 'accepted'; end if;
    end if;
  end if;

  insert into public.ticketing_scan_events(event_id, ticket_id, external_ticket_id, device_id, actor_user_id, action, result,
    client_event_ref, offline, occurred_at, platform, scanned_code, external_order_ref, method)
  values (p_event, t.id, x.id, p_device, p_actor, 'check_in', result, p_client_ref, coalesce(p_offline, false),
    coalesce(p_occurred_at, now()), platform, code, nullif(x.external_order_ref, ''), p_method)
  returning * into saved;
  return jsonb_build_object('scanId', saved.id, 'result', result, 'platform', platform, 'ticketId', t.id,
    'externalTicketId', x.id, 'externalOrderRef', nullif(x.external_order_ref, ''), 'holderName', x.holder_name,
    'ticketType', x.ticket_type, 'admissions', x.admissions,
    'admitted', case when x.id is null then null else public.ticketing_external_admitted(x.id) end,
    'idempotent', false);
end $$;

-- Undo the last check-in of an imported ticket (staff mistake at the door).
create or replace function public.ticketing_reverse_external_scan(p_external uuid, p_device uuid, p_actor uuid,
  p_client_ref text, p_occurred_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.ticketing_external_tickets%rowtype; last_checkin public.ticketing_scan_events%rowtype;
        existing public.ticketing_scan_events%rowtype; saved public.ticketing_scan_events%rowtype;
begin
  select * into existing from public.ticketing_scan_events where device_id = p_device and client_event_ref = p_client_ref;
  if existing.id is not null then return jsonb_build_object('scanId', existing.id, 'result', existing.result); end if;
  select * into x from public.ticketing_external_tickets where id = p_external for update;
  if x.id is null then raise exception 'Ticket not found'; end if;
  if not exists(select 1 from public.ticketing_scanner_devices d where d.id = p_device and d.user_id = p_actor
                  and d.organization_id = x.organization_id and d.status = 'active') then
    raise exception 'Scanner device is not enrolled';
  end if;
  if not public.ticketing_actor_can_scan(x.event_id, p_actor) then raise exception 'Scanner is not assigned'; end if;
  select * into last_checkin from public.ticketing_scan_events s
   where s.external_ticket_id = x.id and s.action = 'check_in' and s.result = 'accepted'
     and not exists(select 1 from public.ticketing_scan_events r where r.external_ticket_id = x.id and r.action = 'reversal'
                     and r.result = 'reversed' and r.metadata->>'reversedScanId' = s.id::text)
   order by s.occurred_at desc limit 1;
  if last_checkin.id is null then raise exception 'This guest isn''t checked in'; end if;
  insert into public.ticketing_scan_events(event_id, external_ticket_id, device_id, actor_user_id, action, result,
    client_event_ref, occurred_at, platform, external_order_ref, method, metadata)
  values (x.event_id, x.id, p_device, p_actor, 'reversal', 'reversed', p_client_ref, coalesce(p_occurred_at, now()),
    x.platform, nullif(x.external_order_ref, ''), 'manual', jsonb_build_object('reversedScanId', last_checkin.id))
  returning * into saved;
  return jsonb_build_object('scanId', saved.id, 'result', 'reversed', 'externalTicketId', x.id);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Importing, listing, the scan log and evidence
-- ---------------------------------------------------------------------------------------------
-- Adds or updates imported tickets for an event (managers). A re-import never duplicates.
create or replace function public.ticketing_import_external_tickets(p_event text, p_platform text, p_rows jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.ticketing_events%rowtype; row jsonb; added integer := 0; updated integer := 0; unchanged integer := 0;
        before public.ticketing_external_tickets%rowtype; ref text; status text; admissions integer;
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
    select * into before from public.ticketing_external_tickets
     where event_id = p_event and platform = p_platform and external_attendee_ref = ref;
    insert into public.ticketing_external_tickets(organization_id, event_id, platform, external_event_ref, external_order_ref,
      external_attendee_ref, barcode, holder_name, email, phone, ticket_type, admissions, status, source)
    values (e.organization_id, p_event, p_platform, left(coalesce(row->>'externalEventRef', ''), 200),
      left(coalesce(row->>'externalOrderRef', ''), 200), ref, nullif(left(trim(coalesce(row->>'barcode', '')), 200), ''),
      left(trim(coalesce(row->>'holderName', '')), 300), left(lower(trim(coalesce(row->>'email', ''))), 320),
      left(trim(coalesce(row->>'phone', '')), 50), left(coalesce(row->>'ticketType', ''), 200), admissions, status,
      left(coalesce(p_source, ''), 200))
    on conflict (event_id, platform, external_attendee_ref) do update set
      external_event_ref = excluded.external_event_ref, external_order_ref = excluded.external_order_ref,
      barcode = excluded.barcode, holder_name = excluded.holder_name, email = excluded.email, phone = excluded.phone,
      ticket_type = excluded.ticket_type, admissions = excluded.admissions, status = excluded.status,
      source = excluded.source, updated_at = now();
    if before.id is null then added := added + 1;
    elsif before.holder_name is distinct from left(trim(coalesce(row->>'holderName', '')), 300)
       or before.status is distinct from status or before.admissions is distinct from admissions
       or before.barcode is distinct from nullif(left(trim(coalesce(row->>'barcode', '')), 200), '') then
      updated := updated + 1;
    else unchanged := unchanged + 1; end if;
  end loop;
  insert into public.ticketing_audit_events(organization_id, event_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (e.organization_id, p_event, auth.uid(), 'door.external_import', 'ticketing_external_tickets', p_platform,
    jsonb_build_object('added', added, 'updated', updated, 'unchanged', unchanged, 'source', p_source));
  return jsonb_build_object('added', added, 'updated', updated, 'unchanged', unchanged);
end $$;

-- The event's imported guests for the door (people who may scan it).
create or replace function public.ticketing_list_external_tickets(p_event text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e public.ticketing_events%rowtype;
begin
  select * into e from public.ticketing_events where event_id = p_event;
  if e.event_id is null or not (public.ticketing_can_scan_event(p_event)
     or public.ticketing_has_capability(e.organization_id, 'ticketing.manage')) then
    raise exception 'Access denied';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'platform', x.platform, 'orderRef', x.external_order_ref,
      'barcode', x.barcode, 'holderName', x.holder_name, 'email', x.email, 'phone', x.phone, 'ticketType', x.ticket_type,
      'admissions', x.admissions, 'admitted', public.ticketing_external_admitted(x.id), 'status', x.status,
      'importedAt', x.imported_at) order by x.holder_name)
    from public.ticketing_external_tickets x where x.event_id = p_event), '[]'::jsonb);
end $$;

-- EventLink's scan log for an event: every scan, every platform.
create or replace function public.ticketing_scan_log(p_event text, p_limit integer default 200, p_offset integer default 0,
  p_platform text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ticketing_can_scan_event(p_event) then raise exception 'Access denied'; end if;
  return coalesce((select jsonb_agg(r order by r->>'occurredAt' desc) from (
    select jsonb_build_object('id', s.id, 'occurredAt', s.occurred_at, 'receivedAt', s.received_at, 'action', s.action,
      'result', s.result, 'platform', s.platform, 'method', s.method, 'offline', s.offline,
      'staff', coalesce(nullif(p.display_name, ''), 'Staff'), 'device', coalesce(d.name, ''),
      'code', coalesce(s.scanned_code, ''), 'orderRef', coalesce(s.external_order_ref, o.id::text, ''),
      'holderName', coalesce(nullif(x.holder_name, ''), t.attendee_name, ''),
      'ticketId', s.ticket_id, 'externalTicketId', s.external_ticket_id) as r
      from public.ticketing_scan_events s
      left join public.profiles p on p.user_id = s.actor_user_id
      left join public.ticketing_scanner_devices d on d.id = s.device_id
      left join public.ticketing_tickets t on t.id = s.ticket_id
      left join public.ticketing_orders o on o.id = t.order_id
      left join public.ticketing_external_tickets x on x.id = s.external_ticket_id
     where s.event_id = p_event and (p_platform is null or s.platform = p_platform)
     order by s.occurred_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 1000)) offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb);
end $$;

-- One ticket's or order's evidence: who bought it and every scan (managers).
create or replace function public.ticketing_order_evidence(p_ticket uuid default null, p_external uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t public.ticketing_tickets%rowtype; o public.ticketing_orders%rowtype; x public.ticketing_external_tickets%rowtype;
        org uuid; event_ref text;
begin
  if p_ticket is not null then
    select * into t from public.ticketing_tickets where id = p_ticket;
    select * into o from public.ticketing_orders where id = t.order_id;
    org := o.organization_id; event_ref := o.event_id;
  elsif p_external is not null then
    select * into x from public.ticketing_external_tickets where id = p_external;
    org := x.organization_id; event_ref := x.event_id;
  end if;
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  return jsonb_build_object(
    'platform', case when p_ticket is not null then 'eventlink' else x.platform end,
    'event', (select jsonb_build_object('id', ew.id, 'name', coalesce(ew.data->>'name', ''), 'date', coalesce(ew.data->>'date', ''),
                'venue', coalesce(ew.data->>'venue', '')) from public.events ew where ew.id = event_ref),
    'orderRef', case when p_ticket is not null then o.id::text else x.external_order_ref end,
    'purchasedAt', case when p_ticket is not null then coalesce(o.confirmed_at, o.created_at) end,
    'holderName', case when p_ticket is not null then coalesce(t.attendee_name, o.purchaser_snapshot->>'name', '') else x.holder_name end,
    'email', case when p_ticket is not null then coalesce(o.purchaser_snapshot->>'email', '') else x.email end,
    'ticketType', case when p_ticket is not null then '' else x.ticket_type end,
    'admissions', case when p_ticket is not null then 1 else x.admissions end,
    'status', case when p_ticket is not null then t.status else x.status end,
    'totalMinor', case when p_ticket is not null then o.total_minor end,
    'scans', coalesce((select jsonb_agg(jsonb_build_object('occurredAt', s.occurred_at, 'action', s.action, 'result', s.result,
        'method', s.method, 'offline', s.offline, 'staff', coalesce(nullif(p.display_name, ''), 'Staff'),
        'device', coalesce(d.name, '')) order by s.occurred_at)
      from public.ticketing_scan_events s
      left join public.profiles p on p.user_id = s.actor_user_id
      left join public.ticketing_scanner_devices d on d.id = s.device_id
     where (p_ticket is not null and s.ticket_id = p_ticket) or (p_external is not null and s.external_ticket_id = p_external)),
     '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Posh webhook capture (records what Posh sends; nothing is processed)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_capture_tokens (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);
alter table public.ticketing_capture_tokens enable row level security;
revoke all on public.ticketing_capture_tokens from public, anon, authenticated;
grant all on public.ticketing_capture_tokens to service_role;

create table if not exists public.ticketing_webhook_captures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  platform text not null default 'posh',
  payload jsonb not null,
  headers jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  constraint ticketing_webhook_captures_size_check check (pg_column_size(payload) < 256000)
);
create index if not exists ticketing_webhook_captures_org_idx on public.ticketing_webhook_captures(organization_id, received_at desc);
alter table public.ticketing_webhook_captures enable row level security;
revoke all on public.ticketing_webhook_captures from public, anon, authenticated;
grant all on public.ticketing_webhook_captures to service_role;

-- The organization's capture address token (managers), made the first time it's asked for.
create or replace function public.ticketing_capture_token(p_org uuid default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare org uuid := public.ticketing_home_org(p_org); value text;
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  select token into value from public.ticketing_capture_tokens where organization_id = org;
  if value is null then
    value := encode(gen_random_bytes(24), 'hex');
    insert into public.ticketing_capture_tokens(organization_id, token) values (org, value)
    on conflict (organization_id) do nothing;
    select token into value from public.ticketing_capture_tokens where organization_id = org;
  end if;
  return value;
end $$;

create or replace function public.ticketing_record_capture(p_token text, p_platform text, p_payload jsonb, p_headers jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  select organization_id into org from public.ticketing_capture_tokens where token = p_token;
  if org is null then return false; end if;
  -- A flood guard: the address is a secret, but it's still open to anyone who has it.
  if (select count(*) from public.ticketing_webhook_captures c
       where c.organization_id = org and c.received_at > now() - interval '1 minute') >= 30 then
    return false;
  end if;
  insert into public.ticketing_webhook_captures(organization_id, platform, payload, headers)
  values (org, coalesce(nullif(p_platform, ''), 'posh'), p_payload, coalesce(p_headers, '{}'::jsonb));
  -- Keep the latest 50.
  delete from public.ticketing_webhook_captures c where c.organization_id = org and c.id in (
    select id from public.ticketing_webhook_captures where organization_id = org order by received_at desc offset 50);
  return true;
end $$;

create or replace function public.ticketing_list_captures(p_org uuid default null, p_limit integer default 5)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org);
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'platform', c.platform, 'receivedAt', c.received_at,
      'payload', c.payload) order by c.received_at desc)
    from (select * from public.ticketing_webhook_captures where organization_id = org order by received_at desc
           limit greatest(1, least(coalesce(p_limit, 5), 50))) c), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Attendance report, emailed to the organization's owners and managers after each event
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_events add column if not exists attendance_report_sent_at timestamptz;

-- Queues one report per event, six hours after it ends (events in the last three days with scans).
create or replace function public.ticketing_enqueue_attendance_reports()
returns integer language plpgsql security definer set search_path = public as $$
declare e record; n integer := 0;
begin
  for e in select te.event_id, te.organization_id, times.ends_at
             from public.ticketing_events te
             cross join lateral public.ticketing_event_times(te.event_id) times
            where te.attendance_report_sent_at is null and times.ends_at is not null
              and times.ends_at + interval '6 hours' <= now() and times.ends_at > now() - interval '3 days'
              and exists(select 1 from public.ticketing_scan_events s where s.event_id = te.event_id)
            for update of te skip locked loop
    insert into public.ticketing_outbox_jobs(organization_id, event_id, job_kind, payload)
    values (e.organization_id, e.event_id, 'attendance_report', jsonb_build_object('eventId', e.event_id));
    update public.ticketing_events set attendance_report_sent_at = now() where event_id = e.event_id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- What the report says: who was let in, split by platform, and who it goes to.
create or replace function public.ticketing_attendance_report(p_event text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', (select jsonb_build_object('name', coalesce(ew.data->>'name', ''), 'date', coalesce(ew.data->>'date', ''),
                'venue', coalesce(ew.data->>'venue', '')) from public.events ew where ew.id = p_event),
    'recipients', coalesce((select jsonb_agg(distinct lower(u.email::text))
       from public.ticketing_events te
       join public.organization_memberships m on m.organization_id = te.organization_id and m.active and m.status = 'active'
            and m.role in ('owner_admin', 'manager_producer')
       join auth.users u on u.id = m.user_id
      where te.event_id = p_event and u.email is not null), '[]'::jsonb),
    'admitted', coalesce((select jsonb_agg(jsonb_build_object('platform', s.platform, 'occurredAt', s.occurred_at,
        'holderName', coalesce(nullif(x.holder_name, ''), t.attendee_name, ''),
        'orderRef', coalesce(s.external_order_ref, t.order_id::text, ''), 'ticketType', coalesce(x.ticket_type, ''),
        'staff', coalesce(nullif(p.display_name, ''), 'Staff'), 'method', s.method) order by s.platform, s.occurred_at)
      from public.ticketing_scan_events s
      left join public.ticketing_tickets t on t.id = s.ticket_id
      left join public.ticketing_external_tickets x on x.id = s.external_ticket_id
      left join public.profiles p on p.user_id = s.actor_user_id
     where s.event_id = p_event and s.action = 'check_in' and s.result = 'accepted'
       and not exists(select 1 from public.ticketing_scan_events r where r.action = 'reversal' and r.result = 'reversed'
                       and r.metadata->>'reversedScanId' = s.id::text)), '[]'::jsonb))
$$;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('ticketing-attendance-reports', '*/15 * * * *', 'select public.ticketing_enqueue_attendance_reports()');
  end if;
end $$;

-- What an enrolled scanner carries offline for imported tickets: a SHA-256 of each barcode (never the
-- barcode itself), the admissions still left and the status. Posh guests without a code aren't in it.
create or replace function public.ticketing_external_manifest(p_event text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'platform', x.platform,
           'barcodeHash', encode(sha256(convert_to(x.barcode, 'UTF8')), 'hex'),
           'barcodeLength', char_length(x.barcode),
           'admissionsLeft', greatest(0, x.admissions - public.ticketing_external_admitted(x.id)),
           'status', x.status) order by x.id), '[]'::jsonb)
    from public.ticketing_external_tickets x
   where x.event_id = p_event and x.barcode is not null
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.ticketing_external_admitted(uuid)',
    'public.ticketing_accept_door_scan(text, text, uuid, uuid, uuid, uuid, text, timestamptz, boolean, text)',
    'public.ticketing_reverse_external_scan(uuid, uuid, uuid, text, timestamptz)',
    'public.ticketing_record_capture(text, text, jsonb, jsonb)',
    'public.ticketing_enqueue_attendance_reports()',
    'public.ticketing_attendance_report(text)',
    'public.ticketing_external_manifest(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array[
    'public.ticketing_eventbrite_status(uuid)',
    'public.ticketing_import_external_tickets(text, text, jsonb, text)',
    'public.ticketing_list_external_tickets(text)',
    'public.ticketing_scan_log(text, integer, integer, text)',
    'public.ticketing_order_evidence(uuid, uuid)',
    'public.ticketing_capture_token(uuid)',
    'public.ticketing_list_captures(uuid, integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end $$;
