-- Phase 4 (billing): promoters buy extra texts, and Stripe bills instant payouts to promoters.
--
-- Extra texts: a promoter buys the number of texts they want, by card, at the platform's price per
-- text (sms_overage_price_centicents; 1.5¢ by default). The payment goes to EventLink's own Stripe
-- account. Bought texts are used once the month's included texts run out and don't expire.
--
-- Instant payouts: Stripe bills the promoter's account itself, so EventLink must not pass the cost
-- on again. The pass-through switch starts off (it stays available in Platform › Fees).

alter table public.ticketing_platform_settings alter column instant_payout_pass_through set default false;
update public.ticketing_platform_settings set instant_payout_pass_through = false, version = version + 1, updated_at = now()
 where id and instant_payout_pass_through;

-- ---------------------------------------------------------------------------------------------
-- Bought texts: a balance per organization, and every purchase
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_sms_credits (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  balance_segments integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint ticketing_sms_credits_balance_check check (balance_segments >= 0)
);
alter table public.ticketing_sms_credits enable row level security;
revoke all on public.ticketing_sms_credits from public, anon, authenticated;
grant select on public.ticketing_sms_credits to authenticated;
grant all on public.ticketing_sms_credits to service_role;
create policy ticketing_sms_credits_read on public.ticketing_sms_credits for select to authenticated
  using (public.ticketing_has_capability(organization_id, 'ticketing.campaigns')
         or public.ticketing_has_capability(organization_id, 'ticketing.finance'));

create table if not exists public.ticketing_sms_purchases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  segments integer not null,
  amount_minor bigint not null,
  currency character(3) not null default 'USD',
  status text not null default 'pending',
  provider_session text unique,
  requested_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint ticketing_sms_purchases_status_check check (status in ('pending', 'paid', 'cancelled')),
  constraint ticketing_sms_purchases_amount_check check (segments > 0 and amount_minor >= 50)
);
create index if not exists ticketing_sms_purchases_org_idx on public.ticketing_sms_purchases(organization_id, created_at desc);
alter table public.ticketing_sms_purchases enable row level security;
revoke all on public.ticketing_sms_purchases from public, anon, authenticated;
grant select on public.ticketing_sms_purchases to authenticated;
grant all on public.ticketing_sms_purchases to service_role;
create policy ticketing_sms_purchases_finance_read on public.ticketing_sms_purchases for select to authenticated
  using (public.ticketing_has_capability(organization_id, 'ticketing.finance'));

alter table public.ticketing_sms_usage add column if not exists credit_segments integer not null default 0;

-- ---------------------------------------------------------------------------------------------
-- Reserving a blast text: the month's included texts first, then bought texts, else paused
-- ---------------------------------------------------------------------------------------------
drop function if exists public.ticketing_reserve_sms(uuid, integer, boolean);
create function public.ticketing_reserve_sms(p_org uuid, p_segments integer, p_capped boolean)
returns text language plpgsql security definer set search_path = public as $$
declare this_month date := public.ticketing_sms_month(); usage public.ticketing_sms_usage%rowtype; cap integer;
        balance integer;
begin
  if p_segments is null or p_segments <= 0 then return 'included'; end if;
  insert into public.ticketing_sms_usage(organization_id, month) values (p_org, this_month)
  on conflict (organization_id, month) do nothing;
  -- One row per organization and month, locked, so concurrent sends can't both slip under the cap.
  select * into usage from public.ticketing_sms_usage u
   where u.organization_id = p_org and u.month = this_month for update;
  if not p_capped then
    update public.ticketing_sms_usage u set blast_segments = u.blast_segments + p_segments,
      blast_messages = u.blast_messages + 1, updated_at = now()
     where u.organization_id = p_org and u.month = this_month;
    return 'uncapped';
  end if;
  cap := public.ticketing_sms_cap(p_org);
  if usage.blast_segments - usage.credit_segments + p_segments <= cap then
    update public.ticketing_sms_usage u set blast_segments = u.blast_segments + p_segments,
      blast_messages = u.blast_messages + 1, updated_at = now()
     where u.organization_id = p_org and u.month = this_month;
    return 'included';
  end if;
  -- Past the month's texts: use bought texts if there are enough for this one.
  update public.ticketing_sms_credits c set balance_segments = c.balance_segments - p_segments, updated_at = now()
   where c.organization_id = p_org and c.balance_segments >= p_segments
  returning c.balance_segments into balance;
  if balance is not null then
    update public.ticketing_sms_usage u set blast_segments = u.blast_segments + p_segments,
      credit_segments = u.credit_segments + p_segments, blast_messages = u.blast_messages + 1, updated_at = now()
     where u.organization_id = p_org and u.month = this_month;
    return 'credit';
  end if;
  update public.ticketing_sms_usage u set paused_segments = u.paused_segments + p_segments,
    paused_messages = u.paused_messages + 1, updated_at = now()
   where u.organization_id = p_org and u.month = this_month;
  return 'paused';
end $$;

