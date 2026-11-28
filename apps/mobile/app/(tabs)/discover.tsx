import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Modal,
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
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import type { RecommendationResultItem } from '@chargeshare/shared-types';
import { ChargerCard } from '../../src/components/ChargerCard';
import { OpenStreetMapMobile } from '../../src/components/OpenStreetMapMobile';
import { EmptyView, ErrorView, LoadingView } from '../../src/components/StateView';
import { mobileApi } from '../../src/lib/api';
import { searchOpenStreetMapPlace } from '../../src/lib/geocoder';
import { useAppStore } from '../../src/store/useAppStore';
import { radii, spacing, themePalettes } from '../../src/theme/colors';

export default function DiscoverScreen() {
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];

  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState<string>('Detecting GPS location...');
  const [locationDenied, setLocationDenied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [radiusKm, setRadiusKm] = useState<number>(25);
  const [stationType, setStationType] = useState<string>('');
  const [connectorType, setConnectorType] = useState<string>('');
  const [availableOnly, setAvailableOnly] = useState<boolean>(true);
  const [minPowerKw, setMinPowerKw] = useState<number>(0);
  const [maxPricePaise, setMaxPricePaise] = useState<number>(0);
  const [useAiRank, setUseAiRank] = useState<boolean>(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const requestGps = useCallback(async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationDenied(true);
        setLocationLabel('GPS disabled — search any city or area');
        return;
      }
      setLocationDenied(false);
      const loc = await Location.getCurrentPositionAsync({});
      setCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      setLocationLabel('Near your GPS location');
    } catch {
      setLocationLabel('GPS unavailable — search any city or area');
    }
  }, []);

  useEffect(() => {
    void requestGps();
  }, [requestGps]);

  const handlePlaceSearch = async () => {
    if (searchQuery.trim().length < 2) return;
    setSearchingPlace(true);
    try {
      const results = await searchOpenStreetMapPlace(searchQuery);
      if (results.length > 0) {
        setCoords({ lat: results[0].latitude, lng: results[0].longitude });
        setLocationLabel(results[0].displayName.split(',').slice(0, 2).join(','));
        setLocationDenied(false);
      }
    } catch {
      // fall back to text filtering of current chargers
    } finally {
      setSearchingPlace(false);
    }
  };

  const discoveryQuery = useQuery({
    queryKey: ['discover', coords, radiusKm, stationType, connectorType, availableOnly, minPowerKw, maxPricePaise, useAiRank],
    enabled: coords !== null,
    queryFn: async () => {
      if (!coords) return { chargers: [], recommendations: [] as RecommendationResultItem[] };
      if (useAiRank) {
        const res = await mobileApi.recommendChargers({
          lat: coords.lat,
          lng: coords.lng,
          ...(connectorType ? { connectorType } : {}),
          ...(minPowerKw ? { minPowerKw } : {}),
          ...(maxPricePaise ? { maxPricePaisePerKwh: maxPricePaise } : {}),
          batteryCapacityKwh: 40.5,
          currentSocPercent: 30,
          targetSocPercent: 80
        });
        return {
          chargers: res.data.chargers,
          recommendations: res.data.recommendations
        };
      }
      const res = await mobileApi.discoverChargers({
        lat: coords.lat,
        lng: coords.lng,
        radiusKm,
        stationType: stationType || undefined,
        connectorType: connectorType || undefined,
        availableOnly,
        minPowerKw: minPowerKw || undefined,
        maxPricePaise: maxPricePaise || undefined
      });
      return {
        chargers: res.data,
        recommendations: [] as RecommendationResultItem[]
      };
    }
  });

  const allChargers = discoveryQuery.data?.chargers ?? [];
  const q = searchQuery.trim().toLowerCase();
  const chargers = q
    ? allChargers.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.stationName.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q)
      )
    : allChargers;

  const recMap = new Map(
    (discoveryQuery.data?.recommendations ?? []).map((r) => [r.chargerId, r])
  );

  const activeFilterCount =
    (stationType ? 1 : 0) +
    (connectorType ? 1 : 0) +
    (minPowerKw > 0 ? 1 : 0) +
    (maxPricePaise > 0 ? 1 : 0) +
    (!availableOnly ? 1 : 0);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.mapWrap, { borderColor: colors.border }]}>
        <OpenStreetMapMobile
          userLat={coords?.lat ?? null}
          userLng={coords?.lng ?? null}
          chargers={chargers}
          onSelectCharger={(chargerId) => router.push(`/charger/${chargerId}`)}
        />
        <TouchableOpacity
          onPress={() => void requestGps()}
          style={[styles.gpsBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          accessibilityLabel="Center on my location"
        >
          <Ionicons name="locate-outline" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <View style={[styles.noticeBar, { backgroundColor: locationDenied ? colors.warningSoft : colors.cardElevated }]}>
        <Ionicons
          name={locationDenied ? 'location-outline' : 'navigate-outline'}
          size={14}
          color={locationDenied ? colors.warning : colors.primary}
        />
        <Text style={{ color: locationDenied ? colors.warning : colors.textMuted, fontSize: 12, flex: 1 }} numberOfLines={1}>
          {locationLabel} ({radiusKm} km radius)
        </Text>
      </View>

      {/* Search any city/area + quick toggles */}
      <View style={styles.searchRow}>
        <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => void handlePlaceSearch()}
            returnKeyType="search"
            placeholder="Search any city, area, or charger..."
            placeholderTextColor={colors.textMuted}
            style={{ flex: 1, color: colors.text, fontSize: 13, paddingVertical: 8 }}
          />
          {searchingPlace ? (
            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '600' }}>Locating...</Text>
          ) : searchQuery.trim().length >= 2 ? (
            <TouchableOpacity onPress={() => void handlePlaceSearch()}>
              <Ionicons name="arrow-forward-circle" size={20} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={() => setUseAiRank((v) => !v)}
          style={[
            styles.iconPill,
            {
              borderColor: useAiRank ? colors.primary : colors.border,
              backgroundColor: useAiRank ? colors.primarySoft : colors.card
            }
          ]}
        >
          <Ionicons name="sparkles-outline" size={15} color={useAiRank ? colors.primary : colors.text} />
          <Text style={{ color: useAiRank ? colors.primary : colors.text, fontSize: 12, fontWeight: '700' }}>
            AI
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setFiltersOpen(true)}
          style={[
            styles.iconPill,
            {
              borderColor: activeFilterCount > 0 ? colors.primary : colors.border,
              backgroundColor: activeFilterCount > 0 ? colors.primarySoft : colors.card
            }
          ]}
        >
          <Ionicons name="options-outline" size={15} color={activeFilterCount > 0 ? colors.primary : colors.text} />
          <Text style={{ color: activeFilterCount > 0 ? colors.primary : colors.text, fontSize: 12, fontWeight: '600' }}>
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {!coords ? (
        <EmptyView
          icon="navigate-circle-outline"
          title="Set a location to find nearby chargers"
          description="Enable GPS or type any city, neighborhood, or street above and tap the search arrow."
          actionLabel="Use My GPS"
          onAction={() => void requestGps()}
        />
      ) : discoveryQuery.isLoading ? (
        <LoadingView label="Finding nearby chargers..." />
      ) : discoveryQuery.isError ? (
        <ErrorView
          message={(discoveryQuery.error as Error).message}
          onRetry={() => void discoveryQuery.refetch()}
        />
      ) : (
        <FlatList
          data={chargers}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xs }}
          refreshControl={
            <RefreshControl
              refreshing={discoveryQuery.isRefetching}
              onRefresh={() => void discoveryQuery.refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <EmptyView
              icon="flash-off-outline"
              title="No chargers match your filters"
              description="Try expanding your search radius, clearing connector filters, or switching off Available Only."
              actionLabel="Reset Filters"
              onAction={() => {
                setStationType('');
                setConnectorType('');
                setMinPowerKw(0);
                setMaxPricePaise(0);
                setAvailableOnly(true);
                setSearchQuery('');
              }}
            />
          }
          renderItem={({ item }) => {
            const rec = recMap.get(item.id);
            return (
              <ChargerCard
                item={item}
                aiBadge={
                  rec
                    ? `Match #${rec.rank} (${(rec.score * 100).toFixed(0)}%) · Est. ₹${(rec.estimatedCostPaise / 100).toFixed(0)}`
                    : undefined
                }
                onPress={() => router.push(`/charger/${item.id}`)}
              />
            );
          }}
        />
      )}

      {/* Filter Bottom Sheet Modal */}
      <Modal visible={filtersOpen} animationType="slide" transparent onRequestClose={() => setFiltersOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Discovery Filters</Text>
              <TouchableOpacity onPress={() => setFiltersOpen(false)}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 380 }}>
              <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Search Radius</Text>
              <View style={styles.chipRow}>
                {[10, 25, 50, 100].map((km) => (
                  <TouchableOpacity
                    key={km}
                    onPress={() => setRadiusKm(km)}
                    style={[
                      styles.chip,
                      {
                        borderColor: radiusKm === km ? colors.primary : colors.border,
                        backgroundColor: radiusKm === km ? colors.primarySoft : colors.bg
                      }
                    ]}
                  >
                    <Text style={{ color: radiusKm === km ? colors.primary : colors.text, fontSize: 12, fontWeight: '600' }}>
                      {km} km
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Station Type</Text>
              <View style={styles.chipRow}>
                {[
                  { label: 'All', value: '' },
                  { label: 'Home (Residential)', value: 'RESIDENTIAL' },
                  { label: 'Commercial', value: 'COMMERCIAL' }
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.value || 'ALL'}
                    onPress={() => setStationType(opt.value)}
                    style={[
                      styles.chip,
                      {
                        borderColor: stationType === opt.value ? colors.primary : colors.border,
                        backgroundColor: stationType === opt.value ? colors.primarySoft : colors.bg
                      }
                    ]}
                  >
                    <Text style={{ color: stationType === opt.value ? colors.primary : colors.text, fontSize: 12, fontWeight: '600' }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Connector Type</Text>
              <View style={styles.chipRow}>
                {[
                  { label: 'Any', value: '' },
                  { label: 'CCS2', value: 'CCS2' },
                  { label: 'Type 2', value: 'TYPE_2' },
                  { label: 'Bharat DC', value: 'BHARAT_DC001' }
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.value || 'ANY'}
                    onPress={() => setConnectorType(opt.value)}
                    style={[
                      styles.chip,
                      {
                        borderColor: connectorType === opt.value ? colors.primary : colors.border,
                        backgroundColor: connectorType === opt.value ? colors.primarySoft : colors.bg
                      }
                    ]}
                  >
                    <Text style={{ color: connectorType === opt.value ? colors.primary : colors.text, fontSize: 12, fontWeight: '600' }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Minimum Power</Text>
              <View style={styles.chipRow}>
                {[
                  { label: 'Any', value: 0 },
                  { label: '7 kW+', value: 7 },
                  { label: '22 kW+', value: 22 },
                  { label: '50 kW+', value: 50 }
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => setMinPowerKw(opt.value)}
                    style={[
                      styles.chip,
                      {
                        borderColor: minPowerKw === opt.value ? colors.primary : colors.border,
                        backgroundColor: minPowerKw === opt.value ? colors.primarySoft : colors.bg
                      }
                    ]}
                  >
                    <Text style={{ color: minPowerKw === opt.value ? colors.primary : colors.text, fontSize: 12, fontWeight: '600' }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Max Tariff</Text>
              <View style={styles.chipRow}>
                {[
                  { label: 'Any Price', value: 0 },
                  { label: '≤ ₹15/kWh', value: 1500 },
                  { label: '≤ ₹22/kWh', value: 2200 }
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => setMaxPricePaise(opt.value)}
                    style={[
                      styles.chip,
                      {
                        borderColor: maxPricePaise === opt.value ? colors.primary : colors.border,
                        backgroundColor: maxPricePaise === opt.value ? colors.primarySoft : colors.bg
                      }
                    ]}
                  >
                    <Text style={{ color: maxPricePaise === opt.value ? colors.primary : colors.text, fontSize: 12, fontWeight: '600' }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                onPress={() => setAvailableOnly((v) => !v)}
                style={[styles.toggleRow, { borderColor: colors.border }]}
              >
                <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>
                  Show Available Chargers Only
                </Text>
                <Ionicons
                  name={availableOnly ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={availableOnly ? colors.primary : colors.textMuted}
                />
              </TouchableOpacity>
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: spacing.lg }}>
              <TouchableOpacity
                onPress={() => {
                  setStationType('');
                  setConnectorType('');
                  setMinPowerKw(0);
                  setMaxPricePaise(0);
                  setAvailableOnly(true);
                }}
                style={[styles.sheetBtn, { borderWidth: 1, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.text, fontWeight: '600' }}>Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setFiltersOpen(false)}
                style={[styles.sheetBtn, { flex: 1, backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.primaryText, fontWeight: '700' }}>Apply Filters</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapWrap: { height: 220, borderBottomWidth: 1, position: 'relative' },
  gpsBtn: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    minHeight: 42
  },
  iconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    minHeight: 42
  },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.35)' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    padding: spacing.xl
  },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  sheetTitle: { fontSize: 17, fontWeight: '700' },
  filterLabel: { fontSize: 12, fontWeight: '600', marginTop: spacing.md, marginBottom: spacing.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 8 },
  toggleRow: {
    marginTop: spacing.lg,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  sheetBtn: { borderRadius: radii.md, minHeight: 44, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' }
});
