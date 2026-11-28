import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { radii, spacing, themePalettes } from '../theme/colors';

export function LoadingView({ label = 'Loading...' }: { label?: string }) {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  return (
    <View style={[styles.center, { backgroundColor: colors.bg }]}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text style={[styles.muted, { color: colors.textMuted, marginTop: spacing.sm }]}>{label}</Text>
    </View>
  );
}

export function ErrorView({
  message,
  onRetry
}: {
  message: string;
  onRetry?: () => void;
}) {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  return (
    <View style={[styles.banner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
      <View style={styles.row}>
        <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
        <Text style={[styles.bannerTitle, { color: colors.danger }]}>Unable to complete request</Text>
      </View>
      <Text style={[styles.bannerBody, { color: colors.text }]}>{message}</Text>
      {onRetry && (
        <TouchableOpacity
          onPress={onRetry}
          style={[styles.retryBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Ionicons name="refresh-outline" size={14} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>Try Again</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EmptyView({
  icon = 'file-tray-outline',
  title,
  description,
  actionLabel,
  onAction
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  return (
    <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Ionicons name={icon} size={28} color={colors.textMuted} />
      <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.emptyDesc, { color: colors.textMuted }]}>{description}</Text>
      {actionLabel && onAction && (
        <TouchableOpacity
          onPress={onAction}
          style={[styles.actionBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={{ color: colors.primaryText, fontSize: 13, fontWeight: '700' }}>
            {actionLabel}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  muted: { fontSize: 13 },
  banner: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.lg,
    margin: spacing.lg
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bannerTitle: { fontSize: 14, fontWeight: '700' },
  bannerBody: { fontSize: 13, marginTop: spacing.xs, lineHeight: 18 },
  retryBtn: {
    marginTop: spacing.md,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.sm,
    borderWidth: 1
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.xxl,
    alignItems: 'center',
    marginTop: spacing.md
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', marginTop: spacing.sm, textAlign: 'center' },
  emptyDesc: { fontSize: 13, marginTop: spacing.xs, textAlign: 'center', lineHeight: 18 },
  actionBtn: {
    marginTop: spacing.lg,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.md
  }
});
