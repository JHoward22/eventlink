-- Phase 8: legal acceptance, buyer disclosures, card statement labels, and platform dispute health.

-- ---------------------------------------------------------------------------------------------
-- Versioned legal documents and append-only promoter acceptance
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_legal_documents (
  document text not null,
  version text not null,
  title text not null,
  current boolean not null default false,
  published_at timestamptz not null default now(),
  primary key (document, version),
  constraint ticketing_legal_documents_document_check
    check (document in ('promoter_agreement', 'platform_terms', 'buyer_terms')),
  constraint ticketing_legal_documents_version_check check (char_length(version) between 1 and 80)
);
create unique index if not exists ticketing_legal_documents_one_current
  on public.ticketing_legal_documents(document) where current;

insert into public.ticketing_legal_documents(document, version, title, current)
values
  ('promoter_agreement', '2026-12-placeholder-v1', 'Promoter Agreement', true),
  ('platform_terms', '2026-12-placeholder-v1', 'Platform Terms', true),
  ('buyer_terms', '2026-12-placeholder-v1', 'Buyer Terms', true)
on conflict (document, version) do update set title = excluded.title, current = excluded.current;

create table if not exists public.ticketing_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document text not null,
  version text not null,
  accepted_at timestamptz not null default now(),
  evidence jsonb not null default '{}'::jsonb,
  constraint ticketing_legal_acceptances_document_check
    check (document in ('promoter_agreement', 'platform_terms')),
  constraint ticketing_legal_acceptances_evidence_check check (jsonb_typeof(evidence) = 'object'),
  unique (user_id, organization_id, document, version)
);
create index if not exists ticketing_legal_acceptances_org_idx
  on public.ticketing_legal_acceptances(organization_id, document, accepted_at desc);
alter table public.ticketing_legal_documents enable row level security;
alter table public.ticketing_legal_acceptances enable row level security;
revoke all on public.ticketing_legal_documents from public, anon, authenticated;
revoke all on public.ticketing_legal_acceptances from public, anon, authenticated;
grant all on public.ticketing_legal_documents, public.ticketing_legal_acceptances to service_role;

create or replace function public.ticketing_legal_acceptances_append_only()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'Legal acceptances are append-only' using errcode = '55000';
end $$;
drop trigger if exists ticketing_legal_acceptances_append_only on public.ticketing_legal_acceptances;
create trigger ticketing_legal_acceptances_append_only before update or delete
on public.ticketing_legal_acceptances for each row
execute function public.ticketing_legal_acceptances_append_only();

create or replace function public.ticketing_current_legal_documents()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'document', d.document, 'version', d.version, 'title', d.title, 'publishedAt', d.published_at)
    order by d.document), '[]'::jsonb)
  from public.ticketing_legal_documents d where d.current
$$;

create or replace function public.ticketing_validate_legal_payload(p_documents jsonb, p_required text[])
returns void language plpgsql stable security definer set search_path = public as $$
declare doc text; wanted text; supplied text;
begin
  if jsonb_typeof(p_documents) is distinct from 'object' then
    raise exception 'Accept the current legal documents to continue' using errcode = '22023';
  end if;
  foreach doc in array p_required loop
    select version into wanted from public.ticketing_legal_documents
      where document = doc and current;
    supplied := nullif(trim(coalesce(p_documents ->> doc, '')), '');
    if wanted is null or supplied is distinct from wanted then
      raise exception 'Accept the current % to continue', replace(doc, '_', ' ') using errcode = '22023';
    end if;
  end loop;
end $$;

create or replace function public.ticketing_legal_status(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); org uuid := public.ticketing_home_org(p_org); missing jsonb;
begin
  if me is null then raise exception 'Sign in to continue' using errcode = '28000'; end if;
  if org is null or not public.is_org_owner(org) then raise exception 'Access denied' using errcode = '42501'; end if;
  if public.ticketing_is_platform_admin() then
    return jsonb_build_object('organizationId', org, 'required', false, 'missing', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('document', d.document, 'version', d.version,
      'title', d.title) order by d.document), '[]'::jsonb)
    into missing
    from public.ticketing_legal_documents d
   where d.current and d.document in ('promoter_agreement', 'platform_terms')
     and not exists (
       select 1 from public.ticketing_legal_acceptances a
        where a.user_id = me and a.organization_id = org
          and a.document = d.document and a.version = d.version
     );
  return jsonb_build_object('organizationId', org, 'required', jsonb_array_length(missing) > 0,
    'missing', missing);
end $$;

