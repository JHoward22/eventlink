-- Phase 2: payments move to direct charges on each promoter's own Stripe account.
--
-- Each payment is made on the promoter's connected account, so Stripe's fees and chargebacks land
-- there. EventLink's share is the application fee:
--   stripe_estimate = round(charge_total × stripe_fee_estimate_bps) + stripe_fee_estimate_fixed_minor
--   application_fee = round(max(0, service_fee − stripe_estimate) × platform_fee_share_bps)
-- rounded half-up to whole cents, exactly like src/covert/fees.ts. Refunds come out of the
-- promoter's balance and EventLink keeps its fee. Disputes are recorded with an evidence draft the
-- promoter submits. Instant payouts pass Stripe's own cost on, unchanged.

-- ---------------------------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_platform_settings
  add column if not exists platform_fee_share_bps integer not null default 6000,
  add column if not exists stripe_fee_estimate_bps integer not null default 290,
  add column if not exists stripe_fee_estimate_fixed_minor bigint not null default 30,
  add column if not exists instant_payout_fee_bps integer not null default 100,
  add column if not exists instant_payout_fee_min_minor bigint not null default 50,
  add column if not exists instant_payout_pass_through boolean not null default true;
alter table public.ticketing_platform_settings
  add constraint ticketing_platform_settings_share_check check (platform_fee_share_bps between 0 and 10000),
  add constraint ticketing_platform_settings_stripe_estimate_check
    check (stripe_fee_estimate_bps between 0 and 2000 and stripe_fee_estimate_fixed_minor between 0 and 1000),
  add constraint ticketing_platform_settings_instant_check
    check (instant_payout_fee_bps between 0 and 1000 and instant_payout_fee_min_minor between 0 and 10000);

-- ---------------------------------------------------------------------------------------------
-- Money columns
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_inventory_holds
  add column if not exists application_fee_minor bigint not null default 0,
  add column if not exists stripe_fee_estimate_minor bigint not null default 0;
alter table public.ticketing_payments
  add column if not exists stripe_fee_estimate_minor bigint not null default 0,
  add column if not exists stripe_fee_minor bigint,
  add column if not exists application_fee_ref text,
  add column if not exists charge_model text not null default 'direct';
alter table public.ticketing_payments
  add constraint ticketing_payments_charge_model_check check (charge_model in ('direct', 'destination'));
comment on column public.ticketing_payments.destination_account is
  'The connected Stripe account the charge was made on (direct charges).';
alter table public.ticketing_payout_accounts add column if not exists disconnected_at timestamptz;
alter table public.ticketing_payouts
  add column if not exists fee_minor bigint not null default 0,
  add column if not exists fee_recovered_at timestamptz;

-- ---------------------------------------------------------------------------------------------
-- The split (one formula; src/covert/fees.ts has the same one)
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_stripe_fee_estimate(p_charge_total_minor bigint)
returns bigint language sql stable security definer set search_path = public as $$
  select case when coalesce(p_charge_total_minor, 0) <= 0 then 0::bigint else
    (p_charge_total_minor * ps.stripe_fee_estimate_bps + 5000) / 10000 + ps.stripe_fee_estimate_fixed_minor end
    from public.ticketing_platform_settings ps where ps.id
$$;

create or replace function public.ticketing_application_fee(p_service_fee_minor bigint, p_charge_total_minor bigint)
returns bigint language sql stable security definer set search_path = public as $$
  select case when coalesce(p_charge_total_minor, 0) <= 0 or coalesce(p_service_fee_minor, 0) <= 0 then 0::bigint else
    greatest(0, least(p_charge_total_minor - 1,
      (greatest(0, p_service_fee_minor - public.ticketing_stripe_fee_estimate(p_charge_total_minor))
        * ps.platform_fee_share_bps + 5000) / 10000)) end
    from public.ticketing_platform_settings ps where ps.id
$$;

