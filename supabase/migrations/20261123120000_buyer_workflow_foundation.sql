-- Buyer prerequisites recovered from hosted final_workflows (20261119144524).
-- Runs after this repository's offers migration, which defines is_offer_decider.
-- Status history and dashboards are created by later repository migrations.
begin;

create table public.favourites (
  buyer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (buyer_id, property_id)
);
create index favourites_property_idx on public.favourites(property_id);
alter table public.favourites enable row level security;
revoke all on public.favourites from anon, authenticated;
grant select, insert, delete on public.favourites to authenticated;
create policy favourites_read on public.favourites for select to authenticated using (buyer_id = (select auth.uid()));
create policy favourites_remove on public.favourites for delete to authenticated using (buyer_id = (select auth.uid()));
create policy favourites_save on public.favourites for insert to authenticated with check (
  buyer_id = (select auth.uid()) and (select private.current_profile_role()) = 'buyer'
  and exists (select 1 from public.properties p where p.id = property_id and p.status = 'active')
);

create table public.rental_applications (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  buyer_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  move_in_date date not null,
  notes text not null default '' check (length(notes) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'pending') = (decided_at is null))
);
create index rental_property_idx on public.rental_applications(property_id);
create index rental_buyer_idx on public.rental_applications(buyer_id);
create unique index rental_one_accepted_idx on public.rental_applications(property_id) where status = 'accepted';
alter table public.rental_applications enable row level security;
revoke all on public.rental_applications from anon, authenticated;
grant select, insert (id, property_id, move_in_date, notes) on public.rental_applications to authenticated;
create policy rental_read on public.rental_applications for select to authenticated using (
  buyer_id = (select auth.uid()) or private.is_offer_decider(property_id)
);
create policy rental_submit on public.rental_applications for insert to authenticated with check (
  buyer_id = (select auth.uid()) and (select private.current_profile_role()) = 'buyer'
);

-- Use the same listing lock for submissions and decisions. A submission waiting
-- behind an acceptance must recheck the listing's new status.
create or replace function private.validate_offer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = new.buyer_id and role = 'buyer') then
    raise exception 'Only Buyers can submit offers' using errcode = '42501';
  end if;
  perform 1 from public.properties where id = new.property_id and listing_type = 'sale' and status = 'active' for update;
  if not found then
    raise exception 'Offers are only accepted on active listings for sale' using errcode = '23514';
  end if;
  new.status := 'pending';
  new.decided_at := null;
  new.decided_by := null;
  return new;
end $$;

create function private.validate_rental() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = new.buyer_id and role = 'buyer') then
    raise exception 'Only Buyers can apply' using errcode = '42501';
  end if;
  perform 1 from public.properties where id = new.property_id and listing_type = 'rent' and status = 'active' for update;
  if not found or new.move_in_date < current_date then
    raise exception 'Select an active rental and a move-in date from today onward' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.validate_rental() from public;
create trigger validate_rental before insert on public.rental_applications
for each row execute function private.validate_rental();

create function public.decide_rental(p_application uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  listing public.properties;
begin
  select p.* into listing from public.properties p
    join public.rental_applications a on a.property_id = p.id
    where a.id = p_application for update of p;
  if not private.is_offer_decider(listing.id) then
    raise exception 'Only the owner or assigned Agent can decide' using errcode = '42501';
  end if;
  if p_accept is null or (p_accept and listing.status <> 'active') then
    raise exception 'This rental cannot be accepted' using errcode = '23514';
  end if;
  update public.rental_applications set status = case when p_accept then 'accepted' else 'rejected' end, decided_at = now()
    where id = p_application and status = 'pending';
  if not found then
    raise exception 'This application has already been decided' using errcode = '23514';
  end if;
  if p_accept then
    update public.rental_applications set status = 'rejected', decided_at = now()
      where property_id = listing.id and status = 'pending';
    update public.properties set status = 'under_offer' where id = listing.id;
  end if;
end $$;
revoke all on function public.decide_rental(uuid, boolean) from public, anon;
grant execute on function public.decide_rental(uuid, boolean) to authenticated;

create function public.buyer_submissions() returns table (
  id uuid, title text, kind text, status text, amount numeric, move_in_date date, notes text, created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select o.id, p.title, 'offer', o.status, o.amount, null::date, null::text, o.created_at
    from public.offers o join public.properties p on p.id = o.property_id where o.buyer_id = (select auth.uid())
  union all
  select a.id, p.title, 'rental', a.status, null::numeric, a.move_in_date, a.notes, a.created_at
    from public.rental_applications a join public.properties p on p.id = a.property_id where a.buyer_id = (select auth.uid())
  order by created_at desc
$$;
revoke all on function public.buyer_submissions() from public, anon;
grant execute on function public.buyer_submissions() to authenticated;

create function public.rentals_received() returns table (
  id uuid, property_title text, buyer_name text, status text, move_in_date date, notes text, created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select a.id, p.title, coalesce(b.full_name,b.username,'Buyer'), a.status, a.move_in_date, a.notes, a.created_at
  from public.rental_applications a join public.properties p on p.id = a.property_id
  join public.profiles b on b.id = a.buyer_id
  where private.is_offer_decider(p.id) order by a.created_at desc
$$;
revoke all on function public.rentals_received() from public, anon;
grant execute on function public.rentals_received() to authenticated;

commit;
