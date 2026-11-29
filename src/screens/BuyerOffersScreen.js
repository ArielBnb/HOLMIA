import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { getBuyerSubmissions, submitPropertyRequest } from '../services/submissionService';
import { submissionValues } from '../services/submissionRules';
import { randomUUID } from '../utils/uuid';
import { getViewingsForRole } from '../services/viewingService';
import { getSubTabBadges, markTabSeen } from '../services/badgeService';
import { getMySubmittedReviews } from '../services/reviewService';
import TransactionReviewModal from '../components/TransactionReviewModal';
import { buyerColors as c, buyerStyles as s } from '../styles/buyerTheme';

export default function BuyerOffersScreen({ submitted }) {
  const { profile } = useAuth();
  const buyerId = profile?.id;
  const [kind, setKind] = useState(submitted || 'offer');
  const [rows, setRows] = useState(null);
  const [viewings, setViewings] = useState([]);
  const [subBadges, setSubBadges] = useState({});
  const [myReviews, setMyReviews] = useState([]);
  const [reviewRow, setReviewRow] = useState(null);
  const [counterOfferRow, setCounterOfferRow] = useState(null);
  const [counterAmount, setCounterAmount] = useState('');
  const [counterNote, setCounterNote] = useState('');
  const [counterBusy, setCounterBusy] = useState(false);
  const [counterFeedback, setCounterFeedback] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const sequence = useRef({ version: 0 });

  const load = useCallback(async () => {
    const ticket = ++sequence.current.version;
    setRefreshing(true);
    try {
      const [data, myViewings, badges, submittedReviews] = await Promise.all([
        getBuyerSubmissions(),
        getViewingsForRole('buyer', buyerId),
        getSubTabBadges(profile),
        getMySubmittedReviews(buyerId),
      ]);
      if (ticket === sequence.current.version) {
        setRows(data);
        setViewings(myViewings);
        setSubBadges(badges || {});
        setMyReviews(submittedReviews || []);
        setError('');
      }
    } catch (failure) {
      if (ticket === sequence.current.version) {
        setError(failure.message || 'Unable to load your activity.');
      }
    } finally {
      if (ticket === sequence.current.version) setRefreshing(false);
    }
  }, [buyerId, profile]);

  useEffect(() => {
    const current = sequence.current;
    const first = setTimeout(load, 0);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => {
      ++current.version;
      clearTimeout(first);
      listener.remove();
    };
  }, [load]);

  const visible = rows?.filter((row) => row.kind === kind);

  return (
    <ScrollView
      style={s.page}
      contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={!!rows && refreshing} onRefresh={load} />}
    >
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.heading}>My activity</Text>
        <Pressable accessibilityRole="button" onPress={load} disabled={refreshing} hitSlop={8}>
          <Text style={s.label}>Refresh</Text>
        </Pressable>
      </View>
      <View style={s.row}>
        {[
          { id: 'offer', label: 'Offers', count: subBadges.offer || 0 },
          { id: 'rental', label: 'Applications', count: subBadges.rental || 0 },
          { id: 'viewing', label: 'Viewings', count: subBadges.viewing || 0 },
        ].map((tabItem) => (
          <Pressable
            key={tabItem.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: kind === tabItem.id }}
            onPress={() => {
              setKind(tabItem.id);
              if (buyerId) {
                markTabSeen(buyerId, `sub_${tabItem.id}`);
                setSubBadges((prev) => ({ ...prev, [tabItem.id]: 0 }));
              }
            }}
            style={[s.button, { flex: 1 }, kind === tabItem.id && s.primary]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={kind === tabItem.id ? s.primaryText : s.text}>{tabItem.label}</Text>
              {tabItem.count > 0 && (
                <View style={{ minWidth: 16, height: 16, borderRadius: 8, backgroundColor: kind === tabItem.id ? '#292424' : '#B6331E', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700', lineHeight: 12 }}>
                    {tabItem.count > 9 ? '9+' : tabItem.count}
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
        ))}
      </View>

      {submitted === kind && (
        <Text accessibilityRole="alert" style={s.text}>
          {kind === 'offer'
            ? 'Offer submitted.'
            : kind === 'rental'
            ? 'Application submitted.'
            : 'Viewing requested.'}
        </Text>
      )}
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}

      {kind === 'viewing' ? (
        viewings.length === 0 ? (
          <Text style={s.text}>No viewings booked yet.</Text>
        ) : (
          viewings.map((v) => (
            <View key={v.id} style={s.summary}>
              <View style={s.row}>
                <Text style={[s.text, { flex: 1, fontWeight: '700' }]}>{v.property_title}</Text>
                <View style={s.badge}>
                  <Text style={[s.label, { textTransform: 'capitalize' }]}>{v.status}</Text>
                </View>
              </View>
              <Text style={s.label}>
                {v.date} at {v.time}
                {v.property_location ? ` · ${v.property_location}` : ''}
              </Text>
            </View>
          ))
        )
      ) : (
        <>
          {!rows && !error && <ActivityIndicator accessibilityLabel="Loading activity" color={c.red} />}
          {visible?.length === 0 && !error && (
            <Text style={s.text}>
              {kind === 'offer' ? 'No offers yet.' : 'No rental applications yet.'}
            </Text>
          )}
          {visible?.map((row) => {
            const existingReview = myReviews.find(
              (r) => r.property_id === (row.property_id || row.id)
            );
            return (
              <View key={row.id} style={s.summary}>
                <View style={s.row}>
                  <Text style={[s.text, { flex: 1, fontWeight: '700' }]}>{row.title}</Text>
                  <View style={s.badge}>
                    <Text style={[s.label, { textTransform: 'capitalize' }]}>{row.status}</Text>
                  </View>
                </View>
                <Text style={s.label}>
                  {kind === 'offer'
                    ? '£' + Number(row.amount).toLocaleString('en-GB')
                    : 'Move-in ' + row.move_in_date}
                </Text>
                {!!row.notes && <Text style={s.label}>{row.notes}</Text>}
                {kind === 'offer' && row.status === 'rejected' && (
                  counterOfferRow?.id === row.id ? (
                    <View style={{ marginTop: 8, gap: 8 }}>
                      <TextInput
                        style={s.input}
                        placeholder="New offer amount (£)"
                        placeholderTextColor="#7A736D"
                        keyboardType="decimal-pad"
                        value={counterAmount}
                        onChangeText={setCounterAmount}
                        editable={!counterBusy}
                      />
                      <TextInput
                        style={s.input}
                        placeholder="Note (optional, e.g. Revised offer)"
                        placeholderTextColor="#7A736D"
                        value={counterNote}
                        onChangeText={setCounterNote}
                        editable={!counterBusy}
                      />
                      {counterFeedback ? <Text style={s.error}>{counterFeedback}</Text> : null}
                      <View style={s.row}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={counterBusy}
                          style={[s.button, s.primary, { flex: 1, height: 40 }]}
                          onPress={async () => {
                            setCounterBusy(true);
                            setCounterFeedback('');
                            try {
                              const prop = { id: row.property_id, listing_type: 'sale' };
                              const vals = submissionValues(prop, counterAmount, counterNote);
                              await submitPropertyRequest(prop, randomUUID(), vals);
                              setCounterOfferRow(null);
                              setCounterAmount('');
                              setCounterNote('');
                              await load();
                            } catch (err) {
                              setCounterFeedback(err.message || 'Unable to submit counter-offer.');
                            } finally {
                              setCounterBusy(false);
                            }
                          }}
                        >
                          {counterBusy ? (
                            <ActivityIndicator color="#F6F5F0" />
                          ) : (
                            <Text style={s.primaryText}>Send counter-offer</Text>
                          )}
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={counterBusy}
                          style={[s.button, { height: 40, paddingHorizontal: 14 }]}
                          onPress={() => {
                            setCounterOfferRow(null);
                            setCounterFeedback('');
                          }}
                        >
                          <Text style={s.text}>Cancel</Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      style={[s.button, { marginTop: 6, height: 38, borderColor: '#B6331E' }]}
                      onPress={() => {
                        setCounterOfferRow(row);
                        setCounterAmount(String(Math.round(Number(row.amount || 0) * 1.05) || ''));
                        setCounterNote('Revised counter-offer');
                        setCounterFeedback('');
                      }}
                    >
                      <Text style={[s.text, { color: '#B6331E', fontWeight: '700' }]}>
                        Make a counter-offer →
                      </Text>
                    </Pressable>
                  )
                )}
                {row.status === 'accepted' && (
                  existingReview ? (
                    <Text style={[s.label, { color: '#2E6B3E', fontWeight: '700', marginTop: 4 }]}>
                      ✓ Rated ★ {existingReview.rating}/5
                    </Text>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      style={[s.button, s.primary, { marginTop: 6, height: 38 }]}
                      onPress={() => setReviewRow(row)}
                    >
                      <Text style={s.primaryText}>★ Rate Seller / Agent</Text>
                    </Pressable>
                  )
                )}
              </View>
            );
          })}
        </>
      )}
      <TransactionReviewModal
        visible={!!reviewRow}
        propertyId={reviewRow?.property_id || reviewRow?.id}
        propertyTitle={reviewRow?.title}
        reviewerId={buyerId}
        reviewerRole="buyer"
        targetId={reviewRow?.agent_id || reviewRow?.seller_id || null}
        targetRole={reviewRow?.agent_id ? 'agent' : 'seller'}
        targetName={reviewRow?.agent_id ? 'Estate Agent' : 'Seller'}
        onClose={() => setReviewRow(null)}
        onSubmitted={(saved) => setMyReviews((prev) => [saved, ...prev])}
      />
    </ScrollView>
  );
}
