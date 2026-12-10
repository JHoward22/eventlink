-- Phase 1: tenant isolation fixes from the privacy audit.
--
-- EventLink is self-serve, so any stranger can own an organization. Every change here closes a
-- path where one organization could reach another organization's data or people:
--   H1  team invitations: explicit accept per organization, no auto-join, pending people's
--       profiles stay private, the owner sees only what they typed
--   M1  direct writes to organizations / memberships / invitations / events (the app only writes
--       them through the functions below, which apply the rules)
--   M2  per-organization delivery health (the platform-wide one is for the platform owner only)
--   M3  campaigns and automations only point at the organization's own events
--   L1  the public fee config only answers for events a buyer can see
--   L2  page visits are only counted for events a buyer can see
--   L3  a scan's device must belong to the event's organization
--   L4  access levels require an active membership, capability grants included
-- Also: the one platform settings row was never created by the baseline (its schema came from a
-- dump without data), so fee config, fee saving and Finances all failed. It starts with the table
-- defaults here (no fee, payments off); the fee defaults are set in their own migration.

insert into public.ticketing_platform_settings (id) values (true) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------------------------
-- M1. The app writes these tables only through security-definer functions and edge functions.
-- ---------------------------------------------------------------------------------------------
revoke insert, update, delete on public.organizations from authenticated;
revoke insert, update, delete on public.organization_memberships from authenticated;
revoke insert, update, delete on public.invitations from authenticated;
revoke insert, update, delete on public.events from authenticated;

drop policy if exists organizations_update on public.organizations;
drop policy if exists memberships_manage on public.organization_memberships;
drop policy if exists events_write on public.events;
drop policy if exists invitations_manage on public.invitations;
create policy invitations_owner_read on public.invitations for select to authenticated
  using (public.is_org_owner(organization_id));

-- ---------------------------------------------------------------------------------------------
-- H1. Team invitations.
-- ---------------------------------------------------------------------------------------------
alter table public.invitations add column if not exists display_name text;
alter table public.invitations drop constraint if exists invitations_display_name_check;
alter table public.invitations add constraint invitations_display_name_check
  check (display_name is null or char_length(display_name) <= 160);

-- A colleague's profile is visible only once both people are active members of the same team,
-- so inviting someone never reveals their name or phone number.
drop policy if exists profiles_read_self_or_colleague on public.profiles;
create policy profiles_read_self_or_colleague on public.profiles for select to authenticated
  using (user_id = auth.uid() or exists (
    select 1 from public.organization_memberships mine
      join public.organization_memberships theirs on theirs.organization_id = mine.organization_id
     where mine.user_id = auth.uid() and mine.active and mine.status = 'active'
       and theirs.user_id = profiles.user_id and theirs.active and theirs.status = 'active'));

-- Invitations waiting for the signed-in person (their email must be confirmed).
create or replace function public.ticketing_my_invitations()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'organizationId', o.id, 'organizationName', o.name, 'organizationSlug', o.slug,
           'logoUrl', o.logo_url, 'invitedBy', coalesce(nullif(p.display_name, ''), 'A team owner'),
           'invitedAt', i.created_at, 'expiresAt', i.expires_at)
           order by i.created_at desc), '[]'::jsonb)
    from auth.users u
    join public.organization_memberships m
      on m.user_id = u.id and m.status = 'pending' and not m.active and m.invited_by is not null
    join lateral (select x.* from public.invitations x
                   where x.organization_id = m.organization_id and lower(x.email) = lower(u.email::text)
                     and x.accepted_at is null and x.revoked_at is null and x.expires_at > now()
                   order by x.created_at desc limit 1) i on true
    join public.organizations o on o.id = m.organization_id
    left join public.profiles p on p.user_id = i.invited_by
   where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- Accepts the invitation to one organization (the one named), then returns it.
create or replace function public.accept_team_invitation(p_org uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); my_email text; activated uuid;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_org is null then raise exception 'Choose the team to join' using errcode = '22023'; end if;
  select lower(u.email::text) into my_email from auth.users u
   where u.id = uid and u.email_confirmed_at is not null;
  if my_email is null then raise exception 'Confirm your email first' using errcode = '42501'; end if;
  if not exists (select 1 from public.invitations i
                  where i.organization_id = p_org and lower(i.email) = my_email
                    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()) then
    raise exception 'No valid pending invitation' using errcode = '42501';
  end if;
  update public.organization_memberships m
     set status = 'active', active = true, updated_at = now()
   where m.organization_id = p_org and m.user_id = uid
     and m.status = 'pending' and not m.active and m.invited_by is not null
  returning m.organization_id into activated;
  if activated is null then raise exception 'No valid pending invitation' using errcode = '42501'; end if;
  update public.invitations i set accepted_at = now()
   where i.organization_id = p_org and lower(i.email) = my_email
     and i.accepted_at is null and i.revoked_at is null;
  insert into public.ticketing_audit_events (organization_id, actor_user_id, action, subject_table, subject_ref)
  values (p_org, uid, 'team.invitation_accepted', 'organization_memberships', uid::text);
  return activated;
