import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapStationPin {
  id: string;
  name: string;
  stationType?: 'RESIDENTIAL' | 'COMMERCIAL';
  latitude: number;
  longitude: number;
  subtitle?: string;
}

export interface MapDemandZone {
  zoneName: string;
  latitude: number;
  longitude: number;
  predictedBookings: number;
}

export function OpenStreetMapView({
  stations = [],
  demandZones = [],
  center = [20.5937, 78.9629],
  zoom = 5,
  heightClass = 'h-96'
}: {
  stations?: MapStationPin[];
  demandZones?: MapDemandZone[];
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    mapRef.current = map;

    if (stations.length === 0 && demandZones.length === 0 && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (mapRef.current && stations.length === 0) {
            mapRef.current.setView([pos.coords.latitude, pos.coords.longitude], 11);
          }
        },
        () => {},
        { timeout: 3000 }
      );
    }

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const layerGroup = L.layerGroup().addTo(map);
    const bounds: L.LatLngExpression[] = [];

    for (const zone of demandZones) {
      if (!Number.isFinite(zone.latitude) || !Number.isFinite(zone.longitude)) continue;
      bounds.push([zone.latitude, zone.longitude]);
      L.circle([zone.latitude, zone.longitude], {
        radius: Math.max(400, zone.predictedBookings * 120),
        color: '#d97706',
        fillColor: '#f59e0b',
        fillOpacity: 0.16,
        weight: 1.5
      })
        .bindPopup(`<b>${zone.zoneName}</b><br/>Predicted bookings: ${zone.predictedBookings}`)
        .addTo(layerGroup);
    }

    for (const s of stations) {
      if (!Number.isFinite(s.latitude) || !Number.isFinite(s.longitude)) continue;
      bounds.push([s.latitude, s.longitude]);
      const isCommercial = s.stationType === 'COMMERCIAL';
      const color = isCommercial ? '#0F766E' : '#0369A1';

      if (!isCommercial) {
        L.circle([s.latitude, s.longitude], {
          radius: 250,
          color: '#0369A1',
          fillColor: '#0369A1',
          fillOpacity: 0.12,
          weight: 1
        }).addTo(layerGroup);
      }

      L.circleMarker([s.latitude, s.longitude], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95
      })
        .bindPopup(
          `<b>${s.name}</b><br/>${s.stationType ?? 'STATION'}${s.subtitle ? `<br/>${s.subtitle}` : ''}`
        )
        .addTo(layerGroup);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds).pad(0.25), { maxZoom: 14 });
    }

    return () => {
      layerGroup.remove();
    };
  }, [stations, demandZones]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-xl overflow-hidden border border-[#E2E8E4] z-0`}
    />
  );
}
