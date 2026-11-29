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

async function resolveAuthUserId(fallbackId) {
  if (fallbackId) return fallbackId;
  if (!isSupabaseConfigured) return null;
  try {
    const { data } = await getSupabase().auth.getUser();
    return data?.user?.id || null;
  } catch {
    return null;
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

  const resolvedReviewerId = await resolveAuthUserId(reviewerId);
  let resolvedTargetId = targetId || null;
  let resolvedTargetRole = targetRole || 'agent';

  if (isSupabaseConfigured && !resolvedTargetId) {
    try {
      const { data: prop } = await getSupabase()
        .from('properties')
        .select('seller_id,agent_id')
        .eq('id', propertyId)
        .maybeSingle();
      if (prop) {
        if (reviewerRole === 'buyer') {
          resolvedTargetId = prop.agent_id || prop.seller_id || null;
          resolvedTargetRole = prop.agent_id ? 'agent' : 'seller';
        } else if (reviewerRole === 'agent') {
          resolvedTargetId = prop.seller_id || null;
          resolvedTargetRole = 'seller';
        } else if (reviewerRole === 'seller' && prop.agent_id) {
          resolvedTargetId = prop.agent_id;
          resolvedTargetRole = 'agent';
        }
      }
    } catch {
      // Server trigger resolves target_id on insert for sold/under_offer properties
    }
  }

  const cleanComment = String(comment || '').trim().slice(0, 500) || null;
  const record = {
    id: randomUUID(),
    property_id: propertyId,
    property_title: propertyTitle || 'Property',
    reviewer_id: resolvedReviewerId,
    reviewer_role: reviewerRole || 'buyer',
    target_id: resolvedTargetId,
    target_role: resolvedTargetRole,
    target_name: targetName || resolvedTargetRole || 'Partner',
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
        .select('id,target_id,target_role,created_at')
        .single();
      if (!error && data?.id) {
        record.id = data.id;
        record.target_id = data.target_id || record.target_id;
        record.target_role = data.target_role || record.target_role;
        record.created_at = data.created_at || record.created_at;
      } else if (error?.code === '23505') {
        throw new Error('You have already rated this transaction.');
      }
    } catch (err) {
      if (err?.message === 'You have already rated this transaction.') throw err;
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
  const uid = await resolveAuthUserId(reviewerId);
  const remote = [];
  if (isSupabaseConfigured && uid) {
    try {
      const { data, error } = await getSupabase()
        .from('transaction_reviews')
        .select('id,property_id,reviewer_id,target_id,target_role,rating,would_recommend,comment,created_at')
        .eq('reviewer_id', uid)
        .order('created_at', { ascending: false })
        .limit(100);
      if (!error && Array.isArray(data)) remote.push(...data);
    } catch {
      // optional before migration
    }
  }

  const local = (await readLocal()).filter((r) => uid && r.reviewer_id === uid);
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
export async function getUserRatingSummary(userId) {
  const uid = await resolveAuthUserId(userId);
  const remote = [];
  if (isSupabaseConfigured && uid) {
    try {
      const { data, error } = await getSupabase()
        .from('transaction_reviews')
        .select('id,property_id,reviewer_role,target_id,target_role,rating,communication_rating,professionalism_rating,would_recommend,comment,created_at')
        .eq('target_id', uid)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!error && Array.isArray(data)) remote.push(...data);
    } catch {
      // optional before migration
    }
  }

  const local = (await readLocal()).filter((r) => uid && r.target_id === uid);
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
