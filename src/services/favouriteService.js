import { getSupabase } from '../config/supabase';

export async function getFavourites() {
  const rows = [];
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await getSupabase().from('favourites')
      .select('property_id,properties(id,title,price,listing_type,location,image_url)')
      .order('created_at', { ascending: false }).order('property_id')
      .range(offset, offset + 199);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < 200) return rows;
  }
}

export async function setFavourite(propertyId, saved) {
  const client = getSupabase();
  const table = client.from('favourites');
  if (saved) {
    const { error } = await table.upsert({ property_id: propertyId }, { onConflict: 'buyer_id,property_id', ignoreDuplicates: true });
    if (error) throw error;
    return;
  }
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error('Please log in again.');
  const { error } = await table.delete().eq('property_id', propertyId).eq('buyer_id', auth.user.id);
  if (error) throw error;
}
