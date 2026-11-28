import React, { useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { PublicChargerDiscoveryItem } from '@chargeshare/shared-types';
import { useAppStore } from '../store/useAppStore';

const NativeWebView = WebView as unknown as React.ComponentType<any>;

export function OpenStreetMapMobile({
  userLat,
  userLng,
  chargers,
  onSelectCharger
}: {
  userLat: number | null;
  userLng: number | null;
  chargers: PublicChargerDiscoveryItem[];
  onSelectCharger: (chargerId: string) => void;
}) {
  const scheme = useAppStore((s) => s.colorScheme);

  const html = useMemo(() => {
    const hasUser = userLat !== null && userLng !== null;
    const defaultLat = hasUser ? userLat : chargers[0]?.latitude ?? 20.5937;
    const defaultLng = hasUser ? userLng : chargers[0]?.longitude ?? 78.9629;
    const defaultZoom = hasUser ? 13 : chargers.length > 0 ? 12 : 4;

    const markersJson = JSON.stringify(
      chargers.map((c) => ({
        id: c.id,
        name: c.name,
        stationName: c.stationName,
        stationType: c.stationType,
        lat: c.latitude,
        lng: c.longitude,
        isExact: c.isExactLocation,
        powerKw: c.maxPowerKw,
        priceInr: ((c.pricing?.pricePerKwhPaise ?? 0) / 100).toFixed(0),
        status: c.operationalStatus
      }))
    );

    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: ${scheme === 'dark' ? '#0B1115' : '#F6F8F7'}; }
    .cs-btn { margin-top: 6px; padding: 6px 12px; background: #0F766E; color: #FFFFFF; border: 0; border-radius: 6px; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const map = L.map('map', { zoomControl: true }).setView([${defaultLat}, ${defaultLng}], ${defaultZoom});
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19
    }).addTo(map);

    const bounds = [];
    if (${hasUser}) {
      bounds.push([${defaultLat}, ${defaultLng}]);
      L.circleMarker([${defaultLat}, ${defaultLng}], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: '#0369A1',
        fillOpacity: 1
      }).bindPopup('Search / Current Location').addTo(map);
    }

    const chargers = ${markersJson};
    chargers.forEach((c) => {
      bounds.push([c.lat, c.lng]);
      if (!c.isExact) {
        L.circle([c.lat, c.lng], {
          radius: 250,
          color: '#0369A1',
          fillColor: '#0369A1',
          fillOpacity: 0.14,
          weight: 1
        }).addTo(map);
      }
      const marker = L.circleMarker([c.lat, c.lng], {
        radius: 9,
        color: '#ffffff',
        weight: 2,
        fillColor: c.status === 'AVAILABLE' ? '#0F766E' : '#B45309',
        fillOpacity: 0.95
      }).addTo(map);

      const popup = document.createElement('div');
      popup.innerHTML = '<b>' + c.name + '</b><br/>' + c.stationType + ' · ' + c.powerKw + ' kW · ₹' + c.priceInr + '/kWh<br/>';
      const btn = document.createElement('button');
      btn.className = 'cs-btn';
      btn.textContent = 'View & Book';
      btn.onclick = () => {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'SELECT_CHARGER', chargerId: c.id }));
        } else if (window.parent) {
          window.parent.postMessage({ type: 'SELECT_CHARGER', chargerId: c.id }, '*');
        }
      };
      popup.appendChild(btn);
      marker.bindPopup(popup);
    });

    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 });
    }
  </script>
</body>
</html>`;
  }, [userLat, userLng, chargers, scheme]);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.container}>
        <iframe
          title="ChargeShare OpenStreetMap"
          srcDoc={html}
          style={{ width: '100%', height: '100%', border: 'none' }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <NativeWebView
        originWhitelist={['*']}
        source={{ html }}
        javaScriptEnabled
        domStorageEnabled
        onMessage={(event: { nativeEvent: { data: string } }) => {
          try {
            const msg = JSON.parse(event.nativeEvent.data);
            if (msg?.type === 'SELECT_CHARGER' && msg.chargerId) {
              onSelectCharger(String(msg.chargerId));
            }
          } catch {
            // ignore
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', height: '100%' }
});