-- ---------------------------------------------------------------------------------------------
-- Checkout: the application fee is fixed when the Checkout Session is first made.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_prepare_paid_checkout(p_hold uuid, p_customer jsonb, p_idempotency_key text,
  p_auth_user_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  if coalesce(mode,'off')='off' or account.organization_id is null or not account.charges_enabled
     or account.disconnected_at is not null then
    raise exception 'Paid checkout is not available for this event yet';
  end if;
  email:=lower(trim(coalesce(p_customer->>'email','')));
  if email='' then raise exception 'Email is required'; end if;
  if p_auth_user_id is not null then
    select lower(u.email) into actor_email from auth.users u where u.id=p_auth_user_id;
    if actor_email is not null and actor_email<>email then raise exception 'Checkout email must match the signed-in account'; end if;
  end if;
  update public.ticketing_inventory_holds set checkout_customer=p_customer,checkout_idempotency_key=p_idempotency_key,
    checkout_auth_user_id=p_auth_user_id,expires_at=greatest(expires_at,now()+interval '32 minutes'),
    -- Once a Checkout Session exists its fee is fixed; a settings change never changes it.
    application_fee_minor=case when provider_checkout_ref is null
      then public.ticketing_application_fee(fee_minor,total_minor) else application_fee_minor end,
    stripe_fee_estimate_minor=case when provider_checkout_ref is null
      then public.ticketing_stripe_fee_estimate(total_minor) else stripe_fee_estimate_minor end
   where id=h.id returning * into h;
  select coalesce(jsonb_agg(jsonb_build_object('name',p.name,'quantity',hi.quantity,'unitPriceMinor',hi.unit_price_minor)
           order by p.name),'[]'::jsonb) into items
    from public.ticketing_hold_items hi join public.ticketing_products p on p.id=hi.product_id where hi.hold_id=h.id;
  select ew.data->>'name' into event_name from public.events ew where ew.id=h.event_id;
  return jsonb_build_object('holdId',h.id,'organizationId',h.organization_id,'eventId',h.event_id,
    'eventName',coalesce(event_name,'Tickets'),'currency',h.currency,'subtotalMinor',h.subtotal_minor,
    'discountMinor',h.discount_minor,'feeMinor',h.fee_minor,'taxMinor',h.tax_minor,'totalMinor',h.total_minor,
    'applicationFeeMinor',h.application_fee_minor,'stripeFeeEstimateMinor',h.stripe_fee_estimate_minor,
    'expiresAt',h.expires_at,'stripeAccount',account.stripe_account,'stripeMode',mode,'email',email,
    'existingSession',h.provider_checkout_ref,'items',items);
end $$;

-- The account a hold's money must land in (the organization's connected account).
create or replace function public.ticketing_hold_account(p_hold uuid)
returns text language sql stable security definer set search_path = public as $$
  select pa.stripe_account from public.ticketing_inventory_holds h
    join public.ticketing_payout_accounts pa on pa.organization_id = h.organization_id
   where h.id = p_hold
$$;

