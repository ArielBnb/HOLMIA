// Buyer: send an enquiry about a published listing and see the stored reply
// from the Seller or the assigned Agent, with a Pending / Handled indicator.
import { useCallback, useEffect, useRef, useState } from 'react';
import { randomUUID } from '../utils/uuid';
import { ActivityIndicator, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getProperties } from '../services/propertyService';
import { getMyEnquiries, sendEnquiry } from '../services/enquiryService';
import { isViewingEnquiry } from '../services/viewingService';
import { buyerColors as colors } from '../styles/buyerTheme';
import { ENQUIRY_MAX, ENQUIRY_STATUS, enquiryStatus } from '../services/enquiryRules';

const border = colors.border;
const danger = colors.red;
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function BuyerEnquiriesScreen({ onBack }) {
  const [listings, setListings] = useState([]);
  const [enquiries, setEnquiries] = useState(null);
  const [propertyId, setPropertyId] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const inFlight = useRef(false);
  const request = useRef(null);

  const load = useCallback(async () => {
    const [inbox, catalogue] = await Promise.allSettled([
      getMyEnquiries(),
      getProperties({ activeOnly: true }),
    ]);
    if (inbox.status === 'fulfilled') {
      setEnquiries(inbox.value.filter((enquiry) => !isViewingEnquiry(enquiry)));
    }
    if (catalogue.status === 'fulfilled') setListings(catalogue.value);
    const failure = inbox.status === 'rejected' ? inbox : catalogue;
    setError(failure.status === 'rejected' ? failure.reason.message || 'Unable to refresh enquiries.' : '');
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const submit = async () => {
    if (inFlight.current || !message.trim()) return;
    if (!propertyId) {
      setError('Choose a listing first.');
      return;
    }
    inFlight.current = true;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const question = message.trim();
      if (request.current?.propertyId !== propertyId || request.current.message !== question) {
        request.current = { id: randomUUID(), propertyId, message: question };
      }
      await sendEnquiry(propertyId, question, request.current.id);
      request.current = null;
      setMessage('');
      setPropertyId('');
      setNotice('Enquiry sent. You will see the reply here.');
      await load();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSending(false);
      inFlight.current = false;
    }
  };

  const pending = (enquiries ?? []).filter((e) => enquiryStatus(e) === 'pending').length;

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to profile" onPress={onBack}>
          <Text style={styles.heading}>← My enquiries</Text>
        </Pressable>
        <Text style={styles.meta}>Ask a question about a listing. The seller or their agent replies here.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Listing</Text>
          <View style={styles.choices}>
            {listings.map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: propertyId === p.id }}
                style={[styles.choice, propertyId === p.id && styles.choiceActive]}
                onPress={() => setPropertyId(p.id)}
              >
                <Text style={[styles.choiceText, propertyId === p.id && styles.choiceTextActive]} numberOfLines={1}>{p.title}</Text>
              </Pressable>
            ))}
            {listings.length === 0 && <Text style={styles.meta}>No published listings right now.</Text>}
          </View>
          <Text style={styles.label}>Your question</Text>
          <TextInput
            style={styles.input}
            value={message}
            onChangeText={setMessage}
            placeholder="e.g. Is the garden south-facing? When can I visit?"
            multiline
            maxLength={ENQUIRY_MAX}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? <Text style={styles.success}>{notice}</Text> : null}
          <Pressable
            accessibilityRole="button"
            style={[styles.primary, (sending || !message.trim()) && styles.disabled]}
            onPress={submit}
            disabled={sending || !message.trim()}
          >
            {sending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Send enquiry</Text>}
          </Pressable>
        </View>

        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>Sent ({enquiries?.length ?? 0}) · {pending} pending</Text>
          <Pressable accessibilityRole="button" onPress={refresh}>
            <Text style={styles.link}>↻ Refresh</Text>
          </Pressable>
        </View>
        {enquiries === null && !error && <ActivityIndicator color={colors.red} />}
        {enquiries?.length === 0 && <Text style={styles.meta}>No enquiries yet.</Text>}
        {enquiries?.map((e) => {
          const s = ENQUIRY_STATUS[enquiryStatus(e)];
          return (
            <View key={e.id} style={styles.card}>
              <View style={styles.headerRow}>
                <Text style={styles.title} numberOfLines={1}>{e.property_title}</Text>
                <Text style={[styles.badge, { backgroundColor: s.bg, color: s.fg }]}>{s.label}</Text>
              </View>
              <Text style={styles.meta}>You · {when(e.created_at)}</Text>
              <Text style={styles.message}>{e.message}</Text>
              {e.reply ? (
                <View style={styles.replyBox}>
                  <Text style={styles.replyLabel}>
                    {e.replied_by_name || 'Reply'}{e.replied_by_role ? ` (${e.replied_by_role})` : ''}{e.replied_at ? ` · ${when(e.replied_at)}` : ''}
                  </Text>
                  <Text style={styles.replyText}>{e.reply}</Text>
                </View>
              ) : (
                <Text style={styles.meta}>Waiting for a reply…</Text>
              )}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F6F5F0' },
  content: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 40, gap: 12, maxWidth: 800, width: '100%', alignSelf: 'center' },
  heading: { fontSize: 20, fontWeight: '700', color: '#292424' },
  sectionTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: '#292424' },
  meta: { color: '#66605A', fontSize: 13, lineHeight: 19 },
  label: { fontSize: 13, fontWeight: '600', color: '#292424', marginTop: 4 },
  link: { color: '#B6331E', fontWeight: '700' },
  card: { borderWidth: 1, borderColor: border, borderRadius: 8, padding: 14, gap: 6, backgroundColor: '#F6F5F0' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: '#292424' },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 20, overflow: 'hidden' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderColor: border, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, maxWidth: '100%' },
  choiceActive: { backgroundColor: '#292424', borderColor: '#292424' },
  choiceText: { color: '#292424', fontWeight: '600', fontSize: 13 },
  choiceTextActive: { color: '#F6F5F0' },
  input: { borderWidth: 1, borderColor: border, borderRadius: 8, padding: 10, minHeight: 80, fontSize: 14, backgroundColor: '#F6F5F0', color: '#292424', textAlignVertical: 'top' },
  message: { fontSize: 14, color: '#292424' },
  replyBox: { backgroundColor: 'rgba(182, 51, 30, 0.1)', borderRadius: 8, padding: 10, gap: 4 },
  replyLabel: { fontSize: 12, color: '#B6331E', fontWeight: '700' },
  replyText: { fontSize: 14, color: '#292424' },
  primary: { backgroundColor: '#B6331E', borderRadius: 8, height: 48, justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  primaryText: { color: '#F6F5F0', fontWeight: '700' },
  disabled: { opacity: 0.5 },
  error: { color: danger, fontSize: 13 },
  success: { color: '#2E6B3E', fontSize: 13 },
});
