-- EventLink baseline schema.
--
-- EventLink is a standalone copy of Covert Tickets. This file recreates every ticketing table,
-- function, policy, trigger, view, storage bucket and scheduled job the ticketing app uses,
-- with no tie to Covert OS. The few Covert OS pieces ticketing relied on are rebuilt here as
-- small standalone tables with the same names and columns, so the ticketing SQL is unchanged:
--   organizations, organization_memberships, invitations, profiles, venues
--   events  (was the Covert OS events table: the event's name, date, venue, city, timezone and
--            times live in the same `data` JSON keys)
-- Covert OS crew, channels, tasks, documents, readiness templates and per-person permissions
-- are not part of EventLink.
--
-- Section 1 (this part) is written by hand. Section 2 is generated from the final ticketing
-- schema. Section 3 holds the EventLink versions of the functions that touched Covert OS.

set check_function_bodies = false;

-- ---------------------------------------------------------------------------------------------
-- 1. Core: extensions, roles, organizations, members, invitations, profiles, venues, events
-- ---------------------------------------------------------------------------------------------

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Same role names as Covert Tickets so the ported ticketing SQL keeps working.
--   owner_admin       organization owner (full access, billing, team)
--   manager_producer  manager (full ticketing access, team)
--   crew              staff; ticketing access is set per person in ticketing_staff_access
--   talent            reserved (unused by EventLink)
create type public.app_role as enum ('owner_admin', 'manager_producer', 'crew', 'talent');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  logo_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_slug_key unique (slug),
  constraint organizations_name_check check (char_length(name) between 1 and 160),
  constraint organizations_slug_check check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 3 and 48),
  constraint organizations_logo_url_check check (logo_url is null or char_length(logo_url) <= 1000)
);
comment on table public.organizations is
  'One row per promoter organization (tenant). slug is its public page: /<slug>.';

create table public.organization_memberships (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  active boolean not null default true,
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'active',
  primary key (organization_id, user_id),
  constraint organization_memberships_status_check
    check (status in ('pending', 'active', 'denied', 'deactivated'))
);
create index organization_memberships_user_idx on public.organization_memberships(user_id);
comment on table public.organization_memberships is
  'Who belongs to an organization and their role. A login may belong to many organizations.';

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role public.app_role not null,
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_check check (expires_at > created_at)
);
create index invitations_org_idx on public.invitations(organization_id);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  phone_e164 text,
  avatar_url text,
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_check check (char_length(display_name) between 1 and 160),
  constraint profiles_phone_e164_check check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);
comment on table public.profiles is 'Name and contact details for each staff login (auth.users).';

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  city text not null,
  region text not null default '',
  country text not null default 'US',
  address text not null default '',
  capacity integer,
  website text not null default '',
  notes text not null default '',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  latitude double precision,
  longitude double precision,
  constraint venues_address_check check (char_length(address) <= 300),
  constraint venues_capacity_check check (capacity is null or capacity > 0),
  constraint venues_city_check check (char_length(trim(city)) between 1 and 160),
  constraint venues_coordinates_pair_check check ((latitude is null) = (longitude is null)),
  constraint venues_country_check check (char_length(trim(country)) between 1 and 80),
  constraint venues_latitude_check check (latitude is null or latitude between -90 and 90),
  constraint venues_longitude_check check (longitude is null or longitude between -180 and 180),
  constraint venues_name_check check (char_length(trim(name)) between 1 and 200),
  constraint venues_notes_check check (char_length(notes) <= 2000),
  constraint venues_region_check check (char_length(region) <= 80),
  constraint venues_website_check check (char_length(website) <= 300)
);
create index venues_org_city_idx on public.venues(organization_id, lower(city));
create unique index venues_org_name_city_idx on public.venues(organization_id, lower(name), lower(city));
comment on table public.venues is 'Each organization''s saved venues. Events link with events.venue_id.';

create table public.events (
  id text primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  data jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 0,
  venue_id uuid references public.venues(id) on delete set null,
  constraint events_version_check check (version >= 0),
  constraint events_data_check check (jsonb_typeof(data) = 'object')
);
create index events_org_idx on public.events(organization_id);
create index events_venue_idx on public.events(venue_id) where venue_id is not null;
comment on table public.events is
  'Event details (name, type, date, venue, venueId, city, timezone, brief.doors, brief.showStart) '
  'as JSON in data, saved with an optimistic version. Ticketing settings live in ticketing_events.';

-- Role helpers (same signatures as Covert Tickets). All answer for the signed-in user.
create or replace function public.current_org_role(target_organization_id uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.organization_memberships
   where organization_id = target_organization_id and user_id = auth.uid()
     and active = true and status = 'active'
   limit 1
$$;

create or replace function public.is_org_member(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_org_role(target_organization_id) is not null
$$;

create or replace function public.is_org_manager(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_org_role(target_organization_id) in ('owner_admin', 'manager_producer'), false)
$$;

create or replace function public.is_org_owner(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_org_role(target_organization_id) = 'owner_admin', false)
$$;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;

create or replace function public.venues_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

-- events.venue_id mirrors data.venueId when it names one of the organization's venues.
create or replace function public.events_link_venue()
returns trigger language plpgsql security definer set search_path = public as $$
declare raw text := nullif(new.data ->> 'venueId', ''); vid uuid;
begin
  if raw is not null and raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select v.id into vid from public.venues v
     where v.id = raw::uuid and v.organization_id = new.organization_id;
  end if;
  new.venue_id := vid;
  return new;
end $$;

-- data.version always equals the version column.
create or replace function public.events_sync_version()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.data -> 'version') is distinct from to_jsonb(new.version) then
    new.data := jsonb_set(new.data, '{version}', to_jsonb(new.version));
  end if;
  return new;
end $$;

-- Every new login gets a profile (staff names come from here; fans also have ticketing_fan_accounts).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''),
                  nullif(new.raw_user_meta_data ->> 'full_name', ''),
                  nullif(new.raw_user_meta_data ->> 'name', ''),
                  nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                  'Member'), 160),
    coalesce(nullif(new.raw_user_meta_data ->> 'avatar_url', ''), nullif(new.raw_user_meta_data ->> 'picture', ''))
  ) on conflict (user_id) do nothing;
  return new;
end $$;

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger memberships_updated_at before update on public.organization_memberships
  for each row execute function public.set_updated_at();
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger venues_touch before update on public.venues
  for each row execute function public.venues_touch();
create trigger events_link_venue before insert or update of data on public.events
  for each row execute function public.events_link_venue();
create trigger events_sync_version before insert or update of data, version on public.events
  for each row execute function public.events_sync_version();
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------------------------
-- 2. Ticketing schema (from Covert Tickets, standalone)
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."ticketing_accept_scan"("p_event" "text", "p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone, "p_offline" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare t public.ticketing_tickets%rowtype; existing public.ticketing_scan_events%rowtype; result text;
begin
  if not exists(select 1 from public.ticketing_scanner_devices d where d.id=p_device and d.user_id=p_actor and d.status='active') then
    raise exception 'Scanner device is not enrolled';
  end if;
  if not public.ticketing_actor_can_scan(p_event,p_actor) then raise exception 'Scanner is not assigned'; end if;
  select * into existing from public.ticketing_scan_events where device_id=p_device and client_event_ref=p_client_event_ref;
  if existing.id is not null then return jsonb_build_object('scanId',existing.id,'result',existing.result); end if;
  select * into t from public.ticketing_tickets where id=p_ticket for update;
  if t.id is null then raise exception 'Ticket not found';
  elsif t.event_id<>p_event then result:='wrong_event';
  elsif t.status<>'valid' then result:='revoked';
  elsif exists(select 1 from public.ticketing_scan_events s where s.ticket_id=t.id and s.action='check_in' and s.result='accepted'
    and not exists(select 1 from public.ticketing_scan_events r where r.ticket_id=t.id and r.action='reversal'
      and r.result='reversed' and r.metadata->>'reversedScanId'=s.id::text))
    then result:='duplicate';
  else result:='accepted'; end if;
  insert into public.ticketing_scan_events(event_id,ticket_id,device_id,actor_user_id,action,result,client_event_ref,offline,occurred_at)
  values(p_event,p_ticket,p_device,p_actor,'check_in',result,p_client_event_ref,p_offline,p_occurred_at) returning * into existing;
  return jsonb_build_object('scanId',existing.id,'result',result,'ticketId',p_ticket);
end $$;

ALTER FUNCTION "public"."ticketing_accept_scan"("p_event" "text", "p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone, "p_offline" boolean) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_access_level"("p_org" "uuid") RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select public.ticketing_member_access_level(p_org,auth.uid())
$$;

ALTER FUNCTION "public"."ticketing_access_level"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_actor_can_scan"("p_event" "text", "p_actor" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce((
    select case public.ticketing_member_access_level(e.organization_id,p_actor)
      when 'owner' then true
      when 'manager' then true
      when 'full' then true
      when 'door' then true
      when 'event_door' then exists(
        select 1 from public.ticketing_event_assignments a
         where a.event_id=e.event_id and a.user_id=p_actor
           and a.assignment_role in ('manager','scanner')
           and (a.valid_from is null or a.valid_from<=now())
           and (a.valid_until is null or a.valid_until>=now()))
      else false
    end
      from public.ticketing_events e
     where e.event_id=p_event),false)
$$;

ALTER FUNCTION "public"."ticketing_actor_can_scan"("p_event" "text", "p_actor" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_apply_dispute"("p_provider" "text", "p_payment_ref" "text", "p_outcome" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare pay public.ticketing_payments%rowtype; o public.ticketing_orders%rowtype; ticket record;
begin
  if p_outcome not in ('open','won','lost') then raise exception 'Invalid dispute outcome'; end if;
  select * into pay from public.ticketing_payments where provider=p_provider and provider_reference=p_payment_ref for update;
  if pay.id is null then return jsonb_build_object('status','ignored'); end if;
  select * into o from public.ticketing_orders where id=pay.order_id for update;
  if p_outcome='open' then
    update public.ticketing_orders set status='disputed',payment_status='disputed',updated_at=now() where id=o.id;
    update public.ticketing_payments set status='disputed',updated_at=now() where id=pay.id;
    insert into public.ticketing_alerts(organization_id,event_id,severity,kind,message)
    values(o.organization_id,o.event_id,'critical','payment_disputed','A buyer disputed the charge for order '||o.id::text||'.');
  elsif p_outcome='won' then
    update public.ticketing_orders set status=case when refunded_minor>0 then 'partially_refunded' else 'confirmed' end,
      payment_status=case when refunded_minor>0 then 'partially_refunded' else 'paid' end,updated_at=now() where id=o.id;
    update public.ticketing_payments set status=case when o.refunded_minor>0 then 'partially_refunded' else 'succeeded' end,
      updated_at=now() where id=pay.id;
  else
    for ticket in select t.id,p.inventory_pool_id from public.ticketing_tickets t
        join public.ticketing_order_items oi on oi.id=t.order_item_id
        left join public.ticketing_products p on p.id=oi.product_id
       where t.order_id=o.id and t.status='valid' loop
      update public.ticketing_tickets set status='revoked',revoked_at=now() where id=ticket.id;
      if ticket.inventory_pool_id is not null then
        update public.ticketing_inventory_pools set sold=greatest(sold-1,0),version=version+1,updated_at=now()
         where id=ticket.inventory_pool_id;
      end if;
    end loop;
    update public.ticketing_orders set status='refunded',payment_status='refunded',refunded_minor=total_minor,updated_at=now()
     where id=o.id;
    update public.ticketing_payments set status='refunded',updated_at=now() where id=pay.id;
  end if;
  insert into public.ticketing_audit_events(organization_id,event_id,action,subject_table,subject_ref,metadata)
  values(o.organization_id,o.event_id,'ticketing.dispute_'||p_outcome,'ticketing_orders',o.id::text,
    jsonb_build_object('paymentRef',p_payment_ref));
  return jsonb_build_object('status',p_outcome,'orderId',o.id);
end $$;

ALTER FUNCTION "public"."ticketing_apply_dispute"("p_provider" "text", "p_payment_ref" "text", "p_outcome" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_apply_refund_result"("p_refund" "uuid", "p_status" "text", "p_provider_reference" "text", "p_failure" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare r public.ticketing_refunds%rowtype; o public.ticketing_orders%rowtype; new_status text; ticket record;
        revoke_ids uuid[]; fully boolean;
begin
  if p_status not in ('succeeded','failed','cancelled') then raise exception 'Invalid refund status'; end if;
  select * into r from public.ticketing_refunds where id=p_refund for update;
  if r.id is null then raise exception 'Refund not found'; end if;
  if r.status in ('succeeded','failed','cancelled') then
    return jsonb_build_object('refundId',r.id,'status',r.status,'idempotent',true);
  end if;
  if p_status<>'succeeded' then
    update public.ticketing_refunds set status=p_status,failure_message=left(p_failure,1000),
      provider_reference=coalesce(p_provider_reference,provider_reference),processed_at=now(),updated_at=now()
     where id=r.id;
    return jsonb_build_object('refundId',r.id,'status',p_status);
  end if;
  select * into o from public.ticketing_orders where id=r.order_id for update;
  fully:=o.refunded_minor+r.amount_minor>=o.total_minor
         or (o.refunded_minor-o.fee_refunded_minor)+(r.amount_minor-r.fee_refund_minor)>=o.subtotal_minor-o.discount_minor;
  new_status:=case when o.refunded_minor+r.amount_minor>=o.total_minor then 'refunded' else 'partially_refunded' end;
  update public.ticketing_orders set refunded_minor=least(total_minor,refunded_minor+r.amount_minor),
    fee_refunded_minor=least(fee_minor,fee_refunded_minor+r.fee_refund_minor),
    status=case when status in ('cancelled','disputed') then status else new_status end,
    payment_status=case when payment_status='disputed' then payment_status else new_status end,updated_at=now()
   where id=o.id;
  update public.ticketing_payments set status=new_status,updated_at=now() where id=r.payment_id;
  revoke_ids:=case when array_length(r.ticket_ids,1) is not null then r.ticket_ids
                   when fully then (select coalesce(array_agg(t.id),'{}'::uuid[]) from public.ticketing_tickets t
                                     where t.order_id=o.id and t.status='valid')
                   else '{}'::uuid[] end;
  for ticket in select t.id,p.inventory_pool_id from public.ticketing_tickets t
      join public.ticketing_order_items oi on oi.id=t.order_item_id
      left join public.ticketing_products p on p.id=oi.product_id
     where t.id=any(revoke_ids) and t.status='valid' loop
    update public.ticketing_tickets set status='refunded',revoked_at=now() where id=ticket.id;
    if ticket.inventory_pool_id is not null then
      update public.ticketing_inventory_pools set sold=greatest(sold-1,0),version=version+1,updated_at=now()
       where id=ticket.inventory_pool_id;
    end if;
  end loop;
  if fully then
    update public.ticketing_reserved_units set status='available',order_id=null where order_id=o.id and status='sold';
  end if;
  update public.ticketing_refunds set status='succeeded',provider_reference=coalesce(p_provider_reference,provider_reference),
    processed_by=coalesce(auth.uid(),processed_by),processed_at=now(),updated_at=now() where id=r.id;
  if r.request_id is not null then
    update public.ticketing_order_requests set status='approved',resolved_at=now(),updated_at=now(),
      resolution_note=coalesce(resolution_note,'Refunded')
     where id=r.request_id and status='requested';
    update public.ticketing_alerts set resolved_at=now()
     where event_id=o.event_id and kind='cancellation_requested' and resolved_at is null
       and message='Cancellation requested for order '||o.id::text||'.';
    if fully then update public.ticketing_orders set status='cancelled',updated_at=now() where id=o.id; end if;
  end if;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(o.organization_id,o.event_id,auth.uid(),'ticketing.refund_succeeded','ticketing_refunds',r.id::text,
    jsonb_build_object('orderId',o.id,'amountMinor',r.amount_minor,'feeRefundMinor',r.fee_refund_minor,
      'ticketsRevoked',coalesce(array_length(revoke_ids,1),0)));
  return jsonb_build_object('refundId',r.id,'status','succeeded','orderStatus',new_status);
end $$;

ALTER FUNCTION "public"."ticketing_apply_refund_result"("p_refund" "uuid", "p_status" "text", "p_provider_reference" "text", "p_failure" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_attach_checkout_session"("p_hold" "uuid", "p_session" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  update public.ticketing_inventory_holds set provider_checkout_ref=p_session
   where id=p_hold and (provider_checkout_ref is null or provider_checkout_ref=p_session);
  if not found then raise exception 'Checkout already started for this hold'; end if;
end $$;

ALTER FUNCTION "public"."ticketing_attach_checkout_session"("p_hold" "uuid", "p_session" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_attach_hold_link"("p_hold" "uuid", "p_ref" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare link uuid;
begin
  if p_hold is null or p_ref is null or char_length(p_ref) > 40 then return false; end if;
  select l.id into link
    from public.ticketing_inventory_holds h
    join public.ticketing_event_links l on l.event_id = h.event_id and l.code = lower(trim(p_ref)) and l.archived_at is null
   where h.id = p_hold;
  if link is null then return false; end if;
  update public.ticketing_inventory_holds set tracking_link_id = link
   where id = p_hold and tracking_link_id is null;
  return found;
end $$;

ALTER FUNCTION "public"."ticketing_attach_hold_link"("p_hold" "uuid", "p_ref" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_begin_automation_run"("p_run" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare run public.ticketing_automation_runs%rowtype; rule public.ticketing_automation_rules%rowtype;
        service boolean; recipients jsonb; current_start timestamptz; definition jsonb; reason text;
begin
  select * into run from public.ticketing_automation_runs where id=p_run for update;
  if run.id is null or run.status not in ('queued','processing','failed') then
    return jsonb_build_object('status',coalesce(run.status,'missing'),'recipients','[]'::jsonb);
  end if;
  select * into rule from public.ticketing_automation_rules where id=run.rule_id;
  if not rule.enabled then reason:='Automation was turned off';
  elsif rule.trigger_kind not in ('event_cancelled','refund_updated') and exists(
      select 1 from public.ticketing_events e where e.event_id=run.event_id and e.publication_status='cancelled') then
    reason:='Event was cancelled';
  elsif rule.trigger_kind='before_doors' then
    select t.starts_at into current_start from public.ticketing_event_times(run.event_id) t;
    if current_start is distinct from (run.context->>'startsAt')::timestamptz then reason:='Event time changed'; end if;
  end if;
  if reason is not null then
    update public.ticketing_automation_runs set status='cancelled',last_error=reason,completed_at=now(),updated_at=now()
     where id=run.id;
    return jsonb_build_object('status','cancelled','reason',reason,'recipients','[]'::jsonb);
  end if;
  service:=rule.trigger_kind in ('order_confirmed','before_doors','event_changed','event_rescheduled',
                                 'event_cancelled','refund_updated');
  definition:=case when run.context ? 'fanId'
                   then jsonb_build_object('kind','fan_ids','fan_ids',jsonb_build_array(run.context->>'fanId'))
                   else coalesce(run.context->'audience','{"kind":"all_subscribers"}'::jsonb) end;
  select coalesce(jsonb_agg(jsonb_build_object('fanId',x.fan_id,'channel',x.channel,'destination',x.destination,
      'variables',public.ticketing_message_variables(x.fan_id,run.event_id)||coalesce(run.context->'variables','{}'::jsonb))),
      '[]'::jsonb)
    into recipients
    from public.ticketing_reachable(run.organization_id,definition,rule.channel,not service) x
   where not exists(select 1 from public.ticketing_delivery_attempts d where d.automation_run_id=run.id
       and d.fan_id=x.fan_id and d.channel=x.channel and d.status in ('accepted','delivered'));
  update public.ticketing_automation_runs set status='processing',updated_at=now() where id=run.id;
  return jsonb_build_object('status','processing','runId',run.id,'organizationId',run.organization_id,
    'eventId',run.event_id,'triggerKind',rule.trigger_kind,'channel',rule.channel,'subject',rule.subject,
    'template',rule.template,'recipients',recipients);
end $$;

ALTER FUNCTION "public"."ticketing_begin_automation_run"("p_run" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_broadcast_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare payload jsonb; source jsonb; event_ref text;
begin
  source:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  event_ref:=source->>'event_id';
  if event_ref is not null and to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    payload:=jsonb_build_object('eventId',event_ref,'kind',tg_table_name,'occurredAt',clock_timestamp());
    execute 'select realtime.send($1,$2,$3,$4)' using payload,'ticketing_changed','ticketing:event:'||event_ref,true;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $_$;

ALTER FUNCTION "public"."ticketing_broadcast_change"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_campaign_dispatch_batch"("p_campaign" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare c public.ticketing_campaigns%rowtype; recipients jsonb;
begin
  select * into c from public.ticketing_campaigns where id=p_campaign;
  if c.id is null then raise exception 'Campaign not found'; end if;
  update public.ticketing_campaign_recipients r set status='skipped',updated_at=now()
   where r.campaign_id=c.id and r.status in ('pending','queued')
     and not public.ticketing_consent_granted(r.fan_id,r.channel);
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'fanId',r.fan_id,'channel',r.channel,
      'destination',i.normalized_value,'variables',public.ticketing_message_variables(r.fan_id,c.event_id))),'[]'::jsonb)
    into recipients
    from public.ticketing_campaign_recipients r join public.ticketing_fan_identifiers i on i.id=r.identifier_id
   where r.campaign_id=c.id and r.status in ('pending','queued');
  return jsonb_build_object('campaign',jsonb_build_object('id',c.id,'organizationId',c.organization_id,
    'eventId',c.event_id,'status',c.status,'subject',c.subject,'message',c.message),'recipients',recipients);
end $$;

ALTER FUNCTION "public"."ticketing_campaign_dispatch_batch"("p_campaign" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_can_handle_order"("p_org" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select public.ticketing_has_capability(p_org, 'ticketing.orders') or public.ticketing_has_capability(p_org, 'ticketing.manage')
$$;

ALTER FUNCTION "public"."ticketing_can_handle_order"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_can_scan_event"("p_event" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select auth.uid() is not null and public.ticketing_actor_can_scan(p_event,auth.uid())
$$;

ALTER FUNCTION "public"."ticketing_can_scan_event"("p_event" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_cancel_campaign"("p_campaign" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare c public.ticketing_campaigns%rowtype;
begin
  select * into c from public.ticketing_campaigns where id=p_campaign for update;
  if c.id is null or not public.ticketing_has_capability(c.organization_id,'ticketing.campaigns') then raise exception 'Access denied'; end if;
  if c.status not in ('draft','scheduled','queued') then raise exception 'Campaign can no longer be cancelled'; end if;
  update public.ticketing_campaigns set status='cancelled',version=version+1,updated_by=auth.uid(),updated_at=now() where id=c.id;
  update public.ticketing_campaign_recipients set status='cancelled',updated_at=now() where campaign_id=c.id and status in ('pending','queued');
  return jsonb_build_object('campaignId',c.id,'status','cancelled');
end $$;

ALTER FUNCTION "public"."ticketing_cancel_campaign"("p_campaign" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_claim_order"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare o public.ticketing_orders%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into o from public.ticketing_orders where retrieval_token_hash=encode(digest(p_token,'sha256'),'hex')
    and retrieval_token_expires_at>now() for update;
  if o.id is null then raise exception 'Order claim link is invalid or expired'; end if;
  if o.auth_user_id is not null and o.auth_user_id<>auth.uid() then raise exception 'Order is already claimed'; end if;
  update public.ticketing_orders set auth_user_id=auth.uid(),updated_at=now() where id=o.id;
  -- Only someone signed in with the buyer's own email takes over the fan record (and verifies it).
  if o.fan_id is not null and exists(select 1 from public.ticketing_fan_identifiers i
      join auth.users u on u.id=auth.uid()
     where i.fan_id=o.fan_id and i.organization_id=o.organization_id and i.kind='email'
       and i.normalized_value=lower(trim(u.email))) then
    insert into public.ticketing_fan_accounts(organization_id,auth_user_id,fan_id)
    values(o.organization_id,auth.uid(),o.fan_id) on conflict (organization_id,auth_user_id) do nothing;
    update public.ticketing_fan_identifiers set verified_at=coalesce(verified_at,now())
      where fan_id=o.fan_id and organization_id=o.organization_id and kind='email';
  end if;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref)
  values(o.organization_id,o.event_id,auth.uid(),'ticketing.order_claimed','ticketing_orders',o.id::text);
  return jsonb_build_object('orderId',o.id,'status','claimed');
end $$;

ALTER FUNCTION "public"."ticketing_claim_order"("p_token" "text") OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_outbox_jobs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text",
    "order_id" "uuid",
    "job_kind" "text" NOT NULL,
    "payload" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "available_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "locked_at" timestamp with time zone,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_outbox_jobs_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'succeeded'::"text", 'failed'::"text", 'cancelled'::"text"])))
);

ALTER TABLE "public"."ticketing_outbox_jobs" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_claim_outbox"("p_limit" integer DEFAULT 25) RETURNS SETOF "public"."ticketing_outbox_jobs"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  return query
  with claimed as (
    select id from public.ticketing_outbox_jobs
     where status in ('pending','failed') and available_at<=now() and attempts<10
     order by available_at,created_at for update skip locked limit greatest(1,least(p_limit,100))
  )
  update public.ticketing_outbox_jobs j set status='processing',locked_at=now(),attempts=attempts+1,updated_at=now()
   from claimed where j.id=claimed.id returning j.*;
end $$;

ALTER FUNCTION "public"."ticketing_claim_outbox"("p_limit" integer) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_consent_granted"("p_fan" "uuid", "p_channel" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce((select c.state='granted' from public.ticketing_consents c
    where c.fan_id=p_fan and c.channel=p_channel order by c.occurred_at desc,c.id desc limit 1),false)
$$;

ALTER FUNCTION "public"."ticketing_consent_granted"("p_fan" "uuid", "p_channel" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_consume_rate_limit"("p_scope_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare bucket timestamptz; current_count integer;
begin
  if length(p_scope_hash)<32 or p_max_requests<1 or p_window_seconds<1 then raise exception 'Invalid rate limit'; end if;
  bucket:=to_timestamp(floor(extract(epoch from clock_timestamp())/p_window_seconds)*p_window_seconds);
  insert into public.ticketing_rate_limit_buckets(scope_hash,window_started_at,request_count)
  values(p_scope_hash,bucket,1)
  on conflict (scope_hash,window_started_at) do update
    set request_count=public.ticketing_rate_limit_buckets.request_count+1,updated_at=now()
  returning request_count into current_count;
  return current_count<=p_max_requests;
end $$;

ALTER FUNCTION "public"."ticketing_consume_rate_limit"("p_scope_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_create_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_ticket_ids" "uuid"[], "p_refund_fees" boolean, "p_reason" "text", "p_idempotency_key" "text", "p_request" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare o public.ticketing_orders%rowtype; r public.ticketing_refunds%rowtype; pay public.ticketing_payments%rowtype;
        net bigint; ticket_refunded bigint; remaining_ticket bigint; remaining_fee bigint; ticket_part bigint;
        fee_part bigint:=0; tickets uuid[]:=coalesce(p_ticket_ids,'{}'::uuid[]);
begin
  if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Refund reason is required'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key)<8 then raise exception 'Invalid idempotency key'; end if;
  select * into o from public.ticketing_orders where id=p_order for update;
  if o.id is null or not public.ticketing_has_capability(o.organization_id,'ticketing.finance') then raise exception 'Access denied'; end if;
  select * into r from public.ticketing_refunds where order_id=p_order and idempotency_key=p_idempotency_key;
  if r.id is not null then
    select * into pay from public.ticketing_payments where id=r.payment_id;
    return jsonb_build_object('refundId',r.id,'status',r.status,'amountMinor',r.amount_minor,'feeRefundMinor',r.fee_refund_minor,
      'provider',pay.provider,'providerReference',pay.provider_reference,'idempotent',true);
  end if;
  if exists(select 1 from public.ticketing_refunds where order_id=p_order and status in ('requested','processing')) then
    raise exception 'A refund for this order is already in progress';
  end if;
  select * into pay from public.ticketing_payments where order_id=p_order and status in ('succeeded','partially_refunded')
   order by created_at limit 1;
  if pay.id is null then raise exception 'Order has no refundable payment'; end if;
  net:=o.subtotal_minor-o.discount_minor;
  ticket_refunded:=o.refunded_minor-o.fee_refunded_minor;
  remaining_ticket:=greatest(net-ticket_refunded,0);
  remaining_fee:=greatest(o.fee_minor-o.fee_refunded_minor,0);
  if array_length(tickets,1) is not null then
    if exists(select 1 from unnest(tickets) t(id) where not exists(select 1 from public.ticketing_tickets tk
        where tk.id=t.id and tk.order_id=o.id and tk.status='valid')) then
      raise exception 'Choose valid tickets from this order';
    end if;
    select round(sum(oi.line_total_minor::numeric/greatest(oi.admissions,1))
                 *case when o.subtotal_minor>0 then net::numeric/o.subtotal_minor else 0 end)::bigint
      into ticket_part
      from public.ticketing_tickets tk join public.ticketing_order_items oi on oi.id=tk.order_item_id
     where tk.id=any(tickets);
    ticket_part:=least(coalesce(ticket_part,0),remaining_ticket);
  else
    ticket_part:=coalesce(p_amount_minor,remaining_ticket);
  end if;
  if ticket_part<=0 then raise exception 'Refund amount must be positive'; end if;
  if ticket_part>remaining_ticket then raise exception 'Refund exceeds what is left to refund on this order'; end if;
  -- The buyer gets the matching share of the service fee back; the organization pays for it.
  if remaining_fee>0 then
    fee_part:=case when ticket_part>=remaining_ticket then remaining_fee
                   else least(remaining_fee,round(o.fee_minor::numeric*ticket_part/greatest(net,1))::bigint) end;
  end if;
  insert into public.ticketing_refunds(order_id,payment_id,requested_by,amount_minor,reason,idempotency_key,status,
    refund_fees,fee_refund_minor,ticket_ids,request_id)
  values(o.id,pay.id,auth.uid(),ticket_part+fee_part,trim(p_reason),p_idempotency_key,'requested',
    fee_part>0,fee_part,tickets,p_request) returning * into r;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,
    request_ref,metadata) values(o.organization_id,o.event_id,auth.uid(),'ticketing.refund_requested',
      'ticketing_refunds',r.id::text,p_idempotency_key,jsonb_build_object('orderId',o.id,'amountMinor',r.amount_minor,
      'feeRefundMinor',fee_part,'tickets',tickets,'provider',pay.provider));
  if pay.provider='cash' then
    perform public.ticketing_apply_refund_result(r.id,'succeeded','cash-refund-'||r.id::text,null);
    select * into r from public.ticketing_refunds where id=r.id;
  end if;
  return jsonb_build_object('refundId',r.id,'status',r.status,'amountMinor',r.amount_minor,'feeRefundMinor',fee_part,
    'provider',pay.provider,'providerReference',pay.provider_reference,'idempotent',false);
end $$;

ALTER FUNCTION "public"."ticketing_create_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_ticket_ids" "uuid"[], "p_refund_fees" boolean, "p_reason" "text", "p_idempotency_key" "text", "p_request" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_delete_automation"("p_rule" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare r public.ticketing_automation_rules%rowtype;
begin
  select * into r from public.ticketing_automation_rules where id=p_rule for update;
  if r.id is null or not public.ticketing_has_capability(r.organization_id,'ticketing.campaigns') then
    raise exception 'Access denied';
  end if;
  if r.system_key is not null then raise exception 'System messages cannot be deleted'; end if;
  if exists(select 1 from public.ticketing_automation_runs where rule_id=r.id) then
    update public.ticketing_automation_rules set enabled=false,version=version+1,updated_by=auth.uid(),updated_at=now()
      where id=r.id;
    return jsonb_build_object('automationId',r.id,'archived',true);
  end if;
  delete from public.ticketing_automation_rules where id=r.id;
  return jsonb_build_object('automationId',r.id,'deleted',true);
end $$;

ALTER FUNCTION "public"."ticketing_delete_automation"("p_rule" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_delivery_health"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare scheduled boolean:=false; d public.ticketing_dispatcher_status%rowtype; pending integer;
begin
  if to_regclass('cron.job') is not null then
    execute 'select exists(select 1 from cron.job where jobname=$1 and active)' into scheduled using 'ticketing-outbox-dispatch';
  end if;
  select * into d from public.ticketing_dispatcher_status where id;
  select count(*) into pending from public.ticketing_outbox_jobs
   where status in ('pending','failed','processing') and attempts<10;
  return jsonb_build_object(
    'scheduled',scheduled,
    'pgNet',to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null,
    'vault',public.ticketing_vault_available(),
    'lastRunAt',d.last_run_at,'lastClaimed',d.last_claimed,'lastSucceeded',d.last_succeeded,
    'lastFailed',d.last_failed,'lastError',d.last_error,'pendingJobs',pending);
end $_$;

ALTER FUNCTION "public"."ticketing_delivery_health"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_dispatch_token_valid"("p_token" "text") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare stored text;
begin
  if p_token is null or char_length(p_token)<32 or not public.ticketing_vault_available() then return false; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name=$1 limit 1' into stored using 'ticketing_outbox_token';
  return stored is not null and stored=p_token;
end $_$;

ALTER FUNCTION "public"."ticketing_dispatch_token_valid"("p_token" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_emit_automation"("p_organization" "uuid", "p_event" "text", "p_trigger" "text", "p_trigger_ref" "text", "p_context" "jsonb" DEFAULT '{}'::"jsonb") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare inserted integer;
begin
  if p_trigger in ('before_doors','after_event') then return 0; end if;
  insert into public.ticketing_automation_runs(rule_id,organization_id,event_id,trigger_ref,context,due_at)
  select r.id,r.organization_id,p_event,p_trigger_ref,coalesce(p_context,'{}'),
         now()+make_interval(secs=>greatest(r.delay_seconds,0))
    from public.ticketing_automation_rules r
   where r.organization_id=p_organization and r.enabled and r.trigger_kind=p_trigger
     and (r.event_id is null or r.event_id=p_event)
  on conflict (rule_id,trigger_ref) do nothing;
  get diagnostics inserted=row_count;
  return inserted;
end $$;

ALTER FUNCTION "public"."ticketing_emit_automation"("p_organization" "uuid", "p_event" "text", "p_trigger" "text", "p_trigger_ref" "text", "p_context" "jsonb") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_enable_sales_on_publish"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.publication_status = 'published'
     and (tg_op = 'INSERT' or old.publication_status is distinct from 'published') then
    insert into public.ticketing_settings(organization_id, ticketing_enabled, public_sales_enabled)
    values (new.organization_id, true, true)
    on conflict (organization_id) do update
      set ticketing_enabled = true, public_sales_enabled = true, updated_at = now()
      where not (public.ticketing_settings.ticketing_enabled and public.ticketing_settings.public_sales_enabled);
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_enable_sales_on_publish"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_enforce_hold_release"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare release public.ticketing_inventory_releases%rowtype; committed integer;
begin
  select * into release from public.ticketing_inventory_releases
   where product_id=new.product_id for update;
  if release.id is null then return new; end if;
  if release.starts_at is not null and release.starts_at>now()
     or release.ends_at is not null and release.ends_at<=now() then
    raise exception 'Product release is outside its sale window';
  end if;
  if release.allocation_limit is not null then
    select coalesce(sum(x.quantity),0)::integer into committed from (
      select hi.quantity from public.ticketing_hold_items hi
      join public.ticketing_inventory_holds h on h.id=hi.hold_id
      where hi.product_id=new.product_id and h.status='active' and h.expires_at>now()
      union all
      select oi.quantity from public.ticketing_order_items oi
      join public.ticketing_orders o on o.id=oi.order_id
      where oi.product_id=new.product_id and o.status in ('confirmed','partially_refunded')
    ) x;
    if committed+new.quantity>release.allocation_limit then
      raise exception 'Release allocation is exhausted for product %',new.product_id;
    end if;
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_enforce_hold_release"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_enforce_order_release"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare release public.ticketing_inventory_releases%rowtype; committed integer; source_hold uuid;
begin
  select * into release from public.ticketing_inventory_releases
   where product_id=new.product_id for update;
  if release.id is null or release.allocation_limit is null then return new; end if;
  select hold_id into source_hold from public.ticketing_orders where id=new.order_id;
  select coalesce(sum(x.quantity),0)::integer into committed from (
    select hi.quantity from public.ticketing_hold_items hi
    join public.ticketing_inventory_holds h on h.id=hi.hold_id
    where hi.product_id=new.product_id and h.status='active' and h.expires_at>now()
      and (source_hold is null or h.id<>source_hold)
    union all
    select oi.quantity from public.ticketing_order_items oi
    join public.ticketing_orders o on o.id=oi.order_id
    where oi.product_id=new.product_id and o.status in ('confirmed','partially_refunded')
  ) x;
  if committed+new.quantity>release.allocation_limit then
    raise exception 'Release allocation is exhausted for product %',new.product_id;
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_enforce_order_release"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_event_change_automation"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare te public.ticketing_events%rowtype; holders jsonb;
begin
  select * into te from public.ticketing_events where event_id=new.id;
  if te.event_id is null or te.publication_status not in ('published','paused') then return new; end if;
  holders:=jsonb_build_object('audience',jsonb_build_object('kind','event_ticket_holders','event_id',new.id));
  if (old.data->>'date',old.data#>>'{brief,doors}',old.data#>>'{brief,showStart}',old.data->>'timezone')
     is distinct from
     (new.data->>'date',new.data#>>'{brief,doors}',new.data#>>'{brief,showStart}',new.data->>'timezone') then
    perform public.ticketing_emit_automation(te.organization_id,new.id,'event_rescheduled',
      'rescheduled:'||new.id||':'||md5(concat_ws('|',new.data->>'date',new.data#>>'{brief,doors}',
        new.data#>>'{brief,showStart}',new.data->>'timezone')),holders);
  elsif (old.data->>'venue',old.data->>'city') is distinct from (new.data->>'venue',new.data->>'city') then
    perform public.ticketing_emit_automation(te.organization_id,new.id,'event_changed',
      'changed:'||new.id||':'||md5(concat_ws('|',new.data->>'venue',new.data->>'city')),holders);
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_event_change_automation"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_event_link_stats"("p_event" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid;
begin
  select organization_id into org from public.ticketing_events where event_id = p_event;
  if org is null or not (public.ticketing_has_capability(org, 'ticketing.manage')
     or public.ticketing_has_capability(org, 'ticketing.campaigns')) then
    raise exception 'Access denied';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id, 'code', l.code, 'name', l.name, 'utmSource', l.utm_source, 'utmMedium', l.utm_medium,
      'utmCampaign', l.utm_campaign, 'createdAt', l.created_at, 'archivedAt', l.archived_at,
      'visits', (select count(*) from public.ticketing_event_page_visits v where v.tracking_link_id = l.id),
      'orders', coalesce(s.orders, 0), 'tickets', coalesce(s.tickets, 0), 'salesMinor', coalesce(s.sales, 0))
      order by l.archived_at nulls first, l.created_at desc)
      from public.ticketing_event_links l
      left join lateral (
        select count(*) as orders,
               sum((select count(*) from public.ticketing_tickets t where t.order_id = o.id and t.status = 'valid')) as tickets,
               -- Ticket money kept: price after discount, less refunds of ticket price (not fees).
               sum(greatest(o.subtotal_minor - o.discount_minor
                            - greatest(o.refunded_minor - o.fee_refunded_minor, 0), 0)) as sales
          from public.ticketing_orders o
          join public.ticketing_inventory_holds h on h.id = o.hold_id
         where h.tracking_link_id = l.id
           and public.ticketing_order_counts_as_sale(o.status, o.payment_status)
      ) s on true
     where l.event_id = p_event), '[]'::jsonb);
end $$;

ALTER FUNCTION "public"."ticketing_event_link_stats"("p_event" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_event_page_visit_counts"("p_events" "text"[]) RETURNS TABLE("event_id" "text", "visits" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select e.event_id, count(v.visitor)::bigint
    from public.ticketing_events e
    left join public.ticketing_event_page_visits v on v.event_id = e.event_id
   where e.event_id = any(coalesce(p_events, '{}'::text[]))
     and public.ticketing_has_capability(e.organization_id, 'ticketing.manage')
   group by e.event_id
$$;

ALTER FUNCTION "public"."ticketing_event_page_visit_counts"("p_events" "text"[]) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_event_status_automation"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.publication_status is distinct from old.publication_status then
    if new.publication_status='published' and old.publication_status='draft' then
      perform public.ticketing_emit_automation(new.organization_id,new.event_id,'event_published',
        'published:'||new.event_id,jsonb_build_object('audience',jsonb_build_object('kind','all_subscribers')));
    elsif new.publication_status='cancelled' then
      perform public.ticketing_emit_automation(new.organization_id,new.event_id,'event_cancelled',
        'cancelled:'||new.event_id,jsonb_build_object('audience',jsonb_build_object(
          'kind','event_ticket_holders','event_id',new.event_id,'include_refunded',true)));
    end if;
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_event_status_automation"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_event_times"("p_event" "text") RETURNS TABLE("starts_at" timestamp with time zone, "ends_at" timestamp with time zone)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare d jsonb; day text; doors text; show_end text; tz text;
begin
  select ew.data into d from public.events ew where ew.id=p_event;
  if d is null then return; end if;
  day:=left(coalesce(d->>'date',''),10);
  if day !~ '^\d{4}-\d{2}-\d{2}$' then return; end if;
  doors:=coalesce(nullif(d#>>'{brief,doors}',''),nullif(d#>>'{brief,showStart}',''),'19:00');
  if doors !~ '^([01]\d|2[0-3]):[0-5]\d$' then doors:='19:00'; end if;
  show_end:=coalesce(d#>>'{brief,showEnd}','');
  tz:=coalesce(nullif(d->>'timezone',''),'America/New_York');
  begin
    starts_at:=(day||' '||doors)::timestamp at time zone tz;
  exception when others then
    begin
      tz:='America/New_York';
      starts_at:=(day||' '||doors)::timestamp at time zone tz;
    exception when others then return;
    end;
  end;
  if show_end ~ '^([01]\d|2[0-3]):[0-5]\d$' then
    ends_at:=(day||' '||show_end)::timestamp at time zone tz;
    if ends_at<=starts_at then ends_at:=ends_at+interval '1 day'; end if;
  else
    ends_at:=starts_at+interval '4 hours';
  end if;
  return next;
end $_$;

ALTER FUNCTION "public"."ticketing_event_times"("p_event" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_expire_holds"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare h record; n integer:=0;
begin
  for h in select id from public.ticketing_inventory_holds where status='active'
    and (expires_at<=now() and provider_checkout_ref is null or expires_at<=now()-interval '10 minutes')
    for update skip locked loop
    perform public.ticketing_release_hold(h.id,'expired'); n:=n+1;
  end loop;
  return n;
end $$;

ALTER FUNCTION "public"."ticketing_expire_holds"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_finalize_free_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; existing uuid; result jsonb;
begin
  select * into h from public.ticketing_inventory_holds where id=p_hold;
  if h.id is null then raise exception 'Hold not found'; end if;
  select id into existing from public.ticketing_orders where organization_id=h.organization_id and idempotency_key=p_idempotency_key;
  if existing is null and h.total_minor<>0 then raise exception 'A verified payment is required'; end if;
  result:=public.ticketing_materialize_order(p_hold,p_customer,p_idempotency_key,coalesce(p_auth_user_id,auth.uid()),'free');
  return result-'idempotent';
end $$;

ALTER FUNCTION "public"."ticketing_finalize_free_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_finalize_paid_order"("p_hold" "uuid", "p_provider" "text", "p_provider_reference" "text", "p_charge_ref" "text", "p_amount_minor" bigint, "p_currency" "text", "p_application_fee_minor" bigint, "p_destination" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; existing public.ticketing_payments%rowtype; result jsonb;
begin
  select * into existing from public.ticketing_payments where provider=p_provider and provider_reference=p_provider_reference;
  if existing.id is not null then
    return jsonb_build_object('orderId',existing.order_id,'status','confirmed','idempotent',true);
  end if;
  select * into h from public.ticketing_inventory_holds where id=p_hold for update;
  if h.id is null then raise exception 'Hold not found'; end if;
  if h.checkout_customer is null or h.checkout_idempotency_key is null then raise exception 'Checkout was not prepared for this hold'; end if;
  if p_amount_minor<>h.total_minor then
    raise exception 'Payment amount % does not match the order total %',p_amount_minor,h.total_minor;
  end if;
  if upper(p_currency)<>h.currency then raise exception 'Payment currency does not match the order'; end if;
  result:=public.ticketing_materialize_order(h.id,h.checkout_customer,h.checkout_idempotency_key,h.checkout_auth_user_id,'paid');
  insert into public.ticketing_payments(order_id,provider,provider_reference,status,amount_minor,currency,idempotency_key,
    application_fee_minor,provider_charge_ref,destination_account)
  values((result->>'orderId')::uuid,p_provider,p_provider_reference,'succeeded',p_amount_minor,h.currency,
    'checkout-'||h.id::text,coalesce(p_application_fee_minor,0),p_charge_ref,p_destination)
  on conflict (provider,provider_reference) do nothing;
  return result;
end $$;

ALTER FUNCTION "public"."ticketing_finalize_paid_order"("p_hold" "uuid", "p_provider" "text", "p_provider_reference" "text", "p_charge_ref" "text", "p_amount_minor" bigint, "p_currency" "text", "p_application_fee_minor" bigint, "p_destination" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_finance_summary"("p_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_event" "text" DEFAULT NULL::"text", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid; totals jsonb; daily jsonb; events jsonb;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.finance')
      or public.ticketing_has_capability(s.organization_id,'ticketing.reports'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  with scoped as (
    select o.* from public.ticketing_orders o
     where o.organization_id=org and o.payment_status not in ('free','pending','failed')
       and (p_event is null or o.event_id=p_event)
       and (p_from is null or coalesce(o.confirmed_at,o.created_at)>=p_from)
       and (p_to is null or coalesce(o.confirmed_at,o.created_at)<p_to)
  )
  select jsonb_build_object(
    'grossMinor',coalesce(sum(subtotal_minor-discount_minor),0),
    'feesMinor',coalesce(sum(fee_minor),0),
    'refundsMinor',coalesce(sum(refunded_minor),0),
    'netMinor',coalesce(sum(subtotal_minor-discount_minor-refunded_minor),0),
    'cardMinor',coalesce(sum(subtotal_minor-discount_minor) filter (where channel='online'),0),
    'cashMinor',coalesce(sum(subtotal_minor-discount_minor) filter (where channel<>'online'),0),
    'orders',count(*),
    'disputed',count(*) filter (where status='disputed')),
    coalesce((select jsonb_agg(d order by d->>'day') from (
      select jsonb_build_object('day',to_char(date_trunc('day',coalesce(confirmed_at,created_at)),'YYYY-MM-DD'),
        'grossMinor',sum(subtotal_minor-discount_minor),
        'refundsMinor',sum(refunded_minor)) d
        from scoped group by date_trunc('day',coalesce(confirmed_at,created_at))) x),'[]'::jsonb),
    coalesce((select jsonb_agg(e order by e->>'eventId') from (
      select jsonb_build_object('eventId',event_id,'grossMinor',sum(subtotal_minor-discount_minor),
        'refundsMinor',sum(refunded_minor),'orders',count(*)) e
        from scoped group by event_id) y),'[]'::jsonb)
    into totals,daily,events
    from scoped;
  return totals||jsonb_build_object('daily',daily,'events',events);
end $$;

ALTER FUNCTION "public"."ticketing_finance_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_event" "text", "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_finish_automation_run"("p_run" "uuid", "p_delivered" integer, "p_failed" integer, "p_error" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare run public.ticketing_automation_runs%rowtype;
begin
  update public.ticketing_automation_runs set status=case when p_failed>0 then 'failed' else 'completed' end,
    completed_at=case when p_failed>0 then null else now() end,
    last_error=case when p_failed>0 then left(coalesce(p_error,'One or more deliveries failed'),1000) else null end,
    updated_at=now()
   where id=p_run and status in ('processing','failed') returning * into run;
  if run.id is not null and p_delivered>0 then
    update public.ticketing_automation_rules set sent_count=sent_count+p_delivered where id=run.rule_id;
  end if;
end $$;

ALTER FUNCTION "public"."ticketing_finish_automation_run"("p_run" "uuid", "p_delivered" integer, "p_failed" integer, "p_error" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_has_capability"("p_org" "uuid", "p_capability" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce(
    case public.ticketing_access_level(p_org)
      when 'owner' then true
      when 'manager' then true
      when 'full' then true
      when 'door' then p_capability='ticketing.scan'
      when 'event_door' then p_capability='ticketing.scan'
      else false
    end
    or exists(select 1 from public.ticketing_staff_capabilities c
              where c.organization_id=p_org and c.user_id=auth.uid() and c.capability=p_capability),
    false)
$$;

ALTER FUNCTION "public"."ticketing_has_capability"("p_org" "uuid", "p_capability" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_hold_fee"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare paid integer;
begin
  if new.status='active' and (new.subtotal_minor is distinct from old.subtotal_minor
      or new.discount_minor is distinct from old.discount_minor) then
    select coalesce(sum(hi.quantity) filter (where hi.unit_price_minor>0),0)::integer into paid
      from public.ticketing_hold_items hi where hi.hold_id=new.id;
    new.fee_minor:=public.ticketing_service_fee(new.organization_id,new.subtotal_minor-new.discount_minor,paid);
    new.total_minor:=new.subtotal_minor-new.discount_minor+new.fee_minor+new.tax_minor;
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_hold_fee"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_integration_credentials"("p_org" "uuid", "p_channel" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare i public.ticketing_integrations%rowtype; secret text;
begin
  select * into i from public.ticketing_integrations where organization_id=p_org and channel=p_channel;
  if i.organization_id is null then return null; end if;
  if i.vault_secret is not null and public.ticketing_vault_available() then
    execute 'select decrypted_secret from vault.decrypted_secrets where id=$1' into secret using i.vault_secret;
  else
    select s.secret into secret from public.ticketing_integration_secrets s
     where s.organization_id=p_org and s.channel=p_channel;
  end if;
  if secret is null then return null; end if;
  return jsonb_build_object('provider',i.provider,'config',i.config,'secret',secret);
end $_$;

ALTER FUNCTION "public"."ticketing_integration_credentials"("p_org" "uuid", "p_channel" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_is_platform_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select auth.uid() is not null
     and exists(select 1 from public.ticketing_platform_admins a where a.user_id=auth.uid())
$$;

ALTER FUNCTION "public"."ticketing_is_platform_admin"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_issue_staff_order"("p_event" "text", "p_product" "uuid", "p_quantity" integer, "p_customer" "jsonb", "p_unit_price_minor" bigint, "p_is_comp" boolean, "p_idempotency_key" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare e public.ticketing_events%rowtype; product public.ticketing_products%rowtype;
        pool public.ticketing_inventory_pools%rowtype; o public.ticketing_orders%rowtype;
        oi uuid; admissions integer; total bigint; n integer; policy jsonb:='{}'::jsonb;
begin
  if p_quantity<1 or p_quantity>100 then raise exception 'Quantity must be between 1 and 100'; end if;
  if p_unit_price_minor<0 then raise exception 'Price cannot be negative'; end if;
  select * into e from public.ticketing_events where event_id=p_event for update;
  if e.event_id is null or not public.ticketing_has_capability(e.organization_id,'ticketing.orders') then
    raise exception 'Access denied';
  end if;
  if not exists(select 1 from public.ticketing_settings s where s.organization_id=e.organization_id
      and s.ticketing_enabled and s.door_enabled) then raise exception 'Door operations are disabled'; end if;
  select * into o from public.ticketing_orders where organization_id=e.organization_id
    and idempotency_key=p_idempotency_key;
  if o.id is not null then
    return jsonb_build_object('orderId',o.id,'status',o.status,'idempotent',true,
      'tickets',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'eventId',t.event_id,
        'status',t.status,'admissionNumber',t.admission_number,'attendeeName',t.attendee_name,
        'issuedAt',t.issued_at) order by t.admission_number),'[]'::jsonb)
        from public.ticketing_tickets t where t.order_id=o.id));
  end if;
  select * into product from public.ticketing_products where id=p_product and event_id=p_event for update;
  if product.id is null or product.status='retired' then raise exception 'Ticket product is unavailable'; end if;
  -- Door staff charge the listed price (or issue a comp); changing the price takes Manager access.
  if not p_is_comp and p_unit_price_minor<>product.price_minor
     and not public.ticketing_has_capability(e.organization_id,'ticketing.manage') then
    raise exception 'Only a manager can change the price at the door. Charge the listed price or issue a comp.';
  end if;
  admissions:=p_quantity*product.admission_count;
  if admissions<1 then raise exception 'Product has no admission entitlement'; end if;
  if product.inventory_pool_id is not null then
    select * into pool from public.ticketing_inventory_pools where id=product.inventory_pool_id for update;
    if pool.held+pool.sold+pool.reserved+admissions>pool.capacity then raise exception 'Insufficient inventory'; end if;
  end if;
  total:=case when p_is_comp then 0 else p_unit_price_minor*p_quantity end;
  select coalesce(ep.policy,'{}'::jsonb) into policy from public.ticketing_event_policies ep
    where ep.event_id=p_event and ep.state='published' order by ep.version desc limit 1;
  insert into public.ticketing_orders(event_id,organization_id,auth_user_id,idempotency_key,channel,status,
    payment_status,currency,subtotal_minor,total_minor,purchaser_snapshot,policy_snapshot,confirmed_at)
  values(p_event,e.organization_id,auth.uid(),p_idempotency_key,case when p_is_comp then 'comp' else 'door' end,
    'confirmed',case when total=0 then 'free' else 'paid' end,product.currency,total,total,
    jsonb_build_object('name',coalesce(p_customer->>'name',''),'phone',coalesce(p_customer->>'phone',''),
      'email',coalesce(p_customer->>'email',''),'source','door'),policy,now()) returning * into o;
  insert into public.ticketing_order_items(order_id,product_id,product_snapshot,quantity,admissions,
    unit_price_minor,line_total_minor) values(o.id,product.id,jsonb_build_object('id',product.id,'name',product.name,
      'kind',product.product_kind,'zone',product.zone,'currency',product.currency,'admissionCount',product.admission_count),
      p_quantity,admissions,case when p_is_comp then 0 else p_unit_price_minor end,total) returning id into oi;
  for n in 1..admissions loop
    insert into public.ticketing_tickets(order_id,order_item_id,event_id,admission_number,attendee_name)
    values(o.id,oi,p_event,n,coalesce(p_customer->>'name',''));
  end loop;
  if product.inventory_pool_id is not null then
    update public.ticketing_inventory_pools set sold=sold+admissions,version=version+1,updated_at=now()
      where id=product.inventory_pool_id;
  end if;
  if total>0 then
    insert into public.ticketing_payments(order_id,provider,provider_reference,status,amount_minor,currency,idempotency_key)
    values(o.id,'cash','cash-'||o.id,'succeeded',total,product.currency,p_idempotency_key);
  end if;
  if nullif(p_customer->>'email','') is not null then
    insert into public.ticketing_outbox_jobs(organization_id,event_id,order_id,job_kind,payload)
    values(e.organization_id,p_event,o.id,'deliver_order',jsonb_build_object('orderId',o.id));
  end if;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,
    request_ref,metadata) values(e.organization_id,p_event,auth.uid(),case when p_is_comp then 'ticketing.comp_issued'
      else 'ticketing.walk_up_issued' end,'ticketing_orders',o.id::text,p_idempotency_key,
      jsonb_build_object('quantity',p_quantity,'admissions',admissions,'totalMinor',total,
        'listPriceMinor',product.price_minor,'priceOverride',(not p_is_comp and p_unit_price_minor<>product.price_minor),'paymentMethod',case when total>0 then 'cash' else 'free' end));
  return jsonb_build_object('orderId',o.id,'status',o.status,'idempotent',false,
    'tickets',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'eventId',t.event_id,
      'status',t.status,'admissionNumber',t.admission_number,'attendeeName',t.attendee_name,
      'issuedAt',t.issued_at) order by t.admission_number),'[]'::jsonb)
      from public.ticketing_tickets t where t.order_id=o.id));
end $$;

ALTER FUNCTION "public"."ticketing_issue_staff_order"("p_event" "text", "p_product" "uuid", "p_quantity" integer, "p_customer" "jsonb", "p_unit_price_minor" bigint, "p_is_comp" boolean, "p_idempotency_key" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_list_integrations"("p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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
       where i.organization_id=org),'[]'::jsonb));
end $$;

ALTER FUNCTION "public"."ticketing_list_integrations"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_list_team"("p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid:=public.ticketing_home_org(p_org);
begin
  if org is null or public.ticketing_access_level(org) not in ('owner','manager') then
    raise exception 'Access denied';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId',m.user_id,
      'name',coalesce(nullif(p.display_name,''),'Team member'),
      'orgRole',m.role,
      'isSelf',m.user_id=auth.uid(),
      'pending',not m.active,
      -- A pending person's level is what they'll have once they sign in.
      'level',case
        when m.active then case public.ticketing_member_access_level(org,m.user_id) when 'owner' then 'manager'
                           else public.ticketing_member_access_level(org,m.user_id) end
        else coalesce((select s.access_level from public.ticketing_staff_access s
                        where s.organization_id=org and s.user_id=m.user_id),
                      case when exists(select 1 from public.ticketing_event_assignments x
                                        where x.organization_id=org and x.user_id=m.user_id) then 'event_door' end,
                      'none') end,
      'doorEventIds',coalesce((
        select jsonb_agg(x.event_id order by x.event_id)
          from public.ticketing_event_assignments x
         where x.organization_id=org and x.user_id=m.user_id and x.assignment_role='scanner'
           and (x.valid_until is null or x.valid_until>=now())),'[]'::jsonb))
      order by (m.role in ('owner_admin','manager_producer')) desc, p.display_name)
      from (select distinct on (mm.user_id) mm.* from public.organization_memberships mm
             where mm.organization_id=org and (mm.active or (mm.status='pending' and mm.invited_by is not null))
             order by mm.user_id,mm.active desc,(mm.role in ('owner_admin','manager_producer')) desc) m
      left join public.profiles p on p.user_id=m.user_id),'[]'::jsonb);
end $$;

ALTER FUNCTION "public"."ticketing_list_team"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_mark_refund_processing"("p_refund" "uuid", "p_provider_reference" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  update public.ticketing_refunds set status='processing',provider_reference=coalesce(p_provider_reference,provider_reference),
    updated_at=now() where id=p_refund and status='requested';
end $$;

ALTER FUNCTION "public"."ticketing_mark_refund_processing"("p_refund" "uuid", "p_provider_reference" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_materialize_due_campaigns"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare queued integer;
begin
  update public.ticketing_campaigns set status='queued',queued_at=now(),updated_at=now()
   where status='scheduled' and scheduled_at<=now();
  insert into public.ticketing_outbox_jobs(organization_id,event_id,job_kind,payload)
  select c.organization_id,c.event_id,'campaign_dispatch',jsonb_build_object('campaignId',c.id)
    from public.ticketing_campaigns c where c.status='queued'
  on conflict do nothing;
  get diagnostics queued=row_count;
  insert into public.ticketing_outbox_jobs(organization_id,event_id,job_kind,payload,available_at)
  select r.organization_id,r.event_id,'automation_dispatch',jsonb_build_object('automationRunId',r.id),r.due_at
    from public.ticketing_automation_runs r where r.status='queued' and r.due_at<=now()
  on conflict do nothing;
  return queued;
end $$;

ALTER FUNCTION "public"."ticketing_materialize_due_campaigns"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_materialize_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid", "p_payment_status" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; o public.ticketing_orders%rowtype; fan uuid;
        email text; phone text; token text; item record; oi uuid; n integer; policy jsonb:='{}'::jsonb;
        consent_policy text:='0'; buyer_committed integer:=0; actor_email text;
begin
  select * into h from public.ticketing_inventory_holds where id=p_hold for update;
  if h.id is null then raise exception 'Hold not found'; end if;
  select * into o from public.ticketing_orders
   where organization_id=h.organization_id and idempotency_key=p_idempotency_key;
  if o.id is not null then
    token:=encode(digest(p_idempotency_key||':'||o.id::text,'sha256'),'hex');
    return jsonb_build_object('orderId',o.id,'status',o.status,'retrievalToken',token,'idempotent',true);
  end if;
  if h.status<>'active' then raise exception 'Hold expired'; end if;
  if p_payment_status='free' and h.expires_at<=now() then raise exception 'Hold expired'; end if;
  email:=lower(trim(coalesce(p_customer->>'email','')));
  if email='' then raise exception 'Email is required'; end if;
  if p_auth_user_id is not null then
    select lower(u.email) into actor_email from auth.users u where u.id=p_auth_user_id;
    if actor_email is not null and actor_email<>email then
      raise exception 'Checkout email must match the signed-in account';
    end if;
  end if;
  fan:=h.fan_id;
  if fan is null then
    select fi.fan_id into fan from public.ticketing_fan_identifiers fi
     where fi.organization_id=h.organization_id and fi.kind='email' and fi.normalized_value=email;
  elsif exists(select 1 from public.ticketing_fan_identifiers fi where fi.organization_id=h.organization_id
      and fi.kind='email' and fi.normalized_value=email and fi.fan_id<>fan) then
    raise exception 'Email is already linked to another fan account';
  end if;
  if fan is null then
    insert into public.ticketing_fans(organization_id,display_name) values(h.organization_id,coalesce(p_customer->>'name','')) returning id into fan;
    insert into public.ticketing_fan_identifiers(fan_id,organization_id,kind,normalized_value,verified_at)
    values(fan,h.organization_id,'email',email,case when p_auth_user_id is not null then now() else null end);
  else
    insert into public.ticketing_fan_identifiers(fan_id,organization_id,kind,normalized_value,verified_at)
    values(fan,h.organization_id,'email',email,case when p_auth_user_id is not null then now() else null end)
    on conflict (organization_id,kind,normalized_value) do update set verified_at=coalesce(public.ticketing_fan_identifiers.verified_at,excluded.verified_at);
  end if;
  phone:=trim(coalesce(p_customer->>'phone',''));
  if phone<>'' then
    insert into public.ticketing_fan_identifiers(fan_id,organization_id,kind,normalized_value)
    values(fan,h.organization_id,'phone',phone) on conflict (organization_id,kind,normalized_value) do nothing;
  end if;
  if p_auth_user_id is not null then
    insert into public.ticketing_fan_accounts(organization_id,auth_user_id,fan_id)
    values(h.organization_id,p_auth_user_id,fan)
    on conflict (organization_id,auth_user_id) do update set fan_id=excluded.fan_id,linked_at=now();
  end if;
  if p_payment_status='free' then
    for item in select hi.product_id,hi.quantity,p.purchase_limit,p.name from public.ticketing_hold_items hi
      join public.ticketing_products p on p.id=hi.product_id where hi.hold_id=h.id loop
      select coalesce(sum(oi2.quantity),0)::integer into buyer_committed
        from public.ticketing_order_items oi2 join public.ticketing_orders existing on existing.id=oi2.order_id
       where oi2.product_id=item.product_id and existing.fan_id=fan
         and existing.status in ('confirmed','partially_refunded');
      if buyer_committed+item.quantity>item.purchase_limit then
        raise exception 'Per-buyer limit reached for %',item.name;
      end if;
    end loop;
  end if;
  select ep.policy,ep.version::text into policy,consent_policy from public.ticketing_events e join public.ticketing_event_policies ep
    on ep.event_id=e.event_id and ep.version=e.current_policy_version where e.event_id=h.event_id;
  o.id:=gen_random_uuid();
  token:=encode(digest(p_idempotency_key||':'||o.id::text,'sha256'),'hex');
  insert into public.ticketing_orders(id,event_id,organization_id,fan_id,auth_user_id,hold_id,idempotency_key,channel,status,payment_status,
    currency,subtotal_minor,discount_minor,fee_minor,tax_minor,total_minor,purchaser_snapshot,policy_snapshot,retrieval_token_hash,confirmed_at)
  values(o.id,h.event_id,h.organization_id,fan,p_auth_user_id,h.id,p_idempotency_key,'online','confirmed',p_payment_status,h.currency,h.subtotal_minor,
    h.discount_minor,h.fee_minor,h.tax_minor,h.total_minor,p_customer,coalesce(policy,'{}'::jsonb),
    encode(digest(token,'sha256'),'hex'),now()) returning * into o;
  insert into public.ticketing_consents(fan_id,organization_id,purpose,channel,state,source,policy_version,evidence)
  values
    (fan,h.organization_id,'marketing','email',case when coalesce((p_customer->'marketingConsent'->>'email')::boolean,false)
      then 'granted' else 'denied' end,'checkout',consent_policy,jsonb_build_object('orderId',o.id,'requestRef',p_idempotency_key)),
    (fan,h.organization_id,'marketing','sms',case when coalesce((p_customer->'marketingConsent'->>'sms')::boolean,false)
      then 'granted' else 'denied' end,'checkout',consent_policy,jsonb_build_object('orderId',o.id,'requestRef',p_idempotency_key));
  for item in select hi.*,p.name,p.product_kind,p.zone,p.metadata from public.ticketing_hold_items hi
    join public.ticketing_products p on p.id=hi.product_id where hi.hold_id=h.id loop
    insert into public.ticketing_order_items(order_id,product_id,product_snapshot,quantity,admissions,unit_price_minor,line_total_minor)
    values(o.id,item.product_id,jsonb_build_object('name',item.name,'kind',item.product_kind,'zone',item.zone,'metadata',item.metadata),
      item.quantity,item.admissions,item.unit_price_minor,item.line_total_minor) returning id into oi;
    for n in 1..item.admissions loop
      insert into public.ticketing_tickets(order_id,order_item_id,event_id,fan_id,admission_number,attendee_name)
      values(o.id,oi,h.event_id,fan,n,coalesce(p_customer->>'name',''));
    end loop;
    if item.inventory_pool_id is not null then
      update public.ticketing_inventory_pools set held=greatest(held-item.admissions,0),sold=sold+item.admissions,
        version=version+1,updated_at=now() where id=item.inventory_pool_id;
    end if;
  end loop;
  update public.ticketing_inventory_holds set status='converted' where id=h.id;
  update public.ticketing_reserved_units set status='sold',order_id=o.id,hold_id=null where hold_id=h.id and status='held';
  update public.ticketing_promo_codes set reserved_redemptions=greatest(reserved_redemptions-1,0),redemptions=redemptions+1
   where id in (h.access_code_id,h.promo_code_id);
  insert into public.ticketing_outbox_jobs(organization_id,event_id,order_id,job_kind,payload)
  values(h.organization_id,h.event_id,o.id,'deliver_order',jsonb_build_object('orderId',o.id));
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(h.organization_id,h.event_id,p_auth_user_id,'ticketing.order_confirmed','ticketing_orders',o.id::text,
    jsonb_build_object('paymentStatus',p_payment_status,'totalMinor',o.total_minor));
  return jsonb_build_object('orderId',o.id,'status',o.status,'retrievalToken',token,'idempotent',false);
end $$;

ALTER FUNCTION "public"."ticketing_materialize_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid", "p_payment_status" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_member_access_level"("p_org" "uuid", "p_actor" "uuid") RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select case
    when p_actor is null then 'none'
    when exists(select 1 from public.ticketing_platform_admins a where a.user_id=p_actor) then 'owner'
    else coalesce((
      select case
        when m.role in ('owner_admin','manager_producer') then 'manager'
        else coalesce(
          (select s.access_level from public.ticketing_staff_access s
            where s.organization_id=p_org and s.user_id=p_actor),
          case when exists(
            select 1 from public.ticketing_event_assignments x
             where x.organization_id=p_org and x.user_id=p_actor
               and x.assignment_role in ('manager','scanner')
               and (x.valid_until is null or x.valid_until>=now()))
          then 'event_door' end,
          'none')
      end
        from public.organization_memberships m
       where m.organization_id=p_org and m.user_id=p_actor and m.active
       order by (m.role in ('owner_admin','manager_producer')) desc
       limit 1),'none')
  end
$$;

ALTER FUNCTION "public"."ticketing_member_access_level"("p_org" "uuid", "p_actor" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_message_variables"("p_fan" "uuid", "p_event" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select jsonb_build_object(
    'first_name',coalesce(nullif(split_part(trim(coalesce(f.display_name,'')),' ',1),''),'there'),
    'event_name',coalesce(ew.data->>'name',''),
    'venue',coalesce(ew.data->>'venue',''),
    'city',coalesce(ew.data->>'city',''),
    'event_date',coalesce(ew.data->>'date',''),
    'event_time',coalesce(nullif(ew.data#>>'{brief,doors}',''),ew.data#>>'{brief,showStart}',''),
    'event_slug',coalesce(te.public_slug,''))
  from (select 1) one
  left join public.ticketing_fans f on f.id=p_fan
  left join public.events ew on ew.id=p_event
  left join public.ticketing_events te on te.event_id=p_event
$$;

ALTER FUNCTION "public"."ticketing_message_variables"("p_fan" "uuid", "p_event" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_note_dispatch"("p_claimed" integer, "p_succeeded" integer, "p_failed" integer, "p_error" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  insert into public.ticketing_dispatcher_status(id,last_run_at,last_claimed,last_succeeded,last_failed,last_error)
  values(true,now(),greatest(p_claimed,0),greatest(p_succeeded,0),greatest(p_failed,0),left(p_error,1000))
  on conflict (id) do update set last_run_at=now(),last_claimed=excluded.last_claimed,
    last_succeeded=excluded.last_succeeded,last_failed=excluded.last_failed,last_error=excluded.last_error
$$;

ALTER FUNCTION "public"."ticketing_note_dispatch"("p_claimed" integer, "p_succeeded" integer, "p_failed" integer, "p_error" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_note_integration"("p_org" "uuid", "p_channel" "text", "p_ok" boolean, "p_error" "text", "p_test" boolean DEFAULT false) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  update public.ticketing_integrations
     set status=case when p_ok then 'connected' else 'error' end,
         last_error=case when p_ok then null else left(coalesce(p_error,'Delivery failed'),1000) end,
         last_test_at=case when p_test then now() else last_test_at end,
         updated_at=now()
   where organization_id=p_org and channel=p_channel
$$;

ALTER FUNCTION "public"."ticketing_note_integration"("p_org" "uuid", "p_channel" "text", "p_ok" boolean, "p_error" "text", "p_test" boolean) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_operational_status"("p_event" "text" DEFAULT NULL::"text", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("event_id" "text", "pending_outbox" bigint, "failed_outbox" bigint, "expiring_holds" bigint, "inventory_violations" bigint, "scan_conflicts" bigint, "webhook_failures" bigint, "provider_mismatches" bigint, "unresolved_alerts" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select e.event_id,
    (select count(*) from public.ticketing_outbox_jobs j where j.event_id=e.event_id and j.status in ('pending','processing')),
    (select count(*) from public.ticketing_outbox_jobs j where j.event_id=e.event_id and j.status='failed'),
    (select count(*) from public.ticketing_inventory_holds h where h.event_id=e.event_id and h.status='active' and h.expires_at<=now()+interval '5 minutes'),
    (select count(*) from public.ticketing_inventory_pools i where i.event_id=e.event_id and i.held+i.sold+i.reserved>i.capacity),
    (select count(*) from public.ticketing_scan_events s where s.event_id=e.event_id and s.result in ('duplicate','conflict','revoked','wrong_event') and s.received_at>now()-interval '1 hour'),
    (select count(*) from public.ticketing_webhook_receipts w where w.organization_id=e.organization_id and w.status='failed' and w.received_at>now()-interval '24 hours'),
    case when st.public_sales_enabled
      and exists(select 1 from public.ticketing_products p where p.event_id=e.event_id and p.status='on_sale' and p.price_minor>0)
      and (st.payment_provider='none' or not e.provider_ready) then 1::bigint else 0::bigint end,
    (select count(*) from public.ticketing_alerts a where a.event_id=e.event_id and a.resolved_at is null)
  from public.ticketing_events e join public.ticketing_settings st on st.organization_id=e.organization_id
  where (p_event is null or e.event_id=p_event)
    and (p_org is null or e.organization_id=p_org)
    and (public.ticketing_has_capability(e.organization_id,'ticketing.manage')
      or public.ticketing_has_capability(e.organization_id,'ticketing.reports'))
$$;

ALTER FUNCTION "public"."ticketing_operational_status"("p_event" "text", "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_order_counts_as_sale"("p_status" "text", "p_payment" "text") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    AS $$
  select p_status in ('confirmed', 'partially_refunded') and p_payment in ('paid', 'free', 'partially_refunded')
$$;

ALTER FUNCTION "public"."ticketing_order_counts_as_sale"("p_status" "text", "p_payment" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_order_details"("p_order" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare o public.ticketing_orders%rowtype;
begin
  select * into o from public.ticketing_orders where id = p_order;
  if o.id is null or not public.ticketing_can_handle_order(o.organization_id) then raise exception 'Access denied'; end if;
  return jsonb_build_object(
    'orderId', o.id,
    'createdAt', o.created_at,
    'confirmedAt', o.confirmed_at,
    'source', (select jsonb_build_object('promoCode', pc.code, 'linkName', l.name, 'linkCode', l.code)
                 from public.ticketing_inventory_holds h
                 left join public.ticketing_promo_codes pc on pc.id = h.promo_code_id
                 left join public.ticketing_event_links l on l.id = h.tracking_link_id
                where h.id = o.hold_id),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('status', j.status, 'attempts', j.attempts,
                      'lastError', j.last_error, 'createdAt', j.created_at, 'updatedAt', j.updated_at,
                      'resend', coalesce((j.payload->>'resend')::boolean, false)) order by j.created_at)
                    from public.ticketing_outbox_jobs j where j.order_id = o.id and j.job_kind = 'deliver_order'), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('amountMinor', r.amount_minor, 'status', r.status,
                      'reason', r.reason, 'createdAt', r.created_at) order by r.created_at)
                    from public.ticketing_refunds r where r.order_id = o.id), '[]'::jsonb));
end $$;

ALTER FUNCTION "public"."ticketing_order_details"("p_order" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_order_sources"("p_orders" "uuid"[]) RETURNS TABLE("order_id" "uuid", "promo_code" "text", "link_name" "text", "link_code" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select o.id, pc.code, l.name, l.code
    from public.ticketing_orders o
    left join public.ticketing_inventory_holds h on h.id = o.hold_id
    left join public.ticketing_promo_codes pc on pc.id = h.promo_code_id
    left join public.ticketing_event_links l on l.id = h.tracking_link_id
   where o.id = any(coalesce(p_orders, '{}'::uuid[]))
     and cardinality(p_orders) <= 1000
     and public.ticketing_can_handle_order(o.organization_id)
$$;

ALTER FUNCTION "public"."ticketing_order_sources"("p_orders" "uuid"[]) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_orders_automation"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.status='confirmed' and new.fan_id is not null
     and (tg_op='INSERT' or old.status is distinct from new.status and old.status='pending') then
    perform public.ticketing_emit_automation(new.organization_id,new.event_id,'order_confirmed',
      'order:'||new.id::text,jsonb_build_object('fanId',new.fan_id,'orderId',new.id));
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_orders_automation"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_paid_checkout_status"("p_session" "text", "p_idempotency_key" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; o public.ticketing_orders%rowtype;
begin
  select * into h from public.ticketing_inventory_holds where provider_checkout_ref=p_session;
  if h.id is null or h.checkout_idempotency_key is distinct from p_idempotency_key then raise exception 'Checkout not found'; end if;
  select * into o from public.ticketing_orders where hold_id=h.id;
  if o.id is not null then
    return jsonb_build_object('status','confirmed','orderId',o.id,
      'retrievalToken',encode(digest(o.idempotency_key||':'||o.id::text,'sha256'),'hex'));
  end if;
  return jsonb_build_object('status',case when h.status='active' then 'pending' else 'expired' end);
end $$;

ALTER FUNCTION "public"."ticketing_paid_checkout_status"("p_session" "text", "p_idempotency_key" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_pause_material_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare te public.ticketing_events%rowtype;
begin
  select * into te from public.ticketing_events where event_id=new.id;
  if te.event_id is null or te.publication_status not in ('published','paused') then return new; end if;
  if (old.data->>'date',old.data->>'venue',old.data->>'city',old.data->>'timezone',
      old.data#>>'{brief,doors}',old.data#>>'{brief,showStart}')
     is distinct from
     (new.data->>'date',new.data->>'venue',new.data->>'city',new.data->>'timezone',
      new.data#>>'{brief,doors}',new.data#>>'{brief,showStart}') then
    update public.ticketing_events set publication_status='paused',change_review_required=true,
      version=version+1,updated_at=now() where event_id=new.id;
    if not exists(select 1 from public.ticketing_alerts where event_id=new.id
                  and kind='canonical_event_changed' and resolved_at is null) then
      insert into public.ticketing_alerts(organization_id,event_id,severity,kind,message)
      values(new.organization_id,new.id,'critical','canonical_event_changed',
             'Date, time or venue changed. Review the public listing before reopening sales.');
    end if;
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_pause_material_change"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_platform_fee_summary"("p_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_to" timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare result jsonb;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  select jsonb_build_object(
    'feesMinor',coalesce(sum(o.fee_minor),0),
    'feesRefundedMinor',coalesce(sum(o.fee_refunded_minor),0),
    'netFeesMinor',coalesce(sum(o.fee_minor),0),
    'grossTicketMinor',coalesce(sum(o.subtotal_minor-o.discount_minor),0),
    'orders',count(*),
    'byOrganization',coalesce((select jsonb_agg(x) from (
       select jsonb_build_object('organizationId',og.id,'name',og.name,
         'feesMinor',sum(o2.fee_minor),'orders',count(*)) x
         from public.ticketing_orders o2 join public.organizations og on og.id=o2.organization_id
        where o2.channel='online' and o2.payment_status not in ('free','pending','failed')
          and (p_from is null or coalesce(o2.confirmed_at,o2.created_at)>=p_from)
          and (p_to is null or coalesce(o2.confirmed_at,o2.created_at)<p_to)
        group by og.id,og.name) s),'[]'::jsonb),
    'byEvent',coalesce((select jsonb_agg(y) from (
       select jsonb_build_object('eventId',o3.event_id,'name',ew.data->>'name',
         'feesMinor',sum(o3.fee_minor),'orders',count(*)) y
         from public.ticketing_orders o3 join public.events ew on ew.id=o3.event_id
        where o3.channel='online' and o3.payment_status not in ('free','pending','failed')
          and (p_from is null or coalesce(o3.confirmed_at,o3.created_at)>=p_from)
          and (p_to is null or coalesce(o3.confirmed_at,o3.created_at)<p_to)
        group by o3.event_id,ew.data->>'name') t),'[]'::jsonb))
    into result
    from public.ticketing_orders o
   where o.channel='online' and o.payment_status not in ('free','pending','failed')
     and (p_from is null or coalesce(o.confirmed_at,o.created_at)>=p_from)
     and (p_to is null or coalesce(o.confirmed_at,o.created_at)<p_to);
  return result;
end $$;

ALTER FUNCTION "public"."ticketing_platform_fee_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_platform_overview"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare result jsonb;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  select jsonb_build_object(
    'settings',(select to_jsonb(ps)-'updated_by' from public.ticketing_platform_settings ps where ps.id),
    'organizations',coalesce((select jsonb_agg(jsonb_build_object('organizationId',og.id,'name',og.name,
        'feeOverrideBps',ts.service_fee_bps_override,'stripeAccount',pa.stripe_account,
        'chargesEnabled',coalesce(pa.charges_enabled,false),'payoutsEnabled',coalesce(pa.payouts_enabled,false),
        'requirementsDue',coalesce(pa.requirements_due,'[]'::jsonb)) order by og.name)
      from public.ticketing_settings ts join public.organizations og on og.id=ts.organization_id
      left join public.ticketing_payout_accounts pa on pa.organization_id=ts.organization_id),'[]'::jsonb),
    'webhookFailures',(select count(*) from public.ticketing_webhook_receipts w
       where w.status='failed' and w.received_at>now()-interval '7 days'),
    'payouts',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from (
       select id,amount_minor,currency,method,status,arrival_date,failure_message,created_at
         from public.ticketing_payouts where scope='platform' order by created_at desc limit 20) p),'[]'::jsonb))
    into result;
  return result;
end $$;

ALTER FUNCTION "public"."ticketing_platform_overview"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_prepare_new_member"("p_org" "uuid", "p_user" "uuid", "p_actor" "uuid", "p_level" "text", "p_events" "text"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare m public.organization_memberships%rowtype; ev text; added integer := 0;
begin
  if p_level not in ('full', 'door', 'events', 'none') then
    raise exception 'Choose full access, door at every event, door at chosen events or no access';
  end if;
  if not exists (select 1 from public.organization_memberships a
                  where a.organization_id = p_org and a.user_id = p_actor and a.active and a.role = 'owner_admin') then
    raise exception 'Only an Owner/Admin can add team members';
  end if;
  select * into m from public.organization_memberships where organization_id = p_org and user_id = p_user;
  if m.user_id is null or m.role <> 'crew' or m.status <> 'pending' or m.invited_by is distinct from p_actor then
    raise exception 'That person is not a new staff member you added';
  end if;
  if p_level = 'events' and coalesce(cardinality(p_events), 0) = 0 then
    raise exception 'Pick at least one event for door access';
  end if;
  if coalesce(cardinality(p_events), 0) > 200 then raise exception 'Too many events'; end if;

  delete from public.ticketing_staff_access where organization_id = p_org and user_id = p_user;
  delete from public.ticketing_event_assignments where organization_id = p_org and user_id = p_user;
  if p_level in ('full', 'door') then
    insert into public.ticketing_staff_access(organization_id, user_id, access_level, granted_by)
    values (p_org, p_user, p_level, p_actor);
  elsif p_level = 'events' then
    foreach ev in array p_events loop
      if not exists (select 1 from public.ticketing_events e where e.event_id = ev and e.organization_id = p_org) then
        raise exception 'An event you picked is not in this team';
      end if;
      insert into public.ticketing_event_assignments(event_id, user_id, organization_id, assignment_role, assigned_by)
      values (ev, p_user, p_org, 'scanner', p_actor)
      on conflict (event_id, user_id, assignment_role) do nothing;
      added := added + 1;
    end loop;
  end if;
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (p_org, p_actor, 'ticketing.team_member_added', 'organization_memberships', p_user::text,
          jsonb_build_object('level', p_level, 'events', added));
  return jsonb_build_object('userId', p_user, 'level', p_level, 'events', added);
end $$;

ALTER FUNCTION "public"."ticketing_prepare_new_member"("p_org" "uuid", "p_user" "uuid", "p_actor" "uuid", "p_level" "text", "p_events" "text"[]) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_prepare_paid_checkout"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; account public.ticketing_payout_accounts%rowtype;
        mode text; email text; actor_email text; items jsonb; event_name text;
begin
  select * into h from public.ticketing_inventory_holds where id=p_hold for update;
  if h.id is null then raise exception 'Hold not found'; end if;
  if h.status<>'active' or h.expires_at<=now() then raise exception 'Hold expired'; end if;
  if h.total_minor<=0 then raise exception 'This order is free; no payment is needed'; end if;
  if h.provider_checkout_ref is not null and h.checkout_idempotency_key is distinct from p_idempotency_key then
    raise exception 'Checkout already started for this hold';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key)<16 then raise exception 'Invalid idempotency key'; end if;
  select stripe_mode into mode from public.ticketing_platform_settings where id;
  select * into account from public.ticketing_payout_accounts where organization_id=h.organization_id;
  if coalesce(mode,'off')='off' or account.organization_id is null or not account.charges_enabled then
    raise exception 'Paid checkout is not available for this event yet';
  end if;
  email:=lower(trim(coalesce(p_customer->>'email','')));
  if email='' then raise exception 'Email is required'; end if;
  if p_auth_user_id is not null then
    select lower(u.email) into actor_email from auth.users u where u.id=p_auth_user_id;
    if actor_email is not null and actor_email<>email then raise exception 'Checkout email must match the signed-in account'; end if;
  end if;
  update public.ticketing_inventory_holds set checkout_customer=p_customer,checkout_idempotency_key=p_idempotency_key,
    checkout_auth_user_id=p_auth_user_id,expires_at=greatest(expires_at,now()+interval '32 minutes')
   where id=h.id returning * into h;
  select coalesce(jsonb_agg(jsonb_build_object('name',p.name,'quantity',hi.quantity,'unitPriceMinor',hi.unit_price_minor)
           order by p.name),'[]'::jsonb) into items
    from public.ticketing_hold_items hi join public.ticketing_products p on p.id=hi.product_id where hi.hold_id=h.id;
  select ew.data->>'name' into event_name from public.events ew where ew.id=h.event_id;
  return jsonb_build_object('holdId',h.id,'organizationId',h.organization_id,'eventId',h.event_id,
    'eventName',coalesce(event_name,'Tickets'),'currency',h.currency,'subtotalMinor',h.subtotal_minor,
    'discountMinor',h.discount_minor,'feeMinor',h.fee_minor,'taxMinor',h.tax_minor,'totalMinor',h.total_minor,
    'expiresAt',h.expires_at,'stripeAccount',account.stripe_account,'stripeMode',mode,'email',email,
    'existingSession',h.provider_checkout_ref,'items',items);
end $$;

ALTER FUNCTION "public"."ticketing_prepare_paid_checkout"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_preview_audience"("p_definition" "jsonb", "p_channel" "text", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid; count_email bigint; count_sms bigint; count_unique bigint; matched bigint;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.campaigns'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  if p_channel not in ('email','sms','both') then raise exception 'Invalid channel'; end if;
  select count(*) into matched from public.ticketing_resolve_audience(org,coalesce(p_definition,'{}'));
  select count(*) filter (where r.channel='email'),count(*) filter (where r.channel='sms'),count(distinct r.fan_id)
    into count_email,count_sms,count_unique
    from public.ticketing_reachable(org,coalesce(p_definition,'{}'),p_channel,true) r;
  return jsonb_build_object('email',count_email,'sms',count_sms,'unique',count_unique,'matched',matched,
    'definition',coalesce(p_definition,'{}'));
end $$;

ALTER FUNCTION "public"."ticketing_preview_audience"("p_definition" "jsonb", "p_channel" "text", "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_public_archive"("p_slug" "text" DEFAULT NULL::"text", "p_org_slug" "text" DEFAULT NULL::"text") RETURNS TABLE("event_id" "text", "public_slug" "text", "name" "text", "event_type" "text", "event_date" "text", "venue" "text", "city" "text", "timezone" "text", "doors_time" "text", "show_time" "text", "artwork_url" "text", "description" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select te.event_id,te.public_slug,ew.data->>'name',ew.data->>'type',ew.data->>'date',
         ew.data->>'venue',ew.data->>'city',ew.data->>'timezone',ew.data#>>'{brief,doors}',
         ew.data#>>'{brief,showStart}',te.artwork_url,te.public_description
    from public.ticketing_events te
    join public.events ew on ew.id=te.event_id
   where te.archive_visible and te.event_id not like 'general-%'
     and ew.data->>'date' ~ '^\d{4}-\d{2}-\d{2}'
     and left(ew.data->>'date',10)::date < current_date
     and (p_slug is null or te.public_slug=p_slug)
     and (p_slug is not null or te.listed)
     -- EventLink: lists are per organization (its page); there is no cross-promoter list.
     and (p_slug is not null or p_org_slug is not null)
     and (p_org_slug is null or te.organization_id=(select o.id from public.organizations o
                                                    where o.slug=lower(trim(p_org_slug))))
   order by left(ew.data->>'date',10)::date desc,te.event_id
$$;

ALTER FUNCTION "public"."ticketing_public_archive"("p_slug" "text", "p_org_slug" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_public_catalog"("p_slug" "text" DEFAULT NULL::"text", "p_org_slug" "text" DEFAULT NULL::"text") RETURNS TABLE("event_id" "text", "public_slug" "text", "name" "text", "event_type" "text", "event_date" "text", "venue" "text", "city" "text", "timezone" "text", "doors_time" "text", "show_time" "text", "artwork_url" "text", "description" "text", "sales_start_at" timestamp with time zone, "sales_end_at" timestamp with time zone, "products" "jsonb")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select te.event_id,te.public_slug,ew.data->>'name',ew.data->>'type',ew.data->>'date',
         ew.data->>'venue',ew.data->>'city',ew.data->>'timezone',ew.data#>>'{brief,doors}',
         ew.data#>>'{brief,showStart}',te.artwork_url,te.public_description,te.sales_start_at,te.sales_end_at,
         coalesce((select jsonb_agg(jsonb_build_object(
           'id',p.id,'name',p.name,'kind',p.product_kind,'zone',p.zone,'description',p.description,
           'currency',p.currency,'priceMinor',p.price_minor,'admissionCount',p.admission_count,
           'purchaseLimit',p.purchase_limit,'saleStartAt',p.sale_start_at,'saleEndAt',p.sale_end_at,
           'visibility',p.visibility,'accessibility',p.accessibility,
           'entitlements',coalesce((select jsonb_agg(jsonb_build_object('code',en.code,'name',en.name,
             'kind',en.entitlement_kind,'quantity',pe.quantity,'description',coalesce(en.metadata->>'description','')) order by en.name)
             from public.ticketing_product_entitlements pe join public.ticketing_entitlements en on en.id=pe.entitlement_id
             where pe.product_id=p.id),'[]'::jsonb),
           'available',case when ip.id is null then null else greatest(least(
             floor((ip.capacity-ip.held-ip.sold-ip.reserved)::numeric/greatest(p.admission_count,1))::integer,
             coalesce(ir.allocation_limit-(select coalesce(sum(x.quantity),0) from (
               select hi.quantity from public.ticketing_hold_items hi join public.ticketing_inventory_holds h on h.id=hi.hold_id
                where hi.product_id=p.id and h.status='active' and h.expires_at>now()
               union all select oi.quantity from public.ticketing_order_items oi join public.ticketing_orders o on o.id=oi.order_id
                where oi.product_id=p.id and o.status in ('confirmed','partially_refunded')) x),2147483647)),0) end)
           order by coalesce(ir.sequence,2147483647),p.price_minor,p.name)
            from public.ticketing_products p left join public.ticketing_inventory_pools ip on ip.id=p.inventory_pool_id
            left join public.ticketing_inventory_releases ir on ir.product_id=p.id
          where p.event_id=te.event_id and p.status='on_sale' and p.visibility='public'
            and (p.sale_start_at is null or p.sale_start_at<=now())
            and (p.sale_end_at is null or p.sale_end_at>now())),'[]'::jsonb)
    from public.ticketing_events te
    join public.ticketing_settings ts on ts.organization_id=te.organization_id
    join public.events ew on ew.id=te.event_id
   where te.publication_status='published' and te.policies_configured
     and ts.ticketing_enabled and ts.public_sales_enabled
     and (te.sales_start_at is null or te.sales_start_at<=now())
     and (te.sales_end_at is null or te.sales_end_at>now())
     and (p_slug is null or te.public_slug=p_slug)
     -- Show on Explore off: left out of the store's lists, still open from its own link.
     and (p_slug is not null or te.listed)
     -- EventLink: lists are per organization (its page); there is no cross-promoter list.
     and (p_slug is not null or p_org_slug is not null)
     and (p_org_slug is null or te.organization_id=(select o.id from public.organizations o
                                                    where o.slug=lower(trim(p_org_slug))))
$$;

ALTER FUNCTION "public"."ticketing_public_catalog"("p_slug" "text", "p_org_slug" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_public_catalog_with_access"("p_slug" "text", "p_access_code" "text") RETURNS TABLE("event_id" "text", "public_slug" "text", "name" "text", "event_type" "text", "event_date" "text", "venue" "text", "city" "text", "timezone" "text", "doors_time" "text", "show_time" "text", "artwork_url" "text", "description" "text", "sales_start_at" timestamp with time zone, "sales_end_at" timestamp with time zone, "products" "jsonb")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select te.event_id,te.public_slug,ew.data->>'name',ew.data->>'type',ew.data->>'date',
         ew.data->>'venue',ew.data->>'city',ew.data->>'timezone',ew.data#>>'{brief,doors}',
         ew.data#>>'{brief,showStart}',te.artwork_url,te.public_description,te.sales_start_at,te.sales_end_at,
         coalesce((select jsonb_agg(jsonb_build_object(
           'id',p.id,'name',p.name,'kind',p.product_kind,'zone',p.zone,'description',p.description,
           'visibility',p.visibility,'currency',p.currency,'priceMinor',p.price_minor,
           'admissionCount',p.admission_count,'purchaseLimit',p.purchase_limit,
           'saleStartAt',p.sale_start_at,'saleEndAt',p.sale_end_at,'accessibility',p.accessibility,
           'entitlements',coalesce((select jsonb_agg(jsonb_build_object('code',en.code,'name',en.name,
             'kind',en.entitlement_kind,'quantity',pe.quantity) order by en.name)
             from public.ticketing_product_entitlements pe join public.ticketing_entitlements en on en.id=pe.entitlement_id
             where pe.product_id=p.id),'[]'::jsonb),
           'available',case when ip.id is null then null else greatest(least(
             floor((ip.capacity-ip.held-ip.sold-ip.reserved)::numeric/greatest(p.admission_count,1))::integer,
             coalesce(ir.allocation_limit-(select coalesce(sum(x.quantity),0) from (
               select hi.quantity from public.ticketing_hold_items hi join public.ticketing_inventory_holds h on h.id=hi.hold_id
                where hi.product_id=p.id and h.status='active' and h.expires_at>now()
               union all select oi.quantity from public.ticketing_order_items oi join public.ticketing_orders o on o.id=oi.order_id
                where oi.product_id=p.id and o.status in ('confirmed','partially_refunded')) x),2147483647)),0) end)
           order by coalesce(ir.sequence,2147483647),p.price_minor,p.name)
           from public.ticketing_products p
           left join public.ticketing_inventory_pools ip on ip.id=p.inventory_pool_id
           left join public.ticketing_inventory_releases ir on ir.product_id=p.id
          where p.event_id=te.event_id and p.status='on_sale'
            and (p.visibility='public' or p.visibility='code' and exists(
              select 1 from public.ticketing_promo_codes c where c.event_id=te.event_id
               and c.code_kind='access' and c.active and upper(c.code)=upper(trim(p_access_code))
               and (c.valid_from is null or c.valid_from<=now()) and (c.valid_until is null or c.valid_until>now())
               and (c.maximum_redemptions is null or c.redemptions+c.reserved_redemptions<c.maximum_redemptions)))
            and (p.sale_start_at is null or p.sale_start_at<=now())
            and (p.sale_end_at is null or p.sale_end_at>now())),'[]'::jsonb)
    from public.ticketing_events te join public.ticketing_settings ts on ts.organization_id=te.organization_id
    join public.events ew on ew.id=te.event_id
   where te.publication_status='published' and te.policies_configured and ts.ticketing_enabled and ts.public_sales_enabled
     and (te.sales_start_at is null or te.sales_start_at<=now()) and (te.sales_end_at is null or te.sales_end_at>now())
     and te.public_slug=p_slug
$$;

ALTER FUNCTION "public"."ticketing_public_catalog_with_access"("p_slug" "text", "p_access_code" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_public_contact"("p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid := public.ticketing_home_org(p_org);
begin
  if org is null or public.ticketing_access_level(org) not in ('owner', 'manager') then
    raise exception 'Access denied';
  end if;
  return jsonb_build_object('email', (select ts.public_contact_email from public.ticketing_settings ts
                                       where ts.organization_id = org));
end $$;

ALTER FUNCTION "public"."ticketing_public_contact"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_public_event_details"("p_event" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select jsonb_build_object(
           'venue', coalesce(nullif(trim(v.name), ''), ew.data->>'venue', ''),
           'address', coalesce(nullif(trim(v.address), ''), ''),
           'city', coalesce(nullif(trim(v.city), ''), ew.data->>'city', ''),
           'region', coalesce(nullif(trim(v.region), ''), ''),
           'country', coalesce(nullif(trim(v.country), ''), ''),
           'latitude', v.latitude,
           'longitude', v.longitude,
           'organizerName', coalesce(o.name, ''),
           'organizerSlug', o.slug,
           'organizerLogoUrl', o.logo_url,
           'contactEmail', ts.public_contact_email)
    from public.ticketing_events te
    join public.ticketing_settings ts on ts.organization_id = te.organization_id
    join public.events ew on ew.id = te.event_id
    join public.organizations o on o.id = te.organization_id
    left join public.venues v on v.organization_id = te.organization_id and v.id::text = ew.data->>'venueId'
   where (te.event_id = p_event or te.public_slug = p_event)
     and ((te.publication_status = 'published' and ts.ticketing_enabled and ts.public_sales_enabled)
          or (te.archive_visible and ew.data->>'date' ~ '^\d{4}-\d{2}-\d{2}'
              and left(ew.data->>'date',10)::date < current_date))
   limit 1
$$;

ALTER FUNCTION "public"."ticketing_public_event_details"("p_event" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_public_fee_config"("p_event" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select jsonb_build_object('bps',coalesce(ts.service_fee_bps_override,ps.service_fee_bps),
    'fixedMinor',ps.service_fee_fixed_minor,'capMinor',ps.service_fee_cap_minor,'currency',ps.currency,
    'paidCheckout',ps.stripe_mode<>'off' and coalesce(pa.charges_enabled,false))
  from public.ticketing_platform_settings ps
  join public.ticketing_events e on e.event_id=p_event
  left join public.ticketing_settings ts on ts.organization_id=e.organization_id
  left join public.ticketing_payout_accounts pa on pa.organization_id=e.organization_id
  where ps.id
$$;

ALTER FUNCTION "public"."ticketing_public_fee_config"("p_event" "text") OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_events" (
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "public_slug" "text",
    "publication_status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "artwork_url" "text",
    "public_description" "text" DEFAULT ''::"text" NOT NULL,
    "sales_start_at" timestamp with time zone,
    "sales_end_at" timestamp with time zone,
    "policies_configured" boolean DEFAULT false NOT NULL,
    "current_policy_version" integer DEFAULT 0 NOT NULL,
    "change_review_required" boolean DEFAULT false NOT NULL,
    "provider_ready" boolean DEFAULT false NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "archive_visible" boolean DEFAULT true NOT NULL,
    "listed" boolean DEFAULT true NOT NULL,
    "settings" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "ticketing_events_check" CHECK ((("sales_end_at" IS NULL) OR ("sales_start_at" IS NULL) OR ("sales_end_at" > "sales_start_at"))),
    CONSTRAINT "ticketing_events_current_policy_version_check" CHECK (("current_policy_version" >= 0)),
    CONSTRAINT "ticketing_events_public_slug_check" CHECK ((("public_slug" IS NULL) OR ("public_slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::"text"))),
    CONSTRAINT "ticketing_events_publication_status_check" CHECK (("publication_status" = ANY (ARRAY['draft'::"text", 'published'::"text", 'paused'::"text", 'ended'::"text", 'cancelled'::"text", 'archived'::"text"]))),
    CONSTRAINT "ticketing_events_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_events" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_publish_event"("p_event" "text") RETURNS "public"."ticketing_events"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare e public.ticketing_events%rowtype;
begin
  select * into e from public.ticketing_events where event_id=p_event for update;
  if e.event_id is null or not public.ticketing_has_capability(e.organization_id,'ticketing.manage') then raise exception 'Access denied'; end if;
  if not e.policies_configured or e.public_slug is null then raise exception 'Policies and public slug are required'; end if;
  if not exists(select 1 from public.ticketing_products where event_id=p_event and status='on_sale') then raise exception 'At least one product must be on sale'; end if;
  update public.ticketing_events set publication_status='published',change_review_required=false,
    version=version+1,updated_at=now() where event_id=p_event returning * into e;
  update public.ticketing_alerts set resolved_at=now(),resolved_by=auth.uid()
   where event_id=p_event and kind='canonical_event_changed' and resolved_at is null;
  return e;
end $$;

ALTER FUNCTION "public"."ticketing_publish_event"("p_event" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_query_crm"("p_search" "text" DEFAULT ''::"text", "p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("fan_id" "uuid", "display_name" "text", "city" "text", "lifecycle_stage" "text", "tags" "text"[], "internal_notes" "text", "email" "text", "phone" "text", "email_opt_in" boolean, "sms_opt_in" boolean, "total_tickets" bigint, "lifetime_value_minor" bigint, "last_event_date" "text", "profile_version" integer, "total_count" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  with permitted as (
    select s.organization_id from public.ticketing_settings s
     where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.crm'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1
  ), base as (
    select f.id,f.display_name,f.city,coalesce(fp.lifecycle_stage,f.lifecycle_stage,'ticket_buyer') as stage,
           coalesce(fp.tags,'{}'::text[]) as tags,coalesce(fp.internal_notes,'') as notes,
           coalesce(fp.version,0) as profile_version,
           (select i.normalized_value from public.ticketing_fan_identifiers i
             where i.fan_id=f.id and i.kind='email' order by i.verified_at desc nulls last,i.created_at desc limit 1) as email,
           (select i.normalized_value from public.ticketing_fan_identifiers i
             where i.fan_id=f.id and i.kind='phone' order by i.verified_at desc nulls last,i.created_at desc limit 1) as phone,
           exists(select 1 from public.ticketing_consents c where c.fan_id=f.id and c.channel='email'
             and c.state='granted' and not exists(select 1 from public.ticketing_consents newer where newer.fan_id=c.fan_id
               and newer.channel=c.channel and newer.occurred_at>c.occurred_at)) as email_ok,
           exists(select 1 from public.ticketing_consents c where c.fan_id=f.id and c.channel='sms'
             and c.state='granted' and not exists(select 1 from public.ticketing_consents newer where newer.fan_id=c.fan_id
               and newer.channel=c.channel and newer.occurred_at>c.occurred_at)) as sms_ok,
           coalesce((select sum(oi.quantity) from public.ticketing_orders o join public.ticketing_order_items oi on oi.order_id=o.id
             where o.fan_id=f.id and o.status in ('confirmed','partially_refunded')),0)::bigint as tickets,
           coalesce((select sum(o.total_minor-o.refunded_minor) from public.ticketing_orders o
             where o.fan_id=f.id and o.status in ('confirmed','partially_refunded','refunded')),0)::bigint as ltv,
           (select ew.data->>'date' from public.ticketing_orders o join public.events ew on ew.id=o.event_id
             where o.fan_id=f.id order by ew.data->>'date' desc limit 1) as last_date
      from public.ticketing_fans f join permitted p on p.organization_id=f.organization_id
      left join public.ticketing_fan_profiles fp on fp.fan_id=f.id
  ), filtered as (
    select * from base where trim(coalesce(p_search,''))=''
      or display_name ilike '%'||trim(p_search)||'%' or coalesce(email,'') ilike '%'||trim(p_search)||'%'
      or coalesce(phone,'') ilike '%'||trim(p_search)||'%' or city ilike '%'||trim(p_search)||'%'
  )
  select id,display_name,city,stage,tags,notes,email,phone,email_ok,sms_ok,tickets,ltv,last_date,profile_version,
         count(*) over() from filtered order by ltv desc,display_name limit greatest(1,least(p_limit,100))
         offset greatest(p_offset,0)
$$;

ALTER FUNCTION "public"."ticketing_query_crm"("p_search" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_query_refund_history"("p_event" "text" DEFAULT NULL::"text", "p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("refund_id" "uuid", "order_id" "uuid", "event_id" "text", "amount_minor" bigint, "reason" "text", "status" "text", "provider_reference" "text", "requested_by" "uuid", "processed_by" "uuid", "created_at" timestamp with time zone, "updated_at" timestamp with time zone, "order_total_minor" bigint, "order_refunded_minor" bigint, "purchaser_snapshot" "jsonb", "total_count" bigint, "fee_refund_minor" bigint, "ticket_count" integer, "failure_message" "text", "requested_by_name" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select r.id,r.order_id,o.event_id,r.amount_minor,r.reason,r.status,r.provider_reference,r.requested_by,
         r.processed_by,r.created_at,r.updated_at,o.total_minor,o.refunded_minor,o.purchaser_snapshot,count(*) over(),
         r.fee_refund_minor,coalesce(array_length(r.ticket_ids,1),0),r.failure_message,
         (select coalesce(nullif(p.display_name,''),u.email) from auth.users u
            left join public.profiles p on p.user_id=u.id where u.id=r.requested_by)
    from public.ticketing_refunds r join public.ticketing_orders o on o.id=r.order_id
   where public.ticketing_has_capability(o.organization_id,'ticketing.orders')
     and (p_event is null or o.event_id=p_event)
     and (p_org is null or o.organization_id=p_org)
   order by r.created_at desc limit greatest(1,least(p_limit,500)) offset greatest(p_offset,0)
$$;

ALTER FUNCTION "public"."ticketing_query_refund_history"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_query_refunds"("p_event" "text" DEFAULT NULL::"text", "p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("refund_id" "uuid", "order_id" "uuid", "event_id" "text", "amount_minor" bigint, "reason" "text", "status" "text", "provider_reference" "text", "requested_by" "uuid", "processed_by" "uuid", "created_at" timestamp with time zone, "updated_at" timestamp with time zone, "order_total_minor" bigint, "order_refunded_minor" bigint, "purchaser_snapshot" "jsonb", "total_count" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select r.id,r.order_id,o.event_id,r.amount_minor,r.reason,r.status,r.provider_reference,r.requested_by,
         r.processed_by,r.created_at,r.updated_at,o.total_minor,o.refunded_minor,o.purchaser_snapshot,count(*) over()
    from public.ticketing_refunds r join public.ticketing_orders o on o.id=r.order_id
   where public.ticketing_has_capability(o.organization_id,'ticketing.orders')
     and (p_event is null or o.event_id=p_event)
     and (p_org is null or o.organization_id=p_org)
   order by r.created_at desc limit greatest(1,least(p_limit,100)) offset greatest(p_offset,0)
$$;

ALTER FUNCTION "public"."ticketing_query_refunds"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_reachable"("p_org" "uuid", "p_definition" "jsonb", "p_channel" "text", "p_require_consent" boolean DEFAULT true) RETURNS TABLE("fan_id" "uuid", "channel" "text", "identifier_id" "uuid", "consent_id" "uuid", "destination" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select a.fan_id,ch.channel,i.id,cons.id,i.normalized_value
    from public.ticketing_resolve_audience(p_org,p_definition) a
    cross join lateral (select unnest(case when p_channel='both' then array['email','sms']::text[]
                                           else array[p_channel] end) as channel) ch
    join lateral (select fi.id,fi.normalized_value from public.ticketing_fan_identifiers fi
      where fi.fan_id=a.fan_id and fi.kind=case when ch.channel='sms' then 'phone' else 'email' end
        and (fi.verified_at is not null or (not p_require_consent and ch.channel='email'))
      order by fi.verified_at desc nulls last,fi.created_at desc limit 1) i on true
    left join lateral (select tc.id,tc.state from public.ticketing_consents tc
      where tc.fan_id=a.fan_id and tc.channel=ch.channel order by tc.occurred_at desc,tc.id desc limit 1) cons on true
   where cons.state='granted' or (not p_require_consent and ch.channel='email')
$$;

ALTER FUNCTION "public"."ticketing_reachable"("p_org" "uuid", "p_definition" "jsonb", "p_channel" "text", "p_require_consent" boolean) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_recipient_org"("p_recipient" "uuid") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select organization_id from public.ticketing_campaign_recipients where id = p_recipient
$$;

ALTER FUNCTION "public"."ticketing_recipient_org"("p_recipient" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_reconcile_event_drafts"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  inserted_count integer;
begin
  insert into public.ticketing_events (event_id, organization_id)
  select event.id, event.organization_id
    from public.events event
   where event.id not like 'general-%'
  on conflict (event_id) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

ALTER FUNCTION "public"."ticketing_reconcile_event_drafts"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_record_click"("p_key" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare l public.ticketing_tracked_links%rowtype;
begin
  if p_key is null or p_key !~ '^[a-z0-9]{12}$' then return null; end if;
  update public.ticketing_tracked_links
     set click_count = click_count + 1, first_clicked_at = coalesce(first_clicked_at, now())
   where key = p_key returning * into l;
  if l.key is null then return null; end if;
  update public.ticketing_campaign_recipients
     set click_count = click_count + 1, clicked_at = coalesce(clicked_at, now()),
         opened_at = case when channel = 'email' then coalesce(opened_at, now()) else opened_at end,
         updated_at = now()
   where id = l.recipient_id;
  perform public.ticketing_refresh_campaign_stats(l.campaign_id);
  return l.url;
end $_$;

ALTER FUNCTION "public"."ticketing_record_click"("p_key" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_record_link_visit"("p_event" "text", "p_visitor" "text", "p_ref" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare link uuid;
begin
  if p_event is null or p_visitor is null or char_length(p_visitor) not between 8 and 80 then return; end if;
  if public.ticketing_visit_cap_reached(p_event) then return; end if;
  if p_ref is not null and char_length(p_ref) <= 40 then
    select l.id into link from public.ticketing_event_links l
     where l.event_id = p_event and l.code = lower(trim(p_ref)) and l.archived_at is null;
  end if;
  insert into public.ticketing_event_page_visits(event_id, visitor, tracking_link_id)
  select e.event_id, p_visitor, link from public.ticketing_events e where e.event_id = p_event
  on conflict (event_id, visitor, visit_day) do update
    set tracking_link_id = coalesce(public.ticketing_event_page_visits.tracking_link_id, excluded.tracking_link_id);
end $$;

ALTER FUNCTION "public"."ticketing_record_link_visit"("p_event" "text", "p_visitor" "text", "p_ref" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_record_open"("p_recipient" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare campaign uuid;
begin
  update public.ticketing_campaign_recipients set opened_at = now(), updated_at = now()
   where id = p_recipient and opened_at is null returning campaign_id into campaign;
  if campaign is null then return false; end if;
  perform public.ticketing_refresh_campaign_stats(campaign);
  return true;
end $$;

ALTER FUNCTION "public"."ticketing_record_open"("p_recipient" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_record_page_visit"("p_event" "text", "p_visitor" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if p_event is null or p_visitor is null or char_length(p_visitor) not between 8 and 80 then
    return;
  end if;
  if public.ticketing_visit_cap_reached(p_event) then
    return;
  end if;
  insert into public.ticketing_event_page_visits(event_id, visitor)
  select e.event_id, p_visitor from public.ticketing_events e where e.event_id = p_event
  on conflict do nothing;
end $$;

ALTER FUNCTION "public"."ticketing_record_page_visit"("p_event" "text", "p_visitor" "text") OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_payouts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "scope" "text" NOT NULL,
    "organization_id" "uuid",
    "provider_payout_ref" "text",
    "amount_minor" bigint NOT NULL,
    "currency" character(3) DEFAULT 'USD'::"bpchar" NOT NULL,
    "method" "text" DEFAULT 'standard'::"text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "arrival_date" "date",
    "failure_message" "text",
    "requested_by" "uuid",
    "idempotency_key" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_payouts_amount_minor_check" CHECK (("amount_minor" > 0)),
    CONSTRAINT "ticketing_payouts_check" CHECK ((("scope" = 'organization'::"text") = ("organization_id" IS NOT NULL))),
    CONSTRAINT "ticketing_payouts_currency_check" CHECK (("currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_payouts_method_check" CHECK (("method" = ANY (ARRAY['standard'::"text", 'instant'::"text"]))),
    CONSTRAINT "ticketing_payouts_scope_check" CHECK (("scope" = ANY (ARRAY['organization'::"text", 'platform'::"text"]))),
    CONSTRAINT "ticketing_payouts_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'in_transit'::"text", 'paid'::"text", 'failed'::"text", 'canceled'::"text"])))
);

ALTER TABLE "public"."ticketing_payouts" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_record_payout"("p_payout" "jsonb") RETURNS "public"."ticketing_payouts"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare saved public.ticketing_payouts%rowtype; org uuid; ref text:=nullif(p_payout->>'providerPayoutRef','');
begin
  org:=nullif(p_payout->>'organizationId','')::uuid;
  if ref is not null then
    update public.ticketing_payouts set status=coalesce(nullif(p_payout->>'status',''),status),
      arrival_date=coalesce(nullif(p_payout->>'arrivalDate','')::date,arrival_date),
      failure_message=coalesce(nullif(p_payout->>'failureMessage',''),failure_message),updated_at=now()
     where provider_payout_ref=ref returning * into saved;
    if saved.id is not null then return saved; end if;
  end if;
  insert into public.ticketing_payouts(scope,organization_id,provider_payout_ref,amount_minor,currency,method,status,
    arrival_date,failure_message,requested_by,idempotency_key)
  values(coalesce(nullif(p_payout->>'scope',''),case when org is null then 'platform' else 'organization' end),org,ref,
    (p_payout->>'amountMinor')::bigint,upper(coalesce(nullif(p_payout->>'currency',''),'USD')),
    coalesce(nullif(p_payout->>'method',''),'standard'),coalesce(nullif(p_payout->>'status',''),'pending'),
    nullif(p_payout->>'arrivalDate','')::date,nullif(p_payout->>'failureMessage',''),
    nullif(p_payout->>'requestedBy','')::uuid,coalesce(nullif(p_payout->>'idempotencyKey',''),'payout-'||coalesce(ref,gen_random_uuid()::text)))
  on conflict (idempotency_key) do update set provider_payout_ref=coalesce(excluded.provider_payout_ref,ticketing_payouts.provider_payout_ref),
    status=excluded.status,arrival_date=coalesce(excluded.arrival_date,ticketing_payouts.arrival_date),
    failure_message=coalesce(excluded.failure_message,ticketing_payouts.failure_message),updated_at=now()
  returning * into saved;
  return saved;
end $$;

ALTER FUNCTION "public"."ticketing_record_payout"("p_payout" "jsonb") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_record_sms_status"("p_recipient" "uuid", "p_status" "text", "p_message_sid" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare r public.ticketing_campaign_recipients%rowtype;
begin
  select * into r from public.ticketing_campaign_recipients where id = p_recipient and channel = 'sms' for update;
  if r.id is null then return false; end if;
  if r.provider_message_ref is not null and p_message_sid is not null and r.provider_message_ref <> p_message_sid then
    return false;
  end if;
  if p_status = 'delivered' then
    update public.ticketing_campaign_recipients
       set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
     where id = r.id;
  elsif p_status in ('failed', 'undelivered') then
    update public.ticketing_campaign_recipients set status = 'failed', updated_at = now() where id = r.id;
  else
    return false;
  end if;
  perform public.ticketing_refresh_campaign_stats(r.campaign_id);
  return true;
end $$;

ALTER FUNCTION "public"."ticketing_record_sms_status"("p_recipient" "uuid", "p_status" "text", "p_message_sid" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_refresh_campaign_stats"("p_campaign" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare s record;
begin
  select count(*) filter (where status in ('sent','delivered'))::int sent,
         count(*) filter (where status = 'failed')::int failed,
         count(*) filter (where status = 'delivered')::int confirmed,
         count(*) filter (where channel = 'email' and status in ('sent','delivered'))::int emails,
         count(*) filter (where opened_at is not null)::int opened,
         count(*) filter (where clicked_at is not null)::int clicked
    into s from public.ticketing_campaign_recipients where campaign_id = p_campaign;
  update public.ticketing_campaigns
     set delivered_count = s.sent, failed_count = s.failed, confirmed_count = s.confirmed,
         email_sent_count = s.emails, open_count = s.opened, click_count = s.clicked
   where id = p_campaign;
  return jsonb_build_object('sent',s.sent,'failed',s.failed,'confirmed',s.confirmed,'emails',s.emails,
    'opened',s.opened,'clicked',s.clicked);
end $$;

ALTER FUNCTION "public"."ticketing_refresh_campaign_stats"("p_campaign" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_refresh_operational_alerts"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare n integer:=0; r record;
begin
  for r in
    select organization_id,event_id,'stuck_outbox'::text kind,
           count(*)::text||' ticket delivery jobs are stuck' message
      from public.ticketing_outbox_jobs
     where (status='processing' and locked_at<now()-interval '10 minutes')
        or (status in ('pending','failed') and available_at<now()-interval '15 minutes')
     group by organization_id,event_id
    union all
    select e.organization_id,e.event_id,'high_scan_conflict_rate',
           'Scan conflicts exceeded 5% in the last hour'
      from public.ticketing_events e
     where (select count(*) from public.ticketing_scan_events s where s.event_id=e.event_id and s.received_at>now()-interval '1 hour')>=20
       and (select count(*) filter(where s.result in ('duplicate','conflict','revoked','wrong_event'))::numeric/count(*)
              from public.ticketing_scan_events s where s.event_id=e.event_id and s.received_at>now()-interval '1 hour')>.05
    union all
    select e.organization_id,e.event_id,'provider_mode_mismatch',
           'Paid products are exposed while the payment provider is not ready'
      from public.ticketing_events e join public.ticketing_settings st on st.organization_id=e.organization_id
     where st.public_sales_enabled and e.publication_status='published'
       and exists(select 1 from public.ticketing_products p where p.event_id=e.event_id and p.status='on_sale' and p.price_minor>0)
       and (st.payment_provider='none' or not e.provider_ready)
  loop
    if not exists(select 1 from public.ticketing_alerts a where a.organization_id=r.organization_id
      and a.event_id is not distinct from r.event_id and a.kind=r.kind and a.resolved_at is null) then
      insert into public.ticketing_alerts(organization_id,event_id,severity,kind,message)
      values(r.organization_id,r.event_id,'critical',r.kind,r.message); n:=n+1;
    end if;
  end loop;
  return n;
end $$;

ALTER FUNCTION "public"."ticketing_refresh_operational_alerts"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_refunds_automation"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare o public.ticketing_orders%rowtype;
begin
  if new.status='succeeded' and old.status is distinct from 'succeeded' then
    select * into o from public.ticketing_orders where id=new.order_id;
    if o.fan_id is not null then
      perform public.ticketing_emit_automation(o.organization_id,o.event_id,'refund_updated',
        'refund:'||new.id::text||':succeeded',
        jsonb_build_object('fanId',o.fan_id,'orderId',o.id,'refundId',new.id,
          'variables',jsonb_build_object('refund_amount','$'||to_char(new.amount_minor/100.0,'FM999999990.00'))));
    end if;
  end if;
  return new;
end $_$;

ALTER FUNCTION "public"."ticketing_refunds_automation"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_release_checkout"("p_hold" "uuid", "p_session" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare h public.ticketing_inventory_holds%rowtype;
begin
  select * into h from public.ticketing_inventory_holds where id=p_hold for update;
  if h.id is null or h.status<>'active' or h.provider_checkout_ref is distinct from p_session then return false; end if;
  return public.ticketing_release_hold(h.id,'expired');
end $$;

ALTER FUNCTION "public"."ticketing_release_checkout"("p_hold" "uuid", "p_session" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_release_hold"("p_hold" "uuid", "p_reason" "text" DEFAULT 'released'::"text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; i record;
begin
  select * into h from public.ticketing_inventory_holds where id=p_hold for update;
  if h.id is null or h.status<>'active' then return false; end if;
  for i in select inventory_pool_id,admissions from public.ticketing_hold_items where hold_id=h.id and inventory_pool_id is not null loop
    update public.ticketing_inventory_pools set held=greatest(held-i.admissions,0),version=version+1,updated_at=now() where id=i.inventory_pool_id;
  end loop;
  update public.ticketing_promo_codes set reserved_redemptions=greatest(reserved_redemptions-1,0)
   where id in (h.access_code_id,h.promo_code_id);
  update public.ticketing_reserved_units set status='available',hold_id=null where hold_id=h.id and status='held';
  update public.ticketing_inventory_holds set status=case when p_reason='expired' then 'expired' else 'released' end where id=h.id;
  return true;
end $$;

ALTER FUNCTION "public"."ticketing_release_hold"("p_hold" "uuid", "p_reason" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_remove_integration"("p_org" "uuid", "p_channel" "text", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare i public.ticketing_integrations%rowtype;
begin
  select * into i from public.ticketing_integrations where organization_id=p_org and channel=p_channel for update;
  if i.organization_id is null then return jsonb_build_object('channel',p_channel,'removed',false); end if;
  if i.vault_secret is not null and public.ticketing_vault_available() then
    execute 'delete from vault.secrets where id=$1' using i.vault_secret;
  end if;
  delete from public.ticketing_integrations where organization_id=p_org and channel=p_channel;
  insert into public.ticketing_audit_events(organization_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(p_org,p_actor,'ticketing.integration_disconnected','ticketing_integrations',p_channel,
    jsonb_build_object('provider',i.provider));
  return jsonb_build_object('channel',p_channel,'removed',true);
end $_$;

ALTER FUNCTION "public"."ticketing_remove_integration"("p_org" "uuid", "p_channel" "text", "p_actor" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_request_cancellation"("p_order" "uuid", "p_reason" "text", "p_idempotency_key" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare o public.ticketing_orders%rowtype; r public.ticketing_order_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(trim(p_reason))<3 then raise exception 'Cancellation reason is required'; end if;
  if length(p_idempotency_key)<8 then raise exception 'Invalid idempotency key'; end if;
  select * into o from public.ticketing_orders where id=p_order for update;
  if o.id is null or o.auth_user_id is distinct from auth.uid() then raise exception 'Order not found'; end if;
  if o.status not in ('confirmed','partially_refunded') then raise exception 'Order cannot be cancelled'; end if;
  select * into r from public.ticketing_order_requests
   where order_id=p_order and idempotency_key=p_idempotency_key;
  if r.id is not null then
    return jsonb_build_object('requestId',r.id,'status',r.status,'idempotent',true);
  end if;
  insert into public.ticketing_order_requests(order_id,organization_id,event_id,requested_by,reason,idempotency_key)
  values(o.id,o.organization_id,o.event_id,auth.uid(),trim(p_reason),p_idempotency_key) returning * into r;
  insert into public.ticketing_alerts(organization_id,event_id,severity,kind,message)
  values(o.organization_id,o.event_id,'warning','cancellation_requested','Cancellation requested for order '||o.id::text||'.');
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,request_ref)
  values(o.organization_id,o.event_id,auth.uid(),'ticketing.cancellation_requested','ticketing_order_requests',r.id::text,p_idempotency_key);
  return jsonb_build_object('requestId',r.id,'status',r.status,'idempotent',false);
end $$;

ALTER FUNCTION "public"."ticketing_request_cancellation"("p_order" "uuid", "p_reason" "text", "p_idempotency_key" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_request_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_reason" "text", "p_idempotency_key" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  return public.ticketing_create_refund(p_order,p_amount_minor,'{}'::uuid[],false,p_reason,p_idempotency_key,null);
end $$;

ALTER FUNCTION "public"."ticketing_request_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_reason" "text", "p_idempotency_key" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_resend_order_tickets"("p_orders" "uuid"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare o public.ticketing_orders%rowtype; queued integer := 0; skipped jsonb := '[]'::jsonb; oid uuid;
begin
  if p_orders is null or cardinality(p_orders) = 0 then raise exception 'Pick at least one order'; end if;
  if cardinality(p_orders) > 200 then raise exception 'Resend up to 200 orders at a time'; end if;
  foreach oid in array p_orders loop
    select * into o from public.ticketing_orders where id = oid;
    if o.id is null or not public.ticketing_can_handle_order(o.organization_id) then
      skipped := skipped || jsonb_build_array(jsonb_build_object('orderId', oid, 'reason', 'Not found'));
    elsif not public.ticketing_order_counts_as_sale(o.status, o.payment_status) then
      skipped := skipped || jsonb_build_array(jsonb_build_object('orderId', oid, 'reason', 'Not a paid or confirmed order'));
    elsif coalesce(o.purchaser_snapshot->>'email', '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      skipped := skipped || jsonb_build_array(jsonb_build_object('orderId', oid, 'reason', 'No email address'));
    elsif not exists (select 1 from public.ticketing_tickets t where t.order_id = o.id and t.status = 'valid') then
      skipped := skipped || jsonb_build_array(jsonb_build_object('orderId', oid, 'reason', 'No valid tickets'));
    elsif exists (select 1 from public.ticketing_outbox_jobs j where j.order_id = o.id and j.job_kind = 'deliver_order'
                    and (j.status in ('pending', 'processing')
                         or (j.status = 'failed' and j.attempts < 10)
                         or (j.status = 'succeeded' and j.updated_at > now() - interval '2 minutes'))) then
      skipped := skipped || jsonb_build_array(jsonb_build_object('orderId', oid, 'reason', 'Already sending'));
    else
      insert into public.ticketing_outbox_jobs(organization_id, event_id, order_id, job_kind, payload)
      values (o.organization_id, o.event_id, o.id, 'deliver_order', jsonb_build_object('resend', true, 'requestedBy', auth.uid()));
      insert into public.ticketing_audit_events(organization_id, event_id, actor_user_id, action, subject_table, subject_ref, metadata)
      values (o.organization_id, o.event_id, auth.uid(), 'ticketing.tickets_resent', 'ticketing_orders', o.id::text, '{}'::jsonb);
      queued := queued + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', queued, 'skipped', skipped);
end $_$;

ALTER FUNCTION "public"."ticketing_resend_order_tickets"("p_orders" "uuid"[]) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_reserve_inventory"("p_event_id" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_hold_minutes" integer DEFAULT 12, "p_auth_user_id" "uuid" DEFAULT NULL::"uuid", "p_access_code" "text" DEFAULT NULL::"text", "p_promo_code" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
declare h public.ticketing_inventory_holds%rowtype; item jsonb; p public.ticketing_products%rowtype;
        pool public.ticketing_inventory_pools%rowtype; qty integer; admissions integer; subtotal bigint:=0;
        discount bigint:=0; linked_fan uuid; settings public.ticketing_settings%rowtype;
        access_row public.ticketing_promo_codes%rowtype; promo_row public.ticketing_promo_codes%rowtype;
        access_required boolean:=false; buyer_committed integer:=0; unit_row record; allocated_units integer:=0;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key)<8 then raise exception 'Invalid idempotency key'; end if;
  select * into h from public.ticketing_inventory_holds where event_id=p_event_id and idempotency_key=p_idempotency_key;
  if h.id is not null then return jsonb_build_object('holdId',h.id,'expiresAt',h.expires_at,'totalMinor',h.total_minor,'currency',h.currency); end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Select at least one product'; end if;
  select s.* into settings from public.ticketing_events e join public.ticketing_settings s on s.organization_id=e.organization_id
   where e.event_id=p_event_id and e.publication_status='published' and e.policies_configured
     and (e.sales_start_at is null or e.sales_start_at<=now()) and (e.sales_end_at is null or e.sales_end_at>now());
  if settings.organization_id is null or not settings.ticketing_enabled or not settings.public_sales_enabled then
    raise exception 'This event is not accepting orders';
  end if;
  select fa.fan_id into linked_fan from public.ticketing_fan_accounts fa
   where fa.organization_id=settings.organization_id and fa.auth_user_id=coalesce(p_auth_user_id,auth.uid());
  if nullif(trim(coalesce(p_access_code,'')),'') is not null then
    select * into access_row from public.ticketing_promo_codes
     where event_id=p_event_id and upper(code)=upper(trim(p_access_code)) and code_kind='access' for update;
    if access_row.id is null or not access_row.active
       or access_row.valid_from is not null and access_row.valid_from>now()
       or access_row.valid_until is not null and access_row.valid_until<=now()
       or access_row.maximum_redemptions is not null
          and access_row.redemptions+access_row.reserved_redemptions>=access_row.maximum_redemptions then
      raise exception 'Access code is invalid or unavailable';
    end if;
  end if;
  if nullif(trim(coalesce(p_promo_code,'')),'') is not null then
    select * into promo_row from public.ticketing_promo_codes
     where event_id=p_event_id and upper(code)=upper(trim(p_promo_code)) and code_kind='discount' for update;
    if promo_row.id is null or not promo_row.active
       or promo_row.valid_from is not null and promo_row.valid_from>now()
       or promo_row.valid_until is not null and promo_row.valid_until<=now()
       or promo_row.maximum_redemptions is not null
          and promo_row.redemptions+promo_row.reserved_redemptions>=promo_row.maximum_redemptions then
      raise exception 'Promo code is invalid or unavailable';
    end if;
  end if;
  insert into public.ticketing_inventory_holds(event_id,organization_id,fan_id,idempotency_key,expires_at,
    access_code_id,promo_code_id)
  values(p_event_id,settings.organization_id,linked_fan,p_idempotency_key,
    now()+make_interval(mins=>greatest(2,least(p_hold_minutes,30))),access_row.id,promo_row.id) returning * into h;
  for item in select value from jsonb_array_elements(p_items) loop
    qty:=coalesce((item->>'quantity')::integer,0);
    select * into p from public.ticketing_products where id=(item->>'productId')::uuid and event_id=p_event_id for update;
    if p.id is null or p.status<>'on_sale' or p.visibility not in ('public','code') then raise exception 'Product unavailable'; end if;
    if p.visibility='code' then
      access_required:=true;
      if access_row.id is null then raise exception 'A valid access code is required for %',p.name; end if;
    end if;
    if qty<1 or qty>p.purchase_limit then raise exception 'Invalid quantity for %',p.name; end if;
    if linked_fan is not null then
      select coalesce(sum(x.quantity),0)::integer into buyer_committed from (
        select oi.quantity from public.ticketing_order_items oi
        join public.ticketing_orders o on o.id=oi.order_id
        where oi.product_id=p.id and o.fan_id=linked_fan and o.status in ('confirmed','partially_refunded')
        union all
        select hi.quantity from public.ticketing_hold_items hi
        join public.ticketing_inventory_holds ih on ih.id=hi.hold_id
        where hi.product_id=p.id and ih.fan_id=linked_fan and ih.status='active' and ih.expires_at>now()
      ) x;
      if buyer_committed+qty>p.purchase_limit then raise exception 'Per-buyer limit reached for %',p.name; end if;
    end if;
    if p.sale_start_at is not null and p.sale_start_at>now() or p.sale_end_at is not null and p.sale_end_at<=now() then raise exception 'Product is outside its sale window'; end if;
    admissions:=qty*p.admission_count;
    if p.inventory_pool_id is not null then
      select * into pool from public.ticketing_inventory_pools where id=p.inventory_pool_id for update;
      if pool.capacity-pool.held-pool.sold-pool.reserved<admissions then raise exception 'Not enough inventory for %',p.name; end if;
      update public.ticketing_inventory_pools set held=held+admissions,version=version+1,updated_at=now() where id=pool.id;
    end if;
    insert into public.ticketing_hold_items(hold_id,product_id,inventory_pool_id,quantity,admissions,unit_price_minor,line_total_minor)
    values(h.id,p.id,p.inventory_pool_id,qty,admissions,p.price_minor,p.price_minor*qty);
    allocated_units:=0;
    if p.product_kind in ('table','deposit') and exists(select 1 from public.ticketing_reserved_units ru where ru.product_id=p.id) then
      for unit_row in select ru.id from public.ticketing_reserved_units ru
        where ru.product_id=p.id and ru.status='available' order by ru.label limit qty for update skip locked loop
        update public.ticketing_reserved_units set status='held',hold_id=h.id where id=unit_row.id;
        allocated_units:=allocated_units+1;
      end loop;
      if allocated_units<>qty then raise exception 'Not enough reserved units for %',p.name; end if;
    end if;
    subtotal:=subtotal+p.price_minor*qty;
  end loop;
  if promo_row.id is not null then
    discount:=case promo_row.discount_kind
      when 'percent' then floor(subtotal*least(promo_row.discount_value,100)/100.0)::bigint
      when 'fixed' then least(subtotal,promo_row.discount_value)
      else 0 end;
    update public.ticketing_promo_codes set reserved_redemptions=reserved_redemptions+1 where id=promo_row.id;
  end if;
  if access_required then
    update public.ticketing_promo_codes set reserved_redemptions=reserved_redemptions+1 where id=access_row.id;
  else
    update public.ticketing_inventory_holds set access_code_id=null where id=h.id;
  end if;
  update public.ticketing_inventory_holds set subtotal_minor=subtotal,discount_minor=discount,total_minor=subtotal-discount
   where id=h.id returning * into h;
  return jsonb_build_object('holdId',h.id,'expiresAt',h.expires_at,'subtotalMinor',h.subtotal_minor,
                            'discountMinor',h.discount_minor,'totalMinor',h.total_minor,'currency',h.currency);
exception when unique_violation then
  select * into h from public.ticketing_inventory_holds where organization_id=settings.organization_id and idempotency_key=p_idempotency_key;
  return jsonb_build_object('holdId',h.id,'expiresAt',h.expires_at,'totalMinor',h.total_minor,'currency',h.currency);
end $$;

ALTER FUNCTION "public"."ticketing_reserve_inventory"("p_event_id" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_hold_minutes" integer, "p_auth_user_id" "uuid", "p_access_code" "text", "p_promo_code" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_resolve_audience"("p_org" "uuid", "p_definition" "jsonb") RETURNS TABLE("fan_id" "uuid")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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
  else
    raise exception 'Unsupported audience %',kind;
  end if;
end $$;

ALTER FUNCTION "public"."ticketing_resolve_audience"("p_org" "uuid", "p_definition" "jsonb") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_resolve_cancellation"("p_request" "uuid", "p_approve" boolean, "p_note" "text" DEFAULT ''::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare r public.ticketing_order_requests%rowtype; o public.ticketing_orders%rowtype; item record;
begin
  select * into r from public.ticketing_order_requests where id=p_request for update;
  if r.id is null or not public.ticketing_has_capability(r.organization_id,'ticketing.orders') then raise exception 'Access denied'; end if;
  if r.status<>'requested' then return jsonb_build_object('requestId',r.id,'status',r.status,'idempotent',true); end if;
  select * into o from public.ticketing_orders where id=r.order_id for update;
  if p_approve and o.total_minor>o.refunded_minor then
    raise exception 'Paid cancellation requires a completed provider refund first';
  end if;
  if p_approve then
    if exists(select 1 from public.ticketing_scan_events s join public.ticketing_tickets t on t.id=s.ticket_id
      where t.order_id=o.id and s.action='check_in' and s.result='accepted'
        and not exists(select 1 from public.ticketing_scan_events rv where rv.action='reversal'
          and rv.result='reversed' and rv.metadata->>'reversedScanId'=s.id::text)) then
      raise exception 'Reverse active admissions before cancellation';
    end if;
    for item in select p.inventory_pool_id,oi.admissions from public.ticketing_order_items oi
      join public.ticketing_products p on p.id=oi.product_id where oi.order_id=o.id and p.inventory_pool_id is not null loop
      update public.ticketing_inventory_pools set sold=greatest(sold-item.admissions,0),version=version+1,updated_at=now()
       where id=item.inventory_pool_id;
    end loop;
    update public.ticketing_tickets set status='revoked',revoked_at=now()
     where order_id=o.id and status='valid';
    update public.ticketing_reserved_units set status='available',order_id=null
     where order_id=o.id and status='sold';
    update public.ticketing_orders set status='cancelled',updated_at=now() where id=o.id;
  end if;
  update public.ticketing_order_requests set status=case when p_approve then 'approved' else 'declined' end,
    resolved_by=auth.uid(),resolution_note=nullif(trim(p_note),''),resolved_at=now(),updated_at=now() where id=r.id returning * into r;
  update public.ticketing_alerts set resolved_at=now(),resolved_by=auth.uid()
   where event_id=r.event_id and kind='cancellation_requested' and resolved_at is null
     and message='Cancellation requested for order '||r.order_id::text||'.';
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(r.organization_id,r.event_id,auth.uid(),case when p_approve then 'ticketing.cancellation_approved' else 'ticketing.cancellation_declined' end,
    'ticketing_order_requests',r.id::text,jsonb_build_object('orderId',r.order_id,'note',coalesce(p_note,'')));
  return jsonb_build_object('requestId',r.id,'status',r.status,'orderId',r.order_id);
end $$;

ALTER FUNCTION "public"."ticketing_resolve_cancellation"("p_request" "uuid", "p_approve" boolean, "p_note" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_retrieve_order"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  select jsonb_build_object('order',jsonb_build_object('id',o.id,'eventId',o.event_id,'status',o.status,
    'currency',o.currency,'totalMinor',o.total_minor,'purchaser',o.purchaser_snapshot,'createdAt',o.created_at),
    'tickets',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'eventId',t.event_id,'status',t.status,
      'admissionNumber',t.admission_number,'attendeeName',t.attendee_name,'issuedAt',t.issued_at,
      'entitlements',coalesce((select jsonb_agg(jsonb_build_object('code',e.code,'name',e.name,
        'kind',e.entitlement_kind,'quantity',pe.quantity) order by e.name)
        from public.ticketing_product_entitlements pe join public.ticketing_entitlements e on e.id=pe.entitlement_id
        join public.ticketing_order_items oi on oi.product_id=pe.product_id where oi.id=t.order_item_id),'[]'::jsonb)))
      from public.ticketing_tickets t where t.order_id=o.id),'[]'::jsonb))
  from public.ticketing_orders o where o.retrieval_token_hash=encode(digest(p_token,'sha256'),'hex')
    and o.retrieval_token_expires_at>now()
$$;

ALTER FUNCTION "public"."ticketing_retrieve_order"("p_token" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_reverse_scan"("p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare t public.ticketing_tickets%rowtype; existing public.ticketing_scan_events%rowtype;
        last_checkin public.ticketing_scan_events%rowtype; reversed public.ticketing_scan_events%rowtype;
        org uuid;
begin
  select * into existing from public.ticketing_scan_events
   where device_id=p_device and client_event_ref=p_client_event_ref;
  if existing.id is not null then
    return jsonb_build_object('scanId',existing.id,'result',existing.result,'ticketId',existing.ticket_id);
  end if;
  select * into t from public.ticketing_tickets where id=p_ticket for update;
  if t.id is null then raise exception 'Ticket not found'; end if;
  select organization_id into org from public.ticketing_events where event_id=t.event_id;
  if not exists(select 1 from public.ticketing_scanner_devices d
    where d.id=p_device and d.user_id=p_actor and d.organization_id=org and d.status='active') then
    raise exception 'Scanner device is not enrolled';
  end if;
  if not public.ticketing_actor_can_scan(t.event_id,p_actor) then raise exception 'Scanner is not assigned'; end if;
  select * into last_checkin from public.ticketing_scan_events s where s.ticket_id=t.id
    and s.action='check_in' and s.result='accepted'
    and not exists(select 1 from public.ticketing_scan_events r where r.ticket_id=t.id
      and r.action='reversal' and r.result='reversed' and r.metadata->>'reversedScanId'=s.id::text)
    order by s.received_at desc limit 1;
  if last_checkin.id is null then raise exception 'Ticket is not currently checked in'; end if;
  insert into public.ticketing_scan_events(event_id,ticket_id,device_id,actor_user_id,action,result,
    client_event_ref,offline,occurred_at,metadata)
  values(t.event_id,t.id,p_device,p_actor,'reversal','reversed',p_client_event_ref,false,p_occurred_at,
    jsonb_build_object('reversedScanId',last_checkin.id)) returning * into reversed;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,
    request_ref,metadata) values(org,t.event_id,p_actor,'ticketing.scan_reversed','ticketing_tickets',t.id::text,
      p_client_event_ref,jsonb_build_object('scanId',last_checkin.id,'reversalId',reversed.id));
  return jsonb_build_object('scanId',reversed.id,'result','reversed','ticketId',t.id);
end $$;

ALTER FUNCTION "public"."ticketing_reverse_scan"("p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_run_maintenance"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare expired integer; alerts integer; reconciled integer; campaign_jobs integer; timed integer;
begin
  reconciled:=public.ticketing_reconcile_event_drafts();
  expired:=public.ticketing_expire_holds();
  alerts:=public.ticketing_refresh_operational_alerts();
  timed:=public.ticketing_schedule_timed_automations();
  campaign_jobs:=public.ticketing_materialize_due_campaigns();
  return jsonb_build_object('reconciledEventDrafts',reconciled,'expiredHolds',expired,'newAlerts',alerts,
    'timedAutomations',timed,'campaignJobs',campaign_jobs,'ranAt',clock_timestamp());
end $$;

ALTER FUNCTION "public"."ticketing_run_maintenance"() OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_automation_rules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text",
    "name" "text" NOT NULL,
    "trigger_kind" "text" NOT NULL,
    "delay_seconds" integer DEFAULT 0 NOT NULL,
    "channel" "text" NOT NULL,
    "conditions" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "subject" "text" DEFAULT ''::"text" NOT NULL,
    "template" "text" NOT NULL,
    "enabled" boolean DEFAULT false NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "created_by" "uuid",
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sent_count" integer DEFAULT 0 NOT NULL,
    "system_key" "text",
    CONSTRAINT "ticketing_automation_rules_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'sms'::"text", 'both'::"text"]))),
    CONSTRAINT "ticketing_automation_rules_delay_seconds_check" CHECK ((("delay_seconds" >= '-2592000'::integer) AND ("delay_seconds" <= 2592000))),
    CONSTRAINT "ticketing_automation_rules_name_check" CHECK ((("char_length"(TRIM(BOTH FROM "name")) >= 1) AND ("char_length"(TRIM(BOTH FROM "name")) <= 180))),
    CONSTRAINT "ticketing_automation_rules_sent_count_check" CHECK (("sent_count" >= 0)),
    CONSTRAINT "ticketing_automation_rules_subject_check" CHECK (("char_length"("subject") <= 240)),
    CONSTRAINT "ticketing_automation_rules_system_key_check" CHECK ((("system_key" IS NULL) OR ("system_key" = ANY (ARRAY['refund_receipt'::"text", 'event_cancelled'::"text", 'event_rescheduled'::"text", 'event_changed'::"text"])))),
    CONSTRAINT "ticketing_automation_rules_template_check" CHECK ((("char_length"(TRIM(BOTH FROM "template")) >= 1) AND ("char_length"(TRIM(BOTH FROM "template")) <= 10000))),
    CONSTRAINT "ticketing_automation_rules_trigger_kind_check" CHECK (("trigger_kind" = ANY (ARRAY['order_confirmed'::"text", 'event_published'::"text", 'inventory_threshold'::"text", 'before_doors'::"text", 'event_changed'::"text", 'event_rescheduled'::"text", 'event_cancelled'::"text", 'refund_updated'::"text", 'after_event'::"text"]))),
    CONSTRAINT "ticketing_automation_rules_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_automation_rules" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_save_automation"("p_rule" "jsonb", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "public"."ticketing_automation_rules"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid; saved public.ticketing_automation_rules%rowtype; existing public.ticketing_automation_rules%rowtype;
        rule_id uuid;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.campaigns'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  rule_id:=nullif(p_rule->>'id','')::uuid;
  if rule_id is null then
    insert into public.ticketing_automation_rules(organization_id,event_id,name,trigger_kind,delay_seconds,channel,
      conditions,subject,template,enabled,created_by,updated_by)
    values(org,nullif(p_rule->>'eventId',''),trim(p_rule->>'name'),p_rule->>'triggerKind',
      coalesce((p_rule->>'delaySeconds')::integer,0),p_rule->>'channel',coalesce(p_rule->'conditions','{}'),
      coalesce(p_rule->>'subject',''),p_rule->>'template',coalesce((p_rule->>'enabled')::boolean,false),auth.uid(),auth.uid())
    returning * into saved;
  else
    select * into existing from public.ticketing_automation_rules where id=rule_id and organization_id=org for update;
    if existing.id is null then raise exception 'Automation not found'; end if;
    if existing.system_key is not null then
      -- System messages are always on and keep their trigger; only the wording and channel change.
      update public.ticketing_automation_rules set channel=p_rule->>'channel',subject=coalesce(p_rule->>'subject',''),
        template=p_rule->>'template',version=version+1,updated_by=auth.uid(),updated_at=now()
       where id=rule_id and version=coalesce((p_rule->>'version')::integer,version) returning * into saved;
    else
      update public.ticketing_automation_rules set event_id=nullif(p_rule->>'eventId',''),name=trim(p_rule->>'name'),
        trigger_kind=p_rule->>'triggerKind',delay_seconds=coalesce((p_rule->>'delaySeconds')::integer,0),
        channel=p_rule->>'channel',conditions=coalesce(p_rule->'conditions','{}'),subject=coalesce(p_rule->>'subject',''),
        template=p_rule->>'template',enabled=coalesce((p_rule->>'enabled')::boolean,false),version=version+1,
        updated_by=auth.uid(),updated_at=now() where id=rule_id
        and version=coalesce((p_rule->>'version')::integer,version) returning * into saved;
    end if;
    if saved.id is null then raise exception 'Automation changed elsewhere'; end if;
  end if;
  return saved;
end $$;

ALTER FUNCTION "public"."ticketing_save_automation"("p_rule" "jsonb", "p_org" "uuid") OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_campaigns" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text",
    "audience_id" "uuid",
    "name" "text" NOT NULL,
    "channel" "text" NOT NULL,
    "audience_definition" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "subject" "text" DEFAULT ''::"text" NOT NULL,
    "message" "text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "scheduled_at" timestamp with time zone,
    "queued_at" timestamp with time zone,
    "sent_at" timestamp with time zone,
    "recipient_count" integer DEFAULT 0 NOT NULL,
    "delivered_count" integer DEFAULT 0 NOT NULL,
    "failed_count" integer DEFAULT 0 NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "idempotency_key" "text" NOT NULL,
    "last_error" "text",
    "created_by" "uuid" NOT NULL,
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "email_sent_count" integer DEFAULT 0 NOT NULL,
    "confirmed_count" integer DEFAULT 0 NOT NULL,
    "open_count" integer DEFAULT 0 NOT NULL,
    "click_count" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "ticketing_campaigns_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'sms'::"text", 'both'::"text"]))),
    CONSTRAINT "ticketing_campaigns_check" CHECK ((("status" <> 'scheduled'::"text") OR ("scheduled_at" IS NOT NULL))),
    CONSTRAINT "ticketing_campaigns_click_count_check" CHECK (("click_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_confirmed_count_check" CHECK (("confirmed_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_delivered_count_check" CHECK (("delivered_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_email_sent_count_check" CHECK (("email_sent_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_failed_count_check" CHECK (("failed_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_message_check" CHECK ((("char_length"(TRIM(BOTH FROM "message")) >= 1) AND ("char_length"(TRIM(BOTH FROM "message")) <= 10000))),
    CONSTRAINT "ticketing_campaigns_name_check" CHECK ((("char_length"(TRIM(BOTH FROM "name")) >= 1) AND ("char_length"(TRIM(BOTH FROM "name")) <= 180))),
    CONSTRAINT "ticketing_campaigns_open_count_check" CHECK (("open_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_recipient_count_check" CHECK (("recipient_count" >= 0)),
    CONSTRAINT "ticketing_campaigns_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'scheduled'::"text", 'queued'::"text", 'sending'::"text", 'sent'::"text", 'cancelled'::"text", 'failed'::"text"]))),
    CONSTRAINT "ticketing_campaigns_subject_check" CHECK (("char_length"("subject") <= 240)),
    CONSTRAINT "ticketing_campaigns_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_campaigns" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_save_campaign"("p_campaign" "jsonb", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "public"."ticketing_campaigns"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid; saved public.ticketing_campaigns%rowtype; campaign_id uuid;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.campaigns'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  campaign_id:=nullif(p_campaign->>'id','')::uuid;
  if campaign_id is null then
    insert into public.ticketing_campaigns(organization_id,event_id,name,channel,audience_definition,subject,message,
      status,scheduled_at,idempotency_key,created_by,updated_by)
    values(org,nullif(p_campaign->>'eventId',''),trim(p_campaign->>'name'),p_campaign->>'channel',
      coalesce(p_campaign->'audienceDefinition','{}'),coalesce(p_campaign->>'subject',''),p_campaign->>'message',
      coalesce(p_campaign->>'status','draft'),nullif(p_campaign->>'scheduledAt','')::timestamptz,
      coalesce(nullif(p_campaign->>'idempotencyKey',''),gen_random_uuid()::text),auth.uid(),auth.uid()) returning * into saved;
  else
    update public.ticketing_campaigns set event_id=nullif(p_campaign->>'eventId',''),name=trim(p_campaign->>'name'),
      channel=p_campaign->>'channel',audience_definition=coalesce(p_campaign->'audienceDefinition','{}'),
      subject=coalesce(p_campaign->>'subject',''),message=p_campaign->>'message',
      status=coalesce(p_campaign->>'status',status),scheduled_at=nullif(p_campaign->>'scheduledAt','')::timestamptz,
      version=version+1,updated_by=auth.uid(),updated_at=now()
     where id=campaign_id and organization_id=org and version=coalesce((p_campaign->>'version')::integer,version)
       and status in ('draft','scheduled') returning * into saved;
    if saved.id is null then raise exception 'Campaign changed elsewhere or can no longer be edited'; end if;
  end if;
  return saved;
end $$;

ALTER FUNCTION "public"."ticketing_save_campaign"("p_campaign" "jsonb", "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_save_event_link"("p_event" "text", "p_link" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare e public.ticketing_events%rowtype; l public.ticketing_event_links%rowtype; v_id uuid;
        v_name text; v_code text; base text; n integer := 1;
begin
  select * into e from public.ticketing_events where event_id = p_event;
  if e.event_id is null or not (public.ticketing_has_capability(e.organization_id, 'ticketing.manage')
     or public.ticketing_has_capability(e.organization_id, 'ticketing.campaigns')) then
    raise exception 'Access denied';
  end if;
  if jsonb_typeof(p_link) is distinct from 'object' then raise exception 'Invalid link'; end if;
  v_name := trim(coalesce(p_link->>'name', ''));
  if char_length(v_name) not between 1 and 80 then raise exception 'Give the link a name (up to 80 characters)'; end if;
  if nullif(p_link->>'id', '') is not null then
    select * into l from public.ticketing_event_links where id::text = p_link->>'id' and event_id = p_event for update;
    if l.id is null then raise exception 'That link is not on this event'; end if;
    update public.ticketing_event_links
       set name = v_name,
           utm_source = left(trim(coalesce(p_link->>'utmSource', utm_source)), 100),
           utm_medium = left(trim(coalesce(p_link->>'utmMedium', utm_medium)), 100),
           utm_campaign = left(trim(coalesce(p_link->>'utmCampaign', utm_campaign)), 100),
           archived_at = case when (p_link->>'archived')::boolean is true then coalesce(archived_at, now())
                              when (p_link->>'archived')::boolean is false then null else archived_at end,
           updated_at = now()
     where id = l.id;
    v_id := l.id;
  else
    base := trim(both '-' from regexp_replace(lower(coalesce(nullif(trim(p_link->>'code'), ''), v_name)), '[^a-z0-9]+', '-', 'g'));
    base := left(base, 34);
    base := trim(both '-' from base);
    if char_length(base) < 3 then base := 'link-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6); end if;
    v_code := base;
    while exists (select 1 from public.ticketing_event_links where event_id = p_event and code = v_code) loop
      n := n + 1;
      v_code := base || '-' || n;
    end loop;
    insert into public.ticketing_event_links(organization_id, event_id, code, name, utm_source, utm_medium, utm_campaign, created_by)
    values (e.organization_id, p_event, v_code, v_name, left(trim(coalesce(p_link->>'utmSource', '')), 100),
            left(trim(coalesce(p_link->>'utmMedium', '')), 100), left(trim(coalesce(p_link->>'utmCampaign', '')), 100), auth.uid())
    returning id into v_id;
  end if;
  select * into l from public.ticketing_event_links where id = v_id;
  insert into public.ticketing_audit_events(organization_id, event_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (e.organization_id, p_event, auth.uid(), 'ticketing.tracking_link_saved', 'ticketing_event_links', l.id::text,
          jsonb_build_object('code', l.code, 'name', l.name, 'archived', l.archived_at is not null));
  return jsonb_build_object('id', l.id, 'code', l.code, 'name', l.name, 'archivedAt', l.archived_at);
end $$;

ALTER FUNCTION "public"."ticketing_save_event_link"("p_event" "text", "p_link" "jsonb") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_save_event_setup"("p_event" "text", "p_expected_version" integer, "p_config" "jsonb", "p_policy" "jsonb", "p_products" "jsonb", "p_codes" "jsonb" DEFAULT '[]'::"jsonb", "p_publish" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $_$
declare e public.ticketing_events%rowtype; item jsonb; ent jsonb; unit_item jsonb; pool public.ticketing_inventory_pools%rowtype;
        current_product_id uuid; pool_id uuid; retained uuid[]:='{}'::uuid[]; next_policy integer; required_key text;
        release_sequence integer:=0; entitlement_id uuid; retained_codes text[]:='{}'::text[];
        gone record; kept_labels text[];
        required_keys text[]:=array['cancellation','reschedule','refund','transfer','reentry','age',
                                    'accessibility','feeTaxDisplay','delivery'];
begin
  select * into e from public.ticketing_events where event_id=p_event for update;
  if e.event_id is null or not public.ticketing_has_capability(e.organization_id,'ticketing.manage') then
    raise exception 'Access denied';
  end if;
  if e.version<>p_expected_version then raise exception 'Event setup changed; refresh before saving'; end if;
  if jsonb_typeof(p_products)<>'array' or jsonb_array_length(p_products)=0 then
    raise exception 'Configure at least one ticket product';
  end if;
  if exists(select 1 from jsonb_array_elements(p_products) configured
    where nullif(configured->>'inventoryPoolId','') is not null
    group by configured->>'inventoryPoolId'
    having count(distinct coalesce((configured->>'quantity')::integer,0))>1) then
    raise exception 'Products sharing an inventory pool must use the same capacity';
  end if;
  foreach required_key in array required_keys loop
    if coalesce(trim(p_policy->>required_key),'')='' then
      raise exception 'Policy % is required',required_key;
    end if;
  end loop;
  if coalesce(trim(p_config->>'publicSlug'),'')='' then raise exception 'Public slug is required'; end if;

  select coalesce(max(version),0)+1 into next_policy from public.ticketing_event_policies where event_id=p_event;
  if p_publish then
    update public.ticketing_event_policies set state='retired' where event_id=p_event and state='published';
  else
    delete from public.ticketing_event_policies where event_id=p_event and state='draft';
    select coalesce(max(version),0)+1 into next_policy from public.ticketing_event_policies where event_id=p_event;
  end if;
  insert into public.ticketing_event_policies(event_id,organization_id,version,state,policy,created_by,published_at)
  values(p_event,e.organization_id,next_policy,case when p_publish then 'published' else 'draft' end,
         p_policy,auth.uid(),case when p_publish then now() else null end);

  if to_regclass('public.ticketing_inventory_releases') is not null then
    update public.ticketing_inventory_releases set sequence=sequence+100000 where event_id=p_event;
  end if;
  for item in select value from jsonb_array_elements(p_products) loop
    release_sequence:=release_sequence+1;
    if coalesce(trim(item->>'name'),'')='' then raise exception 'Every product needs a name'; end if;
    if coalesce((item->>'quantity')::integer,0)<0 then raise exception 'Product capacity cannot be negative'; end if;
    current_product_id:=case when coalesce(item->>'id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
                     then (item->>'id')::uuid else gen_random_uuid() end;
    if exists(select 1 from public.ticketing_products p where p.id=current_product_id and p.event_id<>p_event) then
      raise exception 'Invalid product identifier';
    end if;
    pool_id:=case when coalesce(item->>'inventoryPoolId','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
                  then (item->>'inventoryPoolId')::uuid else null end;
    if pool_id is not null then
      if exists(select 1 from public.ticketing_inventory_pools x where x.id=pool_id and x.event_id<>p_event) then
        raise exception 'Invalid inventory pool';
      end if;
      select * into pool from public.ticketing_inventory_pools where id=pool_id and event_id=p_event for update;
    end if;
    if pool.id is null then
      -- A new pool keeps the id it was given, so several new tickets can share it in one save
      -- (Limit event capacity).
      insert into public.ticketing_inventory_pools(id,event_id,organization_id,name,capacity)
      values(coalesce(pool_id,gen_random_uuid()),p_event,e.organization_id,
             coalesce(nullif(item->>'poolName',''),item->>'name'),(item->>'quantity')::integer)
      returning * into pool;
      pool_id:=pool.id;
    else
      if (item->>'quantity')::integer < pool.held+pool.sold+pool.reserved then
        raise exception 'Capacity cannot be lower than committed inventory for %',item->>'name';
      end if;
      update public.ticketing_inventory_pools set name=coalesce(nullif(item->>'poolName',''),name),
        capacity=(item->>'quantity')::integer,version=version+1,updated_at=now() where id=pool_id;
    end if;
    insert into public.ticketing_products(id,event_id,organization_id,inventory_pool_id,name,product_kind,zone,
      description,currency,price_minor,admission_count,purchase_limit,sale_start_at,sale_end_at,
      visibility,status,accessibility,metadata)
    values(current_product_id,p_event,e.organization_id,pool_id,item->>'name',coalesce(nullif(item->>'kind',''),'admission'),
      coalesce(item->>'zone',''),coalesce(item->>'description',''),'USD',
      case when coalesce(item->>'kind','admission')='rsvp' then 0 else round(coalesce((item->>'price')::numeric,0)*100) end,
      coalesce((item->>'admissionCount')::integer,1),coalesce((item->>'purchaseLimit')::integer,8),
      nullif(item->>'saleStartAt','')::timestamptz,nullif(item->>'saleEndAt','')::timestamptz,
      coalesce(nullif(item->>'visibility',''),'public'),
      case when p_publish then 'on_sale' else 'draft' end,coalesce((item->>'accessibility')::boolean,false),
      coalesce(item->'metadata','{}'::jsonb))
    on conflict (id) do update set inventory_pool_id=excluded.inventory_pool_id,name=excluded.name,
      product_kind=excluded.product_kind,zone=excluded.zone,description=excluded.description,
      price_minor=excluded.price_minor,admission_count=excluded.admission_count,purchase_limit=excluded.purchase_limit,
      sale_start_at=excluded.sale_start_at,sale_end_at=excluded.sale_end_at,
      visibility=excluded.visibility,status=excluded.status,accessibility=excluded.accessibility,metadata=excluded.metadata,
      version=public.ticketing_products.version+1,updated_at=now();
    delete from public.ticketing_product_entitlements where product_id=current_product_id;
    for ent in select value from jsonb_array_elements(coalesce(item->'entitlements','[]'::jsonb)) loop
      if coalesce(trim(ent->>'code'),'')='' or coalesce(trim(ent->>'name'),'')='' then
        raise exception 'Every entitlement needs a code and name';
      end if;
      insert into public.ticketing_entitlements(event_id,organization_id,code,name,entitlement_kind,metadata)
      values(p_event,e.organization_id,lower(trim(ent->>'code')),trim(ent->>'name'),
        coalesce(nullif(ent->>'kind',''),'other'),coalesce(ent->'metadata','{}'::jsonb))
      on conflict (event_id,code) do update set name=excluded.name,entitlement_kind=excluded.entitlement_kind,
        metadata=excluded.metadata returning id into entitlement_id;
      insert into public.ticketing_product_entitlements(product_id,entitlement_id,quantity)
      values(current_product_id,entitlement_id,coalesce((ent->>'quantity')::integer,1));
    end loop;
    if coalesce(item->>'kind','admission') in ('table','deposit') then
      kept_labels:=array(select trim(u->>'label') from jsonb_array_elements(coalesce(item->'reservedUnits','[]'::jsonb)) u);
      for gone in select id from public.ticketing_reserved_units
                   where product_id=current_product_id and status in ('available','blocked')
                     and not (label=any(kept_labels)) loop
        begin
          delete from public.ticketing_reserved_units where id=gone.id;
        exception when foreign_key_violation then
          update public.ticketing_reserved_units set status='blocked' where id=gone.id;
        end;
      end loop;
      for unit_item in select value from jsonb_array_elements(coalesce(item->'reservedUnits','[]'::jsonb)) loop
        if coalesce(trim(unit_item->>'label'),'')='' or coalesce((unit_item->>'partySize')::integer,0)<1 then
          raise exception 'Every reserved unit needs a label and party size';
        end if;
        insert into public.ticketing_reserved_units(event_id,inventory_pool_id,product_id,label,party_size,status,metadata)
        values(p_event,pool_id,current_product_id,trim(unit_item->>'label'),(unit_item->>'partySize')::integer,'available',
          coalesce(unit_item->'metadata','{}'::jsonb))
        on conflict (event_id,label) do update set inventory_pool_id=excluded.inventory_pool_id,
          product_id=excluded.product_id,party_size=excluded.party_size,
          status=case when public.ticketing_reserved_units.status in ('held','sold')
            then public.ticketing_reserved_units.status else 'available' end,
          metadata=excluded.metadata;
      end loop;
    else
      for gone in select id from public.ticketing_reserved_units
                   where product_id=current_product_id and status in ('available','blocked') loop
        begin
          delete from public.ticketing_reserved_units where id=gone.id;
        exception when foreign_key_violation then
          update public.ticketing_reserved_units set status='blocked' where id=gone.id;
        end;
      end loop;
    end if;
    insert into public.ticketing_inventory_releases(event_id,organization_id,product_id,inventory_pool_id,name,
      sequence,starts_at,ends_at,allocation_limit)
    values(p_event,e.organization_id,current_product_id,pool_id,
      coalesce(nullif(item->>'releaseName',''),item->>'name'),
      coalesce((item->>'releaseSequence')::integer,release_sequence),
      nullif(item->>'saleStartAt','')::timestamptz,nullif(item->>'saleEndAt','')::timestamptz,
      nullif(item->>'releaseLimit','')::integer)
    on conflict (product_id) do update set inventory_pool_id=excluded.inventory_pool_id,name=excluded.name,
      sequence=excluded.sequence,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
      allocation_limit=excluded.allocation_limit,updated_at=now();
    retained:=array_append(retained,current_product_id);
    pool:=null;
  end loop;
  -- Removed tickets: gone for good when nothing points at them; retired (hidden, kept for the
  -- orders, holds and passes that reference them) otherwise. Their own unused inventory goes too.
  for gone in select id,inventory_pool_id from public.ticketing_products
               where event_id=p_event and not (id=any(retained)) and status<>'retired' loop
    begin
      delete from public.ticketing_reserved_units where product_id=gone.id and status in ('available','blocked');
      delete from public.ticketing_products where id=gone.id;
      begin
        delete from public.ticketing_inventory_pools pl
         where pl.id=gone.inventory_pool_id and pl.held=0 and pl.sold=0 and pl.reserved=0
           and not exists(select 1 from public.ticketing_products p where p.inventory_pool_id=pl.id);
      exception when foreign_key_violation then null;
      end;
    exception when foreign_key_violation then
      update public.ticketing_products set status='retired',visibility='hidden',version=version+1,updated_at=now()
       where id=gone.id;
    end;
  end loop;
  delete from public.ticketing_inventory_releases where event_id=p_event and not (product_id=any(retained));
  -- Inventory no ticket uses any more (left behind by a removed or re-pooled ticket) and that holds
  -- nothing is removed too.
  for gone in select pl.id from public.ticketing_inventory_pools pl
               where pl.event_id=p_event and pl.held=0 and pl.sold=0 and pl.reserved=0
                 and not exists(select 1 from public.ticketing_products p where p.inventory_pool_id=pl.id) loop
    begin
      delete from public.ticketing_inventory_pools where id=gone.id;
    exception when foreign_key_violation then null;
    end;
  end loop;
  if jsonb_typeof(p_codes)<>'array' then raise exception 'Codes must be an array'; end if;
  for item in select value from jsonb_array_elements(p_codes) loop
    if upper(trim(coalesce(item->>'code',''))) !~ '^[A-Z0-9][A-Z0-9_-]{2,39}$' then
      raise exception 'Codes must be 3-40 letters, numbers, underscores, or dashes';
    end if;
    if coalesce(item->>'codeKind','discount')='discount'
       and coalesce(item->>'discountType','percent')='percent'
       and coalesce((item->>'value')::numeric,0)>100 then
      raise exception 'Percent discounts cannot exceed 100';
    end if;
    retained_codes:=array_append(retained_codes,upper(trim(item->>'code')));
    insert into public.ticketing_promo_codes(event_id,organization_id,code,code_kind,discount_kind,
      discount_value,maximum_redemptions,valid_from,valid_until,active)
    values(p_event,e.organization_id,upper(trim(item->>'code')),coalesce(item->>'codeKind','discount'),
      case when coalesce(item->>'codeKind','discount')='discount' then coalesce(item->>'discountType','percent') else null end,
      case when coalesce(item->>'codeKind','discount')<>'discount' then null
           when coalesce(item->>'discountType','percent')='fixed' then round(coalesce((item->>'value')::numeric,0)*100)
           else round(coalesce((item->>'value')::numeric,0)) end,
      nullif(item->>'maxUsage','')::integer,nullif(item->>'validFrom','')::timestamptz,
      nullif(item->>'validUntil','')::timestamptz,coalesce((item->>'active')::boolean,true))
    on conflict (event_id,code) do update set code_kind=excluded.code_kind,discount_kind=excluded.discount_kind,
      discount_value=excluded.discount_value,maximum_redemptions=excluded.maximum_redemptions,
      valid_from=excluded.valid_from,valid_until=excluded.valid_until,active=excluded.active,archived_at=null;
  end loop;
  -- Removed codes: deleted when no order used them; archived (off, and no longer listed) otherwise.
  for gone in select id from public.ticketing_promo_codes
               where event_id=p_event and not (upper(code)=any(retained_codes)) and archived_at is null loop
    begin
      delete from public.ticketing_promo_codes where id=gone.id;
    exception when foreign_key_violation then
      update public.ticketing_promo_codes set active=false,archived_at=now() where id=gone.id;
    end;
  end loop;
  if p_publish and exists(select 1 from public.ticketing_products p where p.event_id=p_event
      and p.status='on_sale' and p.visibility='code')
     and not exists(select 1 from public.ticketing_promo_codes c where c.event_id=p_event
      and c.code_kind='access' and c.active) then
    raise exception 'Code-only products require at least one active access code';
  end if;
  -- EventLink: an event's link name is unique across every organization.
  if exists(select 1 from public.ticketing_events x where x.public_slug=lower(trim(p_config->>'publicSlug'))
             and x.event_id<>p_event) then
    raise exception 'That link name is already taken. Try another one.' using errcode='23505';
  end if;
  update public.ticketing_events set public_slug=lower(trim(p_config->>'publicSlug')),
    artwork_url=nullif(p_config->>'artworkUrl',''),public_description=coalesce(p_config->>'description',''),
    sales_start_at=nullif(p_config->>'salesStartAt','')::timestamptz,
    sales_end_at=nullif(p_config->>'salesEndAt','')::timestamptz,
    listed=coalesce((p_config->>'listed')::boolean,listed),
    settings=case when jsonb_typeof(p_config->'settings')='object' then jsonb_strip_nulls(jsonb_build_object(
      'capacityLimit',case when coalesce(p_config#>>'{settings,capacityLimit}','') ~ '^[0-9]{1,7}$'
                           then (p_config#>>'{settings,capacityLimit}')::integer end,
      'passwordCode',nullif(upper(left(trim(coalesce(p_config#>>'{settings,passwordCode}','')),40)),''))) else settings end,
    policies_configured=p_publish,current_policy_version=case when p_publish then next_policy else current_policy_version end,
    publication_status=case when p_publish then 'published' else 'draft' end,
    change_review_required=false,version=version+1,updated_at=now()
   where event_id=p_event returning * into e;
  if p_publish then
    update public.ticketing_alerts set resolved_at=now(),resolved_by=auth.uid()
     where event_id=p_event and kind='canonical_event_changed' and resolved_at is null;
  end if;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,
    metadata) values(e.organization_id,p_event,auth.uid(),case when p_publish then 'ticketing.event_published' else 'ticketing.event_draft_saved' end,
      'ticketing_events',p_event,jsonb_build_object('policyVersion',next_policy,'productCount',jsonb_array_length(p_products)));
  return jsonb_build_object('eventId',p_event,'version',e.version,'policyVersion',next_policy,
                            'publicationStatus',e.publication_status);
end $_$;

ALTER FUNCTION "public"."ticketing_save_event_setup"("p_event" "text", "p_expected_version" integer, "p_config" "jsonb", "p_policy" "jsonb", "p_products" "jsonb", "p_codes" "jsonb", "p_publish" boolean) OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_fan_profiles" (
    "fan_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "lifecycle_stage" "text" DEFAULT 'ticket_buyer'::"text" NOT NULL,
    "tags" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "internal_notes" "text" DEFAULT ''::"text" NOT NULL,
    "preferences" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_fan_profiles_internal_notes_check" CHECK (("char_length"("internal_notes") <= 10000)),
    CONSTRAINT "ticketing_fan_profiles_lifecycle_stage_check" CHECK (("lifecycle_stage" = ANY (ARRAY['lead'::"text", 'ticket_buyer'::"text", 'repeat_fan'::"text", 'vip'::"text"]))),
    CONSTRAINT "ticketing_fan_profiles_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_fan_profiles" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_save_fan_profile"("p_fan" "uuid", "p_version" integer, "p_stage" "text", "p_tags" "text"[], "p_notes" "text", "p_preferences" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "public"."ticketing_fan_profiles"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare f public.ticketing_fans%rowtype; saved public.ticketing_fan_profiles%rowtype;
begin
  select * into f from public.ticketing_fans where id=p_fan;
  if f.id is null or not public.ticketing_has_capability(f.organization_id,'ticketing.crm') then raise exception 'Access denied'; end if;
  if p_stage not in ('lead','ticket_buyer','repeat_fan','vip') then raise exception 'Invalid lifecycle stage'; end if;
  insert into public.ticketing_fan_profiles(fan_id,organization_id,lifecycle_stage,tags,internal_notes,preferences,version,updated_by)
  values(f.id,f.organization_id,p_stage,coalesce(p_tags,'{}'),trim(coalesce(p_notes,'')),coalesce(p_preferences,'{}'),1,auth.uid())
  on conflict (fan_id) do update set lifecycle_stage=excluded.lifecycle_stage,tags=excluded.tags,
    internal_notes=excluded.internal_notes,preferences=excluded.preferences,version=ticketing_fan_profiles.version+1,
    updated_by=auth.uid(),updated_at=now() where ticketing_fan_profiles.version=p_version
  returning * into saved;
  if saved.fan_id is null then raise exception 'Fan profile changed elsewhere'; end if;
  insert into public.ticketing_audit_events(organization_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(f.organization_id,auth.uid(),'ticketing.crm_profile_updated','ticketing_fans',f.id::text,
    jsonb_build_object('lifecycleStage',p_stage,'tags',coalesce(p_tags,'{}')));
  return saved;
end $$;

ALTER FUNCTION "public"."ticketing_save_fan_profile"("p_fan" "uuid", "p_version" integer, "p_stage" "text", "p_tags" "text"[], "p_notes" "text", "p_preferences" "jsonb") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_schedule_campaign"("p_campaign" "uuid", "p_scheduled_at" timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare c public.ticketing_campaigns%rowtype; recipients integer:=0;
begin
  select * into c from public.ticketing_campaigns where id=p_campaign for update;
  if c.id is null or not public.ticketing_has_capability(c.organization_id,'ticketing.campaigns') then raise exception 'Access denied'; end if;
  if c.status not in ('draft','scheduled') then raise exception 'Campaign can no longer be scheduled'; end if;
  delete from public.ticketing_campaign_recipients where campaign_id=c.id;
  insert into public.ticketing_campaign_recipients(campaign_id,organization_id,fan_id,channel,identifier_id,consent_id)
  select c.id,c.organization_id,r.fan_id,r.channel,r.identifier_id,r.consent_id
    from public.ticketing_reachable(c.organization_id,c.audience_definition,c.channel,true) r;
  get diagnostics recipients=row_count;
  if recipients=0 then raise exception 'Audience has no consented recipients'; end if;
  update public.ticketing_campaigns set status=case when p_scheduled_at<=now() then 'queued' else 'scheduled' end,
    scheduled_at=p_scheduled_at,recipient_count=recipients,version=version+1,updated_by=auth.uid(),updated_at=now()
   where id=c.id;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(c.organization_id,c.event_id,auth.uid(),'ticketing.campaign_scheduled','ticketing_campaigns',c.id::text,
    jsonb_build_object('scheduledAt',p_scheduled_at,'recipients',recipients,'audience',c.audience_definition));
  return jsonb_build_object('campaignId',c.id,'status',case when p_scheduled_at<=now() then 'queued' else 'scheduled' end,
    'recipientCount',recipients);
end $$;

ALTER FUNCTION "public"."ticketing_schedule_campaign"("p_campaign" "uuid", "p_scheduled_at" timestamp with time zone) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_schedule_outbox_dispatch"() RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare job record; has_url boolean;
begin
  if to_regclass('cron.job') is null or to_regprocedure('cron.schedule(text,text,text)') is null then
    return 'pg_cron is not installed';
  end if;
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return 'pg_net is not installed';
  end if;
  if not public.ticketing_vault_available() then return 'Vault is not installed'; end if;
  execute 'select exists(select 1 from vault.decrypted_secrets where name=$1 and coalesce(decrypted_secret,'''')<>'''')'
    into has_url using 'ticketing_outbox_url';
  if not has_url then return 'Vault secret ticketing_outbox_url is missing'; end if;
  execute 'select vault.create_secret($1,$2,$3) where not exists(select 1 from vault.secrets where name=$2)'
    using replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'ticketing_outbox_token',
          'EventLink delivery dispatcher token';
  for job in execute 'select jobid from cron.job where jobname=$1' using 'ticketing-outbox-dispatch' loop
    execute 'select cron.unschedule($1)' using job.jobid;
  end loop;
  execute 'select cron.schedule($1,$2,$3)' using 'ticketing-outbox-dispatch','* * * * *',
    $cmd$select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'ticketing_outbox_url' limit 1),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-ticketing-dispatch-token',
        (select decrypted_secret from vault.decrypted_secrets where name = 'ticketing_outbox_token' limit 1)),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000);$cmd$;
  return 'scheduled';
end $_$;

ALTER FUNCTION "public"."ticketing_schedule_outbox_dispatch"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_schedule_timed_automations"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare r record; n integer; total integer:=0;
begin
  for r in
    select rule.id rule_id,rule.organization_id,e.event_id,rule.trigger_kind,t.starts_at,
           case when rule.trigger_kind='before_doors'
                then t.starts_at+make_interval(secs=>least(rule.delay_seconds,0))
                else t.ends_at+make_interval(secs=>greatest(rule.delay_seconds,0)) end as due
      from public.ticketing_automation_rules rule
      join public.ticketing_events e on e.organization_id=rule.organization_id
       and (rule.event_id is null or rule.event_id=e.event_id)
      join public.events ew on ew.id=e.event_id
      cross join lateral public.ticketing_event_times(e.event_id) t
     where rule.enabled and rule.trigger_kind in ('before_doors','after_event')
       and e.publication_status in ('published','paused','ended')
       and left(coalesce(ew.data->>'date',''),10)>=to_char(current_date-3,'YYYY-MM-DD')
  loop
    if r.due between now()-interval '1 hour' and now()+interval '1 day' then
      insert into public.ticketing_automation_runs(rule_id,organization_id,event_id,trigger_ref,context,due_at)
      values(r.rule_id,r.organization_id,r.event_id,
        r.trigger_kind||':'||r.event_id||':'||extract(epoch from r.starts_at)::bigint::text,
        jsonb_build_object('audience',jsonb_build_object('kind','event_ticket_holders','event_id',r.event_id),
          'startsAt',r.starts_at),r.due)
      on conflict (rule_id,trigger_ref) do nothing;
      get diagnostics n=row_count; total:=total+n;
    end if;
  end loop;
  for r in
    select rule.id rule_id,rule.organization_id,e.event_id
      from public.ticketing_automation_rules rule
      join public.ticketing_events e on e.organization_id=rule.organization_id
       and (rule.event_id is null or rule.event_id=e.event_id)
     where rule.enabled and rule.trigger_kind='inventory_threshold' and e.publication_status='published'
       and exists(select 1 from public.ticketing_inventory_pools p where p.event_id=e.event_id and p.capacity>0)
       and (select sum(p.capacity-p.held-p.sold-p.reserved)::numeric/nullif(sum(p.capacity),0)*100
              from public.ticketing_inventory_pools p where p.event_id=e.event_id)
           <= coalesce((rule.conditions->>'thresholdPercent')::numeric,10)
       and (select sum(p.sold) from public.ticketing_inventory_pools p where p.event_id=e.event_id)>0
  loop
    insert into public.ticketing_automation_runs(rule_id,organization_id,event_id,trigger_ref,context,due_at)
    values(r.rule_id,r.organization_id,r.event_id,'low:'||r.event_id,
      jsonb_build_object('audience',jsonb_build_object('kind','all_subscribers')),now())
    on conflict (rule_id,trigger_ref) do nothing;
    get diagnostics n=row_count; total:=total+n;
  end loop;
  return total;
end $$;

ALTER FUNCTION "public"."ticketing_schedule_timed_automations"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_seed_event"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.id not like 'general-%' then
    insert into public.ticketing_events(event_id,organization_id)
    values(new.id,new.organization_id)
    on conflict (event_id) do nothing;
  end if;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_seed_event"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_seed_organization"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  insert into public.ticketing_settings(organization_id) values(new.id)
  on conflict (organization_id) do nothing;
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_seed_organization"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_seed_system_messages"("p_org" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare inserted integer;
begin
  insert into public.ticketing_automation_rules(organization_id,name,trigger_kind,delay_seconds,channel,subject,
    template,enabled,system_key)
  values
    (p_org,'Refund receipt','refund_updated',0,'email','Your refund for {{event_name}}',
     'Hi {{first_name}}, we refunded {{refund_amount}} for {{event_name}}. It can take 5 to 10 business days to show on your statement.',
     true,'refund_receipt'),
    (p_org,'Event cancelled','event_cancelled',0,'both','{{event_name}} has been cancelled',
     'Hi {{first_name}}, we are sorry: {{event_name}} on {{event_date}} has been cancelled. We will follow up about your refund.',
     true,'event_cancelled'),
    (p_org,'Event rescheduled','event_rescheduled',0,'both','New date for {{event_name}}',
     'Hi {{first_name}}, {{event_name}} has moved to {{event_date}}, doors {{event_time}}. Your tickets stay valid: {{ticket_link}}',
     true,'event_rescheduled'),
    (p_org,'Event details changed','event_changed',0,'email','Update for {{event_name}}',
     'Hi {{first_name}}, details for {{event_name}} have changed. It is now at {{venue}}, {{city}}. Your tickets stay valid: {{ticket_link}}',
     true,'event_changed')
  on conflict (organization_id,system_key) where system_key is not null do nothing;
  get diagnostics inserted=row_count;
  return inserted;
end $$;

ALTER FUNCTION "public"."ticketing_seed_system_messages"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_service_fee"("p_org" "uuid", "p_net_minor" bigint, "p_paid_quantity" integer) RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select case when p_net_minor<=0 or p_paid_quantity<=0 then 0::bigint else
    least(coalesce(ps.service_fee_cap_minor*p_paid_quantity,9223372036854775807),
      round(p_net_minor*coalesce(ts.service_fee_bps_override,ps.service_fee_bps)/10000.0)::bigint
        +ps.service_fee_fixed_minor*p_paid_quantity)
  end
  from public.ticketing_platform_settings ps
  left join public.ticketing_settings ts on ts.organization_id=p_org
  where ps.id
$$;

ALTER FUNCTION "public"."ticketing_service_fee"("p_org" "uuid", "p_net_minor" bigint, "p_paid_quantity" integer) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_set_org_fee_override"("p_org" "uuid", "p_bps" integer) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  update public.ticketing_settings set service_fee_bps_override=p_bps,updated_at=now() where organization_id=p_org;
  if not found then raise exception 'Organization not found'; end if;
end $$;

ALTER FUNCTION "public"."ticketing_set_org_fee_override"("p_org" "uuid", "p_bps" integer) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_set_public_contact"("p_email" "text", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare
  org uuid := public.ticketing_home_org(p_org);
  clean text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if org is null or public.ticketing_access_level(org) not in ('owner', 'manager') then
    raise exception 'Access denied';
  end if;
  if clean is not null and (length(clean) > 254 or clean !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Enter a valid email address';
  end if;
  update public.ticketing_settings set public_contact_email = clean, updated_by = auth.uid(), updated_at = now()
   where organization_id = org;
  if not found then raise exception 'Ticketing is not set up for this team'; end if;
  return jsonb_build_object('email', clean);
end $_$;

ALTER FUNCTION "public"."ticketing_set_public_contact"("p_email" "text", "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_set_scanner_assignment"("p_event" "text", "p_user" "uuid", "p_active" boolean, "p_valid_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_valid_until" timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare e public.ticketing_events%rowtype; level text;
begin
  select * into e from public.ticketing_events where event_id=p_event;
  if e.event_id is null or public.ticketing_access_level(e.organization_id) not in ('owner','manager') then
    raise exception 'Only managers can give door access';
  end if;
  if p_valid_until is not null and p_valid_from is not null and p_valid_until<=p_valid_from then
    raise exception 'Assignment end must be after its start';
  end if;
  if not exists(select 1 from public.organization_memberships m where m.organization_id=e.organization_id
    and m.user_id=p_user and m.active and m.status='active') then
    raise exception 'Scanner user must be an active organization member';
  end if;
  level:=public.ticketing_member_access_level(e.organization_id,p_user);
  if p_active and level in ('owner','manager','full','door') then
    raise exception 'They already scan every event. Choose "Door · chosen events" for them first.';
  end if;
  if p_active then
    insert into public.ticketing_event_assignments(event_id,user_id,organization_id,assignment_role,
      valid_from,valid_until,assigned_by)
    values(p_event,p_user,e.organization_id,'scanner',p_valid_from,p_valid_until,auth.uid())
    on conflict (event_id,user_id,assignment_role) do update set valid_from=excluded.valid_from,
      valid_until=excluded.valid_until,assigned_by=excluded.assigned_by,created_at=now();
  else
    delete from public.ticketing_event_assignments where event_id=p_event and user_id=p_user
      and assignment_role='scanner';
  end if;
  insert into public.ticketing_audit_events(organization_id,event_id,actor_user_id,action,
    subject_table,subject_ref,metadata)
  values(e.organization_id,p_event,auth.uid(),case when p_active then 'ticketing.scanner_assigned' else 'ticketing.scanner_unassigned' end,
    'ticketing_event_assignments',p_user::text,jsonb_build_object('validFrom',p_valid_from,'validUntil',p_valid_until));
  return jsonb_build_object('eventId',p_event,'userId',p_user,'active',p_active,
    'validFrom',p_valid_from,'validUntil',p_valid_until);
end $$;

ALTER FUNCTION "public"."ticketing_set_scanner_assignment"("p_event" "text", "p_user" "uuid", "p_active" boolean, "p_valid_from" timestamp with time zone, "p_valid_until" timestamp with time zone) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_set_staff_access"("p_user" "uuid", "p_level" "text", "p_org" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare org uuid:=public.ticketing_home_org(p_org); member_role text;
begin
  if p_level not in ('full','door','events','none') then
    raise exception 'Choose full access, door at every event, door at chosen events or no access';
  end if;
  if org is null or public.ticketing_access_level(org) not in ('owner','manager') then
    raise exception 'Access denied';
  end if;
  select m.role::text into member_role from public.organization_memberships m
   where m.organization_id=org and m.user_id=p_user and m.active
   order by (m.role in ('owner_admin','manager_producer')) desc limit 1;
  if member_role is null then raise exception 'That person is not an active member of this team'; end if;
  if member_role in ('owner_admin','manager_producer') then
    raise exception 'Managers always have full access. Change their role in Team & access.';
  end if;
  if p_level in ('events','none') then
    delete from public.ticketing_staff_access where organization_id=org and user_id=p_user;
    -- Grants made before access levels existed go too, so nothing org-wide is left behind.
    delete from public.ticketing_staff_capabilities where organization_id=org and user_id=p_user;
    if p_level='none' then
      delete from public.ticketing_event_assignments where organization_id=org and user_id=p_user;
    end if;
  else
    insert into public.ticketing_staff_access(organization_id,user_id,access_level,granted_by)
    values(org,p_user,p_level,auth.uid())
    on conflict (organization_id,user_id) do update set access_level=excluded.access_level,
      granted_by=excluded.granted_by,updated_at=now();
  end if;
  insert into public.ticketing_audit_events(organization_id,actor_user_id,action,subject_table,subject_ref,metadata)
  values(org,auth.uid(),'ticketing.staff_access_changed','ticketing_staff_access',p_user::text,
    jsonb_build_object('level',p_level));
  return jsonb_build_object('userId',p_user,'level',p_level);
end $$;

ALTER FUNCTION "public"."ticketing_set_staff_access"("p_user" "uuid", "p_level" "text", "p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_settings_seed_messages"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  perform public.ticketing_seed_system_messages(new.organization_id);
  return new;
end $$;

ALTER FUNCTION "public"."ticketing_settings_seed_messages"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_store_integration"("p_org" "uuid", "p_channel" "text", "p_provider" "text", "p_config" "jsonb", "p_secret" "text", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
declare existing public.ticketing_integrations%rowtype; secret_ref uuid;
begin
  if p_channel not in ('email','sms') or p_provider not in ('resend','sendgrid','twilio')
     or (p_channel='email' and p_provider='twilio') or (p_channel='sms' and p_provider<>'twilio') then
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
end $_$;

ALTER FUNCTION "public"."ticketing_store_integration"("p_org" "uuid", "p_channel" "text", "p_provider" "text", "p_config" "jsonb", "p_secret" "text", "p_actor" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_sync_provider_state"("p_org" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare mode text; ready boolean;
begin
  select stripe_mode into mode from public.ticketing_platform_settings where id;
  select coalesce(charges_enabled,false) into ready from public.ticketing_payout_accounts where organization_id=p_org;
  ready:=coalesce(ready,false) and coalesce(mode,'off')<>'off';
  update public.ticketing_settings set payment_provider=case when ready then mode else 'none' end,updated_at=now()
   where organization_id=p_org and payment_provider is distinct from case when ready then mode else 'none' end;
  update public.ticketing_events set provider_ready=ready,updated_at=now()
   where organization_id=p_org and provider_ready is distinct from ready;
end $$;

ALTER FUNCTION "public"."ticketing_sync_provider_state"("p_org" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_ticket_checked_in"("p_ticket" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists(select 1 from public.ticketing_scan_events s
    where s.ticket_id=p_ticket and s.action='check_in' and s.result='accepted'
      and not exists(select 1 from public.ticketing_scan_events r where r.ticket_id=p_ticket
        and r.action='reversal' and r.result='reversed' and r.metadata->>'reversedScanId'=s.id::text))
$$;

ALTER FUNCTION "public"."ticketing_ticket_checked_in"("p_ticket" "uuid") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_track_links"("p_recipient" "uuid", "p_urls" "text"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare r public.ticketing_campaign_recipients%rowtype; u text; result_links jsonb := '[]'::jsonb; k text;
begin
  select * into r from public.ticketing_campaign_recipients where id = p_recipient;
  if r.id is null then raise exception 'Unknown recipient'; end if;
  foreach u in array coalesce(p_urls, '{}'::text[]) loop
    continue when u is null or char_length(u) > 2000 or u !~ '^https?://';
    select l.key into k from public.ticketing_tracked_links l where l.recipient_id = r.id and l.url = u;
    if k is null then
      loop
        k := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
        exit when not exists (select 1 from public.ticketing_tracked_links where key = k);
      end loop;
      insert into public.ticketing_tracked_links(key, organization_id, campaign_id, recipient_id, url)
      values (k, r.organization_id, r.campaign_id, r.id, u);
    end if;
    result_links := result_links || jsonb_build_array(jsonb_build_object('url', u, 'key', k));
    k := null;
  end loop;
  return result_links;
end $$;

ALTER FUNCTION "public"."ticketing_track_links"("p_recipient" "uuid", "p_urls" "text"[]) OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_platform_settings" (
    "id" boolean DEFAULT true NOT NULL,
    "service_fee_bps" integer DEFAULT 0 NOT NULL,
    "service_fee_fixed_minor" bigint DEFAULT 0 NOT NULL,
    "service_fee_cap_minor" bigint,
    "currency" character(3) DEFAULT 'USD'::"bpchar" NOT NULL,
    "stripe_mode" "text" DEFAULT 'off'::"text" NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "updated_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_platform_settings_currency_check" CHECK (("currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_platform_settings_id_check" CHECK ("id"),
    CONSTRAINT "ticketing_platform_settings_service_fee_bps_check" CHECK ((("service_fee_bps" >= 0) AND ("service_fee_bps" <= 3000))),
    CONSTRAINT "ticketing_platform_settings_service_fee_cap_minor_check" CHECK ((("service_fee_cap_minor" IS NULL) OR ("service_fee_cap_minor" >= 0))),
    CONSTRAINT "ticketing_platform_settings_service_fee_fixed_minor_check" CHECK ((("service_fee_fixed_minor" >= 0) AND ("service_fee_fixed_minor" <= 10000))),
    CONSTRAINT "ticketing_platform_settings_stripe_mode_check" CHECK (("stripe_mode" = ANY (ARRAY['off'::"text", 'test'::"text", 'live'::"text"]))),
    CONSTRAINT "ticketing_platform_settings_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_platform_settings" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_update_platform_fees"("p_bps" integer, "p_fixed_minor" bigint, "p_cap_minor" bigint, "p_stripe_mode" "text", "p_version" integer) RETURNS "public"."ticketing_platform_settings"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare saved public.ticketing_platform_settings%rowtype; org record;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  update public.ticketing_platform_settings set service_fee_bps=p_bps,service_fee_fixed_minor=p_fixed_minor,
    service_fee_cap_minor=p_cap_minor,stripe_mode=p_stripe_mode,version=version+1,updated_by=auth.uid(),
    updated_at=now()
   where id and version=p_version returning * into saved;
  if saved.id is null then raise exception 'Fee settings changed elsewhere; refresh and try again'; end if;
  for org in select organization_id from public.ticketing_settings loop
    perform public.ticketing_sync_provider_state(org.organization_id);
  end loop;
  return saved;
end $$;

ALTER FUNCTION "public"."ticketing_update_platform_fees"("p_bps" integer, "p_fixed_minor" bigint, "p_cap_minor" bigint, "p_stripe_mode" "text", "p_version" integer) OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_payout_accounts" (
    "organization_id" "uuid" NOT NULL,
    "provider" "text" DEFAULT 'stripe'::"text" NOT NULL,
    "stripe_account" "text" NOT NULL,
    "charges_enabled" boolean DEFAULT false NOT NULL,
    "payouts_enabled" boolean DEFAULT false NOT NULL,
    "details_submitted" boolean DEFAULT false NOT NULL,
    "requirements_due" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "disabled_reason" "text",
    "default_currency" character(3) DEFAULT 'USD'::"bpchar" NOT NULL,
    "bank_name" "text",
    "bank_last4" "text",
    "instant_eligible" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_payout_accounts_bank_last4_check" CHECK ((("bank_last4" IS NULL) OR ("bank_last4" ~ '^[0-9]{2,4}$'::"text"))),
    CONSTRAINT "ticketing_payout_accounts_default_currency_check" CHECK (("default_currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_payout_accounts_provider_check" CHECK (("provider" = 'stripe'::"text")),
    CONSTRAINT "ticketing_payout_accounts_stripe_account_check" CHECK (("stripe_account" ~ '^acct_[A-Za-z0-9]+$'::"text"))
);

ALTER TABLE "public"."ticketing_payout_accounts" OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_upsert_payout_account"("p_org" "uuid", "p_account" "text", "p_fields" "jsonb") RETURNS "public"."ticketing_payout_accounts"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare saved public.ticketing_payout_accounts%rowtype;
begin
  insert into public.ticketing_payout_accounts(organization_id,stripe_account,charges_enabled,payouts_enabled,
    details_submitted,requirements_due,disabled_reason,default_currency,bank_name,bank_last4,instant_eligible)
  values(p_org,p_account,coalesce((p_fields->>'chargesEnabled')::boolean,false),
    coalesce((p_fields->>'payoutsEnabled')::boolean,false),coalesce((p_fields->>'detailsSubmitted')::boolean,false),
    coalesce(p_fields->'requirementsDue','[]'::jsonb),nullif(p_fields->>'disabledReason',''),
    upper(coalesce(nullif(p_fields->>'defaultCurrency',''),'USD')),nullif(p_fields->>'bankName',''),
    nullif(p_fields->>'bankLast4',''),coalesce((p_fields->>'instantEligible')::boolean,false))
  on conflict (organization_id) do update set
    stripe_account=excluded.stripe_account,
    charges_enabled=case when p_fields ? 'chargesEnabled' then excluded.charges_enabled else ticketing_payout_accounts.charges_enabled end,
    payouts_enabled=case when p_fields ? 'payoutsEnabled' then excluded.payouts_enabled else ticketing_payout_accounts.payouts_enabled end,
    details_submitted=case when p_fields ? 'detailsSubmitted' then excluded.details_submitted else ticketing_payout_accounts.details_submitted end,
    requirements_due=case when p_fields ? 'requirementsDue' then excluded.requirements_due else ticketing_payout_accounts.requirements_due end,
    disabled_reason=case when p_fields ? 'disabledReason' then excluded.disabled_reason else ticketing_payout_accounts.disabled_reason end,
    default_currency=case when p_fields ? 'defaultCurrency' then excluded.default_currency else ticketing_payout_accounts.default_currency end,
    bank_name=case when p_fields ? 'bankName' then excluded.bank_name else ticketing_payout_accounts.bank_name end,
    bank_last4=case when p_fields ? 'bankLast4' then excluded.bank_last4 else ticketing_payout_accounts.bank_last4 end,
    instant_eligible=case when p_fields ? 'instantEligible' then excluded.instant_eligible else ticketing_payout_accounts.instant_eligible end,
    updated_at=now()
  returning * into saved;
  perform public.ticketing_sync_provider_state(p_org);
  return saved;
end $$;

ALTER FUNCTION "public"."ticketing_upsert_payout_account"("p_org" "uuid", "p_account" "text", "p_fields" "jsonb") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_vault_available"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select to_regclass('vault.decrypted_secrets') is not null
     and to_regclass('vault.secrets') is not null
     and exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='vault' and p.proname='create_secret')
     and exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='vault' and p.proname='update_secret')
$$;

ALTER FUNCTION "public"."ticketing_vault_available"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."ticketing_visit_cap_reached"("p_event" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select count(*) >= 20000 from public.ticketing_event_page_visits v
   where v.event_id = p_event and v.visit_day = (now() at time zone 'utc')::date
$$;

ALTER FUNCTION "public"."ticketing_visit_cap_reached"("p_event" "text") OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_alerts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text",
    "severity" "text" DEFAULT 'warning'::"text" NOT NULL,
    "kind" "text" NOT NULL,
    "message" "text" NOT NULL,
    "resolved_at" timestamp with time zone,
    "resolved_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_alerts_severity_check" CHECK (("severity" = ANY (ARRAY['info'::"text", 'warning'::"text", 'critical'::"text"])))
);

ALTER TABLE "public"."ticketing_alerts" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_audit_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text",
    "actor_user_id" "uuid",
    "action" "text" NOT NULL,
    "subject_table" "text" NOT NULL,
    "subject_ref" "text" NOT NULL,
    "request_ref" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE "public"."ticketing_audit_events" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_automation_runs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "rule_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text",
    "trigger_ref" "text" NOT NULL,
    "context" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "due_at" timestamp with time zone NOT NULL,
    "completed_at" timestamp with time zone,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_automation_runs_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'processing'::"text", 'completed'::"text", 'failed'::"text", 'cancelled'::"text"])))
);

ALTER TABLE "public"."ticketing_automation_runs" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_campaign_recipients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "campaign_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "fan_id" "uuid" NOT NULL,
    "channel" "text" NOT NULL,
    "identifier_id" "uuid" NOT NULL,
    "consent_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "provider_message_ref" "text",
    "delivered_at" timestamp with time zone,
    "opened_at" timestamp with time zone,
    "clicked_at" timestamp with time zone,
    "click_count" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "ticketing_campaign_recipients_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'sms'::"text"]))),
    CONSTRAINT "ticketing_campaign_recipients_click_count_check" CHECK (("click_count" >= 0)),
    CONSTRAINT "ticketing_campaign_recipients_provider_message_ref_check" CHECK ((("provider_message_ref" IS NULL) OR ("char_length"("provider_message_ref") <= 200))),
    CONSTRAINT "ticketing_campaign_recipients_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'queued'::"text", 'sent'::"text", 'delivered'::"text", 'failed'::"text", 'skipped'::"text", 'cancelled'::"text"])))
);

ALTER TABLE "public"."ticketing_campaign_recipients" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_consents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "fan_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "purpose" "text" NOT NULL,
    "channel" "text" NOT NULL,
    "state" "text" NOT NULL,
    "source" "text" NOT NULL,
    "policy_version" "text" NOT NULL,
    "evidence" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "occurred_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_consents_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'sms'::"text"]))),
    CONSTRAINT "ticketing_consents_state_check" CHECK (("state" = ANY (ARRAY['granted'::"text", 'denied'::"text", 'revoked'::"text"])))
);

ALTER TABLE "public"."ticketing_consents" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_credential_keys" (
    "id" "text" NOT NULL,
    "public_jwk" "jsonb" NOT NULL,
    "algorithm" "text" DEFAULT 'ES256'::"text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "valid_from" timestamp with time zone DEFAULT "now"() NOT NULL,
    "valid_until" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_credential_keys_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'retired'::"text", 'revoked'::"text"])))
);

ALTER TABLE "public"."ticketing_credential_keys" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_delivery_attempts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "campaign_id" "uuid",
    "automation_run_id" "uuid",
    "recipient_id" "uuid",
    "channel" "text" NOT NULL,
    "provider" "text" DEFAULT 'none'::"text" NOT NULL,
    "provider_reference" "text",
    "status" "text" NOT NULL,
    "attempt" integer DEFAULT 1 NOT NULL,
    "error_code" "text",
    "error_message" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "attempted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "fan_id" "uuid",
    CONSTRAINT "ticketing_delivery_attempts_attempt_check" CHECK (("attempt" > 0)),
    CONSTRAINT "ticketing_delivery_attempts_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'sms'::"text"]))),
    CONSTRAINT "ticketing_delivery_attempts_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'accepted'::"text", 'delivered'::"text", 'failed'::"text", 'suppressed'::"text"])))
);

ALTER TABLE "public"."ticketing_delivery_attempts" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_dispatcher_status" (
    "id" boolean DEFAULT true NOT NULL,
    "last_run_at" timestamp with time zone,
    "last_claimed" integer DEFAULT 0 NOT NULL,
    "last_succeeded" integer DEFAULT 0 NOT NULL,
    "last_failed" integer DEFAULT 0 NOT NULL,
    "last_error" "text",
    CONSTRAINT "ticketing_dispatcher_status_id_check" CHECK ("id"),
    CONSTRAINT "ticketing_dispatcher_status_last_error_check" CHECK ((("last_error" IS NULL) OR ("char_length"("last_error") <= 1000)))
);

ALTER TABLE "public"."ticketing_dispatcher_status" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_entitlements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "code" "text" NOT NULL,
    "name" "text" NOT NULL,
    "entitlement_kind" "text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "ticketing_entitlements_entitlement_kind_check" CHECK (("entitlement_kind" = ANY (ARRAY['admission'::"text", 'early_entry'::"text", 'skip_line'::"text", 'meet_greet'::"text", 'vip_area'::"text", 'open_bar'::"text", 'merchandise'::"text", 'chair'::"text", 'parking'::"text", 'accessibility'::"text", 'other'::"text"])))
);

ALTER TABLE "public"."ticketing_entitlements" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_event_assignments" (
    "event_id" "text" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "assignment_role" "text" DEFAULT 'scanner'::"text" NOT NULL,
    "valid_from" timestamp with time zone,
    "valid_until" timestamp with time zone,
    "assigned_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_event_assignments_assignment_role_check" CHECK (("assignment_role" = ANY (ARRAY['manager'::"text", 'orders'::"text", 'scanner'::"text"]))),
    CONSTRAINT "ticketing_event_assignments_check" CHECK ((("valid_until" IS NULL) OR ("valid_from" IS NULL) OR ("valid_until" > "valid_from")))
);

ALTER TABLE "public"."ticketing_event_assignments" OWNER TO "postgres";

CREATE OR REPLACE VIEW "public"."ticketing_event_catalog" WITH ("security_invoker"='true') AS
 SELECT "te"."event_id",
    "te"."organization_id",
    "te"."public_slug",
    "te"."publication_status",
    "te"."artwork_url",
    "te"."public_description",
    "te"."sales_start_at",
    "te"."sales_end_at",
    "te"."policies_configured",
    "te"."current_policy_version",
    "te"."change_review_required",
    "te"."provider_ready",
    "te"."version",
    ("ew"."data" ->> 'name'::"text") AS "name",
    ("ew"."data" ->> 'type'::"text") AS "event_type",
    ("ew"."data" ->> 'date'::"text") AS "event_date",
    ("ew"."data" ->> 'venue'::"text") AS "venue",
    ("ew"."data" ->> 'city'::"text") AS "city",
    ("ew"."data" ->> 'timezone'::"text") AS "timezone",
    ("ew"."data" #>> '{brief,doors}'::"text"[]) AS "doors_time",
    ("ew"."data" #>> '{brief,showStart}'::"text"[]) AS "show_time"
   FROM ("public"."ticketing_events" "te"
     JOIN "public"."events" "ew" ON (("ew"."id" = "te"."event_id")));

ALTER VIEW "public"."ticketing_event_catalog" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_event_links" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text" NOT NULL,
    "code" "text" NOT NULL,
    "name" "text" NOT NULL,
    "utm_source" "text" DEFAULT ''::"text" NOT NULL,
    "utm_medium" "text" DEFAULT ''::"text" NOT NULL,
    "utm_campaign" "text" DEFAULT ''::"text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "archived_at" timestamp with time zone,
    CONSTRAINT "ticketing_event_links_code_check" CHECK (("code" ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'::"text")),
    CONSTRAINT "ticketing_event_links_name_check" CHECK ((("char_length"(TRIM(BOTH FROM "name")) >= 1) AND ("char_length"(TRIM(BOTH FROM "name")) <= 80))),
    CONSTRAINT "ticketing_event_links_utm_campaign_check" CHECK (("char_length"("utm_campaign") <= 100)),
    CONSTRAINT "ticketing_event_links_utm_medium_check" CHECK (("char_length"("utm_medium") <= 100)),
    CONSTRAINT "ticketing_event_links_utm_source_check" CHECK (("char_length"("utm_source") <= 100))
);

ALTER TABLE "public"."ticketing_event_links" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_event_page_visits" (
    "event_id" "text" NOT NULL,
    "visitor" "text" NOT NULL,
    "visit_day" "date" DEFAULT (("now"() AT TIME ZONE 'utc'::"text"))::"date" NOT NULL,
    "first_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "tracking_link_id" "uuid",
    CONSTRAINT "ticketing_event_page_visits_visitor_check" CHECK ((("char_length"("visitor") >= 8) AND ("char_length"("visitor") <= 80)))
);

ALTER TABLE "public"."ticketing_event_page_visits" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_event_policies" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "version" integer NOT NULL,
    "state" "text" DEFAULT 'draft'::"text" NOT NULL,
    "policy" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_by" "uuid" NOT NULL,
    "published_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_event_policies_state_check" CHECK (("state" = ANY (ARRAY['draft'::"text", 'published'::"text", 'retired'::"text"]))),
    CONSTRAINT "ticketing_event_policies_version_check" CHECK (("version" > 0))
);

ALTER TABLE "public"."ticketing_event_policies" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_inventory_pools" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "capacity" integer NOT NULL,
    "held" integer DEFAULT 0 NOT NULL,
    "sold" integer DEFAULT 0 NOT NULL,
    "reserved" integer DEFAULT 0 NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_inventory_pools_capacity_check" CHECK (("capacity" >= 0)),
    CONSTRAINT "ticketing_inventory_pools_check" CHECK (((("held" + "sold") + "reserved") <= "capacity")),
    CONSTRAINT "ticketing_inventory_pools_held_check" CHECK (("held" >= 0)),
    CONSTRAINT "ticketing_inventory_pools_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 160))),
    CONSTRAINT "ticketing_inventory_pools_reserved_check" CHECK (("reserved" >= 0)),
    CONSTRAINT "ticketing_inventory_pools_sold_check" CHECK (("sold" >= 0)),
    CONSTRAINT "ticketing_inventory_pools_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_inventory_pools" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_orders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "fan_id" "uuid",
    "auth_user_id" "uuid",
    "hold_id" "uuid",
    "idempotency_key" "text" NOT NULL,
    "channel" "text" NOT NULL,
    "status" "text" NOT NULL,
    "payment_status" "text" NOT NULL,
    "currency" character(3) NOT NULL,
    "subtotal_minor" bigint NOT NULL,
    "discount_minor" bigint DEFAULT 0 NOT NULL,
    "fee_minor" bigint DEFAULT 0 NOT NULL,
    "tax_minor" bigint DEFAULT 0 NOT NULL,
    "total_minor" bigint NOT NULL,
    "refunded_minor" bigint DEFAULT 0 NOT NULL,
    "purchaser_snapshot" "jsonb" NOT NULL,
    "policy_snapshot" "jsonb" NOT NULL,
    "retrieval_token_hash" "text",
    "retrieval_token_expires_at" timestamp with time zone DEFAULT ("now"() + '00:30:00'::interval) NOT NULL,
    "confirmed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "fee_refunded_minor" bigint DEFAULT 0 NOT NULL,
    CONSTRAINT "ticketing_orders_channel_check" CHECK (("channel" = ANY (ARRAY['online'::"text", 'door'::"text", 'comp'::"text", 'staff'::"text"]))),
    CONSTRAINT "ticketing_orders_currency_check" CHECK (("currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_orders_discount_minor_check" CHECK (("discount_minor" >= 0)),
    CONSTRAINT "ticketing_orders_fee_minor_check" CHECK (("fee_minor" >= 0)),
    CONSTRAINT "ticketing_orders_fee_refunded_minor_check" CHECK (("fee_refunded_minor" >= 0)),
    CONSTRAINT "ticketing_orders_payment_status_check" CHECK (("payment_status" = ANY (ARRAY['free'::"text", 'pending'::"text", 'paid'::"text", 'failed'::"text", 'partially_refunded'::"text", 'refunded'::"text", 'disputed'::"text"]))),
    CONSTRAINT "ticketing_orders_refunded_minor_check" CHECK (("refunded_minor" >= 0)),
    CONSTRAINT "ticketing_orders_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'confirmed'::"text", 'cancelled'::"text", 'partially_refunded'::"text", 'refunded'::"text", 'disputed'::"text"]))),
    CONSTRAINT "ticketing_orders_subtotal_minor_check" CHECK (("subtotal_minor" >= 0)),
    CONSTRAINT "ticketing_orders_tax_minor_check" CHECK (("tax_minor" >= 0)),
    CONSTRAINT "ticketing_orders_total_minor_check" CHECK (("total_minor" >= 0))
);

ALTER TABLE "public"."ticketing_orders" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_scan_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "ticket_id" "uuid" NOT NULL,
    "device_id" "uuid" NOT NULL,
    "actor_user_id" "uuid" NOT NULL,
    "action" "text" NOT NULL,
    "result" "text" NOT NULL,
    "client_event_ref" "text" NOT NULL,
    "offline" boolean DEFAULT false NOT NULL,
    "occurred_at" timestamp with time zone NOT NULL,
    "received_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "ticketing_scan_events_action_check" CHECK (("action" = ANY (ARRAY['check_in'::"text", 'reversal'::"text", 'entitlement'::"text"]))),
    CONSTRAINT "ticketing_scan_events_result_check" CHECK (("result" = ANY (ARRAY['accepted'::"text", 'duplicate'::"text", 'revoked'::"text", 'wrong_event'::"text", 'conflict'::"text", 'reversed'::"text", 'invalid'::"text"])))
);

ALTER TABLE "public"."ticketing_scan_events" OWNER TO "postgres";

CREATE OR REPLACE VIEW "public"."ticketing_event_summary" WITH ("security_invoker"='true') AS
 SELECT "te"."event_id",
    "te"."organization_id",
    "te"."publication_status",
    "te"."public_slug",
    COALESCE("sum"("ip"."capacity"), (0)::bigint) AS "capacity",
    COALESCE("sum"("ip"."held"), (0)::bigint) AS "held",
    COALESCE("sum"("ip"."sold"), (0)::bigint) AS "sold",
    (COALESCE(( SELECT "sum"("o"."total_minor") AS "sum"
           FROM "public"."ticketing_orders" "o"
          WHERE (("o"."event_id" = "te"."event_id") AND ("o"."status" = ANY (ARRAY['confirmed'::"text", 'partially_refunded'::"text"])))), (0)::numeric))::bigint AS "gross_minor",
    (COALESCE(( SELECT "sum"("o"."refunded_minor") AS "sum"
           FROM "public"."ticketing_orders" "o"
          WHERE ("o"."event_id" = "te"."event_id")), (0)::numeric))::bigint AS "refunded_minor",
    (( SELECT "count"(*) AS "count"
           FROM "public"."ticketing_scan_events" "s"
          WHERE (("s"."event_id" = "te"."event_id") AND ("s"."action" = 'check_in'::"text") AND ("s"."result" = 'accepted'::"text"))) - ( SELECT "count"(*) AS "count"
           FROM "public"."ticketing_scan_events" "s"
          WHERE (("s"."event_id" = "te"."event_id") AND ("s"."action" = 'reversal'::"text") AND ("s"."result" = 'reversed'::"text")))) AS "checked_in",
    ( SELECT "count"(*) AS "count"
           FROM "public"."ticketing_alerts" "a"
          WHERE (("a"."event_id" = "te"."event_id") AND ("a"."resolved_at" IS NULL))) AS "unresolved_alerts"
   FROM ("public"."ticketing_events" "te"
     LEFT JOIN "public"."ticketing_inventory_pools" "ip" ON (("ip"."event_id" = "te"."event_id")))
  GROUP BY "te"."event_id", "te"."organization_id", "te"."publication_status", "te"."public_slug";

ALTER VIEW "public"."ticketing_event_summary" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_fan_accounts" (
    "organization_id" "uuid" NOT NULL,
    "auth_user_id" "uuid" NOT NULL,
    "fan_id" "uuid" NOT NULL,
    "linked_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE "public"."ticketing_fan_accounts" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_fan_identifiers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "fan_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "normalized_value" "text" NOT NULL,
    "verified_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_fan_identifiers_kind_check" CHECK (("kind" = ANY (ARRAY['email'::"text", 'phone'::"text"]))),
    CONSTRAINT "ticketing_fan_identifiers_normalized_value_check" CHECK ((("char_length"("normalized_value") >= 3) AND ("char_length"("normalized_value") <= 320)))
);

ALTER TABLE "public"."ticketing_fan_identifiers" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_fan_payment_customers" (
    "user_id" "uuid" NOT NULL,
    "stripe_mode" "text" NOT NULL,
    "stripe_customer_ref" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_fan_payment_customers_stripe_customer_ref_check" CHECK (("stripe_customer_ref" ~ '^cus_[A-Za-z0-9]+$'::"text")),
    CONSTRAINT "ticketing_fan_payment_customers_stripe_mode_check" CHECK (("stripe_mode" = ANY (ARRAY['test'::"text", 'live'::"text"])))
);

ALTER TABLE "public"."ticketing_fan_payment_customers" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_fans" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "display_name" "text" DEFAULT ''::"text" NOT NULL,
    "city" "text" DEFAULT ''::"text" NOT NULL,
    "lifecycle_stage" "text" DEFAULT 'ticket_buyer'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_fans_city_check" CHECK (("char_length"("city") <= 160)),
    CONSTRAINT "ticketing_fans_display_name_check" CHECK (("char_length"("display_name") <= 160))
);

ALTER TABLE "public"."ticketing_fans" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_hold_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "hold_id" "uuid" NOT NULL,
    "product_id" "uuid" NOT NULL,
    "inventory_pool_id" "uuid",
    "quantity" integer NOT NULL,
    "admissions" integer NOT NULL,
    "unit_price_minor" bigint NOT NULL,
    "line_total_minor" bigint NOT NULL,
    CONSTRAINT "ticketing_hold_items_admissions_check" CHECK (("admissions" >= 0)),
    CONSTRAINT "ticketing_hold_items_line_total_minor_check" CHECK (("line_total_minor" >= 0)),
    CONSTRAINT "ticketing_hold_items_quantity_check" CHECK (("quantity" > 0)),
    CONSTRAINT "ticketing_hold_items_unit_price_minor_check" CHECK (("unit_price_minor" >= 0))
);

ALTER TABLE "public"."ticketing_hold_items" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_integration_secrets" (
    "organization_id" "uuid" NOT NULL,
    "channel" "text" NOT NULL,
    "secret" "text" NOT NULL,
    CONSTRAINT "ticketing_integration_secrets_secret_check" CHECK ((("char_length"("secret") >= 1) AND ("char_length"("secret") <= 4000)))
);

ALTER TABLE "public"."ticketing_integration_secrets" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_integrations" (
    "organization_id" "uuid" NOT NULL,
    "channel" "text" NOT NULL,
    "provider" "text" NOT NULL,
    "config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "vault_secret" "uuid",
    "status" "text" DEFAULT 'connected'::"text" NOT NULL,
    "verified_at" timestamp with time zone,
    "last_test_at" timestamp with time zone,
    "last_error" "text",
    "connected_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_integrations_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'sms'::"text"]))),
    CONSTRAINT "ticketing_integrations_check" CHECK (((("channel" = 'email'::"text") AND ("provider" = ANY (ARRAY['resend'::"text", 'sendgrid'::"text"]))) OR (("channel" = 'sms'::"text") AND ("provider" = 'twilio'::"text")))),
    CONSTRAINT "ticketing_integrations_config_check" CHECK ((("jsonb_typeof"("config") = 'object'::"text") AND ("pg_column_size"("config") < 4000))),
    CONSTRAINT "ticketing_integrations_last_error_check" CHECK ((("last_error" IS NULL) OR ("char_length"("last_error") <= 1000))),
    CONSTRAINT "ticketing_integrations_provider_check" CHECK (("provider" = ANY (ARRAY['resend'::"text", 'sendgrid'::"text", 'twilio'::"text"]))),
    CONSTRAINT "ticketing_integrations_status_check" CHECK (("status" = ANY (ARRAY['connected'::"text", 'error'::"text"])))
);

ALTER TABLE "public"."ticketing_integrations" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_inventory_holds" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "fan_id" "uuid",
    "access_code_id" "uuid",
    "promo_code_id" "uuid",
    "idempotency_key" "text" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "currency" character(3) DEFAULT 'USD'::"bpchar" NOT NULL,
    "subtotal_minor" bigint DEFAULT 0 NOT NULL,
    "discount_minor" bigint DEFAULT 0 NOT NULL,
    "fee_minor" bigint DEFAULT 0 NOT NULL,
    "tax_minor" bigint DEFAULT 0 NOT NULL,
    "total_minor" bigint DEFAULT 0 NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "provider_checkout_ref" "text",
    "checkout_customer" "jsonb",
    "checkout_idempotency_key" "text",
    "checkout_auth_user_id" "uuid",
    "tracking_link_id" "uuid",
    CONSTRAINT "ticketing_inventory_holds_currency_check" CHECK (("currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_inventory_holds_discount_minor_check" CHECK (("discount_minor" >= 0)),
    CONSTRAINT "ticketing_inventory_holds_fee_minor_check" CHECK (("fee_minor" >= 0)),
    CONSTRAINT "ticketing_inventory_holds_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'released'::"text", 'expired'::"text", 'converted'::"text"]))),
    CONSTRAINT "ticketing_inventory_holds_subtotal_minor_check" CHECK (("subtotal_minor" >= 0)),
    CONSTRAINT "ticketing_inventory_holds_tax_minor_check" CHECK (("tax_minor" >= 0)),
    CONSTRAINT "ticketing_inventory_holds_total_minor_check" CHECK (("total_minor" >= 0))
);

ALTER TABLE "public"."ticketing_inventory_holds" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_inventory_releases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "product_id" "uuid" NOT NULL,
    "inventory_pool_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "sequence" integer DEFAULT 1 NOT NULL,
    "starts_at" timestamp with time zone,
    "ends_at" timestamp with time zone,
    "allocation_limit" integer,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_inventory_releases_allocation_limit_check" CHECK ((("allocation_limit" IS NULL) OR ("allocation_limit" >= 0))),
    CONSTRAINT "ticketing_inventory_releases_check" CHECK ((("ends_at" IS NULL) OR ("starts_at" IS NULL) OR ("ends_at" > "starts_at"))),
    CONSTRAINT "ticketing_inventory_releases_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 180))),
    CONSTRAINT "ticketing_inventory_releases_sequence_check" CHECK (("sequence" > 0))
);

ALTER TABLE "public"."ticketing_inventory_releases" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_manifests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "device_id" "uuid" NOT NULL,
    "version" integer NOT NULL,
    "payload_hash" "text" NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "revoked_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_manifests_version_check" CHECK (("version" > 0))
);

ALTER TABLE "public"."ticketing_manifests" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_order_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "product_id" "uuid",
    "product_snapshot" "jsonb" NOT NULL,
    "quantity" integer NOT NULL,
    "admissions" integer NOT NULL,
    "unit_price_minor" bigint NOT NULL,
    "line_total_minor" bigint NOT NULL,
    CONSTRAINT "ticketing_order_items_admissions_check" CHECK (("admissions" >= 0)),
    CONSTRAINT "ticketing_order_items_line_total_minor_check" CHECK (("line_total_minor" >= 0)),
    CONSTRAINT "ticketing_order_items_quantity_check" CHECK (("quantity" > 0)),
    CONSTRAINT "ticketing_order_items_unit_price_minor_check" CHECK (("unit_price_minor" >= 0))
);

ALTER TABLE "public"."ticketing_order_items" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_order_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "event_id" "text" NOT NULL,
    "request_kind" "text" DEFAULT 'cancellation'::"text" NOT NULL,
    "requested_by" "uuid" NOT NULL,
    "reason" "text" NOT NULL,
    "status" "text" DEFAULT 'requested'::"text" NOT NULL,
    "idempotency_key" "text" NOT NULL,
    "resolved_by" "uuid",
    "resolution_note" "text",
    "resolved_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_order_requests_reason_check" CHECK ((("char_length"(TRIM(BOTH FROM "reason")) >= 3) AND ("char_length"(TRIM(BOTH FROM "reason")) <= 1000))),
    CONSTRAINT "ticketing_order_requests_request_kind_check" CHECK (("request_kind" = 'cancellation'::"text")),
    CONSTRAINT "ticketing_order_requests_status_check" CHECK (("status" = ANY (ARRAY['requested'::"text", 'approved'::"text", 'declined'::"text", 'cancelled'::"text"])))
);

ALTER TABLE "public"."ticketing_order_requests" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "provider" "text" NOT NULL,
    "provider_reference" "text" NOT NULL,
    "status" "text" NOT NULL,
    "amount_minor" bigint NOT NULL,
    "currency" character(3) NOT NULL,
    "idempotency_key" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "application_fee_minor" bigint DEFAULT 0 NOT NULL,
    "provider_charge_ref" "text",
    "destination_account" "text",
    CONSTRAINT "ticketing_payments_amount_minor_check" CHECK (("amount_minor" >= 0)),
    CONSTRAINT "ticketing_payments_application_fee_minor_check" CHECK (("application_fee_minor" >= 0)),
    CONSTRAINT "ticketing_payments_currency_check" CHECK (("currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_payments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'succeeded'::"text", 'failed'::"text", 'cancelled'::"text", 'partially_refunded'::"text", 'refunded'::"text", 'disputed'::"text"])))
);

ALTER TABLE "public"."ticketing_payments" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_platform_admins" (
    "user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE "public"."ticketing_platform_admins" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_product_entitlements" (
    "product_id" "uuid" NOT NULL,
    "entitlement_id" "uuid" NOT NULL,
    "quantity" integer DEFAULT 1 NOT NULL,
    CONSTRAINT "ticketing_product_entitlements_quantity_check" CHECK (("quantity" > 0))
);

ALTER TABLE "public"."ticketing_product_entitlements" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_products" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "inventory_pool_id" "uuid",
    "name" "text" NOT NULL,
    "product_kind" "text" NOT NULL,
    "zone" "text" DEFAULT ''::"text" NOT NULL,
    "description" "text" DEFAULT ''::"text" NOT NULL,
    "currency" character(3) DEFAULT 'USD'::"bpchar" NOT NULL,
    "price_minor" bigint DEFAULT 0 NOT NULL,
    "admission_count" integer DEFAULT 1 NOT NULL,
    "purchase_limit" integer DEFAULT 8 NOT NULL,
    "sale_start_at" timestamp with time zone,
    "sale_end_at" timestamp with time zone,
    "visibility" "text" DEFAULT 'public'::"text" NOT NULL,
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "accessibility" boolean DEFAULT false NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_products_admission_count_check" CHECK (("admission_count" >= 0)),
    CONSTRAINT "ticketing_products_check" CHECK ((("sale_end_at" IS NULL) OR ("sale_start_at" IS NULL) OR ("sale_end_at" > "sale_start_at"))),
    CONSTRAINT "ticketing_products_currency_check" CHECK (("currency" ~ '^[A-Z]{3}$'::"text")),
    CONSTRAINT "ticketing_products_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 180))),
    CONSTRAINT "ticketing_products_price_minor_check" CHECK (("price_minor" >= 0)),
    CONSTRAINT "ticketing_products_product_kind_check" CHECK (("product_kind" = ANY (ARRAY['admission'::"text", 'rsvp'::"text", 'table'::"text", 'deposit'::"text", 'comp'::"text", 'walk_up'::"text", 'addon'::"text", 'bundle'::"text"]))),
    CONSTRAINT "ticketing_products_purchase_limit_check" CHECK ((("purchase_limit" >= 1) AND ("purchase_limit" <= 100))),
    CONSTRAINT "ticketing_products_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'on_sale'::"text", 'paused'::"text", 'sold_out'::"text", 'retired'::"text"]))),
    CONSTRAINT "ticketing_products_version_check" CHECK (("version" >= 0)),
    CONSTRAINT "ticketing_products_visibility_check" CHECK (("visibility" = ANY (ARRAY['public'::"text", 'code'::"text", 'staff'::"text", 'hidden'::"text"])))
);

ALTER TABLE "public"."ticketing_products" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_promo_codes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "code" "text" NOT NULL,
    "code_kind" "text" DEFAULT 'discount'::"text" NOT NULL,
    "discount_kind" "text",
    "discount_value" bigint,
    "maximum_redemptions" integer,
    "redemptions" integer DEFAULT 0 NOT NULL,
    "reserved_redemptions" integer DEFAULT 0 NOT NULL,
    "valid_from" timestamp with time zone,
    "valid_until" timestamp with time zone,
    "active" boolean DEFAULT true NOT NULL,
    "archived_at" timestamp with time zone,
    CONSTRAINT "ticketing_promo_codes_code_kind_check" CHECK (("code_kind" = ANY (ARRAY['discount'::"text", 'access'::"text"]))),
    CONSTRAINT "ticketing_promo_codes_discount_kind_check" CHECK (("discount_kind" = ANY (ARRAY['percent'::"text", 'fixed'::"text"]))),
    CONSTRAINT "ticketing_promo_codes_discount_value_check" CHECK ((("discount_value" IS NULL) OR ("discount_value" >= 0))),
    CONSTRAINT "ticketing_promo_codes_maximum_redemptions_check" CHECK ((("maximum_redemptions" IS NULL) OR ("maximum_redemptions" > 0))),
    CONSTRAINT "ticketing_promo_codes_redemptions_check" CHECK (("redemptions" >= 0)),
    CONSTRAINT "ticketing_promo_codes_reserved_redemptions_check" CHECK (("reserved_redemptions" >= 0))
);

ALTER TABLE "public"."ticketing_promo_codes" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_rate_limit_buckets" (
    "scope_hash" "text" NOT NULL,
    "window_started_at" timestamp with time zone NOT NULL,
    "request_count" integer DEFAULT 1 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_rate_limit_buckets_request_count_check" CHECK (("request_count" > 0))
);

ALTER TABLE "public"."ticketing_rate_limit_buckets" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_reconciliation_batches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "device_id" "uuid" NOT NULL,
    "created_by" "uuid" NOT NULL,
    "client_batch_ref" "text" NOT NULL,
    "manifest_version" integer NOT NULL,
    "accepted_count" integer DEFAULT 0 NOT NULL,
    "conflict_count" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE "public"."ticketing_reconciliation_batches" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_refunds" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "payment_id" "uuid",
    "requested_by" "uuid" NOT NULL,
    "processed_by" "uuid",
    "amount_minor" bigint NOT NULL,
    "reason" "text" NOT NULL,
    "idempotency_key" "text" NOT NULL,
    "status" "text" DEFAULT 'requested'::"text" NOT NULL,
    "provider_reference" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "refund_fees" boolean DEFAULT false NOT NULL,
    "fee_refund_minor" bigint DEFAULT 0 NOT NULL,
    "ticket_ids" "uuid"[] DEFAULT '{}'::"uuid"[] NOT NULL,
    "request_id" "uuid",
    "failure_message" "text",
    "processed_at" timestamp with time zone,
    CONSTRAINT "ticketing_refunds_amount_minor_check" CHECK (("amount_minor" > 0)),
    CONSTRAINT "ticketing_refunds_fee_refund_minor_check" CHECK (("fee_refund_minor" >= 0)),
    CONSTRAINT "ticketing_refunds_status_check" CHECK (("status" = ANY (ARRAY['requested'::"text", 'processing'::"text", 'succeeded'::"text", 'failed'::"text", 'cancelled'::"text"])))
);

ALTER TABLE "public"."ticketing_refunds" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_reserved_units" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "inventory_pool_id" "uuid" NOT NULL,
    "label" "text" NOT NULL,
    "party_size" integer NOT NULL,
    "status" "text" DEFAULT 'available'::"text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "product_id" "uuid",
    "hold_id" "uuid",
    "order_id" "uuid",
    CONSTRAINT "ticketing_reserved_units_party_size_check" CHECK (("party_size" > 0)),
    CONSTRAINT "ticketing_reserved_units_status_check" CHECK (("status" = ANY (ARRAY['available'::"text", 'held'::"text", 'sold'::"text", 'blocked'::"text"])))
);

ALTER TABLE "public"."ticketing_reserved_units" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_saved_audiences" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "definition" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "created_by" "uuid" NOT NULL,
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_saved_audiences_name_check" CHECK ((("char_length"(TRIM(BOTH FROM "name")) >= 1) AND ("char_length"(TRIM(BOTH FROM "name")) <= 160))),
    CONSTRAINT "ticketing_saved_audiences_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_saved_audiences" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_scanner_devices" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "public_key_jwk" "jsonb" NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "last_seen_at" timestamp with time zone,
    "revoked_at" timestamp with time zone,
    "revoked_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_scanner_devices_name_check" CHECK ((("char_length"("name") >= 1) AND ("char_length"("name") <= 120))),
    CONSTRAINT "ticketing_scanner_devices_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'revoked'::"text"])))
);

ALTER TABLE "public"."ticketing_scanner_devices" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_settings" (
    "organization_id" "uuid" NOT NULL,
    "ticketing_enabled" boolean DEFAULT false NOT NULL,
    "public_sales_enabled" boolean DEFAULT false NOT NULL,
    "door_enabled" boolean DEFAULT false NOT NULL,
    "payment_provider" "text" DEFAULT 'none'::"text" NOT NULL,
    "transactional_email_ready" boolean DEFAULT false NOT NULL,
    "version" integer DEFAULT 0 NOT NULL,
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "service_fee_bps_override" integer,
    "public_contact_email" "text",
    CONSTRAINT "ticketing_settings_payment_provider_check" CHECK (("payment_provider" = ANY (ARRAY['none'::"text", 'test'::"text", 'live'::"text"]))),
    CONSTRAINT "ticketing_settings_public_contact_email_check" CHECK ((("public_contact_email" IS NULL) OR (("length"("public_contact_email") <= 254) AND ("public_contact_email" ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'::"text")))),
    CONSTRAINT "ticketing_settings_service_fee_bps_override_check" CHECK ((("service_fee_bps_override" IS NULL) OR (("service_fee_bps_override" >= 0) AND ("service_fee_bps_override" <= 3000)))),
    CONSTRAINT "ticketing_settings_version_check" CHECK (("version" >= 0))
);

ALTER TABLE "public"."ticketing_settings" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_staff_access" (
    "organization_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "access_level" "text" NOT NULL,
    "granted_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_staff_access_access_level_check" CHECK (("access_level" = ANY (ARRAY['full'::"text", 'door'::"text"])))
);

ALTER TABLE "public"."ticketing_staff_access" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_staff_capabilities" (
    "organization_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "capability" "text" NOT NULL,
    "granted_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_staff_capabilities_capability_check" CHECK (("capability" = ANY (ARRAY['ticketing.manage'::"text", 'ticketing.orders'::"text", 'ticketing.crm'::"text", 'ticketing.campaigns'::"text", 'ticketing.reports'::"text", 'ticketing.scan'::"text"])))
);

ALTER TABLE "public"."ticketing_staff_capabilities" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_ticket_entitlements" (
    "ticket_id" "uuid" NOT NULL,
    "entitlement_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'available'::"text" NOT NULL,
    "redeemed_at" timestamp with time zone,
    CONSTRAINT "ticketing_ticket_entitlements_status_check" CHECK (("status" = ANY (ARRAY['available'::"text", 'redeemed'::"text", 'revoked'::"text"])))
);

ALTER TABLE "public"."ticketing_ticket_entitlements" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_tickets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "order_id" "uuid" NOT NULL,
    "order_item_id" "uuid" NOT NULL,
    "event_id" "text" NOT NULL,
    "fan_id" "uuid",
    "status" "text" DEFAULT 'valid'::"text" NOT NULL,
    "credential_version" integer DEFAULT 1 NOT NULL,
    "credential_nonce_hash" "text",
    "credential_payload" "text",
    "admission_number" integer NOT NULL,
    "attendee_name" "text" DEFAULT ''::"text" NOT NULL,
    "issued_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    CONSTRAINT "ticketing_tickets_admission_number_check" CHECK (("admission_number" > 0)),
    CONSTRAINT "ticketing_tickets_credential_version_check" CHECK (("credential_version" > 0)),
    CONSTRAINT "ticketing_tickets_status_check" CHECK (("status" = ANY (ARRAY['valid'::"text", 'revoked'::"text", 'refunded'::"text", 'void'::"text"])))
);

ALTER TABLE "public"."ticketing_tickets" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_tracked_links" (
    "key" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "campaign_id" "uuid" NOT NULL,
    "recipient_id" "uuid" NOT NULL,
    "url" "text" NOT NULL,
    "click_count" integer DEFAULT 0 NOT NULL,
    "first_clicked_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_tracked_links_click_count_check" CHECK (("click_count" >= 0)),
    CONSTRAINT "ticketing_tracked_links_key_check" CHECK (("key" ~ '^[a-z0-9]{12}$'::"text")),
    CONSTRAINT "ticketing_tracked_links_url_check" CHECK ((("char_length"("url") <= 2000) AND ("url" ~ '^https?://'::"text")))
);

ALTER TABLE "public"."ticketing_tracked_links" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_vip_inquiries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text" NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "fan_id" "uuid",
    "contact" "jsonb" NOT NULL,
    "guests" integer NOT NULL,
    "notes" "text" DEFAULT ''::"text" NOT NULL,
    "status" "text" DEFAULT 'new'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ticketing_vip_inquiries_guests_check" CHECK (("guests" > 0)),
    CONSTRAINT "ticketing_vip_inquiries_status_check" CHECK (("status" = ANY (ARRAY['new'::"text", 'contacted'::"text", 'qualified'::"text", 'booked'::"text", 'closed'::"text"])))
);

ALTER TABLE "public"."ticketing_vip_inquiries" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."ticketing_webhook_receipts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "provider" "text" NOT NULL,
    "provider_event_ref" "text" NOT NULL,
    "signature_valid" boolean NOT NULL,
    "status" "text" DEFAULT 'received'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "error_message" "text",
    "received_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    "organization_id" "uuid",
    "event_id" "text",
    CONSTRAINT "ticketing_webhook_receipts_status_check" CHECK (("status" = ANY (ARRAY['received'::"text", 'processed'::"text", 'ignored'::"text", 'failed'::"text"])))
);

ALTER TABLE "public"."ticketing_webhook_receipts" OWNER TO "postgres";

ALTER TABLE ONLY "public"."ticketing_alerts"
    ADD CONSTRAINT "ticketing_alerts_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_audit_events"
    ADD CONSTRAINT "ticketing_audit_events_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_automation_rules"
    ADD CONSTRAINT "ticketing_automation_rules_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_automation_runs"
    ADD CONSTRAINT "ticketing_automation_runs_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_automation_runs"
    ADD CONSTRAINT "ticketing_automation_runs_rule_id_trigger_ref_key" UNIQUE ("rule_id", "trigger_ref");

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_campaign_id_fan_id_channel_key" UNIQUE ("campaign_id", "fan_id", "channel");

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_organization_id_idempotency_key_key" UNIQUE ("organization_id", "idempotency_key");

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_consents"
    ADD CONSTRAINT "ticketing_consents_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_credential_keys"
    ADD CONSTRAINT "ticketing_credential_keys_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_recipient_id_channel_attempt_key" UNIQUE ("recipient_id", "channel", "attempt");

ALTER TABLE ONLY "public"."ticketing_dispatcher_status"
    ADD CONSTRAINT "ticketing_dispatcher_status_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_entitlements"
    ADD CONSTRAINT "ticketing_entitlements_event_id_code_key" UNIQUE ("event_id", "code");

ALTER TABLE ONLY "public"."ticketing_entitlements"
    ADD CONSTRAINT "ticketing_entitlements_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_event_assignments"
    ADD CONSTRAINT "ticketing_event_assignments_pkey" PRIMARY KEY ("event_id", "user_id", "assignment_role");

ALTER TABLE ONLY "public"."ticketing_event_links"
    ADD CONSTRAINT "ticketing_event_links_event_id_code_key" UNIQUE ("event_id", "code");

ALTER TABLE ONLY "public"."ticketing_event_links"
    ADD CONSTRAINT "ticketing_event_links_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_event_page_visits"
    ADD CONSTRAINT "ticketing_event_page_visits_pkey" PRIMARY KEY ("event_id", "visitor", "visit_day");

ALTER TABLE ONLY "public"."ticketing_event_policies"
    ADD CONSTRAINT "ticketing_event_policies_event_id_version_key" UNIQUE ("event_id", "version");

ALTER TABLE ONLY "public"."ticketing_event_policies"
    ADD CONSTRAINT "ticketing_event_policies_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_events"
    ADD CONSTRAINT "ticketing_events_public_slug_key" UNIQUE ("public_slug");

ALTER TABLE ONLY "public"."ticketing_events"
    ADD CONSTRAINT "ticketing_events_pkey" PRIMARY KEY ("event_id");

ALTER TABLE ONLY "public"."ticketing_fan_accounts"
    ADD CONSTRAINT "ticketing_fan_accounts_organization_id_fan_id_key" UNIQUE ("organization_id", "fan_id");

ALTER TABLE ONLY "public"."ticketing_fan_accounts"
    ADD CONSTRAINT "ticketing_fan_accounts_pkey" PRIMARY KEY ("organization_id", "auth_user_id");

ALTER TABLE ONLY "public"."ticketing_fan_identifiers"
    ADD CONSTRAINT "ticketing_fan_identifiers_organization_id_kind_normalized_v_key" UNIQUE ("organization_id", "kind", "normalized_value");

ALTER TABLE ONLY "public"."ticketing_fan_identifiers"
    ADD CONSTRAINT "ticketing_fan_identifiers_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_fan_payment_customers"
    ADD CONSTRAINT "ticketing_fan_payment_customers_pkey" PRIMARY KEY ("user_id", "stripe_mode");

ALTER TABLE ONLY "public"."ticketing_fan_payment_customers"
    ADD CONSTRAINT "ticketing_fan_payment_customers_stripe_customer_ref_key" UNIQUE ("stripe_customer_ref");

ALTER TABLE ONLY "public"."ticketing_fan_profiles"
    ADD CONSTRAINT "ticketing_fan_profiles_pkey" PRIMARY KEY ("fan_id");

ALTER TABLE ONLY "public"."ticketing_fans"
    ADD CONSTRAINT "ticketing_fans_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_hold_items"
    ADD CONSTRAINT "ticketing_hold_items_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_integration_secrets"
    ADD CONSTRAINT "ticketing_integration_secrets_pkey" PRIMARY KEY ("organization_id", "channel");

ALTER TABLE ONLY "public"."ticketing_integrations"
    ADD CONSTRAINT "ticketing_integrations_pkey" PRIMARY KEY ("organization_id", "channel");

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_organization_id_idempotency_key_key" UNIQUE ("organization_id", "idempotency_key");

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_inventory_pools"
    ADD CONSTRAINT "ticketing_inventory_pools_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_event_id_sequence_key" UNIQUE ("event_id", "sequence");

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_product_id_key" UNIQUE ("product_id");

ALTER TABLE ONLY "public"."ticketing_manifests"
    ADD CONSTRAINT "ticketing_manifests_event_id_device_id_version_key" UNIQUE ("event_id", "device_id", "version");

ALTER TABLE ONLY "public"."ticketing_manifests"
    ADD CONSTRAINT "ticketing_manifests_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_order_items"
    ADD CONSTRAINT "ticketing_order_items_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_order_id_idempotency_key_key" UNIQUE ("order_id", "idempotency_key");

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_organization_id_idempotency_key_key" UNIQUE ("organization_id", "idempotency_key");

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_retrieval_token_hash_key" UNIQUE ("retrieval_token_hash");

ALTER TABLE ONLY "public"."ticketing_outbox_jobs"
    ADD CONSTRAINT "ticketing_outbox_jobs_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_payments"
    ADD CONSTRAINT "ticketing_payments_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_payments"
    ADD CONSTRAINT "ticketing_payments_provider_idempotency_key_key" UNIQUE ("provider", "idempotency_key");

ALTER TABLE ONLY "public"."ticketing_payments"
    ADD CONSTRAINT "ticketing_payments_provider_provider_reference_key" UNIQUE ("provider", "provider_reference");

ALTER TABLE ONLY "public"."ticketing_payout_accounts"
    ADD CONSTRAINT "ticketing_payout_accounts_pkey" PRIMARY KEY ("organization_id");

ALTER TABLE ONLY "public"."ticketing_payout_accounts"
    ADD CONSTRAINT "ticketing_payout_accounts_stripe_account_key" UNIQUE ("stripe_account");

ALTER TABLE ONLY "public"."ticketing_payouts"
    ADD CONSTRAINT "ticketing_payouts_idempotency_key_key" UNIQUE ("idempotency_key");

ALTER TABLE ONLY "public"."ticketing_payouts"
    ADD CONSTRAINT "ticketing_payouts_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_payouts"
    ADD CONSTRAINT "ticketing_payouts_provider_payout_ref_key" UNIQUE ("provider_payout_ref");

ALTER TABLE ONLY "public"."ticketing_platform_admins"
    ADD CONSTRAINT "ticketing_platform_admins_pkey" PRIMARY KEY ("user_id");

ALTER TABLE ONLY "public"."ticketing_platform_settings"
    ADD CONSTRAINT "ticketing_platform_settings_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_product_entitlements"
    ADD CONSTRAINT "ticketing_product_entitlements_pkey" PRIMARY KEY ("product_id", "entitlement_id");

ALTER TABLE ONLY "public"."ticketing_products"
    ADD CONSTRAINT "ticketing_products_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_promo_codes"
    ADD CONSTRAINT "ticketing_promo_codes_event_id_code_key" UNIQUE ("event_id", "code");

ALTER TABLE ONLY "public"."ticketing_promo_codes"
    ADD CONSTRAINT "ticketing_promo_codes_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_rate_limit_buckets"
    ADD CONSTRAINT "ticketing_rate_limit_buckets_pkey" PRIMARY KEY ("scope_hash", "window_started_at");

ALTER TABLE ONLY "public"."ticketing_reconciliation_batches"
    ADD CONSTRAINT "ticketing_reconciliation_batches_device_id_client_batch_ref_key" UNIQUE ("device_id", "client_batch_ref");

ALTER TABLE ONLY "public"."ticketing_reconciliation_batches"
    ADD CONSTRAINT "ticketing_reconciliation_batches_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_order_id_idempotency_key_key" UNIQUE ("order_id", "idempotency_key");

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_event_id_label_key" UNIQUE ("event_id", "label");

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_saved_audiences"
    ADD CONSTRAINT "ticketing_saved_audiences_organization_id_name_key" UNIQUE ("organization_id", "name");

ALTER TABLE ONLY "public"."ticketing_saved_audiences"
    ADD CONSTRAINT "ticketing_saved_audiences_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_scan_events"
    ADD CONSTRAINT "ticketing_scan_events_device_id_client_event_ref_key" UNIQUE ("device_id", "client_event_ref");

ALTER TABLE ONLY "public"."ticketing_scan_events"
    ADD CONSTRAINT "ticketing_scan_events_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_scanner_devices"
    ADD CONSTRAINT "ticketing_scanner_devices_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_settings"
    ADD CONSTRAINT "ticketing_settings_pkey" PRIMARY KEY ("organization_id");

ALTER TABLE ONLY "public"."ticketing_staff_access"
    ADD CONSTRAINT "ticketing_staff_access_pkey" PRIMARY KEY ("organization_id", "user_id");

ALTER TABLE ONLY "public"."ticketing_staff_capabilities"
    ADD CONSTRAINT "ticketing_staff_capabilities_pkey" PRIMARY KEY ("organization_id", "user_id", "capability");

ALTER TABLE ONLY "public"."ticketing_ticket_entitlements"
    ADD CONSTRAINT "ticketing_ticket_entitlements_pkey" PRIMARY KEY ("ticket_id", "entitlement_id");

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_credential_nonce_hash_key" UNIQUE ("credential_nonce_hash");

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_order_item_id_admission_number_key" UNIQUE ("order_item_id", "admission_number");

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_tracked_links"
    ADD CONSTRAINT "ticketing_tracked_links_pkey" PRIMARY KEY ("key");

ALTER TABLE ONLY "public"."ticketing_tracked_links"
    ADD CONSTRAINT "ticketing_tracked_links_recipient_id_url_key" UNIQUE ("recipient_id", "url");

ALTER TABLE ONLY "public"."ticketing_vip_inquiries"
    ADD CONSTRAINT "ticketing_vip_inquiries_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_webhook_receipts"
    ADD CONSTRAINT "ticketing_webhook_receipts_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."ticketing_webhook_receipts"
    ADD CONSTRAINT "ticketing_webhook_receipts_provider_provider_event_ref_key" UNIQUE ("provider", "provider_event_ref");

CREATE INDEX "ticketing_audit_org_idx" ON "public"."ticketing_audit_events" USING "btree" ("organization_id", "created_at" DESC);

CREATE INDEX "ticketing_automation_rules_match_idx" ON "public"."ticketing_automation_rules" USING "btree" ("organization_id", "trigger_kind", "enabled", "event_id");

CREATE UNIQUE INDEX "ticketing_automation_rules_system_idx" ON "public"."ticketing_automation_rules" USING "btree" ("organization_id", "system_key") WHERE ("system_key" IS NOT NULL);

CREATE INDEX "ticketing_automation_runs_due_idx" ON "public"."ticketing_automation_runs" USING "btree" ("status", "due_at");

CREATE INDEX "ticketing_campaign_recipients_status_idx" ON "public"."ticketing_campaign_recipients" USING "btree" ("campaign_id", "status");

CREATE INDEX "ticketing_campaigns_event_idx" ON "public"."ticketing_campaigns" USING "btree" ("event_id", "created_at" DESC);

CREATE INDEX "ticketing_campaigns_org_status_idx" ON "public"."ticketing_campaigns" USING "btree" ("organization_id", "status", "scheduled_at" DESC);

CREATE INDEX "ticketing_consents_fan_channel_idx" ON "public"."ticketing_consents" USING "btree" ("fan_id", "channel", "occurred_at" DESC);

CREATE UNIQUE INDEX "ticketing_delivery_attempts_run_once_idx" ON "public"."ticketing_delivery_attempts" USING "btree" ("automation_run_id", "fan_id", "channel") WHERE (("automation_run_id" IS NOT NULL) AND ("status" = ANY (ARRAY['accepted'::"text", 'delivered'::"text"])));

CREATE INDEX "ticketing_event_links_org_idx" ON "public"."ticketing_event_links" USING "btree" ("organization_id");

CREATE INDEX "ticketing_event_page_visits_event_day_idx" ON "public"."ticketing_event_page_visits" USING "btree" ("event_id", "visit_day");

CREATE INDEX "ticketing_event_page_visits_event_idx" ON "public"."ticketing_event_page_visits" USING "btree" ("event_id");

CREATE INDEX "ticketing_event_page_visits_link_idx" ON "public"."ticketing_event_page_visits" USING "btree" ("tracking_link_id") WHERE ("tracking_link_id" IS NOT NULL);

CREATE INDEX "ticketing_events_archive_idx" ON "public"."ticketing_events" USING "btree" ("organization_id", "archive_visible", "event_id");

CREATE INDEX "ticketing_events_org_idx" ON "public"."ticketing_events" USING "btree" ("organization_id");

CREATE INDEX "ticketing_events_public_idx" ON "public"."ticketing_events" USING "btree" ("organization_id", "publication_status", "sales_start_at");

CREATE INDEX "ticketing_fan_accounts_user_idx" ON "public"."ticketing_fan_accounts" USING "btree" ("auth_user_id");

CREATE INDEX "ticketing_fan_identifiers_fan_idx" ON "public"."ticketing_fan_identifiers" USING "btree" ("fan_id", "kind", "verified_at" DESC, "created_at" DESC);

CREATE INDEX "ticketing_fan_profiles_org_stage_idx" ON "public"."ticketing_fan_profiles" USING "btree" ("organization_id", "lifecycle_stage");

CREATE INDEX "ticketing_fan_profiles_tags_idx" ON "public"."ticketing_fan_profiles" USING "gin" ("tags");

CREATE INDEX "ticketing_fans_org_idx" ON "public"."ticketing_fans" USING "btree" ("organization_id");

CREATE INDEX "ticketing_hold_items_hold_idx" ON "public"."ticketing_hold_items" USING "btree" ("hold_id");

CREATE INDEX "ticketing_hold_items_product_idx" ON "public"."ticketing_hold_items" USING "btree" ("product_id");

CREATE UNIQUE INDEX "ticketing_holds_checkout_ref_idx" ON "public"."ticketing_inventory_holds" USING "btree" ("provider_checkout_ref") WHERE ("provider_checkout_ref" IS NOT NULL);

CREATE INDEX "ticketing_holds_event_status_idx" ON "public"."ticketing_inventory_holds" USING "btree" ("event_id", "status", "expires_at");

CREATE INDEX "ticketing_holds_expiry_idx" ON "public"."ticketing_inventory_holds" USING "btree" ("status", "expires_at");

CREATE INDEX "ticketing_holds_fan_active_idx" ON "public"."ticketing_inventory_holds" USING "btree" ("fan_id", "status", "expires_at") WHERE ("fan_id" IS NOT NULL);

CREATE INDEX "ticketing_inventory_holds_link_idx" ON "public"."ticketing_inventory_holds" USING "btree" ("tracking_link_id") WHERE ("tracking_link_id" IS NOT NULL);

CREATE INDEX "ticketing_inventory_pools_event_idx" ON "public"."ticketing_inventory_pools" USING "btree" ("event_id");

CREATE INDEX "ticketing_order_items_order_idx" ON "public"."ticketing_order_items" USING "btree" ("order_id");

CREATE INDEX "ticketing_order_items_product_idx" ON "public"."ticketing_order_items" USING "btree" ("product_id");

CREATE INDEX "ticketing_order_requests_event_idx" ON "public"."ticketing_order_requests" USING "btree" ("event_id", "status", "created_at" DESC);

CREATE INDEX "ticketing_orders_auth_user_idx" ON "public"."ticketing_orders" USING "btree" ("auth_user_id") WHERE ("auth_user_id" IS NOT NULL);

CREATE INDEX "ticketing_orders_event_idx" ON "public"."ticketing_orders" USING "btree" ("event_id", "created_at" DESC);

CREATE INDEX "ticketing_orders_fan_idx" ON "public"."ticketing_orders" USING "btree" ("fan_id", "created_at" DESC);

CREATE INDEX "ticketing_orders_hold_idx" ON "public"."ticketing_orders" USING "btree" ("hold_id") WHERE ("hold_id" IS NOT NULL);

CREATE INDEX "ticketing_orders_org_idx" ON "public"."ticketing_orders" USING "btree" ("organization_id", "created_at" DESC);

CREATE UNIQUE INDEX "ticketing_outbox_automation_once_idx" ON "public"."ticketing_outbox_jobs" USING "btree" ((("payload" ->> 'automationRunId'::"text"))) WHERE ("job_kind" = 'automation_dispatch'::"text");

CREATE UNIQUE INDEX "ticketing_outbox_campaign_once_idx" ON "public"."ticketing_outbox_jobs" USING "btree" ((("payload" ->> 'campaignId'::"text"))) WHERE ("job_kind" = 'campaign_dispatch'::"text");

CREATE INDEX "ticketing_outbox_jobs_event_idx" ON "public"."ticketing_outbox_jobs" USING "btree" ("event_id", "status");

CREATE INDEX "ticketing_outbox_ready_idx" ON "public"."ticketing_outbox_jobs" USING "btree" ("status", "available_at");

CREATE INDEX "ticketing_payments_order_idx" ON "public"."ticketing_payments" USING "btree" ("order_id");

CREATE INDEX "ticketing_payouts_org_idx" ON "public"."ticketing_payouts" USING "btree" ("organization_id", "created_at" DESC);

CREATE INDEX "ticketing_payouts_scope_idx" ON "public"."ticketing_payouts" USING "btree" ("scope", "created_at" DESC);

CREATE INDEX "ticketing_products_event_idx" ON "public"."ticketing_products" USING "btree" ("event_id", "status");

CREATE UNIQUE INDEX "ticketing_reconciliation_batch_ref_idx" ON "public"."ticketing_reconciliation_batches" USING "btree" ("device_id", "client_batch_ref");

CREATE INDEX "ticketing_refunds_open_idx" ON "public"."ticketing_refunds" USING "btree" ("order_id") WHERE ("status" = ANY (ARRAY['requested'::"text", 'processing'::"text"]));

CREATE INDEX "ticketing_releases_event_idx" ON "public"."ticketing_inventory_releases" USING "btree" ("event_id", "sequence");

CREATE INDEX "ticketing_reserved_units_product_idx" ON "public"."ticketing_reserved_units" USING "btree" ("product_id", "status");

CREATE INDEX "ticketing_scan_events_ticket_idx" ON "public"."ticketing_scan_events" USING "btree" ("ticket_id", "received_at" DESC);

CREATE INDEX "ticketing_scanner_devices_user_idx" ON "public"."ticketing_scanner_devices" USING "btree" ("organization_id", "user_id");

CREATE INDEX "ticketing_scans_event_idx" ON "public"."ticketing_scan_events" USING "btree" ("event_id", "received_at" DESC);

CREATE INDEX "ticketing_tickets_event_idx" ON "public"."ticketing_tickets" USING "btree" ("event_id", "status");

CREATE INDEX "ticketing_tickets_fan_idx" ON "public"."ticketing_tickets" USING "btree" ("fan_id") WHERE ("fan_id" IS NOT NULL);

CREATE INDEX "ticketing_tickets_order_idx" ON "public"."ticketing_tickets" USING "btree" ("order_id");

CREATE INDEX "ticketing_tracked_links_campaign_idx" ON "public"."ticketing_tracked_links" USING "btree" ("campaign_id");

CREATE INDEX "ticketing_webhook_receipts_org_idx" ON "public"."ticketing_webhook_receipts" USING "btree" ("organization_id", "status", "received_at" DESC);

CREATE OR REPLACE TRIGGER "events_ticketing_automation" AFTER UPDATE OF "data" ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_event_change_automation"();

CREATE OR REPLACE TRIGGER "events_ticketing_material_change" AFTER UPDATE OF "data" ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_pause_material_change"();

CREATE OR REPLACE TRIGGER "events_ticketing_seed" AFTER INSERT ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_seed_event"();

CREATE OR REPLACE TRIGGER "organizations_ticketing_settings" AFTER INSERT ON "public"."organizations" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_seed_organization"();

CREATE OR REPLACE TRIGGER "ticketing_alerts_broadcast" AFTER INSERT OR DELETE OR UPDATE ON "public"."ticketing_alerts" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_broadcast_change"();

CREATE OR REPLACE TRIGGER "ticketing_events_automation" AFTER UPDATE OF "publication_status" ON "public"."ticketing_events" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_event_status_automation"();

CREATE OR REPLACE TRIGGER "ticketing_events_enable_sales_on_publish" AFTER INSERT OR UPDATE OF "publication_status" ON "public"."ticketing_events" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_enable_sales_on_publish"();

CREATE OR REPLACE TRIGGER "ticketing_hold_items_release_guard" BEFORE INSERT ON "public"."ticketing_hold_items" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_enforce_hold_release"();

CREATE OR REPLACE TRIGGER "ticketing_holds_fee" BEFORE UPDATE ON "public"."ticketing_inventory_holds" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_hold_fee"();

CREATE OR REPLACE TRIGGER "ticketing_inventory_broadcast" AFTER INSERT OR DELETE OR UPDATE ON "public"."ticketing_inventory_pools" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_broadcast_change"();

CREATE OR REPLACE TRIGGER "ticketing_order_items_release_guard" BEFORE INSERT ON "public"."ticketing_order_items" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_enforce_order_release"();

CREATE OR REPLACE TRIGGER "ticketing_orders_automation" AFTER INSERT OR UPDATE OF "status" ON "public"."ticketing_orders" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_orders_automation"();

CREATE OR REPLACE TRIGGER "ticketing_refunds_automation" AFTER UPDATE OF "status" ON "public"."ticketing_refunds" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_refunds_automation"();

CREATE OR REPLACE TRIGGER "ticketing_scans_broadcast" AFTER INSERT OR DELETE OR UPDATE ON "public"."ticketing_scan_events" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_broadcast_change"();

CREATE OR REPLACE TRIGGER "ticketing_settings_seed_messages" AFTER INSERT ON "public"."ticketing_settings" FOR EACH ROW EXECUTE FUNCTION "public"."ticketing_settings_seed_messages"();

ALTER TABLE ONLY "public"."ticketing_alerts"
    ADD CONSTRAINT "ticketing_alerts_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_alerts"
    ADD CONSTRAINT "ticketing_alerts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_alerts"
    ADD CONSTRAINT "ticketing_alerts_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_audit_events"
    ADD CONSTRAINT "ticketing_audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_audit_events"
    ADD CONSTRAINT "ticketing_audit_events_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_audit_events"
    ADD CONSTRAINT "ticketing_audit_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_automation_rules"
    ADD CONSTRAINT "ticketing_automation_rules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_automation_rules"
    ADD CONSTRAINT "ticketing_automation_rules_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_automation_rules"
    ADD CONSTRAINT "ticketing_automation_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_automation_rules"
    ADD CONSTRAINT "ticketing_automation_rules_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_automation_runs"
    ADD CONSTRAINT "ticketing_automation_runs_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_automation_runs"
    ADD CONSTRAINT "ticketing_automation_runs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_automation_runs"
    ADD CONSTRAINT "ticketing_automation_runs_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "public"."ticketing_automation_rules"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "public"."ticketing_campaigns"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "public"."ticketing_consents"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_identifier_id_fkey" FOREIGN KEY ("identifier_id") REFERENCES "public"."ticketing_fan_identifiers"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_campaign_recipients"
    ADD CONSTRAINT "ticketing_campaign_recipients_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_audience_id_fkey" FOREIGN KEY ("audience_id") REFERENCES "public"."ticketing_saved_audiences"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_campaigns"
    ADD CONSTRAINT "ticketing_campaigns_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_consents"
    ADD CONSTRAINT "ticketing_consents_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_consents"
    ADD CONSTRAINT "ticketing_consents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_automation_run_id_fkey" FOREIGN KEY ("automation_run_id") REFERENCES "public"."ticketing_automation_runs"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "public"."ticketing_campaigns"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_delivery_attempts"
    ADD CONSTRAINT "ticketing_delivery_attempts_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "public"."ticketing_campaign_recipients"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_entitlements"
    ADD CONSTRAINT "ticketing_entitlements_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_entitlements"
    ADD CONSTRAINT "ticketing_entitlements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_assignments"
    ADD CONSTRAINT "ticketing_event_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_event_assignments"
    ADD CONSTRAINT "ticketing_event_assignments_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_assignments"
    ADD CONSTRAINT "ticketing_event_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_assignments"
    ADD CONSTRAINT "ticketing_event_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_links"
    ADD CONSTRAINT "ticketing_event_links_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_event_links"
    ADD CONSTRAINT "ticketing_event_links_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_links"
    ADD CONSTRAINT "ticketing_event_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_page_visits"
    ADD CONSTRAINT "ticketing_event_page_visits_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_page_visits"
    ADD CONSTRAINT "ticketing_event_page_visits_tracking_link_id_fkey" FOREIGN KEY ("tracking_link_id") REFERENCES "public"."ticketing_event_links"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_event_policies"
    ADD CONSTRAINT "ticketing_event_policies_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_event_policies"
    ADD CONSTRAINT "ticketing_event_policies_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_event_policies"
    ADD CONSTRAINT "ticketing_event_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_events"
    ADD CONSTRAINT "ticketing_events_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_events"
    ADD CONSTRAINT "ticketing_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_accounts"
    ADD CONSTRAINT "ticketing_fan_accounts_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_accounts"
    ADD CONSTRAINT "ticketing_fan_accounts_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_accounts"
    ADD CONSTRAINT "ticketing_fan_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_identifiers"
    ADD CONSTRAINT "ticketing_fan_identifiers_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_identifiers"
    ADD CONSTRAINT "ticketing_fan_identifiers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_payment_customers"
    ADD CONSTRAINT "ticketing_fan_payment_customers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_profiles"
    ADD CONSTRAINT "ticketing_fan_profiles_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_profiles"
    ADD CONSTRAINT "ticketing_fan_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_fan_profiles"
    ADD CONSTRAINT "ticketing_fan_profiles_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_fans"
    ADD CONSTRAINT "ticketing_fans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_hold_items"
    ADD CONSTRAINT "ticketing_hold_items_hold_id_fkey" FOREIGN KEY ("hold_id") REFERENCES "public"."ticketing_inventory_holds"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_hold_items"
    ADD CONSTRAINT "ticketing_hold_items_inventory_pool_id_fkey" FOREIGN KEY ("inventory_pool_id") REFERENCES "public"."ticketing_inventory_pools"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_hold_items"
    ADD CONSTRAINT "ticketing_hold_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."ticketing_products"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_integration_secrets"
    ADD CONSTRAINT "ticketing_integration_secrets_organization_id_channel_fkey" FOREIGN KEY ("organization_id", "channel") REFERENCES "public"."ticketing_integrations"("organization_id", "channel") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_integrations"
    ADD CONSTRAINT "ticketing_integrations_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_integrations"
    ADD CONSTRAINT "ticketing_integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_access_code_id_fkey" FOREIGN KEY ("access_code_id") REFERENCES "public"."ticketing_promo_codes"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_checkout_auth_user_id_fkey" FOREIGN KEY ("checkout_auth_user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "public"."ticketing_promo_codes"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_inventory_holds"
    ADD CONSTRAINT "ticketing_inventory_holds_tracking_link_id_fkey" FOREIGN KEY ("tracking_link_id") REFERENCES "public"."ticketing_event_links"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_inventory_pools"
    ADD CONSTRAINT "ticketing_inventory_pools_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_pools"
    ADD CONSTRAINT "ticketing_inventory_pools_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_inventory_pool_id_fkey" FOREIGN KEY ("inventory_pool_id") REFERENCES "public"."ticketing_inventory_pools"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_inventory_releases"
    ADD CONSTRAINT "ticketing_inventory_releases_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."ticketing_products"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_manifests"
    ADD CONSTRAINT "ticketing_manifests_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "public"."ticketing_scanner_devices"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_manifests"
    ADD CONSTRAINT "ticketing_manifests_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_order_items"
    ADD CONSTRAINT "ticketing_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_order_items"
    ADD CONSTRAINT "ticketing_order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."ticketing_products"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_order_requests"
    ADD CONSTRAINT "ticketing_order_requests_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_hold_id_fkey" FOREIGN KEY ("hold_id") REFERENCES "public"."ticketing_inventory_holds"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_orders"
    ADD CONSTRAINT "ticketing_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_outbox_jobs"
    ADD CONSTRAINT "ticketing_outbox_jobs_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_outbox_jobs"
    ADD CONSTRAINT "ticketing_outbox_jobs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_outbox_jobs"
    ADD CONSTRAINT "ticketing_outbox_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_payments"
    ADD CONSTRAINT "ticketing_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_payout_accounts"
    ADD CONSTRAINT "ticketing_payout_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_payouts"
    ADD CONSTRAINT "ticketing_payouts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_payouts"
    ADD CONSTRAINT "ticketing_payouts_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_platform_admins"
    ADD CONSTRAINT "ticketing_platform_admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_platform_settings"
    ADD CONSTRAINT "ticketing_platform_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_product_entitlements"
    ADD CONSTRAINT "ticketing_product_entitlements_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "public"."ticketing_entitlements"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_product_entitlements"
    ADD CONSTRAINT "ticketing_product_entitlements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."ticketing_products"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_products"
    ADD CONSTRAINT "ticketing_products_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_products"
    ADD CONSTRAINT "ticketing_products_inventory_pool_id_fkey" FOREIGN KEY ("inventory_pool_id") REFERENCES "public"."ticketing_inventory_pools"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_products"
    ADD CONSTRAINT "ticketing_products_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_promo_codes"
    ADD CONSTRAINT "ticketing_promo_codes_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_promo_codes"
    ADD CONSTRAINT "ticketing_promo_codes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_reconciliation_batches"
    ADD CONSTRAINT "ticketing_reconciliation_batches_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_reconciliation_batches"
    ADD CONSTRAINT "ticketing_reconciliation_batches_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "public"."ticketing_scanner_devices"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_reconciliation_batches"
    ADD CONSTRAINT "ticketing_reconciliation_batches_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "public"."ticketing_payments"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_processed_by_fkey" FOREIGN KEY ("processed_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."ticketing_order_requests"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_refunds"
    ADD CONSTRAINT "ticketing_refunds_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_hold_id_fkey" FOREIGN KEY ("hold_id") REFERENCES "public"."ticketing_inventory_holds"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_inventory_pool_id_fkey" FOREIGN KEY ("inventory_pool_id") REFERENCES "public"."ticketing_inventory_pools"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_reserved_units"
    ADD CONSTRAINT "ticketing_reserved_units_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."ticketing_products"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_saved_audiences"
    ADD CONSTRAINT "ticketing_saved_audiences_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_saved_audiences"
    ADD CONSTRAINT "ticketing_saved_audiences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_saved_audiences"
    ADD CONSTRAINT "ticketing_saved_audiences_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_scan_events"
    ADD CONSTRAINT "ticketing_scan_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_scan_events"
    ADD CONSTRAINT "ticketing_scan_events_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "public"."ticketing_scanner_devices"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_scan_events"
    ADD CONSTRAINT "ticketing_scan_events_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_scan_events"
    ADD CONSTRAINT "ticketing_scan_events_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."ticketing_tickets"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_scanner_devices"
    ADD CONSTRAINT "ticketing_scanner_devices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_scanner_devices"
    ADD CONSTRAINT "ticketing_scanner_devices_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_scanner_devices"
    ADD CONSTRAINT "ticketing_scanner_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_settings"
    ADD CONSTRAINT "ticketing_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_settings"
    ADD CONSTRAINT "ticketing_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_staff_access"
    ADD CONSTRAINT "ticketing_staff_access_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_staff_access"
    ADD CONSTRAINT "ticketing_staff_access_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_staff_access"
    ADD CONSTRAINT "ticketing_staff_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_staff_capabilities"
    ADD CONSTRAINT "ticketing_staff_capabilities_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_staff_capabilities"
    ADD CONSTRAINT "ticketing_staff_capabilities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_staff_capabilities"
    ADD CONSTRAINT "ticketing_staff_capabilities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_ticket_entitlements"
    ADD CONSTRAINT "ticketing_ticket_entitlements_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "public"."ticketing_entitlements"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_ticket_entitlements"
    ADD CONSTRAINT "ticketing_ticket_entitlements_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."ticketing_tickets"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."ticketing_orders"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_tickets"
    ADD CONSTRAINT "ticketing_tickets_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "public"."ticketing_order_items"("id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_tracked_links"
    ADD CONSTRAINT "ticketing_tracked_links_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "public"."ticketing_campaigns"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_tracked_links"
    ADD CONSTRAINT "ticketing_tracked_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_tracked_links"
    ADD CONSTRAINT "ticketing_tracked_links_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "public"."ticketing_campaign_recipients"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_vip_inquiries"
    ADD CONSTRAINT "ticketing_vip_inquiries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_vip_inquiries"
    ADD CONSTRAINT "ticketing_vip_inquiries_fan_id_fkey" FOREIGN KEY ("fan_id") REFERENCES "public"."ticketing_fans"("id") ON DELETE SET NULL;

ALTER TABLE ONLY "public"."ticketing_vip_inquiries"
    ADD CONSTRAINT "ticketing_vip_inquiries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."ticketing_webhook_receipts"
    ADD CONSTRAINT "ticketing_webhook_receipts_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."ticketing_events"("event_id") ON DELETE RESTRICT;

ALTER TABLE ONLY "public"."ticketing_webhook_receipts"
    ADD CONSTRAINT "ticketing_webhook_receipts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE RESTRICT;

ALTER TABLE "public"."ticketing_alerts" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_alerts_staff_read" ON "public"."ticketing_alerts" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text"));

CREATE POLICY "ticketing_assignment_staff_read" ON "public"."ticketing_event_assignments" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR ("user_id" = "auth"."uid"())));

CREATE POLICY "ticketing_audiences_campaign_read" ON "public"."ticketing_saved_audiences" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.campaigns'::"text"));

ALTER TABLE "public"."ticketing_audit_events" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_automation_rules" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_automation_rules_campaign_read" ON "public"."ticketing_automation_rules" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.campaigns'::"text"));

ALTER TABLE "public"."ticketing_automation_runs" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_automation_runs_campaign_read" ON "public"."ticketing_automation_runs" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.campaigns'::"text"));

ALTER TABLE "public"."ticketing_campaign_recipients" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_campaigns" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_campaigns_campaign_read" ON "public"."ticketing_campaigns" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.campaigns'::"text"));

CREATE POLICY "ticketing_capability_owner_read" ON "public"."ticketing_staff_capabilities" FOR SELECT TO "authenticated" USING (("public"."is_org_owner"("organization_id") OR ("user_id" = "auth"."uid"())));

ALTER TABLE "public"."ticketing_consents" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_credential_keys" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_delivery_attempts" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_device_staff_read" ON "public"."ticketing_scanner_devices" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR ("user_id" = "auth"."uid"())));

ALTER TABLE "public"."ticketing_dispatcher_status" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_entitlements" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_entitlements_staff_read" ON "public"."ticketing_entitlements" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_can_scan_event"("event_id")));

ALTER TABLE "public"."ticketing_event_assignments" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_event_links" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_event_links_staff_read" ON "public"."ticketing_event_links" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.campaigns'::"text")));

ALTER TABLE "public"."ticketing_event_page_visits" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_event_policies" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_events" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_events_staff_read" ON "public"."ticketing_events" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.reports'::"text") OR "public"."ticketing_can_scan_event"("event_id")));

ALTER TABLE "public"."ticketing_fan_accounts" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_fan_identifiers" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_fan_payment_customers" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_fan_profiles" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_fan_profiles_crm_read" ON "public"."ticketing_fan_profiles" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.crm'::"text"));

ALTER TABLE "public"."ticketing_fans" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_hold_items" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_hold_items_staff_read" ON "public"."ticketing_hold_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."ticketing_inventory_holds" "h"
  WHERE (("h"."id" = "ticketing_hold_items"."hold_id") AND "public"."ticketing_has_capability"("h"."organization_id", 'ticketing.orders'::"text")))));

CREATE POLICY "ticketing_holds_staff_read" ON "public"."ticketing_inventory_holds" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text"));

ALTER TABLE "public"."ticketing_integration_secrets" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_integrations" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_inventory_holds" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_inventory_pools" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_inventory_releases" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_inventory_staff_read" ON "public"."ticketing_inventory_pools" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text") OR "public"."ticketing_can_scan_event"("event_id")));

ALTER TABLE "public"."ticketing_manifests" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_order_items" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_order_items_read" ON "public"."ticketing_order_items" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."ticketing_orders" "o"
  WHERE (("o"."id" = "ticketing_order_items"."order_id") AND (("o"."auth_user_id" = "auth"."uid"()) OR "public"."ticketing_has_capability"("o"."organization_id", 'ticketing.orders'::"text") OR "public"."ticketing_has_capability"("o"."organization_id", 'ticketing.reports'::"text"))))));

ALTER TABLE "public"."ticketing_order_requests" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_order_requests_read" ON "public"."ticketing_order_requests" FOR SELECT TO "authenticated" USING ((("requested_by" = "auth"."uid"()) OR "public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text")));

ALTER TABLE "public"."ticketing_orders" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_orders_fan_read" ON "public"."ticketing_orders" FOR SELECT TO "authenticated" USING (("auth_user_id" = "auth"."uid"()));

CREATE POLICY "ticketing_orders_staff_read" ON "public"."ticketing_orders" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.reports'::"text")));

ALTER TABLE "public"."ticketing_outbox_jobs" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_payments" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_payout_accounts" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_payout_accounts_finance" ON "public"."ticketing_payout_accounts" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.finance'::"text") OR "public"."ticketing_is_platform_admin"()));

ALTER TABLE "public"."ticketing_payouts" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_payouts_finance" ON "public"."ticketing_payouts" FOR SELECT TO "authenticated" USING (((("scope" = 'organization'::"text") AND "public"."ticketing_has_capability"("organization_id", 'ticketing.finance'::"text")) OR (("scope" = 'platform'::"text") AND "public"."ticketing_is_platform_admin"())));

ALTER TABLE "public"."ticketing_platform_admins" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_platform_admins_self" ON "public"."ticketing_platform_admins" FOR SELECT TO "authenticated" USING (("user_id" = "auth"."uid"()));

ALTER TABLE "public"."ticketing_platform_settings" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_platform_settings_owner" ON "public"."ticketing_platform_settings" FOR SELECT TO "authenticated" USING ("public"."ticketing_is_platform_admin"());

CREATE POLICY "ticketing_policy_manager_read" ON "public"."ticketing_event_policies" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text"));

ALTER TABLE "public"."ticketing_product_entitlements" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_product_entitlements_staff_read" ON "public"."ticketing_product_entitlements" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."ticketing_products" "p"
  WHERE (("p"."id" = "ticketing_product_entitlements"."product_id") AND ("public"."ticketing_has_capability"("p"."organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_can_scan_event"("p"."event_id"))))));

ALTER TABLE "public"."ticketing_products" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_products_staff_read" ON "public"."ticketing_products" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text") OR "public"."ticketing_can_scan_event"("event_id")));

ALTER TABLE "public"."ticketing_promo_codes" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_promos_manager_read" ON "public"."ticketing_promo_codes" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text"));

ALTER TABLE "public"."ticketing_rate_limit_buckets" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_reconciliation_batches" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_reconciliation_read" ON "public"."ticketing_reconciliation_batches" FOR SELECT TO "authenticated" USING ("public"."ticketing_can_scan_event"("event_id"));

ALTER TABLE "public"."ticketing_refunds" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_refunds_staff_read" ON "public"."ticketing_refunds" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."ticketing_orders" "o"
  WHERE (("o"."id" = "ticketing_refunds"."order_id") AND "public"."ticketing_has_capability"("o"."organization_id", 'ticketing.orders'::"text")))));

CREATE POLICY "ticketing_releases_staff_read" ON "public"."ticketing_inventory_releases" FOR SELECT TO "authenticated" USING (("public"."ticketing_has_capability"("organization_id", 'ticketing.manage'::"text") OR "public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text") OR "public"."ticketing_can_scan_event"("event_id")));

ALTER TABLE "public"."ticketing_reserved_units" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_saved_audiences" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_scan_events" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_scanner_devices" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_scans_staff_read" ON "public"."ticketing_scan_events" FOR SELECT TO "authenticated" USING ("public"."ticketing_can_scan_event"("event_id"));

ALTER TABLE "public"."ticketing_settings" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_settings_staff_read" ON "public"."ticketing_settings" FOR SELECT TO "authenticated" USING ("public"."is_org_member"("organization_id"));

ALTER TABLE "public"."ticketing_staff_access" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_staff_access_read" ON "public"."ticketing_staff_access" FOR SELECT TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR "public"."is_org_manager"("organization_id") OR "public"."ticketing_is_platform_admin"()));

ALTER TABLE "public"."ticketing_staff_capabilities" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ticketing_ticket_entitlements" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_ticket_entitlements_read" ON "public"."ticketing_ticket_entitlements" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM ("public"."ticketing_tickets" "t"
     JOIN "public"."ticketing_orders" "o" ON (("o"."id" = "t"."order_id")))
  WHERE (("t"."id" = "ticketing_ticket_entitlements"."ticket_id") AND (("o"."auth_user_id" = "auth"."uid"()) OR "public"."ticketing_has_capability"("o"."organization_id", 'ticketing.orders'::"text"))))));

ALTER TABLE "public"."ticketing_tickets" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_tickets_read" ON "public"."ticketing_tickets" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."ticketing_orders" "o"
  WHERE (("o"."id" = "ticketing_tickets"."order_id") AND (("o"."auth_user_id" = "auth"."uid"()) OR "public"."ticketing_has_capability"("o"."organization_id", 'ticketing.orders'::"text"))))));

ALTER TABLE "public"."ticketing_tracked_links" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_units_staff_read" ON "public"."ticketing_reserved_units" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."ticketing_events" "e"
  WHERE (("e"."event_id" = "ticketing_reserved_units"."event_id") AND "public"."ticketing_has_capability"("e"."organization_id", 'ticketing.manage'::"text")))));

ALTER TABLE "public"."ticketing_vip_inquiries" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ticketing_vip_staff_read" ON "public"."ticketing_vip_inquiries" FOR SELECT TO "authenticated" USING ("public"."ticketing_has_capability"("organization_id", 'ticketing.orders'::"text"));

ALTER TABLE "public"."ticketing_webhook_receipts" ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------------------------
-- 3. EventLink versions of the functions that touched Covert OS, and multi-organization support
-- ---------------------------------------------------------------------------------------------
-- A login can belong to many organizations. Staff screens pass the organization they are
-- working in (p_org); when it is left out, the first organization the person can open is used,
-- the same rule Covert Tickets used, so older callers and edge functions keep working.

create or replace function public.get_ticketing_schema_version()
returns integer language sql stable security definer set search_path = public as $$ select 20 $$;

-- The organization a staff call works in: p_org when the caller can open it, otherwise
-- (p_org left out) the first organization they can open.
create or replace function public.ticketing_home_org(p_org uuid default null)
returns uuid language sql stable security definer set search_path = public as $$
  select case
    when p_org is not null then
      case when public.ticketing_access_level(p_org) <> 'none' then p_org end
    else (select s.organization_id from public.ticketing_settings s
           where public.ticketing_access_level(s.organization_id) <> 'none'
           order by (public.current_org_role(s.organization_id) is null), s.created_at
           limit 1)
  end
$$;

create or replace function public.ticketing_finance_org(p_org uuid default null)
returns uuid language sql stable security definer set search_path = public as $$
  select case
    when p_org is not null then
      case when public.ticketing_has_capability(p_org, 'ticketing.finance') then p_org end
    else (select s.organization_id from public.ticketing_settings s
           where public.ticketing_has_capability(s.organization_id, 'ticketing.finance')
           order by (public.current_org_role(s.organization_id) is null), s.created_at
           limit 1)
  end
$$;

create or replace function public.ticketing_my_access(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid; level text; o public.organizations%rowtype;
begin
  org := public.ticketing_home_org(p_org);
  level := case when org is null then
             case when public.ticketing_is_platform_admin() then 'owner' else 'none' end
           else public.ticketing_access_level(org) end;
  select * into o from public.organizations where id = org;
  return jsonb_build_object(
    'organizationId', org,
    'organization', case when o.id is null then null
                    else jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logoUrl', o.logo_url) end,
    'level', case when level = 'event_door' then 'door' else level end,
    'doorScope', case level when 'door' then 'all' when 'event_door' then 'events' else null end,
    'platformOwner', public.ticketing_is_platform_admin(),
    'canManageTeam', level in ('owner', 'manager'),
    'finance', level in ('owner', 'manager', 'full'),
    'doorOnly', level in ('door', 'event_door'));
end $$;

-- Every organization the signed-in person belongs to, for the organization switcher.
create or replace function public.ticketing_my_orgs()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'name', o.name, 'slug', o.slug, 'logoUrl', o.logo_url,
           'role', m.role,
           'level', case public.ticketing_access_level(o.id) when 'event_door' then 'door'
                    else public.ticketing_access_level(o.id) end)
           order by m.created_at), '[]'::jsonb)
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id
   where m.user_id = auth.uid() and m.active and m.status = 'active'
$$;

-- Page addresses no organization may take (they are app routes or would confuse fans).
create or replace function public.organization_slug_reserved(p_slug text)
returns boolean language sql immutable set search_path = public as $$
  select lower(coalesce(p_slug, '')) = any (array[
    'about','account','admin','api','app','apps','assets','auth','billing','blog','checkout',
    'contact','dashboard','docs','e','event','eventlink','events','explore','faq','fan','fans',
    'favicon','help','home','icons','legal','login','logout','manifest','me','new','offline',
    'order','orders','organizer','organizers','pass','passes','pricing','privacy','profile','register','robots',
    'scan','scanner','security','settings','signin','signup','start','static','status','support',
    'sw','team','terms','ticket','tickets','wallet','www'])
$$;

create or replace function public.organization_slug_available(p_slug text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_slug, '') ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
     and char_length(p_slug) between 3 and 48
     and not public.organization_slug_reserved(p_slug)
     and not exists (select 1 from public.organizations o where o.slug = p_slug)
$$;

-- Self-serve signup: any signed-in person can start an organization and becomes its owner.
create or replace function public.create_organization(p_name text, p_slug text, p_logo_url text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); clean_name text := trim(coalesce(p_name, ''));
        clean_slug text := lower(trim(coalesce(p_slug, ''))); org uuid;
begin
  if me is null then raise exception 'Sign in to create an organization' using errcode = '28000'; end if;
  if char_length(clean_name) not between 1 and 160 then
    raise exception 'Give your organization a name (up to 160 characters)' using errcode = '22023';
  end if;
  if clean_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(clean_slug) not between 3 and 48 then
    raise exception 'Your page address needs 3 to 48 letters, numbers or dashes' using errcode = '22023';
  end if;
  if public.organization_slug_reserved(clean_slug) then
    raise exception 'That page address is reserved. Try another one.' using errcode = '22023';
  end if;
  if p_logo_url is not null and (char_length(p_logo_url) > 1000 or p_logo_url !~ '^https://') then
    raise exception 'Use an https link for the logo' using errcode = '22023';
  end if;
  if (select count(*) from public.organization_memberships m
       where m.user_id = me and m.role = 'owner_admin') >= 10 then
    raise exception 'You can own up to 10 organizations' using errcode = '54000';
  end if;
  -- Serialise signups by the same person so the limit above holds.
  perform pg_advisory_xact_lock(hashtextextended('create_organization:' || me::text, 0));
  begin
    insert into public.organizations (name, slug, logo_url)
    values (clean_name, clean_slug, nullif(trim(p_logo_url), ''))
    returning id into org;
  exception when unique_violation then
    raise exception 'That page address is taken. Try another one.' using errcode = '23505';
  end;
  insert into public.organization_memberships (organization_id, user_id, role, active, status)
  values (org, me, 'owner_admin', true, 'active');
  insert into public.ticketing_audit_events (organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (org, me, 'organization.created', 'organizations', org::text, jsonb_build_object('slug', clean_slug));
  return jsonb_build_object('id', org, 'name', clean_name, 'slug', clean_slug);
end $$;

-- Owners rename their organization, change its page address or logo.
create or replace function public.update_organization(p_org uuid, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.organizations%rowtype; v text;
begin
  if not (public.is_org_owner(p_org) or public.ticketing_is_platform_admin()) then
    raise exception 'Only the owner can change the organization' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'Invalid changes' using errcode = '22023'; end if;
  select * into o from public.organizations where id = p_org for update;
  if o.id is null then raise exception 'Organization not found' using errcode = 'P0002'; end if;
  if p_changes ? 'name' then
    v := trim(coalesce(p_changes ->> 'name', ''));
    if char_length(v) not between 1 and 160 then
      raise exception 'Give your organization a name (up to 160 characters)' using errcode = '22023';
    end if;
    o.name := v;
  end if;
  if p_changes ? 'slug' then
    v := lower(trim(coalesce(p_changes ->> 'slug', '')));
    if v <> o.slug and not public.organization_slug_available(v) then
      raise exception 'That page address is not available. Try another one.' using errcode = '22023';
    end if;
    o.slug := v;
  end if;
  if p_changes ? 'logoUrl' then
    v := nullif(trim(coalesce(p_changes ->> 'logoUrl', '')), '');
    if v is not null and (char_length(v) > 1000 or v !~ '^https://') then
      raise exception 'Use an https link for the logo' using errcode = '22023';
    end if;
    o.logo_url := v;
  end if;
  update public.organizations set name = o.name, slug = o.slug, logo_url = o.logo_url where id = p_org;
  return jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logoUrl', o.logo_url);
end $$;

-- A promoter's public page header (its events come from ticketing_public_catalog).
create or replace function public.ticketing_public_organization(p_org_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logoUrl', o.logo_url,
                            'contactEmail', ts.public_contact_email)
    from public.organizations o
    left join public.ticketing_settings ts on ts.organization_id = o.id
   where o.slug = lower(trim(coalesce(p_org_slug, '')))
$$;

-- The fan wallet: public details of every event the signed-in person has orders for, from any
-- organization (each promoter's page only lists its own events).
create or replace function public.ticketing_fan_events()
returns table(event_id text, public_slug text, name text, event_type text, event_date text, venue text,
              city text, timezone text, doors_time text, show_time text, artwork_url text, description text,
              organization_name text, organization_slug text)
language sql stable security definer set search_path = public as $$
  select te.event_id, te.public_slug, ev.data->>'name', ev.data->>'type', ev.data->>'date',
         ev.data->>'venue', ev.data->>'city', ev.data->>'timezone', ev.data#>>'{brief,doors}',
         ev.data#>>'{brief,showStart}', te.artwork_url, te.public_description, o.name, o.slug
    from public.ticketing_events te
    join public.events ev on ev.id = te.event_id
    join public.organizations o on o.id = te.organization_id
   where auth.uid() is not null
     and exists (select 1 from public.ticketing_orders x where x.event_id = te.event_id and x.auth_user_id = auth.uid())
   order by left(ev.data->>'date', 10) desc nulls last, te.event_id
$$;

-- Accepts every valid invitation waiting for the signed-in person's email, then returns the
-- organization they work in (p_org when given and they belong to it).
create or replace function public.accept_team_invitation(p_org uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); my_email text; result uuid;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select lower(u.email::text) into my_email from auth.users u where u.id = uid;

  with valid as (
    select distinct i.organization_id from public.invitations i
     where lower(i.email::text) = my_email and i.accepted_at is null and i.revoked_at is null
       and i.expires_at > now()
  ), activated as (
    update public.organization_memberships m
       set status = 'active', active = true, updated_at = now()
      from valid
     where m.organization_id = valid.organization_id and m.user_id = uid
       and m.status = 'pending' and m.active = false and m.invited_by is not null
    returning m.organization_id
  )
  update public.invitations i set accepted_at = coalesce(i.accepted_at, now())
    from activated
   where i.organization_id = activated.organization_id and lower(i.email::text) = my_email
     and i.accepted_at is null and i.revoked_at is null;

  select m.organization_id into result from public.organization_memberships m
   where m.user_id = uid and m.status = 'active' and m.active
   order by (m.organization_id = p_org) desc nulls last, m.created_at
   limit 1;
  if result is null then raise exception 'No valid pending invitation' using errcode = '42501'; end if;
  return result;
end $$;

-- The login for an email, so Team & access can add someone who already uses EventLink
-- (edge functions only).
create or replace function public.auth_user_id_for_email(p_email text)
returns uuid language sql stable security definer set search_path = public as $$
  select u.id from auth.users u where lower(u.email::text) = lower(trim(coalesce(p_email, ''))) limit 1
$$;

-- Flyers are stored as <organization id>/<file> in the public event-flyers bucket.
create or replace function public.storage_flyer_org(object_name text)
returns uuid language plpgsql stable security definer set search_path = public, storage as $$
declare parts text[];
begin
  parts := storage.foldername(object_name);
  if coalesce(array_length(parts, 1), 0) < 1 then return null; end if;
  return parts[1]::uuid;
exception when invalid_text_representation then return null;
end $$;

-- Event types EventLink offers. Anything else is saved as General.
create or replace function public.ticketing_event_types()
returns text[] language sql immutable set search_path = public as $$
  select array['Concert','Nightlife','Festival','Sports','Comedy','Conference','Pop-up','General']
$$;

-- Creates an event (details in events.data) for the organization; the insert trigger adds its
-- ticketing_events row. Crew, tasks and checklists from Covert Tickets' wizard are not used.
create or replace function public.ticketing_create_event(p_draft jsonb, p_org uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $_$
declare
  me uuid := auth.uid(); org uuid; actor_name text;
  alphabet constant text := '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_id text; v_name text; v_type text; v_venue text; v_city text; v_date text; v_tz text;
  v_venue_id uuid; v_brief jsonb := '{}'::jsonb; v_now text; doc jsonb; field text; t text; i integer;
begin
  org := public.ticketing_home_org(p_org);
  if org is null or public.ticketing_access_level(org) not in ('owner', 'manager') then
    raise exception 'Only managers can create events' using errcode = '42501';
  end if;
  if jsonb_typeof(p_draft) is distinct from 'object' then raise exception 'Invalid event' using errcode = '22023'; end if;

  v_name := trim(coalesce(p_draft ->> 'name', ''));
  if char_length(v_name) not between 1 and 200 then
    raise exception 'Give the event a name (up to 200 characters)' using errcode = '22023';
  end if;
  v_type := coalesce(nullif(p_draft ->> 'type', ''), 'General');
  if not (v_type = any (public.ticketing_event_types())) then v_type := 'General'; end if;
  v_venue := left(trim(coalesce(p_draft ->> 'venue', '')), 200);
  v_city := left(trim(coalesce(p_draft ->> 'city', '')), 160);
  v_date := trim(coalesce(p_draft ->> 'date', ''));
  if v_date <> '' and (v_date !~ '^\d{4}-\d{2}-\d{2}$' or to_date(v_date, 'YYYY-MM-DD')::text <> v_date) then
    raise exception 'Use a real date' using errcode = '22023';
  end if;
  v_tz := trim(coalesce(p_draft ->> 'timezone', ''));
  if v_tz !~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2}$' then v_tz := 'America/New_York'; end if;

  -- Key times (24-hour "HH:mm").
  foreach field in array array['doors', 'showStart', 'curfew'] loop
    t := trim(coalesce(p_draft #>> array['brief', field], ''));
    if t <> '' then
      if t !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'Use a real time for %', field using errcode = '22023'; end if;
      v_brief := v_brief || jsonb_build_object(field, t);
    end if;
  end loop;

  -- A saved venue must belong to this organization; a typed one is saved when asked to.
  if nullif(p_draft ->> 'venueId', '') is not null then
    select v.id into v_venue_id from public.venues v
     where v.organization_id = org and v.id::text = p_draft ->> 'venueId';
    if v_venue_id is null then raise exception 'That venue is not in your venues' using errcode = '22023'; end if;
  elsif coalesce((p_draft ->> 'saveVenue')::boolean, false) and v_venue <> ''
        and trim(split_part(v_city, ',', 1)) <> '' then
    -- "Atlanta, GA" is saved as city Atlanta, region GA.
    insert into public.venues (organization_id, name, city, region, created_by)
    values (org, v_venue, trim(split_part(v_city, ',', 1)),
            left(trim(substr(v_city, char_length(split_part(v_city, ',', 1)) + 2)), 80), me)
    on conflict do nothing;
    select v.id into v_venue_id from public.venues v
     where v.organization_id = org and lower(v.name) = lower(v_venue)
       and lower(v.city) = lower(trim(split_part(v_city, ',', 1)));
  end if;

  -- A random id like EV-7K3M9Q2B.
  loop
    v_id := 'EV-';
    for i in 1..8 loop v_id := v_id || substr(alphabet, 1 + floor(random() * 34)::integer, 1); end loop;
    exit when not exists (select 1 from public.events e where e.id = v_id);
  end loop;

  v_now := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  select coalesce(nullif(p.display_name, ''), 'Team member') into actor_name from public.profiles p where p.user_id = me;
  doc := jsonb_build_object(
    'id', v_id, 'name', v_name, 'type', v_type, 'venue', v_venue, 'venueId', v_venue_id, 'city', v_city,
    'timezone', v_tz, 'brief', v_brief, 'date', v_date, 'operationalStatus', 'draft', 'version', 0,
    'updates', jsonb_build_array(jsonb_build_object(
      'id', 'upd_' || substr(md5(random()::text || clock_timestamp()::text), 1, 7), 'at', v_now, 'actorId', me,
      'actor', coalesce(actor_name, 'Team member'), 'kind', 'event', 'message', 'Event created')));

  insert into public.events (id, organization_id, data, version, updated_by)
  values (v_id, org, doc, 0, me);
  return jsonb_build_object('eventId', v_id);
end $_$;

-- What the event screen offers: the organization's venues and team (readiness and crew
-- contacts are Covert OS features and stay empty).
create or replace function public.ticketing_event_wizard_options(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid;
begin
  org := public.ticketing_home_org(p_org);
  if org is null or public.ticketing_access_level(org) not in ('owner', 'manager') then
    raise exception 'Only managers can create events' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'eventTypes', to_jsonb(public.ticketing_event_types()),
    'readiness', '{}'::jsonb,
    'contacts', '[]'::jsonb,
    'team', coalesce((
      select jsonb_agg(jsonb_build_object('userId', m.user_id,
               'name', coalesce(nullif(p.display_name, ''), 'Team member'),
               'title', coalesce(p.title, ''), 'role', m.role) order by p.display_name)
        from public.organization_memberships m
        left join public.profiles p on p.user_id = m.user_id
       where m.organization_id = org and m.active and m.status = 'active'), '[]'::jsonb),
    'venues', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name,
               'city', case when v.region <> '' then v.city || ', ' || v.region else v.city end)
               order by v.city, v.name)
        from public.venues v where v.organization_id = org), '[]'::jsonb));
end $$;

create or replace function public.ticketing_update_event_basics(p_event text, p_basics jsonb)
returns jsonb language plpgsql security definer set search_path = public as $_$
declare me uuid := auth.uid(); w public.events%rowtype; doc jsonb; v text;
begin
  if jsonb_typeof(p_basics) is distinct from 'object' then raise exception 'Invalid event' using errcode = '22023'; end if;
  select * into w from public.events where id = p_event for update;
  if w.id is null or w.id like 'general-%' then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if public.ticketing_access_level(w.organization_id) not in ('owner', 'manager') then
    raise exception 'Only managers can change event details' using errcode = '42501';
  end if;
  doc := w.data;
  if p_basics ? 'name' then
    v := trim(coalesce(p_basics ->> 'name', ''));
    if char_length(v) not between 1 and 200 then
      raise exception 'Give the event a name (up to 200 characters)' using errcode = '22023';
    end if;
    doc := jsonb_set(doc, '{name}', to_jsonb(v));
  end if;
  if p_basics ? 'type' then
    v := coalesce(nullif(p_basics ->> 'type', ''), 'General');
    if not (v = any (public.ticketing_event_types())) then raise exception 'Unknown event type' using errcode = '22023'; end if;
    doc := jsonb_set(doc, '{type}', to_jsonb(v));
  end if;
  if p_basics ? 'date' then
    v := trim(coalesce(p_basics ->> 'date', ''));
    if v <> '' and (v !~ '^\d{4}-\d{2}-\d{2}$' or to_date(v, 'YYYY-MM-DD')::text <> v) then
      raise exception 'Use a real date' using errcode = '22023';
    end if;
    doc := jsonb_set(doc, '{date}', to_jsonb(v));
  end if;
  if p_basics ? 'venue' then
    v := left(trim(coalesce(p_basics ->> 'venue', '')), 200);
    if v is distinct from coalesce(doc ->> 'venue', '') then
      -- A typed venue isn't the saved venue it replaced.
      doc := jsonb_set(jsonb_set(doc, '{venue}', to_jsonb(v)), '{venueId}', 'null'::jsonb);
    end if;
  end if;
  if p_basics ? 'city' then
    doc := jsonb_set(doc, '{city}', to_jsonb(left(trim(coalesce(p_basics ->> 'city', '')), 160)));
  end if;
  if p_basics ? 'timezone' then
    v := trim(coalesce(p_basics ->> 'timezone', ''));
    if v ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2}$' then doc := jsonb_set(doc, '{timezone}', to_jsonb(v)); end if;
  end if;
  foreach v in array array['doors', 'showStart'] loop
    if p_basics ? v then
      if trim(coalesce(p_basics ->> v, '')) <> '' and trim(p_basics ->> v) !~ '^([01]\d|2[0-3]):[0-5]\d$' then
        raise exception 'Use a real % time', case v when 'doors' then 'doors' else 'show' end using errcode = '22023';
      end if;
      doc := jsonb_set(doc, '{brief}', coalesce(doc -> 'brief', '{}'::jsonb) || jsonb_build_object(v, trim(coalesce(p_basics ->> v, ''))));
    end if;
  end loop;
  if doc is not distinct from w.data then
    return jsonb_build_object('eventId', p_event, 'version', w.version, 'changed', false);
  end if;
  doc := jsonb_set(doc, '{version}', to_jsonb(w.version + 1));
  update public.events set data = doc, version = w.version + 1, updated_by = me, updated_at = now()
   where id = p_event;
  return jsonb_build_object('eventId', p_event, 'version', w.version + 1, 'changed', true);
end $_$;

revoke all on function public.get_ticketing_schema_version() from public, anon;
grant execute on function public.get_ticketing_schema_version() to authenticated, service_role;
revoke all on function public.ticketing_home_org(uuid) from public, anon;
grant execute on function public.ticketing_home_org(uuid) to authenticated, service_role;
revoke all on function public.ticketing_finance_org(uuid) from public, anon;
grant execute on function public.ticketing_finance_org(uuid) to authenticated, service_role;
revoke all on function public.ticketing_my_access(uuid) from public, anon;
grant execute on function public.ticketing_my_access(uuid) to authenticated, service_role;
revoke all on function public.ticketing_my_orgs() from public, anon;
grant execute on function public.ticketing_my_orgs() to authenticated, service_role;
revoke all on function public.organization_slug_reserved(text) from public, anon, authenticated;
grant execute on function public.organization_slug_reserved(text) to service_role;
revoke all on function public.organization_slug_available(text) from public;
grant execute on function public.organization_slug_available(text) to anon, authenticated, service_role;
revoke all on function public.create_organization(text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text) to authenticated, service_role;
revoke all on function public.update_organization(uuid, jsonb) from public, anon;
grant execute on function public.update_organization(uuid, jsonb) to authenticated, service_role;
revoke all on function public.ticketing_public_organization(text) from public;
grant execute on function public.ticketing_public_organization(text) to anon, authenticated, service_role;
revoke all on function public.accept_team_invitation(uuid) from public, anon;
grant execute on function public.accept_team_invitation(uuid) to authenticated, service_role;
revoke all on function public.storage_flyer_org(text) from public, anon;
grant execute on function public.storage_flyer_org(text) to authenticated, service_role;
revoke all on function public.ticketing_event_types() from public;
grant execute on function public.ticketing_event_types() to anon, authenticated, service_role;
revoke all on function public.ticketing_create_event(jsonb, uuid) from public, anon;
grant execute on function public.ticketing_create_event(jsonb, uuid) to authenticated, service_role;
revoke all on function public.ticketing_event_wizard_options(uuid) from public, anon;
grant execute on function public.ticketing_event_wizard_options(uuid) to authenticated, service_role;
revoke all on function public.ticketing_update_event_basics(text, jsonb) from public, anon;
grant execute on function public.ticketing_update_event_basics(text, jsonb) to authenticated, service_role;
revoke all on function public.auth_user_id_for_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_for_email(text) to service_role;
revoke all on function public.ticketing_fan_events() from public, anon;
grant execute on function public.ticketing_fan_events() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Core access rules (need the ticketing functions above)
-- ---------------------------------------------------------------------------------------------

-- Access. Writes that matter go through security-definer functions; these policies are the floor.
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.profiles enable row level security;
alter table public.venues enable row level security;
alter table public.events enable row level security;

create policy organizations_read on public.organizations for select to authenticated
  using (public.is_org_member(id) or public.ticketing_is_platform_admin());
create policy organizations_update on public.organizations for update to authenticated
  using (public.is_org_owner(id)) with check (public.is_org_owner(id));

create policy memberships_read on public.organization_memberships for select to authenticated
  using (public.is_org_member(organization_id) or user_id = auth.uid());
create policy memberships_manage on public.organization_memberships to authenticated
  using (public.is_org_owner(organization_id)) with check (public.is_org_owner(organization_id));

create policy invitations_manage on public.invitations to authenticated
  using (public.is_org_owner(organization_id))
  with check (public.is_org_owner(organization_id) and invited_by = auth.uid());

create policy profiles_read_self_or_colleague on public.profiles for select to authenticated
  using (user_id = auth.uid() or exists (
    select 1 from public.organization_memberships mine
      join public.organization_memberships theirs on theirs.organization_id = mine.organization_id
     where mine.user_id = auth.uid() and mine.active and theirs.user_id = profiles.user_id));
create policy profiles_insert_self on public.profiles for insert to authenticated
  with check (user_id = auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy venues_read on public.venues for select to authenticated
  using (public.is_org_member(organization_id));
create policy venues_write on public.venues to authenticated
  using (public.is_org_manager(organization_id)) with check (public.is_org_manager(organization_id));

-- Anyone with ticketing access to the organization (door staff included) reads its events;
-- managers and the platform owner change them.
create policy events_read on public.events for select to authenticated
  using (public.ticketing_access_level(organization_id) <> 'none');
create policy events_write on public.events to authenticated
  using (public.ticketing_access_level(organization_id) in ('owner', 'manager'))
  with check (public.ticketing_access_level(organization_id) in ('owner', 'manager'));

-- ---------------------------------------------------------------------------------------------
-- 5. Storage, realtime and scheduled jobs
-- ---------------------------------------------------------------------------------------------

-- Event flyers and organization logos: public images under <organization id>/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-flyers', 'event-flyers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy event_flyers_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'event-flyers' and public.storage_flyer_org(name) is not null
              and public.ticketing_has_capability(public.storage_flyer_org(name), 'ticketing.manage'));
create policy event_flyers_update on storage.objects for update to authenticated
  using (bucket_id = 'event-flyers' and public.storage_flyer_org(name) is not null
         and public.ticketing_has_capability(public.storage_flyer_org(name), 'ticketing.manage'));
create policy event_flyers_delete on storage.objects for delete to authenticated
  using (bucket_id = 'event-flyers' and public.storage_flyer_org(name) is not null
         and public.ticketing_has_capability(public.storage_flyer_org(name), 'ticketing.manage'));

-- Private realtime broadcast for live door counts: ticketing:event:<event id>.
create policy ticketing_private_broadcast_read on realtime.messages for select to authenticated
  using (
    (extension = 'broadcast' and split_part(realtime.topic(), ':', 1) = 'ticketing'
     and split_part(realtime.topic(), ':', 2) = 'event'
     and public.ticketing_can_scan_event(split_part(realtime.topic(), ':', 3)))
    or
    (extension = 'broadcast' and split_part(realtime.topic(), ':', 1) = 'ticketing'
     and split_part(realtime.topic(), ':', 2) = 'event'
     and exists (select 1 from public.ticketing_events e
                  where e.event_id = split_part(realtime.topic(), ':', 3)
                    and (public.ticketing_has_capability(e.organization_id, 'ticketing.manage')
                         or public.ticketing_has_capability(e.organization_id, 'ticketing.orders')
                         or public.ticketing_has_capability(e.organization_id, 'ticketing.reports')))));

-- Every-minute maintenance (expired holds, alerts, campaigns).
do $$
declare job record;
begin
  for job in select jobid from cron.job where jobname = 'ticketing-maintenance' loop
    perform cron.unschedule(job.jobid);
  end loop;
  perform cron.schedule('ticketing-maintenance', '* * * * *', 'select public.ticketing_run_maintenance();');
end $$;

-- Message delivery (calls the ticketing-outbox edge function every minute) is scheduled once the
-- Vault secret 'ticketing_outbox_url' exists: run  select public.ticketing_schedule_outbox_dispatch();
do $$ begin raise notice 'ticketing delivery: %', public.ticketing_schedule_outbox_dispatch(); end $$;

-- ---------------------------------------------------------------------------------------------
-- 6. Privileges
-- ---------------------------------------------------------------------------------------------
-- New objects in this project are granted to anon and authenticated by default. Start from
-- nothing, then grant exactly what Covert Tickets granted (plus EventLink's own objects), so no
-- internal function or table is reachable by the public API by accident.
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant select, update on public.organizations to authenticated;
grant select, insert, update, delete on public.organization_memberships to authenticated;
grant select, insert, update, delete on public.invitations to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.venues to authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant all on public.organizations, public.organization_memberships, public.invitations,
  public.profiles, public.venues, public.events to service_role;

grant execute on function public.current_org_role(uuid) to authenticated, service_role;
grant execute on function public.is_org_member(uuid) to authenticated, service_role;
grant execute on function public.is_org_manager(uuid) to authenticated, service_role;
grant execute on function public.is_org_owner(uuid) to authenticated, service_role;

-- Ticketing grants, as in Covert Tickets.

REVOKE ALL ON FUNCTION "public"."ticketing_accept_scan"("p_event" "text", "p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone, "p_offline" boolean) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_accept_scan"("p_event" "text", "p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone, "p_offline" boolean) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_access_level"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_access_level"("p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_access_level"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_actor_can_scan"("p_event" "text", "p_actor" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_actor_can_scan"("p_event" "text", "p_actor" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_apply_dispute"("p_provider" "text", "p_payment_ref" "text", "p_outcome" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_apply_dispute"("p_provider" "text", "p_payment_ref" "text", "p_outcome" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_apply_refund_result"("p_refund" "uuid", "p_status" "text", "p_provider_reference" "text", "p_failure" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_apply_refund_result"("p_refund" "uuid", "p_status" "text", "p_provider_reference" "text", "p_failure" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_attach_checkout_session"("p_hold" "uuid", "p_session" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_attach_checkout_session"("p_hold" "uuid", "p_session" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_attach_hold_link"("p_hold" "uuid", "p_ref" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_attach_hold_link"("p_hold" "uuid", "p_ref" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_begin_automation_run"("p_run" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_begin_automation_run"("p_run" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_broadcast_change"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_broadcast_change"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_campaign_dispatch_batch"("p_campaign" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_campaign_dispatch_batch"("p_campaign" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_can_handle_order"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_can_handle_order"("p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_can_handle_order"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_can_scan_event"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_can_scan_event"("p_event" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_can_scan_event"("p_event" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_cancel_campaign"("p_campaign" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_cancel_campaign"("p_campaign" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_cancel_campaign"("p_campaign" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_claim_order"("p_token" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_claim_order"("p_token" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_claim_order"("p_token" "text") TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_outbox_jobs" TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_claim_outbox"("p_limit" integer) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_claim_outbox"("p_limit" integer) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_consent_granted"("p_fan" "uuid", "p_channel" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_consent_granted"("p_fan" "uuid", "p_channel" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_consume_rate_limit"("p_scope_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_consume_rate_limit"("p_scope_hash" "text", "p_max_requests" integer, "p_window_seconds" integer) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_create_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_ticket_ids" "uuid"[], "p_refund_fees" boolean, "p_reason" "text", "p_idempotency_key" "text", "p_request" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_create_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_ticket_ids" "uuid"[], "p_refund_fees" boolean, "p_reason" "text", "p_idempotency_key" "text", "p_request" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_create_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_ticket_ids" "uuid"[], "p_refund_fees" boolean, "p_reason" "text", "p_idempotency_key" "text", "p_request" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_delete_automation"("p_rule" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_delete_automation"("p_rule" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_delete_automation"("p_rule" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_delivery_health"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_delivery_health"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_dispatch_token_valid"("p_token" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_dispatch_token_valid"("p_token" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_emit_automation"("p_organization" "uuid", "p_event" "text", "p_trigger" "text", "p_trigger_ref" "text", "p_context" "jsonb") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_emit_automation"("p_organization" "uuid", "p_event" "text", "p_trigger" "text", "p_trigger_ref" "text", "p_context" "jsonb") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_enable_sales_on_publish"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_enable_sales_on_publish"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_enforce_hold_release"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_enforce_hold_release"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_enforce_order_release"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_enforce_order_release"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_event_change_automation"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_event_change_automation"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_event_link_stats"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_event_link_stats"("p_event" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_event_link_stats"("p_event" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_event_page_visit_counts"("p_events" "text"[]) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_event_page_visit_counts"("p_events" "text"[]) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_event_page_visit_counts"("p_events" "text"[]) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_event_status_automation"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_event_status_automation"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_event_times"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_event_times"("p_event" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_expire_holds"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_expire_holds"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_finalize_free_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_finalize_free_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_finalize_paid_order"("p_hold" "uuid", "p_provider" "text", "p_provider_reference" "text", "p_charge_ref" "text", "p_amount_minor" bigint, "p_currency" "text", "p_application_fee_minor" bigint, "p_destination" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_finalize_paid_order"("p_hold" "uuid", "p_provider" "text", "p_provider_reference" "text", "p_charge_ref" "text", "p_amount_minor" bigint, "p_currency" "text", "p_application_fee_minor" bigint, "p_destination" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_finance_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_event" "text", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_finance_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_event" "text", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_finance_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_event" "text", "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_finish_automation_run"("p_run" "uuid", "p_delivered" integer, "p_failed" integer, "p_error" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_finish_automation_run"("p_run" "uuid", "p_delivered" integer, "p_failed" integer, "p_error" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_has_capability"("p_org" "uuid", "p_capability" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_has_capability"("p_org" "uuid", "p_capability" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_has_capability"("p_org" "uuid", "p_capability" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_hold_fee"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_hold_fee"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_integration_credentials"("p_org" "uuid", "p_channel" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_integration_credentials"("p_org" "uuid", "p_channel" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_is_platform_admin"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_is_platform_admin"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_is_platform_admin"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_issue_staff_order"("p_event" "text", "p_product" "uuid", "p_quantity" integer, "p_customer" "jsonb", "p_unit_price_minor" bigint, "p_is_comp" boolean, "p_idempotency_key" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_issue_staff_order"("p_event" "text", "p_product" "uuid", "p_quantity" integer, "p_customer" "jsonb", "p_unit_price_minor" bigint, "p_is_comp" boolean, "p_idempotency_key" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_issue_staff_order"("p_event" "text", "p_product" "uuid", "p_quantity" integer, "p_customer" "jsonb", "p_unit_price_minor" bigint, "p_is_comp" boolean, "p_idempotency_key" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_list_integrations"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_list_integrations"("p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_list_integrations"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_list_team"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_list_team"("p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_list_team"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_mark_refund_processing"("p_refund" "uuid", "p_provider_reference" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_mark_refund_processing"("p_refund" "uuid", "p_provider_reference" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_materialize_due_campaigns"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_materialize_due_campaigns"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_materialize_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid", "p_payment_status" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_materialize_order"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid", "p_payment_status" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_member_access_level"("p_org" "uuid", "p_actor" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_member_access_level"("p_org" "uuid", "p_actor" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_message_variables"("p_fan" "uuid", "p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_message_variables"("p_fan" "uuid", "p_event" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_note_dispatch"("p_claimed" integer, "p_succeeded" integer, "p_failed" integer, "p_error" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_note_dispatch"("p_claimed" integer, "p_succeeded" integer, "p_failed" integer, "p_error" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_note_integration"("p_org" "uuid", "p_channel" "text", "p_ok" boolean, "p_error" "text", "p_test" boolean) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_note_integration"("p_org" "uuid", "p_channel" "text", "p_ok" boolean, "p_error" "text", "p_test" boolean) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_operational_status"("p_event" "text", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_operational_status"("p_event" "text", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_operational_status"("p_event" "text", "p_org" "uuid") TO "service_role";

GRANT ALL ON FUNCTION "public"."ticketing_order_counts_as_sale"("p_status" "text", "p_payment" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_order_counts_as_sale"("p_status" "text", "p_payment" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_order_counts_as_sale"("p_status" "text", "p_payment" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_order_details"("p_order" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_order_details"("p_order" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_order_details"("p_order" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_order_sources"("p_orders" "uuid"[]) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_order_sources"("p_orders" "uuid"[]) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_order_sources"("p_orders" "uuid"[]) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_orders_automation"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_orders_automation"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_paid_checkout_status"("p_session" "text", "p_idempotency_key" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_paid_checkout_status"("p_session" "text", "p_idempotency_key" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_pause_material_change"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_pause_material_change"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_platform_fee_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_platform_fee_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_platform_fee_summary"("p_from" timestamp with time zone, "p_to" timestamp with time zone) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_platform_overview"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_platform_overview"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_platform_overview"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_prepare_new_member"("p_org" "uuid", "p_user" "uuid", "p_actor" "uuid", "p_level" "text", "p_events" "text"[]) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_prepare_new_member"("p_org" "uuid", "p_user" "uuid", "p_actor" "uuid", "p_level" "text", "p_events" "text"[]) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_prepare_paid_checkout"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_prepare_paid_checkout"("p_hold" "uuid", "p_customer" "jsonb", "p_idempotency_key" "text", "p_auth_user_id" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_preview_audience"("p_definition" "jsonb", "p_channel" "text", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_preview_audience"("p_definition" "jsonb", "p_channel" "text", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_preview_audience"("p_definition" "jsonb", "p_channel" "text", "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_public_archive"("p_slug" "text", "p_org_slug" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_public_archive"("p_slug" "text", "p_org_slug" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_public_archive"("p_slug" "text", "p_org_slug" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_public_archive"("p_slug" "text", "p_org_slug" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_public_catalog"("p_slug" "text", "p_org_slug" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_public_catalog"("p_slug" "text", "p_org_slug" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_public_catalog"("p_slug" "text", "p_org_slug" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_public_catalog"("p_slug" "text", "p_org_slug" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_public_catalog_with_access"("p_slug" "text", "p_access_code" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_public_catalog_with_access"("p_slug" "text", "p_access_code" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_public_contact"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_public_contact"("p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_public_contact"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_public_event_details"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_public_event_details"("p_event" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_public_event_details"("p_event" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_public_event_details"("p_event" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_public_fee_config"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_public_fee_config"("p_event" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_public_fee_config"("p_event" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_public_fee_config"("p_event" "text") TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_events" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_events" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_publish_event"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_publish_event"("p_event" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_publish_event"("p_event" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_query_crm"("p_search" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_query_crm"("p_search" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_query_crm"("p_search" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_query_refund_history"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_query_refund_history"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_query_refund_history"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_query_refunds"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_query_refunds"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_query_refunds"("p_event" "text", "p_limit" integer, "p_offset" integer, "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_reachable"("p_org" "uuid", "p_definition" "jsonb", "p_channel" "text", "p_require_consent" boolean) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_reachable"("p_org" "uuid", "p_definition" "jsonb", "p_channel" "text", "p_require_consent" boolean) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_recipient_org"("p_recipient" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_recipient_org"("p_recipient" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_reconcile_event_drafts"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_reconcile_event_drafts"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_record_click"("p_key" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_record_click"("p_key" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_record_link_visit"("p_event" "text", "p_visitor" "text", "p_ref" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_record_link_visit"("p_event" "text", "p_visitor" "text", "p_ref" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_record_link_visit"("p_event" "text", "p_visitor" "text", "p_ref" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_record_link_visit"("p_event" "text", "p_visitor" "text", "p_ref" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_record_open"("p_recipient" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_record_open"("p_recipient" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_record_page_visit"("p_event" "text", "p_visitor" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_record_page_visit"("p_event" "text", "p_visitor" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_record_page_visit"("p_event" "text", "p_visitor" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_record_page_visit"("p_event" "text", "p_visitor" "text") TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_payouts" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_payouts" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_record_payout"("p_payout" "jsonb") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_record_payout"("p_payout" "jsonb") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_record_sms_status"("p_recipient" "uuid", "p_status" "text", "p_message_sid" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_record_sms_status"("p_recipient" "uuid", "p_status" "text", "p_message_sid" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_refresh_campaign_stats"("p_campaign" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_refresh_campaign_stats"("p_campaign" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_refresh_operational_alerts"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_refresh_operational_alerts"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_refunds_automation"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_refunds_automation"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_release_checkout"("p_hold" "uuid", "p_session" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_release_checkout"("p_hold" "uuid", "p_session" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_release_hold"("p_hold" "uuid", "p_reason" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_release_hold"("p_hold" "uuid", "p_reason" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_remove_integration"("p_org" "uuid", "p_channel" "text", "p_actor" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_remove_integration"("p_org" "uuid", "p_channel" "text", "p_actor" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_request_cancellation"("p_order" "uuid", "p_reason" "text", "p_idempotency_key" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_request_cancellation"("p_order" "uuid", "p_reason" "text", "p_idempotency_key" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_request_cancellation"("p_order" "uuid", "p_reason" "text", "p_idempotency_key" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_request_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_reason" "text", "p_idempotency_key" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_request_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_reason" "text", "p_idempotency_key" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_request_refund"("p_order" "uuid", "p_amount_minor" bigint, "p_reason" "text", "p_idempotency_key" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_resend_order_tickets"("p_orders" "uuid"[]) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_resend_order_tickets"("p_orders" "uuid"[]) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_resend_order_tickets"("p_orders" "uuid"[]) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_reserve_inventory"("p_event_id" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_hold_minutes" integer, "p_auth_user_id" "uuid", "p_access_code" "text", "p_promo_code" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_reserve_inventory"("p_event_id" "text", "p_items" "jsonb", "p_idempotency_key" "text", "p_hold_minutes" integer, "p_auth_user_id" "uuid", "p_access_code" "text", "p_promo_code" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_resolve_audience"("p_org" "uuid", "p_definition" "jsonb") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_resolve_audience"("p_org" "uuid", "p_definition" "jsonb") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_resolve_cancellation"("p_request" "uuid", "p_approve" boolean, "p_note" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_resolve_cancellation"("p_request" "uuid", "p_approve" boolean, "p_note" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_resolve_cancellation"("p_request" "uuid", "p_approve" boolean, "p_note" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_retrieve_order"("p_token" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_retrieve_order"("p_token" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."ticketing_retrieve_order"("p_token" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_retrieve_order"("p_token" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_reverse_scan"("p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_reverse_scan"("p_ticket" "uuid", "p_device" "uuid", "p_actor" "uuid", "p_client_event_ref" "text", "p_occurred_at" timestamp with time zone) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_run_maintenance"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_run_maintenance"() TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_automation_rules" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_automation_rules" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_save_automation"("p_rule" "jsonb", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_save_automation"("p_rule" "jsonb", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_save_automation"("p_rule" "jsonb", "p_org" "uuid") TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_campaigns" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_campaigns" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_save_campaign"("p_campaign" "jsonb", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_save_campaign"("p_campaign" "jsonb", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_save_campaign"("p_campaign" "jsonb", "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_save_event_link"("p_event" "text", "p_link" "jsonb") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_save_event_link"("p_event" "text", "p_link" "jsonb") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_save_event_link"("p_event" "text", "p_link" "jsonb") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_save_event_setup"("p_event" "text", "p_expected_version" integer, "p_config" "jsonb", "p_policy" "jsonb", "p_products" "jsonb", "p_codes" "jsonb", "p_publish" boolean) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_save_event_setup"("p_event" "text", "p_expected_version" integer, "p_config" "jsonb", "p_policy" "jsonb", "p_products" "jsonb", "p_codes" "jsonb", "p_publish" boolean) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_save_event_setup"("p_event" "text", "p_expected_version" integer, "p_config" "jsonb", "p_policy" "jsonb", "p_products" "jsonb", "p_codes" "jsonb", "p_publish" boolean) TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_fan_profiles" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_fan_profiles" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_save_fan_profile"("p_fan" "uuid", "p_version" integer, "p_stage" "text", "p_tags" "text"[], "p_notes" "text", "p_preferences" "jsonb") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_save_fan_profile"("p_fan" "uuid", "p_version" integer, "p_stage" "text", "p_tags" "text"[], "p_notes" "text", "p_preferences" "jsonb") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_save_fan_profile"("p_fan" "uuid", "p_version" integer, "p_stage" "text", "p_tags" "text"[], "p_notes" "text", "p_preferences" "jsonb") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_schedule_campaign"("p_campaign" "uuid", "p_scheduled_at" timestamp with time zone) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_schedule_campaign"("p_campaign" "uuid", "p_scheduled_at" timestamp with time zone) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_schedule_campaign"("p_campaign" "uuid", "p_scheduled_at" timestamp with time zone) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_schedule_outbox_dispatch"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_schedule_outbox_dispatch"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_schedule_timed_automations"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_schedule_timed_automations"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_seed_event"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_seed_event"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_seed_organization"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_seed_organization"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_seed_system_messages"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_seed_system_messages"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_service_fee"("p_org" "uuid", "p_net_minor" bigint, "p_paid_quantity" integer) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_service_fee"("p_org" "uuid", "p_net_minor" bigint, "p_paid_quantity" integer) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_set_org_fee_override"("p_org" "uuid", "p_bps" integer) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_set_org_fee_override"("p_org" "uuid", "p_bps" integer) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_set_org_fee_override"("p_org" "uuid", "p_bps" integer) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_set_public_contact"("p_email" "text", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_set_public_contact"("p_email" "text", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_set_public_contact"("p_email" "text", "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_set_scanner_assignment"("p_event" "text", "p_user" "uuid", "p_active" boolean, "p_valid_from" timestamp with time zone, "p_valid_until" timestamp with time zone) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_set_scanner_assignment"("p_event" "text", "p_user" "uuid", "p_active" boolean, "p_valid_from" timestamp with time zone, "p_valid_until" timestamp with time zone) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_set_scanner_assignment"("p_event" "text", "p_user" "uuid", "p_active" boolean, "p_valid_from" timestamp with time zone, "p_valid_until" timestamp with time zone) TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_set_staff_access"("p_user" "uuid", "p_level" "text", "p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_set_staff_access"("p_user" "uuid", "p_level" "text", "p_org" "uuid") TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_set_staff_access"("p_user" "uuid", "p_level" "text", "p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_settings_seed_messages"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_settings_seed_messages"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_store_integration"("p_org" "uuid", "p_channel" "text", "p_provider" "text", "p_config" "jsonb", "p_secret" "text", "p_actor" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_store_integration"("p_org" "uuid", "p_channel" "text", "p_provider" "text", "p_config" "jsonb", "p_secret" "text", "p_actor" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_sync_provider_state"("p_org" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_sync_provider_state"("p_org" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_ticket_checked_in"("p_ticket" "uuid") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_ticket_checked_in"("p_ticket" "uuid") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_track_links"("p_recipient" "uuid", "p_urls" "text"[]) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_track_links"("p_recipient" "uuid", "p_urls" "text"[]) TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_platform_settings" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_platform_settings" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_update_platform_fees"("p_bps" integer, "p_fixed_minor" bigint, "p_cap_minor" bigint, "p_stripe_mode" "text", "p_version" integer) FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_update_platform_fees"("p_bps" integer, "p_fixed_minor" bigint, "p_cap_minor" bigint, "p_stripe_mode" "text", "p_version" integer) TO "authenticated";

GRANT ALL ON FUNCTION "public"."ticketing_update_platform_fees"("p_bps" integer, "p_fixed_minor" bigint, "p_cap_minor" bigint, "p_stripe_mode" "text", "p_version" integer) TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_payout_accounts" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_payout_accounts" TO "authenticated";

REVOKE ALL ON FUNCTION "public"."ticketing_upsert_payout_account"("p_org" "uuid", "p_account" "text", "p_fields" "jsonb") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_upsert_payout_account"("p_org" "uuid", "p_account" "text", "p_fields" "jsonb") TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_vault_available"() FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_vault_available"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."ticketing_visit_cap_reached"("p_event" "text") FROM PUBLIC;

GRANT ALL ON FUNCTION "public"."ticketing_visit_cap_reached"("p_event" "text") TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_alerts" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_alerts" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_audit_events" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_automation_runs" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_automation_runs" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_campaign_recipients" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_consents" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_credential_keys" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_delivery_attempts" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_dispatcher_status" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_entitlements" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_entitlements" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_event_assignments" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_event_assignments" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_event_catalog" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_event_catalog" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_event_links" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_event_links" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_event_page_visits" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_event_policies" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_event_policies" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_inventory_pools" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_inventory_pools" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_orders" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_orders" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_scan_events" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_scan_events" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_event_summary" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_event_summary" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_fan_accounts" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_fan_identifiers" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_fan_payment_customers" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_fans" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_hold_items" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_hold_items" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_integration_secrets" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_integrations" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_inventory_holds" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_inventory_holds" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_inventory_releases" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_inventory_releases" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_manifests" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_order_items" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_order_items" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_order_requests" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_order_requests" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_payments" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_platform_admins" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_platform_admins" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_product_entitlements" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_product_entitlements" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_products" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_products" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_promo_codes" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_promo_codes" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_rate_limit_buckets" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_reconciliation_batches" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_reconciliation_batches" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_refunds" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_refunds" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_reserved_units" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_reserved_units" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_saved_audiences" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_saved_audiences" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_scanner_devices" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_scanner_devices" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_settings" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_settings" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_staff_access" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_staff_access" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_staff_capabilities" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_staff_capabilities" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_ticket_entitlements" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_ticket_entitlements" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_tickets" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_tickets" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_tracked_links" TO "service_role";

GRANT ALL ON TABLE "public"."ticketing_vip_inquiries" TO "service_role";

GRANT SELECT ON TABLE "public"."ticketing_vip_inquiries" TO "authenticated";

GRANT ALL ON TABLE "public"."ticketing_webhook_receipts" TO "service_role";

-- EventLink function grants.

revoke all on function public.get_ticketing_schema_version() from public, anon;

grant execute on function public.get_ticketing_schema_version() to authenticated, service_role;

revoke all on function public.ticketing_home_org(uuid) from public, anon;

grant execute on function public.ticketing_home_org(uuid) to authenticated, service_role;

revoke all on function public.ticketing_finance_org(uuid) from public, anon;

grant execute on function public.ticketing_finance_org(uuid) to authenticated, service_role;

revoke all on function public.ticketing_my_access(uuid) from public, anon;

grant execute on function public.ticketing_my_access(uuid) to authenticated, service_role;

revoke all on function public.ticketing_my_orgs() from public, anon;

grant execute on function public.ticketing_my_orgs() to authenticated, service_role;

revoke all on function public.organization_slug_reserved(text) from public, anon, authenticated;

grant execute on function public.organization_slug_reserved(text) to service_role;

revoke all on function public.organization_slug_available(text) from public;

grant execute on function public.organization_slug_available(text) to anon, authenticated, service_role;

revoke all on function public.create_organization(text, text, text) from public, anon;

grant execute on function public.create_organization(text, text, text) to authenticated, service_role;

revoke all on function public.update_organization(uuid, jsonb) from public, anon;

grant execute on function public.update_organization(uuid, jsonb) to authenticated, service_role;

revoke all on function public.ticketing_public_organization(text) from public;

grant execute on function public.ticketing_public_organization(text) to anon, authenticated, service_role;

revoke all on function public.accept_team_invitation(uuid) from public, anon;

grant execute on function public.accept_team_invitation(uuid) to authenticated, service_role;

revoke all on function public.storage_flyer_org(text) from public, anon;

grant execute on function public.storage_flyer_org(text) to authenticated, service_role;

revoke all on function public.ticketing_event_types() from public;

grant execute on function public.ticketing_event_types() to anon, authenticated, service_role;

revoke all on function public.ticketing_create_event(jsonb, uuid) from public, anon;

grant execute on function public.ticketing_create_event(jsonb, uuid) to authenticated, service_role;

revoke all on function public.ticketing_event_wizard_options(uuid) from public, anon;

grant execute on function public.ticketing_event_wizard_options(uuid) to authenticated, service_role;

revoke all on function public.ticketing_update_event_basics(text, jsonb) from public, anon;

grant execute on function public.ticketing_update_event_basics(text, jsonb) to authenticated, service_role;

revoke all on function public.auth_user_id_for_email(text) from public, anon, authenticated;

grant execute on function public.auth_user_id_for_email(text) to service_role;

revoke all on function public.ticketing_fan_events() from public, anon;

grant execute on function public.ticketing_fan_events() to authenticated, service_role;
