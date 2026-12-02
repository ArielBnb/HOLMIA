// HOLMIA assistant client. The AI call runs in the Supabase Edge Function
// `holmia-assistant` (supabase/functions/holmia-assistant), which holds the
// Anthropic key and reads data with the signed-in user's own permissions.
import { getSupabase } from '../config/supabase';

export const ASSISTANT_MAX_CHARS = 2000;

// Starter questions per role (shown when the conversation is empty).
export const ASSISTANT_SUGGESTIONS = {
  buyer: [
    'I earn £3,200 a month and want to rent in London. What can I afford?',
    'Find me a family house to buy under £600k with a garden.',
    'Which of my saved listings is the best value?',
  ],
  seller: [
    'Is my asking price right compared with similar listings?',
    'Which offer or rental application should I accept, and why?',
    'Draft replies to my pending enquiries.',
  ],
  agent: [
    'What needs my attention today?',
    'Compare the offers on my listings and recommend one.',
    'Write a polite reply to the latest buyer enquiry.',
  ],
};

export const ASSISTANT_INTRO = {
  buyer: 'Tell me your budget or income, the city and what you are looking for, and I will suggest the best listings for you.',
  seller: 'I can help you price your listings, compare offers and applications, and draft replies to buyers.',
  agent: 'I can prioritise your day, compare offers and applications on your portfolio, and draft messages to buyers and sellers.',
};

function formatGBP(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '£0';
  return `£${Math.round(n).toLocaleString('en-GB')}`;
}

function isFrench(text) {
  return /\b(bonjour|salut|quels?|quelles?|combien|maison|appartement|louer|acheter|offre|offres|visite|visites|budget|loyer|biens?|mes|mon|ma|pour|dans|avec|sans|prix|statut|vendu|loué)\b/i.test(
    String(text || '')
  );
}

