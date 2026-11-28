import React, { useState } from 'react';
import {
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyView, ErrorView, LoadingView } from '../../src/components/StateView';
import { formatInr, mobileApi } from '../../src/lib/api';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

export default function HostBookingsScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const qc = useQueryClient();

  const [tab, setTab] = useState<'PENDING' | 'ACTIVE' | 'ALL'>('PENDING');
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['bookings', 'host'],
    queryFn: async () => (await mobileApi.listMyBookings('host')).data
  });

  const respondMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'ACCEPT' | 'REJECT' }) =>
      mobileApi.respondToBooking(id, { action }),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['bookings', 'host'] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const confirmReject = (id: string, code: string) => {
    Alert.alert(
      'Reject Booking Request',
      `Decline reservation ${code}? The driver will be notified immediately.`,
      [
        { text: 'Keep Pending', style: 'cancel' },
        {
          text: 'Reject Request',
          style: 'destructive',
          onPress: () => respondMutation.mutate({ id, action: 'REJECT' })
        }
      ]
    );
  };

  if (query.isLoading) {
    return <LoadingView label="Loading incoming requests..." />;
  }
  if (query.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ErrorView
          message={(query.error as Error).message}
          onRetry={() => void query.refetch()}
        />
      </View>
    );
  }

  const all = query.data ?? [];
  const filtered = all.filter((b) => {
    if (tab === 'PENDING') return b.status === 'PENDING';
    if (tab === 'ACTIVE') return ['CONFIRMED', 'CHECKED_IN', 'CHARGING'].includes(b.status);
    return true;
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[styles.tabStrip, { borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        {(['PENDING', 'ACTIVE', 'ALL'] as const).map((t) => (
          <TouchableOpacity
            key={t}
            onPress={() => setTab(t)}
            style={[
              styles.tabBtn,
              tab === t ? { borderBottomColor: colors.primary, borderBottomWidth: 2 } : null
            ]}
          >
            <Text style={{ color: tab === t ? colors.primary : colors.textMuted, fontWeight: '700', fontSize: 13 }}>
              {t === 'PENDING' ? 'Pending' : t === 'ACTIVE' ? 'Active' : 'All'}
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
            refreshing={query.isRefetching}
            onRefresh={() => void query.refetch()}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <EmptyView
            icon="calendar-outline"
            title="No booking requests"
            description="Incoming driver reservation requests for your chargers will appear here."
          />
        }
        renderItem={({ item }) => (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowBetween}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>{item.bookingCode}</Text>
              <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: 12 }}>{item.status}</Text>
            </View>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginTop: 4 }}>
              {item.charger?.name}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              Slot: {new Date(item.startTime).toLocaleString()} · Est. {formatInr(item.estimatedAmountPaise)}
            </Text>

            {item.status === 'PENDING' && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: spacing.md }}>
                <TouchableOpacity
                  disabled={respondMutation.isPending}
                  onPress={() => respondMutation.mutate({ id: item.id, action: 'ACCEPT' })}
                  style={[styles.btn, { backgroundColor: colors.primary }]}
                >
                  <Text style={{ color: colors.primaryText, fontWeight: '700' }}>Accept</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={respondMutation.isPending}
                  onPress={() => confirmReject(item.id, item.bookingCode)}
                  style={[styles.btn, { backgroundColor: colors.dangerSoft }]}
                >
                  <Text style={{ color: colors.danger, fontWeight: '700' }}>Reject</Text>
                </TouchableOpacity>
              </View>
            )}

            {item.session && (
              <TouchableOpacity
                onPress={() => router.push(`/session/${item.session!.id}`)}
                style={[styles.btn, { backgroundColor: colors.primarySoft, marginTop: spacing.md }]}
              >
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
                  Monitor Session ({item.session.status})
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tabStrip: { flexDirection: 'row', borderBottomWidth: 1 },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  btn: { flex: 1, borderRadius: radii.md, minHeight: 42, alignItems: 'center', justifyContent: 'center' }
});
