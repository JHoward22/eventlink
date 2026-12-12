-- Phase 7: each promoter's public page (/<slug>), a link-in-bio page: name, logo, bio, links, then
-- their EventLink events and their Posh/Eventbrite/other events (which link out). Never another
-- organization's events.

-- ---------------------------------------------------------------------------------------------
-- Signed-out visitors (anon) load public pages: every page load checks the schema version.
-- ---------------------------------------------------------------------------------------------
grant execute on function public.get_ticketing_schema_version() to anon;

-- ---------------------------------------------------------------------------------------------
-- The profile: a short bio and up to 6 links
-- ---------------------------------------------------------------------------------------------
alter table public.organizations
  add column if not exists bio text not null default '',
  add column if not exists links jsonb not null default '[]'::jsonb;
alter table public.organizations drop constraint if exists organizations_bio_check;
alter table public.organizations add constraint organizations_bio_check check (char_length(bio) <= 300);
alter table public.organizations drop constraint if exists organizations_links_check;
alter table public.organizations add constraint organizations_links_check
  check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 6);

-- Clean links: an array of up to 6 {kind, url}, https only.
create or replace function public.organization_clean_links(p_links jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare item jsonb; out jsonb := '[]'::jsonb; kind text; url text;
begin
  if p_links is null or jsonb_typeof(p_links) = 'null' then return '[]'::jsonb; end if;
  if jsonb_typeof(p_links) <> 'array' then raise exception 'Links must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p_links) > 6 then raise exception 'Add up to 6 links' using errcode = '22023'; end if;
  for item in select value from jsonb_array_elements(p_links) loop
    kind := lower(trim(coalesce(item ->> 'kind', '')));
    url := trim(coalesce(item ->> 'url', ''));
    if kind not in ('instagram', 'tiktok', 'x', 'youtube', 'spotify', 'website') then
      raise exception 'Unknown link type' using errcode = '22023';
    end if;
    if url !~ '^https://[^\s/$.?#][^\s]*$' or char_length(url) > 500 then
      raise exception 'Use an https link (up to 500 characters)' using errcode = '22023';
    end if;
    out := out || jsonb_build_array(jsonb_build_object('kind', kind, 'url', url));
  end loop;
  return out;
end $$;

-- Owners rename their organization, change its page address, logo, bio or links.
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
  if p_changes ? 'bio' then
    v := trim(coalesce(p_changes ->> 'bio', ''));
    if char_length(v) > 300 then raise exception 'Keep the bio under 300 characters' using errcode = '22023'; end if;
    o.bio := v;
  end if;
  if p_changes ? 'links' then
    o.links := public.organization_clean_links(p_changes -> 'links');
  end if;
  update public.organizations set name = o.name, slug = o.slug, logo_url = o.logo_url, bio = o.bio, links = o.links,
    updated_at = now() where id = p_org;
  return jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logoUrl', o.logo_url, 'bio', o.bio,
    'links', o.links);
end $$;

-- A promoter's public page header (its events come from the catalog, archive and external listings).
create or replace function public.ticketing_public_organization(p_org_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logoUrl', o.logo_url,
                            'contactEmail', ts.public_contact_email, 'bio', o.bio, 'links', o.links)
    from public.organizations o
    left join public.ticketing_settings ts on ts.organization_id = o.id
   where o.slug = lower(trim(coalesce(p_org_slug, '')))
$$;