end $$;

-- Declines the invitation to one organization; the access it would have given goes too.
create or replace function public.decline_team_invitation(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); my_email text; declined uuid;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_org is null then raise exception 'Choose the team' using errcode = '22023'; end if;
  select lower(u.email::text) into my_email from auth.users u where u.id = uid;
  update public.organization_memberships m
     set status = 'denied', active = false, updated_at = now()
   where m.organization_id = p_org and m.user_id = uid and m.status = 'pending' and not m.active
  returning m.organization_id into declined;
  if declined is null then raise exception 'No pending invitation' using errcode = '42501'; end if;
  update public.invitations i set revoked_at = now()
   where i.organization_id = p_org and lower(i.email) = my_email
     and i.accepted_at is null and i.revoked_at is null;
  delete from public.ticketing_staff_access where organization_id = p_org and user_id = uid;
  delete from public.ticketing_event_assignments where organization_id = p_org and user_id = uid;
  insert into public.ticketing_audit_events (organization_id, actor_user_id, action, subject_table, subject_ref)
  values (p_org, uid, 'team.invitation_declined', 'organization_memberships', uid::text);
  return jsonb_build_object('organizationId', p_org, 'declined', true);
end $$;

-- Team & access. A pending person shows the name and email the owner typed on the invitation,
-- never their own profile (which might belong to an existing login the owner doesn't know).
create or replace function public.ticketing_list_team(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid:=public.ticketing_home_org(p_org);
begin
  if org is null or public.ticketing_access_level(org) not in ('owner','manager') then
    raise exception 'Access denied';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId',m.user_id,
      'name',case when m.active then coalesce(nullif(p.display_name,''),'Team member')
                  else coalesce(nullif(inv.display_name,''),inv.email,'Invited') end,
      'orgRole',m.role,
      'isSelf',m.user_id=auth.uid(),
      'pending',not m.active,
      -- A pending person's level is what they'll have once they accept.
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
      order by (m.role in ('owner_admin','manager_producer')) desc,
               case when m.active then p.display_name else coalesce(inv.display_name,inv.email) end)
      from (select distinct on (mm.user_id) mm.* from public.organization_memberships mm
             where mm.organization_id=org
               and ((mm.active and mm.status='active') or (mm.status='pending' and mm.invited_by is not null))
             order by mm.user_id,mm.active desc,(mm.role in ('owner_admin','manager_producer')) desc) m
      left join public.profiles p on p.user_id=m.user_id and m.active
      left join lateral (select i.display_name, i.email from public.invitations i
                           join auth.users u on u.id=m.user_id and lower(u.email::text)=lower(i.email)
                          where not m.active and i.organization_id=org and i.revoked_at is null
                          order by i.created_at desc limit 1) inv on true),'[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- L4. Access needs an active membership (status included), capability grants included.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_member_access_level(p_org uuid, p_actor uuid)
returns text language sql stable security definer set search_path = public as $$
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
       where m.organization_id=p_org and m.user_id=p_actor and m.active and m.status='active'
       order by (m.role in ('owner_admin','manager_producer')) desc
       limit 1),'none')
  end
$$;

create or replace function public.ticketing_has_capability(p_org uuid, p_capability text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    case public.ticketing_access_level(p_org)
      when 'owner' then true
      when 'manager' then true
      when 'full' then true
      when 'door' then p_capability='ticketing.scan'
      when 'event_door' then p_capability='ticketing.scan'
      else false
    end
    or (public.is_org_member(p_org) and exists(
          select 1 from public.ticketing_staff_capabilities c
           where c.organization_id=p_org and c.user_id=auth.uid() and c.capability=p_capability)),
    false)
$$;