-- A paid Checkout Session becomes an order, only if the money landed in this organization's own
-- account with exactly the fee EventLink set.
drop function if exists public.ticketing_finalize_paid_order(uuid, text, text, text, bigint, text, bigint, text);
create function public.ticketing_finalize_paid_order(p_hold uuid, p_provider text, p_provider_reference text,
  p_charge_ref text, p_amount_minor bigint, p_currency text, p_application_fee_minor bigint, p_destination text,
  p_stripe_fee_minor bigint default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare h public.ticketing_inventory_holds%rowtype; existing public.ticketing_payments%rowtype; result jsonb;
        account text;
begin
  select * into existing from public.ticketing_payments where provider=p_provider and provider_reference=p_provider_reference;
  if existing.id is not null then
    if p_stripe_fee_minor is not null and existing.stripe_fee_minor is null then
      update public.ticketing_payments set stripe_fee_minor=p_stripe_fee_minor,updated_at=now() where id=existing.id;
    end if;
    return jsonb_build_object('orderId',existing.order_id,'status','confirmed','idempotent',true);
  end if;
  select * into h from public.ticketing_inventory_holds where id=p_hold for update;
  if h.id is null then raise exception 'Hold not found'; end if;
  if h.checkout_customer is null or h.checkout_idempotency_key is null then raise exception 'Checkout was not prepared for this hold'; end if;
  select pa.stripe_account into account from public.ticketing_payout_accounts pa where pa.organization_id=h.organization_id;
  if account is null or p_destination is distinct from account then
    raise exception 'Payment was made to a different Stripe account than this organization''s';
  end if;
  if p_amount_minor<>h.total_minor then
    raise exception 'Payment amount % does not match the order total %',p_amount_minor,h.total_minor;
  end if;
  if upper(p_currency)<>h.currency then raise exception 'Payment currency does not match the order'; end if;
  if coalesce(p_application_fee_minor,0)<>h.application_fee_minor then
    raise exception 'EventLink fee % does not match the order''s %',coalesce(p_application_fee_minor,0),h.application_fee_minor;
  end if;
  result:=public.ticketing_materialize_order(h.id,h.checkout_customer,h.checkout_idempotency_key,h.checkout_auth_user_id,'paid');
  insert into public.ticketing_payments(order_id,provider,provider_reference,status,amount_minor,currency,idempotency_key,
    application_fee_minor,provider_charge_ref,destination_account,stripe_fee_estimate_minor,stripe_fee_minor,charge_model)
  values((result->>'orderId')::uuid,p_provider,p_provider_reference,'succeeded',p_amount_minor,h.currency,
    'checkout-'||h.id::text,h.application_fee_minor,p_charge_ref,p_destination,h.stripe_fee_estimate_minor,
    p_stripe_fee_minor,'direct')
  on conflict (provider,provider_reference) do nothing;
  return result;
end $$;

-- Stripe's application fee object names the charge it came from.
create or replace function public.ticketing_note_application_fee(p_charge_ref text, p_fee_ref text, p_amount_minor bigint)
returns void language sql security definer set search_path = public as $$
  update public.ticketing_payments set application_fee_ref = p_fee_ref, updated_at = now()
   where provider = 'stripe' and provider_charge_ref = p_charge_ref and application_fee_ref is null
$$;

-- ---------------------------------------------------------------------------------------------
-- Disputes (on the promoter's account; the promoter submits the evidence draft)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_disputes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  order_id uuid references public.ticketing_orders(id) on delete set null,
  payment_id uuid references public.ticketing_payments(id) on delete set null,
  provider_dispute_ref text not null unique,
  stripe_account text not null,
  amount_minor bigint not null default 0,
  currency character(3) not null default 'USD',
  reason text not null default '',
  status text not null default 'needs_response',
  evidence_due_by timestamptz,
  evidence_staged_at timestamptz,
  evidence_submitted_at timestamptz,
  evidence_submitted_by uuid references auth.users(id) on delete set null,
  promoter_note text not null default '',
  outcome text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ticketing_disputes_outcome_check check (outcome is null or outcome in ('won', 'lost')),
  constraint ticketing_disputes_note_check check (char_length(promoter_note) <= 5000)
);
create index if not exists ticketing_disputes_org_idx on public.ticketing_disputes(organization_id, created_at desc);
alter table public.ticketing_disputes enable row level security;
revoke all on public.ticketing_disputes from public, anon, authenticated;
grant select on public.ticketing_disputes to authenticated;
grant all on public.ticketing_disputes to service_role;
create policy ticketing_disputes_finance_read on public.ticketing_disputes for select to authenticated
  using (public.ticketing_has_capability(organization_id, 'ticketing.finance'));

-- Records (or updates) a dispute from a Stripe event on a connected account.
create or replace function public.ticketing_record_dispute(p_account text, p_dispute jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pay public.ticketing_payments%rowtype; o public.ticketing_orders%rowtype; org uuid; saved public.ticketing_disputes%rowtype;
begin
  select * into pay from public.ticketing_payments
   where provider='stripe' and provider_reference=p_dispute->>'paymentIntent';
  if pay.id is null then return jsonb_build_object('status','ignored'); end if;
  select * into o from public.ticketing_orders where id=pay.order_id;
  select pa.organization_id into org from public.ticketing_payout_accounts pa where pa.stripe_account=p_account;
  -- The dispute must be on the account the order's money went to.
  if org is null or org<>o.organization_id or pay.destination_account is distinct from p_account then
    return jsonb_build_object('status','ignored');
  end if;
  insert into public.ticketing_disputes(organization_id,order_id,payment_id,provider_dispute_ref,stripe_account,
    amount_minor,currency,reason,status,evidence_due_by,outcome)
  values(org,o.id,pay.id,p_dispute->>'id',p_account,coalesce((p_dispute->>'amount')::bigint,0),
    upper(coalesce(nullif(p_dispute->>'currency',''),'USD')),coalesce(p_dispute->>'reason',''),
    coalesce(nullif(p_dispute->>'status',''),'needs_response'),nullif(p_dispute->>'evidenceDueBy','')::timestamptz,
    case p_dispute->>'status' when 'won' then 'won' when 'lost' then 'lost' end)
  on conflict (provider_dispute_ref) do update set status=excluded.status,
    evidence_due_by=coalesce(excluded.evidence_due_by,ticketing_disputes.evidence_due_by),
    outcome=coalesce(excluded.outcome,ticketing_disputes.outcome),updated_at=now()
  returning * into saved;
  return jsonb_build_object('status','recorded','disputeId',saved.id,'organizationId',org,'orderId',o.id,
    'evidenceStaged',saved.evidence_staged_at is not null);
end $$;

-- What EventLink knows about a disputed order: the evidence draft is built from this.
create or replace function public.ticketing_dispute_facts(p_dispute uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'orderId', o.id,
    'purchasedAt', coalesce(o.confirmed_at, o.created_at),
    'customerName', coalesce(o.purchaser_snapshot->>'name', ''),
    'customerEmail', coalesce(o.purchaser_snapshot->>'email', ''),
    'eventName', coalesce(ew.data->>'name', ''),
    'eventDate', coalesce(ew.data->>'date', ''),
    'venue', coalesce(ew.data->>'venue', ''),
    'refundPolicy', coalesce(o.policy_snapshot->>'refund', ''),
    'note', d.promoter_note,
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('admissionNumber', t.admission_number,
        'tierName', coalesce(oi.product_snapshot->>'name', 'Admission'), 'status', t.status) order by t.admission_number)
        from public.ticketing_tickets t join public.ticketing_order_items oi on oi.id = t.order_item_id
       where t.order_id = o.id), '[]'::jsonb),
    'scans', coalesce((select jsonb_agg(jsonb_build_object('occurredAt', s.occurred_at, 'admissionNumber', t.admission_number,
        'result', s.result, 'device', coalesce(dev.name, 'Unknown device'),
        'staff', coalesce(nullif(p.display_name, ''), 'Staff')) order by s.occurred_at)
        from public.ticketing_scan_events s join public.ticketing_tickets t on t.id = s.ticket_id
        left join public.ticketing_scanner_devices dev on dev.id = s.device_id
        left join public.profiles p on p.user_id = s.actor_user_id
       where t.order_id = o.id), '[]'::jsonb))
    from public.ticketing_disputes d
    join public.ticketing_orders o on o.id = d.order_id
    left join public.events ew on ew.id = o.event_id
   where d.id = p_dispute