-- The provider refused a reserved text: give its segments back to where they came from.
drop function if exists public.ticketing_release_sms(uuid, integer);
create function public.ticketing_release_sms(p_org uuid, p_segments integer, p_source text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_segments is null or p_segments <= 0 or p_source = 'paused' then return; end if;
  update public.ticketing_sms_usage
     set blast_segments = greatest(blast_segments - p_segments, 0),
         credit_segments = case when p_source = 'credit' then greatest(credit_segments - p_segments, 0) else credit_segments end,
         blast_messages = greatest(blast_messages - 1, 0), updated_at = now()
   where organization_id = p_org and month = public.ticketing_sms_month();
  if p_source = 'credit' then
    update public.ticketing_sms_credits set balance_segments = balance_segments + p_segments, updated_at = now()
     where organization_id = p_org;
  end if;
end $$;

-- The composer's "texts this month", now with bought texts.
create or replace function public.ticketing_sms_usage_summary(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org); u public.ticketing_sms_usage%rowtype; cap integer;
        own boolean; credits integer; included_used integer; price integer;
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.campaigns') then raise exception 'Access denied'; end if;
  select * into u from public.ticketing_sms_usage where organization_id = org and month = public.ticketing_sms_month();
  cap := public.ticketing_sms_cap(org);
  own := public.ticketing_sms_own_account(org);
  select coalesce(balance_segments, 0) into credits from public.ticketing_sms_credits where organization_id = org;
  credits := coalesce(credits, 0);
  included_used := coalesce(u.blast_segments, 0) - coalesce(u.credit_segments, 0);
  select sms_overage_price_centicents into price from public.ticketing_platform_settings where id;
  return jsonb_build_object(
    'month', public.ticketing_sms_month(),
    'used', coalesce(u.blast_segments, 0),
    'messages', coalesce(u.blast_messages, 0),
    'paused', coalesce(u.paused_segments, 0),
    'included', cap,
    'remaining', greatest(cap - included_used, 0),
    'credits', credits,
    'creditsUsed', coalesce(u.credit_segments, 0),
    'pricePerTextCenticents', coalesce(price, 150),
    'capped', not own,
    'overCap', not own and included_used >= cap and credits = 0);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Buying texts (card payment to EventLink's own Stripe account)
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_create_sms_purchase(p_org uuid, p_segments integer, p_requested_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare price integer; currency character(3); amount bigint; purchase uuid;
begin
  if p_segments is null or p_segments < 500 or p_segments > 1000000 then
    raise exception 'Buy between 500 and 1,000,000 texts' using errcode = '22023';
  end if;
  select sms_overage_price_centicents, ps.currency into price, currency from public.ticketing_platform_settings ps where id;
  -- Price per text in hundredths of a cent; rounded up to whole cents.
  amount := (p_segments::bigint * price + 99) / 100;
  if amount < 50 then raise exception 'That''s below the smallest card payment' using errcode = '22023'; end if;
  insert into public.ticketing_sms_purchases(organization_id, segments, amount_minor, currency, requested_by)
  values (p_org, p_segments, amount, currency, p_requested_by) returning id into purchase;
  return jsonb_build_object('purchaseId', purchase, 'segments', p_segments, 'amountMinor', amount, 'currency', currency);
end $$;

create or replace function public.ticketing_attach_sms_purchase_session(p_purchase uuid, p_session text)
returns void language sql security definer set search_path = public as $$
  update public.ticketing_sms_purchases set provider_session = p_session
   where id = p_purchase and status = 'pending' and provider_session is null
$$;

-- A paid Checkout Session adds the texts, once, and only for exactly the purchase's amount.
create or replace function public.ticketing_fulfill_sms_purchase(p_purchase uuid, p_session text, p_amount_minor bigint,
  p_currency text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.ticketing_sms_purchases%rowtype;
begin
  select * into p from public.ticketing_sms_purchases where id = p_purchase for update;
  if p.id is null then raise exception 'Text purchase not found'; end if;
  if p.status = 'paid' then
    return jsonb_build_object('purchaseId', p.id, 'segments', p.segments, 'idempotent', true);
  end if;
  if p.provider_session is distinct from p_session then raise exception 'Text purchase session does not match'; end if;
  if p_amount_minor <> p.amount_minor or upper(p_currency) <> p.currency then
    raise exception 'Text purchase amount does not match';
  end if;
  update public.ticketing_sms_purchases set status = 'paid', paid_at = now() where id = p.id;
  insert into public.ticketing_sms_credits(organization_id, balance_segments) values (p.organization_id, p.segments)
  on conflict (organization_id) do update
    set balance_segments = ticketing_sms_credits.balance_segments + excluded.balance_segments, updated_at = now();
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (p.organization_id, p.requested_by, 'texts.purchased', 'ticketing_sms_purchases', p.id::text,
          jsonb_build_object('segments', p.segments, 'amountMinor', p.amount_minor));
  return jsonb_build_object('purchaseId', p.id, 'segments', p.segments, 'idempotent', false);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Platform overview: each organization's bought texts
-- ---------------------------------------------------------------------------------------------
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
        'smsOwnAccount',public.ticketing_sms_own_account(og.id),
        'smsCredits',coalesce(c.balance_segments,0)) order by og.name)
      from public.ticketing_settings ts join public.organizations og on og.id=ts.organization_id
      left join public.ticketing_payout_accounts pa on pa.organization_id=ts.organization_id
      left join public.ticketing_sms_usage u on u.organization_id=ts.organization_id and u.month=public.ticketing_sms_month()
      left join public.ticketing_sms_credits c on c.organization_id=ts.organization_id),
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
    'public.ticketing_reserve_sms(uuid, integer, boolean)',
    'public.ticketing_release_sms(uuid, integer, text)',
    'public.ticketing_create_sms_purchase(uuid, integer, uuid)',
    'public.ticketing_attach_sms_purchase_session(uuid, text)',
    'public.ticketing_fulfill_sms_purchase(uuid, text, bigint, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;
