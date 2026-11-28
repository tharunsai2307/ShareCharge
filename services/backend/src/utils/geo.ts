import crypto from 'node:crypto';
import { PUBLIC_LOCATION_FUZZ_METERS } from '@chargeshare/shared-config';

/**
 * Deterministically fuzzes residential coordinates by ~200-250m so precise
 * residential home addresses cannot be inferred from public discovery APIs.
 */
export function computePublicCoordinates(
  latitude: number,
  longitude: number,
  stationType: 'RESIDENTIAL' | 'COMMERCIAL',
  seedKey: string
): { publicLatitude: number; publicLongitude: number } {
  if (stationType === 'COMMERCIAL') {
    return { publicLatitude: latitude, publicLongitude: longitude };
  }

  const hash = crypto.createHash('sha256').update(seedKey).digest();
  const angle = (hash.readUInt16BE(0) / 65535) * 2 * Math.PI;
  const distanceMeters = PUBLIC_LOCATION_FUZZ_METERS * (0.65 + (hash.readUInt16BE(2) / 65535) * 0.35);

  const deltaLat = (distanceMeters * Math.cos(angle)) / 111320;
  const deltaLng =
    (distanceMeters * Math.sin(angle)) / (111320 * Math.cos((latitude * Math.PI) / 180));

  return {
    publicLatitude: Number((latitude + deltaLat).toFixed(6)),
    publicLongitude: Number((longitude + deltaLng).toFixed(6))
  };
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}