$$;

create or replace function public.ticketing_mark_dispute_evidence(p_dispute uuid, p_submitted boolean, p_actor uuid default null,
  p_note text default null)
returns void language sql security definer set search_path = public as $$
  update public.ticketing_disputes set
    evidence_staged_at = coalesce(evidence_staged_at, now()),
    evidence_submitted_at = case when p_submitted then now() else evidence_submitted_at end,
    evidence_submitted_by = case when p_submitted then p_actor else evidence_submitted_by end,
    promoter_note = coalesce(left(p_note, 5000), promoter_note),
    status = case when p_submitted then 'under_review' else status end,
    updated_at = now()
   where id = p_dispute
$$;

-- Finances › Disputes for the organization being worked in.
create or replace function public.ticketing_list_disputes(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_finance_org(p_org);
begin
  if org is null then raise exception 'Access denied'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'orderId', d.order_id, 'amountMinor', d.amount_minor, 'currency', d.currency, 'reason', d.reason,
      'status', d.status, 'evidenceDueBy', d.evidence_due_by, 'evidenceStaged', d.evidence_staged_at is not null,
      'evidenceSubmittedAt', d.evidence_submitted_at, 'note', d.promoter_note, 'outcome', d.outcome,
      'buyer', coalesce(o.purchaser_snapshot->>'name', ''), 'eventName', coalesce(ew.data->>'name', ''),
      'createdAt', d.created_at) order by d.created_at desc)
    from public.ticketing_disputes d
    left join public.ticketing_orders o on o.id = d.order_id
    left join public.events ew on ew.id = o.event_id
   where d.organization_id = org), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Payout accounts and payouts
