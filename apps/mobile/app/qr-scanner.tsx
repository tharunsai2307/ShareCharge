import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../src/lib/api';
import { useAppStore } from '../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../src/theme/colors';

export default function QrScannerScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];

  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submitCheckIn = async (token: string) => {
    if (!bookingId) {
      setError('Missing booking ID for check-in.');
      return;
    }
    if (!token.trim()) {
      setError('Enter or scan a valid check-in token.');
      return;
    }
    setError(null);
    setStatusMsg('Verifying QR token with ChargeShare...');
    try {
      await mobileApi.checkInBooking(bookingId, token.trim());
      setStatusMsg('Checked in! Returning to your reservation...');
      setTimeout(() => router.replace('/(tabs)/bookings'), 800);
    } catch (err) {
      setScanned(false);
      setStatusMsg(null);
      setError((err as Error).message);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
        <Ionicons name="arrow-back" size={18} color={colors.text} />
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>Cancel</Text>
      </TouchableOpacity>

      <Text style={[styles.title, { color: colors.text }]}>Scan Charger QR Code</Text>
      <Text style={[styles.sub, { color: colors.textMuted }]}>
        Point your camera at the ChargeShare QR label on the charger unit
      </Text>

      {!permission?.granted ? (
        <View style={[styles.permBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="camera-outline" size={28} color={colors.textMuted} style={{ marginBottom: 8 }} />
          <Text style={{ color: colors.text, textAlign: 'center', marginBottom: 14, fontSize: 13 }}>
            Camera permission is required to scan charger QR codes on Android.
          </Text>
          <TouchableOpacity
            onPress={requestPermission}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, paddingHorizontal: 18 }]}
          >
            <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 13 }}>
              Grant Camera Permission
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={[styles.cameraBox, { borderColor: colors.primary }]}>
          <CameraView
            style={StyleSheet.absoluteFillObject}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              if (!scanned && data) {
                setScanned(true);
                void submitCheckIn(data);
              }
            }}
          />
        </View>
      )}

      {statusMsg ? (
        <Text style={{ color: colors.primary, marginTop: 12, fontWeight: '700', fontSize: 13 }}>
          {statusMsg}
        </Text>
      ) : null}
      {error ? (
        <Text style={{ color: colors.danger, marginTop: 12, fontSize: 13 }}>{error}</Text>
      ) : null}

      <View style={[styles.manualBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 8 }}>
          Or enter check-in token manually:
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={manualToken}
            onChangeText={setManualToken}
            placeholder="CSQR-..."
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
          />
          <TouchableOpacity
            onPress={() => void submitCheckIn(manualToken)}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, paddingHorizontal: 16 }]}
          >
            <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 13 }}>Verify</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.xl, paddingTop: 48 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.md },
  title: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 13, marginTop: 4, marginBottom: spacing.lg },
  cameraBox: { height: 280, borderRadius: radii.lg, borderWidth: 2, overflow: 'hidden' },
  permBox: { padding: spacing.xl, borderRadius: radii.lg, borderWidth: 1, alignItems: 'center' },
  manualBox: { marginTop: spacing.lg, padding: spacing.lg, borderRadius: radii.lg, borderWidth: 1 },
  input: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, minHeight: 44, fontSize: 14 },
  primaryBtn: { borderRadius: radii.md, minHeight: 44, alignItems: 'center', justifyContent: 'center' }
});
