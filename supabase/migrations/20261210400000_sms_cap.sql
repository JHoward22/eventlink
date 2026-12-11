-- Phase 4: monthly blast texts per organization, the over-cap pause, and STOP/START replies.
--
-- Each organization gets sms_included_segments blast segments per calendar month (America/New_York)
-- through EventLink's Twilio. A blast that would go past that is paused (emails still go): EventLink
-- never pays for texts nobody is billed for. Overage billing is not built yet; the price is stored.
-- Transactional texts (tickets, receipts, entry, event changes) never count. Teams sending through
-- their own Twilio are metered for display but never capped.

-- ---------------------------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_platform_settings
  add column if not exists sms_included_segments integer not null default 4000,
  -- 1.5¢ = 150 hundredths of a cent. Not billed yet.
  add column if not exists sms_overage_price_centicents integer not null default 150;
alter table public.ticketing_platform_settings
  add constraint ticketing_platform_settings_sms_check
    check (sms_included_segments between 0 and 10000000 and sms_overage_price_centicents between 0 and 100000);
alter table public.ticketing_settings
  add column if not exists sms_included_segments_override integer;
alter table public.ticketing_settings
  add constraint ticketing_settings_sms_override_check
    check (sms_included_segments_override is null or sms_included_segments_override between 0 and 10000000);

-- ---------------------------------------------------------------------------------------------
-- Usage per organization per month
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_sms_usage (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  month date not null,
  blast_segments integer not null default 0,
  blast_messages integer not null default 0,
  paused_segments integer not null default 0,
  paused_messages integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (organization_id, month),
  constraint ticketing_sms_usage_counts_check
    check (blast_segments >= 0 and blast_messages >= 0 and paused_segments >= 0 and paused_messages >= 0)
);
alter table public.ticketing_sms_usage enable row level security;
revoke all on public.ticketing_sms_usage from public, anon, authenticated;
grant select on public.ticketing_sms_usage to authenticated;
grant all on public.ticketing_sms_usage to service_role;
create policy ticketing_sms_usage_campaign_read on public.ticketing_sms_usage for select to authenticated
  using (public.ticketing_has_capability(organization_id, 'ticketing.campaigns'));

-- The month a moment belongs to, on New York's calendar.
create or replace function public.ticketing_sms_month(p_at timestamptz default now())
returns date language sql stable set search_path = public as $$
  select date_trunc('month', p_at at time zone 'America/New_York')::date
$$;