-- ---------------------------------------------------------------------------------------------
-- A promoter disconnected their account from EventLink (Standard accounts can).
create or replace function public.ticketing_disconnect_payout_account(p_account text)
returns uuid language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  update public.ticketing_payout_accounts set charges_enabled = false, payouts_enabled = false,
    disconnected_at = now(), updated_at = now()
   where stripe_account = p_account returning organization_id into org;
  if org is not null then perform public.ticketing_sync_provider_state(org); end if;
  return org;
end $$;

-- A new account for an organization (for example after it disconnected the old one) starts connected.
create or replace function public.ticketing_upsert_payout_account(p_org uuid, p_account text, p_fields jsonb)
returns public.ticketing_payout_accounts language plpgsql security definer set search_path = public as $$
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
    disconnected_at=case when excluded.stripe_account is distinct from ticketing_payout_accounts.stripe_account
      then null else ticketing_payout_accounts.disconnected_at end,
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

create or replace function public.ticketing_note_payout_fee(p_payout_ref text, p_fee_minor bigint)
returns void language sql security definer set search_path = public as $$
  update public.ticketing_payouts set fee_minor = p_fee_minor, fee_recovered_at = now(), updated_at = now()
   where provider_payout_ref = p_payout_ref and fee_recovered_at is null
$$;

-- ---------------------------------------------------------------------------------------------
-- What promoters see: EventLink's fee and Stripe's fee per order
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_finance_summary(p_from timestamptz default null, p_to timestamptz default null,
  p_event text default null, p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid; totals jsonb; daily jsonb; events jsonb; recent jsonb;
begin
  select s.organization_id into org from public.ticketing_settings s
   where (p_org is null or s.organization_id=p_org) and (public.ticketing_has_capability(s.organization_id,'ticketing.finance')
      or public.ticketing_has_capability(s.organization_id,'ticketing.reports'))
   order by (public.current_org_role(s.organization_id) is null), s.created_at limit 1;
  if org is null then raise exception 'Access denied'; end if;
  with scoped as (
    select o.*, coalesce(pay.application_fee_minor,0) as eventlink_fee, pay.stripe_fee_minor as stripe_fee,
           coalesce(pay.stripe_fee_estimate_minor,0) as stripe_estimate
      from public.ticketing_orders o
      left join lateral (select p.* from public.ticketing_payments p where p.order_id=o.id order by p.created_at limit 1) pay on true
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
    'eventLinkFeesMinor',coalesce(sum(eventlink_fee),0),
    'stripeFeesMinor',coalesce(sum(coalesce(stripe_fee,stripe_estimate)) filter (where channel='online'),0),
    'orders',count(*),
    'disputed',count(*) filter (where status='disputed')),
    coalesce((select jsonb_agg(d order by d->>'day') from (
      select jsonb_build_object('day',to_char(date_trunc('day',coalesce(confirmed_at,created_at)),'YYYY-MM-DD'),
        'grossMinor',sum(subtotal_minor-discount_minor),
        'refundsMinor',sum(refunded_minor)) d
        from scoped group by date_trunc('day',coalesce(confirmed_at,created_at))) x),'[]'::jsonb),
    coalesce((select jsonb_agg(e order by e->>'eventId') from (
      select jsonb_build_object('eventId',event_id,'grossMinor',sum(subtotal_minor-discount_minor),
        'refundsMinor',sum(refunded_minor),'orders',count(*),'eventLinkFeesMinor',sum(eventlink_fee)) e
        from scoped group by event_id) y),'[]'::jsonb),
    coalesce((select jsonb_agg(r order by r->>'at' desc) from (
      select jsonb_build_object('orderId',id,'eventId',event_id,'at',coalesce(confirmed_at,created_at),
        'buyer',coalesce(purchaser_snapshot->>'name',''),'totalMinor',total_minor,'serviceFeeMinor',fee_minor,
        'eventLinkFeeMinor',eventlink_fee,'stripeFeeMinor',coalesce(stripe_fee,stripe_estimate),
        'stripeFeeEstimated',stripe_fee is null,
        'youReceiveMinor',greatest(total_minor-eventlink_fee-coalesce(stripe_fee,stripe_estimate),0),
        'refundedMinor',refunded_minor) r
        from scoped where channel='online' order by coalesce(confirmed_at,created_at) desc limit 50) z),'[]'::jsonb)
    into totals,daily,events,recent
    from scoped;
  return totals||jsonb_build_object('daily',daily,'events',events,'recentOrders',recent);
end $$;

create or replace function public.ticketing_order_details(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o public.ticketing_orders%rowtype; pay public.ticketing_payments%rowtype;
begin
  select * into o from public.ticketing_orders where id = p_order;
  if o.id is null or not public.ticketing_can_handle_order(o.organization_id) then raise exception 'Access denied'; end if;
  select * into pay from public.ticketing_payments where order_id = o.id order by created_at limit 1;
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
                    from public.ticketing_refunds r where r.order_id = o.id), '[]'::jsonb),
    'fees', case when pay.id is null then null else jsonb_build_object(
      'serviceFeeMinor', o.fee_minor, 'eventLinkFeeMinor', pay.application_fee_minor,
      'stripeFeeMinor', coalesce(pay.stripe_fee_minor, pay.stripe_fee_estimate_minor),
      'stripeFeeEstimated', pay.stripe_fee_minor is null,
      'youReceiveMinor', greatest(o.total_minor - pay.application_fee_minor
        - coalesce(pay.stripe_fee_minor, pay.stripe_fee_estimate_minor), 0)) end);