-- ---------------------------------------------------------------------------------------------
-- Past events on the page: only ones that were published (never a draft that's now in the past).
-- ---------------------------------------------------------------------------------------------
create or replace function public.ticketing_public_archive(p_slug text default null, p_org_slug text default null)
returns table(event_id text, public_slug text, name text, event_type text, event_date text, venue text, city text,
  timezone text, doors_time text, show_time text, artwork_url text, description text)
language sql stable security definer set search_path = public as $$
  select te.event_id,te.public_slug,ew.data->>'name',ew.data->>'type',ew.data->>'date',
         ew.data->>'venue',ew.data->>'city',ew.data->>'timezone',ew.data#>>'{brief,doors}',
         ew.data#>>'{brief,showStart}',te.artwork_url,te.public_description
    from public.ticketing_events te
    join public.events ew on ew.id=te.event_id
   where te.archive_visible and te.event_id not like 'general-%'
     and te.publication_status in ('published', 'ended')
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

-- ---------------------------------------------------------------------------------------------
-- Events on other platforms (Posh, Eventbrite, anything else): shown on the page, link out
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ticketing_external_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  platform text not null,
  title text not null,
  starts_at timestamptz not null,
  venue text not null default '',
  city text not null default '',
  image_url text,
  ticket_url text not null,
  external_ref text,
  hidden boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ticketing_external_listings_platform_check check (platform in ('posh', 'eventbrite', 'other')),
  constraint ticketing_external_listings_title_check check (char_length(trim(title)) between 1 and 160),
  constraint ticketing_external_listings_venue_check check (char_length(venue) <= 160 and char_length(city) <= 120),
  constraint ticketing_external_listings_ticket_url_check check (ticket_url ~ '^https://' and char_length(ticket_url) <= 1000),
  constraint ticketing_external_listings_image_url_check check (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 1000)),
  constraint ticketing_external_listings_ref_check check (external_ref is null or char_length(external_ref) between 1 and 200)
);
create unique index if not exists ticketing_external_listings_ref_key
  on public.ticketing_external_listings(organization_id, platform, external_ref) where external_ref is not null;
create index if not exists ticketing_external_listings_org_idx on public.ticketing_external_listings(organization_id, starts_at);
alter table public.ticketing_external_listings enable row level security;
revoke all on public.ticketing_external_listings from public, anon, authenticated;
grant all on public.ticketing_external_listings to service_role;

create or replace function public.ticketing_external_listing_json(l public.ticketing_external_listings)
returns jsonb language sql immutable as $$
  select jsonb_build_object('id', l.id, 'platform', l.platform, 'title', l.title, 'startsAt', l.starts_at,
    'venue', l.venue, 'city', l.city, 'imageUrl', l.image_url, 'ticketUrl', l.ticket_url,
    'externalRef', l.external_ref, 'hidden', l.hidden)
$$;

-- Managers: every listing, hidden ones included.
create or replace function public.ticketing_list_external_listings(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org);
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  return coalesce((select jsonb_agg(public.ticketing_external_listing_json(l) order by l.starts_at desc)
    from public.ticketing_external_listings l where l.organization_id = org), '[]'::jsonb);
end $$;

