import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { submitTransactionReview } from '../services/reviewService';

function StarRow({ label, value, onChange, disabled }) {
  return (
    <View style={styles.questionBlock}>
      <Text style={styles.questionLabel}>{label}</Text>
      <View style={styles.starsRow}>
        {[1, 2, 3, 4, 5].map((n) => {
          const active = n <= value;
          return (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${n} out of 5`}
              disabled={disabled}
              onPress={() => onChange(n)}
              style={[styles.starBtn, active && styles.starBtnActive]}
            >
              <Text style={[styles.starText, active && styles.starTextActive]}>★</Text>
            </Pressable>
          );
        })}
        <Text style={styles.scoreHint}>{value}/5</Text>
      </View>
    </View>
  );
}

/**
 * Figma-styled post-sale / post-rental rating & short questionnaire modal.
 * Allows Buyers, Sellers, and Agents to rate their counterpart after completion.
 */
export default function TransactionReviewModal({
  visible,
  propertyId,
  propertyTitle,
  reviewerId,
  reviewerRole,
  targetId,
  targetRole,
  targetName,
  onClose,
  onSubmitted,
}) {
  const [rating, setRating] = useState(5);
  const [communication, setCommunication] = useState(5);
  const [professionalism, setProfessionalism] = useState(5);
  const [wouldRecommend, setWouldRecommend] = useState(true);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!visible) return null;

  const roleLabel =
    targetRole === 'agent' ? 'Estate Agent' : targetRole === 'seller' ? 'Seller' : 'Buyer';

  const handleSubmit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await submitTransactionReview({
        propertyId,
        propertyTitle,
        reviewerId,
        reviewerRole,
        targetId,
        targetRole,
        targetName: targetName || roleLabel,
        rating,
        communicationRating: communication,
        professionalismRating: professionalism,
        wouldRecommend,
        comment,
      });
      setComment('');
      onSubmitted?.(saved);
      onClose?.();
    } catch (failure) {
      setError(failure.message || 'Unable to submit review.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <Text style={styles.title}>Rate your {roleLabel}</Text>
            <Pressable accessibilityRole="button" onPress={onClose} disabled={busy}>
              <Text style={styles.skipLink}>Skip</Text>
            </Pressable>
          </View>

          <View style={styles.summaryCard}>
            <Text style={styles.summaryTitle}>{propertyTitle || 'Completed transaction'}</Text>
            <Text style={styles.summarySub}>
              Feedback for {targetName || roleLabel} · helps keep HOLMIA trustworthy
            </Text>
          </View>

          <StarRow
            label="1. Overall experience"
            value={rating}
            onChange={setRating}
            disabled={busy}
          />
          <StarRow
            label="2. Communication & responsiveness"
            value={communication}
            onChange={setCommunication}
            disabled={busy}
          />
          <StarRow
            label="3. Professionalism & transparency"
            value={professionalism}
            onChange={setProfessionalism}
            disabled={busy}
          />

          <View style={styles.questionBlock}>
            <Text style={styles.questionLabel}>
              4. Would you recommend this {roleLabel.toLowerCase()}?
            </Text>
            <View style={styles.toggleRow}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: wouldRecommend }}
                disabled={busy}
                onPress={() => setWouldRecommend(true)}
                style={[styles.pillBtn, wouldRecommend && styles.pillBtnActive]}
              >
                <Text style={[styles.pillText, wouldRecommend && styles.pillTextActive]}>
                  Yes, definitely
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: !wouldRecommend }}
                disabled={busy}
                onPress={() => setWouldRecommend(false)}
                style={[styles.pillBtn, !wouldRecommend && styles.pillBtnActive]}
              >
                <Text style={[styles.pillText, !wouldRecommend && styles.pillTextActive]}>
                  Not really
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.questionBlock}>
            <Text style={styles.questionLabel}>5. Short comment (optional)</Text>
            <TextInput
              style={styles.textarea}
              placeholder="e.g. Fast replies, smooth handover and accurate listing."
              placeholderTextColor="#7A736D"
              value={comment}
              onChangeText={setComment}
              multiline
              maxLength={500}
              editable={!busy}
            />
          </View>

          {error ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
            onPress={handleSubmit}
          >
            {busy ? (
              <ActivityIndicator color="#F6F5F0" />
            ) : (
              <Text style={styles.primaryBtnText}>Submit review ({rating} ★)</Text>
            )}
          </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F6F5F0' },
  content: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 32, gap: 16, maxWidth: 640, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: '#292424' },
  skipLink: { fontSize: 14, color: '#66605A', fontWeight: '600' },
  summaryCard: { backgroundColor: 'rgba(182, 51, 30, 0.1)', borderRadius: 8, padding: 14, gap: 4 },
  summaryTitle: { fontSize: 15, fontWeight: '700', color: '#292424' },
  summarySub: { fontSize: 13, color: '#292424' },
  questionBlock: { gap: 8 },
  questionLabel: { fontSize: 14, fontWeight: '600', color: '#292424' },
  starsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  starBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#292424',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6F5F0',
  },
  starBtnActive: {
    backgroundColor: '#B6331E',
    borderColor: '#B6331E',
  },
  starText: { fontSize: 20, color: '#292424' },
  starTextActive: { color: '#F6F5F0' },
  scoreHint: { fontSize: 13, fontWeight: '700', color: '#292424', marginLeft: 4 },
  toggleRow: { flexDirection: 'row', gap: 10 },
  pillBtn: {
    flex: 1,
    height: 42,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#292424',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6F5F0',
  },
  pillBtnActive: { backgroundColor: '#292424' },
  pillText: { fontSize: 13, fontWeight: '600', color: '#292424' },
  pillTextActive: { color: '#F6F5F0' },
  textarea: {
    borderWidth: 1,
    borderColor: '#292424',
    borderRadius: 8,
    padding: 12,
    minHeight: 84,
    fontSize: 14,
    color: '#292424',
    backgroundColor: '#F6F5F0',
    textAlignVertical: 'top',
  },
  errorText: { fontSize: 13, color: '#B6331E', fontWeight: '600' },
  primaryBtn: {
    height: 52,
    borderRadius: 8,
    backgroundColor: '#B6331E',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { fontSize: 16, fontWeight: '700', color: '#F6F5F0' },
});
