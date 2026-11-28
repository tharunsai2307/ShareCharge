import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { PublicChargerDiscoveryItem } from '@chargeshare/shared-types';
import { formatInr } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { radii, spacing, themePalettes } from '../theme/colors';

export function ChargerCard({
  item,
  aiBadge,
  onPress
}: {
  item: PublicChargerDiscoveryItem;
  aiBadge?: string;
  onPress: () => void;
}) {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const isAvailable = item.operationalStatus === 'AVAILABLE';

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border }
      ]}
    >
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, paddingRight: spacing.sm }}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={[styles.sub, { color: colors.textMuted }]} numberOfLines={1}>
            {item.stationName} · {(item.distanceMeters / 1000).toFixed(1)} km
          </Text>
        </View>
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: isAvailable ? colors.primarySoft : colors.warningSoft }
          ]}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: '700',
              color: isAvailable ? colors.primary : colors.warning
            }}
          >
            {item.operationalStatus}
          </Text>
        </View>
      </View>

      {aiBadge ? (
        <View style={[styles.aiBanner, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name="sparkles-outline" size={13} color={colors.primary} />
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary, flex: 1 }}>
            {aiBadge}
          </Text>
        </View>
      ) : null}

      <View style={[styles.rowBetween, { marginTop: spacing.md }]}>
        <View style={styles.metaRow}>
          <Ionicons
            name={item.stationType === 'COMMERCIAL' ? 'business-outline' : 'home-outline'}
            size={14}
            color={colors.textMuted}
          />
          <Text style={[styles.meta, { color: colors.textMuted }]}>
            {item.currentType} · {item.maxPowerKw} kW · {item.stationType === 'COMMERCIAL' ? 'Commercial' : 'Home'}
          </Text>
        </View>
        <Text style={[styles.price, { color: colors.primary }]}>
          {formatInr(item.pricing?.pricePerKwhPaise ?? 0)}/kWh
        </Text>
      </View>

      {!item.isExactLocation && (
        <View style={[styles.metaRow, { marginTop: spacing.xs }]}>
          <Ionicons name="shield-checkmark-outline" size={12} color={colors.textMuted} />
          <Text style={[styles.privacyNote, { color: colors.textMuted }]}>
            Approximate area shown; driveway address unlocks on confirmation
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.lg,
    marginBottom: spacing.md
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.sm },
  aiBanner: {
    marginTop: spacing.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  meta: { fontSize: 12, fontWeight: '500' },
  price: { fontSize: 14, fontWeight: '700' },
  privacyNote: { fontSize: 11, flex: 1 }
});