-- Add or change one (by id, or by platform + external ref: picking the same Eventbrite event again updates it).
create or replace function public.ticketing_save_external_listing(p_listing jsonb, p_org uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org); saved public.ticketing_external_listings%rowtype;
        lid uuid; v_platform text; v_title text; starts timestamptz; ticket text; image text; ref text;
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  if jsonb_typeof(p_listing) is distinct from 'object' then raise exception 'Invalid event' using errcode = '22023'; end if;
  v_platform := lower(coalesce(p_listing ->> 'platform', 'other'));
  if v_platform not in ('posh', 'eventbrite', 'other') then raise exception 'Choose Posh, Eventbrite or Other' using errcode = '22023'; end if;
  v_title := trim(coalesce(p_listing ->> 'title', ''));
  if char_length(v_title) not between 1 and 160 then raise exception 'Name the event (up to 160 characters)' using errcode = '22023'; end if;
  begin
    starts := (p_listing ->> 'startsAt')::timestamptz;
  exception when others then starts := null;
  end;
  if starts is null then raise exception 'Add the date and time' using errcode = '22023'; end if;
  ticket := trim(coalesce(p_listing ->> 'ticketUrl', ''));
  if ticket !~ '^https://[^\s/$.?#][^\s]*$' or char_length(ticket) > 1000 then
    raise exception 'Add the ticket link (https)' using errcode = '22023';
  end if;
  image := nullif(trim(coalesce(p_listing ->> 'imageUrl', '')), '');
  if image is not null and (image !~ '^https://' or char_length(image) > 1000) then
    raise exception 'Use an https link for the flyer' using errcode = '22023';
  end if;
  ref := nullif(left(trim(coalesce(p_listing ->> 'externalRef', '')), 200), '');
  lid := nullif(p_listing ->> 'id', '')::uuid;
  if lid is null and ref is not null then
    select id into lid from public.ticketing_external_listings
     where organization_id = org and ticketing_external_listings.platform = v_platform and external_ref = ref;
  end if;
  if lid is null then
    insert into public.ticketing_external_listings(organization_id, platform, title, starts_at, venue, city, image_url,
      ticket_url, external_ref, hidden, created_by)
    values (org, v_platform, v_title, starts, left(trim(coalesce(p_listing ->> 'venue', '')), 160),
      left(trim(coalesce(p_listing ->> 'city', '')), 120), image, ticket, ref,
      coalesce((p_listing ->> 'hidden')::boolean, false), auth.uid())
    returning * into saved;
  else
    update public.ticketing_external_listings set platform = v_platform, title = v_title,
      starts_at = starts, venue = left(trim(coalesce(p_listing ->> 'venue', '')), 160),
      city = left(trim(coalesce(p_listing ->> 'city', '')), 120), image_url = image, ticket_url = ticket,
      external_ref = coalesce(ref, external_ref), hidden = coalesce((p_listing ->> 'hidden')::boolean, hidden),
      updated_at = now()
     where id = lid and organization_id = org
    returning * into saved;
    if saved.id is null then raise exception 'Event not found'; end if;
  end if;
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (org, auth.uid(), 'ticketing.external_listing_saved', 'ticketing_external_listings', saved.id::text,
    jsonb_build_object('platform', saved.platform, 'title', saved.title));
  return public.ticketing_external_listing_json(saved);
end $$;

create or replace function public.ticketing_delete_external_listing(p_id uuid, p_org uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare org uuid := public.ticketing_home_org(p_org);
begin
  if org is null or not public.ticketing_has_capability(org, 'ticketing.manage') then raise exception 'Access denied'; end if;
  delete from public.ticketing_external_listings where id = p_id and organization_id = org;
  if not found then return false; end if;
  insert into public.ticketing_audit_events(organization_id, actor_user_id, action, subject_table, subject_ref, metadata)
  values (org, auth.uid(), 'ticketing.external_listing_deleted', 'ticketing_external_listings', p_id::text, '{}'::jsonb);
  return true;
end $$;

-- The page: one promoter's visible listings (upcoming first; past ones for 90 days). An unknown or
-- missing address returns nothing; there is no cross-promoter list.
create or replace function public.ticketing_public_external_listings(p_org_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.ticketing_external_listing_json(l) - 'hidden' - 'externalRef'
           order by (l.starts_at < now()), case when l.starts_at >= now() then l.starts_at end asc, l.starts_at desc),
         '[]'::jsonb)
    from public.ticketing_external_listings l
    join public.organizations o on o.id = l.organization_id
   where o.slug = lower(trim(coalesce(p_org_slug, '')))
     and not l.hidden
     and l.starts_at > now() - interval '90 days'
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.organization_clean_links(jsonb)',
    'public.ticketing_external_listing_json(public.ticketing_external_listings)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  foreach fn in array array[
    'public.ticketing_list_external_listings(uuid)',
    'public.ticketing_save_external_listing(jsonb, uuid)',
    'public.ticketing_delete_external_listing(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
  -- Public page reads: anyone.
  revoke all on function public.ticketing_public_external_listings(text) from public;
  grant execute on function public.ticketing_public_external_listings(text) to anon, authenticated, service_role;
  revoke all on function public.ticketing_public_organization(text) from public;
  grant execute on function public.ticketing_public_organization(text) to anon, authenticated, service_role;
  revoke all on function public.ticketing_public_archive(text, text) from public;
  grant execute on function public.ticketing_public_archive(text, text) to anon, authenticated, service_role;
  revoke all on function public.update_organization(uuid, jsonb) from public, anon;
  grant execute on function public.update_organization(uuid, jsonb) to authenticated, service_role;
end $$;
