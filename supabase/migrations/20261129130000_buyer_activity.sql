-- Keep buyer_submissions available to older versions of the app.
create function public.buyer_activity() returns table (
  id uuid, title text, kind text, status text, amount numeric, move_in_date date,
  notes text, created_at timestamptz, property_id uuid, seller_id uuid, agent_id uuid,
  can_review boolean
)
language sql stable security definer set search_path = '' as $$
  select o.id, p.title, 'offer', o.status, o.amount, null::date, o.message, o.created_at,
         p.id, p.seller_id, p.agent_id, o.status = 'accepted' and p.status = 'sold'
  from public.offers o
  join public.properties p on p.id = o.property_id
  where o.buyer_id = (select auth.uid())
  union all
  select a.id, p.title, 'rental', a.status, null::numeric, a.move_in_date, a.notes, a.created_at,
         p.id, p.seller_id, p.agent_id, a.status = 'accepted' and p.status = 'rented'
  from public.rental_applications a
  join public.properties p on p.id = a.property_id
  where a.buyer_id = (select auth.uid());
$$;
revoke all on function public.buyer_activity() from public, anon;
grant execute on function public.buyer_activity() to authenticated;