async function buildClientFactualFallback(client, lastQuestion) {
  const fr = isFrench(lastQuestion);
  const q = String(lastQuestion || '').toLowerCase();

  try {
    const { data: userRes } = await client.auth.getUser();
    const userId = userRes?.user?.id;
    let role = 'buyer';
    let userName = '';
    if (userId) {
      const { data: profile } = await client
        .from('profiles')
        .select('role, full_name, username')
        .eq('id', userId)
        .single();
      if (profile?.role) role = profile.role;
      userName = profile?.full_name || profile?.username || '';
    }

    const lines = [
      fr
        ? `Mode factuel (API IA temporairement indisponible) — données en direct${userName ? ` pour ${userName}` : ''} :`
        : `Factual mode (AI API temporarily unavailable) — live data${userName ? ` for ${userName}` : ''}:`,
    ];

    if (role === 'buyer') {
      const [propsRes, subsRes, enqsRes] = await Promise.all([
        client
          .from('properties')
          .select('id,title,price,listing_type,property_type,location,status,image_url')
          .eq('status', 'active')
          .order('updated_at', { ascending: false })
          .limit(60),
        client.rpc('buyer_submissions').then((r) => (r.error ? [] : r.data || [])),
        client.rpc('my_enquiries').then((r) => (r.error ? [] : r.data || [])),
      ]);
      const all = propsRes.data || [];
      const wantRent = /\b(rent|rental|louer|location|studio|loyer|month|mois)\b/i.test(q);
      const wantSale = /\b(buy|sale|purchase|acheter|achat|vente)\b/i.test(q);
      const cities = ['london', 'manchester', 'oxford', 'bristol', 'birmingham', 'cambridge'];
      const matchedCity = cities.find((c) => q.includes(c));
      const types = ['flat', 'house', 'studio', 'loft'];
      const matchedType = types.find((t) => q.includes(t));

      let filtered = all.filter((l) => {
        if (wantRent && !wantSale && l.listing_type !== 'rent') return false;
        if (wantSale && !wantRent && l.listing_type !== 'sale') return false;
        if (matchedCity && !String(l.location || '').toLowerCase().includes(matchedCity)) return false;
        if (matchedType && String(l.property_type || '').toLowerCase() !== matchedType) return false;
        return true;
      });
      if (!filtered.length) filtered = all;
      const suggested = filtered.slice(0, 3);

      lines.push(
        fr
          ? `• Catalogue actif : ${all.length} bien(s) (${all.filter((l) => l.listing_type === 'sale').length} vente, ${all.filter((l) => l.listing_type === 'rent').length} location).`
          : `• Active catalogue: ${all.length} listing(s) (${all.filter((l) => l.listing_type === 'sale').length} sale, ${all.filter((l) => l.listing_type === 'rent').length} rent).`
      );
      if (suggested.length) {
        lines.push(fr ? '• Sélection factuelle :' : '• Matching active listings:');
        suggested.forEach((l) => {
          lines.push(
            `  - ${l.title} (${l.location}) — ${formatGBP(l.price)}${l.listing_type === 'rent' ? '/mo' : ''} [${l.property_type}]`
          );
        });
      }
      lines.push(
        fr
          ? `• Votre activité : ${subsRes.length} offre(s)/candidature(s) (${subsRes.filter((s) => s.status === 'pending').length} en attente, ${subsRes.filter((s) => s.status === 'accepted').length} acceptée(s)), ${enqsRes.length} demande(s)/visite(s).`
          : `• Your activity: ${subsRes.length} offer(s)/application(s) (${subsRes.filter((s) => s.status === 'pending').length} pending, ${subsRes.filter((s) => s.status === 'accepted').length} accepted), ${enqsRes.length} enquiry/viewing(s).`
      );
      return { reply: lines.join('\n'), listings: suggested, fallback: true };
    }

    const col = role === 'agent' ? 'agent_id' : 'seller_id';
    const [mineRes, offers, rentals, enqs] = await Promise.all([
      client
        .from('properties')
        .select('id,title,price,listing_type,property_type,location,status,image_url')
        .eq(col, userId)
        .order('updated_at', { ascending: false })
        .limit(60),
      client.rpc('offers_received').then((r) => (r.error ? [] : r.data || [])),
      client.rpc('rental_applications_received').then((r) => (r.error ? [] : r.data || [])),
      client.rpc('enquiries_received').then((r) => (r.error ? [] : r.data || [])),
    ]);
    const mine = mineRes.data || [];
    const pendingOffers = offers.filter((o) => o.status === 'pending').length;
    const pendingRentals = rentals.filter((r) => r.status === 'pending').length;
    const unanswered = enqs.filter((e) => !e.reply).length;

    lines.push(
      fr
        ? `• Vos biens (${mine.length}) : ${mine.filter((l) => l.status === 'active').length} actif(s), ${mine.filter((l) => l.status === 'draft').length} brouillon(s), ${mine.filter((l) => l.status === 'under_offer').length} sous offre, ${mine.filter((l) => l.status === 'sold' || l.status === 'rented').length} clôturé(s).`
        : `• Your listings (${mine.length}): ${mine.filter((l) => l.status === 'active').length} active, ${mine.filter((l) => l.status === 'draft').length} draft, ${mine.filter((l) => l.status === 'under_offer').length} under offer, ${mine.filter((l) => l.status === 'sold' || l.status === 'rented').length} closed.`
    );
    lines.push(
      fr
        ? `• À traiter : ${pendingOffers} offre(s) en attente, ${pendingRentals} candidature(s) location en attente, ${unanswered} demande(s) sans réponse.`
        : `• Action items: ${pendingOffers} pending offer(s), ${pendingRentals} pending rental application(s), ${unanswered} unanswered enquiry/enquiries.`
    );
    const suggested = mine.slice(0, 3);
    if (suggested.length) {
      lines.push(fr ? '• Biens récents :' : '• Recent listings:');
      suggested.forEach((l) => {
        lines.push(
          `  - ${l.title} (${l.location}) — ${formatGBP(l.price)}${l.listing_type === 'rent' ? '/mo' : ''} [${l.status}]`
        );
      });
    }
    return { reply: lines.join('\n'), listings: suggested, fallback: true };
  } catch {
    return {
      reply: fr
        ? 'Mode factuel : le service IA est momentanément indisponible. Vous pouvez consulter vos biens, offres et messages directement depuis les onglets de HOLMIA.'
        : 'Factual mode: the AI service is temporarily unavailable. You can view your live listings, offers and messages directly from the HOLMIA tabs.',
      listings: [],
      fallback: true,
    };
  }
}

// messages: [{ role: 'user' | 'assistant', content: string }]
// Returns { reply, listings: [{ id, title, price, listing_type, ... }] }.
export async function askAssistant(messages) {
  const payload = { body: { messages: messages.map(({ role, content }) => ({ role, content })) } };
  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const client = getSupabase();
  let { data, error } = await client.functions.invoke('holmia-assistant', payload);
  if (
    error &&
    (error.context?.status === 404 ||
      error.name === 'FunctionsFetchError' ||
      /not found|404|failed to send/i.test(error.message || ''))
  ) {
    ({ data, error } = await client.functions.invoke('clever-responder', payload));
  }
  if (error || data?.error || !data?.reply) {
    return buildClientFactualFallback(client, lastUserMessage);
  }
  return { reply: data.reply, listings: data.listings || [], fallback: Boolean(data.fallback) };
}
