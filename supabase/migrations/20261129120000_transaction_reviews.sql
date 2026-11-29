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

commit;
