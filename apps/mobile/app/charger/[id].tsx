import React, { useState } from 'react';
import {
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
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

export default function ChargerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const qc = useQueryClient();

  const [slotHours, setSlotHours] = useState(1);
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const chargerQuery = useQuery({
    queryKey: ['charger', id],
    queryFn: async () => (await mobileApi.getChargerDetails(id)).data as any
  });

  const bookMutation = useMutation({
    mutationFn: async () => {
      const charger = chargerQuery.data;
      const connectorId = selectedConnectorId ?? charger.connectors?.[0]?.id;
      const start = new Date(Date.now() + 5 * 60000);
      const end = new Date(start.getTime() + slotHours * 3600 * 1000);
      const estWh = Math.round(charger.maxPowerKw * 1000 * slotHours * 0.7);
      return mobileApi.createBooking(
        {
          chargerId: charger.id,
          connectorId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          estimatedEnergyWh: Math.max(5000, estWh)
        },
        `bk_${charger.id}_${slotHours}_${Math.floor(Date.now() / 10000)}`
      );
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      router.replace('/(tabs)/bookings');
    },
    onError: (err) => setError((err as Error).message)
  });

  if (chargerQuery.isLoading) {
    return <LoadingView label="Loading charger details..." />;
  }

  if (chargerQuery.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 40 }}>
        <ErrorView
          message={(chargerQuery.error as Error).message}
          onRetry={() => void chargerQuery.refetch()}
        />
      </View>
    );
  }

  const c = chargerQuery.data;
  if (!c) return null;

  const estKwh = Math.max(5, Math.round(c.maxPowerKw * slotHours * 0.7));
  const estTotalPaise = estKwh * (c.pricing?.pricePerKwhPaise ?? 1500);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.scroll}>
      <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
        <Ionicons name="arrow-back" size={18} color={colors.text} />
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>Back to Explore</Text>
      </TouchableOpacity>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
          {c.stationType} · {c.currentType} {c.maxPowerKw} kW
        </Text>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 22, marginTop: 4 }}>
          {c.name}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4, lineHeight: 19 }}>
          {c.addressSummary}
        </Text>

        <View style={[styles.priceRow, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>Energy Tariff</Text>
          <Text style={{ color: colors.primary, fontSize: 18, fontWeight: '800' }}>
            {formatInr(c.pricing?.pricePerKwhPaise ?? 0)} / kWh
          </Text>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Select Connector</Text>
        {(c.connectors ?? []).map((cn: any) => {
          const active = (selectedConnectorId ?? c.connectors?.[0]?.id) === cn.id;
          return (
            <TouchableOpacity
              key={cn.id}
              onPress={() => setSelectedConnectorId(cn.id)}
              style={[
                styles.option,
                {
                  borderColor: active ? colors.primary : colors.border,
                  backgroundColor: active ? colors.primarySoft : colors.bg
                }
              ]}
            >
              <Text style={{ color: active ? colors.primary : colors.text, fontWeight: '700', fontSize: 14 }}>
                Connector #{cn.connectorNumber} · {cn.connectorType} ({cn.maxPowerKw} kW)
              </Text>
            </TouchableOpacity>
          );
        })}

        <Text style={[styles.sectionTitle, { color: colors.text, marginTop: spacing.md }]}>
          Slot Duration
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[1, 2, 3].map((hrs) => {
            const active = slotHours === hrs;
            return (
              <TouchableOpacity
                key={hrs}
                onPress={() => setSlotHours(hrs)}
                style={[
                  styles.slotPill,
                  {
                    borderColor: active ? colors.primary : colors.border,
                    backgroundColor: active ? colors.primarySoft : colors.bg
                  }
                ]}
              >
                <Text style={{ color: active ? colors.primary : colors.text, fontWeight: '700' }}>
                  {hrs} hr
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.estBox, { backgroundColor: colors.cardElevated }]}>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            Estimated ~{estKwh} kWh · Energy subtotal {formatInr(estTotalPaise)}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
            Final bill is calculated strictly from metered watt-hours.
          </Text>
        </View>

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <Text style={{ color: colors.danger, fontSize: 12 }}>{error}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          onPress={() => bookMutation.mutate()}
          disabled={bookMutation.isPending}
          style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: bookMutation.isPending ? 0.65 : 1 }]}
        >
          <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 15 }}>
            {bookMutation.isPending ? 'Reserving Slot...' : 'Confirm Reservation'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, paddingTop: 48 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.md },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  priceRow: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  option: { borderWidth: 1, borderRadius: radii.md, padding: 12, marginBottom: 8 },
  slotPill: { flex: 1, borderWidth: 1, borderRadius: radii.md, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  estBox: { marginTop: spacing.md, padding: 12, borderRadius: radii.md },
  errorBox: { marginTop: spacing.md, borderWidth: 1, borderRadius: radii.sm, padding: 10 },
  primaryBtn: { borderRadius: radii.md, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg }
});
