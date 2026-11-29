-- Post-transaction rating & short questionnaire for Buyers, Sellers, and Agents.
-- Each participant can rate a counterpart once per completed sale/rental.
begin;

create table if not exists public.transaction_reviews (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  reviewer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reviewer_role text not null check (reviewer_role in ('buyer', 'seller', 'agent')),
  target_id uuid references public.profiles(id) on delete set null,
  target_role text not null check (target_role in ('buyer', 'seller', 'agent')),
  rating int not null check (rating between 1 and 5),
  communication_rating int not null check (communication_rating between 1 and 5),
  professionalism_rating int not null check (professionalism_rating between 1 and 5),
  would_recommend boolean not null default true,
  comment text check (comment is null or char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  unique (property_id, reviewer_id, target_role)
);

create index if not exists transaction_reviews_target_idx
  on public.transaction_reviews(target_id, created_at desc);

alter table public.transaction_reviews enable row level security;
revoke all on public.transaction_reviews from anon, authenticated;
grant select, insert on public.transaction_reviews to authenticated;

drop policy if exists reviews_read_authenticated on public.transaction_reviews;
create policy reviews_read_authenticated
  on public.transaction_reviews for select to authenticated
  using (true);

drop policy if exists reviews_insert_own on public.transaction_reviews;
create policy reviews_insert_own
  on public.transaction_reviews for insert to authenticated
  with check (reviewer_id = (select auth.uid()));

-- Automatically resolve target_id and target_role from public.properties / deals
-- when the caller (e.g. a Buyer rating a Sold property) cannot read agent_id/seller_id directly.
create or replace function private.resolve_review_target() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.properties;
  v_buyer uuid;
begin
  if new.target_id is not null then
    return new;
  end if;
  select * into p from public.properties where id = new.property_id;
  if not found then
    return new;
  end if;

  if new.reviewer_role = 'buyer' then
    new.target_id := coalesce(p.agent_id, p.seller_id);
    new.target_role := case when p.agent_id is not null then 'agent' else 'seller' end;
  elsif new.reviewer_role = 'agent' then
    new.target_id := p.seller_id;
    new.target_role := 'seller';
  elsif new.reviewer_role = 'seller' then
    if p.agent_id is not null then
      new.target_id := p.agent_id;
      new.target_role := 'agent';
    else
      select coalesce(
        (select o.buyer_id from public.offers o where o.property_id = p.id and o.status = 'accepted' limit 1),
        (select r.buyer_id from public.rental_applications r where r.property_id = p.id and r.status = 'accepted' limit 1)
      ) into v_buyer;
      new.target_id := v_buyer;
      new.target_role := 'buyer';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.resolve_review_target() from public;
drop trigger if exists resolve_review_target on public.transaction_reviews;
create trigger resolve_review_target before insert on public.transaction_reviews
for each row execute function private.resolve_review_target();

-- Backfill any existing reviews that were inserted with target_id = null
update public.transaction_reviews tr
set
  target_id = case
    when tr.reviewer_role = 'buyer' then coalesce(p.agent_id, p.seller_id)
    when tr.reviewer_role = 'agent' then p.seller_id
    when tr.reviewer_role = 'seller' and p.agent_id is not null then p.agent_id
    else coalesce(
      (select o.buyer_id from public.offers o where o.property_id = p.id and o.status = 'accepted' limit 1),
      (select r.buyer_id from public.rental_applications r where r.property_id = p.id and r.status = 'accepted' limit 1)
    )
  end,
  target_role = case
    when tr.reviewer_role = 'buyer' then case when p.agent_id is not null then 'agent' else 'seller' end
    when tr.reviewer_role = 'agent' then 'seller'
    when tr.reviewer_role = 'seller' and p.agent_id is not null then 'agent'
    else 'buyer'
  end
from public.properties p
where tr.property_id = p.id
  and tr.target_id is null;

commit;
