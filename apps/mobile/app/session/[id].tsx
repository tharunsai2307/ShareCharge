import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorView, LoadingView } from '../../src/components/StateView';
import { formatInr, mobileApi } from '../../src/lib/api';
import {
  startAndroidSessionTracking,
  stopAndroidSessionTracking
} from '../../src/services/androidNative';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const qc = useQueryClient();
  const [paidMessage, setPaidMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['session', id],
    queryFn: async () => (await mobileApi.getSession(id)).data,
    refetchInterval: (q) => (q.state.data?.status === 'ACTIVE' ? 4000 : false)
  });

  useEffect(() => {
    if (sessionQuery.data?.status === 'ACTIVE') {
      void startAndroidSessionTracking();
    } else if (sessionQuery.data?.status === 'COMPLETED') {
      void stopAndroidSessionTracking();
    }
  }, [sessionQuery.data?.status]);

  const tickMutation = useMutation({
    mutationFn: () => mobileApi.simulateTick(id, { energyDeltaWh: 2500, powerWatts: 7400 }),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['session', id] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const stopMutation = useMutation({
    mutationFn: () => mobileApi.stopSession(id),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['session', id] });
      void qc.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const payMutation = useMutation({
    mutationFn: async () => {
      const s = sessionQuery.data!;
      const orderRes = await mobileApi.createPaymentOrder(
        { bookingId: s.bookingId, sessionId: s.id },
        `pay_${s.id}`
      );
      const orderId = orderRes.data.razorpayOrder.id;
      return mobileApi.verifyPayment({
        bookingId: s.bookingId,
        razorpayOrderId: orderId,
        razorpayPaymentId: `pay_sim_${Date.now()}`,
        razorpaySignature: `sim_sig_${orderId}`,
        simulate: true
      });
    },
    onSuccess: (res) => {
      setActionError(null);
      setPaidMessage(`Payment verified (${res.data.razorpayOrderId}). Digital receipt settled.`);
      void qc.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (err) => setActionError((err as Error).message)
  });

  const confirmStop = () => {
    Alert.alert(
      'Stop Charging Session',
      'End this charging session now and generate the final energy bill?',
      [
        { text: 'Continue Charging', style: 'cancel' },
        { text: 'Stop & Bill', style: 'destructive', onPress: () => stopMutation.mutate() }
      ]
    );
  };

  if (sessionQuery.isLoading) {
    return <LoadingView label="Loading charging telemetry..." />;
  }
  if (sessionQuery.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 40 }}>
        <ErrorView
          message={(sessionQuery.error as Error).message}
          onRetry={() => void sessionQuery.refetch()}
        />
      </View>
    );
  }

  const s = sessionQuery.data;
  if (!s) return null;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.scroll}>
      <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
        <Ionicons name="arrow-back" size={18} color={colors.text} />
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>Back to Sessions</Text>
      </TouchableOpacity>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.badgeRow}>
          <View style={[styles.badge, { backgroundColor: s.isSimulated ? colors.warningSoft : colors.primarySoft }]}>
            <Text style={{ color: s.isSimulated ? colors.warning : colors.primary, fontWeight: '700', fontSize: 11 }}>
              {s.isSimulated ? 'SIMULATED METER TELEMETRY' : 'OCPP HARDWARE TELEMETRY'}
            </Text>
          </View>
          <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: 12 }}>{s.status}</Text>
        </View>

        <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800', marginTop: spacing.md }}>
          {(s.energyConsumedWh / 1000).toFixed(2)} kWh
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
          Current draw {(s.currentPowerWatts / 1000).toFixed(1)} kW · Cumulative meter {s.currentMeterWh} Wh
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: spacing.sm }}>
          Invoice Breakdown
        </Text>
        <View style={styles.row}>
          <Text style={{ color: colors.textMuted }}>Energy Charge</Text>
          <Text style={{ color: colors.text, fontWeight: '600' }}>{formatInr(s.energyChargePaise)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.textMuted }}>Platform Fee (10%)</Text>
          <Text style={{ color: colors.text, fontWeight: '600' }}>{formatInr(s.platformFeePaise)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.textMuted }}>GST (18% on fee)</Text>
          <Text style={{ color: colors.text, fontWeight: '600' }}>{formatInr(s.gstPaise)}</Text>
        </View>
        <View style={[styles.row, { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }]}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>Total Payable</Text>
          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 18 }}>
            {formatInr(s.totalBillPaise)}
          </Text>
        </View>
      </View>

      {actionError ? <ErrorView message={actionError} /> : null}

      {s.status === 'ACTIVE' ? (
        <View style={{ gap: 10 }}>
          {s.isSimulated && (
            <TouchableOpacity
              disabled={tickMutation.isPending}
              onPress={() => tickMutation.mutate()}
              style={[styles.btn, { backgroundColor: colors.accent }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                {tickMutation.isPending ? 'Recording...' : 'Simulate +2.5 kWh Meter Pulse'}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            disabled={stopMutation.isPending}
            onPress={confirmStop}
            style={[styles.btn, { backgroundColor: colors.danger }]}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
              {stopMutation.isPending ? 'Stopping...' : 'Stop Charging & Finalize Bill'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View>
          {paidMessage ? (
            <View style={[styles.card, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>{paidMessage}</Text>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => payMutation.mutate()}
              disabled={payMutation.isPending}
              style={[styles.btn, { backgroundColor: colors.primary, opacity: payMutation.isPending ? 0.65 : 1 }]}
            >
              <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 15 }}>
                {payMutation.isPending
                  ? 'Verifying Payment...'
                  : `Pay ${formatInr(s.totalBillPaise)} (Razorpay Sandbox)`}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, paddingTop: 48 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.md },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  badgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  btn: { borderRadius: radii.md, minHeight: 48, alignItems: 'center', justifyContent: 'center' }
});
