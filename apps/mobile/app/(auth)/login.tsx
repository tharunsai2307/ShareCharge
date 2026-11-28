import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../src/lib/api';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

const SUPABASE_CONFIGURED = Boolean(
  process.env.EXPO_PUBLIC_SUPABASE_URL &&
  !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('your-project')
);

export default function LoginScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const setSession = useAppStore((s) => s.setSession);
  const colors = themePalettes[scheme];

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setError('Enter both your email address and password.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await mobileApi.login({ email: email.trim(), password });
      setSession(res.data.tokens.accessToken, res.data.user);
      router.replace(res.data.user.activeMode === 'HOST' ? '/(tabs)/host-stations' : '/(tabs)/discover');
    } catch (err) {
      setError((err as Error).message || 'Unable to sign in. Check your credentials and server connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleNotice = () => {
    if (!SUPABASE_CONFIGURED) {
      setError(
        'Google Sign-In requires EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to be configured.'
      );
    }
  };

  const handleOneClickDemo = async (mode: 'DRIVER' | 'HOST') => {
    setError(null);
    setLoading(true);
    try {
      const res = await mobileApi.oneClickDemoLogin(mode);
      setSession(res.data.tokens.accessToken, { ...res.data.user, activeMode: mode });
      router.replace(mode === 'HOST' ? '/(tabs)/host-stations' : '/(tabs)/discover');
    } catch (err) {
      setError((err as Error).message || 'Unable to start demo session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={[styles.logoBox, { backgroundColor: colors.primary }]}>
            <Ionicons name="flash" size={22} color={colors.primaryText} />
          </View>
          <Text style={[styles.brand, { color: colors.text }]}>ChargeShare</Text>
          <Text style={[styles.sub, { color: colors.textMuted }]}>
            Peer-to-peer EV charging across residential driveways and commercial hubs
          </Text>
        </View>

        <View style={[styles.demoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.demoHeader}>
            <Text style={[styles.demoTitle, { color: colors.textMuted }]}>Instant Demo Access</Text>
            <Text style={[styles.demoHint, { color: colors.primary }]}>One-tap login</Text>
          </View>
          <View style={styles.demoRow}>
            <TouchableOpacity
              onPress={() => handleOneClickDemo('DRIVER')}
              disabled={loading}
              activeOpacity={0.85}
              style={[styles.demoPrimaryBtn, { backgroundColor: colors.primary, opacity: loading ? 0.65 : 1 }]}
            >
              <Ionicons name="car" size={18} color={colors.primaryText} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.demoBtnTitle, { color: colors.primaryText }]}>EV Driver</Text>
                <Text style={[styles.demoBtnSub, { color: colors.primaryText, opacity: 0.85 }]}>
                  Find & book
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleOneClickDemo('HOST')}
              disabled={loading}
              activeOpacity={0.85}
              style={[
                styles.demoOutlineBtn,
                { backgroundColor: colors.primarySoft, borderColor: colors.primary, opacity: loading ? 0.65 : 1 }
              ]}
            >
              <Ionicons name="flash" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.demoBtnTitle, { color: colors.primary }]}>Owner Demo</Text>
                <Text style={[styles.demoBtnSub, { color: colors.textMuted }]}>Host & earn</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
          />

          <Text style={[styles.label, { color: colors.text, marginTop: spacing.md }]}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Enter your password"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
          />

          {error ? (
            <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
              <Text style={{ color: colors.danger, fontSize: 12, flex: 1 }}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={handleLogin}
            disabled={loading}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: loading ? 0.65 : 1 }]}
          >
            {loading ? (
              <ActivityIndicator color={colors.primaryText} />
            ) : (
              <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>Sign In</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleGoogleNotice}
            disabled={loading}
            style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Ionicons name="logo-google" size={16} color={colors.text} />
            <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
              Continue with Google
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={() => router.push('/(auth)/register')}
          style={{ marginTop: spacing.xl, paddingVertical: spacing.sm }}
        >
          <Text style={{ color: colors.primary, textAlign: 'center', fontWeight: '600', fontSize: 14 }}>
            New to ChargeShare? Create an account
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', padding: spacing.xl },
  header: { marginBottom: spacing.lg },
  logoBox: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md
  },
  brand: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  sub: { fontSize: 14, marginTop: spacing.xs, lineHeight: 20 },
  demoCard: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.lg
  },
  demoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm
  },
  demoTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  demoHint: { fontSize: 11, fontWeight: '600' },
  demoRow: { flexDirection: 'row', gap: spacing.sm },
  demoPrimaryBtn: {
    flex: 1,
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 52
  },
  demoOutlineBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 52
  },
  demoBtnTitle: { fontSize: 13, fontWeight: '700' },
  demoBtnSub: { fontSize: 11, marginTop: 1 },
  formCard: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.lg
  },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    minHeight: 46,
    fontSize: 15
  },
  errorBox: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderRadius: radii.sm,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  primaryBtn: {
    borderRadius: radii.md,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.lg
  },
  primaryBtnText: { fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: radii.md,
    minHeight: 46,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md
  },
  secondaryBtnText: { fontWeight: '600', fontSize: 14 }
});