create or replace function public.ticketing_sms_cap(p_org uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(ts.sms_included_segments_override, ps.sms_included_segments)
    from public.ticketing_platform_settings ps
    left join public.ticketing_settings ts on ts.organization_id = p_org
   where ps.id
$$;

-- Does the organization send texts through its own Twilio (never capped)?
create or replace function public.ticketing_sms_own_account(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.ticketing_integrations i where i.organization_id = p_org and i.channel = 'sms')
$$;

-- Reserves segments for one blast text before it is sent. Capped (EventLink's Twilio): refused, and
-- counted as paused, when it would go past the month's included texts. Not capped: just counted.
create or replace function public.ticketing_reserve_sms(p_org uuid, p_segments integer, p_capped boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare this_month date := public.ticketing_sms_month(); usage public.ticketing_sms_usage%rowtype; cap integer;
begin
  if p_segments is null or p_segments <= 0 then return true; end if;
  insert into public.ticketing_sms_usage(organization_id, month) values (p_org, this_month)
  on conflict (organization_id, month) do nothing;
  -- One row per organization and month, locked, so concurrent sends can't both slip under the cap.
  select * into usage from public.ticketing_sms_usage u
   where u.organization_id = p_org and u.month = this_month for update;
  cap := public.ticketing_sms_cap(p_org);
  if p_capped and usage.blast_segments + p_segments > cap then
    update public.ticketing_sms_usage u set paused_segments = u.paused_segments + p_segments,
      paused_messages = u.paused_messages + 1, updated_at = now()
     where u.organization_id = p_org and u.month = this_month;
    return false;
  end if;
  update public.ticketing_sms_usage u set blast_segments = u.blast_segments + p_segments,
    blast_messages = u.blast_messages + 1, updated_at = now()
   where u.organization_id = p_org and u.month = this_month;
  return true;
end $$;

-- The provider refused a reserved text: give its segments back.
create or replace function public.ticketing_release_sms(p_org uuid, p_segments integer)
returns void language sql security definer set search_path = public as $$
  update public.ticketing_sms_usage
     set blast_segments = greatest(blast_segments - greatest(p_segments, 0), 0),
         blast_messages = greatest(blast_messages - 1, 0), updated_at = now()
   where organization_id = p_org and month = public.ticketing_sms_month()
$$;

-- The composer's "texts this month" for the organization being worked in.
create or replace function public.ticketing_sms_usage_summary(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org); u public.ticketing_sms_usage%rowtype; cap integer;
        own boolean;
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.campaigns') then raise exception 'Access denied'; end if;
  select * into u from public.ticketing_sms_usage where organization_id = org and month = public.ticketing_sms_month();
  cap := public.ticketing_sms_cap(org);
  own := public.ticketing_sms_own_account(org);
  return jsonb_build_object(
    'month', public.ticketing_sms_month(),
    'used', coalesce(u.blast_segments, 0),
    'messages', coalesce(u.blast_messages, 0),
    'paused', coalesce(u.paused_segments, 0),
    'included', cap,
    'remaining', greatest(cap - coalesce(u.blast_segments, 0), 0),
    'capped', not own,
    'overCap', not own and coalesce(u.blast_segments, 0) >= cap);
end $$;

-- Platform owner: a different monthly allowance for one organization (null = the platform default).
create or replace function public.ticketing_set_org_sms_cap(p_org uuid, p_segments integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  update public.ticketing_settings set sms_included_segments_override = p_segments, updated_at = now()
   where organization_id = p_org;
  if not found then raise exception 'Organization not found'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- STOP / START replies
-- ---------------------------------------------------------------------------------------------
-- Fans whose phone matches (numbers are stored as typed at checkout; compare digits, with or
-- without the US country code).
create or replace function public.ticketing_fans_for_phone(p_phone text, p_org uuid default null)
returns table(fan_id uuid, organization_id uuid) language sql stable security definer set search_path = public as $$
  with d as (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as digits)
  select distinct i.fan_id, i.organization_id
    from public.ticketing_fan_identifiers i, d
   where i.kind = 'phone' and char_length(d.digits) >= 10
     and (p_org is null or i.organization_id = p_org)
     and (regexp_replace(i.normalized_value, '\D', '', 'g') = d.digits
          or '1' || regexp_replace(i.normalized_value, '\D', '', 'g') = d.digits
          or regexp_replace(i.normalized_value, '\D', '', 'g') = '1' || d.digits)
$$;

-- STOP: no more texts. p_org null = a reply to EventLink's shared number, which covers every
-- organization that texts through it; otherwise only the organization whose own number it was.
create or replace function public.ticketing_sms_opt_out(p_phone text, p_org uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version, evidence, occurred_at)
  select f.fan_id, f.organization_id, 'marketing', 'sms', 'revoked', 'sms_stop', 'sms-reply',
         jsonb_build_object('scope', case when p_org is null then 'platform_number' else 'team_number' end),
         clock_timestamp()
    from public.ticketing_fans_for_phone(p_phone, p_org) f
   where p_org is not null or not public.ticketing_sms_own_account(f.organization_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- START: texts again, only where a STOP is the last word and the fan had agreed before it (never
-- opts in someone who declined texts or never agreed).
create or replace function public.ticketing_sms_opt_in(p_phone text, p_org uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.ticketing_consents(fan_id, organization_id, purpose, channel, state, source, policy_version, evidence, occurred_at)
  select f.fan_id, f.organization_id, 'marketing', 'sms', 'granted', 'sms_start', 'sms-reply', '{}'::jsonb, clock_timestamp()
    from public.ticketing_fans_for_phone(p_phone, p_org) f
   where (p_org is not null or not public.ticketing_sms_own_account(f.organization_id))
     and coalesce((select c.state = 'revoked' and c.source = 'sms_stop' from public.ticketing_consents c
           where c.fan_id = f.fan_id and c.channel = 'sms' order by c.occurred_at desc, c.id desc limit 1), false)
     and coalesce((select c.state = 'granted' from public.ticketing_consents c
           where c.fan_id = f.fan_id and c.channel = 'sms' and c.source <> 'sms_stop'
           order by c.occurred_at desc, c.id desc limit 1), false);
  get diagnostics n = row_count;
  return n;
end $$;

-- The organization that owns a Twilio sending number (its own integration), if any.
create or replace function public.ticketing_org_for_sms_number(p_number text)
returns uuid language sql stable security definer set search_path = public as $$
  select i.organization_id from public.ticketing_integrations i
   where i.channel = 'sms' and i.config->>'from' = p_number limit 1
$$;

-- ---------------------------------------------------------------------------------------------
-- Platform owner settings and overview
-- ---------------------------------------------------------------------------------------------
drop function if exists public.ticketing_update_platform_settings(integer, bigint, bigint, text, integer, integer,
  bigint, integer, bigint, boolean, integer);
create function public.ticketing_update_platform_settings(p_bps integer, p_fixed_minor bigint,
  p_cap_minor bigint, p_stripe_mode text, p_share_bps integer, p_stripe_bps integer, p_stripe_fixed_minor bigint,
  p_instant_bps integer, p_instant_min_minor bigint, p_instant_pass_through boolean, p_sms_included integer,
  p_sms_overage_centicents integer, p_version integer)
returns public.ticketing_platform_settings language plpgsql security definer set search_path = public as $$
declare saved public.ticketing_platform_settings%rowtype; org record;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  update public.ticketing_platform_settings set
    service_fee_bps = p_bps, service_fee_fixed_minor = p_fixed_minor, service_fee_cap_minor = p_cap_minor,
    stripe_mode = p_stripe_mode, platform_fee_share_bps = p_share_bps, stripe_fee_estimate_bps = p_stripe_bps,
    stripe_fee_estimate_fixed_minor = p_stripe_fixed_minor, instant_payout_fee_bps = p_instant_bps,
    instant_payout_fee_min_minor = p_instant_min_minor, instant_payout_pass_through = p_instant_pass_through,
    sms_included_segments = p_sms_included, sms_overage_price_centicents = p_sms_overage_centicents,
    version = version + 1, updated_by = auth.uid(), updated_at = now()
   where id and version = p_version returning * into saved;
  if saved.id is null then raise exception 'Fee settings changed elsewhere; refresh and try again'; end if;
  for org in select organization_id from public.ticketing_settings loop
    perform public.ticketing_sync_provider_state(org.organization_id);
  end loop;
  return saved;
end $$;

create or replace function public.ticketing_platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  select jsonb_build_object(
    'settings',(select to_jsonb(ps)-'updated_by' from public.ticketing_platform_settings ps where ps.id),
    'organizations',coalesce((select jsonb_agg(jsonb_build_object('organizationId',og.id,'name',og.name,
        'feeOverrideBps',ts.service_fee_bps_override,'stripeAccount',pa.stripe_account,
        'chargesEnabled',coalesce(pa.charges_enabled,false),'payoutsEnabled',coalesce(pa.payouts_enabled,false),
        'requirementsDue',coalesce(pa.requirements_due,'[]'::jsonb),
        'smsCapOverride',ts.sms_included_segments_override,
        'smsUsedThisMonth',coalesce(u.blast_segments,0),'smsPausedThisMonth',coalesce(u.paused_segments,0),
        'smsOwnAccount',public.ticketing_sms_own_account(og.id)) order by og.name)
      from public.ticketing_settings ts join public.organizations og on og.id=ts.organization_id
      left join public.ticketing_payout_accounts pa on pa.organization_id=ts.organization_id
      left join public.ticketing_sms_usage u on u.organization_id=ts.organization_id and u.month=public.ticketing_sms_month()),
      '[]'::jsonb),
    'webhookFailures',(select count(*) from public.ticketing_webhook_receipts w
       where w.status='failed' and w.received_at>now()-interval '7 days'),
    'payouts',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from (
       select id,amount_minor,currency,method,status,arrival_date,failure_message,created_at
         from public.ticketing_payouts where scope='platform' order by created_at desc limit 20) p),'[]'::jsonb))
    into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.ticketing_sms_month(timestamptz)',
    'public.ticketing_sms_cap(uuid)',
    'public.ticketing_sms_own_account(uuid)',
    'public.ticketing_reserve_sms(uuid, integer, boolean)',
    'public.ticketing_release_sms(uuid, integer)',
    'public.ticketing_fans_for_phone(text, uuid)',
    'public.ticketing_sms_opt_out(text, uuid)',
    'public.ticketing_sms_opt_in(text, uuid)',
    'public.ticketing_org_for_sms_number(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array[
    'public.ticketing_sms_usage_summary(uuid)',
    'public.ticketing_set_org_sms_cap(uuid, integer)',
    'public.ticketing_update_platform_settings(integer, bigint, bigint, text, integer, integer, bigint, integer, bigint, boolean, integer, integer, integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end $$;