create or replace function public.ticketing_accept_legal(p_org uuid, p_documents jsonb,
  p_evidence jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); doc text; wanted text;
begin
  if me is null then raise exception 'Sign in to continue' using errcode = '28000'; end if;
  if not public.is_org_owner(p_org) then raise exception 'Access denied' using errcode = '42501'; end if;
  if public.ticketing_is_platform_admin() then return public.ticketing_legal_status(p_org); end if;
  perform public.ticketing_validate_legal_payload(p_documents,
    array['promoter_agreement', 'platform_terms']::text[]);
  if jsonb_typeof(coalesce(p_evidence, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid acceptance evidence' using errcode = '22023';
  end if;
  foreach doc in array array['promoter_agreement', 'platform_terms']::text[] loop
    select version into wanted from public.ticketing_legal_documents where document = doc and current;
    insert into public.ticketing_legal_acceptances(user_id, organization_id, document, version, evidence)
    values (me, p_org, doc, wanted, coalesce(p_evidence, '{}'::jsonb))
    on conflict (user_id, organization_id, document, version) do nothing;
  end loop;
  return public.ticketing_legal_status(p_org);
end $$;

-- New self-serve entry point. The organization and both legal acceptances commit together.
create or replace function public.ticketing_create_organization(p_name text, p_slug text,
  p_logo_url text default null, p_documents jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); clean_name text := trim(coalesce(p_name, ''));
        clean_slug text := lower(trim(coalesce(p_slug, ''))); org uuid; doc text; wanted text;
begin
  if me is null then raise exception 'Sign in to create an organization' using errcode = '28000'; end if;
  perform public.ticketing_validate_legal_payload(p_documents,
    array['promoter_agreement', 'platform_terms']::text[]);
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
  perform pg_advisory_xact_lock(hashtextextended('create_organization:' || me::text, 0));
  if (select count(*) from public.organization_memberships m
       where m.user_id = me and m.role = 'owner_admin') >= 10 then
    raise exception 'You can own up to 10 organizations' using errcode = '54000';
  end if;
  begin
    insert into public.organizations(name, slug, logo_url)
    values (clean_name, clean_slug, nullif(trim(p_logo_url), '')) returning id into org;
  exception when unique_violation then
    raise exception 'That page address is taken. Try another one.' using errcode = '23505';
  end;
  insert into public.organization_memberships(organization_id, user_id, role, active, status)
  values (org, me, 'owner_admin', true, 'active');
  foreach doc in array array['promoter_agreement', 'platform_terms']::text[] loop
    select version into wanted from public.ticketing_legal_documents where document = doc and current;
    insert into public.ticketing_legal_acceptances(user_id, organization_id, document, version, evidence)
    values (me, org, doc, wanted, jsonb_build_object('source', 'organization_signup'));
  end loop;
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table,
    subject_ref, metadata)
  values (org, me, 'organization.created', 'organizations', org::text,
    jsonb_build_object('slug', clean_slug, 'legalVersions', p_documents));
  return jsonb_build_object('id', org, 'name', clean_name, 'slug', clean_slug);
end $$;

-- The old RPC can bypass legal acceptance, so it is now fixture/server-only.
revoke all on function public.create_organization(text, text, text) from public, anon, authenticated;
grant execute on function public.create_organization(text, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Buyer terms are accepted when checkout starts and snapshotted on every online order.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_snapshot_buyer_terms()
returns trigger language plpgsql set search_path = public as $$
declare v text := nullif(trim(coalesce(new.purchaser_snapshot ->> 'buyerTermsVersion', '')), '');
        accepted timestamptz := now();
begin
  if new.channel <> 'online' then return new; end if;
  if v is null or not exists (
    select 1 from public.ticketing_legal_documents d
     where d.document = 'buyer_terms' and d.version = v and d.current
  ) then raise exception 'Accept the current buyer terms to continue' using errcode = '22023'; end if;
  new.policy_snapshot := coalesce(new.policy_snapshot, '{}'::jsonb) || jsonb_build_object(
    'buyerTerms', jsonb_build_object('version', v, 'acceptedAt', accepted));
  return new;
end $$;
drop trigger if exists ticketing_orders_snapshot_buyer_terms on public.ticketing_orders;
create trigger ticketing_orders_snapshot_buyer_terms before insert on public.ticketing_orders
for each row execute function public.ticketing_snapshot_buyer_terms();

create or replace function public.ticketing_finalize_free_order(p_hold uuid, p_customer jsonb,
  p_idempotency_key text, p_auth_user_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare h public.ticketing_inventory_holds%rowtype; existing uuid; result jsonb; current_version text;
begin
  select version into current_version from public.ticketing_legal_documents
    where document = 'buyer_terms' and current;
  if nullif(trim(coalesce(p_customer ->> 'buyerTermsVersion', '')), '') is distinct from current_version then
    raise exception 'Accept the current buyer terms to continue' using errcode = '22023';
  end if;
  p_customer := p_customer || jsonb_build_object('buyerTermsAcceptedAt', now());
  select * into h from public.ticketing_inventory_holds where id = p_hold;
  if h.id is null then raise exception 'Hold not found'; end if;
  select id into existing from public.ticketing_orders
    where organization_id = h.organization_id and idempotency_key = p_idempotency_key;
  if existing is null and h.total_minor <> 0 then raise exception 'A verified payment is required'; end if;
  result := public.ticketing_materialize_order(p_hold, p_customer, p_idempotency_key,
    coalesce(p_auth_user_id, auth.uid()), 'free');
  return result - 'idempotent';
end $$;

-- Direct-charge preparation with legal validation and the organization name used for the suffix.
create or replace function public.ticketing_prepare_paid_checkout(p_hold uuid, p_customer jsonb,
  p_idempotency_key text, p_auth_user_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h public.ticketing_inventory_holds%rowtype; account public.ticketing_payout_accounts%rowtype;
        mode text; email text; actor_email text; items jsonb; event_name text; organization_name text;
        current_version text;
begin
  select version into current_version from public.ticketing_legal_documents
    where document = 'buyer_terms' and current;
  if nullif(trim(coalesce(p_customer ->> 'buyerTermsVersion', '')), '') is distinct from current_version then
    raise exception 'Accept the current buyer terms to continue' using errcode = '22023';
  end if;
  p_customer := p_customer || jsonb_build_object('buyerTermsAcceptedAt', now());
  select * into h from public.ticketing_inventory_holds where id = p_hold for update;
  if h.id is null then raise exception 'Hold not found'; end if;
  if h.status <> 'active' or h.expires_at <= now() then raise exception 'Hold expired'; end if;
  if h.total_minor <= 0 then raise exception 'This order is free; no payment is needed'; end if;
  if h.provider_checkout_ref is not null and h.checkout_idempotency_key is distinct from p_idempotency_key then
    raise exception 'Checkout already started for this hold';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 16 then raise exception 'Invalid idempotency key'; end if;
  select stripe_mode into mode from public.ticketing_platform_settings where id;
  select * into account from public.ticketing_payout_accounts where organization_id = h.organization_id;
  if coalesce(mode, 'off') = 'off' or account.organization_id is null or not account.charges_enabled
     or account.disconnected_at is not null then raise exception 'Paid checkout is not available for this event yet'; end if;
  email := lower(trim(coalesce(p_customer ->> 'email', '')));
  if email = '' then raise exception 'Email is required'; end if;
  if p_auth_user_id is not null then
    select lower(u.email) into actor_email from auth.users u where u.id = p_auth_user_id;
    if actor_email is not null and actor_email <> email then raise exception 'Checkout email must match the signed-in account'; end if;
  end if;
  update public.ticketing_inventory_holds set checkout_customer = p_customer,
    checkout_idempotency_key = p_idempotency_key, checkout_auth_user_id = p_auth_user_id,
    expires_at = greatest(expires_at, now() + interval '32 minutes'),
    application_fee_minor = case when provider_checkout_ref is null
      then public.ticketing_application_fee(fee_minor, total_minor) else application_fee_minor end,
    stripe_fee_estimate_minor = case when provider_checkout_ref is null
      then public.ticketing_stripe_fee_estimate(total_minor) else stripe_fee_estimate_minor end
   where id = h.id returning * into h;
  select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'quantity', hi.quantity,
           'unitPriceMinor', hi.unit_price_minor) order by p.name), '[]'::jsonb) into items
    from public.ticketing_hold_items hi join public.ticketing_products p on p.id = hi.product_id
   where hi.hold_id = h.id;
  select ew.data ->> 'name' into event_name from public.events ew where ew.id = h.event_id;
  select o.name into organization_name from public.organizations o where o.id = h.organization_id;
  return jsonb_build_object('holdId', h.id, 'organizationId', h.organization_id, 'eventId', h.event_id,
    'eventName', coalesce(event_name, 'Tickets'), 'organizationName', coalesce(organization_name, 'Tickets'),
    'currency', h.currency, 'subtotalMinor', h.subtotal_minor, 'discountMinor', h.discount_minor,
    'feeMinor', h.fee_minor, 'taxMinor', h.tax_minor, 'totalMinor', h.total_minor,
    'applicationFeeMinor', h.application_fee_minor, 'stripeFeeEstimateMinor', h.stripe_fee_estimate_minor,
    'expiresAt', h.expires_at, 'stripeAccount', account.stripe_account, 'stripeMode', mode, 'email', email,
    'existingSession', h.provider_checkout_ref, 'items', items);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Card statement descriptor synchronization metadata
-- ---------------------------------------------------------------------------------------------
alter table public.ticketing_payout_accounts
  add column if not exists statement_descriptor_suffix text;
alter table public.ticketing_payout_accounts drop constraint if exists ticketing_payout_accounts_descriptor_check;
alter table public.ticketing_payout_accounts add constraint ticketing_payout_accounts_descriptor_check
  check (statement_descriptor_suffix is null or statement_descriptor_suffix ~ '^[A-Z0-9 ]{1,11}$');

-- ---------------------------------------------------------------------------------------------
-- Platform owner: dispute health by organization for the selected period
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_platform_disputes(p_from timestamptz default null,
  p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied' using errcode = '42501'; end if;
  with paid as (
    select o.organization_id, count(*)::bigint as paid_orders
      from public.ticketing_orders o
     where o.confirmed_at >= coalesce(p_from, '-infinity'::timestamptz)
       and o.confirmed_at < coalesce(p_to, 'infinity'::timestamptz)
       and o.payment_status not in ('free', 'pending', 'failed')
     group by o.organization_id
  ), disputes as (
    select d.organization_id, count(*)::bigint as disputes,
      count(*) filter (where d.outcome is null)::bigint as open_disputes,
      count(*) filter (where d.outcome = 'won')::bigint as won_disputes,
      count(*) filter (where d.outcome = 'lost')::bigint as lost_disputes,
      coalesce(sum(d.amount_minor), 0)::bigint as disputed_amount_minor,
      max(d.created_at) as last_dispute_at
      from public.ticketing_disputes d
     where d.created_at >= coalesce(p_from, '-infinity'::timestamptz)
       and d.created_at < coalesce(p_to, 'infinity'::timestamptz)
     group by d.organization_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'organizationId', o.id, 'name', o.name, 'paidOrders', coalesce(p.paid_orders, 0),
    'disputes', coalesce(d.disputes, 0), 'open', coalesce(d.open_disputes, 0),
    'won', coalesce(d.won_disputes, 0), 'lost', coalesce(d.lost_disputes, 0),
    'disputedAmountMinor', coalesce(d.disputed_amount_minor, 0),
    'disputeRate', case when coalesce(p.paid_orders, 0) = 0 then null
      else round(coalesce(d.disputes, 0)::numeric * 100 / p.paid_orders, 4) end,
    'lastDisputeAt', d.last_dispute_at) order by o.name), '[]'::jsonb)
    into result from public.organizations o
    left join paid p on p.organization_id = o.id
    left join disputes d on d.organization_id = o.id
   where exists (
     select 1 from public.ticketing_orders any_paid
      where any_paid.organization_id = o.id
        and any_paid.payment_status not in ('free', 'pending', 'failed')
   );
  return result;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Function permissions: explicit callers only
-- ---------------------------------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.ticketing_validate_legal_payload(jsonb, text[])',
    'public.ticketing_legal_acceptances_append_only()',
    'public.ticketing_snapshot_buyer_terms()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array[
    'public.ticketing_legal_status(uuid)',
    'public.ticketing_accept_legal(uuid, jsonb, jsonb)',
    'public.ticketing_create_organization(text, text, text, jsonb)',
    'public.ticketing_platform_disputes(timestamp with time zone, timestamp with time zone)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
  revoke all on function public.ticketing_current_legal_documents() from public;
  grant execute on function public.ticketing_current_legal_documents() to anon, authenticated, service_role;
  revoke all on function public.ticketing_finalize_free_order(uuid, jsonb, text, uuid) from public, anon, authenticated;
  grant execute on function public.ticketing_finalize_free_order(uuid, jsonb, text, uuid) to service_role;
  revoke all on function public.ticketing_prepare_paid_checkout(uuid, jsonb, text, uuid) from public, anon, authenticated;
  grant execute on function public.ticketing_prepare_paid_checkout(uuid, jsonb, text, uuid) to service_role;
end $$;
