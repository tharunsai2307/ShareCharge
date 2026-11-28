import React, { useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyView, ErrorView, LoadingView } from '../../src/components/StateView';
import { formatInr, mobileApi } from '../../src/lib/api';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

export default function BookingsScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const qc = useQueryClient();

  const [tab, setTab] = useState<'ALL' | 'UPCOMING' | 'COMPLETED'>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);
  const [ratingTargetId, setRatingTargetId] = useState<string | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [disputeBookingId, setDisputeBookingId] = useState<string | null>(null);
  const [disputeText, setDisputeText] = useState('');

  const bookingsQuery = useQuery({
    queryKey: ['bookings', 'driver'],
    queryFn: async () => (await mobileApi.listMyBookings('driver')).data
  });

  const checkInMutation = useMutation({
    mutationFn: ({ id, qrToken }: { id: string; qrToken: string }) =>
      mobileApi.checkInBooking(id, qrToken),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId: string) =>
      mobileApi.cancelBooking(bookingId, 'Cancelled by driver from app'),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const startSessionMutation = useMutation({
    mutationFn: (bookingId: string) =>
      mobileApi.startSession({ bookingId, mode: 'SIMULATION' }),
    onSuccess: (res) => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      router.push(`/session/${res.data.id}`);
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const reviewMutation = useMutation({
    mutationFn: () =>
      mobileApi.request('/marketplace/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: ratingTargetId,
          rating: ratingStars,
          comment: reviewComment.trim() || undefined
        })
      }),
    onSuccess: () => {
      setRatingTargetId(null);
      setReviewComment('');
      void qc.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const disputeMutation = useMutation({
    mutationFn: () =>
      mobileApi.request('/marketplace/disputes', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: disputeBookingId,
          category: 'OTHER',
          description: disputeText.trim()
        })
      }),
    onSuccess: () => {
      setDisputeBookingId(null);
      setDisputeText('');
      Alert.alert('Dispute Submitted', 'Our support team has received your report.');
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const confirmCancel = (bookingId: string, bookingCode: string) => {
    Alert.alert(
      'Cancel Reservation',
      `Cancel booking ${bookingCode}? This frees the slot for other drivers.`,
      [
        { text: 'Keep Booking', style: 'cancel' },
        {
          text: 'Cancel Booking',
          style: 'destructive',
          onPress: () => cancelMutation.mutate(bookingId)
        }
      ]
    );
  };

  if (bookingsQuery.isLoading) {
    return <LoadingView label="Loading your reservations..." />;
  }
  if (bookingsQuery.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ErrorView
          message={(bookingsQuery.error as Error).message}
          onRetry={() => void bookingsQuery.refetch()}
        />
      </View>
    );
  }

  const all = bookingsQuery.data ?? [];
  const filtered = all.filter((b) => {
    if (tab === 'UPCOMING') return ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHARGING'].includes(b.status);
    if (tab === 'COMPLETED') return b.status === 'COMPLETED';
    return true;
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.tabStrip, { borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        {(['ALL', 'UPCOMING', 'COMPLETED'] as const).map((t) => (
          <TouchableOpacity
            key={t}
            onPress={() => setTab(t)}
            style={[
              styles.tabBtn,
              tab === t ? { borderBottomColor: colors.primary, borderBottomWidth: 2 } : null
            ]}
          >
            <Text style={{ color: tab === t ? colors.primary : colors.textMuted, fontWeight: '700', fontSize: 13 }}>
              {t === 'ALL' ? 'All' : t === 'UPCOMING' ? 'Active' : 'Completed'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {actionError ? <ErrorView message={actionError} /> : null}

      <FlatList
        data={filtered}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ padding: spacing.lg }}
        refreshControl={
          <RefreshControl
            refreshing={bookingsQuery.isRefetching}
            onRefresh={() => void bookingsQuery.refetch()}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <EmptyView
            icon="calendar-outline"
            title="No reservations found"
            description="Explore nearby EV chargers on the map to reserve a charging slot."
            actionLabel="Explore Chargers"
            onAction={() => router.replace('/(tabs)/discover')}
          />
        }
        renderItem={({ item }) => {
          const canCancel = ['PENDING', 'CONFIRMED'].includes(item.status);
          return (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>
                  {item.bookingCode}
                </Text>
                <View style={[styles.badge, { backgroundColor: colors.cardElevated }]}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 11 }}>
                    {item.status}
                  </Text>
                </View>
              </View>

              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginTop: 6 }}>
                {item.charger?.name ?? 'EV Charger'}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                {new Date(item.startTime).toLocaleString()} · Est. {formatInr(item.estimatedAmountPaise)}
              </Text>

              {item.authorizedAddress ? (
                <View style={[styles.addressBox, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="key-outline" size={14} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>
                      ACCESS DETAILS UNLOCKED
                    </Text>
                  </View>
                  <Text style={{ color: colors.text, fontSize: 13, marginTop: 4 }}>
                    {item.authorizedAddress.addressLine1}, {item.authorizedAddress.city}
                  </Text>
                  {item.authorizedAddress.accessInstructions ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                      {item.authorizedAddress.accessInstructions}
                      {item.authorizedAddress.gateCode ? ` · Gate: ${item.authorizedAddress.gateCode}` : ''}
                    </Text>
                  ) : null}
                  {item.qrCheckInToken ? (
                    <Text style={{ color: colors.text, fontSize: 12, marginTop: 4, fontWeight: '600' }}>
                      Check-in Token: {item.qrCheckInToken}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.actionsRow}>
                {item.status === 'CONFIRMED' && item.qrCheckInToken && (
                  <>
                    <TouchableOpacity
                      onPress={() => router.push(`/qr-scanner?bookingId=${item.id}`)}
                      style={[styles.btn, { backgroundColor: colors.primary }]}
                    >
                      <Ionicons name="qr-code-outline" size={14} color={colors.primaryText} />
                      <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 12 }}>
                        Scan QR
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={checkInMutation.isPending}
                      onPress={() =>
                        checkInMutation.mutate({ id: item.id, qrToken: item.qrCheckInToken! })
                      }
                      style={[styles.btn, { backgroundColor: colors.cardElevated }]}
                    >
                      <Text style={{ color: colors.text, fontWeight: '600', fontSize: 12 }}>
                        Check In
                      </Text>
                    </TouchableOpacity>
                  </>
                )}

                {(item.status === 'CHECKED_IN' || item.status === 'CONFIRMED') && !item.session && (
                  <TouchableOpacity
                    disabled={startSessionMutation.isPending}
                    onPress={() => startSessionMutation.mutate(item.id)}
                    style={[styles.btn, { backgroundColor: colors.accent }]}
                  >
                    <Ionicons name="flash-outline" size={14} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>
                      Start Session
                    </Text>
                  </TouchableOpacity>
                )}

                {item.session && (
                  <TouchableOpacity
                    onPress={() => router.push(`/session/${item.session!.id}`)}
                    style={[styles.btn, { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary }]}
                  >
                    <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
                      {item.session.status === 'ACTIVE' ? 'Live Meter' : 'Receipt & Pay'}
                    </Text>
                  </TouchableOpacity>
                )}

                {canCancel && (
                  <TouchableOpacity
                    disabled={cancelMutation.isPending}
                    onPress={() => confirmCancel(item.id, item.bookingCode)}
                    style={[styles.btn, { backgroundColor: colors.dangerSoft }]}
                  >
                    <Text style={{ color: colors.danger, fontWeight: '600', fontSize: 12 }}>
                      Cancel
                    </Text>
                  </TouchableOpacity>
                )}

                {item.status === 'COMPLETED' && (
                  <>
                    <TouchableOpacity
                      onPress={() => {
                        setRatingTargetId(item.id);
                        setRatingStars(5);
                      }}
                      style={[styles.btn, { backgroundColor: colors.cardElevated }]}
                    >
                      <Ionicons name="star-outline" size={14} color={colors.text} />
                      <Text style={{ color: colors.text, fontWeight: '600', fontSize: 12 }}>Rate</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setDisputeBookingId(item.id)}
                      style={[styles.btn, { backgroundColor: colors.cardElevated }]}
                    >
                      <Text style={{ color: colors.textMuted, fontWeight: '600', fontSize: 12 }}>Report Issue</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          );
        }}
      />

      {/* Rating Modal */}
      <Modal visible={Boolean(ratingTargetId)} transparent animationType="fade" onRequestClose={() => setRatingTargetId(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>Rate Charging Experience</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginVertical: spacing.md }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setRatingStars(star)}>
                  <Ionicons
                    name={star <= ratingStars ? 'star' : 'star-outline'}
                    size={28}
                    color={star <= ratingStars ? colors.warning : colors.textMuted}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={reviewComment}
              onChangeText={setReviewComment}
              placeholder="Share feedback on access, speed, or host..."
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.modalInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setRatingTargetId(null)} style={styles.modalCancel}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={reviewMutation.isPending}
                onPress={() => reviewMutation.mutate()}
                style={[styles.modalConfirm, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.primaryText, fontWeight: '700' }}>Submit Review</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Dispute Modal */}
      <Modal visible={Boolean(disputeBookingId)} transparent animationType="fade" onRequestClose={() => setDisputeBookingId(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 8 }}>Report Booking Issue</Text>
            <TextInput
              value={disputeText}
              onChangeText={setDisputeText}
              placeholder="Describe the billing, charger fault, or access issue (min 10 characters)..."
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.modalInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setDisputeBookingId(null)} style={styles.modalCancel}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={disputeMutation.isPending || disputeText.trim().length < 10}
                onPress={() => disputeMutation.mutate()}
                style={[styles.modalConfirm, { backgroundColor: colors.danger, opacity: disputeText.trim().length < 10 ? 0.5 : 1 }]}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Submit Report</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  tabStrip: { flexDirection: 'row', borderBottomWidth: 1 },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.sm },
  addressBox: { marginTop: spacing.md, padding: spacing.md, borderRadius: radii.md, borderWidth: 1 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.md },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 38, borderRadius: radii.sm },
  modalOverlay: { flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(15,23,42,0.4)' },
  modalBox: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg },
  modalInput: { borderWidth: 1, borderRadius: radii.md, padding: 12, minHeight: 88, textAlignVertical: 'top', fontSize: 14 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: spacing.md },
  modalCancel: { paddingHorizontal: 12, paddingVertical: 10 },
  modalConfirm: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: radii.md }
});
