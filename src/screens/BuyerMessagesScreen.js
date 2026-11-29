import React, { useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import PropertyMessages, { useConversations } from '../components/PropertyMessages';
import { getProperties } from '../services/propertyService';

/**
 * Buyer real-time messaging inbox backed by Supabase `public.property_messages`
 * (same RLS-secured messaging table used by Sellers and Agents).
 */
export default function BuyerMessagesScreen({ currentSession, onBack }) {
  const meId = currentSession?.id;
  const inbox = useConversations(Boolean(meId));
  const [thread, setThread] = useState(null);
  const [picking, setPicking] = useState(false);
  const [listings, setListings] = useState([]);

  const openPicker = async () => {
    setPicking((prev) => !prev);
    if (!picking && listings.length === 0) {
      try {
        const active = await getProperties({ activeOnly: true, limit: 30 });
        setListings(active ?? []);
      } catch {
        setListings([]);
      }
    }
  };

  const startThread = (prop) => {
    const otherId = prop.agent_id || prop.seller_id;
    if (!otherId) return;
    setPicking(false);
    setThread({
      propertyId: prop.id,
      propertyTitle: prop.title || 'Property',
      otherId,
      otherName: prop.agent_id ? 'Estate Agent' : 'Seller',
      otherRole: prop.agent_id ? 'agent' : 'seller',
    });
  };

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backBtn}>
            <Text style={styles.backText}>← Messages</Text>
          </Pressable>
          {!thread && (
            <Pressable accessibilityRole="button" onPress={openPicker} style={styles.newBtn}>
              <Text style={styles.newBtnText}>{picking ? 'Close' : '+ New message'}</Text>
            </Pressable>
          )}
        </View>

        {picking && !thread && (
          <View style={styles.pickerBox}>
            <Text style={styles.pickerTitle}>Choose a listing to message its Agent or Seller:</Text>
            {listings.length === 0 ? (
              <Text style={styles.pickerMeta}>No active listings available.</Text>
            ) : (
              listings.map((p) => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  style={styles.pickerRow}
                  onPress={() => startThread(p)}
                >
                  <Text style={styles.pickerRowTitle} numberOfLines={1}>{p.title}</Text>
                  <Text style={styles.pickerMeta}>
                    {p.agent_id ? 'Message Agent →' : 'Message Seller →'}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        )}

        <PropertyMessages
          meId={meId}
          conversations={inbox.conversations}
          onRefresh={inbox.refresh}
          active={thread}
          onOpen={setThread}
          onClose={() => {
            setThread(null);
            inbox.refresh();
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F6F5F0' },
  content: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 32, gap: 14, maxWidth: 800, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  backBtn: { paddingVertical: 4 },
  backText: { fontSize: 20, fontWeight: '700', color: '#292424' },
  newBtn: {
    borderWidth: 1,
    borderColor: '#292424',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: '#F6F5F0',
  },
  newBtnText: { fontSize: 12, fontWeight: '700', color: '#292424' },
  pickerBox: {
    borderWidth: 1,
    borderColor: '#292424',
    borderRadius: 8,
    padding: 12,
    gap: 8,
    backgroundColor: 'rgba(182, 51, 30, 0.06)',
  },
  pickerTitle: { fontSize: 13, fontWeight: '700', color: '#292424' },
  pickerRow: {
    borderWidth: 1,
    borderColor: '#292424',
    borderRadius: 8,
    padding: 10,
    backgroundColor: '#F6F5F0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  pickerRowTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: '#292424' },
  pickerMeta: { fontSize: 12, color: '#B6331E', fontWeight: '600' },
});
