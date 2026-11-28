import React, { useState } from 'react';
import {
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectorType } from '@chargeshare/shared-types';
import { EmptyView, ErrorView, LoadingView } from '../../src/components/StateView';
import { formatInr, mobileApi } from '../../src/lib/api';
import { searchOpenStreetMapPlace } from '../../src/lib/geocoder';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

const CONNECTOR_OPTIONS: ConnectorType[] = ['TYPE_2', 'CCS2', 'BHARAT_AC001', 'BHARAT_DC001'];

export default function HostStationsScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];
  const qc = useQueryClient();

  const [formOpen, setFormOpen] = useState(false);
  const [stationType, setStationType] = useState<'RESIDENTIAL' | 'COMMERCIAL'>('RESIDENTIAL');
  const [stationName, setStationName] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [chargerName, setChargerName] = useState('');
  const [currentType, setCurrentType] = useState<'AC' | 'DC'>('AC');
  const [connectorType, setConnectorType] = useState<ConnectorType>('TYPE_2');
  const [powerKw, setPowerKw] = useState('7.4');
  const [priceInr, setPriceInr] = useState('15');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<any>(null);

  const stationsQuery = useQuery({
    queryKey: ['host-stations'],
    queryFn: async () => (await mobileApi.listHostStations()).data as any[]
  });

  const captureGps = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setFormError('Location permission denied. Use "Find Coordinates from Address" instead.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({});
      setCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      setFormError(null);
    } catch (err) {
      setFormError((err as Error).message);
    }
  };

  const geocodeAddress = async () => {
    const query = [addressLine1, city, stateName, postalCode].filter(Boolean).join(', ');
    if (query.trim().length < 3) {
      setFormError('Enter a street address or city first, then tap Find on OpenStreetMap.');
      return;
    }
    try {
      const hits = await searchOpenStreetMapPlace(query);
      if (!hits.length) {
        setFormError('Could not locate that address on OpenStreetMap. Try a broader city or street.');
        return;
      }
      setCoords({ lat: hits[0].latitude, lng: hits[0].longitude });
      setFormError(null);
    } catch (err) {
      setFormError((err as Error).message);
    }
  };

  const createStationAndCharger = useMutation({
    mutationFn: async () => {
      if (stationName.trim().length < 2 || addressLine1.trim().length < 5 || city.trim().length < 2) {
        throw new Error('Enter station name, street address (min 5 chars), and city.');
      }
      if (!coords) {
        throw new Error('Tap "Capture GPS Coordinates" to pin your station location.');
      }
      const kw = Number(powerKw);
      const inr = Number(priceInr);
      if (!Number.isFinite(kw) || kw <= 0 || !Number.isFinite(inr) || inr < 1) {
        throw new Error('Enter valid positive charging power (kW) and tariff (₹/kWh).');
      }

      const stationRes = await mobileApi.createStation({
        name: stationName.trim(),
        stationType,
        addressLine1: addressLine1.trim(),
        city: city.trim(),
        state: stateName.trim() || 'Karnataka',
        postalCode: postalCode.trim() || '560001',
        latitude: coords.lat,
        longitude: coords.lng,
        amenities: []
      });
      const station = stationRes.data as { id: string };
      const paise = Math.round(inr * 100);
      return mobileApi.createCharger({
        stationId: station.id,
        name: chargerName.trim() || `${stationName.trim()} Charger`,
        currentType,
        maxPowerKw: kw,
        autoAcceptBookings: false,
        isSimulatedHardware: true,
        connectors: [
          {
            connectorNumber: 1,
            connectorType,
            currentType,
            maxPowerKw: kw
          }
        ],
        pricing: {
          pricePerKwhPaise: paise,
          idleFeePerMinPaise: 200,
          minimumChargePaise: 3000,
          minPriceLimitPaise: Math.max(100, Math.round(paise * 0.8)),
          maxPriceLimitPaise: Math.round(paise * 1.4),
          isDynamicPricingEnabled: true
        }
      });
    },
    onSuccess: () => {
      setFormOpen(false);
      setFormError(null);
      setStationName('');
      setAddressLine1('');
      setCity('');
      setStateName('');
      setPostalCode('');
      setChargerName('');
      void qc.invalidateQueries({ queryKey: ['host-stations'] });
      Alert.alert('Submitted for Verification', 'Your charger is queued for admin approval.');
    },
    onError: (err) => setFormError((err as Error).message)
  });

  const toggleSundayAvailability = async (charger: any) => {
    setActionError(null);
    try {
      const currentWindows = charger.availabilityWindows ?? [];
      const sun = currentWindows.find((w: any) => w.dayOfWeek === 0);
      const nextAvailable = sun ? !sun.isAvailable : false;
      const windows = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        dayOfWeek: day,
        startMinute: 0,
        endMinute: 1440,
        isAvailable: day === 0 ? nextAvailable : true
      }));
      await mobileApi.request(`/chargers/${charger.id}/availability`, {
        method: 'PUT',
        body: JSON.stringify({ windows })
      });
      void qc.invalidateQueries({ queryKey: ['host-stations'] });
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const fetchPricingSuggestion = async (chargerId: string) => {
    setActionError(null);
    try {
      const res = await mobileApi.getPricingSuggestion(chargerId);
      setAiSuggestion(res.data);
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const respondSuggestedPrice = async (recommendationId: string, approve: boolean) => {
    setActionError(null);
    try {
      await mobileApi.request(`/ai/pricing-suggestion/${recommendationId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ approve })
      });
      setAiSuggestion(null);
      void qc.invalidateQueries({ queryKey: ['host-stations'] });
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  if (stationsQuery.isLoading) {
    return <LoadingView label="Loading your charging stations..." />;
  }
  if (stationsQuery.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ErrorView
          message={(stationsQuery.error as Error).message}
          onRetry={() => void stationsQuery.refetch()}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg }}
        refreshControl={
          <RefreshControl
            refreshing={stationsQuery.isRefetching}
            onRefresh={() => void stationsQuery.refetch()}
            tintColor={colors.primary}
          />
        }
      >
        <TouchableOpacity
          onPress={() => setFormOpen(true)}
          style={[styles.addHeaderBtn, { backgroundColor: colors.primary }]}
        >
          <Ionicons name="add-circle-outline" size={18} color={colors.primaryText} />
          <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 14 }}>
            Register New Station & Charger
          </Text>
        </TouchableOpacity>

        {actionError ? <ErrorView message={actionError} /> : null}

        {aiSuggestion ? (
          <View style={[styles.card, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>
              AI Dynamic Pricing Suggestion
            </Text>
            <Text style={{ color: colors.text, fontWeight: '600', marginTop: 4 }}>
              {formatInr(aiSuggestion.currentPricePaise)}/kWh → {formatInr(aiSuggestion.suggestedPricePaise)}/kWh ({aiSuggestion.deltaPercent}%)
            </Text>
            {(aiSuggestion.reasons ?? []).map((r: string, i: number) => (
              <Text key={i} style={{ color: colors.textMuted, fontSize: 12, marginTop: 3 }}>
                • {r}
              </Text>
            ))}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: spacing.md }}>
              <TouchableOpacity
                onPress={() => void respondSuggestedPrice(aiSuggestion.recommendationId, false)}
                style={[styles.smallBtn, { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <Text style={{ color: colors.text, fontWeight: '600', fontSize: 12 }}>Dismiss</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void respondSuggestedPrice(aiSuggestion.recommendationId, true)}
                style={[styles.smallBtn, { flex: 1, backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 12 }}>Apply Suggested Tariff</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {!(stationsQuery.data ?? []).length ? (
          <EmptyView
            icon="hardware-chip-outline"
            title="No stations registered yet"
            description="Register your home wallbox or commercial charging station to start earning."
            actionLabel="Register Charger"
            onAction={() => setFormOpen(true)}
          />
        ) : (
          (stationsQuery.data ?? []).map((s) => (
            <View key={s.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{s.name}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                {s.stationType} · {s.addressLine1}, {s.city}
              </Text>

              {(s.chargers ?? []).map((c: any) => {
                const sunWindow = (c.availabilityWindows ?? []).find((w: any) => w.dayOfWeek === 0);
                const sundayOpen = sunWindow ? sunWindow.isAvailable : true;
                return (
                  <View key={c.id} style={[styles.subCard, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{c.name}</Text>
                      <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>
                        {c.verificationStatus}
                      </Text>
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3 }}>
                      {c.currentType} · {c.maxPowerKw} kW · {formatInr(c.pricing?.pricePerKwhPaise ?? 0)}/kWh
                    </Text>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                      <TouchableOpacity
                        onPress={() => void fetchPricingSuggestion(c.id)}
                        style={[styles.inlineBtn, { backgroundColor: colors.primarySoft }]}
                      >
                        <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
                          AI Pricing
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => void toggleSundayAvailability(c)}
                        style={[styles.inlineBtn, { backgroundColor: colors.cardElevated }]}
                      >
                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>
                          Sundays: {sundayOpen ? 'Open' : 'Closed'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          ))
        )}
      </ScrollView>

      <Modal visible={formOpen} animationType="slide" onRequestClose={() => setFormOpen(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: spacing.xl, paddingTop: 48 }}>
          <View style={styles.rowBetween}>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>Register Station & Charger</Text>
            <TouchableOpacity onPress={() => setFormOpen(false)}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.label, { color: colors.text, marginTop: spacing.lg }]}>Site Category</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['RESIDENTIAL', 'COMMERCIAL'] as const).map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => setStationType(t)}
                style={[
                  styles.pill,
                  {
                    borderColor: stationType === t ? colors.primary : colors.border,
                    backgroundColor: stationType === t ? colors.primarySoft : colors.card
                  }
                ]}
              >
                <Text style={{ color: stationType === t ? colors.primary : colors.text, fontWeight: '700', fontSize: 12 }}>
                  {t}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[styles.label, { color: colors.text }]}>Station Name</Text>
          <TextInput
            value={stationName}
            onChangeText={setStationName}
            placeholder="e.g. Indiranagar Home Driveway"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
          />

          <Text style={[styles.label, { color: colors.text }]}>Street Address</Text>
          <TextInput
            value={addressLine1}
            onChangeText={setAddressLine1}
            placeholder="House/Plot number and street"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
          />

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>City</Text>
              <TextInput
                value={city}
                onChangeText={setCity}
                placeholder="City"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>Postal Code</Text>
              <TextInput
                value={postalCode}
                onChangeText={setPostalCode}
                keyboardType="numeric"
                placeholder="560038"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
              />
            </View>
          </View>

          <Text style={[styles.label, { color: colors.text }]}>State</Text>
          <TextInput
            value={stateName}
            onChangeText={setStateName}
            placeholder="State"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
          />

          <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.md }}>
            <TouchableOpacity
              onPress={() => void captureGps()}
              style={[styles.gpsBtn, { flex: 1, marginTop: 0, borderColor: colors.primary, backgroundColor: colors.primarySoft }]}
            >
              <Ionicons name="locate-outline" size={15} color={colors.primary} />
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
                Use GPS
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void geocodeAddress()}
              style={[styles.gpsBtn, { flex: 1, marginTop: 0, borderColor: colors.border, backgroundColor: colors.card }]}
            >
              <Ionicons name="map-outline" size={15} color={colors.text} />
              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 12 }}>
                Find Address
              </Text>
            </TouchableOpacity>
          </View>
          {coords ? (
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600', marginTop: 6 }}>
              Pinned coordinates: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
            </Text>
          ) : null}

          <Text style={[styles.label, { color: colors.text }]}>Charger Label</Text>
          <TextInput
            value={chargerName}
            onChangeText={setChargerName}
            placeholder="e.g. Wallbox Bay #1"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
          />

          <Text style={[styles.label, { color: colors.text }]}>Current & Connector</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
            {(['AC', 'DC'] as const).map((ct) => (
              <TouchableOpacity
                key={ct}
                onPress={() => setCurrentType(ct)}
                style={[
                  styles.pill,
                  {
                    borderColor: currentType === ct ? colors.primary : colors.border,
                    backgroundColor: currentType === ct ? colors.primarySoft : colors.card
                  }
                ]}
              >
                <Text style={{ color: currentType === ct ? colors.primary : colors.text, fontWeight: '700', fontSize: 12 }}>
                  {ct}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {CONNECTOR_OPTIONS.map((cn) => (
              <TouchableOpacity
                key={cn}
                onPress={() => setConnectorType(cn)}
                style={[
                  styles.connChip,
                  {
                    borderColor: connectorType === cn ? colors.primary : colors.border,
                    backgroundColor: connectorType === cn ? colors.primarySoft : colors.card
                  }
                ]}
              >
                <Text style={{ color: connectorType === cn ? colors.primary : colors.text, fontSize: 11, fontWeight: '700' }}>
                  {cn}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>Power (kW)</Text>
              <TextInput
                value={powerKw}
                onChangeText={setPowerKw}
                keyboardType="decimal-pad"
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>Tariff (₹/kWh)</Text>
              <TextInput
                value={priceInr}
                onChangeText={setPriceInr}
                keyboardType="decimal-pad"
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.card }]}
              />
            </View>
          </View>

          {formError ? (
            <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
              <Text style={{ color: colors.danger, fontSize: 12 }}>{formError}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={() => createStationAndCharger.mutate()}
            disabled={createStationAndCharger.isPending}
            style={[styles.submitBtn, { backgroundColor: colors.primary, opacity: createStationAndCharger.isPending ? 0.65 : 1 }]}
          >
            <Text style={{ color: colors.primaryText, fontWeight: '700', fontSize: 15 }}>
              {createStationAndCharger.isPending ? 'Submitting...' : 'Submit for Verification'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  addHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radii.md,
    minHeight: 46,
    marginBottom: spacing.lg
  },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  subCard: { borderWidth: 1, borderRadius: radii.md, padding: spacing.md, marginTop: spacing.md },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inlineBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radii.sm },
  smallBtn: { paddingHorizontal: 14, minHeight: 40, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, fontWeight: '600', marginTop: spacing.md, marginBottom: 6 },
  pill: { flex: 1, borderWidth: 1, borderRadius: radii.md, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  connChip: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 8 },
  input: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, minHeight: 44, fontSize: 14 },
  gpsBtn: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderRadius: radii.md,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  errorBox: { marginTop: spacing.md, borderWidth: 1, borderRadius: radii.sm, padding: 10 },
  submitBtn: { borderRadius: radii.md, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, marginBottom: 40 }
});
