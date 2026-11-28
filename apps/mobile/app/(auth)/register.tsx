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

export default function RegisterScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const setSession = useAppStore((s) => s.setSession);
  const colors = themePalettes[scheme];

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [initialMode, setInitialMode] = useState<'DRIVER' | 'HOST'>('DRIVER');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    if (fullName.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (!email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const res = await mobileApi.register({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
        initialMode
      });
      setSession(res.data.tokens.accessToken, res.data.user);
      router.replace(initialMode === 'HOST' ? '/(tabs)/host-stations' : '/(tabs)/discover');
    } catch (err) {
      setError((err as Error).message || 'Registration failed');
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
        <TouchableOpacity onPress={() => router.back()} style={styles.backRow}>
          <Ionicons name="arrow-back" size={18} color={colors.text} />
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>Back</Text>
        </TouchableOpacity>

        <Text style={[styles.heading, { color: colors.text }]}>Create Account</Text>
        <Text style={[styles.sub, { color: colors.textMuted }]}>
          Switch between EV Driver and Charger Host modes anytime in Account settings.
        </Text>

        <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>Start as</Text>
          <View style={styles.modeRow}>
            {(['DRIVER', 'HOST'] as const).map((m) => {
              const active = initialMode === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => setInitialMode(m)}
                  style={[
                    styles.modePill,
                    {
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primarySoft : colors.bg
                    }
                  ]}
                >
                  <Ionicons
                    name={m === 'DRIVER' ? 'car-outline' : 'flash-outline'}
                    size={16}
                    color={active ? colors.primary : colors.textMuted}
                  />
                  <Text style={{ color: active ? colors.primary : colors.text, fontWeight: '700', fontSize: 13 }}>
                    {m === 'DRIVER' ? 'EV Driver' : 'Charger Host'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { color: colors.text }]}>Full Name</Text>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Full Name"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
          />

          <Text style={[styles.label, { color: colors.text, marginTop: spacing.md }]}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
          />

          <Text style={[styles.label, { color: colors.text, marginTop: spacing.md }]}>Phone (Optional)</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="+91 98XXXXXXXX"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text }]}
          />

          <Text style={[styles.label, { color: colors.text, marginTop: spacing.md }]}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Minimum 8 characters"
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
            onPress={handleRegister}
            disabled={loading}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: loading ? 0.65 : 1 }]}
          >
            {loading ? (
              <ActivityIndicator color={colors.primaryText} />
            ) : (
              <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>Create Account</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', padding: spacing.xl },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.lg },
  heading: { fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  sub: { fontSize: 13, marginTop: spacing.xs, marginBottom: spacing.lg, lineHeight: 19 },
  formCard: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  modeRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  modePill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    minHeight: 44,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center'
  },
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
  primaryBtnText: { fontWeight: '700', fontSize: 15 }
});
