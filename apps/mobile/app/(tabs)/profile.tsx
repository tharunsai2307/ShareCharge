import React, { useState } from 'react';
import {
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectorType } from '@chargeshare/shared-types';
import { EmptyView, ErrorView } from '../../src/components/StateView';
import { mobileApi } from '../../src/lib/api';
import { scanNearbyBleChargers } from '../../src/services/androidNative';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

const CONNECTOR_OPTIONS: ConnectorType[] = ['CCS2', 'TYPE_2', 'CHADEMO', 'BHARAT_DC001', 'BHARAT_AC001'];

export default function ProfileScreen() {
  const { user, activeMode, colorScheme, setActiveMode, setUser, toggleColorScheme, logout } =
    useAppStore();
  const colors = themePalettes[colorScheme];
  const qc = useQueryClient();

  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [regNo, setRegNo] = useState('');
  const [connectorType, setConnectorType] = useState<ConnectorType>('CCS2');
  const [batteryKwh, setBatteryKwh] = useState('');
  const [socPct, setSocPct] = useState('');
  const [vehicleError, setVehicleError] = useState<string | null>(null);
  const [bleDevices, setBleDevices] = useState<Array<{ id: string; name: string; rssi: number | null }>>([]);
  const [bleStatus, setBleStatus] = useState<string | null>(null);

  const vehiclesQuery = useQuery({
    queryKey: ['vehicles'],
    queryFn: async () => (await mobileApi.listVehicles()).data
  });

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => (await mobileApi.request<any[]>('/notifications')).data
  });

  const switchModeMutation = useMutation({
    mutationFn: (mode: 'DRIVER' | 'HOST') => mobileApi.switchMode(mode),
    onSuccess: (res) => {
      setUser(res.data);
      setActiveMode(res.data.activeMode);
      router.replace(res.data.activeMode === 'HOST' ? '/(tabs)/host-stations' : '/(tabs)/discover');
    },
    onError: (err) => Alert.alert('Mode Switch Failed', (err as Error).message)
  });

  const addVehicleMutation = useMutation({
    mutationFn: () => {
      const cap = Number(batteryKwh);
      const soc = socPct.trim() ? Number(socPct) : undefined;
      if (!make.trim() || !model.trim() || regNo.trim().length < 4) {
        throw new Error('Enter vehicle make, model, and valid registration number.');
      }
      if (!Number.isFinite(cap) || cap <= 0) {
        throw new Error('Enter a valid battery capacity in kWh.');
      }
      return mobileApi.createVehicle({
        make: make.trim(),
        model: model.trim(),
        year: new Date().getFullYear(),
        registrationNumber: regNo.trim().toUpperCase(),
        connectorType,
        batteryCapacityKwh: cap,
        currentSocPercent: soc !== undefined && Number.isFinite(soc) ? Math.max(0, Math.min(100, soc)) : undefined,
        maxChargingPowerKw: connectorType === 'CCS2' ? 50 : 7.4,
        isDefault: true
      });
    },
    onSuccess: () => {
      setMake('');
      setModel('');
      setRegNo('');
      setBatteryKwh('');
      setSocPct('');
      setVehicleError(null);
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: (err) => setVehicleError((err as Error).message)
  });

  const deleteVehicleMutation = useMutation({
    mutationFn: (id: string) => mobileApi.request(`/drivers/vehicles/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['vehicles'] }),
    onError: (err) => Alert.alert('Delete Failed', (err as Error).message)
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => mobileApi.request(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] })
  });

  const handleBleScan = async () => {
    setBleStatus('Scanning nearby Bluetooth smart chargers...');
    try {
      const found = await scanNearbyBleChargers();
      setBleDevices(found);
      setBleStatus(found.length ? `Found ${found.length} BLE device(s)` : 'No ChargeShare BLE beacons nearby');
    } catch (err) {
      setBleStatus((err as Error).message);
    }
  };

  const confirmDeleteVehicle = (id: string, label: string) => {
    Alert.alert('Remove Vehicle', `Remove ${label} from your profile?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => deleteVehicleMutation.mutate(id) }
    ]);
  };

  const confirmSignOut = () => {
    Alert.alert('Sign Out', 'Sign out of ChargeShare on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          logout();
          router.replace('/(auth)/login');
        }
      }
    ]);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={
        <RefreshControl
          refreshing={vehiclesQuery.isRefetching || notifQuery.isRefetching}
          onRefresh={() => {
            void vehiclesQuery.refetch();
            void notifQuery.refetch();
          }}
          tintColor={colors.primary}
        />
      }
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>{user?.fullName ?? 'ChargeShare User'}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>{user?.email}</Text>

        <View style={[styles.rowBetween, { marginTop: spacing.lg }]}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
              Mode: {activeMode === 'DRIVER' ? 'EV Driver' : 'Charger Host'}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Switch between finding chargers and hosting stations
            </Text>
          </View>
          <TouchableOpacity
            disabled={switchModeMutation.isPending}
            onPress={() =>
              switchModeMutation.mutate(activeMode === 'DRIVER' ? 'HOST' : 'DRIVER')
            }
            style={[styles.modeBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 12 }}>
              {switchModeMutation.isPending
                ? 'Switching...'
                : `Switch to ${activeMode === 'DRIVER' ? 'Host' : 'Driver'}`}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.rowBetween, { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border }]}>
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14 }}>
            Appearance: {colorScheme === 'light' ? 'Light' : 'Dark'}
          </Text>
          <TouchableOpacity
            onPress={toggleColorScheme}
            style={[
              styles.themeBtn,
              { borderColor: colors.border, backgroundColor: colors.bg }
            ]}
          >
            <Ionicons
              name={colorScheme === 'light' ? 'moon-outline' : 'sunny-outline'}
              size={15}
              color={colors.text}
            />
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>
              Switch to {colorScheme === 'light' ? 'Dark' : 'Light'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>My EV Vehicles</Text>
        {vehiclesQuery.isError ? (
          <ErrorView message={(vehiclesQuery.error as Error).message} onRetry={() => void vehiclesQuery.refetch()} />
        ) : !(vehiclesQuery.data ?? []).length ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
            No vehicles added yet. Register your EV to match compatible connectors.
          </Text>
        ) : (
          (vehiclesQuery.data ?? []).map((v) => (
            <View key={v.id} style={[styles.subCard, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>
                    {v.make} {v.model} ({v.registrationNumber})
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    {v.connectorType} · {v.batteryCapacityKwh} kWh{v.currentSocPercent != null ? ` · SoC ${v.currentSocPercent}%` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => confirmDeleteVehicle(v.id, `${v.make} ${v.model}`)}
                  style={{ padding: 6 }}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.danger} />
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}

        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: spacing.md, marginBottom: 6 }}>
          Add Vehicle
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={make}
            onChangeText={setMake}
            placeholder="Make (e.g. Tata)"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
          />
          <TextInput
            value={model}
            onChangeText={setModel}
            placeholder="Model (e.g. Nexon EV)"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <TextInput
            value={regNo}
            onChangeText={setRegNo}
            autoCapitalize="characters"
            placeholder="Reg No"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
          />
          <TextInput
            value={batteryKwh}
            onChangeText={setBatteryKwh}
            keyboardType="decimal-pad"
            placeholder="kWh"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { width: 74, borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
          />
          <TextInput
            value={socPct}
            onChangeText={setSocPct}
            keyboardType="numeric"
            placeholder="SoC%"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { width: 74, borderColor: colors.border, color: colors.text, backgroundColor: colors.bg }]}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {CONNECTOR_OPTIONS.map((cn) => (
            <TouchableOpacity
              key={cn}
              onPress={() => setConnectorType(cn)}
              style={[
                styles.connChip,
                {
                  borderColor: connectorType === cn ? colors.primary : colors.border,
                  backgroundColor: connectorType === cn ? colors.primarySoft : colors.bg
                }
              ]}
            >
              <Text style={{ color: connectorType === cn ? colors.primary : colors.text, fontSize: 11, fontWeight: '700' }}>
                {cn}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {vehicleError ? <Text style={{ color: colors.danger, fontSize: 12, marginTop: 8 }}>{vehicleError}</Text> : null}

        <TouchableOpacity
          disabled={addVehicleMutation.isPending}
          onPress={() => addVehicleMutation.mutate()}
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={{ color: colors.primaryText, fontWeight: '700' }}>
            {addVehicleMutation.isPending ? 'Saving...' : 'Save Vehicle'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Notifications</Text>
        {!(notifQuery.data ?? []).length ? (
          <EmptyView
            icon="notifications-off-outline"
            title="No notifications"
            description="Booking confirmations, session receipts, and host updates appear here."
          />
        ) : (
          (notifQuery.data ?? []).slice(0, 6).map((n) => (
            <TouchableOpacity
              key={n.id}
              onPress={() => !n.isRead && markReadMutation.mutate(n.id)}
              style={[
                styles.subCard,
                {
                  backgroundColor: n.isRead ? colors.bg : colors.primarySoft,
                  borderColor: colors.border
                }
              ]}
            >
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{n.title}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{n.body}</Text>
            </TouchableOpacity>
          ))
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Bluetooth Smart Charger Scan
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 8 }}>
          Discover nearby BLE-enabled EVSE hardware directly over Android Bluetooth.
        </Text>
        <TouchableOpacity
          onPress={() => void handleBleScan()}
          style={[styles.primaryBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border, borderWidth: 1 }]}
        >
          <Text style={{ color: colors.text, fontWeight: '700' }}>Scan Nearby BLE Chargers</Text>
        </TouchableOpacity>
        {bleStatus ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>{bleStatus}</Text> : null}
        {bleDevices.map((d) => (
          <View key={d.id} style={[styles.subCard, { backgroundColor: colors.bg, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{d.name}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>ID: {d.id} · RSSI: {d.rssi ?? '--'}</Text>
          </View>
        ))}
      </View>

      <TouchableOpacity
        onPress={confirmSignOut}
        style={[styles.logoutBtn, { borderColor: colors.danger, backgroundColor: colors.dangerSoft }]}
      >
        <Text style={{ color: colors.danger, fontWeight: '700' }}>Sign Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  subCard: { borderWidth: 1, borderRadius: radii.md, padding: spacing.md, marginTop: spacing.sm },
  title: { fontSize: 20, fontWeight: '800' },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modeBtn: { paddingHorizontal: 14, minHeight: 38, borderRadius: radii.sm, justifyContent: 'center' },
  themeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, minHeight: 36 },
  input: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, minHeight: 42, fontSize: 13 },
  connChip: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 9, paddingVertical: 6 },
  primaryBtn: { marginTop: spacing.md, borderRadius: radii.md, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  logoutBtn: { borderWidth: 1, borderRadius: radii.md, minHeight: 46, alignItems: 'center', justifyContent: 'center', marginBottom: 32 }
});
