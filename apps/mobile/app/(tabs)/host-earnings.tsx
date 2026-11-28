import React, { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyView, ErrorView, LoadingView } from '../../src/components/StateView';
import { formatInr, mobileApi } from '../../src/lib/api';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

export default function HostEarningsScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const qc = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const earningsQuery = useQuery({
    queryKey: ['host-earnings'],
    queryFn: async () => (await mobileApi.getHostEarnings()).data as any
  });

  const payoutMutation = useMutation({
    mutationFn: () => mobileApi.request('/hosts/payouts/request', { method: 'POST', body: '{}' }),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['host-earnings'] });
      Alert.alert('Payout Requested', 'Simulated payout request recorded.');
    },
    onError: (err) => setActionError((err as Error).message)
  });

  if (earningsQuery.isLoading) {
    return <LoadingView label="Loading earnings & utilization..." />;
  }
  if (earningsQuery.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ErrorView
          message={(earningsQuery.error as Error).message}
          onRetry={() => void earningsQuery.refetch()}
        />
      </View>
    );
  }

  const data = earningsQuery.data;
  const sessions: any[] = data?.recentSessions ?? [];
  const totalKwh = sessions.reduce((s, x) => s + Number(x.energyConsumedWh ?? 0), 0) / 1000;
  const canRequest = (data?.pendingPayoutPaise ?? 0) >= 10000;

  const confirmPayout = () => {
    Alert.alert(
      'Request Simulated Payout',
      `Withdraw ${formatInr(data?.pendingPayoutPaise ?? 0)}? In sandbox mode this creates a simulated payout record.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm Request', onPress: () => payoutMutation.mutate() }
      ]
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={
        <RefreshControl
          refreshing={earningsQuery.isRefetching}
          onRefresh={() => void earningsQuery.refetch()}
          tintColor={colors.primary}
        />
      }
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600' }}>Lifetime Host Earnings</Text>
        <Text style={{ color: colors.primary, fontSize: 30, fontWeight: '800', marginTop: 4 }}>
          {formatInr(data?.totalEarningsPaise ?? 0)}
        </Text>
        <Text style={{ color: colors.text, fontSize: 13, marginTop: 6 }}>
          Available for payout: {formatInr(data?.pendingPayoutPaise ?? 0)}
        </Text>

        <View style={[styles.analyticsRow, { borderTopColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>Delivered</Text>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>{totalKwh.toFixed(1)} kWh</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>Sessions</Text>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>{sessions.length}</Text>
          </View>
        </View>

        {actionError ? <ErrorView message={actionError} /> : null}

        <TouchableOpacity
          onPress={confirmPayout}
          disabled={!canRequest || payoutMutation.isPending}
          style={[
            styles.btn,
            { backgroundColor: canRequest ? colors.primary : colors.cardElevated }
          ]}
        >
          <Text
            style={{
              color: canRequest ? colors.primaryText : colors.textMuted,
              fontWeight: '700',
              fontSize: 13
            }}
          >
            {payoutMutation.isPending ? 'Submitting...' : 'Request Payout (Min ₹100, Simulated)'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: 8 }}>
          Completed Charging Revenue
        </Text>
        {!sessions.length ? (
          <EmptyView
            icon="wallet-outline"
            title="No completed sessions yet"
            description="Revenue from finished sessions at your chargers will be itemized here."
          />
        ) : (
          sessions.map((s: any, idx: number) => (
            <View key={idx} style={[styles.row, { borderBottomColor: colors.border }]}>
              <Text style={{ color: colors.text, fontSize: 13 }}>
                {(s.energyConsumedWh / 1000).toFixed(2)} kWh delivered
              </Text>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>
                {formatInr(s.energyChargePaise)}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  analyticsRow: { flexDirection: 'row', marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1 },
  btn: { borderRadius: radii.md, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1 }
});
