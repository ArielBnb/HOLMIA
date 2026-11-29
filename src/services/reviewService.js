import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSupabase, isSupabaseConfigured } from '../config/supabase';
import { emitNotification } from './notificationService';
import { randomUUID } from '../utils/uuid';

const STORAGE_KEY = '@holmia_reviews_v1';

async function readLocal() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeLocal(list) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Saves a post-sale / post-rental rating & questionnaire answer in Supabase
 * (`public.transaction_reviews`) with a seamless local mirror fallback.
 */
export async function submitTransactionReview({
  propertyId,
  propertyTitle,
  reviewerId,
  reviewerRole,
  targetId,
  targetRole,
  targetName,
  rating,
  communicationRating,
  professionalismRating,
  wouldRecommend,
  comment,
}) {
  if (!propertyId) throw new Error('Property is required.');
  if (!rating || rating < 1 || rating > 5) throw new Error('Please choose an overall star rating (1 to 5).');

  const cleanComment = String(comment || '').trim().slice(0, 500) || null;
  const record = {
    id: randomUUID(),
    property_id: propertyId,
    property_title: propertyTitle || 'Property',
    reviewer_id: reviewerId || null,
    reviewer_role: reviewerRole || 'buyer',
    target_id: targetId || null,
    target_role: targetRole || 'agent',
    target_name: targetName || targetRole || 'Partner',
    rating: Number(rating),
    communication_rating: Number(communicationRating || rating),
    professionalism_rating: Number(professionalismRating || rating),
    would_recommend: Boolean(wouldRecommend),
    comment: cleanComment,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await getSupabase()
        .from('transaction_reviews')
        .insert({
          property_id: record.property_id,
          reviewer_role: record.reviewer_role,
          target_id: record.target_id,
          target_role: record.target_role,
          rating: record.rating,
          communication_rating: record.communication_rating,
          professionalism_rating: record.professionalism_rating,
          would_recommend: record.would_recommend,
          comment: record.comment,
        })
        .select('id,created_at')
        .single();
      if (!error && data?.id) {
        record.id = data.id;
        record.created_at = data.created_at || record.created_at;
      } else if (error?.code === '23505') {
        throw new Error('You have already rated this transaction.');
      } else if (reviewerRole === 'buyer') {
        throw error || new Error('Unable to confirm that your rating was saved.');
      }
    } catch (err) {
      if (reviewerRole === 'buyer' || err?.message === 'You have already rated this transaction.') throw err;
      // Fall back to local persistence if migration 20261129120000 is not applied yet
    }
  }

  const local = await readLocal();
  const deduped = local.filter(
    (r) => !(r.property_id === record.property_id && r.reviewer_id === record.reviewer_id && r.target_role === record.target_role)
  );
  await writeLocal([record, ...deduped]);

  emitNotification({
    badge: 'REVIEW',
    title: 'Feedback submitted',
    body: `Rated ${record.target_name} ★ ${record.rating}/5 for ${record.property_title}.`,
  });

  return record;
}

/**
 * Returns all reviews authored by the signed-in user (to mark completed ratings).
 */
export async function getMySubmittedReviews(reviewerId) {
  const remote = [];
  if (isSupabaseConfigured && reviewerId) {
    try {
      const { data, error } = await getSupabase()
        .from('transaction_reviews')
        .select('id,property_id,reviewer_id,target_id,target_role,rating,would_recommend,comment,created_at')
        .eq('reviewer_id', reviewerId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (!error && Array.isArray(data)) remote.push(...data);
    } catch {
      // optional before migration
    }
  }

  const local = (await readLocal()).filter((r) =>
    (!reviewerId || r.reviewer_id === reviewerId) &&
    (!isSupabaseConfigured || r.reviewer_role !== 'buyer')
  );
  const byKey = new Map();
  for (const r of [...remote, ...local]) {
    const key = `${r.property_id}:${r.target_role}`;
    if (!byKey.has(key)) byKey.set(key, r);
  }
  return Array.from(byKey.values());
}

/**
 * Returns aggregated star rating summary for a user (shown on Profile & Agent Dashboard).
 */
export async function getUserRatingSummary(userId, role) {
  const remote = [];
  if (isSupabaseConfigured && userId) {
    try {
      const { data, error } = await getSupabase()
        .from('transaction_reviews')
        .select('id,property_id,reviewer_role,target_id,target_role,rating,communication_rating,professionalism_rating,would_recommend,comment,created_at')
        .eq('target_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!error && Array.isArray(data)) remote.push(...data);
    } catch {
      // optional before migration
    }
  }

  const local = (await readLocal()).filter(
    (r) => (userId && r.target_id === userId) || (!r.target_id && role && r.target_role === role)
  );
  const byId = new Map();
  for (const r of [...remote, ...local]) {
    if (!byId.has(r.id)) byId.set(r.id, r);
  }
  const reviews = Array.from(byId.values());
  if (reviews.length === 0) {
    return { average: 0, count: 0, recommendPct: 0, reviews: [] };
  }
  const avg = Number(
    (reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviews.length).toFixed(1)
  );
  const recPct = Math.round(
    (reviews.filter((r) => r.would_recommend !== false).length / reviews.length) * 100
  );
  return { average: avg, count: reviews.length, recommendPct: recPct, reviews };
}
