-- Phase 3: EventLink's fee defaults, and one save for every platform money setting.
--
-- Buyer service fee 10% of (subtotal − discount) + $0.99 per paid ticket, no cap (the same as Posh).
-- EventLink keeps 60% of the service fee left after an estimated Stripe card fee of 2.9% + 30¢.
-- These are the numbers src/covert/fees.test.ts and supabase/tests/fees_check.sql check.

-- Fresh databases start with the right numbers.
alter table public.ticketing_platform_settings
  alter column service_fee_bps set default 1000,
  alter column service_fee_fixed_minor set default 99,
  alter column platform_fee_share_bps set default 6000,
  alter column stripe_fee_estimate_bps set default 290,
  alter column stripe_fee_estimate_fixed_minor set default 30;

-- The live row only gets them if nobody has set a fee yet (it still charges 0% + $0).
update public.ticketing_platform_settings
   set service_fee_bps = 1000, service_fee_fixed_minor = 99, service_fee_cap_minor = null,
       platform_fee_share_bps = 6000, stripe_fee_estimate_bps = 290, stripe_fee_estimate_fixed_minor = 30,
       version = version + 1, updated_at = now()
 where id and service_fee_bps = 0 and service_fee_fixed_minor = 0;

-- Platform › Fees saves everything at once, so the buyer fee and EventLink's share never drift.
create or replace function public.ticketing_update_platform_settings(p_bps integer, p_fixed_minor bigint,
  p_cap_minor bigint, p_stripe_mode text, p_share_bps integer, p_stripe_bps integer, p_stripe_fixed_minor bigint,
  p_instant_bps integer, p_instant_min_minor bigint, p_instant_pass_through boolean, p_version integer)
returns public.ticketing_platform_settings language plpgsql security definer set search_path = public as $$
declare saved public.ticketing_platform_settings%rowtype; org record;
begin
  if not public.ticketing_is_platform_admin() then raise exception 'Access denied'; end if;
  update public.ticketing_platform_settings set
    service_fee_bps = p_bps, service_fee_fixed_minor = p_fixed_minor, service_fee_cap_minor = p_cap_minor,
    stripe_mode = p_stripe_mode, platform_fee_share_bps = p_share_bps, stripe_fee_estimate_bps = p_stripe_bps,
    stripe_fee_estimate_fixed_minor = p_stripe_fixed_minor, instant_payout_fee_bps = p_instant_bps,
    instant_payout_fee_min_minor = p_instant_min_minor, instant_payout_pass_through = p_instant_pass_through,
    version = version + 1, updated_by = auth.uid(), updated_at = now()
   where id and version = p_version returning * into saved;
  if saved.id is null then raise exception 'Fee settings changed elsewhere; refresh and try again'; end if;
  for org in select organization_id from public.ticketing_settings loop
    perform public.ticketing_sync_provider_state(org.organization_id);
  end loop;
  return saved;
end $$;

drop function if exists public.ticketing_update_platform_fees(integer, bigint, bigint, text, integer);
drop function if exists public.ticketing_update_fee_split(integer, integer, bigint, integer, bigint, boolean, integer);

revoke all on function public.ticketing_update_platform_settings(integer, bigint, bigint, text, integer, integer,
  bigint, integer, bigint, boolean, integer) from public, anon, authenticated;
grant execute on function public.ticketing_update_platform_settings(integer, bigint, bigint, text, integer, integer,
  bigint, integer, bigint, boolean, integer) to authenticated, service_role;