end $$;

-- Platform owner: the split settings (the admin screen comes with the fee settings work).
create or replace function public.ticketing_update_fee_split(p_share_bps integer, p_stripe_bps integer,
  p_stripe_fixed_minor bigint, p_instant_bps integer, p_instant_min_minor bigint, p_instant_pass_through boolean,
  p_version integer)
returns public.ticketing_platform_settings language plpgsql security definer set search_path = public as $$
declare saved public.ticketing_platform_settings%rowtype;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  update public.ticketing_platform_settings set platform_fee_share_bps = p_share_bps, stripe_fee_estimate_bps = p_stripe_bps,
    stripe_fee_estimate_fixed_minor = p_stripe_fixed_minor, instant_payout_fee_bps = p_instant_bps,
    instant_payout_fee_min_minor = p_instant_min_minor, instant_payout_pass_through = p_instant_pass_through,
    version = version + 1, updated_by = auth.uid(), updated_at = now()
   where id and version = p_version returning * into saved;
  if saved.id is null then raise exception 'Fee settings changed elsewhere; refresh and try again'; end if;
  return saved;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants: new and re-created functions start closed, then open to exactly who calls them.
-- ---------------------------------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.ticketing_stripe_fee_estimate(bigint)',
    'public.ticketing_application_fee(bigint, bigint)',
    'public.ticketing_hold_account(uuid)',
    'public.ticketing_finalize_paid_order(uuid, text, text, text, bigint, text, bigint, text, bigint)',
    'public.ticketing_note_application_fee(text, text, bigint)',
    'public.ticketing_record_dispute(text, jsonb)',
    'public.ticketing_dispute_facts(uuid)',
    'public.ticketing_mark_dispute_evidence(uuid, boolean, uuid, text)',
    'public.ticketing_disconnect_payout_account(text)',
    'public.ticketing_note_payout_fee(text, bigint)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array[
    'public.ticketing_list_disputes(uuid)',
    'public.ticketing_update_fee_split(integer, integer, bigint, integer, bigint, boolean, integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end $$;
