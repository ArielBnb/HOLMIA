-- Returns display names of the Seller and assigned Agent for each property
-- owned by the signed-in Seller or assigned to the signed-in Agent.
-- Keeps public.profiles RLS strict (no email or unrelated profiles exposed).
begin;

create or replace function public.list_property_counterparts()
returns table (property_id uuid, seller_name text, agent_name text)
language sql stable security definer set search_path = '' as $$
  select
    p.id as property_id,
    coalesce(s.full_name, s.username, 'Seller') as seller_name,
    case when p.agent_id is null then null else coalesce(a.full_name, a.username, 'Agent') end as agent_name
  from public.properties p
  join public.profiles s on s.id = p.seller_id
  left join public.profiles a on a.id = p.agent_id
  join public.profiles me on me.id = (select auth.uid())
  where (p.seller_id = me.id and me.role = 'seller')
     or (p.agent_id = me.id and me.role = 'agent');
$$;

revoke all on function public.list_property_counterparts() from public, anon;
grant execute on function public.list_property_counterparts() to authenticated;

commit;