create or replace function public.ticketing_set_staff_access(p_user uuid, p_level text, p_org uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare org uuid:=public.ticketing_home_org(p_org); member_role text;
begin
  if p_level not in ('full','door','events','none') then
    raise exception 'Choose full access, door at every event, door at chosen events or no access';
  end if;
  if org is null or public.ticketing_access_level(org) not in ('owner','manager') then
    raise exception 'Access denied';
  end if;
  select m.role::text into member_role from public.organization_memberships m
   where m.organization_id=org and m.user_id=p_user and m.active and m.status='active'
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

-- ---------------------------------------------------------------------------------------------
-- M2. Delivery health for one organization: its own queue and its own last error.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_org_delivery_health(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare scheduled boolean:=false; last_run timestamptz; pending integer; failed integer; last_error text;
begin
  if to_regclass('cron.job') is not null then
    execute 'select exists(select 1 from cron.job where jobname=$1 and active)' into scheduled using 'ticketing-outbox-dispatch';
  end if;
  select d.last_run_at into last_run from public.ticketing_dispatcher_status d where d.id;
  select count(*) filter (where j.status in ('pending','failed','processing') and j.attempts<10),
         count(*) filter (where j.status='failed' and j.updated_at>now()-interval '24 hours')
    into pending, failed
    from public.ticketing_outbox_jobs j where j.organization_id=p_org;
  select j.last_error into last_error from public.ticketing_outbox_jobs j
   where j.organization_id=p_org and j.status='failed' and j.last_error is not null
   order by j.updated_at desc limit 1;
  return jsonb_build_object('scheduled',scheduled,'lastRunAt',last_run,'lastFailed',coalesce(failed,0),
    'lastError',last_error,'pendingJobs',coalesce(pending,0));
end $$;

-- ---------------------------------------------------------------------------------------------
-- M3. Campaigns and automations only point at the organization's own events, and merge fields
-- only ever read an event of the fan's own organization.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_assert_org_event(p_org uuid, p_event text)
returns text language plpgsql stable security definer set search_path = public as $$
declare clean text := nullif(trim(coalesce(p_event, '')), '');
begin
  if clean is not null and not exists (select 1 from public.ticketing_events e
                                        where e.event_id = clean and e.organization_id = p_org) then
    raise exception 'That event is not one of this team''s events' using errcode = '42501';
  end if;
  return clean;
end $$;

create or replace function public.ticketing_save_campaign(p_campaign jsonb, p_org uuid default null)
returns public.ticketing_campaigns language plpgsql security definer set search_path = public as $$
declare org uuid; saved public.ticketing_campaigns%rowtype; campaign_id uuid; event_ref text;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.campaigns'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  event_ref:=public.ticketing_assert_org_event(org,p_campaign->>'eventId');
  campaign_id:=nullif(p_campaign->>'id','')::uuid;
  if campaign_id is null then
    insert into public.ticketing_campaigns(organization_id,event_id,name,channel,audience_definition,subject,message,
      status,scheduled_at,idempotency_key,created_by,updated_by)
    values(org,event_ref,trim(p_campaign->>'name'),p_campaign->>'channel',
      coalesce(p_campaign->'audienceDefinition','{}'),coalesce(p_campaign->>'subject',''),p_campaign->>'message',
      coalesce(p_campaign->>'status','draft'),nullif(p_campaign->>'scheduledAt','')::timestamptz,
      coalesce(nullif(p_campaign->>'idempotencyKey',''),gen_random_uuid()::text),auth.uid(),auth.uid()) returning * into saved;
  else
    update public.ticketing_campaigns set event_id=event_ref,name=trim(p_campaign->>'name'),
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

create or replace function public.ticketing_save_automation(p_rule jsonb, p_org uuid default null)
returns public.ticketing_automation_rules language plpgsql security definer set search_path = public as $$
declare org uuid; saved public.ticketing_automation_rules%rowtype; existing public.ticketing_automation_rules%rowtype;
        rule_id uuid; event_ref text;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.campaigns'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  event_ref:=public.ticketing_assert_org_event(org,p_rule->>'eventId');
  rule_id:=nullif(p_rule->>'id','')::uuid;
  if rule_id is null then
    insert into public.ticketing_automation_rules(organization_id,event_id,name,trigger_kind,delay_seconds,channel,
      conditions,subject,template,enabled,created_by,updated_by)
    values(org,event_ref,trim(p_rule->>'name'),p_rule->>'triggerKind',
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
      update public.ticketing_automation_rules set event_id=event_ref,name=trim(p_rule->>'name'),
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

create or replace function public.ticketing_message_variables(p_fan uuid, p_event text)
returns jsonb language sql stable security definer set search_path = public as $$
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
  left join public.ticketing_events te on te.event_id=p_event and te.organization_id=f.organization_id
  left join public.events ew on ew.id=te.event_id
$$;

-- ---------------------------------------------------------------------------------------------
-- L1. Fee settings only for an event a buyer can see (or one the caller manages, for previews).
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_public_fee_config(p_event text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('bps',coalesce(ts.service_fee_bps_override,ps.service_fee_bps),
    'fixedMinor',ps.service_fee_fixed_minor,'capMinor',ps.service_fee_cap_minor,'currency',ps.currency,
    'paidCheckout',ps.stripe_mode<>'off' and coalesce(pa.charges_enabled,false))
  from public.ticketing_platform_settings ps
  join public.ticketing_events e on e.event_id=p_event
  join public.ticketing_settings ts on ts.organization_id=e.organization_id
  left join public.ticketing_payout_accounts pa on pa.organization_id=e.organization_id
  where ps.id
    and ((e.publication_status='published' and ts.ticketing_enabled and ts.public_sales_enabled)
         or public.ticketing_has_capability(e.organization_id,'ticketing.manage'))
$$;

-- ---------------------------------------------------------------------------------------------
-- L2. Visits count only on pages a buyer can open.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_event_publicly_visible(p_event text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.ticketing_events te
      join public.ticketing_settings ts on ts.organization_id=te.organization_id
      join public.events ew on ew.id=te.event_id
     where te.event_id=p_event
       and ((te.publication_status='published' and ts.ticketing_enabled and ts.public_sales_enabled)
            or (te.archive_visible and ew.data->>'date' ~ '^\d{4}-\d{2}-\d{2}'
                and left(ew.data->>'date',10)::date < current_date)))
$$;

create or replace function public.ticketing_record_page_visit(p_event text, p_visitor text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_event is null or p_visitor is null or char_length(p_visitor) not between 8 and 80 then
    return;
  end if;
  if not public.ticketing_event_publicly_visible(p_event) then
    return;
  end if;
  if public.ticketing_visit_cap_reached(p_event) then
    return;
  end if;
  insert into public.ticketing_event_page_visits(event_id, visitor)
  select e.event_id, p_visitor from public.ticketing_events e where e.event_id = p_event
  on conflict do nothing;
end $$;

create or replace function public.ticketing_record_link_visit(p_event text, p_visitor text, p_ref text)
returns void language plpgsql security definer set search_path = public as $$
declare link uuid;
begin
  if p_event is null or p_visitor is null or char_length(p_visitor) not between 8 and 80 then return; end if;
  if not public.ticketing_event_publicly_visible(p_event) then return; end if;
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

-- ---------------------------------------------------------------------------------------------
-- L3. The scanning device must be enrolled in the event's organization.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_accept_scan(p_event text, p_ticket uuid, p_device uuid, p_actor uuid,
  p_client_event_ref text, p_occurred_at timestamptz, p_offline boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.ticketing_tickets%rowtype; existing public.ticketing_scan_events%rowtype; result text;
begin
  if not exists(select 1 from public.ticketing_scanner_devices d
                  join public.ticketing_events e on e.event_id=p_event and e.organization_id=d.organization_id
                 where d.id=p_device and d.user_id=p_actor and d.status='active') then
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

-- ---------------------------------------------------------------------------------------------
-- Grants. New functions start closed (this project grants new functions to anon and
-- authenticated by default), then open to exactly who calls them.
-- ---------------------------------------------------------------------------------------------
revoke all on function public.ticketing_my_invitations() from public, anon, authenticated;
grant execute on function public.ticketing_my_invitations() to authenticated, service_role;
revoke all on function public.decline_team_invitation(uuid) from public, anon, authenticated;
grant execute on function public.decline_team_invitation(uuid) to authenticated, service_role;
revoke all on function public.ticketing_org_delivery_health(uuid) from public, anon, authenticated;
grant execute on function public.ticketing_org_delivery_health(uuid) to service_role;
revoke all on function public.ticketing_assert_org_event(uuid, text) from public, anon, authenticated;
grant execute on function public.ticketing_assert_org_event(uuid, text) to service_role;
revoke all on function public.ticketing_event_publicly_visible(text) from public, anon, authenticated;
grant execute on function public.ticketing_event_publicly_visible(text) to service_role;
-- Replaced functions keep their existing grants (create or replace leaves them as they were).
